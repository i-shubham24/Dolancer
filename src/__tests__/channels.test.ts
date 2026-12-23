import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_BACKEND_MODE", "rest");
  vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/api/v1");
  vi.stubGlobal("__DOLANCER_DEMO__", false);
});

import { api } from "@/lib/api-client";
import { fetchChatMeta, fetchThreadPage, mapChatMessage, postThreadMessage, type ChatMeta } from "@/features/chat/api";
import { defaultChannel, heldCopy, readableChannels } from "@/features/chat/thread";

const meta = (over: Partial<ChatMeta["channels"]["client"]> = {}): ChatMeta => ({
  readOnly: false,
  channels: {
    client: { canRead: true, canSend: true, blockedReason: null, ...over },
    internal: { canRead: true, canSend: true, blockedReason: null },
  },
});

describe("client and supervisor threads (DL-CH-04)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("posts the client tab to /messages and the supervisor tab to /internal-messages", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ id: "m1", body: "hi", createdAt: "2026-12-19T10:00:00.000Z", status: "sent" });
    await postThreadMessage("p1", "client", " hi ", "cm_1");
    await postThreadMessage("p1", "internal", "hi", "cm_2", ["a1"]);
    expect(post.mock.calls[0]).toEqual(["/projects/p1/messages", { body: "hi", clientMessageId: "cm_1" }]);
    expect(post.mock.calls[1]).toEqual(["/projects/p1/internal-messages", { body: "hi", clientMessageId: "cm_2", attachmentIds: ["a1"] }]);
  });

  it("pages each thread from its own path, 50 at a time", async () => {
    const get = vi.spyOn(api, "get").mockResolvedValue({ messages: [], nextCursor: null, hasMore: false });
    await fetchThreadPage("p1", "client");
    await fetchThreadPage("p1", "internal", "m9");
    expect(get.mock.calls[0]?.[0]).toBe("/projects/p1/messages?limit=50");
    expect(get.mock.calls[1]?.[0]).toBe("/projects/p1/internal-messages?limit=50&before=m9");
  });

  it("reads blockedReason from chat meta and turns sending off when read-only", async () => {
    vi.spyOn(api, "get").mockResolvedValue({
      readOnly: true,
      channels: { client: { canRead: true, canSend: true, blockedReason: null }, internal: { canRead: false, canSend: false } },
    });
    const m = await fetchChatMeta("p1");
    expect(m.channels.client).toEqual({ canRead: true, canSend: false, blockedReason: "read_only" });
    expect(readableChannels(m)).toEqual(["client"]);
  });

  it("opens the client tab once work is underway, the supervisor tab before", () => {
    expect(defaultChannel(meta())).toBe("client");
    expect(defaultChannel(meta({ canSend: false, blockedReason: "not_started" }))).toBe("internal");
    expect(defaultChannel(meta({ canRead: false }))).toBe("internal");
  });

  it("shows the reason on an identity_reveal hold in the client thread", () => {
    const m = mapChatMessage("p1", {
      id: "m1",
      body: "I am Priya from Pune",
      createdAt: "2026-12-19T10:00:00.000Z",
      status: "in_review",
      heldReason: "identity_reveal",
      channel: "client",
      sender: { role: "expert", isOwn: true },
    });
    expect(m.state).toBe("held");
    expect(m.channel).toBe("client");
    expect(heldCopy(m.heldReason)).toMatch(/personal details about you/);
  });

  it("labels other experts with their code and never names the client", () => {
    const expert = mapChatMessage("p1", {
      id: "e",
      body: "x",
      createdAt: "2026-12-19T10:00:00.000Z",
      sender: { role: "expert", label: "Writing Expert", doerCode: "D-1002", isOwn: false },
    });
    const client = mapChatMessage("p1", {
      id: "c",
      body: "x",
      createdAt: "2026-12-19T10:00:00.000Z",
      sender: { role: "client", label: "Asha Verma", isOwn: false },
    });
    expect(expert.senderLabel).toBe("Writing Expert · D-1002");
    expect(client.senderLabel).toBe("Client");
  });
});
