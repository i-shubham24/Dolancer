import { api } from "@/lib/api-client";
import { toPaise } from "@/lib/paise";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { IFSC_PATTERN, sameName } from "@/features/verification/api";
import { fetchEarningsPayload, type EarningsPayoutDto } from "@/features/earnings/api";
import { hoursBetween, payoutBandFromPaise, track, trackNew } from "@/lib/analytics";

export type PayoutMethodKind = "upi" | "bank";

export interface PayoutMethod {
  id: string;
  kind: PayoutMethodKind;
  /** The UPI ID, or the bank's name. */
  label: string;
  /** Last four digits of a bank account; null for UPI. */
  last4: string | null;
  /** The account holder's name as verified. */
  holderName: string;
  primary: boolean;
  /** When a newly saved method starts getting payouts; null once it does. */
  activeFrom: string | null;
}

export type PayoutStatus = "sending" | "paid" | "failed" | "rerouted" | "withheld";

export interface Payout {
  id: string;
  projectId: string;
  /** DO-010 `projectLabel`, e.g. "Design · Brand identity". */
  projectLabel?: string | null;
  amountPaise: number;
  grossPaise: number;
  tdsPaise: number;
  netPaise: number;
  status: PayoutStatus;
  methodKind: PayoutMethodKind;
  methodName: string;
  utr: string | null;
  approvedAt: string;
  settledAt: string | null;
}

export type NewPayoutMethod =
  | { kind: "upi"; vpa: string }
  | { kind: "bank"; accountNumber: string; ifsc: string; holderName: string };

export const HOLD_HOURS = 24;

export const UPI_PATTERN = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
export const ACCOUNT_PATTERN = /^\d{9,18}$/;

export function methodName(method: Pick<PayoutMethod, "kind" | "label" | "last4">): string {
  return method.kind === "upi" ? method.label : `${method.label} ••${method.last4 ?? ""}`;
}

export function activeMethod(methods: PayoutMethod[], now = Date.now()): PayoutMethod | null {
  const ready = methods.filter((method) => !method.activeFrom || new Date(method.activeFrom).getTime() <= now);
  return ready.find((method) => method.primary) ?? ready[0] ?? null;
}

export function newMethodProblem(input: NewPayoutMethod): string | null {
  if (input.kind === "upi") return UPI_PATTERN.test(input.vpa) ? null : "That does not look like a UPI ID. It looks like name@bank.";
  if (!ACCOUNT_PATTERN.test(input.accountNumber)) return "Account numbers are 9 to 18 digits.";
  if (!IFSC_PATTERN.test(input.ifsc)) return "That does not look like an IFSC code.";
  if (input.holderName.trim().length < 3) return "Enter the name on the account.";
  return null;
}

/* ------------------------------------------------------------------ */
/*  Demo                                                               */
/* ------------------------------------------------------------------ */

const IFSC_BANKS: Record<string, string> = { HDFC: "HDFC Bank", ICIC: "ICICI Bank", SBIN: "State Bank of India", UTIB: "Axis Bank", KKBK: "Kotak Bank", PUNB: "Punjab National Bank", BARB: "Bank of Baroda" };
const bankFor = (ifsc: string) => IFSC_BANKS[ifsc.slice(0, 4)] ?? "Your bank";
const utr = () => String(Math.floor(4e11 + Math.random() * 5e11));

let demoSendingTimer: number | null = null;

function demoSettleSoon(
  demo: Awaited<ReturnType<typeof loadDemoData>>["demo"],
  demoId: Awaited<ReturnType<typeof loadDemoData>>["demoId"],
) {
  if (demoSendingTimer !== null) return;
  demoSendingTimer = window.setTimeout(() => {
    for (const payout of demo.payouts) {
      if (payout.status !== "sending") continue;
      payout.status = "paid";
      payout.utr = utr();
      payout.settledAt = new Date().toISOString();
      demo.notifications.unshift({
        id: demoId("note"),
        template_type: "payout_released",
        deep_link: "/payouts",
        read_at: null,
        created_at: payout.settledAt,
      });
    }
  }, 15_000);
}

/* ------------------------------------------------------------------ */
/*  Reads                                                              */
/* ------------------------------------------------------------------ */

interface PayoutMethodDto {
  id: string;
  kind?: PayoutMethodKind;
  methodType?: PayoutMethodKind;
  vpaMasked?: string | null;
  bankName?: string | null;
  label?: string | null;
  last4?: string | null;
  accountLast4?: string | null;
  holderName: string;
  primary?: boolean;
  isPrimary?: boolean;
  activeFrom?: string | null;
}

export async function fetchPayoutMethods(): Promise<PayoutMethod[]> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.payoutMethods);
  }

  const res = await api.get<{ items?: PayoutMethodDto[] } | PayoutMethodDto[]>("/doer/payout-methods");
  const rows = Array.isArray(res) ? res : (res?.items ?? []);
  return rows.map((row) => {
    const kind = row.kind ?? row.methodType ?? "bank";
    return {
      id: row.id,
      kind,
      label: row.label ?? (kind === "upi" ? (row.vpaMasked ?? "") : (row.bankName ?? "Bank account")),
      last4: row.last4 ?? row.accountLast4 ?? null,
      holderName: row.holderName,
      primary: Boolean(row.primary ?? row.isPrimary),
      activeFrom: row.activeFrom ?? null,
    };
  });
}

function normalizePayoutStatus(raw: string | undefined): PayoutStatus {
  const lower = (raw ?? "sending").trim().toLowerCase();
  if (lower === "queued" || lower === "processing" || lower === "sending") return "sending";
  if (lower === "paid" || lower === "completed") return "paid";
  if (lower === "failed" || lower === "rerouted" || lower === "withheld") return lower;
  return "sending";
}

export async function fetchPayouts(): Promise<Payout[]> {
  if (isDemo()) {
    const { demo, demoId, demoRespond } = await loadDemoData();
    demoSettleSoon(demo, demoId);
    return demoRespond(() => demo.payouts);
  }

  const payouts = mapPayouts((await fetchEarningsPayload())?.payouts);
  // `payout_received` once per payout this device sees reach "paid".
  const paid = new Map(payouts.filter((payout) => payout.status === "paid").map((payout) => [payout.id, payout]));
  trackNew("payouts", [...paid.keys()], (id) => {
    const payout = paid.get(id);
    if (!payout) return;
    const hours = hoursBetween(payout.approvedAt, payout.settledAt);
    track("payout_received", {
      amount_band: payoutBandFromPaise(payout.netPaise),
      ...(hours === undefined ? {} : { days_since_approval: Math.round(hours / 24) }),
    });
  });
  return payouts;
}

/** DO-010 payout rows to the app shape. A malformed row is skipped, not fatal. */
export function mapPayouts(rows: EarningsPayoutDto[] | null | undefined): Payout[] {
  return (rows ?? []).flatMap((row) => {
    if (!row || typeof row.id !== "string") return [];
    const status = normalizePayoutStatus(row.status);
    const gross = toPaise(row.grossInrMinor ?? 0);
    const tds = toPaise(row.tdsInrMinor ?? 0);
    const net =
      row.netInrMinor !== undefined && row.netInrMinor !== null
        ? toPaise(row.netInrMinor)
        : Math.max(0, gross - tds);
    const kind: PayoutMethodKind = row.method?.kind === "upi" ? "upi" : "bank";
    return [
      {
        id: row.id,
        projectId: row.projectId ?? "",
        projectLabel: row.projectLabel ?? (row.kind === "referral_bonus" ? "Referral bonus" : null),
        amountPaise: gross,
        grossPaise: gross,
        tdsPaise: tds,
        netPaise: net,
        status,
        methodKind: kind,
        methodName: row.method?.label ?? (kind === "upi" ? "UPI" : "Bank account"),
        utr: row.utr ?? null,
        approvedAt: row.approvedAt ?? row.settledAt ?? "",
        settledAt: row.settledAt ?? null,
      },
    ];
  });
}

/* ------------------------------------------------------------------ */
/*  Writes                                                             */
/* ------------------------------------------------------------------ */

/** Verify account ownership via `POST /api/v1/doer/payout-methods/check`. */
export async function checkPayoutAccount(input: NewPayoutMethod, profileName: string): Promise<{ holderName: string; matches: boolean }> {
  const problem = newMethodProblem(input);
  if (problem) throw new Error(problem);

  let holderName: string;
  if (isDemo()) {
    const { demoRespond } = await loadDemoData();
    holderName = await demoRespond(() => (input.kind === "bank" ? input.holderName : profileName).trim().toUpperCase());
  } else {
    const res = await api.post<{ holderName?: string }>("/doer/payout-methods/check", input);
    holderName = String(res?.holderName ?? "");
  }
  return { holderName, matches: sameName(holderName, profileName) };
}

/** Send an email OTP before payout details change (`POST /api/v1/doer/payout-methods/code`). */
export async function sendPayoutCode(): Promise<void> {
  if (isDemo()) {
    const { demoRespond } = await loadDemoData();
    await demoRespond(() => null);
    return;
  }
  await api.post("/doer/payout-methods/code", {});
}

/** Save a verified UPI ID or bank account (`POST /api/v1/doer/payout-methods`). */
export async function savePayoutMethod(input: NewPayoutMethod, code: string, replaces: string | null): Promise<void> {
  const problem = newMethodProblem(input);
  if (problem) throw new Error(problem);
  if (!/^\d{6}$/.test(code)) throw new Error("Enter the 6-digit code.");

  if (isDemo()) {
    const { demo, demoId, demoRespond } = await loadDemoData();
    await demoRespond(() => {
      const old = replaces ? demo.payoutMethods.find((method) => method.id === replaces) : undefined;
      const others = demo.payoutMethods.filter((method) => method.id !== replaces && method.kind !== input.kind);
      const first = demo.payoutMethods.length === 0;
      const added: PayoutMethod = {
        id: demoId("method"),
        kind: input.kind,
        label: input.kind === "upi" ? input.vpa.toLowerCase() : bankFor(input.ifsc),
        last4: input.kind === "bank" ? input.accountNumber.slice(-4) : null,
        holderName: input.kind === "bank" ? input.holderName.trim().toUpperCase() : (demo.profile.full_name ?? "").toUpperCase(),
        primary: old?.primary ?? others.length === 0,
        activeFrom: first ? null : new Date(Date.now() + HOLD_HOURS * 3_600_000).toISOString(),
      };
      demo.payoutMethods = [...others, added].sort((a, b) => Number(b.primary) - Number(a.primary));
      return null;
    });
    return;
  }

  const body =
    input.kind === "upi"
      ? { kind: "upi", vpa: input.vpa, code, ...(replaces ? { replaces } : {}) }
      : {
          kind: "bank",
          accountNumber: input.accountNumber,
          ifsc: input.ifsc,
          holderName: input.holderName.trim(),
          code,
          ...(replaces ? { replaces } : {}),
        };
  await api.post("/doer/payout-methods", body);
}

/** Set primary payout method (`POST /api/v1/doer/payout-methods/:id/primary`). */
export async function makePrimaryMethod(id: string): Promise<void> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    await demoRespond(() => {
      demo.payoutMethods = demo.payoutMethods
        .map((method) => ({ ...method, primary: method.id === id }))
        .sort((a, b) => Number(b.primary) - Number(a.primary));
      return null;
    });
    return;
  }
  await api.post(`/doer/payout-methods/${encodeURIComponent(id)}/primary`, {});
}
