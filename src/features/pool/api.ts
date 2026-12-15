import { ApiError, api, type RpcResult } from "@/lib/api-client";
import { toPaise } from "@/lib/paise";
import { demo, demoClaim, demoPoolView, demoRespond, isDemo } from "@/lib/demo-data";
import { TERMS_VERSION } from "@/features/auth/api";
import type { ProjectStatus } from "@/types/database";
import type { PoolAttachment, PoolOffer } from "@/types/domain";

export type PoolSort = "newest" | "payout" | "deadline";

const PAGE_SIZE = 20;

const CLAIM_REJECTED = "This offer is no longer available. Ask your supervisor if you need clarification.";
const AT_CAPACITY_MESSAGE = "At maximum project capacity (3/3).";
const DECLINE_REJECTED = "This offer has already ended, so there is nothing to decline.";

interface OfferOrPoolDto {
  id: string;
  projectId?: string;
  listingId?: string;
  poolListingId?: string;
  offerId?: string | null;
  category?: string;
  discipline?: string;
  subCategory?: string | null;
  partName?: string | null;
  status?: string;
  payoutInrMinor?: number | string | null;
  doerPayoutPaise?: number | string | null;
  payoutPaise?: number | string | null;
  deadlineUtc?: string | null;
  deadlineAt?: string | null;
  deliveryAt?: string | null;
  createdAt: string;
  doerBrief?: string | null;
  brief?: string | null;
  attachments?: Array<{ id: string; fileName?: string; filename?: string }>;
  supervisor?: { firstName?: string | null } | null;
  expiresAt?: string | null;
  offerExpiresAt?: string | null;
  scopeNote?: string | null;
  termsVersion?: string | null;
  source?: "offer" | "open_pool";
}

function mapOfferStatus(raw: string | undefined): ProjectStatus {
  const normalized = (raw ?? "").trim().toLowerCase();
  switch (normalized) {
    case "accepted":
    case "in_progress":
      return "in_progress";
    case "in_review":
      return "in_review";
    case "delivered":
      return "delivered";
    case "completed":
    case "approved":
      return "approved";
    case "declined":
    case "expired":
    case "withdrawn":
    case "cancelled":
    case "removed":
      return "cancelled";
    case "offered":
    case "claimed":
      return "claimed";
    case "quoted":
      return "quoted";
    default:
      return "paid";
  }
}

export function mapOfferDto(row: OfferOrPoolDto, defaultSource: "offer" | "open_pool"): PoolOffer {
  const payout = row.payoutInrMinor ?? row.doerPayoutPaise ?? row.payoutPaise ?? 0;
  const attachments: PoolAttachment[] | undefined = row.attachments?.map((att) => ({
    id: att.id,
    fileName: att.fileName ?? att.filename ?? "Attachment",
  }));

  return {
    id: row.projectId ?? row.poolListingId ?? row.id,
    category: row.discipline ?? row.category ?? "General",
    subCategory: row.subCategory ?? null,
    status: mapOfferStatus(row.status),
    payoutPaise: toPaise(payout),
    deliveryAt: row.deadlineUtc ?? row.deadlineAt ?? row.deliveryAt ?? null,
    createdAt: row.createdAt,
    brief: row.doerBrief ?? row.brief ?? null,
    attachments,
    supervisorFirstName: row.supervisor?.firstName ?? null,
    offerId: defaultSource === "offer" ? (row.offerId ?? row.id) : (row.offerId ?? null),
    offerExpiresAt: row.offerExpiresAt ?? row.expiresAt ?? null,
    scopeNote: row.scopeNote ?? row.partName ?? null,
    source: row.source ?? defaultSource,
    termsVersion: row.termsVersion ?? TERMS_VERSION,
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
    api.get<{ items?: OfferOrPoolDto[]; nextCursor?: string | null } | OfferOrPoolDto[]>(`/doer/offers${qs}`),
    api
      .get<{ items?: OfferOrPoolDto[] } | OfferOrPoolDto[]>(`/doer/pool${qs}`)
      .catch(() => [] as OfferOrPoolDto[]),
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
    nextCursor: Array.isArray(directRes) ? null : (directRes?.nextCursor ?? null),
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
 * pool (`POST /api/v1/doer/pool/:listingId/claim`), reconfirming IP assignment and
 * confidentiality per project (FR-DO-018) and enforcing the 3-project cap (422 AT_CAPACITY).
 */
export async function claimProject(target: ClaimTarget): Promise<RpcResult<true>> {
  const projectId = typeof target === "string" ? target : target.id;
  const offerId = typeof target === "string" ? null : (target.offerId ?? null);
  const termsVersion = typeof target === "string" ? TERMS_VERSION : (target.termsVersion ?? TERMS_VERSION);

  if (isDemo()) {
    return demoRespond(
      (): RpcResult<true> =>
        demoClaim(projectId)
          ? { ok: true, data: true }
          : { ok: false, kind: "rejected", message: CLAIM_REJECTED },
    );
  }

  const acceptPayload = {
    acceptIpAndConfidentiality: true,
    termsVersion,
  };

  try {
    if (offerId) {
      await api.post(`/doer/offers/${encodeURIComponent(offerId)}/accept`, acceptPayload);
    } else {
      await api.post(`/doer/pool/${encodeURIComponent(projectId)}/claim`, acceptPayload);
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

export async function declineOffer(input: { offerId: string; reason?: string }): Promise<RpcResult<true>> {
  if (isDemo()) {
    return demoRespond((): RpcResult<true> => {
      const before = demo.pool.length;
      demo.pool = demo.pool.filter((entry) => entry.offerId !== input.offerId && entry.id !== input.offerId);
      demo.invites = demo.invites.filter((inv) => inv.offerId !== input.offerId);
      return demo.pool.length < before
        ? { ok: true, data: true }
        : { ok: false, kind: "rejected", message: DECLINE_REJECTED };
    });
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
