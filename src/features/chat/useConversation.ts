import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toUserError } from "@/lib/user-error";
import { useThreadStream } from "@/lib/realtime";
import {
  fetchThreadPage,
  mapChatMessage,
  newClientMessageId,
  postThreadMessage,
  uploadChatAttachment,
  type ChatChannel,
  type ChatMessage,
} from "./api";
import { ChatOutbox, flushOnReconnect, type OutboxItem } from "./outbox";
import { upsertMessage } from "./thread";

/** How long a removed own message stays on screen while it fades out. */
export const REMOVED_FADE_MS = 400;

type LoadState = "loading" | "ready" | "error";

function toLocal(projectId: string, channel: ChatChannel, item: OutboxItem, local: ChatMessage["local"]): ChatMessage {
  return {
    id: item.clientMessageId,
    authorId: "",
    body: item.body,
    createdAt: item.createdAt,
    kind: "message",
    isOwn: true,
    state: "pending",
    channel,
    clientMessageId: item.clientMessageId,
    local,
    attachments: item.attachments.map((a) => ({
      id: a.id,
      messageId: item.clientMessageId,
      projectId,
      filename: a.filename,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
      createdAt: item.createdAt,
    })),
  };
}

/**
 * One thread: newest page over REST, older pages on demand, live upserts over the
 * socket, and sends through an ordered outbox that keeps each clientMessageId across
 * retries (offline sends wait and go out in order on reconnect).
 */
export function useConversation(projectId: string, channel: ChatChannel) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const cursor = useRef<string | null>(null);
  const outbox = useRef<ChatOutbox | null>(null);
  const pending = useRef(new Map<string, OutboxItem>());
  const alive = useRef(true);

  const merge = useCallback((incoming: ChatMessage[]) => {
    setMessages((list) => incoming.reduce(upsertMessage, list));
  }, []);

  const load = useCallback(async () => {
    setState((s) => (s === "ready" ? s : "loading"));
    try {
      const page = await fetchThreadPage(projectId, channel);
      if (!alive.current) return;
      merge(page.messages);
      cursor.current = page.nextCursor;
      setHasMore(page.hasMore);
      setState("ready");
    } catch (cause) {
      if (!alive.current) return;
      setError(toUserError(cause, "Messages did not load."));
      setState((s) => (s === "ready" ? s : "error"));
    }
  }, [projectId, channel, merge]);

  useEffect(() => {
    alive.current = true;
    const setLocal = (clientMessageId: string, local: ChatMessage["local"]) =>
      setMessages((list) =>
        list.map((m) => (m.clientMessageId === clientMessageId && m.local ? { ...m, local } : m)),
      );

    const box = new ChatOutbox(
      `${projectId}:${channel}`,
      async (job) => {
        // Upload what is not uploaded yet; a retry reuses the ids from the first attempt.
        while (job.attachmentIds.length < job.files.length) {
          const file = job.files[job.attachmentIds.length];
          if (!file) break;
          const uploaded = await uploadChatAttachment(projectId, file);
          job.attachmentIds.push(uploaded.id);
        }
        return postThreadMessage(projectId, channel, job.body, job.clientMessageId, job.attachmentIds);
      },
      (e) => {
        if (!alive.current) return;
        if (e.type === "sending") setLocal(e.clientMessageId, "sending");
        else if (e.type === "queued") setLocal(e.clientMessageId, "queued");
        else if (e.type === "sent") {
          pending.current.delete(e.clientMessageId);
          setMessages((list) => upsertMessage(list, { ...e.message, clientMessageId: e.clientMessageId }));
        } else {
          setLocal(e.clientMessageId, "failed");
          setError(toUserError(e.error, "Your message was not sent."));
        }
      },
    );
    outbox.current = box;
    const restored = box.restore();
    restored.forEach((item) => pending.current.set(item.clientMessageId, item));
    if (restored.length) merge(restored.map((item) => toLocal(projectId, channel, item, "queued")));

    void load().then(() => {
      if (box.items().length) void box.flush();
    });
    const stopOnline = flushOnReconnect(box);
    return () => {
      alive.current = false;
      stopOnline();
      if (outbox.current === box) outbox.current = null;
    };
  }, [projectId, channel, load, merge]);

  // Live updates: upsert the server copy; a removed own message fades, then goes.
  const handlers = useMemo(
    () => ({
      onUpsert: (payload: unknown) => {
        try {
          merge([mapChatMessage(projectId, payload as Parameters<typeof mapChatMessage>[1])]);
        } catch {
          // A malformed event is ignored; the next page load corrects the view.
        }
      },
      onRemoved: (id: string) => {
        setMessages((list) => list.map((m) => (m.id === id ? { ...m, fading: true } : m)));
        setTimeout(() => {
          if (alive.current) setMessages((list) => list.filter((m) => m.id !== id));
        }, REMOVED_FADE_MS);
      },
    }),
    [projectId, merge],
  );
  useThreadStream(projectId, channel, handlers);

  const loadOlder = useCallback(async () => {
    if (!cursor.current || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await fetchThreadPage(projectId, channel, cursor.current);
      if (!alive.current) return;
      merge(page.messages);
      cursor.current = page.nextCursor;
      setHasMore(page.hasMore);
    } catch (cause) {
      setError(toUserError(cause, "Older messages did not load."));
    } finally {
      setLoadingOlder(false);
    }
  }, [projectId, channel, loadingOlder, merge]);

  /** Queues a message (with files) and shows it at once as "sending". */
  const send = useCallback(
    (body: string, files: File[] = []) => {
      const box = outbox.current;
      if (!box) return;
      const clientMessageId = newClientMessageId();
      const item: OutboxItem = {
        clientMessageId,
        body: body.trim(),
        createdAt: new Date().toISOString(),
        files,
        attachmentIds: [],
        attachments: files.map((f, i) => ({
          id: `${clientMessageId}-${i}`,
          filename: f.name,
          mimeType: f.type || null,
          sizeBytes: f.size,
        })),
      };
      pending.current.set(clientMessageId, item);
      setError(null);
      setMessages((list) => upsertMessage(list, toLocal(projectId, channel, item, "sending")));
      void box.submit(item);
    },
    [projectId, channel],
  );

  /** Sends a waiting or refused message again, with the same clientMessageId. */
  const retry = useCallback((clientMessageId: string) => {
    const box = outbox.current;
    const item = pending.current.get(clientMessageId);
    if (!box || !item) return;
    if (box.has(clientMessageId)) void box.flush();
    else void box.submit(item);
  }, []);

  /** Drops a waiting or refused message. */
  const discard = useCallback((clientMessageId: string) => {
    outbox.current?.cancel(clientMessageId);
    pending.current.delete(clientMessageId);
    setMessages((list) => list.filter((m) => m.clientMessageId !== clientMessageId || !m.local));
  }, []);

  return { messages, state, error, hasMore, loadingOlder, reload: load, loadOlder, send, retry, discard };
}
