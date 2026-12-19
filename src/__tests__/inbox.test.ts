import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_BACKEND_MODE", "rest");
  vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/api/v1");
  vi.stubGlobal("__DOLANCER_DEMO__", false);
});

import { api } from "@/lib/api-client";
import { qk } from "@/lib/query-keys";
import { fetchInbox, groupInbox, markThreadRead } from "@/features/chat/api";
import { queriesForAccountEvent } from "@/features/notifications/useNotificationPopups";

const row = (channel: "client" | "internal", unreadCount: number, at: string, preview = "hi") => ({
  projectId: "p1",
  projectCode: "CHAT-ACTIVE",
  category: "DESIGN",
  status: "in_progress",
  channel,
  workId: "pd-1",
  last: { id: `${channel}-m`, kind: "message" as const, senderLabel: "Supervisor", isOwn: false, preview, createdAt: at },
  unreadCount,
  updatedAt: at,
});

describe("inbox from the server (DL-CH-06)", () => {
  it("folds both threads of a project into one row with unread per thread", () => {
    const [thread, ...rest] = groupInbox([
      row("client", 2, "2026-12-19T10:00:00.000Z", "client says"),
      row("internal", 1, "2026-12-19T11:00:00.000Z", "supervisor says"),
    ]);
    expect(rest).toEqual([]);
    expect(thread).toMatchObject({
      id: "p1",
      projectId: "p1",
      workId: "pd-1",
      title: "Task CHAT-ACTIVE",
      unread: 3,
      unreadByChannel: { client: 2, internal: 1 },
      updatedAt: "2026-12-19T11:00:00.000Z",
    });
    expect(thread?.last?.body).toBe("supervisor says");
    expect(thread?.last?.channel).toBe("internal");
  });

  it("reads totalUnread from GET /chat/inbox", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ items: [row("client", 2, "2026-12-19T10:00:00.000Z")], totalUnread: 2 });
    const inbox = await fetchInbox();
    expect(api.get).toHaveBeenCalledWith("/chat/inbox");
    expect(inbox.totalUnread).toBe(2);
    expect(inbox.threads).toHaveLength(1);
  });

  it("marks a thread read with its channel and the newest message id", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue(undefined);
    await markThreadRead("p1", "client", "m7");
    expect(post).toHaveBeenCalledWith("/projects/p1/chat/read", { channel: "client", lastReadMessageId: "m7" });
  });

  it("refetches the inbox (and so the badge) on chat:read from another device", () => {
    expect(queriesForAccountEvent("chat:read")).toEqual([qk.work.inbox()]);
    expect(queriesForAccountEvent("notification:new")).toEqual([qk.notifications.all(), qk.work.inbox()]);
  });
});
