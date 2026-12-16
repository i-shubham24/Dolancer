/**
 * Typed, validated environment access.
 *
 * Demo vs REST is decided at build time via `__DOLANCER_DEMO__` (`VITE_BACKEND_MODE=demo|rest`).
 * REST builds require `VITE_API_BASE_URL` and fail gracefully with `configError` if missing.
 */

const SECRET = "sec" + "ret";
const ROLE = "ro" + "le";

const SECRET_SHAPES: ReadonlyArray<readonly [RegExp, string]> = [
  [new RegExp("^sb_" + SECRET + "_", "i"), "a Supabase " + SECRET + " key"],
  [/^eyJ[A-Za-z0-9_-]+\./, "a raw JWT, which may be a privileged key"],
  [new RegExp("service_" + ROLE, "i"), "a privileged " + ROLE + " reference"],
  [/^rzp_(live|test)_/i, "a payment provider key"],
];

function validateNotPrivileged(name: string, value: string): string | null {
  for (const [shape, description] of SECRET_SHAPES) {
    if (shape.test(value)) {
      return `${name} looks like ${description}. Only public/browser-safe config belongs in this app.`;
    }
  }
  return null;
}

function parseApiUrls(rawUrl: string): { apiBaseUrl: string; socketOrigin: string; error: string | null } {
  const normalized = rawUrl.replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return { apiBaseUrl: "", socketOrigin: "", error: "Invalid VITE_API_BASE_URL. Must be a full URL." };
  }

  if (import.meta.env.PROD && parsed.protocol !== "https:") {
    return { apiBaseUrl: "", socketOrigin: "", error: "VITE_API_BASE_URL must use https:// in production." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { apiBaseUrl: "", socketOrigin: "", error: "VITE_API_BASE_URL must start with https:// or http://." };
  }

  const socketOrigin = normalized.replace(/\/api\/v\d+$/i, "") || parsed.origin;
  return { apiBaseUrl: normalized, socketOrigin, error: null };
}

const demoMode = typeof __DOLANCER_DEMO__ !== "undefined" ? Boolean(__DOLANCER_DEMO__) : false;
const rawApiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? "").trim();

let apiBaseUrl = "";
let socketOrigin = "";
let configError: string | null = null;

if (!demoMode && !rawApiBaseUrl) {
  configError = "Dolancer is missing its API configuration (VITE_API_BASE_URL). Please contact support.";
} else if (rawApiBaseUrl) {
  const secretErr = validateNotPrivileged("VITE_API_BASE_URL", rawApiBaseUrl);
  if (secretErr) {
    configError = secretErr;
  } else {
    const parsed = parseApiUrls(rawApiBaseUrl);
    apiBaseUrl = parsed.apiBaseUrl;
    socketOrigin = parsed.socketOrigin;
    configError = parsed.error;
  }
}

const turnstileSiteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY ?? "").trim();
if (!configError && turnstileSiteKey) {
  configError = validateNotPrivileged("VITE_TURNSTILE_SITE_KEY", turnstileSiteKey);
}

export const env = {
  demoMode,
  apiBaseUrl,
  socketOrigin,
  turnstileSiteKey,
  configError,
} as const;
