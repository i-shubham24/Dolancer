import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_BACKEND_MODE", "rest");
  vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/api/v1");
  vi.stubGlobal("__DOLANCER_DEMO__", false);
});

const refreshAccessToken = vi.fn();
vi.mock("@/lib/api-client", () => ({
  getAccessToken: () => "token",
  onAuthSessionChange: () => () => undefined,
  refreshAccessToken: () => refreshAccessToken(),
}));

import type { Socket } from "socket.io-client";
import {
  __attachSocketForTests,
  __resetRealtimeForTests,
  subscribeToAccountEvents,
  subscribeToThread,
} from "@/lib/realtime";

type Ack = (err: Error | null, ack?: { ok: boolean; error?: { status?: number } }) => void;

/** Just enough of a Socket.IO client: handlers by event, a way to fire them, acked joins. */
function fakeSocket(joinStatuses: number[] = []) {
  const handlers = new Map<string, ((payload: unknown) => void)[]>();
  const joins: string[] = [];
  const sock = {
    connected: true,
    auth: {} as unknown,
    on(event: string, fn: (payload: unknown) => void) {
      handlers.set(event, [...(handlers.get(event) ?? []), fn]);
      return sock;
    },
    emit: vi.fn(),
    timeout: () => ({
      emit: (event: string, payload: { projectId: string }, ack: Ack) => {
        if (event !== "chat:join") return;
        joins.push(payload.projectId);
        const status = joinStatuses.shift() ?? 200;
        ack(null, status === 200 ? { ok: true } : { ok: false, error: { status } });
      },
    }),
    connect: vi.fn(),
    disconnect: vi.fn(),
    removeAllListeners: vi.fn(),
    async fire(event: string, payload: unknown) {
      for (const fn of handlers.get(event) ?? []) await fn(payload);
    },
    joins,
  };
  return sock;
}

const attach = (sock: ReturnType<typeof fakeSocket>) => __attachSocketForTests(sock as unknown as Socket);

describe("realtime (DL-CH-01)", () => {
  afterEach(() => {
    __resetRealtimeForTests();
    refreshAccessToken.mockReset();
    vi.useRealTimers();
  });

  it("never delivers a client-channel event to an internal listener", () => {
    const sock = fakeSocket();
    attach(sock);
    const internal = vi.fn();
    const client = vi.fn();
    subscribeToThread("p1", "internal", { onUpsert: internal });
    subscribeToThread("p1", "client", { onUpsert: client });

    void sock.fire("message:new", { id: "m1", projectId: "p1", channel: "client" });
    expect(client).toHaveBeenCalledTimes(1);
    expect(internal).not.toHaveBeenCalled();

    void sock.fire("message:updated", { id: "m2", projectId: "p1", channel: "internal" });
    expect(internal).toHaveBeenCalledTimes(1);
    expect(client).toHaveBeenCalledTimes(1);
  });

  it("routes message:removed to the thread's onRemoved", () => {
    const sock = fakeSocket();
    attach(sock);
    const onRemoved = vi.fn();
    subscribeToThread("p1", "internal", { onUpsert: vi.fn(), onRemoved });
    void sock.fire("message:removed", { id: "m9", projectId: "p1", channel: "internal" });
    expect(onRemoved).toHaveBeenCalledWith("m9");
  });

  it("refreshes the token and reconnects once on a 401 chat:error", async () => {
    const sock = fakeSocket();
    attach(sock);
    let release!: (t: string) => void;
    refreshAccessToken.mockReturnValue(new Promise<string>((r) => (release = r)));
    const first = sock.fire("chat:error", { status: 401 });
    void sock.fire("chat:error", { status: 401 });
    release("fresh");
    await first;
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(sock.connect).toHaveBeenCalledTimes(1);
    expect(sock.auth).toEqual({ token: "fresh" });
  });

  it("retries the join after a 401 ack", async () => {
    vi.useFakeTimers();
    const sock = fakeSocket([401, 200]);
    attach(sock);
    subscribeToThread("p1", "client", { onUpsert: vi.fn() });
    expect(sock.joins).toEqual(["p1"]);
    await vi.advanceTimersByTimeAsync(300);
    expect(sock.joins).toEqual(["p1", "p1"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sock.joins).toHaveLength(2);
  });

  it("passes notification:new, chat:read and access revocation to account listeners", async () => {
    const sock = fakeSocket();
    attach(sock);
    const seen: string[] = [];
    subscribeToAccountEvents((event) => seen.push(event));
    await sock.fire("notification:new", { id: "n1" });
    await sock.fire("chat:read", { projectId: "p1", channel: "client", unreadCount: 0 });
    await sock.fire("chat:access-revoked", { projectId: "p1" });
    expect(seen).toEqual(["notification:new", "chat:read", "chat:access-revoked"]);
  });
});
