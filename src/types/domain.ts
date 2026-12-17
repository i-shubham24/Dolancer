import type { DoerProjectStatus, ProjectStatus } from "./database";

export type WorkBucket = "active" | "closed";

/** Visual status families, mapped from the raw project status. */
export type StatusTone = "assigned" | "progress" | "review" | "changes" | "approved";

export interface DoerGateState {
  /** Role has been granted doer access on the platform. */
  isDoer: boolean;
  kycDone: boolean;
  skillsDone: boolean;
  /** Readiness indicator (non-blocking per PRD FR-DO-007). */
  trainingDone: boolean;
  stepsDone: number;
  totalSteps: number;
  /** DO-004 `eligibleForOffers`: verified, active and not removed. */
  unlocked: boolean;
  /** DO-004 `portfolio` item. */
  portfolioDone?: boolean;
  /** DO-004 `payout` item. */
  payoutDone?: boolean;
  /** DO-004 `verification` item state, e.g. UNVERIFIED, SUBMITTED, REJECTED. */
  verificationState?: string | null;
  readinessScore?: number;
}

export interface EarningsBalances {
  availableInrMinor: number;
  pendingInrMinor: number;
  lifetimePaidInrMinor: number;
  pendingExplanation?: string;
}

export interface EarningsSummary {
  grossPaise: number;
  taxWithheldPaise: number;
  netPaise: number;
  balances?: EarningsBalances;
  fy?: string;
}

export interface PoolAttachment {
  id: string;
  fileName: string;
}

export interface PoolOffer {
  id: string;
  listingId?: string | null;
  category: string;
  subCategory?: string | null;
  status: ProjectStatus;
  payoutPaise: number;
  deliveryAt: string | null;
  createdAt: string;
  brief: string | null;
  attachments?: PoolAttachment[];
  supervisorFirstName?: string | null;
  /** Set for a direct offer from a supervisor; absent for an open-pool project. */
  offerId?: string | null;
  /** When a direct offer runs out (2 hours by default). */
  offerExpiresAt?: string | null;
  /** The supervisor's note on which part of the work this offer covers. */
  scopeNote?: string | null;
  source?: "offer" | "open_pool";
  termsVersion?: string | null;
}

export interface DoerProject {
  id: string;
  projectId: string;
  category: string;
  status: ProjectStatus;
  doerStatus?: DoerProjectStatus;
  createdAt: string;
  updatedAt: string;
  workingDocUrl: string | null;
  stageNote?: string | null;
  progressPct: number;
  supervisorId: string | null;
  qcBounceCount: number;
  lastBounceReason: string | null;
  payoutPaise: number;
  brief: string | null;
  deliveryAt: string | null;
  revisionReason: string | null;
  revisionCount: number;
  /** When this doer submitted their part (multi-part projects wait for every part). */
  partSubmittedAt?: string | null;
  rating?: number | null;
  ratingComment?: string | null;
}

export interface PortfolioItem {
  id: string;
  title: string;
  category: string;
  url: string | null;
  description?: string | null;
  createdAt: string;
  /** DO-002 item type: a link, or an uploaded file opened through a signed URL. */
  type?: "link" | "file";
  fileName?: string | null;
}
