import { ApiError, api } from "@/lib/api-client";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import type { TicketStatus } from "@/types/database";

export const TICKET_CATEGORIES = [
  { id: "payout", label: "Payment or payout" },
  { id: "verification", label: "Verification & KYC" },
  { id: "my_project", label: "My project" },
  { id: "level_rating", label: "Level or rating" },
  { id: "account_access", label: "Account access" },
  { id: "report_problem", label: "Report a problem" },
  { id: "other", label: "Other" },
] as const;

export interface Ticket {
  id: string;
  subject: string;
  category: string;
  projectId?: string | null;
  status: TicketStatus;
  createdAt: string;
}

export interface TicketMessage {
  id: string;
  authorId: string | null;
  body: string;
  createdAt: string;
  /** SUP-001 `authorLabel`: "You" or "Support". */
  authorLabel?: "You" | "Support" | string;
}

/**
 * Ticket rows. Today (`support_tickets`, `tickets.service.ts`): `{ id, userId,
 * projectId, projectTitle, issueType, subject, description, status: "Open" |
 * "Under Investigation" | "Resolved", createdAt, updatedAt }`. SUP-001 adds
 * `reference`, `category`, `statusLabel` and `messages[{ id, authorLabel, body, createdAt }]`.
 */
export interface TicketDto {
  id: string;
  userId?: string;
  subject: string;
  category?: string;
  issueType?: string;
  description?: string;
  projectId?: string | null;
  status: TicketStatus | string;
  createdAt: string;
  messages?: Array<{ id: string; authorLabel?: string; authorId?: string | null; body: string; createdAt: string }>;
}

function mapTicketStatus(raw: string | undefined): TicketStatus {
  const value = (raw ?? "").trim().toUpperCase();
  switch (value) {
    case "AWAITING_REQUESTER":
    case "PENDING":
      return "pending";
    case "RESOLVED":
      return "resolved";
    case "CLOSED":
      return "closed";
    case "NEW":
    case "IN_PROGRESS":
    case "UNDER INVESTIGATION":
    case "AWAITING_INTERNAL":
    case "OPEN":
    default:
      return "open";
  }
}

export async function fetchTickets(): Promise<Ticket[]> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() =>
      [...demo.tickets].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  }

  const res = await api.get<{ items?: TicketDto[] } | TicketDto[]>("/tickets");
  const rows = (Array.isArray(res) ? res : (res?.items ?? [])).filter(
    (row): row is TicketDto => Boolean(row && typeof row.id === "string"),
  );
  return rows.map((row) => ({
    id: row.id,
    subject: row.subject,
    category: row.category ?? row.issueType ?? "other",
    projectId: row.projectId ?? null,
    status: mapTicketStatus(row.status),
    createdAt: row.createdAt,
  }));
}

export async function fetchTicket(ticketId: string): Promise<Ticket | null> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.tickets.find((ticket) => ticket.id === ticketId) ?? null);
  }

  try {
    const row = await api.get<TicketDto>(`/tickets/${encodeURIComponent(ticketId)}`);
    return row
      ? {
          id: row.id,
          subject: row.subject,
          category: row.category ?? row.issueType ?? "other",
          projectId: row.projectId ?? null,
          status: mapTicketStatus(row.status),
          createdAt: row.createdAt,
        }
      : null;
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404) return null;
    throw cause;
  }
}

export async function fetchTicketMessages(ticketId: string): Promise<TicketMessage[]> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.ticketMessages[ticketId] ?? []);
  }

  const row = await api.get<TicketDto>(`/tickets/${encodeURIComponent(ticketId)}`);
  return ticketThread(row);
}

/**
 * The thread for a ticket. SUP-001 returns `messages`; the current backend has none,
 * so the opening description is shown as the first message, written by the requester.
 */
export function ticketThread(row: TicketDto | null | undefined): TicketMessage[] {
  if (!row) return [];
  if (Array.isArray(row.messages) && row.messages.length > 0) {
    return row.messages.map((message) => ({
      id: message.id,
      authorId: message.authorLabel === "You" ? (row.userId ?? null) : (message.authorId ?? null),
      authorLabel: message.authorLabel,
      body: message.body,
      createdAt: message.createdAt,
    }));
  }
  if (row.description?.trim()) {
    return [
      {
        id: `${row.id}-opening`,
        authorId: row.userId ?? null,
        authorLabel: "You",
        body: row.description.trim(),
        createdAt: row.createdAt,
      },
    ];
  }
  return [];
}

/** Backend `CreateTicketDto` minimum lengths. */
export const TICKET_MIN = { subject: 5, description: 10 } as const;

export async function openTicket(input: {
  subject: string;
  category: string;
  body: string;
  projectId?: string;
  projectTitle?: string;
}): Promise<string> {
  if (isDemo()) {
    const { DEMO_USER_ID, demo, demoId, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      const ticketId = demoId("tk");
      const createdAt = new Date().toISOString();
      demo.tickets.unshift({
        id: ticketId,
        subject: input.subject.trim(),
        category: input.category,
        status: "open",
        createdAt,
      });
      demo.ticketMessages[ticketId] = [
        { id: demoId("ticket-message"), authorId: DEMO_USER_ID, body: input.body.trim(), createdAt },
      ];
      return ticketId;
    });
  }

  const body = createTicketBody(input);
  // `CreateTicketDto` minimums (`@MinLength(5)` subject, `@MinLength(10)` description):
  // say so here rather than send a request that can only come back as a 400.
  if (body.subject.length < TICKET_MIN.subject) throw new Error(`Add a subject of at least ${TICKET_MIN.subject} characters.`);
  if (body.description.length < TICKET_MIN.description) throw new Error(`Add a message of at least ${TICKET_MIN.description} characters.`);
  const res = await api.post<CreateTicketResponse>("/tickets", body);
  const ticketId = createdTicketId(res);
  // The request succeeded, so the ticket exists. Never report a failure here, or the
  // doer retries and opens a duplicate; with no id, the list is the safe landing.
  return ticketId ?? "";
}

/**
 * Body for `POST /tickets`, exactly the current `CreateTicketDto`: `{ subject,
 * issueType, description, projectId?, projectTitle? }`. The backend rejects any
 * other field. SUP-001 will change this to `{ category, subject, body, projectId }`.
 */
export function createTicketBody(input: {
  subject: string;
  category: string;
  body: string;
  projectId?: string;
  projectTitle?: string;
}): { subject: string; issueType: string; description: string; projectId?: string; projectTitle?: string } {
  const categoryLabel = TICKET_CATEGORIES.find((entry) => entry.id === input.category)?.label ?? input.category;
  const payload: { subject: string; issueType: string; description: string; projectId?: string; projectTitle?: string } = {
    subject: input.subject.trim(),
    issueType: categoryLabel,
    description: input.body.trim(),
  };
  if (input.projectId) payload.projectId = input.projectId;
  if (input.projectTitle) payload.projectTitle = input.projectTitle;
  return payload;
}

/** Today: `{ success, message, ticket: { id, ... } }` (`tickets.service.ts` createTicket). SUP-001: `{ id, reference, status, message }`. */
export interface CreateTicketResponse {
  success?: boolean;
  message?: string;
  ticket?: { id?: string };
  id?: string;
}

export function createdTicketId(res: CreateTicketResponse | null | undefined): string | null {
  return res?.ticket?.id ?? res?.id ?? null;
}

export async function replyToTicket(ticketId: string, body: string): Promise<void> {
  if (isDemo()) {
    const { DEMO_USER_ID, demo, demoId, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      (demo.ticketMessages[ticketId] ??= []).push({
        id: demoId("ticket-message"),
        authorId: DEMO_USER_ID,
        body: body.trim(),
        createdAt: new Date().toISOString(),
      });
    });
  }

  try {
    await api.post(`/tickets/${encodeURIComponent(ticketId)}/messages`, {
      body: body.trim(),
    });
  } catch (cause) {
    if (cause instanceof ApiError && (cause.status === 404 || cause.status === 501)) {
      throw new Error("Ticket replies are not available yet on the live server. Please open a follow-up ticket with this ID.");
    }
    throw cause;
  }
}

/**
 * SUP-002 `POST /public/contact` body: `{ brand, name, email, subject, message,
 * projectId, website }`. `subject` is one of the Dolancer subject slugs (PRD §23.3),
 * which are the same ids as TICKET_CATEGORIES; the free-text title goes at the top of
 * the message. `website` is the honeypot and is always sent (empty for people).
 */
export function publicContactBody(input: {
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
  website: string;
}): { brand: "dolancer"; name: string; email: string; subject: string; message: string; projectId: null; website: string } {
  const title = input.subject.trim();
  const message = input.message.trim();
  return {
    brand: "dolancer",
    name: input.name.trim(),
    email: input.email.trim(),
    subject: input.category,
    message: title ? `${title}\n\n${message}` : message,
    projectId: null,
    website: input.website,
  };
}
