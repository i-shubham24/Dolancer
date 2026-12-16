import { api } from "@/lib/api-client";
import { toPaise } from "@/lib/paise";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { normalizeAvailability } from "@/api/adapters";
import { fetchProjects } from "@/features/work/api";
import { fetchEarningsSummary as fetchEarningsFromApi } from "@/features/earnings/api";
import { fetchPool } from "@/features/pool/api";
import type { ProfileRow } from "@/types/database";
import type { DoerGateState, DoerProject, EarningsSummary, PoolOffer } from "@/types/domain";

interface ProfileDto {
  fullName?: string | null;
  full_name?: string | null;
  whatsapp?: string | null;
  country?: string | null;
  availability?: string | null;
  available?: boolean;
}

export async function fetchProfile(): Promise<ProfileRow & { availability?: "available" | "busy" | "away" }> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => ({
      ...demo.profile,
      availability: demo.profile.available ? "available" : "busy",
    }));
  }

  const row = await api.get<ProfileDto>("/doer/profile");
  const availability = normalizeAvailability(row?.availability, row?.available);
  return {
    full_name: row?.fullName ?? row?.full_name ?? null,
    whatsapp: row?.whatsapp ?? null,
    country: row?.country ?? null,
    available: availability === "available",
    availability,
  };
}

export async function setAvailability(next: "available" | "busy" | "away" | boolean): Promise<void> {
  const availability = typeof next === "boolean" ? (next ? "available" : "busy") : normalizeAvailability(next);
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

interface ReadinessDto {
  isDoer?: boolean;
  kycDone?: boolean;
  kycStatus?: string;
  skillsDone?: boolean;
  skillsCount?: number;
  trainingDone?: boolean;
  readinessScore?: number;
  unlocked?: boolean;
  canAcceptOffers?: boolean;
}

/**
 * The readiness state behind the dashboard checklist (`GET /api/v1/doer/readiness`).
 *
 * Per PRD FR-DO-007 & BR-022:
 * - No separate doer_applications gate blocks signed-up doers.
 * - Training is a non-blocking readiness indicator, so `unlocked` requires
 *   KYC + skills only and never blocks offer eligibility.
 */
export async function fetchGateState(role: string | null): Promise<DoerGateState> {
  if (isDemo()) {
    const { demoGateState, demoRespond } = await loadDemoData();
    return demoRespond(demoGateState);
  }

  const data = await api.get<ReadinessDto>("/doer/readiness");
  const normalizedKyc = (data?.kycStatus ?? "").trim().toUpperCase();
  const kycDone = Boolean(data?.kycDone || normalizedKyc === "VERIFIED" || normalizedKyc === "APPROVED");
  const skillsDone = Boolean(data?.skillsDone || (data?.skillsCount ?? 0) > 0);
  const trainingDone = Boolean(data?.trainingDone);
  const isDoer = role === "doer" || Boolean(data?.isDoer ?? true);

  const steps = [kycDone, skillsDone, trainingDone];
  const stepsDone = steps.filter(Boolean).length;

  return {
    isDoer,
    kycDone,
    skillsDone,
    trainingDone,
    stepsDone,
    totalSteps: steps.length,
    unlocked: Boolean(data?.unlocked ?? data?.canAcceptOffers ?? (isDoer && kycDone && skillsDone)),
    readinessScore: data?.readinessScore,
  };
}

export function mapAmountPaise(value: unknown): number {
  return toPaise(typeof value === "number" || typeof value === "string" ? value : 0);
}
