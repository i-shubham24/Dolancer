import { env } from "./env";

/** True only when built in demo mode (`VITE_BACKEND_MODE=demo` or dev server). */
export function isDemo(): boolean {
  return env.demoMode;
}
