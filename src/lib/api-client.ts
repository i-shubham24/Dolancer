import { env } from "./env";

export interface AuthUser {
  id: string;
  email: string;
  role: string;
  fullName?: string | null;
  country?: string | null;
  status?: "ACTIVE" | "SUSPENDED" | "REMOVED" | string;
  twoFactorEnabled?: boolean;
  mfaVerified?: boolean;
}

export interface AuthSession {
  accessToken: string;
  refreshToken?: string | null;
  user: AuthUser;
}

export type RpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; kind: "rejected"; message: string }
  | { ok: false; kind: "error"; message: string };

/** `ApiError.code` for a route the backend does not have (see `isRouteNotFoundMessage`). */
export const ROUTE_NOT_FOUND = "ROUTE_NOT_FOUND";

export class ApiError extends Error {
  status: number;
  code: string | null;
  retryAfterSeconds?: number;

  constructor(status: number, message: string, code: string | null = null, retryAfterSeconds?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function isDoerRole(role: string | null | undefined): boolean {
  return typeof role === "string" && role.trim().toLowerCase() === "doer";
}

export function readXsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

const REFRESH_KEY = "dolancer.refresh";

function readRefreshToken(): string | null {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage.getItem(REFRESH_KEY) : null;
  } catch {
    return null;
  }
}

function writeRefreshToken(token: string | null): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    if (token) sessionStorage.setItem(REFRESH_KEY, token);
    else sessionStorage.removeItem(REFRESH_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Access token stays strictly in memory; refresh token sits in sessionStorage at most
 * until HTTP-only cookie sessions land (NFR-011).
 */
let memorySession: AuthSession | null = null;

/**
 * Non-secret session presence cookie (contains no tokens or PII).
 * Signals AuthProvider across browser restarts/tabs to probe `GET /auth/me`
 * when HttpOnly cookie sessions (`AUTH-003`) are enabled on the backend.
 */
const SESSION_HINT_COOKIE = "dolancer.logged_in";

export function hasSessionHintCookie(): boolean {
  if (typeof document === "undefined") return false;
  return /(?:^|;\s*)dolancer\.logged_in=1(?:;|$)/.test(document.cookie);
}

function writeSessionHintCookie(active: boolean): void {
  if (typeof document === "undefined") return;
  const secureAttr = typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
  if (active) {
    document.cookie = `${SESSION_HINT_COOKIE}=1; Path=/; Max-Age=2592000; SameSite=Lax${secureAttr}`;
  } else {
    document.cookie = `${SESSION_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secureAttr}`;
  }
}

/** True when this tab holds a refresh token, so a reload can restore the session. */
export function hasRefreshToken(): boolean {
  return Boolean(memorySession?.refreshToken ?? readRefreshToken());
}

/**
 * The short-lived signup token from `verify-code` (AUTH-002: a 30 minute JWT scoped to
 * signup only). It is kept in sessionStorage with its expiry so a reload during
 * onboarding does not lose it. It grants nothing but `POST /auth/signup`, and it is
 * removed as soon as signup succeeds, the user signs out, or it expires.
 *
 * The backend today issues no signup token: `verify-code` marks the email verified and
 * `POST /auth/register` then creates the account without a password within 30 minutes.
 * That case is kept here with an empty `token`, so onboarding still opens and knows
 * which email was verified.
 */
export interface SignupContext {
  /** AUTH-002 signup token, or "" when the email was verified for `/auth/register`. */
  token: string;
  email: string;
  expiresAt: number;
}

const SIGNUP_KEY = "dolancer.signup";
/** Used when the server does not say how long the token lasts (AUTH-002 plans 1800 s). */
const DEFAULT_SIGNUP_TTL_SECONDS = 30 * 60;
let memorySignup: SignupContext | null = null;

/** Remove any legacy persisted auth tokens from localStorage and sessionStorage. */
function purgeLegacyAuthStorage(): void {
  if (typeof window === "undefined") return;
  for (const pick of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      const store = pick();
      store.removeItem("dolancer.auth");
      store.removeItem("dolancer.auth.session");
      const stale = Object.keys(store).filter(
        (key) => key.startsWith("sb-") || key.includes("auth-token") || key.includes("dolancer.auth"),
      );
      for (const key of stale) store.removeItem(key);
    } catch {
      // Ignore restricted storage contexts.
    }
  }
}

purgeLegacyAuthStorage();

const authListeners = new Set<(session: AuthSession | null) => void>();

function notifyAuth(session: AuthSession | null): void {
  for (const listener of authListeners) listener(session);
}

export function onAuthSessionChange(listener: (session: AuthSession | null) => void): () => void {
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

export function readStoredSession(): AuthSession | null {
  return memorySession;
}

export function setStoredSession(session: AuthSession | null): void {
  memorySession = session;
  writeRefreshToken(session?.refreshToken ?? null);
  writeSessionHintCookie(Boolean(session));
  notifyAuth(session);
}

export function clearStoredSession(): void {
  purgeLegacyAuthStorage();
  writeRefreshToken(null);
  writeSessionHintCookie(false);
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem("dolancer.ref");
  } catch {
    // Ignore storage errors
  }
  clearSignupContext();
  setStoredSession(null);
}

export function getAccessToken(): string | null {
  return memorySession?.accessToken ?? null;
}

export function setSignupContext(token: string, email: string, expiresInSeconds?: number | null): void {
  const ttl =
    typeof expiresInSeconds === "number" && Number.isFinite(expiresInSeconds) && expiresInSeconds > 0
      ? expiresInSeconds
      : DEFAULT_SIGNUP_TTL_SECONDS;
  const context: SignupContext = { token, email, expiresAt: Date.now() + ttl * 1000 };
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(SIGNUP_KEY, JSON.stringify(context));
  } catch {
    // Storage blocked: the token cannot survive a reload, but onboarding still works in this tab.
    memorySignup = context;
    return;
  }
  memorySignup = context;
}

export function getSignupContext(now: number = Date.now()): SignupContext | null {
  let context = memorySignup;
  if (!context) {
    try {
      const raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(SIGNUP_KEY) : null;
      const parsed = raw ? (JSON.parse(raw) as Partial<SignupContext>) : null;
      if (
        parsed &&
        typeof parsed.token === "string" &&
        typeof parsed.email === "string" &&
        typeof parsed.expiresAt === "number"
      ) {
        context = { token: parsed.token, email: parsed.email, expiresAt: parsed.expiresAt };
      }
    } catch {
      context = null;
    }
  }
  if (!context) return null;
  if (context.expiresAt <= now) {
    clearSignupContext();
    return null;
  }
  memorySignup = context;
  return context;
}

export function clearSignupContext(): void {
  memorySignup = null;
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(SIGNUP_KEY);
  } catch {
    // Ignore storage errors.
  }
}

let refreshInFlight: Promise<string | null> | null = null;

async function executeRefresh(): Promise<string | null> {
  if (env.demoMode || !env.apiBaseUrl) return null;
  const current = memorySession;
  const refreshToken = current?.refreshToken ?? readRefreshToken();
  // `RefreshTokenDto` requires `refreshToken` and the backend has no cookie sessions yet
  // (AUTH-003), so without a token there is nothing to send: an empty body is a 400.
  if (!refreshToken) return null;
  try {
    const body = JSON.stringify({ refreshToken });
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    const xsrf = readXsrfToken();
    if (xsrf) headers["X-CSRF-Token"] = xsrf;
    const response = await fetch(`${env.apiBaseUrl}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers,
      body,
    });
    if (!response.ok) {
      clearStoredSession();
      return null;
    }
    const payload = (await response.json().catch(() => null)) as {
      accessToken?: string;
      refreshToken?: string | null;
      user?: AuthUser;
    } | null;

    if (!payload?.accessToken) {
      clearStoredSession();
      return null;
    }

    let user = payload.user ?? current?.user;
    if (!user?.id) {
      const meResponse = await fetch(`${env.apiBaseUrl}/auth/me`, {
        method: "GET",
        credentials: "include",
        headers: { Authorization: `Bearer ${payload.accessToken}` },
      });
      if (!meResponse.ok) {
        clearStoredSession();
        return null;
      }
      user = (await meResponse.json()) as AuthUser;
    }

    if (user.role && !isDoerRole(user.role)) {
      clearStoredSession();
      return null;
    }

    setStoredSession({
      accessToken: payload.accessToken,
      // The backend answers refresh with `{ accessToken }` only and keeps the same refresh
      // token valid, so the one just sent is kept (after a reload it is not in memory).
      refreshToken: payload.refreshToken ?? refreshToken,
      user,
    });
    return payload.accessToken;
  } catch {
    return null;
  }
}

/**
 * Single-flight refresh mutex so concurrent 401 responses share one /auth/refresh
 * call rather than racing token rotation.
 */
export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = executeRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

function assertLiveApi(): void {
  if (env.demoMode) {
    throw new Error("Live API is not available in demo mode.");
  }
  if (!env.apiBaseUrl) {
    throw new Error("VITE_API_BASE_URL is not configured.");
  }
}

function buildUrl(path: string): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${env.apiBaseUrl}${cleanPath}`;
}

function sanitizeErrorCopy(raw: string): string {
  return raw
    .replace(/\/api\/v\d+\/\S+/gi, "")
    .replace(/\bat\s+\S+\s+\([^)]+\)/g, "")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "")
    .trim()
    .replace(/\s+/g, " ");
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const sec = Number.parseInt(header, 10);
  if (Number.isFinite(sec) && sec > 0) return sec;
  const ms = Date.parse(header);
  if (!Number.isNaN(ms)) {
    const diff = Math.ceil((ms - Date.now()) / 1000);
    if (diff > 0) return diff;
  }
  return undefined;
}

/** Shown when the app calls a route the backend does not have yet. */
export const NOT_AVAILABLE_YET = "This is not available yet. Please try again later.";

/**
 * NestJS answers a route it does not have with 404 `"Cannot GET /api/v1/..."`. That is
 * told apart from a missing record (also 404) so callers can fall back or say plainly
 * that the feature is not there yet.
 */
export function isRouteNotFoundMessage(message: unknown): boolean {
  return typeof message === "string" && /^Cannot (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \//.test(message.trim());
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  if (response.status === 404) {
    const payload = (await response.json().catch(() => null)) as { message?: unknown } | null;
    if (isRouteNotFoundMessage(payload?.message)) {
      return new ApiError(404, NOT_AVAILABLE_YET, ROUTE_NOT_FOUND);
    }
    return new ApiError(404, "We couldn't find that.", null);
  }
  if (response.status === 403) {
    return new ApiError(response.status, "We couldn't find that.", null);
  }
  if (response.status === 429) {
    const retryAfter = parseRetryAfter(response.headers.get("Retry-After"));
    const msg = retryAfter
      ? `Too many attempts. Please wait ${retryAfter} seconds and try again.`
      : "Too many attempts. Please wait a minute and try again.";
    return new ApiError(429, msg, "RATE_LIMITED", retryAfter);
  }
  let payload: { message?: string | string[]; error?: string; code?: string } | null = null;
  try {
    payload = (await response.json()) as { message?: string | string[]; error?: string; code?: string };
  } catch {
    payload = null;
  }
  const raw = Array.isArray(payload?.message)
    ? payload.message.join(". ")
    : payload?.message || payload?.error || "";
  const cleaned = sanitizeErrorCopy(raw);
  const message =
    response.status >= 500
      ? "Something went wrong on our side. Please try again."
      : cleaned || "Something went wrong. Please try again.";
  const code = typeof payload?.code === "string" ? payload.code : null;
  return new ApiError(response.status, message, code);
}

interface RequestOptions {
  body?: unknown;
  skipAuth?: boolean;
  skipRefresh?: boolean;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

async function rawFetch(method: string, path: string, options: RequestOptions = {}): Promise<Response> {
  assertLiveApi();
  const url = buildUrl(path);

  const send = async (token: string | null) => {
    const headers = new Headers(options.headers);
    if (!options.skipAuth && token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    if (method !== "GET") {
      const xsrf = readXsrfToken();
      if (xsrf) headers.set("X-CSRF-Token", xsrf);
    }

    let requestBody: BodyInit | undefined;
    if (options.body instanceof FormData) {
      requestBody = options.body;
    } else if (options.body !== undefined) {
      headers.set("Content-Type", "application/json");
      requestBody = JSON.stringify(options.body);
    }

    return fetch(url, {
      method,
      credentials: "include",
      headers,
      body: requestBody,
      signal: options.signal,
    });
  };

  let response = await send(getAccessToken());
  if (response.status === 401 && !options.skipAuth && !options.skipRefresh) {
    const nextToken = await refreshAccessToken();
    if (nextToken) {
      response = await send(nextToken);
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return response;
}

async function requestJson<T>(method: string, path: string, options?: RequestOptions): Promise<T> {
  const response = await rawFetch(method, path, options);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, "body">) => requestJson<T>("GET", path, options),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "body">) =>
    requestJson<T>("POST", path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "body">) =>
    requestJson<T>("PUT", path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "body">) =>
    requestJson<T>("PATCH", path, { ...options, body }),
  delete: <T>(path: string, options?: Omit<RequestOptions, "body">) => requestJson<T>("DELETE", path, options),
  upload: <T>(path: string, formData: FormData, options?: Omit<RequestOptions, "body">) =>
    requestJson<T>("POST", path, { ...options, body: formData }),
  blob: async (path: string, options?: Omit<RequestOptions, "body">): Promise<Blob> => {
    const response = await rawFetch("GET", path, options);
    return response.blob();
  },
  text: async (path: string, options?: Omit<RequestOptions, "body">): Promise<string> => {
    const response = await rawFetch("GET", path, options);
    return response.text();
  },
};
