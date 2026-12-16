/**
 * Shared status and API DTO types for the NestJS /api/v1 backend.
 */

export type ProjectStatus =
  | "awaiting_quote"
  | "awaiting_payment"
  | "in_progress"
  | "in_review"
  | "delivered"
  | "completed"
  | "cancelled"
  | "DRAFT"
  | (string & {});

export type DoerProjectStatus =
  | "not_started"
  | "in_progress"
  | "submitted"
  | "changes_requested"
  | "awaiting_client"
  | "approved"
  | "cancelled"
  | "removed";

export type KycStatus = "pending" | "submitted" | "approved" | "rejected";
export type ApplicationStatus = "pending" | "approved" | "rejected";
export type TicketStatus = "open" | "pending" | "resolved" | "closed";
export type UserRole = "user" | "supervisor" | "doer" | "admin";

export interface ProfileRow {
  full_name: string | null;
  whatsapp: string | null;
  country: string | null;
  available: boolean;
}

export interface NotificationRow {
  id: string;
  template_type: string;
  deep_link: string | null;
  read_at: string | null;
  created_at: string;
}
