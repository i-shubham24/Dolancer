import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./api-client";

/**
 * One retry for network trouble and server errors. A 4xx answer (missing route, missing
 * record, validation) would only come back the same, so it is not repeated; 408 and 429
 * are the exceptions that can pass on a second try.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    return error.status === 408 || error.status === 429;
  }
  return true;
}

/**
 * Server state lives here and nowhere else. Zustand holds UI state only.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: shouldRetryQuery,
        refetchOnWindowFocus: false,
      },
      mutations: { retry: 0 },
    },
  });
}
