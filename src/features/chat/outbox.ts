/*
 * Ordered send queue for one chat thread (PRD 13.6 / NFR-053). Ported from the AssignX client.
 *
 * Every send goes through here so messages reach the server in the order they were written.
 * A network failure (no response at all) keeps the message queued as "Waiting to send" and stops
 * the flush; the queue is sent again, in order, on reconnect. A response from the server that
 * refuses the message (4xx, 5xx) is final for that attempt: it is reported and not retried.
 * Each message keeps its clientMessageId for every attempt, so a resend is idempotent.
 *
 * The queue is kept in sessionStorage per project so a reload does not lose it. Only the message
 * text, uploaded attachment ids and file names are stored, never tokens. A message whose files
 * have not finished uploading cannot be restored after a reload (File objects are not storable),
 * so it is kept in memory only.
 */
import { ApiError } from "@/lib/api-client";
import type { ChatMessage } from "./api";

/** What the thread shows for a file before and after it uploads. */
export interface OutboxAttachment {
  id: string;
  filename: string;
  mimeType: string | null;
  sizeBytes: number | null;
}

export interface OutboxItem {
  clientMessageId: string;
  body: string;
  createdAt: string;
  /** Files still to upload. Empty after a reload. */
  files: File[];
  /** Ids of files already uploaded, in the same order as `files`. */
  attachmentIds: string[];
  /** What the thread shows for the attachments. */
  attachments: OutboxAttachment[];
}

export type OutboxEvent =
  | { type: "sending"; clientMessageId: string }
  | { type: "queued"; clientMessageId: string }
  | { type: "sent"; clientMessageId: string; message: ChatMessage }
  | { type: "rejected"; clientMessageId: string; error: unknown };

export type OutboxDeliver = (item: OutboxItem) => Promise<ChatMessage>;

interface StoredItem {
  clientMessageId: string;
  body: string;
  createdAt: string;
  attachmentIds: string[];
  attachments: OutboxAttachment[];
}

export const OUTBOX_KEY_PREFIX = "dolancer.chat.outbox.";
/** One queue per thread: the key is `${projectId}:${channel}`. */
const outboxKey = (threadKey: string) => `${OUTBOX_KEY_PREFIX}${threadKey}`;

/** True when the request never got a response, so sending again later may work. */
export function isRetryableSendError(err: unknown): boolean {
  if (err instanceof ApiError) return err.status === 0;
  // fetch itself rejects with a TypeError when there is no connection.
  return err instanceof TypeError;
}

function defaultStorage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

function defaultIsOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

export interface ChatOutboxOptions {
  storage?: Storage | null;
  isOnline?: () => boolean;
}

export class ChatOutbox {
  private queue: OutboxItem[] = [];
  private running: Promise<void> | null = null;
  private rerun = false;
  private readonly storage: Storage | null;
  private readonly isOnline: () => boolean;
  private readonly projectId: string;
  private readonly deliver: OutboxDeliver;
  private readonly onEvent: (e: OutboxEvent) => void;

  constructor(projectId: string, deliver: OutboxDeliver, onEvent: (e: OutboxEvent) => void, opts: ChatOutboxOptions = {}) {
    this.projectId = projectId;
    this.deliver = deliver;
    this.onEvent = onEvent;
    this.storage = opts.storage === undefined ? defaultStorage() : opts.storage;
    this.isOnline = opts.isOnline ?? defaultIsOnline;
  }

  /** Messages waiting or in flight, oldest first. */
  items(): readonly OutboxItem[] {
    return this.queue;
  }

  has(clientMessageId: string): boolean {
    return this.queue.some((i) => i.clientMessageId === clientMessageId);
  }

  /** Loads what a previous page load left in the queue. Call once, before submitting. */
  restore(): OutboxItem[] {
    const raw = this.readStored();
    const known = new Set(this.queue.map((i) => i.clientMessageId));
    const restored = raw
      .filter((s) => !known.has(s.clientMessageId))
      .map<OutboxItem>((s) => ({ ...s, files: [] }));
    this.queue = [...restored, ...this.queue];
    return restored;
  }

  /** Adds a message to the end of the queue and sends it now if the network is up. */
  submit(item: OutboxItem): Promise<void> {
    if (!this.has(item.clientMessageId)) this.queue.push(item);
    this.persist();
    if (!this.isOnline()) {
      this.onEvent({ type: "queued", clientMessageId: item.clientMessageId });
      return this.running ?? Promise.resolve();
    }
    return this.flush();
  }

  /** Drops a waiting message. Returns false if it was not in the queue. */
  cancel(clientMessageId: string): boolean {
    const before = this.queue.length;
    this.queue = this.queue.filter((i) => i.clientMessageId !== clientMessageId);
    this.persist();
    return this.queue.length !== before;
  }

  /** Sends the queue in order, stopping at the first network failure. Safe to call repeatedly. */
  flush(): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.rerun = false;
          await this.drain();
        } while (this.rerun && this.queue.length > 0 && this.isOnline());
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async drain(): Promise<void> {
    while (this.queue.length > 0) {
      const item = this.queue[0];
      if (!item) return;
      this.onEvent({ type: "sending", clientMessageId: item.clientMessageId });
      try {
        const message = await this.deliver(item);
        this.remove(item.clientMessageId);
        this.onEvent({ type: "sent", clientMessageId: item.clientMessageId, message });
      } catch (error) {
        // Uploads that finished before the failure are kept, so the retry does not repeat them.
        this.persist();
        if (!this.has(item.clientMessageId)) continue; // cancelled while in flight
        if (isRetryableSendError(error)) {
          this.queue.forEach((i) => this.onEvent({ type: "queued", clientMessageId: i.clientMessageId }));
          this.rerun = false;
          return;
        }
        this.remove(item.clientMessageId);
        this.onEvent({ type: "rejected", clientMessageId: item.clientMessageId, error });
      }
    }
  }

  private remove(clientMessageId: string) {
    this.queue = this.queue.filter((i) => i.clientMessageId !== clientMessageId);
    this.persist();
  }

  private readStored(): StoredItem[] {
    if (!this.storage) return [];
    try {
      const parsed: unknown = JSON.parse(this.storage.getItem(outboxKey(this.projectId)) ?? "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (s): s is StoredItem =>
          typeof s === "object" &&
          s !== null &&
          typeof s.clientMessageId === "string" &&
          typeof s.body === "string" &&
          typeof s.createdAt === "string" &&
          Array.isArray(s.attachmentIds) &&
          Array.isArray(s.attachments),
      );
    } catch {
      return [];
    }
  }

  private persist() {
    if (!this.storage) return;
    // Only messages that can be sent without the original File objects survive a reload.
    const storable: StoredItem[] = this.queue
      .filter((i) => i.attachmentIds.length >= i.files.length)
      .map(({ clientMessageId, body, createdAt, attachmentIds, attachments }) => ({
        clientMessageId,
        body,
        createdAt,
        attachmentIds,
        attachments,
      }));
    try {
      if (storable.length) this.storage.setItem(outboxKey(this.projectId), JSON.stringify(storable));
      else this.storage.removeItem(outboxKey(this.projectId));
    } catch {
      // Storage full or blocked: the queue still works for this page load.
    }
  }
}

/**
 * Flushes the queue when the browser reports it is back online. Returns a cleanup function.
 * The chat hook also calls `flush()` when the socket reconnects.
 */
export function flushOnReconnect(box: Pick<ChatOutbox, "items" | "flush">, target: Pick<EventTarget, "addEventListener" | "removeEventListener"> = window): () => void {
  const onOnline = () => {
    if (box.items().length) void box.flush();
  };
  target.addEventListener("online", onOnline);
  return () => target.removeEventListener("online", onOnline);
}
