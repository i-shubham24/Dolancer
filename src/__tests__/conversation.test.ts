import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_BACKEND_MODE", "rest");
  vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/api/v1");
  vi.stubGlobal("__DOLANCER_DEMO__", false);
});

import { ApiError } from "@/lib/api-client";
import type { ChatMessage } from "@/features/chat/api";
import { ChatOutbox, type OutboxItem } from "@/features/chat/outbox";
import { blockedCopy, heldCopy, readTarget, upsertMessage } from "@/features/chat/thread";

const msg = (over: Partial<ChatMessage>): ChatMessage => ({
  id: "m",
  authorId: "u",
  body: "hi",
  createdAt: "2026-12-19T10:00:00.000Z",
  state: "delivered",
  ...over,
});

const item = (id: string): OutboxItem => ({
  clientMessageId: id,
  body: id,
  createdAt: "2026-12-19T10:00:00.000Z",
  files: [],
  attachmentIds: [],
  attachments: [],
});

describe("thread upsert (DL-CH-02)", () => {
  it("replaces the optimistic copy by clientMessageId", () => {
    const local = msg({ id: "cm_1", clientMessageId: "cm_1", local: "sending", isOwn: true });
    const server = msg({ id: "srv-1", clientMessageId: "cm_1", isOwn: true, createdAt: "2026-12-19T10:00:01.000Z" });
    const next = upsertMessage([local], server);
    expect(next).toHaveLength(1);
    expect(next[0]?.id).toBe("srv-1");
    expect(next[0]?.local).toBeUndefined();
  });

  it("updates in place by id and keeps time order", () => {
    const a = msg({ id: "a", createdAt: "2026-12-19T10:00:00.000Z" });
    const b = msg({ id: "b", createdAt: "2026-12-19T10:01:00.000Z", state: "held" });
    const c = msg({ id: "c", createdAt: "2026-12-19T10:00:30.000Z" });
    let list = upsertMessage(upsertMessage([a], b), c);
    expect(list.map((m) => m.id)).toEqual(["a", "c", "b"]);
    list = upsertMessage(list, { ...b, state: "approved" });
    expect(list.map((m) => m.id)).toEqual(["a", "c", "b"]);
    expect(list[2]?.state).toBe("approved");
  });

  it("never lets a late local echo overwrite the server copy", () => {
    const server = msg({ id: "srv", clientMessageId: "cm_1" });
    const list = upsertMessage([server], msg({ id: "cm_1", clientMessageId: "cm_1", local: "sending" }));
    expect(list[0]?.id).toBe("srv");
  });

  it("drops a removed message", () => {
    expect(upsertMessage([msg({ id: "x" })], msg({ id: "x", state: "removed" }))).toEqual([]);
  });

  it("reads up to the newest delivered message from someone else", () => {
    const list = [
      msg({ id: "a" }),
      msg({ id: "b", isOwn: true }),
      msg({ id: "c", state: "held" }),
    ];
    expect(readTarget(list)?.id).toBe("a");
  });
});

describe("outbox order and stable ids (DL-CH-02)", () => {
  it("queues on network failure and resends in order with the same ids", async () => {
    let online = false;
    const sent: string[] = [];
    const events: string[] = [];
    const box = new ChatOutbox(
      "p1:internal",
      async (job) => {
        if (!online) throw new ApiError(0, "offline");
        sent.push(job.clientMessageId);
        return msg({ id: `srv-${job.clientMessageId}`, clientMessageId: job.clientMessageId });
      },
      (e) => events.push(`${e.type}:${e.clientMessageId}`),
      { storage: null, isOnline: () => true },
    );
    await box.submit(item("cm_a"));
    await box.submit(item("cm_b"));
    expect(box.items().map((i) => i.clientMessageId)).toEqual(["cm_a", "cm_b"]);
    online = true;
    await box.flush();
    expect(sent).toEqual(["cm_a", "cm_b"]);
    expect(events.filter((e) => e.startsWith("sent"))).toEqual(["sent:cm_a", "sent:cm_b"]);
  });

  it("reports a server refusal and does not retry it", async () => {
    const deliver = vi.fn().mockRejectedValue(new ApiError(403, "no"));
    const events: string[] = [];
    const box = new ChatOutbox("p1:client", deliver, (e) => events.push(e.type), { storage: null, isOnline: () => true });
    await box.submit(item("cm_x"));
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(events).toEqual(["sending", "rejected"]);
    expect(box.items()).toHaveLength(0);
  });
});

describe("composer and held copy (DL-CH-02)", () => {
  it("explains a read-only thread and a not-started client thread", () => {
    expect(blockedCopy("read_only", "internal")).toMatch(/read-only/);
    expect(blockedCopy("not_started", "client")).toMatch(/opens once work/);
    expect(blockedCopy(null, "client")).toMatch(/client/);
  });

  it("shows the reason on a held own message", () => {
    expect(heldCopy("identity_reveal")).toBe(
      "Blocked for review (personal details about you). Only you and your supervisor can see this.",
    );
    expect(heldCopy("contact_details")).toMatch(/^Blocked for review \(contact details\)/);
  });
});
