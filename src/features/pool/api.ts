import { ApiError, api, type RpcResult } from "@/lib/api-client";
import { toPaise } from "@/lib/paise";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { normalizeCategorySlug, normalizeProjectStatus } from "@/api/adapters";
import { TERMS_VERSION } from "@/features/auth/api";
import { withRouteFallback } from "@/lib/backend-capabilities";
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
  const normalized = (raw ?? "").trim().toUpperCase();
  if (normalized === "OFFERED") return "in_progress";
  if (normalized === "DECLINED" || normalized === "EXPIRED" || normalized === "WITHDRAWN" || normalized === "REMOVED") {
    return "cancelled";
  }
  const mapped = normalizeProjectStatus(raw);
  return mapped === "DRAFT" ? "in_progress" : mapped;
}

export function mapOfferDto(row: OfferOrPoolDto, defaultSource: "offer" | "open_pool"): PoolOffer {
  const payout = row.payoutInrMinor ?? row.doerPayoutPaise ?? row.payoutPaise ?? 0;
  const attachments: PoolAttachment[] | undefined = row.attachments?.map((att) => ({
    id: att.id,
    fileName: att.fileName ?? att.filename ?? "Attachment",
  }));

  return {
    id: row.projectId ?? row.poolListingId ?? row.id,
    listingId: row.poolListingId ?? row.listingId ?? (defaultSource === "open_pool" ? row.id : null),
    category: normalizeCategorySlug(row.discipline ?? row.category),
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
    const { demoPoolView, demoRespond } = await loadDemoData();
    return demoRespond(() => ({ items: sortOffers(demoPoolView(), sort), nextCursor: null }));
  }

  const query = new URLSearchParams();
  query.set("sort", sort);
  if (input.cursor) query.set("cursor", input.cursor);
  const qs = query.toString() ? `?${query.toString()}` : "";

  const [directRes, poolRes] = await Promise.all([
    // Offers (DO-007) are not on the backend yet: until they are, there are none to show,
    // the same as the open pool below, rather than an error on every visit.
    withRouteFallback(
      "doer-offers",
      () => api.get<{ items?: OfferOrPoolDto[]; nextCursor?: string | null } | OfferOrPoolDto[]>(`/doer/offers${qs}`),
      () => [] as OfferOrPoolDto[],
    ),
    api
      .get<{ items?: OfferOrPoolDto[] } | OfferOrPoolDto[]>(`/doer/pool${qs}`)
      // The open pool (DO-008) is a later fallback. Only "not there yet" is treated as
      // empty; any other failure is shown, not hidden.
      .catch((cause: unknown) => {
        if (cause instanceof ApiError && cause.status === 404) return [] as OfferOrPoolDto[];
        throw cause;
      }),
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
      listingId?: string | null;
      offerId?: string | null;
      source?: "offer" | "open_pool";
      termsVersion?: string | null;
    };

/**
 * Accept a direct offer (`POST /api/v1/doer/offers/:id/accept`) or claim from the open
 * pool (`POST /api/v1/doer/pool/:listingId/claim`), reconfirming IP assignment and
 * confidentiality per project (FR-DO-018) and enforcing error codes by server code.
 */
export async function claimProject(target: ClaimTarget): Promise<RpcResult<true>> {
  const projectId = typeof target === "string" ? target : target.id;
  const listingId = typeof target === "string" ? target : (target.listingId ?? target.id);
  const offerId = typeof target === "string" ? null : (target.offerId ?? null);
  const termsVersion = typeof target === "string" ? TERMS_VERSION : (target.termsVersion ?? TERMS_VERSION);

  if (isDemo()) {
    const { demoClaim, demoRespond } = await loadDemoData();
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
      await api.post(`/doer/pool/${encodeURIComponent(listingId)}/claim`, acceptPayload);
    }
    return { ok: true, data: true };
  } catch (cause) {
    if (cause instanceof ApiError) {
      const code = (cause.code ?? "").toUpperCase();
      if (code === "AT_CAPACITY" || cause.message.includes("AT_CAPACITY")) {
        return { ok: false, kind: "rejected", message: AT_CAPACITY_MESSAGE };
      }
      if (code === "NOT_VERIFIED" || code === "VERIFICATION_REQUIRED") {
        return { ok: false, kind: "rejected", message: "Complete your verification before accepting offers." };
      }
      if (
        code === "OFFER_EXPIRED" ||
        code === "LISTING_GONE" ||
        code === "ALREADY_TAKEN" ||
        cause.status === 404 ||
        cause.status === 409 ||
        cause.status === 410
      ) {
        return { ok: false, kind: "rejected", message: CLAIM_REJECTED };
      }
      if (cause.status === 422) {
        return { ok: false, kind: "rejected", message: cause.message || CLAIM_REJECTED };
      }
      return { ok: false, kind: "error", message: cause.message };
    }
    return { ok: false, kind: "error", message: cause instanceof Error ? cause.message : CLAIM_REJECTED };
  }
}

export type DeclineReasonCode = "not_my_area" | "schedule_full" | "payout_low" | "deadline_tight" | "other";

const DECLINE_REASON_TEXT: Record<DeclineReasonCode, string> = {
  not_my_area: "Not my area",
  schedule_full: "Schedule is full",
  payout_low: "Payout too low",
  deadline_tight: "Deadline too tight",
  other: "Other",
};

/** DO-007 decline body: `{ reason }`, optional free text up to 500 characters. */
export function declineBody(code?: DeclineReasonCode): { reason?: string } {
  return code ? { reason: DECLINE_REASON_TEXT[code] } : {};
}

/** DO-007 `GET /doer/offers/:id/attachments/:fileId` returns a signed URL to the redacted file. */
export async function fetchOfferAttachmentUrl(offerId: string, fileId: string): Promise<string> {
  if (isDemo()) throw new Error("Files can't be opened in the demo.");
  const res = await api.get<{ url?: string }>(
    `/doer/offers/${encodeURIComponent(offerId)}/attachments/${encodeURIComponent(fileId)}`,
  );
  if (!res?.url) throw new Error("That file can't be opened right now.");
  return res.url;
}

export async function declineOffer(input: { offerId: string; reasonCode?: DeclineReasonCode }): Promise<RpcResult<true>> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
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
    await api.post(`/doer/offers/${encodeURIComponent(input.offerId)}/decline`, declineBody(input.reasonCode));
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
