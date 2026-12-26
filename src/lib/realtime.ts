import { useEffect } from "react";
import { io, type Socket } from "socket.io-client";
import { getAccessToken, onAuthSessionChange, refreshAccessToken } from "./api-client";
import { isDemo } from "./demo-mode";
import { env } from "./env";

/**
 * Socket.IO client for `${socketOrigin}/chat` (contract: assignX docs/chat-api-contract.md).
 *
 * The server authenticates the handshake token and keeps one room per project, channel
 * and audience, so a doer only ever receives messages they may read. Here events are
 * dispatched by project and channel, so a client-thread message never reaches the
 * supervisor thread on screen, and the other way round.
 */

export type ChatChannel = "client" | "internal";

/** `chat:error` `{ status: 401 }` means the handshake token was refused or expired. */
export function chatErrorNeedsRefresh(payload: unknown): boolean {
  return Boolean(payload && typeof payload === "object" && (payload as { status?: unknown }).status === 401);
}

export interface StreamHandlers {
  /** A new or changed message (upsert by id or clientMessageId). */
  onUpsert: (payload: unknown) => void;
  /** One of the doer's own held messages was removed by the supervisor. */
  onRemoved?: (id: string) => void;
}

/** `project:updated`: the project's status or read-only state changed. */
export interface ProjectUpdatedEvent {
  projectId: string;
  projectCode: string;
  status: string;
  readOnly: boolean;
}

/** `chat:read`: this doer read a thread on another device. */
export interface ChatReadEvent {
  projectId: string;
  channel: ChatChannel;
  unreadCount: number;
}

type GlobalEvent = "notification:new" | "chat:read" | "project:updated" | "chat:access-revoked";

interface JoinAck {
  ok: boolean;
  error?: { status?: number };
}

let socket: Socket | null = null;
let refreshing = false;
const roomCounts = new Map<string, number>();
const threadListeners = new Map<string, Set<StreamHandlers>>();
const projectListeners = new Map<string, Set<(event: "updated" | "revoked") => void>>();
const globalListeners = new Set<(event: GlobalEvent, payload: unknown) => void>();

const threadKey = (projectId: string, channel: ChatChannel) => `${projectId}:${channel}`;

function record(payload: unknown): Record<string, unknown> | null {
  return payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
}

/**
 * Joins a project's rooms and checks the ack. A 401 (authentication still running),
 * a 429 or a timeout is retried with backoff while the room is still wanted.
 */
function emitJoin(projectId: string, attempt = 0) {
  const s = socket;
  if (!s?.connected) return;
  s.timeout(5000).emit("chat:join", { projectId }, (err: Error | null, ack?: JoinAck) => {
    if (!roomCounts.has(projectId) || socket !== s || !s.connected) return;
    const status = err ? 0 : ack?.ok ? 200 : (ack?.error?.status ?? 0);
    if (status === 200) return;
    if ((status === 401 || status === 429 || status === 0) && attempt < 5) {
      setTimeout(() => emitJoin(projectId, attempt + 1), 300 * 2 ** attempt);
    }
  });
}

function wireSocket(created: Socket): Socket {
  socket = created;

  socket.on("connect", () => {
    for (const [projectId, count] of roomCounts.entries()) {
      if (count > 0) emitJoin(projectId);
    }
  });

  // 401 from the gateway (expired or revoked token): refresh once, then reconnect.
  socket.on("chat:error", async (err: unknown) => {
    if (!chatErrorNeedsRefresh(err) || refreshing) return;
    refreshing = true;
    try {
      const token = await refreshAccessToken();
      if (token && socket) {
        socket.auth = { token };
        socket.connect();
      }
    } catch {
      // Signed out: onAuthSessionChange closes the socket.
    } finally {
      refreshing = false;
    }
  });

  const dispatch = (payload: unknown, kind: "upsert" | "removed") => {
    const r = record(payload);
    const projectId = typeof r?.projectId === "string" ? r.projectId : null;
    const channel = r?.channel === "client" || r?.channel === "internal" ? r.channel : null;
    if (!projectId || !channel) return;
    for (const handlers of threadListeners.get(threadKey(projectId, channel)) ?? []) {
      if (kind === "upsert") handlers.onUpsert(payload);
      else if (typeof r?.id === "string") handlers.onRemoved?.(r.id);
    }
  };
  socket.on("message:new", (payload: unknown) => dispatch(payload, "upsert"));
  socket.on("message:updated", (payload: unknown) => dispatch(payload, "upsert"));
  socket.on("message:removed", (payload: unknown) => dispatch(payload, "removed"));

  const project = (event: "updated" | "revoked") => (payload: unknown) => {
    const r = record(payload);
    if (typeof r?.projectId !== "string") return;
    for (const listener of projectListeners.get(r.projectId) ?? []) listener(event);
  };
  socket.on("project:updated", project("updated"));
  socket.on("chat:access-revoked", project("revoked"));

  for (const event of ["notification:new", "chat:read", "project:updated", "chat:access-revoked"] as const) {
    socket.on(event, (payload: unknown) => {
      for (const listener of globalListeners) listener(event, payload);
    });
  }

  return socket;
}

function getSocket(): Socket | null {
  if (socket) return socket;
  if (isDemo() || !env.socketOrigin) return null;
  if (!getAccessToken()) return null;
  return wireSocket(
    io(`${env.socketOrigin}/chat`, {
      auth: (cb) => cb({ token: getAccessToken() }),
      withCredentials: true,
      transports: ["websocket", "polling"],
      autoConnect: true,
    }),
  );
}

onAuthSessionChange((session) => {
  if (!session) {
    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }
    return;
  }
  if (socket) {
    socket.auth = { token: session.accessToken };
    if (socket.connected) socket.disconnect().connect();
    else socket.connect();
  } else if (roomCounts.size > 0 || globalListeners.size > 0) {
    getSocket();
  }
});

function retainRoom(projectId: string): () => void {
  const activeSocket = getSocket();
  const next = (roomCounts.get(projectId) ?? 0) + 1;
  roomCounts.set(projectId, next);
  if (next === 1 && activeSocket?.connected) emitJoin(projectId);

  return () => {
    const remaining = Math.max(0, (roomCounts.get(projectId) ?? 1) - 1);
    if (remaining === 0) {
      roomCounts.delete(projectId);
      socket?.emit("chat:leave", { projectId });
    } else {
      roomCounts.set(projectId, remaining);
    }
  };
}

function addTo<K, V>(map: Map<K, Set<V>>, key: K, value: V): () => void {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(value);
  return () => {
    const current = map.get(key);
    if (!current) return;
    current.delete(value);
    if (current.size === 0) map.delete(key);
  };
}

/** Subscribes to one thread (project and channel) and keeps its room joined. */
export function subscribeToThread(projectId: string, channel: ChatChannel, handlers: StreamHandlers): () => void {
  const remove = addTo(threadListeners, threadKey(projectId, channel), handlers);
  const release = retainRoom(projectId);
  return () => {
    release();
    remove();
  };
}

/** Live messages for one thread. `handlers` should be stable (useMemo/useCallback). */
export function useThreadStream(projectId: string | null, channel: ChatChannel, handlers: StreamHandlers) {
  useEffect(() => {
    if (isDemo() || !projectId) return;
    return subscribeToThread(projectId, channel, handlers);
  }, [projectId, channel, handlers]);
}

/** Status changes (`project:updated`) and removal from the project (`chat:access-revoked`). */
export function useProjectChanges(projectId: string | null, onChange: (event: "updated" | "revoked") => void) {
  useEffect(() => {
    if (isDemo() || !projectId) return;
    const remove = addTo(projectListeners, projectId, onChange);
    const release = retainRoom(projectId);
    return () => {
      release();
      remove();
    };
  }, [projectId, onChange]);
}

/** Account-wide events: notifications, read state from other devices, project changes. */
export function subscribeToAccountEvents(listener: (event: GlobalEvent, payload: unknown) => void): () => void {
  globalListeners.add(listener);
  getSocket();
  return () => {
    globalListeners.delete(listener);
  };
}

/** Notifications and chat read state across the authenticated namespace. */
export function useNotificationStream(
  userId: string | null,
  onNew: (event?: string, payload?: unknown) => void,
) {
  useEffect(() => {
    if (isDemo() || !userId) return;
    return subscribeToAccountEvents((event, payload) => onNew(event, payload));
  }, [userId, onNew]);
}

/** Test seam: wire a stand-in socket as if it had just been created. */
export function __attachSocketForTests(fake: Socket): void {
  wireSocket(fake);
}

/** Test seam: forget the socket and every subscription. */
export function __resetRealtimeForTests(): void {
  socket = null;
  refreshing = false;
  roomCounts.clear();
  threadListeners.clear();
  projectListeners.clear();
  globalListeners.clear();
}
