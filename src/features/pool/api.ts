import { ApiError, api, type RpcResult } from "@/lib/api-client";
import { toPaise } from "@/lib/paise";
import { demoClaim, demoPoolView, demoRespond, isDemo } from "@/lib/demo-data";
import type { ProjectStatus } from "@/types/database";
import type { PoolOffer } from "@/types/domain";

export type PoolSort = "newest" | "payout" | "deadline";

const PAGE_SIZE = 20;

const CLAIM_REJECTED = "This offer is no longer available. Ask your supervisor if you need clarification.";
const AT_CAPACITY_MESSAGE = "At maximum project capacity (3/3).";
const DECLINE_REJECTED = "This offer has already ended, so there is nothing to decline.";

interface OfferOrPoolDto {
  id: string;
  projectId?: string;
  listingId?: string;
  offerId?: string | null;
  category?: string;
  discipline?: string;
  status?: ProjectStatus;
  payoutInrMinor?: number | string | null;
  doerPayoutPaise?: number | string | null;
  payoutPaise?: number | string | null;
  deadlineAt?: string | null;
  deliveryAt?: string | null;
  createdAt: string;
  doerBrief?: string | null;
  brief?: string | null;
  expiresAt?: string | null;
  offerExpiresAt?: string | null;
  scopeNote?: string | null;
  termsVersion?: string | null;
  source?: "offer" | "open_pool";
}

function mapOfferDto(row: OfferOrPoolDto, defaultSource: "offer" | "open_pool"): PoolOffer {
  const payout = row.payoutInrMinor ?? row.doerPayoutPaise ?? row.payoutPaise ?? 0;
  return {
    id: row.projectId ?? row.id,
    category: row.category ?? row.discipline ?? "General",
    status: row.status ?? "paid",
    payoutPaise: toPaise(payout),
    deliveryAt: row.deadlineAt ?? row.deliveryAt ?? null,
    createdAt: row.createdAt,
    brief: row.doerBrief ?? row.brief ?? null,
    offerId: defaultSource === "offer" ? (row.offerId ?? row.id) : (row.offerId ?? null),
    offerExpiresAt: row.expiresAt ?? row.offerExpiresAt ?? null,
    scopeNote: row.scopeNote ?? null,
    source: row.source ?? defaultSource,
    termsVersion: row.termsVersion ?? "v1.0",
  };
}

function sortOffers(offers: PoolOffer[], sort: PoolSort): PoolOffer[] {
  const copy = [...offers];
  if (sort === "payout") return copy.sort((a, b) => b.payoutPaise - a.payoutPaise);
  if (sort === "deadline") {
    const due = (offer: PoolOffer) => offer.deliveryAt ?? "9999";
    return copy.sort((a, b) => due(a).localeCompare(due(b)));
  }
  return copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Combines direct supervisor-sent offers (`GET /api/v1/doer/offers`) and open-pool
 * listings (`GET /api/v1/doer/pool`), keeping the anonymity boundary structural.
 */
export async function fetchPool(input: {
  cursor?: string | null;
  sort?: PoolSort;
}): Promise<{ items: PoolOffer[]; nextCursor: string | null }> {
  const sort = input.sort ?? "newest";

  if (isDemo()) {
    return demoRespond(() => ({ items: sortOffers(demoPoolView(), sort), nextCursor: null }));
  }

  const query = new URLSearchParams();
  query.set("sort", sort);
  if (input.cursor) query.set("cursor", input.cursor);
  const qs = query.toString() ? `?${query.toString()}` : "";

  const [directRes, poolRes] = await Promise.all([
    api.get<{ items?: OfferOrPoolDto[] } | OfferOrPoolDto[]>(`/doer/offers${qs}`),
    api.get<{ items?: OfferOrPoolDto[] } | OfferOrPoolDto[]>(`/doer/pool${qs}`),
  ]);

  const directList = Array.isArray(directRes) ? directRes : (directRes?.items ?? []);
  const poolList = Array.isArray(poolRes) ? poolRes : (poolRes?.items ?? []);

  const directOffers = directList.map((row) => mapOfferDto(row, "offer"));
  const directIds = new Set(directOffers.map((item) => item.id));
  const openPoolOffers = poolList
    .map((row) => mapOfferDto(row, "open_pool"))
    .filter((item) => !directIds.has(item.id));

  const sorted = sortOffers([...directOffers, ...openPoolOffers], sort);
  return {
    items: sorted.slice(0, PAGE_SIZE),
    nextCursor: null,
  };
}

export type ClaimTarget =
  | string
  | {
      id: string;
      offerId?: string | null;
      source?: "offer" | "open_pool";
      termsVersion?: string | null;
    };

/**
 * Accept a direct offer (`POST /api/v1/doer/offers/:id/accept`) or claim from the open
 * pool (`POST /api/v1/doer/pool/:listingId/claim`). Enforces the 3-project cap (422 AT_CAPACITY).
 */
export async function claimProject(target: ClaimTarget): Promise<RpcResult<true>> {
  const projectId = typeof target === "string" ? target : target.id;
  const offerId = typeof target === "string" ? null : (target.offerId ?? null);
  const termsVersion = typeof target === "string" ? "v1.0" : (target.termsVersion ?? "v1.0");

  if (isDemo()) {
    return demoRespond(
      (): RpcResult<true> =>
        demoClaim(projectId)
          ? { ok: true, data: true }
          : { ok: false, kind: "rejected", message: CLAIM_REJECTED },
    );
  }

  try {
    if (offerId) {
      await api.post(`/doer/offers/${encodeURIComponent(offerId)}/accept`, {
        acceptIpAndConfidentiality: true,
        termsVersion,
      });
    } else {
      await api.post(`/doer/pool/${encodeURIComponent(projectId)}/claim`, {});
    }
    return { ok: true, data: true };
  } catch (cause) {
    if (cause instanceof ApiError) {
      if (cause.status === 422 || cause.code === "AT_CAPACITY" || cause.message.includes("AT_CAPACITY")) {
        return { ok: false, kind: "rejected", message: AT_CAPACITY_MESSAGE };
      }
      if (cause.status === 404 || cause.status === 409 || cause.status === 410) {
        return { ok: false, kind: "rejected", message: CLAIM_REJECTED };
      }
      return { ok: false, kind: "error", message: cause.message };
    }
    return { ok: false, kind: "error", message: cause instanceof Error ? cause.message : CLAIM_REJECTED };
  }
}

/**
 * Decline a direct offer (`POST /api/v1/doer/offers/:id/decline`).
 */
export async function declineOffer(input: { offerId: string; reason?: string }): Promise<RpcResult<true>> {
  if (isDemo()) {
    return demoRespond((): RpcResult<true> => ({ ok: false, kind: "rejected", message: "Declining is not available in the demo." }));
  }

  try {
    const reason = input.reason?.trim();
    await api.post(
      `/doer/offers/${encodeURIComponent(input.offerId)}/decline`,
      reason ? { reason } : {},
    );
    return { ok: true, data: true };
  } catch (cause) {
    if (cause instanceof ApiError && (cause.status === 404 || cause.status === 409 || cause.status === 410)) {
      return { ok: false, kind: "rejected", message: DECLINE_REJECTED };
    }
    return {
      ok: false,
      kind: "error",
      message: cause instanceof Error ? cause.message : DECLINE_REJECTED,
    };
  }
}
