/**
 * Indian financial year helpers (April to March).
 *
 * The ledger carries only released payouts, so FY filtering is purely a
 * client-side view over dates the database already gave us. Summary figures
 * stay cumulative and are labelled as such.
 */

export function fyStartYear(date: Date): number {
  return date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
}

export function fyLabel(startYear: number): string {
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

export function currentFyStartYear(now: Date = new Date()): number {
  return fyStartYear(now);
}

/** Distinct FY start years present in the given ISO dates, newest first. */
export function fyOptions(isoDates: string[]): number[] {
  const years = new Set<number>();
  for (const iso of isoDates) {
    const time = Date.parse(iso);
    if (!Number.isNaN(time)) years.add(fyStartYear(new Date(time)));
  }
  return [...years].sort((a, b) => b - a);
}

export function inFinancialYear(iso: string, startYear: number): boolean {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return false;
  return fyStartYear(new Date(time)) === startYear;
}

/** Section 194J TDS threshold from FY 2025-26: ₹50,000 (5,000,000 paise) at 10%. */
export const TDS_194J_THRESHOLD_PAISE = 5_000_000;
export const TDS_194J_RATE = 0.1;

/**
 * Computes Section 194J TDS (10%) on cumulative FY gross payments exceeding ₹50,000.
 * When a payment pushes the cumulative FY total above ₹50,000, cumulative 10% TDS
 * is computed on the FY gross minus any TDS already withheld earlier in the same FY.
 */
export function computeSection194JTds(input: {
  previousFyGrossPaise: number;
  currentGrossPaise: number;
  previousFyTdsPaise?: number;
}): { grossPaise: number; tdsPaise: number; netPaise: number } {
  const grossPaise = Math.max(0, Math.round(input.currentGrossPaise));
  const previousGross = Math.max(0, Math.round(input.previousFyGrossPaise));
  const alreadyWithheld = Math.max(0, Math.round(input.previousFyTdsPaise ?? 0));
  const cumulativeGross = previousGross + grossPaise;

  if (cumulativeGross <= TDS_194J_THRESHOLD_PAISE) {
    return { grossPaise, tdsPaise: 0, netPaise: grossPaise };
  }

  const targetCumulativeTds = Math.round(cumulativeGross * TDS_194J_RATE);
  const rawTds = Math.max(0, targetCumulativeTds - alreadyWithheld);
  const tdsPaise = Math.min(grossPaise, rawTds);
  return {
    grossPaise,
    tdsPaise,
    netPaise: grossPaise - tdsPaise,
  };
}
