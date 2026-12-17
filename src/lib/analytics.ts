/**
 * Privacy-safe analytics (PRD §21.1, §21.4).
 *
 * Events go to the Dolancer property only: `VITE_ANALYTICS_ENDPOINT` when it is set
 * (sent with `navigator.sendBeacon`, no cookies, no user or device identifier), or a
 * `window.__dolancerAnalytics` adapter if one is installed. With neither, nothing is
 * sent. Never records PII, project briefs, titles, file names or chat text.
 *
 * Events fire on state changes only (a new offer seen, a level reached), never on a
 * plain read, and a property is left out rather than filled with a made-up value.
 */

export type DolancerEventMap = {
  doer_signup_completed: { fields: string[]; experience_tier: string };
  verification_submitted: { days_since_signup?: number };
  verification_approved: { hours_to_approve?: number };
  offer_received: { category: string; payout_band: string; level?: string };
  offer_accepted: { minutes_to_accept?: number };
  offer_declined: { reason: string };
  work_started: { hours_since_accept: number };
  work_submitted: { hours_since_start: number };
  payout_received: { amount_band: string; days_since_approval?: number };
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

const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const ENDPOINT = (metaEnv.VITE_ANALYTICS_ENDPOINT ?? "").trim();

/** The beacon body: event name, properties and a timestamp. No identifiers. */
export function analyticsPayload<K extends DolancerEventName>(
  event: K,
  properties: DolancerEventMap[K],
  now: Date = new Date(),
): string {
  return JSON.stringify({ property: "dolancer", event, properties, at: now.toISOString() });
}

function beacon(body: string): void {
  if (!ENDPOINT || !/^https:\/\//i.test(ENDPOINT)) return;
  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon(ENDPOINT, new Blob([body], { type: "application/json" }));
      return;
    }
    void fetch(ENDPOINT, { method: "POST", body, keepalive: true, credentials: "omit", headers: { "Content-Type": "application/json" } });
  } catch {
    // Analytics must never interrupt user actions.
  }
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
    return;
  }
  beacon(analyticsPayload(event, properties));
}

/**
 * Ids this device has already reported for an event, so `offer_received` and
 * `payout_received` fire once per offer or payout rather than on every poll.
 * The first read only records what exists, so history is not replayed as new.
 */
export function trackNew(key: string, ids: string[], onNew: (id: string) => void): void {
  try {
    const storageKey = `dolancer.seen.${key}`;
    const raw = localStorage.getItem(storageKey);
    const seen = new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    const firstRun = raw === null;
    for (const id of ids) {
      if (!seen.has(id)) {
        if (!firstRun) onNew(id);
        seen.add(id);
      }
    }
    localStorage.setItem(storageKey, JSON.stringify([...seen].slice(-500)));
  } catch {
    // Storage blocked: skip the events rather than fire them on every poll.
  }
}

export function hoursBetween(from: string | null | undefined, to: string | null | undefined): number | undefined {
  if (!from || !to) return undefined;
  const diff = Date.parse(to) - Date.parse(from);
  return Number.isFinite(diff) && diff >= 0 ? Math.round(diff / 36e5) : undefined;
}
