import { api } from "@/lib/api-client";
import { toPaise } from "@/lib/paise";
import { demo, demoRespond, isDemo } from "@/lib/demo-data";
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

export interface EarningsPayoutDto {
  id: string;
  projectId: string;
  grossInrMinor?: number | string | null;
  amountPaise?: number | string | null;
  tdsInrMinor?: number | string | null;
  netInrMinor?: number | string | null;
  status?: "queued" | "processing" | "sending" | "paid" | "failed" | "rerouted" | "withheld";
  methodKind?: "upi" | "bank";
  methodType?: "upi" | "bank";
  methodName?: string;
  methodDisplay?: string;
  utr?: string | null;
  approvedAt?: string;
  settledAt?: string | null;
  createdAt?: string;
}

export interface EarningsApiDto {
  balances?: EarningsBalances;
  fy?: string;
  grossInrMinor?: number | string;
  tdsInrMinor?: number | string;
  netInrMinor?: number | string;
  payouts?: EarningsPayoutDto[];
}

export interface TdsCertificate {
  id: string;
  fy: string;
  quarter?: string;
  downloadUrl?: string;
  issuedAt?: string;
}

/**
 * Earnings summary from `GET /api/v1/doer/earnings` (available/pending/lifetime balances,
 * gross, Section 194J TDS withheld, and net payouts).
 */
export async function fetchEarningsSummary(): Promise<EarningsSummary> {
  if (isDemo()) return demoRespond(() => demo.earnings);

  const data = await api.get<EarningsApiDto>("/doer/earnings");
  const payouts = data?.payouts ?? [];
  const grossFromPayouts = payouts.reduce(
    (sum, row) => sum + toPaise(row.grossInrMinor ?? row.amountPaise ?? 0),
    0,
  );
  const tdsFromPayouts = payouts.reduce((sum, row) => sum + toPaise(row.tdsInrMinor ?? 0), 0);
  const netFromPayouts = payouts.reduce(
    (sum, row) => sum + toPaise(row.netInrMinor ?? row.grossInrMinor ?? row.amountPaise ?? 0),
    0,
  );

  const grossPaise = data?.grossInrMinor !== undefined ? toPaise(data.grossInrMinor) : grossFromPayouts;
  const taxWithheldPaise = data?.tdsInrMinor !== undefined ? toPaise(data.tdsInrMinor) : tdsFromPayouts;
  const netPaise =
    data?.netInrMinor !== undefined
      ? toPaise(data.netInrMinor)
      : data?.balances?.lifetimePaidInrMinor !== undefined
        ? toPaise(data.balances.lifetimePaidInrMinor)
        : netFromPayouts;

  return {
    grossPaise,
    taxWithheldPaise,
    netPaise,
    balances: data?.balances,
    fy: data?.fy,
  };
}

export async function fetchLedger(): Promise<LedgerRow[]> {
  if (isDemo()) return demoRespond(() => demo.ledger);

  const data = await api.get<EarningsApiDto>("/doer/earnings");
  return (data?.payouts ?? [])
    .filter((row) => row.status !== "withheld" && row.status !== "failed")
    .map((row) => ({
      id: row.id,
      projectId: row.projectId,
      amountPaise: toPaise(row.grossInrMinor ?? row.amountPaise ?? 0),
      tdsPaise: toPaise(row.tdsInrMinor ?? 0),
      netPaise: toPaise(row.netInrMinor ?? row.grossInrMinor ?? row.amountPaise ?? 0),
      createdAt: row.createdAt ?? row.approvedAt ?? new Date().toISOString(),
      status: row.status,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function fetchEarningsStatementCsv(fy: string): Promise<Blob> {
  if (isDemo()) {
    throw new Error("Server statements are unavailable in demo mode.");
  }
  return api.blob(`/doer/earnings/statements/${encodeURIComponent(fy)}`);
}

export async function fetchTdsCertificates(): Promise<TdsCertificate[]> {
  if (isDemo()) return demoRespond(() => []);
  const res = await api.get<{ items?: TdsCertificate[] } | TdsCertificate[]>("/doer/earnings/tds-certificates");
  return Array.isArray(res) ? res : (res?.items ?? []);
}
