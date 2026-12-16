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
}

interface TicketDto {
  id: string;
  subject: string;
  category?: string;
  issueType?: string;
  projectId?: string | null;
  status: TicketStatus | string;
  createdAt: string;
  messages?: TicketMessage[];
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
  const rows = Array.isArray(res) ? res : (res?.items ?? []);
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
  return row?.messages ?? [];
}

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

  // Strictly send CreateTicketDto whitelisted fields (forbidNonWhitelisted is active on backend).
  const categoryLabel =
    TICKET_CATEGORIES.find((entry) => entry.id === input.category)?.label ?? input.category;
  const payload: {
    subject: string;
    issueType: string;
    description: string;
    projectId?: string;
  } = {
    subject: input.subject.trim(),
    issueType: categoryLabel,
    description: input.body.trim(),
  };
  if (input.projectId) payload.projectId = input.projectId;

  const res = await api.post<{ id: string }>("/tickets", payload);
  if (!res?.id) throw new Error("The ticket was not created.");
  return res.id;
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
