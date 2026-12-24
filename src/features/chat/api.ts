import { ApiError, api } from "@/lib/api-client";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { fetchProjects } from "@/features/work/api";
import { taskTitle } from "@/lib/task-title";
import { withRouteFallback } from "@/lib/backend-capabilities";
import { normalizeCategorySlug, normalizeProjectStatus } from "@/api/adapters";
import type { DoerProject } from "@/types/domain";
import type { ProjectStatus } from "@/types/database";

export type BackendMessageStatus = "sent" | "in_review" | "blocked" | "sending" | "removed";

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
}

export interface SendResult {
  state: "pending" | "delivered" | "held";
  heldReason?: "contact_details" | "identity_reveal" | string | null;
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
  };
}

/**
 * Resolve/verify this project's internal supervisor-doer chat (`GET /api/v1/projects/:id/chat`).
 * Returns the projectId used as the conversation key on NestJS & Socket.IO `/chat`.
 */
export async function fetchThreadId(projectId: string): Promise<string | null> {
  if (isDemo()) {
    const { demo, demoRespond, demoThreadId } = await loadDemoData();
    return demoRespond(() =>
      demo.projects.some((project) => project.id === projectId || project.projectId === projectId)
        ? demoThreadId(projectId)
        : null,
    );
  }

  try {
    await api.get(`/projects/${encodeURIComponent(projectId)}/chat`);
    return projectId;
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404) return null;
    throw cause;
  }
}

export async function fetchMessages(projectId: string): Promise<ChatMessage[]> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.messages[projectId] ?? []);
  }

  // Follow `nextCursor` back through history (`?before=`), capped so a huge thread
  // cannot stall the page. The cap is generous: 10 pages of 100.
  const all: ChatMessage[] = [];
  let before: string | null = null;
  for (let page = 0; page < MAX_HISTORY_PAGES; page += 1) {
    const result = await fetchMessagePage(projectId, { before, limit: 100 });
    all.unshift(...result.messages);
    if (!result.nextCursor) break;
    before = result.nextCursor;
  }
  return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

const MAX_HISTORY_PAGES = 10;

/**
 * One page of `GET /projects/:id/internal-messages?before=&limit=` (`ListMessagesQueryDto`).
 * Response (`chat.service.ts` getHistory): `{ channel, messages (oldest first), hasMore,
 * nextCursor, readOnly, canSend }`. A message that fails to map is skipped.
 */
export async function fetchMessagePage(
  projectId: string,
  options: { before?: string | null; limit?: number } = {},
): Promise<{ messages: ChatMessage[]; nextCursor: string | null }> {
  const query = new URLSearchParams();
  if (options.before) query.set("before", options.before);
  if (options.limit) query.set("limit", String(options.limit));
  const qs = query.toString() ? `?${query.toString()}` : "";
  const res = await api.get<{ messages?: InternalMessageDto[]; nextCursor?: string | null }>(
    `/projects/${encodeURIComponent(projectId)}/internal-messages${qs}`,
  );
  const messages = (res?.messages ?? []).flatMap((dto) => {
    try {
      return dto ? [mapChatMessage(projectId, dto)] : [];
    } catch {
      return [];
    }
  });
  return { messages, nextCursor: res?.nextCursor ?? null };
}

export async function sendMessage(
  projectId: string,
  body: string,
  attachmentIds?: string[],
): Promise<SendResult> {
  if (isDemo()) {
    const { DEMO_USER_ID, demo, demoId, demoRespond } = await loadDemoData();
    return demoRespond((): SendResult => {
      (demo.messages[projectId] ??= []).push({
        id: demoId("message"),
        authorId: DEMO_USER_ID,
        isOwn: true,
        body: body.trim(),
        createdAt: new Date().toISOString(),
      });
      return { state: "delivered" };
    });
  }

  const dto = await api.post<InternalMessageDto>(
    `/projects/${encodeURIComponent(projectId)}/internal-messages`,
    {
      body: body.trim(),
      clientMessageId: crypto.randomUUID(),
      ...(attachmentIds && attachmentIds.length > 0 ? { attachmentIds } : {}),
    },
  );

  if (dto?.status === "sending" || dto?.state === "pending") {
    return { state: "pending" };
  }
  const isHeld = dto?.status === "in_review" || dto?.state === "held" || dto?.status === "blocked";
  return isHeld
    ? { state: "held", heldReason: dto?.heldReason ?? null }
    : { state: "delivered" };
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

export async function fetchAttachments(projectId: string): Promise<ChatAttachment[]> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.attachments[projectId] ?? []);
  }
  const messages = await fetchMessages(projectId);
  return messages.flatMap((msg) => msg.attachments ?? []);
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
 * Every conversation the doer has, newest activity first.
 */
export async function fetchInbox(): Promise<InboxThread[]> {
  if (isDemo()) {
    const { demo, demoRespond, demoThreadId } = await loadDemoData();
    return demoRespond(() => {
      const lastOf = (threadId: string) => {
        const list = demo.messages[threadId] ?? [];
        return list[list.length - 1] ?? null;
      };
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
        };
      });
      return [...projects, ...invites].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    });
  }

  const [active, closed, inbox] = await Promise.all([
    fetchProjects("active"),
    fetchProjects("closed"),
    withRouteFallback(
      "chat-inbox",
      async () => (await api.get<InboxResponseDto>("/chat/inbox"))?.items ?? [],
      () => null,
    ),
  ]);
  const projects = [...active, ...closed];
  if (inbox) return mapInboxThreads(inbox, projects);
  if (projects.length === 0) return [];

  const chats = await Promise.all(
    projects.map(async (project) => {
      try {
        // Only the newest message is needed for the inbox row, not the whole history.
        const { messages } = await fetchMessagePage(project.projectId, { limit: 1 });
        const last = messages[messages.length - 1] ?? null;
        return { project, last };
      } catch {
        return { project, last: null };
      }
    }),
  );

  return chats
    .map(({ project, last }): InboxThread => ({
      id: project.projectId,
      kind: "project",
      title: taskTitle(project),
      category: project.category,
      projectId: project.projectId,
      workId: project.id,
      offerId: null,
      status: project.status,
      workingDocUrl: project.workingDocUrl,
      last,
      updatedAt: last?.createdAt ?? project.updatedAt,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * `GET /chat/inbox` row (`chat-inbox.service.ts` InboxItem). For a doer the title is
 * always null (BR-001) and `workId` is their own part id. One row per channel.
 */
export interface InboxItemDto {
  projectId: string;
  projectCode?: string;
  title?: string | null;
  category?: string;
  status?: string;
  channel?: "client" | "internal" | string;
  last?: {
    id: string;
    kind?: "message" | "system";
    senderLabel?: string | null;
    isOwn?: boolean;
    preview?: string;
    createdAt: string;
  } | null;
  unreadCount?: number;
  updatedAt?: string;
  workId?: string;
}

interface InboxResponseDto {
  items?: InboxItemDto[];
  totalUnread?: number;
}

/**
 * Builds the doer inbox from `/chat/inbox` in one request instead of one per project.
 * The doer app's conversation is the internal supervisor thread, so only those rows are
 * used. The doer's own work rows supply the task name and working link; a thread with no
 * matching row (for example a part that was removed) still shows, named by its category.
 */
export function mapInboxThreads(items: InboxItemDto[], projects: DoerProject[]): InboxThread[] {
  const byWorkId = new Map(projects.map((project) => [project.id, project]));
  const byProjectId = new Map(projects.map((project) => [project.projectId, project]));
  return items
    .filter((item) => item && typeof item.projectId === "string" && (item.channel ?? "internal") === "internal")
    .map((item): InboxThread => {
      const project = (item.workId ? byWorkId.get(item.workId) : undefined) ?? byProjectId.get(item.projectId);
      const category = project?.category ?? normalizeCategorySlug(item.category);
      const last: ChatMessage | null = item.last
        ? {
            id: item.last.id,
            authorId: "",
            body: item.last.preview ?? "",
            createdAt: item.last.createdAt,
            kind: item.last.kind === "system" ? "system" : "message",
            isOwn: Boolean(item.last.isOwn),
            senderLabel: item.last.senderLabel ?? null,
            state: "delivered",
          }
        : null;
      return {
        id: item.projectId,
        kind: "project",
        title: project ? taskTitle(project) : taskTitle({ brief: null, category }),
        category,
        projectId: item.projectId,
        workId: item.workId ?? project?.id ?? null,
        offerId: null,
        status: project?.status ?? (item.status ? normalizeProjectStatus(item.status) : null),
        workingDocUrl: project?.workingDocUrl ?? null,
        last,
        updatedAt: item.updatedAt ?? last?.createdAt ?? project?.updatedAt ?? new Date(0).toISOString(),
      };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
