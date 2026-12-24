import { ApiError, ROUTE_NOT_FOUND } from "./api-client";

/**
 * Some routes the app is built for are not on the backend yet (docs/BACKEND-ASKS.md).
 * NestJS answers those with 404 "Cannot GET /api/v1/...", which `api-client` tags with
 * `ROUTE_NOT_FOUND`. A missing record is a plain 404 and is never treated as missing.
 */
export function isRouteMissing(cause: unknown): boolean {
  return cause instanceof ApiError && (cause.code === ROUTE_NOT_FOUND || cause.status === 501);
}

const missingRoutes = new Set<string>();

/**
 * Calls the planned route first and, only when the backend does not have it, the
 * fallback. Once a route is known to be missing, later calls in this visit go straight
 * to the fallback so the console is not filled with the same 404. A reload checks again,
 * so a backend that ships the route is picked up without an app change.
 */
export async function withRouteFallback<T>(
  route: string,
  primary: () => Promise<T>,
  fallback: () => Promise<T> | T,
): Promise<T> {
  if (missingRoutes.has(route)) return fallback();
  try {
    return await primary();
  } catch (cause) {
    if (!isRouteMissing(cause)) throw cause;
    missingRoutes.add(route);
    return fallback();
  }
}

/** Test hook: forget which routes were found missing. */
export function resetMissingRoutes(): void {
  missingRoutes.clear();
}
