import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_BACKEND_MODE", "rest");
  vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/api/v1");
  vi.stubGlobal("__DOLANCER_DEMO__", false);
});

import {
  ApiError,
  NOT_AVAILABLE_YET,
  ROUTE_NOT_FOUND,
  api,
  clearStoredSession,
  getSignupContext,
  readStoredSession,
  refreshAccessToken,
  setSignupContext,
  setStoredSession,
} from "@/lib/api-client";
import { isRouteMissing, resetMissingRoutes, withRouteFallback } from "@/lib/backend-capabilities";
import { normalizeCategorySlug, partCategorySlug, portfolioFromMe, profileFromMe, type MeDto } from "@/api/adapters";
import { fetchProject, fetchProjects, mapProject } from "@/features/work/api";
import {
  completeDoerSignup,
  GOOGLE_NOT_AVAILABLE,
  personalInfoBody,
  registerDoerBody,
  signInWithGoogle,
  signOut,
  updateProfileBasics,
  verifyEmailOtp,
} from "@/features/auth/api";
import { fetchGateState, fetchProfile } from "@/features/dashboard/api";
import { fetchSkills, localCategories } from "@/features/skills/api";
import { fetchLevel, fetchPortfolio } from "@/features/profile/api";
import { fetchInbox, fetchMessagePage, mapInboxThreads } from "@/features/chat/api";
import { fetchPool } from "@/features/pool/api";
import { fetchResume } from "@/features/resume/api";
import { fetchKycStatus } from "@/features/verification/api";
import { fetchLessons } from "@/features/training/api";
import { fetchNotifications, fetchNotificationPreferences } from "@/features/notifications/api";
import { fetchTickets, openTicket } from "@/features/tickets/api";
import { shouldRetryQuery } from "@/lib/query-client";
import { toUserError } from "@/lib/user-error";
import { chatErrorNeedsRefresh } from "@/lib/realtime";

/*
 * Fixtures are copied from the backend team's main (78eb657), not invented:
 * - WORK_ITEM: `doer-work.mapper.spec.ts` "maps a row to the doer-facing item".
 * - READINESS_NEW: `doer.service.spec.ts` "gives a new doer with no profile a working checklist".
 * - VERIFICATION: `doer.service.ts` getVerification.
 * - ME: `auth.service.ts` getMe / sanitizeUser (user row + doerProfile, decimals as strings).
 * - Chat: `chat.service.ts` getHistory, `chat-inbox.service.ts` InboxItem, `chat.serializer.ts`.
 * - Errors: `global-exception.filter.ts` body; Nest's router answers a missing route with
 *   404 "Cannot GET /api/v1/...".
 */

const WORK_ITEM = {
  id: "11111111-1111-4111-8111-111111111111",
  projectId: "22222222-2222-4222-8222-222222222222",
  projectCode: "AX-000123",
  category: "GRAPHIC_DESIGN",
  discipline: "Design",
  doerStatus: "not_started",
  projectStatus: "in_progress",
  started: false,
  startedAt: null,
  workingLink: "https://docs.example/doc",
  workingLinkReady: true,
  stageNote: null,
  progressPercent: null,
  qcBounceCount: 0,
  lastBounceReason: null,
  revisionCount: 0,
  revisionReason: null,
  payoutInrMinor: 1_800_000,
  payoutStatus: "queued",
  brief: "Three logo concepts",
  deadlineUtc: "2026-12-20T00:00:00.000Z",
  supervisor: { firstName: "Priya" },
  client: { label: "Client" },
  requiredTraining: [],
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-03T10:00:00.000Z",
};

const READINESS_NEW = {
  prompt: "Want to start earning? Get verified.",
  eligibleForOffers: false,
  items: [
    { key: "profile", label: "Complete your profile", done: false },
    { key: "portfolio", label: "Add a portfolio item", done: false },
    { key: "verification", label: "Verify your identity", done: false, state: "UNVERIFIED" },
    { key: "payout", label: "Add payout details", done: false },
  ],
  done: 0,
  total: 4,
  training: { recommendedModules: 0, completed: 0, gating: false },
};

const VERIFICATION = {
  status: "VERIFIED",
  rejectedReason: null,
  submittedAt: null,
  verifiedAt: "2026-12-05T00:00:00.000Z",
  documents: [],
  panLast4: null,
  payoutMethodOnFile: false,
};

const ME: MeDto = {
  id: "33333333-3333-4333-8333-333333333333",
  role: "DOER",
  email: "doer@example.com",
  phoneE164: "+919876543210",
  fullName: "Jane Doe",
  firstName: "Jane",
  lastName: "Doe",
  timezone: "Asia/Kolkata",
  status: "ACTIVE",
  name: "Jane Doe",
  doerProfile: {
    doerCode: "R-1042",
    fields: ["design"],
    subCategories: ["logo-design"],
    experienceTier: "INTERMEDIATE",
    yearsExperience: 3,
    portfolioItems: [{ url: "https://behance.net/jane", title: "Logos" }, { url: "http://insecure.example" }, "junk"],
    verificationStatus: "UNVERIFIED",
    level: 2,
    projectsCompleted: 7,
    averageRating: "4.50",
    availability: "BUSY",
  },
};

const TOKENS = { accessToken: "access-1", refreshToken: "refresh-1", tokenType: "Bearer", expiresIn: 86400 };

type Call = { method: string; path: string; search: string; body: unknown; headers: Headers };
type Route = { method: string; path: string | RegExp; status?: number; body?: unknown };

function json(status: number, body: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Answers like backend main: listed routes, and Nest's 404 for every other route. */
function stubBackend(routes: Route[]): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = (init?.method ?? "GET").toUpperCase();
      const path = url.pathname.replace(/^\/api\/v1/, "");
      let body: unknown = init?.body;
      if (typeof body === "string") body = JSON.parse(body);
      calls.push({ method, path, search: url.search, body, headers: new Headers(init?.headers) });
      const match = routes.find(
        (r) => r.method === method && (typeof r.path === "string" ? r.path === path : r.path.test(path)),
      );
      if (!match) {
        return json(404, {
          success: false,
          statusCode: 404,
          message: `Cannot ${method} ${url.pathname}`,
          error: "Not Found",
          path: url.pathname,
          timestamp: new Date().toISOString(),
        });
      }
      return json(match.status ?? 200, match.body);
    }),
  );
  return calls;
}

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    key: () => null,
    length: 0,
    clear: () => store.clear(),
  };
}

function signIn(refreshToken: string | null = "refresh-1") {
  setStoredSession({ accessToken: "access-1", refreshToken, user: { id: ME.id, email: ME.email, role: "DOER" } });
}

beforeEach(() => {
  vi.stubGlobal("sessionStorage", memoryStorage());
  resetMissingRoutes();
});

afterEach(() => {
  clearStoredSession();
  vi.unstubAllGlobals();
  vi.stubGlobal("__DOLANCER_DEMO__", false);
});

describe("errors: a missing route is told apart from a missing record", () => {
  it("tags Nest's 'Cannot GET' 404 as ROUTE_NOT_FOUND with honest copy", async () => {
    stubBackend([]);
    const error = await api.get("/doer/profile").catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe(ROUTE_NOT_FOUND);
    expect((error as ApiError).message).toBe(NOT_AVAILABLE_YET);
    expect(isRouteMissing(error)).toBe(true);
    expect(toUserError(error, "fallback")).toBe(NOT_AVAILABLE_YET);
  });

  it("keeps a record 404 ('Work not found') as a plain not-found", async () => {
    stubBackend([{ method: "GET", path: /^\/doer\/projects\/.+/, status: 404, body: { statusCode: 404, message: "Work not found" } }]);
    signIn();
    const error = await api.get("/doer/projects/abc").catch((cause: unknown) => cause);
    expect((error as ApiError).code).toBeNull();
    expect(isRouteMissing(error)).toBe(false);
    await expect(fetchProject("abc")).resolves.toBeNull();
  });

  it("falls back once per visit and rethrows anything that is not a missing route", async () => {
    stubBackend([]);
    const primary = vi.fn(() => api.get<string>("/doer/level"));
    await expect(withRouteFallback("probe", primary, () => "fallback")).resolves.toBe("fallback");
    await expect(withRouteFallback("probe", primary, () => "fallback")).resolves.toBe("fallback");
    expect(primary).toHaveBeenCalledTimes(1);
    await expect(
      withRouteFallback("other", () => Promise.reject(new ApiError(500, "boom")), () => "x"),
    ).rejects.toThrow("boom");
  });

  it("does not retry 4xx queries, retries a network or server error once", () => {
    expect(shouldRetryQuery(0, new ApiError(404, "x", ROUTE_NOT_FOUND))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError(400, "x"))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError(429, "x"))).toBe(true);
    expect(shouldRetryQuery(0, new ApiError(503, "x"))).toBe(true);
    expect(shouldRetryQuery(0, new TypeError("Failed to fetch"))).toBe(true);
    expect(shouldRetryQuery(1, new ApiError(503, "x"))).toBe(false);
  });
});

describe("auth against main: OTP, passwordless register, refresh, logout", () => {
  it("verify-code for an existing doer stores the session from the response", async () => {
    stubBackend([{ method: "POST", path: "/auth/verify-code", body: { verified: true, userExists: true, user: ME, ...TOKENS } }]);
    await expect(verifyEmailOtp("doer@example.com", "123123")).resolves.toEqual({ status: "authenticated" });
    expect(readStoredSession()?.accessToken).toBe("access-1");
    expect(readStoredSession()?.refreshToken).toBe("refresh-1");
  });

  it("a new email signs up with exactly the RegisterDto fields and no profile PATCH", async () => {
    setSignupContext("", "new@example.com", 1800);
    const calls = stubBackend([
      { method: "POST", path: "/auth/register", status: 201, body: { message: "Registration successful", user: { ...ME, email: "new@example.com" }, ...TOKENS } },
    ]);
    await completeDoerSignup({
      consent: { adult: true, terms: true, privacy: true },
      fullName: " Jane Doe ",
      phoneE164: "+919876543210",
      whatsappE164: "+919876543210",
      dateOfBirth: "1998-04-02",
      country: "IN",
      timezone: "Asia/Kolkata",
      fields: ["design"],
      subCategories: ["logo-design"],
      experienceTier: "INTERMEDIATE",
      yearsExperience: 3,
      portfolioUrl: "https://behance.net/jane",
    });
    const register = calls.find((c) => c.path === "/auth/register");
    expect(register?.headers.get("Authorization")).toBeNull();
    expect(Object.keys(register?.body as object).sort()).toEqual(
      ["dateOfBirth", "email", "experienceTier", "fields", "fullName", "phoneE164", "role", "subCategories", "timezone", "yearsExperience"].sort(),
    );
    expect(register?.body).toEqual(expect.objectContaining({ email: "new@example.com", role: "DOER", fullName: "Jane Doe" }));
    expect(calls.some((c) => c.path === "/auth/signup" || c.path === "/doer/profile" || c.path === "/doer/terms/accept")).toBe(false);
    // The portfolio route is missing on main: tried once, and the signup still succeeds.
    expect(calls.filter((c) => c.path === "/doer/portfolio")).toHaveLength(1);
    expect(readStoredSession()?.user.role).toBe("DOER");
    expect(getSignupContext()).toBeNull();
  });

  it("registerDoerBody and personalInfoBody stay inside the backend DTOs", () => {
    const body = registerDoerBody({
      email: "A@Example.com ",
      fullName: "Jane",
      phoneE164: "+919876543210",
      dateOfBirth: "1998-04-02",
      timezone: "Asia/Kolkata",
      fields: [],
      subCategories: [],
      experienceTier: "NEW",
      yearsExperience: 2.7,
    });
    expect(body.email).toBe("a@example.com");
    expect(body.yearsExperience).toBe(2);
    expect(personalInfoBody({ fullName: "Jane" })).toEqual({ fullName: "Jane" });
    expect(personalInfoBody({ fullName: "Jane", whatsappE164: "+919876543210" })).toEqual({ fullName: "Jane", phoneE164: "+919876543210" });
  });

  it("refresh sends { refreshToken }, accepts { accessToken } only, reads /auth/me and keeps the token", async () => {
    const storage = memoryStorage();
    storage.setItem("dolancer.refresh", "refresh-1");
    vi.stubGlobal("sessionStorage", storage);
    const calls = stubBackend([
      { method: "POST", path: "/auth/refresh", body: { accessToken: "access-2" } },
      { method: "GET", path: "/auth/me", body: ME },
    ]);
    await expect(refreshAccessToken()).resolves.toBe("access-2");
    expect(calls[0]!.body).toEqual({ refreshToken: "refresh-1" });
    expect(readStoredSession()?.refreshToken).toBe("refresh-1");
    expect(storage.store.get("dolancer.refresh")).toBe("refresh-1");
  });

  it("refresh with no refresh token sends nothing (an empty body is a 400 on main)", async () => {
    const calls = stubBackend([]);
    await expect(refreshAccessToken()).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("logout sends the refresh token, and sends nothing without one", async () => {
    let calls = stubBackend([{ method: "POST", path: "/auth/logout", body: { success: true } }]);
    signIn("refresh-1");
    await signOut();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toEqual({ refreshToken: "refresh-1" });

    calls = stubBackend([]);
    signIn(null);
    await signOut();
    expect(calls).toHaveLength(0);
    expect(readStoredSession()).toBeNull();
  });

  it("Google sign-in sends no request (main needs a Google idToken and answers 501)", async () => {
    const calls = stubBackend([]);
    await expect(signInWithGoogle()).rejects.toThrow(GOOGLE_NOT_AVAILABLE);
    expect(calls).toHaveLength(0);
  });
});

describe("doer work: GET /doer/projects on main", () => {
  it("maps the backend work item exactly", () => {
    const project = mapProject(WORK_ITEM);
    expect(project).toEqual(
      expect.objectContaining({
        id: WORK_ITEM.id,
        projectId: WORK_ITEM.projectId,
        category: "design",
        status: "in_progress",
        doerStatus: "not_started",
        workingDocUrl: "https://docs.example/doc",
        payoutPaise: 1_800_000,
        brief: "Three logo concepts",
        deliveryAt: "2026-12-20T00:00:00.000Z",
        qcBounceCount: 0,
        revisionCount: 0,
      }),
    );
  });

  it.each([
    ["Writing", "writing"],
    ["Design", "design"],
    ["Media", "creative"],
    ["Development", "it"],
    ["Automation", "ai"],
    ["Marketing", "marketing"],
    ["Research", "research"],
    ["Other", "other"],
    ["Design Expert", "design"],
    ["development", "it"],
  ])("discipline %s shows as %s", (discipline, slug) => {
    expect(normalizeCategorySlug(discipline)).toBe(slug);
    expect(mapProject({ ...WORK_ITEM, discipline, category: "OTHER" }).category).toBe(slug);
  });

  it("a blank discipline falls back to the project category", () => {
    expect(partCategorySlug("", "CONTENT_WRITING")).toBe("writing");
    expect(partCategorySlug("  ", "VIDEO_EDITING")).toBe("creative");
    expect(partCategorySlug(null, "AI_AUTOMATION")).toBe("ai");
    expect(mapProject({ ...WORK_ITEM, discipline: "", category: "WEBSITE_DEVELOPMENT" }).category).toBe("it");
  });

  it("reads every page with the allowed query fields only", async () => {
    const second = { ...WORK_ITEM, id: "44444444-4444-4444-8444-444444444444", createdAt: "2026-11-01T10:00:00.000Z" };
    const calls = stubBackend([
      {
        method: "GET",
        path: "/doer/projects",
        body: { items: [WORK_ITEM], nextCursor: WORK_ITEM.id },
      },
    ]);
    // The second page answers differently: swap the stub after the first call.
    const fetchMock = vi.mocked(fetch);
    const first = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).includes("cursor=")) {
        calls.push({ method: "GET", path: "/doer/projects", search: new URL(String(input)).search, body: undefined, headers: new Headers() });
        return json(200, { items: [second], nextCursor: null });
      }
      return first(input, init);
    });
    signIn();
    const projects = await fetchProjects("active");
    expect(projects.map((p) => p.id)).toEqual([WORK_ITEM.id, second.id]);
    const params = calls.map((c) => new URLSearchParams(c.search));
    expect([...params[0]!.keys()].sort()).toEqual(["bucket", "limit"]);
    expect(params[0]!.get("limit")).toBe("100");
    expect(params[1]!.get("cursor")).toBe(WORK_ITEM.id);
  });
});

describe("readiness, verification and training on main", () => {
  it("maps the new-doer checklist", async () => {
    stubBackend([{ method: "GET", path: "/doer/readiness", body: READINESS_NEW }]);
    signIn();
    await expect(fetchGateState()).resolves.toEqual(
      expect.objectContaining({ kycDone: false, stepsDone: 0, totalSteps: 4, unlocked: false, verificationState: "UNVERIFIED" }),
    );
  });

  it("maps VERIFIED to approved and UNVERIFIED to pending", async () => {
    stubBackend([{ method: "GET", path: "/doer/verification", body: VERIFICATION }]);
    signIn();
    await expect(fetchKycStatus()).resolves.toBe("approved");
    stubBackend([{ method: "GET", path: "/doer/verification", body: { ...VERIFICATION, status: "UNVERIFIED", verifiedAt: null } }]);
    await expect(fetchKycStatus()).resolves.toBe("pending");
  });

  it("reads the empty training list", async () => {
    stubBackend([{ method: "GET", path: "/doer/training", body: { items: [] } }]);
    signIn();
    await expect(fetchLessons()).resolves.toEqual([]);
  });
});

describe("profile reads fall back to /auth/me while /doer/profile is missing", () => {
  it("adapters read the sanitized user and its doerProfile", () => {
    expect(profileFromMe(ME)).toEqual({ fullName: "Jane Doe", whatsappE164: "+919876543210", country: null, availability: "BUSY" });
    expect(portfolioFromMe(ME)).toEqual([{ id: "portfolio-0", type: "link", url: "https://behance.net/jane", title: "Logos" }]);
    expect(profileFromMe({ id: "x", email: "x", role: "DOER", firstName: "Ravi", lastName: null }).fullName).toBe("Ravi");
  });

  it("dashboard profile, level and portfolio come from /auth/me", async () => {
    const calls = stubBackend([{ method: "GET", path: "/auth/me", body: ME }]);
    signIn();
    await expect(fetchProfile()).resolves.toEqual(
      expect.objectContaining({ full_name: "Jane Doe", whatsapp: "+919876543210", availability: "busy", available: false }),
    );
    await expect(fetchLevel()).resolves.toEqual(expect.objectContaining({ level: 2, count: 7, average: 4.5 }));
    await expect(fetchPortfolio()).resolves.toEqual([expect.objectContaining({ id: "portfolio-0", url: "https://behance.net/jane" })]);
    // The missing /doer/profile route is asked once, then skipped for the visit.
    expect(calls.filter((c) => c.path === "/doer/profile")).toHaveLength(1);
  });

  it("skills use the local list with the same slugs and the saved sub-categories", async () => {
    stubBackend([{ method: "GET", path: "/auth/me", body: ME }]);
    signIn();
    const skills = await fetchSkills();
    expect(skills.length).toBe(localCategories().categories!.flatMap((c) => c.subCategories ?? []).length);
    expect(skills.filter((s) => s.selected).map((s) => s.id)).toEqual(["logo-design"]);
    expect(skills.find((s) => s.id === "logo-design")?.categorySlug).toBe("design");
  });

  it("name and WhatsApp save through PUT /users/me/personal-info", async () => {
    const calls = stubBackend([{ method: "PUT", path: "/users/me/personal-info", body: { success: true } }]);
    signIn();
    await updateProfileBasics({ fullName: "Jane Doe", whatsapp: "+91 98765 43210" });
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toEqual({ fullName: "Jane Doe", phoneE164: "+919876543210" });
  });
});

describe("chat on main: inbox, history, socket errors", () => {
  const inboxItem = (channel: "internal" | "client") => ({
    projectId: WORK_ITEM.projectId,
    projectCode: "AX-000123",
    title: null,
    category: "GRAPHIC_DESIGN",
    status: "in_progress",
    channel,
    last: { id: "m-1", kind: "message" as const, senderLabel: "Supervisor", isOwn: false, preview: "Please share the draft", createdAt: "2026-12-04T09:00:00.000Z" },
    unreadCount: 1,
    updatedAt: "2026-12-04T09:00:00.000Z",
    workId: WORK_ITEM.id,
  });

  it("builds the inbox from GET /chat/inbox, internal threads only", async () => {
    const calls = stubBackend([
      { method: "GET", path: "/doer/projects", body: { items: [WORK_ITEM], nextCursor: null } },
      { method: "GET", path: "/chat/inbox", body: { items: [inboxItem("client"), inboxItem("internal")], totalUnread: 2 } },
    ]);
    signIn();
    const threads = await fetchInbox();
    expect(threads).toHaveLength(1);
    expect(threads[0]!).toEqual(
      expect.objectContaining({
        id: WORK_ITEM.projectId,
        projectId: WORK_ITEM.projectId,
        workId: WORK_ITEM.id,
        title: "Three logo concepts",
        workingDocUrl: "https://docs.example/doc",
      }),
    );
    expect(threads[0]!.last).toEqual(expect.objectContaining({ body: "Please share the draft", senderLabel: "Supervisor", isOwn: false }));
    // One inbox call instead of one history call per project.
    expect(calls.some((c) => c.path.endsWith("/internal-messages"))).toBe(false);
  });

  it("a thread with no matching work row is named by its category", () => {
    const [thread = null] = mapInboxThreads([{ ...inboxItem("internal"), workId: undefined, category: "CONTENT_WRITING" }], []);
    expect(thread?.category).toBe("writing");
    expect(thread?.title).toBe("writing task");
    expect(thread?.status).toBe("in_progress");
  });

  it("reads one history page as getHistory returns it", async () => {
    const calls = stubBackend([
      {
        method: "GET",
        path: `/projects/${WORK_ITEM.projectId}/internal-messages`,
        body: {
          channel: "internal",
          messages: [
            {
              id: "m-1",
              projectId: WORK_ITEM.projectId,
              channel: "internal",
              kind: "message",
              sender: { role: "coordinator", label: "Supervisor", isOwn: false },
              body: "Hi",
              status: "sent",
              attachments: [{ id: "a-1", fileName: "brief.pdf", fileType: "application/pdf", fileSize: 10, downloadPath: "/api/v1/x" }],
              createdAt: "2026-12-04T09:00:00.000Z",
            },
          ],
          hasMore: true,
          nextCursor: "m-1",
          readOnly: false,
          canSend: true,
        },
      },
    ]);
    signIn();
    const page = await fetchMessagePage(WORK_ITEM.projectId, { limit: 100 });
    expect(new URLSearchParams(calls[0]!.search).get("limit")).toBe("100");
    expect(page.nextCursor).toBe("m-1");
    expect(page.messages[0]!).toEqual(expect.objectContaining({ senderLabel: "Supervisor", state: "delivered" }));
    expect(page.messages[0]!.attachments?.[0]).toEqual(expect.objectContaining({ filename: "brief.pdf", mimeType: "application/pdf" }));
  });

  it("a chat:error 401 asks for a token refresh", () => {
    expect(chatErrorNeedsRefresh({ status: 401, message: "Unauthorized" })).toBe(true);
    expect(chatErrorNeedsRefresh({ status: 500 })).toBe(false);
    expect(chatErrorNeedsRefresh(null)).toBe(false);
  });
});

describe("routes main does not have degrade quietly", () => {
  it("offers and the open pool read as empty", async () => {
    stubBackend([]);
    signIn();
    await expect(fetchPool({ sort: "newest" })).resolves.toEqual({ items: [], nextCursor: null });
  });

  it("resume reads as not sent yet", async () => {
    stubBackend([]);
    signIn();
    await expect(fetchResume()).resolves.toEqual(expect.objectContaining({ status: "none", file: null, links: [] }));
  });

  it("doer notification preferences (client-only on main, 403) say not available", async () => {
    stubBackend([{ method: "GET", path: "/users/me/notification-preferences", status: 403, body: { statusCode: 403, message: "Access denied" } }]);
    signIn();
    await expect(fetchNotificationPreferences()).resolves.toEqual(expect.objectContaining({ available: false }));
  });
});

describe("notifications and tickets on main", () => {
  it("maps the notifications list", async () => {
    stubBackend([
      {
        method: "GET",
        path: "/notifications",
        body: {
          notifications: [
            { id: "n-1", userId: ME.id, category: "messages", title: "New message", message: "1 new message", projectId: WORK_ITEM.projectId, projectTitle: null, actionRoute: `/work/${WORK_ITEM.id}`, isRead: false, createdAt: "2026-12-04T09:00:00.000Z" },
            { id: "n-2", userId: ME.id, category: "system", title: "Read one", message: "x", projectId: null, projectTitle: null, actionRoute: null, isRead: true, createdAt: "2026-12-03T09:00:00.000Z" },
          ],
          unreadCount: 1,
          total: 2,
          page: 1,
          limit: 20,
        },
      },
    ]);
    signIn();
    const rows = await fetchNotifications();
    expect(rows[0]!).toEqual(expect.objectContaining({ title: "New message", deepLink: `/work/${WORK_ITEM.id}`, readAt: null }));
    expect(rows[1]!.readAt).toBe("2026-12-03T09:00:00.000Z");
  });

  it("lists tickets (a plain array) and creates one with CreateTicketDto", async () => {
    const ticket = { id: "t-1", userId: ME.id, projectId: null, projectTitle: null, issueType: "Other", subject: "Payout question", description: "Where is my payout for last week?", status: "Under Investigation", createdAt: "2026-12-04T09:00:00.000Z", updatedAt: "2026-12-04T09:00:00.000Z" };
    const calls = stubBackend([
      { method: "GET", path: "/tickets", body: [ticket] },
      { method: "POST", path: "/tickets", status: 201, body: { success: true, message: "ok", ticket } },
    ]);
    signIn();
    await expect(fetchTickets()).resolves.toEqual([expect.objectContaining({ id: "t-1", status: "open", category: "Other" })]);
    await expect(openTicket({ subject: "Payout question", category: "other", body: "Where is my payout for last week?" })).resolves.toBe("t-1");
    expect(Object.keys(calls[1]!.body as object).sort()).toEqual(["description", "issueType", "subject"]);
  });

  it("never sends a ticket CreateTicketDto would reject for length", async () => {
    const calls = stubBackend([]);
    signIn();
    await expect(openTicket({ subject: "Help", category: "other", body: "Where is my payout?" })).rejects.toThrow(/at least 5/);
    await expect(openTicket({ subject: "Payout", category: "other", body: "Where?" })).rejects.toThrow(/at least 10/);
    expect(calls).toHaveLength(0);
  });
});
