/**
 * Privacy-safe analytics wrapper (PRD §21.4).
 *
 * Uses a separate Dolancer property hook and defaults cleanly to a no-op when
 * no analytics adapter is configured. Never records PII, project briefs, titles,
 * file names or chat text.
 */

export type DolancerEventMap = {
  doer_signup_completed: { fields: string[]; experience_tier: string };
  verification_submitted: { days_since_signup: number };
  verification_approved: { hours_to_approve: number };
  offer_received: { category: string; payout_band: string; level: string };
  offer_accepted: { minutes_to_accept: number };
  offer_declined: { reason: string };
  work_started: { hours_since_accept: number };
  work_submitted: { hours_since_start: number };
  payout_received: { amount_band: string; days_since_approval: number };
  level_up: { new_level: string; projects_completed: number };
  training_completed: { module_id: string };
};

export type DolancerEventName = keyof DolancerEventMap;

type AnalyticsTransport = <K extends DolancerEventName>(
  event: K,
  properties: DolancerEventMap[K],
) => void;

export function payoutBandFromPaise(paise: number): string {
  const inr = Math.round(paise / 100);
  if (inr < 1_000) return "under_1k";
  if (inr < 5_000) return "1k_to_5k";
  if (inr < 15_000) return "5k_to_15k";
  if (inr < 30_000) return "15k_to_30k";
  return "30k_plus";
}

export function track<K extends DolancerEventName>(
  event: K,
  properties: DolancerEventMap[K],
): void {
  if (typeof window === "undefined") return;
  const transport = (window as unknown as { __dolancerAnalytics?: AnalyticsTransport }).__dolancerAnalytics;
  if (typeof transport === "function") {
    try {
      transport(event, properties);
    } catch {
      // Analytics must never interrupt user actions.
    }
  }
}
