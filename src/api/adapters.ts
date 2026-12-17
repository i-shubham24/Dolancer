import type { DoerProjectStatus, ProjectStatus } from "@/types/database";

export type CategorySlug =
  | "writing"
  | "design"
  | "creative"
  | "it"
  | "ai"
  | "marketing"
  | "research"
  | "other";

export type DoerAvailability = "available" | "busy" | "away";

const PROJECT_STATUS_MAP: Record<string, ProjectStatus> = {
  awaiting_quote: "awaiting_quote",
  AWAITING_QUOTE: "awaiting_quote",
  UNDER_REVIEW: "awaiting_quote",
  awaiting_payment: "awaiting_payment",
  AWAITING_PAYMENT: "awaiting_payment",
  in_progress: "in_progress",
  IN_PROGRESS: "in_progress",
  REVISION_REQUESTED: "in_progress",
  in_review: "in_review",
  IN_REVIEW: "in_review",
  delivered: "delivered",
  DELIVERED: "delivered",
  completed: "completed",
  COMPLETED: "completed",
  cancelled: "cancelled",
  CANCELLED: "cancelled",
};

/**
 * Normalizes backend project statuses to the shared PRD vocabulary.
 * Preserves `DRAFT` and any unknown status as-is without guessing.
 */
export function normalizeProjectStatus(raw: string | undefined | null): ProjectStatus {
  if (!raw || typeof raw !== "string") return "DRAFT";
  const trimmed = raw.trim();
  if (!trimmed) return "DRAFT";
  if (trimmed.toUpperCase() === "DRAFT") return "DRAFT";
  return PROJECT_STATUS_MAP[trimmed] ?? PROJECT_STATUS_MAP[trimmed.toUpperCase()] ?? trimmed;
}

const DOER_STATUS_MAP: Record<string, DoerProjectStatus> = {
  OFFERED: "not_started",
  ACCEPTED: "not_started",
  NOT_STARTED: "not_started",
  IN_PROGRESS: "in_progress",
  SUBMITTED: "submitted",
  CHANGES_REQUESTED: "changes_requested",
  AWAITING_CLIENT: "awaiting_client",
  APPROVED: "approved",
  COMPLETED: "approved",
  DECLINED: "cancelled",
  EXPIRED: "cancelled",
  CANCELLED: "cancelled",
  REMOVED: "removed",
};

/**
 * Normalizes backend ProjectDoerStatus (`OFFERED`, `ACCEPTED`, `IN_PROGRESS`, ...)
 * explicitly. `ACCEPTED` maps to `not_started` so Start gates on `working_link`.
 */
export function normalizeDoerStatus(raw: string | undefined | null): DoerProjectStatus | null {
  if (!raw || typeof raw !== "string") return null;
  const upper = raw.trim().toUpperCase();
  return DOER_STATUS_MAP[upper] ?? null;
}

const CATEGORY_MAP: Record<string, CategorySlug> = {
  writing: "writing",
  CONTENT_WRITING: "writing",
  "Writing & Content": "writing",
  design: "design",
  UI_UX_DESIGN: "design",
  GRAPHIC_DESIGN: "design",
  Design: "design",
  creative: "creative",
  VIDEO_EDITING: "creative",
  "Creative & Media": "creative",
  it: "it",
  WEBSITE_DEVELOPMENT: "it",
  MOBILE_APP_DEVELOPMENT: "it",
  "IT & Software": "it",
  ai: "ai",
  AI_AUTOMATION: "ai",
  "AI Agents & Automations": "ai",
  marketing: "marketing",
  DIGITAL_MARKETING: "marketing",
  Marketing: "marketing",
  research: "research",
  RESEARCH: "research",
  RESEARCH_BUSINESS: "research",
  "Research & Business": "research",
  other: "other",
  OTHER: "other",
  // SUB-001 config slugs (backend-tickets.md DM-001 mapping).
  "writing-content": "writing",
  "creative-media": "creative",
  "it-software": "it",
  "ai-automation": "ai",
  "research-business": "research",
  "something-else": "other",
  "Something Else": "other",
};

export function normalizeCategorySlug(raw: string | undefined | null): CategorySlug {
  if (!raw || typeof raw !== "string") return "other";
  const trimmed = raw.trim();
  return CATEGORY_MAP[trimmed] ?? CATEGORY_MAP[trimmed.toUpperCase()] ?? "other";
}

export function normalizeDoerLevel(raw: unknown): 1 | 2 | 3 {
  if (raw === 2 || raw === "2" || raw === "L2") return 2;
  if (raw === 3 || raw === "3" || raw === "L3") return 3;
  return 1;
}

export function normalizeAvailability(raw: unknown, fallbackBool?: boolean): DoerAvailability {
  if (typeof raw === "string") {
    const lower = raw.trim().toLowerCase();
    if (lower === "available") return "available";
    if (lower === "busy") return "busy";
    if (lower === "away") return "away";
  }
  return fallbackBool === false ? "busy" : "available";
}
