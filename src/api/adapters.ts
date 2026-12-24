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
  // Backend discipline words on a doer's part (`project_doers.discipline`, defaulted from
  // `CATEGORY_DISCIPLINE` in chat.constants.ts): Writing, Design, Media, Development,
  // Automation, Marketing, Research, Other.
  Writing: "writing",
  Media: "creative",
  Development: "it",
  Automation: "ai",
  Research: "research",
  Other: "other",
  // SUB-001 config slugs (backend-tickets.md DM-001 mapping).
  "writing-content": "writing",
  "creative-media": "creative",
  "it-software": "it",
  "ai-automation": "ai",
  "research-business": "research",
  "something-else": "other",
  "Something Else": "other",
};

const CATEGORY_MAP_LOWER: Record<string, CategorySlug> = Object.fromEntries(
  Object.entries(CATEGORY_MAP).map(([key, value]) => [key.toLowerCase(), value]),
);

export function normalizeCategorySlug(raw: string | undefined | null): CategorySlug {
  if (!raw || typeof raw !== "string") return "other";
  // "Design Expert" and "design" read the same as "Design".
  const trimmed = raw.trim().replace(/\s+expert$/i, "");
  return (
    CATEGORY_MAP[trimmed] ??
    CATEGORY_MAP[trimmed.toUpperCase()] ??
    CATEGORY_MAP_LOWER[trimmed.toLowerCase()] ??
    "other"
  );
}

/**
 * A doer's part is labelled by its discipline ("Writing", "Media"...). The backend may
 * leave it blank, and then the project's category (`CONTENT_WRITING`...) decides.
 */
export function partCategorySlug(discipline: string | null | undefined, category: string | null | undefined): CategorySlug {
  const fromDiscipline = typeof discipline === "string" && discipline.trim() ? normalizeCategorySlug(discipline) : null;
  if (fromDiscipline && fromDiscipline !== "other") return fromDiscipline;
  const fromCategory = normalizeCategorySlug(category);
  return fromCategory !== "other" ? fromCategory : (fromDiscipline ?? "other");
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

/**
 * `GET /auth/me` today (`auth.service.ts` getMe, `sanitizeUser`): the user row plus its
 * `doerProfile`. Until the doer profile routes exist it is the only source of a doer's
 * name, phone, skills, level and portfolio. Prisma decimals arrive as strings.
 */
export interface MeDoerProfileDto {
  doerCode?: string | null;
  fields?: string[] | null;
  subCategories?: string[] | null;
  experienceTier?: string | null;
  yearsExperience?: number | null;
  portfolioItems?: unknown;
  verificationStatus?: string | null;
  level?: number | string | null;
  projectsCompleted?: number | null;
  averageRating?: number | string | null;
  availability?: string | null;
}

export interface MeDto {
  id: string;
  email: string;
  role: string;
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  name?: string | null;
  phoneE164?: string | null;
  timezone?: string | null;
  status?: string | null;
  doerProfile?: MeDoerProfileDto | null;
}

/** The doer profile fields the app reads, built from `/auth/me`. Country is not stored yet. */
export function profileFromMe(me: MeDto | null | undefined): {
  fullName: string | null;
  whatsappE164: string | null;
  country: null;
  availability: string | null;
} {
  const fullName = me?.fullName?.trim() || [me?.firstName, me?.lastName].filter(Boolean).join(" ").trim() || null;
  return {
    fullName,
    // Signup asks for one phone and uses it for WhatsApp too, so that is what it shows.
    whatsappE164: me?.phoneE164 ?? null,
    country: null,
    availability: me?.doerProfile?.availability ?? null,
  };
}

/** Skill selection (`fields`, `subCategories`) from `/auth/me`. */
export function skillsFromMe(me: MeDto | null | undefined): { fields: string[]; subCategories: string[] } {
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  return { fields: strings(me?.doerProfile?.fields), subCategories: strings(me?.doerProfile?.subCategories) };
}

/** Level card numbers from `/auth/me`. Ratings themselves are not exposed yet. */
export function levelFromMe(me: MeDto | null | undefined): {
  level: number | string | undefined;
  projectsCompleted: number;
  averageRating: number | null;
} {
  const profile = me?.doerProfile;
  const avg = profile?.averageRating == null ? null : Number(profile.averageRating);
  return {
    level: profile?.level ?? undefined,
    projectsCompleted: Number(profile?.projectsCompleted ?? 0) || 0,
    averageRating: avg !== null && Number.isFinite(avg) ? avg : null,
  };
}

/**
 * `doerProfile.portfolioItems` is free JSON on the backend. Only entries with an id or an
 * https link are kept, as link items; anything else is skipped rather than guessed at.
 */
export function portfolioFromMe(me: MeDto | null | undefined): Array<{ id: string; type: "link"; url: string; title: string }> {
  const raw = me?.doerProfile?.portfolioItems;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry, index) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    const url = typeof item.url === "string" ? item.url.trim() : "";
    if (!/^https:\/\//i.test(url)) return [];
    const title = typeof item.title === "string" && item.title.trim() ? item.title.trim() : "Work sample";
    const id = typeof item.id === "string" && item.id ? item.id : `portfolio-${index}`;
    return [{ id, type: "link" as const, url, title }];
  });
}
