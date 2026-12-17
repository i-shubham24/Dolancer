import { api } from "@/lib/api-client";
import { toPaise } from "@/lib/paise";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import type { EarningsBalances, EarningsSummary } from "@/types/domain";

export interface LedgerRow {
  id: string;
  projectId: string;
  amountPaise: number;
  createdAt: string;
  tdsPaise?: number;
  netPaise?: number;
  status?: string;
}

/**
 * One payout row in `GET /doer/earnings`, as DO-010 plans it: `{ id, projectId,
 * projectLabel, grossInrMinor, tdsInrMinor, netInrMinor, status, method: { kind,
 * label }, utr, approvedAt, settledAt, kind: "project" | "referral_bonus" }`.
 */
export interface EarningsPayoutDto {
  id: string;
  projectId?: string | null;
  projectLabel?: string | null;
  grossInrMinor?: number | string | null;
  tdsInrMinor?: number | string | null;
  netInrMinor?: number | string | null;
  status?: "queued" | "sending" | "paid" | "failed" | "rerouted" | "withheld" | string;
  method?: { kind?: "upi" | "bank"; label?: string } | null;
  utr?: string | null;
  approvedAt?: string | null;
  settledAt?: string | null;
  kind?: "project" | "referral_bonus" | string;
}

/** DO-010 `GET /doer/earnings`: `{ balances, fy: { label, grossInrMinor, tdsInrMinor, netInrMinor, tdsThresholdCrossed }, payouts, nextCursor }`. */
export interface EarningsApiDto {
  balances?: EarningsBalances;
  fy?: {
    label?: string;
    grossInrMinor?: number | string;
    tdsInrMinor?: number | string;
    netInrMinor?: number | string;
    tdsThresholdCrossed?: boolean;
  } | null;
  payouts?: EarningsPayoutDto[];
  nextCursor?: string | null;
}

/** DO-010 `GET /doer/earnings/tds-certificates`: `[{ fy, quarter, available, url }]`. */
export interface TdsCertificate {
  id: string;
  fy: string;
  quarter?: string;
  available: boolean;
  url?: string | null;
}

export function mapTdsCertificates(rows: Array<{ fy?: string; quarter?: string; available?: boolean; url?: string | null }> | null | undefined): TdsCertificate[] {
  return (Array.isArray(rows) ? rows : []).flatMap((row) =>
    row && typeof row.fy === "string"
      ? [{ id: `${row.fy}-${row.quarter ?? ""}`, fy: row.fy, quarter: row.quarter, available: row.available === true && Boolean(row.url), url: row.url ?? null }]
      : [],
  );
}

/**
 * Totals for the FY block come from the server's `fy` object, so gross, TDS and net
 * describe the same period (never lifetime net beside FY gross).
 */
export function mapEarningsSummary(data: EarningsApiDto | null | undefined): EarningsSummary {
  return {
    grossPaise: toPaise(data?.fy?.grossInrMinor ?? 0),
    taxWithheldPaise: toPaise(data?.fy?.tdsInrMinor ?? 0),
    netPaise: toPaise(data?.fy?.netInrMinor ?? 0),
    balances: data?.balances,
    fy: data?.fy?.label,
  };
}

export async function fetchEarningsPayload(): Promise<EarningsApiDto> {
  return api.get<EarningsApiDto>("/doer/earnings");
}

/**
 * Earnings summary from `GET /api/v1/doer/earnings` (available/pending/lifetime balances,
 * gross, Section 194J TDS withheld, and net payouts).
 */
/** Earnings summary from `GET /api/v1/doer/earnings` (DO-010). */
export async function fetchEarningsSummary(): Promise<EarningsSummary> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.earnings);
  }
  return mapEarningsSummary(await fetchEarningsPayload());
}

export async function fetchLedger(): Promise<LedgerRow[]> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.ledger);
  }

  const data = await fetchEarningsPayload();
  return (data?.payouts ?? [])
    .filter((row) => Boolean(row && typeof row.id === "string"))
    .filter((row) => {
      const st = (row.status ?? "").trim().toLowerCase();
      return st !== "withheld" && st !== "failed";
    })
    .map((row) => ({
      id: row.id,
      projectId: row.projectId ?? "",
      amountPaise: toPaise(row.grossInrMinor ?? 0),
      tdsPaise: toPaise(row.tdsInrMinor ?? 0),
      netPaise: toPaise(row.netInrMinor ?? row.grossInrMinor ?? 0),
      createdAt: row.settledAt ?? row.approvedAt ?? "",
      status: row.status,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** DO-010 `GET /doer/earnings/statements/:fy` returns a signed URL to the PDF, not the file itself. */
export async function fetchEarningsStatementUrl(fy: string): Promise<string> {
  if (isDemo()) {
    throw new Error("Server statements are unavailable in demo mode.");
  }
  const res = await api.get<{ url?: string }>(`/doer/earnings/statements/${encodeURIComponent(fy)}`);
  if (!res?.url) throw new Error("The statement is not ready yet.");
  return res.url;
}

export async function fetchTdsCertificates(): Promise<TdsCertificate[]> {
  if (isDemo()) {
    const { demoRespond } = await loadDemoData();
    return demoRespond(() => []);
  }
  return mapTdsCertificates(
    await api.get<Array<{ fy?: string; quarter?: string; available?: boolean; url?: string | null }>>(
      "/doer/earnings/tds-certificates",
    ),
  );
}
