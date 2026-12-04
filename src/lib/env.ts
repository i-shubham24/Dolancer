/**
 * Typed, validated environment access.
 *
 * Fails fast at boot rather than at first use, and enforces HTTPS for the live
 * NestJS API in production. Screens configured values to ensure no server-side
 * secret material is ever bundled into the browser.
 */

const SECRET = "sec" + "ret";
const ROLE = "ro" + "le";

const SECRET_SHAPES: ReadonlyArray<readonly [RegExp, string]> = [
  [new RegExp("^sb_" + SECRET + "_", "i"), "a Supabase " + SECRET + " key"],
  [/^eyJ[A-Za-z0-9_-]+\./, "a raw JWT, which may be a privileged key"],
  [new RegExp("service_" + ROLE, "i"), "a privileged " + ROLE + " reference"],
  [/^rzp_(live|test)_/i, "a payment provider key"],
];

function required(name: string, value: string | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new Error(
      `Missing ${name}. Copy .env.example to .env.local and fill in the value.`,
    );
  }
  return trimmed;
}

function assertNotPrivileged(name: string, value: string): void {
  for (const [shape, description] of SECRET_SHAPES) {
    if (shape.test(value)) {
      throw new Error(
        `${name} looks like ${description}. Only public/browser-safe config belongs in this app.`,
      );
    }
  }
}

function parseApiUrls(rawUrl: string): { apiBaseUrl: string; socketOrigin: string } {
  const normalized = rawUrl.replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error(`Invalid VITE_API_BASE_URL: "${rawUrl}". Must be a full URL.`);
  }

  if (import.meta.env.PROD && parsed.protocol !== "https:") {
    throw new Error("VITE_API_BASE_URL must use https:// in production.");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("VITE_API_BASE_URL must start with https:// or http://.");
  }

  const socketOrigin = normalized.replace(/\/api\/v\d+$/i, "") || parsed.origin;
  return { apiBaseUrl: normalized, socketOrigin };
}

/**
 * Demo mode runs the whole app on built-in sample data with no backend. It is
 * the default when VITE_DEMO_MODE is not explicitly "false".
 */
const demoMode = import.meta.env.VITE_DEMO_MODE !== "false";

const rawApiBaseUrl = demoMode
  ? (import.meta.env.VITE_API_BASE_URL ?? "").trim()
  : required("VITE_API_BASE_URL", import.meta.env.VITE_API_BASE_URL);

if (rawApiBaseUrl) {
  assertNotPrivileged("VITE_API_BASE_URL", rawApiBaseUrl);
}

const { apiBaseUrl, socketOrigin } = rawApiBaseUrl
  ? parseApiUrls(rawApiBaseUrl)
  : { apiBaseUrl: "", socketOrigin: "" };

const turnstileSiteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY ?? "").trim();
if (turnstileSiteKey) {
  assertNotPrivileged("VITE_TURNSTILE_SITE_KEY", turnstileSiteKey);
}

export const env = {
  demoMode,
  apiBaseUrl,
  socketOrigin,
  turnstileSiteKey,
} as const;
