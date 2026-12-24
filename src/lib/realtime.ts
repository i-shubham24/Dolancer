import { useEffect } from "react";
import { io, type Socket } from "socket.io-client";
import { getAccessToken, onAuthSessionChange, refreshAccessToken } from "./api-client";
import { isDemo } from "./demo-mode";
import { env } from "./env";

/**
 * Socket.IO client targeting `${socketOrigin}/chat`.
 *
 * The @WebSocketGateway({ namespace: '/chat' }) on the NestJS backend lives outside
 * the /api/v1 prefix, validates JWT on connection handshake, and scopes rooms via
 * `chat:join` / `chat:leave` `{ projectId }`.
 */

type Listener = (payload: unknown) => void;

const MESSAGE_EVENTS = [
  "message:new",
  "message:updated",
  "message:removed",
  "moderation:held",
  "moderation:resolved",
] as const;
/**
 * Project changes. The backend gateway emits `project:updated` `{ projectId, projectCode,
 * status, readOnly }` to the project's rooms and `chat:access-revoked` `{ projectId }` to a
 * doer taken off a project (chat-realtime.service.ts ChatEvents). `doer-project:updated`
 * is the planned doer event (PRJ-011), kept so it works the day it ships.
 */
const PROJECT_EVENTS = ["project:updated", "chat:access-revoked", "doer-project:updated"] as const;
const GLOBAL_EVENTS = [
  "notification:new",
  "offer:new",
  "offer:withdrawn",
  "offer:expired",
  ...PROJECT_EVENTS,
] as const;

/** `chat:error` `{ status: 401 }` means the handshake token was refused or expired. */
export function chatErrorNeedsRefresh(payload: unknown): boolean {
  return Boolean(payload && typeof payload === "object" && (payload as { status?: unknown }).status === 401);
}

let socket: Socket | null = null;
const roomCounts = new Map<string, number>();
const messageListeners = new Map<string, Set<Listener>>();
const projectListeners = new Map<string, Set<() => void>>();
const globalListeners = new Set<(event: string, payload: unknown) => void>();

function extractProjectId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  if (typeof record.projectId === "string") return record.projectId;
  if (typeof record.id === "string" && !record.message) return record.id;
  if (record.message && typeof record.message === "object") {
    const nested = record.message as Record<string, unknown>;
    if (typeof nested.projectId === "string") return nested.projectId;
  }
  return null;
}

function getSocket(): Socket | null {
  if (isDemo() || !env.socketOrigin) return null;
  if (!getAccessToken()) return null;

  if (!socket) {
    socket = io(`${env.socketOrigin}/chat`, {
      auth: (cb) => cb({ token: getAccessToken() }),
      withCredentials: true,
      transports: ["websocket", "polling"],
      autoConnect: true,
    });

    socket.on("connect", () => {
      for (const [projectId, count] of roomCounts.entries()) {
        if (count > 0) socket?.emit("chat:join", { projectId });
      }
    });

    for (const event of MESSAGE_EVENTS) {
      socket.on(event, (payload: unknown) => {
        const projectId = extractProjectId(payload);
        if (projectId) {
          for (const listener of messageListeners.get(projectId) ?? []) listener(payload);
        } else {
          for (const listeners of messageListeners.values()) {
            for (const listener of listeners) listener(payload);
          }
        }
        if (event === "message:new") {
          for (const listener of globalListeners) listener(event, payload);
        }
      });
    }

    for (const event of PROJECT_EVENTS) {
      socket.on(event, (payload: unknown) => {
        const projectId = extractProjectId(payload);
        if (projectId) {
          for (const listener of projectListeners.get(projectId) ?? []) listener();
        } else {
          for (const listeners of projectListeners.values()) {
            for (const listener of listeners) listener();
          }
        }
        for (const listener of globalListeners) listener(event, payload);
      });
    }

    // The gateway answers a bad or expired token with `chat:error` `{ status: 401 }` and
    // then drops the connection, which Socket.IO does not retry on its own. Refreshing
    // the access token reconnects through the session listener below; if the refresh
    // fails the session is cleared and the socket closed.
    socket.on("chat:error", (payload: unknown) => {
      if (chatErrorNeedsRefresh(payload)) void refreshAccessToken();
    });

    for (const event of ["notification:new", "offer:new", "offer:withdrawn", "offer:expired"] as const) {
      socket.on(event, (payload: unknown) => {
        for (const listener of globalListeners) listener(event, payload);
      });
    }
  }

  return socket;
}

onAuthSessionChange((session) => {
  if (!session) {
    if (socket) {
      socket.disconnect();
      socket = null;
    }
    return;
  }
  if (socket) {
    socket.auth = { token: session.accessToken };
    if (socket.connected) {
      socket.disconnect().connect();
    } else {
      socket.connect();
    }
  }
});

function retainRoom(projectId: string): () => void {
  const activeSocket = getSocket();
  const next = (roomCounts.get(projectId) ?? 0) + 1;
  roomCounts.set(projectId, next);
  if (next === 1 && activeSocket?.connected) {
    activeSocket.emit("chat:join", { projectId });
  }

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

/** Real-time message stream for one project thread (`chat:join` `{ projectId }`). */
export function useThreadStream(projectId: string | null, onMessage: (payload: unknown) => void) {
  useEffect(() => {
    if (isDemo() || !projectId) return;

    let set = messageListeners.get(projectId);
    if (!set) {
      set = new Set();
      messageListeners.set(projectId, set);
    }
    set.add(onMessage);
    const releaseRoom = retainRoom(projectId);

    return () => {
      releaseRoom();
      const current = messageListeners.get(projectId);
      if (current) {
        current.delete(onMessage);
        if (current.size === 0) messageListeners.delete(projectId);
      }
    };
  }, [projectId, onMessage]);
}

/** Project status/workspace updates (`project:updated`, `chat:access-revoked`). */
export function useProjectChanges(projectId: string | null, onChange: () => void) {
  useEffect(() => {
    if (isDemo() || !projectId) return;

    let set = projectListeners.get(projectId);
    if (!set) {
      set = new Set();
      projectListeners.set(projectId, set);
    }
    set.add(onChange);
    const releaseRoom = retainRoom(projectId);

    return () => {
      releaseRoom();
      const current = projectListeners.get(projectId);
      if (current) {
        current.delete(onChange);
        if (current.size === 0) projectListeners.delete(projectId);
      }
    };
  }, [projectId, onChange]);
}

/** Notifications and offer pool updates across the authenticated Socket.IO namespace. */
export function useNotificationStream(
  userId: string | null,
  onNew: (event?: string, payload?: unknown) => void,
) {
  useEffect(() => {
    if (isDemo() || !userId) return;
    getSocket();

    const handler = (event: string, payload: unknown) => {
      if ((GLOBAL_EVENTS as readonly string[]).includes(event) || event === "message:new") {
        onNew(event, payload);
      }
    };
    globalListeners.add(handler);
    return () => {
      globalListeners.delete(handler);
    };
  }, [userId, onNew]);
}
