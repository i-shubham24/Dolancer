#!/usr/bin/env node
/**
 * Live API smoke test: signs in as a doer and calls every backend route the Dolancer
 * app uses, in the order the app uses them, then prints a pass/fail table.
 *
 * Usage:
 *   API_URL=http://localhost:3000/api/v1 DOER_EMAIL=doer@example.com OTP_CODE=123123 npm run test:live
 *
 * The account must already exist and have the DOER role. The backend must run with
 * AUTH_DEV_STATIC_OTP set (non-production only) so the code is known, or OTP_CODE must
 * be the code printed in the backend log after the request-code step.
 *
 * Optional:
 *   SMOKE_MUTATE=1        also run write calls (mark notifications read, create a ticket,
 *                         send an internal chat message, mark chat read)
 *   SMOKE_TIMEOUT_MS=n    per-request timeout, default 15000
 *
 * Tokens, the code and the full email are never printed.
 */
import { io } from "socket.io-client";

const API_URL = (process.env.API_URL ?? "").trim().replace(/\/+$/, "");
const EMAIL = (process.env.DOER_EMAIL ?? "").trim().toLowerCase();
const CODE = (process.env.OTP_CODE ?? process.env.AUTH_DEV_STATIC_OTP ?? "").trim();
const MUTATE = process.env.SMOKE_MUTATE === "1";
const TIMEOUT_MS = Number.parseInt(process.env.SMOKE_TIMEOUT_MS ?? "", 10) || 15000;

function usage(problem) {
  console.error(`live-api-smoke: ${problem}`);
  console.error("");
  console.error("Usage:");
  console.error("  API_URL=http://localhost:3000/api/v1 DOER_EMAIL=doer@example.com OTP_CODE=123123 npm run test:live");
  console.error("");
  console.error("The backend must run with AUTH_DEV_STATIC_OTP (non-production only), or OTP_CODE must be");
  console.error("the code from the backend log. Set SMOKE_MUTATE=1 to also run write calls.");
  process.exit(2);
}

if (!API_URL) usage("API_URL is not set.");
if (!/^https?:\/\//i.test(API_URL)) usage("API_URL must start with http:// or https://.");
if (!EMAIL || !EMAIL.includes("@")) usage("DOER_EMAIL is not set.");
if (!/^\d{6}$/.test(CODE)) {
  usage("OTP_CODE is not set (or not 6 digits), and AUTH_DEV_STATIC_OTP is not set either.");
}

const ORIGIN = API_URL.replace(/\/api\/v\d+$/i, "");

function maskEmail(value) {
  const [user, domain] = value.split("@");
  return `${user.slice(0, 1)}***@${domain}`;
}

const results = [];
let stepNo = 0;

function record(method, path, expect, got, result, note = "") {
  stepNo += 1;
  results.push({ step: stepNo, method, path, expect: String(expect), got: String(got), result, note });
}

function skip(method, path, expect, note) {
  record(method, path, expect, "-", "SKIP", note);
}

let accessToken = null;

async function call(method, path, { body, auth = true, token } = {}) {
  const headers = {};
  const bearer = token ?? accessToken;
  if (auth && bearer) headers.Authorization = `Bearer ${bearer}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json };
  } catch (cause) {
    const reason = cause?.name === "AbortError" ? "timeout" : cause?.cause?.code || cause?.message || "network error";
    return { status: 0, json: null, error: String(reason) };
  } finally {
    clearTimeout(timer);
  }
}

/** Runs one HTTP check. `validate(json)` returns "" when the shape is right, else a note. */
async function check(method, path, expectStatus, opts = {}, validate) {
  const res = await call(method, path, opts);
  let result = res.status === expectStatus ? "PASS" : "FAIL";
  let note = res.error ?? "";
  if (result === "PASS" && validate) {
    let problem = "";
    try {
      problem = validate(res.json) || "";
    } catch (cause) {
      problem = `shape check threw: ${cause?.message ?? cause}`;
    }
    if (problem) {
      result = "FAIL";
      note = problem;
    }
  } else if (result === "FAIL" && !note) {
    const msg = res.json?.message;
    note = Array.isArray(msg) ? msg.join("; ") : typeof msg === "string" ? msg : "";
  }
  record(method, path, expectStatus, res.status, result, note.slice(0, 120));
  return { ...res, ok: result === "PASS" };
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function workItemProblem(item) {
  if (!isObj(item)) return "item is not an object";
  for (const key of ["id", "projectId", "doerStatus", "projectStatus", "category"]) {
    if (typeof item[key] !== "string") return `item.${key} missing`;
  }
  if (typeof item.discipline !== "string") return "item.discipline missing";
  if (typeof item.payoutInrMinor !== "number") return "item.payoutInrMinor is not a number";
  return "";
}

async function socketStep(projectId) {
  const path = "socket /chat";
  return new Promise((resolve) => {
    const socket = io(`${ORIGIN}/chat`, {
      auth: { token: accessToken },
      transports: ["websocket"],
      reconnection: false,
      timeout: TIMEOUT_MS,
    });
    let done = false;
    let chatError = null;
    const finish = (fn) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn();
      socket.disconnect();
      resolve();
    };
    const timer = setTimeout(
      () => finish(() => record("WS", path, "connect", "timeout", "FAIL", "no connect within timeout")),
      TIMEOUT_MS,
    );
    socket.on("chat:error", (payload) => {
      chatError = payload;
      finish(() =>
        record("WS", path, "connect", `chat:error ${payload?.status ?? ""}`, "FAIL", String(payload?.message ?? "")),
      );
    });
    socket.on("connect_error", (err) =>
      finish(() => record("WS", path, "connect", "connect_error", "FAIL", String(err?.message ?? err))),
    );
    socket.on("connect", () => {
      if (!projectId) {
        // Give the server a moment to reject a bad token with chat:error.
        setTimeout(
          () =>
            finish(() => {
              record("WS", path, "connect", "connected", "PASS");
              skip("WS", "chat:join", "ok:true", "no project");
            }),
          500,
        );
        return;
      }
      socket.timeout(TIMEOUT_MS).emit("chat:join", { projectId }, (err, ack) => {
        finish(() => {
          record("WS", path, "connect", "connected", chatError ? "FAIL" : "PASS");
          if (err) record("WS", "chat:join", "ok:true", "no ack", "FAIL", "ack timeout");
          else if (ack?.ok === true) record("WS", "chat:join", "ok:true", "ok:true", "PASS");
          else
            record("WS", "chat:join", "ok:true", `ok:false ${ack?.error?.status ?? ""}`, "FAIL", String(ack?.error?.message ?? ""));
        });
      });
    });
  });
}

async function main() {
  console.log(`Live API smoke: ${API_URL} as ${maskEmail(EMAIL)}${MUTATE ? " (with write calls)" : ""}`);

  // 1. Health
  await check("GET", "/health", 200, { auth: false });

  // 2-3. Sign in with an email code
  const requested = await check("POST", "/auth/request-code", 200, {
    auth: false,
    body: { email: EMAIL, purpose: "LOGIN" },
  });
  let refreshToken = null;
  const verified = requested.ok
    ? await check(
        "POST",
        "/auth/verify-code",
        200,
        { auth: false, body: { email: EMAIL, code: CODE, purpose: "LOGIN" } },
        (j) => {
          if (j?.userExists === false) return "userExists:false, the account must exist and be a DOER";
          if (typeof j?.accessToken !== "string") return "no accessToken";
          if (typeof j?.refreshToken !== "string") return "no refreshToken";
          if (j?.user?.role !== "DOER") return `role is ${j?.user?.role ?? "missing"}, expected DOER`;
          return "";
        },
      )
    : (skip("POST", "/auth/verify-code", 200, "request-code failed"), { ok: false });

  if (verified.ok) {
    accessToken = verified.json.accessToken;
    refreshToken = verified.json.refreshToken;
  }

  if (!accessToken) {
    for (const p of ["/auth/me", "/auth/refresh", "every authenticated step"]) skip("-", p, "-", "not signed in");
    return;
  }

  // 4. Me
  await check("GET", "/auth/me", 200, {}, (j) => (j?.role === "DOER" ? "" : `role is ${j?.role ?? "missing"}`));

  // 5. Refresh (backend returns only { accessToken })
  const refreshed = await check("POST", "/auth/refresh", 200, { auth: false, body: { refreshToken } }, (j) =>
    typeof j?.accessToken === "string" ? "" : "no accessToken",
  );
  if (refreshed.ok) accessToken = refreshed.json.accessToken;

  // 6. Projects
  let firstItem = null;
  for (const bucket of ["active", "closed"]) {
    const res = await check("GET", `/doer/projects?bucket=${bucket}`, 200, {}, (j) => {
      if (!Array.isArray(j?.items)) return "items is not an array";
      if (!("nextCursor" in j)) return "nextCursor missing";
      for (const item of j.items) {
        const problem = workItemProblem(item);
        if (problem) return problem;
      }
      return "";
    });
    if (res.ok && !firstItem && res.json.items.length > 0) firstItem = res.json.items[0];
  }

  // 7. One project
  if (firstItem) {
    await check("GET", `/doer/projects/${encodeURIComponent(firstItem.id)}`, 200, {}, workItemProblem);
  } else {
    skip("GET", "/doer/projects/:id", 200, "no projects for this doer");
  }
  await check("GET", "/doer/projects/not-a-uuid", 404);

  // 8-10. Readiness, verification, training
  await check("GET", "/doer/readiness", 200, {}, (j) => {
    if (!Array.isArray(j?.items)) return "items is not an array";
    const keys = j.items.map((i) => i?.key);
    for (const key of ["profile", "portfolio", "verification", "payout"]) {
      if (!keys.includes(key)) return `item ${key} missing`;
    }
    if (typeof j.done !== "number" || typeof j.total !== "number") return "done/total missing";
    if (typeof j.eligibleForOffers !== "boolean") return "eligibleForOffers is not boolean";
    return "";
  });
  await check("GET", "/doer/verification", 200, {}, (j) => (typeof j?.status === "string" ? "" : "status missing"));
  await check("GET", "/doer/training", 200, {}, (j) => (Array.isArray(j?.items) ? "" : "items is not an array"));

  // 11. Notifications
  const notes = await check("GET", "/notifications", 200, {}, (j) => {
    if (!Array.isArray(j?.notifications)) return "notifications is not an array";
    for (const key of ["unreadCount", "total", "page", "limit"]) {
      if (typeof j[key] !== "number") return `${key} missing`;
    }
    return "";
  });
  if (MUTATE) {
    const first = notes.ok ? notes.json.notifications[0] : null;
    if (first?.id) await check("PATCH", `/notifications/${encodeURIComponent(first.id)}/read`, 200, { body: {} });
    else skip("PATCH", "/notifications/:id/read", 200, "no notifications");
    await check("PATCH", "/notifications/read-all", 200, { body: {} });
  }

  // 12. Chat inbox
  let inboxNote = "";
  const inbox = await check("GET", "/chat/inbox", 200, {}, (j) => {
    if (!Array.isArray(j?.items)) return "items is not an array";
    if (typeof j.totalUnread !== "number") return "totalUnread missing";
    for (const item of j.items) {
      if (typeof item?.workId !== "string") return "a doer inbox item has no workId";
      if (item.title !== null) inboxNote = "an item has a title (BR-001: doers should get null)";
    }
    return "";
  });
  if (inbox.ok && inboxNote) results[results.length - 1].note = inboxNote;

  // 13. Project chat (the project id, not the part id)
  const projectId = firstItem?.projectId ?? null;
  if (projectId) {
    const pid = encodeURIComponent(projectId);
    const meta = await check("GET", `/projects/${pid}/chat`, 200, {}, (j) =>
      j?.channels?.internal?.canRead === true ? "" : "channels.internal.canRead is not true",
    );
    await check("GET", `/projects/${pid}/internal-messages?limit=1`, 200, {}, (j) => {
      if (j?.channel !== "internal") return "channel is not internal";
      if (!Array.isArray(j.messages)) return "messages is not an array";
      for (const key of ["hasMore", "readOnly", "canSend"]) {
        if (typeof j[key] !== "boolean") return `${key} missing`;
      }
      if (!("nextCursor" in j)) return "nextCursor missing";
      return "";
    });
    if (MUTATE) {
      if (meta.ok && meta.json.channels.internal.canSend === true) {
        const sent = await check(
          "POST",
          `/projects/${pid}/internal-messages`,
          201,
          { body: { body: "Smoke test message", clientMessageId: `smoke-${Date.now()}` } },
          (j) => (typeof j?.id === "string" ? "" : "no message id"),
        );
        if (sent.ok) {
          await check("POST", `/projects/${pid}/chat/read`, 204, {
            body: { channel: "internal", lastReadMessageId: sent.json.id },
          });
        } else {
          skip("POST", "/projects/:id/chat/read", 204, "send failed");
        }
      } else {
        skip("POST", "/projects/:id/internal-messages", 201, "internal channel is not sendable");
        skip("POST", "/projects/:id/chat/read", 204, "nothing sent");
      }
    }
  } else {
    skip("GET", "/projects/:id/chat", 200, "no project");
    skip("GET", "/projects/:id/internal-messages", 200, "no project");
  }

  // 14. Socket
  await socketStep(projectId);

  // 15. Tickets
  const tickets = await check("GET", "/tickets", 200, {}, (j) => (Array.isArray(j) ? "" : "not an array"));
  const firstTicket = tickets.ok ? tickets.json[0] : null;
  if (firstTicket?.id) {
    await check("GET", `/tickets/${encodeURIComponent(firstTicket.id)}`, 200, {}, (j) =>
      j?.id === firstTicket.id ? "" : "id does not match",
    );
  } else {
    skip("GET", "/tickets/:id", 200, "no tickets");
  }
  if (MUTATE) {
    await check(
      "POST",
      "/tickets",
      201,
      {
        body: {
          subject: "Smoke test ticket",
          issueType: "Other",
          description: "Created by the live API smoke test.",
        },
      },
      (j) => (typeof j?.ticket?.id === "string" ? "" : "no ticket.id"),
    );
  }

  // 16. Routes the app calls that the backend does not have yet (or forbids for doers)
  const degraded = [
    ["/doer/profile", 404],
    ["/doer/earnings", 404],
    ["/doer/payout-methods", 404],
    ["/doer/offers", 404],
    ["/doer/level", 404],
    ["/doer/referrals", 404],
    ["/doer/resume", 404],
    ["/config/categories", 404],
    ["/users/me/notification-preferences", 403],
  ];
  for (const [path, expected] of degraded) {
    const res = await call("GET", path);
    if (res.status === expected) {
      record("GET", path, expected, res.status, "DEGRADED", "not on backend yet; app shows its fallback");
    } else if (res.status >= 200 && res.status < 300) {
      record("GET", path, expected, res.status, "DEGRADED", "CHANGED: backend now serves this, recheck the adapter");
    } else {
      record("GET", path, expected, res.status, "FAIL", res.error ?? "unexpected status");
    }
  }

  // 17. Sign out, then the refresh token must be dead
  await check("POST", "/auth/logout", 200, { auth: false, body: { refreshToken } });
  await check("POST", "/auth/refresh", 401, { auth: false, body: { refreshToken } });
}

function printTable() {
  const cols = [
    ["#", (r) => String(r.step)],
    ["Method", (r) => r.method],
    ["Path", (r) => r.path],
    ["Expect", (r) => r.expect],
    ["Got", (r) => r.got],
    ["Result", (r) => r.result],
    ["Note", (r) => r.note],
  ];
  const widths = cols.map(([title, get]) =>
    Math.min(60, Math.max(title.length, ...results.map((r) => get(r).length))),
  );
  const fmt = (cells) =>
    cells.map((cell, i) => (cell.length > widths[i] ? `${cell.slice(0, widths[i] - 1)}~` : cell.padEnd(widths[i]))).join("  ");
  console.log("");
  console.log(fmt(cols.map(([title]) => title)));
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (const r of results) console.log(fmt(cols.map(([, get]) => get(r))));
  const count = (kind) => results.filter((r) => r.result === kind).length;
  console.log("");
  console.log(
    `Summary: ${count("PASS")} pass, ${count("FAIL")} fail, ${count("DEGRADED")} degraded (expected), ${count("SKIP")} skipped`,
  );
}

main()
  .catch((cause) => {
    record("-", "script", "-", "-", "FAIL", `unexpected error: ${cause?.message ?? cause}`);
  })
  .finally(() => {
    printTable();
    process.exit(results.some((r) => r.result === "FAIL") ? 1 : 0);
  });
