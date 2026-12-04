import { ApiError, api } from "@/lib/api-client";
import { DEMO_USER_ID, demo, demoId, demoRespond, demoThreadId, isDemo } from "@/lib/demo-data";
import { fetchProjects } from "@/features/work/api";
import { taskTitle } from "@/lib/task-title";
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
  senderLabel?: string | null;
  status?: BackendMessageStatus;
  /** UI state normalized from status ("delivered" | "held" | "removed"). */
  state?: "delivered" | "approved" | "held" | "removed";
  heldReason?: "contact_details" | "identity_reveal" | string | null;
  attachments?: ChatAttachment[];
}

export interface SendResult {
  state: "delivered" | "held";
  heldReason?: "contact_details" | "identity_reveal" | string | null;
}

export interface InboxThread {
  id: string;
  kind: "project" | "invite";
  title: string;
  category: string;
  projectId: string | null;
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

interface InternalMessageDto {
  id: string;
  authorId?: string;
  senderId?: string;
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
    case "in_review":
      return "held";
    case "blocked":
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

function mapMessage(projectId: string, dto: InternalMessageDto): ChatMessage {
  return {
    id: dto.id,
    authorId: dto.authorId ?? dto.senderId ?? "",
    body: dto.body,
    createdAt: dto.createdAt,
    offerId: dto.offerId ?? null,
    senderLabel: dto.senderLabel ?? (dto.senderRole === "supervisor" ? "Supervisor" : null),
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
    return demoRespond(() =>
      demo.projects.some((project) => project.id === projectId) ? demoThreadId(projectId) : null,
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
  if (isDemo()) return demoRespond(() => demo.messages[projectId] ?? []);

  const res = await api.get<{ items?: InternalMessageDto[]; messages?: InternalMessageDto[] } | InternalMessageDto[]>(
    `/projects/${encodeURIComponent(projectId)}/internal-messages`,
  );
  const rows = Array.isArray(res) ? res : (res?.items ?? res?.messages ?? []);
  return rows
    .map((dto) => mapMessage(projectId, dto))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function sendMessage(
  projectId: string,
  body: string,
  attachmentIds?: string[],
): Promise<SendResult> {
  if (isDemo()) {
    return demoRespond((): SendResult => {
      (demo.messages[projectId] ??= []).push({
        id: demoId("message"),
        authorId: DEMO_USER_ID,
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
  if (isDemo()) return demoRespond(() => demo.attachments[projectId] ?? []);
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

  const [active, closed] = await Promise.all([fetchProjects("active"), fetchProjects("closed")]);
  const projects = [...active, ...closed];
  if (projects.length === 0) return [];

  const chats = await Promise.all(
    projects.map(async (project) => {
      try {
        const messages = await fetchMessages(project.id);
        const last = messages[messages.length - 1] ?? null;
        return { project, last };
      } catch {
        return { project, last: null };
      }
    }),
  );

  return chats
    .map(({ project, last }): InboxThread => ({
      id: project.id,
      kind: "project",
      title: taskTitle(project),
      category: project.category,
      projectId: project.id,
      offerId: null,
      status: project.status,
      workingDocUrl: project.workingDocUrl,
      last,
      updatedAt: last?.createdAt ?? project.updatedAt,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
