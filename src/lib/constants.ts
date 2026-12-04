/**
 * Platform constants that carry a rule with them.
 */

/**
 * The only string this app may ever use to refer to the counterparty reviewing the
 * work. A doer must never learn a client's name, email, phone, company, or domain.
 */
export const SUPERVISOR_LABEL = "Supervisor";

/**
 * Active concurrency cap (PRD BR-021, AC-18). Enforced both server-side (422 AT_CAPACITY)
 * and guarded in the UI so doers at capacity cannot accept additional offers.
 */
export const MAX_ACTIVE_PROJECTS = 3;

/** Project statuses that count as active work for the doer. */
export const ACTIVE_STATUSES = [
  "claimed",
  "quoted",
  "paid",
  "in_progress",
  "in_review",
  "delivered",
] as const;

export const CLOSED_STATUSES = ["approved", "cancelled"] as const;

/** Chat composer limit, matching the platform rule. */
export const MAX_MESSAGE_LENGTH = 4000;
