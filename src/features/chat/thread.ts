import type { BlockedReason, ChatChannel, ChatMessage, ChatMeta } from "./api";

/** Server time decides the order; equal times fall back to the id, as the server does. */
export function byTime(a: ChatMessage, b: ChatMessage): number {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

/**
 * Inserts or replaces a message, matching on id or on the doer's own clientMessageId,
 * so the server copy replaces the optimistic one. A server copy never goes back to a
 * local "sending" state, and a removed message drops out of the list.
 */
export function upsertMessage(list: ChatMessage[], incoming: ChatMessage): ChatMessage[] {
  const idx = list.findIndex(
    (m) =>
      m.id === incoming.id ||
      (incoming.clientMessageId != null && m.clientMessageId === incoming.clientMessageId),
  );
  if (incoming.state === "removed") return idx === -1 ? list : list.filter((_, i) => i !== idx);
  if (idx === -1) return [...list, incoming].sort(byTime);
  const current = list[idx];
  if (!current) return list;
  if (incoming.local && !current.local) return list;
  const next = list.slice();
  next[idx] = incoming;
  return current.createdAt === incoming.createdAt ? next : next.sort(byTime);
}

/** The newest delivered message from someone else: what "read up to here" points at. */
export function readTarget(list: ChatMessage[]): ChatMessage | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (m && !m.isOwn && !m.local && (m.state === "delivered" || m.state === "approved")) return m;
  }
  return null;
}

/** What the doer sees when the composer is off, by the server's reason. */
export function blockedCopy(reason: BlockedReason | null, channel: ChatChannel): string {
  switch (reason) {
    case "read_only":
      return "This task is closed. The chat is kept for reference and is read-only.";
    case "not_started":
      return "The client chat opens once work on this task starts.";
    case "read_only_role":
      return "You can read this chat but not send messages here.";
    default:
      return channel === "client"
        ? "You cannot send messages to the client on this task."
        : "You cannot send messages in this chat right now.";
  }
}

/** Why one of the doer's own messages is waiting for a supervisor. */
export function heldCopy(reason: ChatMessage["heldReason"]): string {
  const why =
    reason === "identity_reveal"
      ? "personal details about you"
      : reason === "screening_unavailable"
        ? "the message check was unavailable"
        : "contact details";
  return `Blocked for review (${why}). Only you and your supervisor can see this.`;
}

/** The threads this doer may read, client first. */
export function readableChannels(meta: ChatMeta): ChatChannel[] {
  return (["client", "internal"] as const).filter((c) => meta.channels[c].canRead);
}

/** The client thread once work is underway, otherwise the supervisor thread. */
export function defaultChannel(meta: ChatMeta): ChatChannel {
  const client = meta.channels.client;
  if (client.canRead && client.blockedReason !== "not_started") return "client";
  return meta.channels.internal.canRead ? "internal" : "client";
}
