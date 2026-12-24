import { api } from "@/lib/api-client";
import { toPaise } from "@/lib/paise";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { normalizeAvailability, profileFromMe } from "@/api/adapters";
import { fetchMe } from "@/api/me";
import { withRouteFallback } from "@/lib/backend-capabilities";
import { fetchProjects } from "@/features/work/api";
import { fetchEarningsSummary as fetchEarningsFromApi } from "@/features/earnings/api";
import { fetchPool } from "@/features/pool/api";
import type { ProfileRow } from "@/types/database";
import type { DoerGateState, DoerProject, EarningsSummary, PoolOffer } from "@/types/domain";

/** The DO-001 `GET /doer/profile` fields read here. */
interface ProfileDto {
  fullName?: string | null;
  whatsappE164?: string | null;
  country?: string | null;
  availability?: string | null;
  availabilityLockedReason?: string | null;
}

export async function fetchProfile(): Promise<ProfileRow & { availability?: "available" | "busy" | "away" }> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => ({
      ...demo.profile,
      availability: demo.profile.available ? "available" : "busy",
    }));
  }

  const row = await fetchDoerProfile();
  const availability = normalizeAvailability(row?.availability);
  return {
    full_name: row?.fullName ?? null,
    whatsapp: row?.whatsappE164 ?? null,
    country: row?.country ?? null,
    available: availability === "available",
    availability,
  };
}

/** `GET /doer/profile`, or the same fields from `/auth/me` while that route is missing. */
async function fetchDoerProfile(): Promise<ProfileDto> {
  return withRouteFallback(
    "doer-profile",
    () => api.get<ProfileDto>("/doer/profile"),
    async () => profileFromMe(await fetchMe()),
  );
}

export async function setAvailability(next: "available" | "busy" | "away" | boolean): Promise<void> {
  const availability = typeof next === "boolean" ? (next ? "available" : "away") : normalizeAvailability(next);
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      demo.profile.available = availability === "available";
    });
  }

  await api.put("/doer/availability", { availability });
}

/** Active work, delegated to the work feature so the mapping lives in one place. */
export async function fetchActiveProjects(): Promise<DoerProject[]> {
  return fetchProjects("active");
}

export async function fetchEarningsSummary(): Promise<EarningsSummary> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.earnings);
  }
  return fetchEarningsFromApi();
}

/**
 * A small slice of offers/pool for the dashboard preview.
 */
export async function fetchPoolPreview(limit = 3): Promise<PoolOffer[]> {
  if (isDemo()) {
    const { demoPoolView, demoRespond } = await loadDemoData();
    return demoRespond(() => demoPoolView().slice(0, limit));
  }
  const { items } = await fetchPool({ sort: "newest" });
  return items.slice(0, limit);
}

/**
 * `GET /api/v1/doer/readiness`, exactly as DO-004 plans it (backend-tickets.md):
 * `{ prompt, eligibleForOffers, items: [{ key, label, done, state? }], done, total,
 *    training: { recommendedModules, completed, gating } }`.
 */
export interface ReadinessDto {
  prompt?: string;
  eligibleForOffers?: boolean;
  items?: Array<{ key?: string; label?: string; done?: boolean; state?: string | null }>;
  done?: number;
  total?: number;
  training?: { recommendedModules?: number; completed?: number; gating?: boolean } | null;
}

/**
 * Maps DO-004 to the checklist state. Offer eligibility is the server's
 * `eligibleForOffers` and nothing else: training never gates it (FR-DO-007, BR-022).
 * One malformed item never breaks the checklist; it simply counts as not done.
 */
export function mapReadiness(data: ReadinessDto | null | undefined): DoerGateState {
  const items = Array.isArray(data?.items) ? data.items : [];
  const itemDone = (key: string) => items.some((item) => item?.key === key && item.done === true);
  const kycDone = itemDone("verification");
  const skillsDone = itemDone("profile");
  const portfolioDone = itemDone("portfolio");
  const payoutDone = itemDone("payout");
  const recommended = Number(data?.training?.recommendedModules ?? 0);
  const completed = Number(data?.training?.completed ?? 0);
  const trainingDone = recommended > 0 && completed >= recommended;
  const verificationState = items.find((item) => item?.key === "verification")?.state ?? null;
  const total = typeof data?.total === "number" ? data.total : items.length;
  const done = typeof data?.done === "number" ? data.done : items.filter((item) => item?.done === true).length;

  return {
    isDoer: true,
    kycDone,
    skillsDone,
    portfolioDone,
    payoutDone,
    trainingDone,
    stepsDone: done,
    totalSteps: total,
    unlocked: data?.eligibleForOffers === true,
    verificationState,
  };
}

/** The readiness state behind the dashboard checklist (DO-004). */
export async function fetchGateState(): Promise<DoerGateState> {
  if (isDemo()) {
    const { demoGateState, demoRespond } = await loadDemoData();
    return demoRespond(demoGateState);
  }
  return mapReadiness(await api.get<ReadinessDto>("/doer/readiness"));
}

export function mapAmountPaise(value: unknown): number {
  return toPaise(typeof value === "number" || typeof value === "string" ? value : 0);
}
