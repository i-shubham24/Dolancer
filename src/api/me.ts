import { api } from "@/lib/api-client";
import type { MeDto } from "./adapters";

/**
 * `GET /auth/me` (any signed-in role). Reads for the doer profile fall back to this while
 * the backend has no `/doer/profile` route (docs/BACKEND-ASKS.md).
 */
export function fetchMe(): Promise<MeDto> {
  return api.get<MeDto>("/auth/me");
}
