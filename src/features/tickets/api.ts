import { ApiError, api } from "@/lib/api-client";
import { DEMO_USER_ID, demo, demoId, demoRespond, isDemo } from "@/lib/demo-data";
import type { TicketStatus } from "@/types/database";

export const TICKET_CATEGORIES = [
  { id: "payout", label: "Payment or payout" },
  { id: "quality", label: "A project I am working on" },
  { id: "account", label: "Account access" },
  { id: "general", label: "Something else" },
] as const;

export interface Ticket {
  id: string;
  subject: string;
  category: string;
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
  category: string;
  status: TicketStatus;
  createdAt: string;
  messages?: TicketMessage[];
}

export async function fetchTickets(): Promise<Ticket[]> {
  if (isDemo()) {
    return demoRespond(() =>
      [...demo.tickets].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  }

  const res = await api.get<{ items?: TicketDto[] } | TicketDto[]>("/tickets");
  const rows = Array.isArray(res) ? res : (res?.items ?? []);
  return rows.map((row) => ({
    id: row.id,
    subject: row.subject,
    category: row.category,
    status: row.status,
    createdAt: row.createdAt,
  }));
}

export async function fetchTicket(ticketId: string): Promise<Ticket | null> {
  if (isDemo()) {
    return demoRespond(() => demo.tickets.find((ticket) => ticket.id === ticketId) ?? null);
  }

  try {
    const row = await api.get<TicketDto>(`/tickets/${encodeURIComponent(ticketId)}`);
    return row
      ? {
          id: row.id,
          subject: row.subject,
          category: row.category,
          status: row.status,
          createdAt: row.createdAt,
        }
      : null;
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404) return null;
    throw cause;
  }
}

export async function fetchTicketMessages(ticketId: string): Promise<TicketMessage[]> {
  if (isDemo()) return demoRespond(() => demo.ticketMessages[ticketId] ?? []);

  const row = await api.get<TicketDto>(`/tickets/${encodeURIComponent(ticketId)}`);
  return row?.messages ?? [];
}

export async function openTicket(input: {
  subject: string;
  category: string;
  body: string;
}): Promise<string> {
  if (isDemo()) {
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

  const res = await api.post<{ id: string }>("/tickets", {
    subject: input.subject.trim(),
    category: input.category,
    body: input.body.trim(),
  });
  if (!res?.id) throw new Error("The ticket was not created.");
  return res.id;
}

export async function replyToTicket(ticketId: string, body: string): Promise<void> {
  if (isDemo()) {
    return demoRespond(() => {
      (demo.ticketMessages[ticketId] ??= []).push({
        id: demoId("ticket-message"),
        authorId: DEMO_USER_ID,
        body: body.trim(),
        createdAt: new Date().toISOString(),
      });
    });
  }

  await api.post(`/tickets/${encodeURIComponent(ticketId)}/messages`, {
    body: body.trim(),
  });
}
