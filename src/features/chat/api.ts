import { api } from "@/lib/api-client";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { normalizeCategorySlug, normalizeProjectStatus } from "@/api/adapters";
import { taskTitle } from "@/lib/task-title";
import type { ProjectStatus } from "@/types/database";

export type BackendMessageStatus = "sent" | "in_review" | "blocked" | "sending" | "removed";

/** Which thread: "client" (client, experts, coordinator) or "internal" (experts and supervisor). */
export type ChatChannel = "client" | "internal";

/** Why the composer is off (backend CH-007). */
export type BlockedReason =
  | "read_only"
  | "read_only_role"
  | "not_coordinator_yet"
  | "coordinator_handed_over"
  | "not_started"
  | "no_open_ticket";

export interface ChannelAccess {
  canRead: boolean;
  canSend: boolean;
  blockedReason: BlockedReason | null;
}

export interface ChatMeta {
  readOnly: boolean;
  channels: Record<ChatChannel, ChannelAccess>;
}

/** Messages that exist only on this device: being sent, waiting for a connection, or refused. */
export type LocalSendState = "sending" | "queued" | "failed";

export interface ChatAttachment {
  id: string;
  messageId: string | null;
  projectId?: string;
  filename: string;
  mimeType: string | null;
  sizeBytes: number | null;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
  offerId?: string | null;
  kind?: "message" | "system";
  isOwn?: boolean;
  senderRole?: "client" | "coordinator" | "supervisor" | "expert" | "support" | "system" | string | null;
  doerCode?: string | null;
  senderLabel?: string | null;
  status?: BackendMessageStatus;
  /** UI state normalized from status ("pending" | "delivered" | "held" | "removed"). */
  state?: "pending" | "delivered" | "approved" | "held" | "removed";
  heldReason?: "contact_details" | "identity_reveal" | string | null;
  attachments?: ChatAttachment[];
  channel?: ChatChannel;
  /** Echoed back on the doer's own messages; matches an optimistic copy to the server one. */
  clientMessageId?: string | null;
  /** Set only on a copy that has not reached the server yet. */
  local?: LocalSendState;
  /** A removed own message fading out before it disappears. */
  fading?: boolean;
}

export interface InboxThread {
  id: string;
  kind: "project" | "invite";
  title: string;
  category: string;
  projectId: string | null;
  /** This doer's part id, the key for `/work/:id`. */
  workId: string | null;
  offerId: string | null;
  status: ProjectStatus | null;
  workingDocUrl: string | null;
  last: ChatMessage | null;
  updatedAt: string;
  /** Unread messages across the threads, from the server's read markers. */
  unread: number;
  /** Unread per thread, for the Client and Supervisor tabs. */
  unreadByChannel: Partial<Record<ChatChannel, number>>;
}

interface InboxItemDto {
  projectId: string;
  projectCode: string;
  category: string;
  status: string;
  channel: ChatChannel;
  workId?: string;
  last: { id: string; kind: "message" | "system"; senderLabel: string | null; isOwn: boolean; preview: string; createdAt: string } | null;
  unreadCount: number;
  updatedAt: string;
}

/**
 * Folds `GET /chat/inbox` rows (one per project and thread) into one conversation per
 * project, newest activity first. Doers are never sent the client-written title, so a
 * task is named by its code.
 */
export function groupInbox(items: InboxItemDto[]): InboxThread[] {
  const byProject = new Map<string, InboxThread>();
  for (const row of items) {
    const last: ChatMessage | null = row.last
      ? {
          id: row.last.id,
          authorId: "",
          body: row.last.preview,
          createdAt: row.last.createdAt,
          kind: row.last.kind,
          isOwn: row.last.isOwn,
          senderLabel: row.last.senderLabel,
          channel: row.channel,
        }
      : null;
    const thread = byProject.get(row.projectId);
    if (!thread) {
      byProject.set(row.projectId, {
        id: row.projectId,
        kind: "project",
        title: `Task ${row.projectCode}`,
        category: normalizeCategorySlug(row.category),
        projectId: row.projectId,
        workId: row.workId ?? null,
        offerId: null,
        status: normalizeProjectStatus(row.status),
        workingDocUrl: null,
        last,
        updatedAt: row.updatedAt,
        unread: row.unreadCount,
        unreadByChannel: { [row.channel]: row.unreadCount },
      });
      continue;
    }
    thread.unread += row.unreadCount;
    thread.unreadByChannel[row.channel] = row.unreadCount;
    if (row.updatedAt > thread.updatedAt) thread.updatedAt = row.updatedAt;
    if (last && (!thread.last || last.createdAt > thread.last.createdAt)) thread.last = last;
  }
  return [...byProject.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export interface InboxResult {
  threads: InboxThread[];
  totalUnread: number;
}

/** Moves this doer's read marker in one thread forward (never back). */
export async function markThreadRead(projectId: string, channel: ChatChannel, lastReadMessageId: string): Promise<void> {
  if (isDemo()) return;
  await api.post(`/projects/${encodeURIComponent(projectId)}/chat/read`, { channel, lastReadMessageId });
}

interface AttachmentDto {
  id: string;
  messageId?: string | null;
  fileName?: string;
  filename?: string;
  fileType?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
  sizeBytes?: number | null;
  createdAt?: string;
}

interface InternalSenderDto {
  role?: string | null;
  label?: string | null;
  isOwn?: boolean;
  doerCode?: string | null;
}

interface InternalMessageDto {
  id: string;
  authorId?: string;
  senderId?: string;
  kind?: "message" | "system";
  sender?: InternalSenderDto | null;
  body: string;
  createdAt: string;
  offerId?: string | null;
  senderLabel?: string | null;
  senderRole?: string | null;
  status?: BackendMessageStatus;
  state?: ChatMessage["state"];
  heldReason?: ChatMessage["heldReason"];
  attachments?: AttachmentDto[];
  channel?: ChatChannel;
  clientMessageId?: string | null;
}

function normalizeState(dto: InternalMessageDto): ChatMessage["state"] {
  if (dto.state) return dto.state;
  switch (dto.status) {
    case "sending":
      return "pending";
    case "in_review":
    case "blocked":
      return "held";
    case "removed":
      return "removed";
    default:
      return "delivered";
  }
}

function mapAttachment(projectId: string, messageId: string | null, dto: AttachmentDto): ChatAttachment {
  return {
    id: dto.id,
    messageId: dto.messageId ?? messageId,
    projectId,
    filename: dto.fileName ?? dto.filename ?? "Attachment",
    mimeType: dto.fileType ?? dto.mimeType ?? null,
    sizeBytes: dto.fileSize ?? dto.sizeBytes ?? null,
    createdAt: dto.createdAt ?? new Date().toISOString(),
  };
}

function resolveSenderLabel(
  sender: InternalSenderDto | null | undefined,
  flatRole: string | null | undefined,
  flatLabel: string | null | undefined,
  isOwn: boolean,
  kind: "message" | "system",
): string | null {
  if (isOwn || kind === "system") return null;

  const role = (sender?.role ?? flatRole ?? "").toLowerCase();
  const baseLabel = sender?.label ?? flatLabel ?? null;

  if (role === "expert") {
    const label = baseLabel || "Expert";
    return sender?.doerCode ? `${label} · ${sender.doerCode}` : label;
  }
  if (role === "coordinator" || role === "supervisor") {
    return baseLabel || "Supervisor";
  }
  if (role === "support") {
    return baseLabel || "Support";
  }
  if (role === "client") {
    // BR-001: never expose client identity even if a payload leaks into an internal view.
    return "Client";
  }
  return baseLabel;
}

export function mapChatMessage(projectId: string, dto: InternalMessageDto): ChatMessage {
  const kind: "message" | "system" =
    dto.kind === "system" || dto.sender?.role === "system" || dto.senderRole === "system"
      ? "system"
      : "message";
  const isOwn = typeof dto.sender?.isOwn === "boolean" ? dto.sender.isOwn : undefined;
  const senderRole = dto.sender?.role ?? dto.senderRole ?? null;
  const senderLabel = resolveSenderLabel(
    dto.sender,
    dto.senderRole,
    dto.senderLabel,
    Boolean(isOwn),
    kind,
  );

  return {
    id: dto.id,
    authorId: dto.authorId ?? dto.senderId ?? "",
    body: dto.body,
    createdAt: dto.createdAt,
    offerId: dto.offerId ?? null,
    kind,
    isOwn,
    senderRole,
    doerCode: dto.sender?.doerCode ?? null,
    senderLabel,
    status: dto.status,
    state: normalizeState(dto),
    heldReason: dto.heldReason ?? null,
    attachments: (dto.attachments ?? []).map((att) => mapAttachment(projectId, dto.id, att)),
    channel: dto.channel,
    clientMessageId: dto.clientMessageId ?? null,
  };
}

const CHANNEL_PATH: Record<ChatChannel, string> = { client: "messages", internal: "internal-messages" };

interface ChatMetaDto {
  readOnly?: boolean;
  channels?: Partial<Record<ChatChannel, { canRead?: boolean; canSend?: boolean; blockedReason?: BlockedReason | null }>>;
}

const DEMO_META: ChatMeta = {
  readOnly: false,
  channels: {
    client: { canRead: false, canSend: false, blockedReason: null },
    internal: { canRead: true, canSend: true, blockedReason: null },
  },
};

/** What this doer may read and send in each thread of a project (`GET /projects/:id/chat`). */
export async function fetchChatMeta(projectId: string): Promise<ChatMeta> {
  if (isDemo()) return DEMO_META;
  const res = await api.get<ChatMetaDto>(`/projects/${encodeURIComponent(projectId)}/chat`);
  const readOnly = Boolean(res?.readOnly);
  const access = (c: ChatChannel): ChannelAccess => {
    const raw = res?.channels?.[c];
    const canRead = Boolean(raw?.canRead);
    return {
      canRead,
      canSend: canRead && Boolean(raw?.canSend) && !readOnly,
      blockedReason: raw?.blockedReason ?? (canRead && readOnly ? "read_only" : null),
    };
  };
  return { readOnly, channels: { client: access("client"), internal: access("internal") } };
}

export const PAGE_SIZE = 50;

export interface MessagePage {
  messages: ChatMessage[];
  nextCursor: string | null;
  hasMore: boolean;
}

/**
 * One page of a thread, oldest first: `GET /projects/:id/messages` (client) or
 * `/internal-messages` (supervisor). Pass `before` (a message id) for older history.
 */
export async function fetchThreadPage(
  projectId: string,
  channel: ChatChannel,
  before: string | null = null,
): Promise<MessagePage> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => ({
      messages: channel === "internal" ? (demo.messages[projectId] ?? []) : [],
      nextCursor: null,
      hasMore: false,
    }));
  }
  const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (before) query.set("before", before);
  const res = await api.get<{ messages?: InternalMessageDto[]; nextCursor?: string | null; hasMore?: boolean }>(
    `/projects/${encodeURIComponent(projectId)}/${CHANNEL_PATH[channel]}?${query.toString()}`,
  );
  const messages = (res?.messages ?? []).flatMap((dto) => {
    try {
      return dto ? [mapChatMessage(projectId, dto)] : [];
    } catch {
      return [];
    }
  });
  return { messages, nextCursor: res?.nextCursor ?? null, hasMore: Boolean(res?.hasMore) };
}

/** Letters, digits, _ and - only, 64 max: what the backend accepts for safe retries. */
export function newClientMessageId(): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `cm_${rand.replace(/[^A-Za-z0-9_-]/g, "")}`.slice(0, 64);
}

/**
 * Sends one message. Resending the same clientMessageId returns the original message
 * instead of a duplicate, so the outbox can retry safely.
 */
export async function postThreadMessage(
  projectId: string,
  channel: ChatChannel,
  body: string,
  clientMessageId: string,
  attachmentIds: string[] = [],
): Promise<ChatMessage> {
  if (isDemo()) {
    const { DEMO_USER_ID, demo, demoRespond } = await loadDemoData();
    return demoRespond((): ChatMessage => {
      const message: ChatMessage = {
        id: clientMessageId,
        authorId: DEMO_USER_ID,
        isOwn: true,
        body: body.trim(),
        createdAt: new Date().toISOString(),
        state: "delivered",
        channel,
        clientMessageId,
      };
      (demo.messages[projectId] ??= []).push(message);
      return message;
    });
  }
  const dto = await api.post<InternalMessageDto>(
    `/projects/${encodeURIComponent(projectId)}/${CHANNEL_PATH[channel]}`,
    { body: body.trim(), clientMessageId, ...(attachmentIds.length > 0 ? { attachmentIds } : {}) },
  );
  return mapChatMessage(projectId, dto);
}

export async function uploadChatAttachment(
  projectId: string,
  file: File,
): Promise<{ id: string; fileName: string; fileType: string; fileSize: number }> {
  if (isDemo()) {
    throw new Error("File uploads are disabled in demo mode.");
  }

  const form = new FormData();
  form.append("file", file);
  return api.upload<{ id: string; fileName: string; fileType: string; fileSize: number }>(
    `/projects/${encodeURIComponent(projectId)}/chat/attachments`,
    form,
  );
}

/**
 * Downloads a protected StreamableFile behind JwtAuthGuard using Authorization: Bearer
 * and returns a short-lived Blob URL.
 */
export async function fetchAttachmentBlobUrl(projectId: string, attachmentId: string): Promise<string> {
  if (isDemo()) throw new Error("Files cannot be opened in the demo.");
  const blob = await api.blob(
    `/projects/${encodeURIComponent(projectId)}/chat/attachments/${encodeURIComponent(attachmentId)}`,
  );
  return URL.createObjectURL(blob);
}

/**
 * Every conversation the doer has, newest activity first, with unread counts from the
 * server's read markers.
 */
export async function fetchInbox(): Promise<InboxResult> {
  if (isDemo()) {
    const { DEMO_USER_ID, demo, demoRespond, demoThreadId } = await loadDemoData();
    return demoRespond(() => {
      const lastOf = (threadId: string) => {
        const list = demo.messages[threadId] ?? [];
        return list[list.length - 1] ?? null;
      };
      const unreadOf = (last: ChatMessage | null) =>
        last && !last.isOwn && last.authorId !== DEMO_USER_ID && last.kind !== "system" ? 1 : 0;
      const projects: InboxThread[] = demo.projects.map((project) => {
        const id = demoThreadId(project.id);
        const last = lastOf(id);
        return {
          id,
          kind: "project",
          title: taskTitle(project),
          category: project.category,
          projectId: project.id,
          workId: project.id,
          offerId: null,
          status: project.status,
          workingDocUrl: project.workingDocUrl,
          last,
          updatedAt: last?.createdAt ?? project.updatedAt,
          unread: unreadOf(last),
          unreadByChannel: { internal: unreadOf(last) },
        };
      });
      const invites: InboxThread[] = demo.invites.map((invite) => {
        const last = lastOf(invite.threadId);
        return {
          id: invite.threadId,
          kind: "invite",
          title: invite.title,
          category: invite.category,
          projectId: null,
          workId: null,
          offerId: invite.offerId,
          status: null,
          workingDocUrl: null,
          last,
          updatedAt: last?.createdAt ?? invite.createdAt,
          unread: unreadOf(last),
          unreadByChannel: { internal: unreadOf(last) },
        };
      });
      const threads = [...projects, ...invites].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return { threads, totalUnread: threads.reduce((n, t) => n + t.unread, 0) };
    });
  }

  const res = await api.get<{ items?: InboxItemDto[]; totalUnread?: number }>("/chat/inbox");
  const threads = groupInbox(res?.items ?? []);
  return { threads, totalUnread: res?.totalUnread ?? threads.reduce((n, t) => n + t.unread, 0) };
}
