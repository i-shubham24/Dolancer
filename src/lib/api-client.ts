import { env } from "./env";

export interface AuthUser {
  id: string;
  email: string;
  role: string;
  fullName?: string | null;
  country?: string | null;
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

export class ApiError extends Error {
  status: number;
  code: string | null;

  constructor(status: number, message: string, code: string | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const SESSION_KEY = "dolancer.auth.session";

/**
 * Remove any legacy auth tokens from localStorage on startup/clear so tokens live
 * strictly in tab-scoped sessionStorage.
 */
function purgeLegacyAuthStorage(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem("dolancer.auth");
    window.localStorage.removeItem("dolancer.auth.session");
    const stale = Object.keys(window.localStorage).filter(
      (key) => key.startsWith("sb-") || key.includes("auth-token") || key.includes("dolancer.auth"),
    );
    for (const key of stale) window.localStorage.removeItem(key);
  } catch {
    // Ignore restricted storage contexts.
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
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession> | null;
    if (!parsed || typeof parsed.accessToken !== "string" || !parsed.accessToken || !parsed.user?.id) {
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      refreshToken: typeof parsed.refreshToken === "string" ? parsed.refreshToken : null,
      user: parsed.user,
    };
  } catch {
    return null;
  }
}

export function setStoredSession(session: AuthSession | null): void {
  if (typeof window !== "undefined") {
    try {
      if (session) {
        window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      } else {
        window.sessionStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // Ignore storage failures.
    }
  }
  notifyAuth(session);
}

export function clearStoredSession(): void {
  purgeLegacyAuthStorage();
  setStoredSession(null);
}

export function getAccessToken(): string | null {
  return readStoredSession()?.accessToken ?? null;
}

let refreshInFlight: Promise<string | null> | null = null;

async function executeRefresh(): Promise<string | null> {
  if (env.demoMode || !env.apiBaseUrl) return null;
  const current = readStoredSession();
  try {
    const body = current?.refreshToken ? JSON.stringify({ refreshToken: current.refreshToken }) : "{}";
    const response = await fetch(`${env.apiBaseUrl}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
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

    const user = payload.user ?? current?.user;
    if (!user?.id) {
      // Fetch user profile if refresh did not embed user details.
      const meResponse = await fetch(`${env.apiBaseUrl}/auth/me`, {
        method: "GET",
        credentials: "include",
        headers: { Authorization: `Bearer ${payload.accessToken}` },
      });
      if (!meResponse.ok) {
        clearStoredSession();
        return null;
      }
      const me = (await meResponse.json()) as AuthUser;
      setStoredSession({
        accessToken: payload.accessToken,
        refreshToken: payload.refreshToken ?? current?.refreshToken ?? null,
        user: me,
      });
    } else {
      setStoredSession({
        accessToken: payload.accessToken,
        refreshToken: payload.refreshToken ?? current?.refreshToken ?? null,
        user,
      });
    }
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

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let payload: { message?: string | string[]; error?: string; code?: string } | null = null;
  try {
    payload = (await response.json()) as { message?: string | string[]; error?: string; code?: string };
  } catch {
    payload = null;
  }
  const rawMessage = Array.isArray(payload?.message)
    ? payload.message.join(". ")
    : payload?.message || payload?.error || response.statusText || `Request failed (${response.status})`;
  const code = typeof payload?.code === "string" ? payload.code : null;
  return new ApiError(response.status, rawMessage, code);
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
