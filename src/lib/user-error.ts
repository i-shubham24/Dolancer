/**
 * toUserError maps anything thrown into copy a doer can safely read.
 *
 * Raw backend validation details, HTTP stack info, or DB constraint strings must
 * never reach the screen, so every user-facing sink passes its cause through here
 * with a per-screen fallback.
 */
export function toUserError(cause: unknown, fallback: string): string {
  const raw = cause instanceof Error ? cause.message : "";
  if (import.meta.env.DEV && raw) {
    console.warn("[dolancer] suppressed error detail:", raw);
  }

  const lowered = raw.toLowerCase();
  if (!lowered) return fallback;

  // Our own copy for a feature the backend does not have yet (NOT_AVAILABLE_YET and the
  // per-feature "... not available yet" messages): plain and safe to show as written.
  if (lowered.includes("not available yet")) return raw;

  if (
    lowered.includes("failed to fetch") ||
    lowered.includes("networkerror") ||
    lowered.includes("network request failed") ||
    lowered.includes("load failed")
  ) {
    return "Could not reach the server. Check your connection and try again.";
  }
  if (
    lowered.includes("too many") ||
    lowered.includes("rate limit") ||
    lowered.includes("rate-limit") ||
    lowered.includes("throttl")
  ) {
    return "Too many tries. Wait a minute and try again.";
  }
  if (
    lowered.includes("otp") ||
    lowered.includes("token has expired") ||
    lowered.includes("invalid token") ||
    lowered.includes("invalid code") ||
    lowered.includes("expired")
  ) {
    return "That code did not work or has expired. Request a new one and try again.";
  }
  if (
    lowered.includes("not signed in") ||
    lowered.includes("jwt") ||
    lowered.includes("session") ||
    lowered.includes("not authenticated") ||
    lowered.includes("unauthorized")
  ) {
    return "You are signed out. Sign in again to continue.";
  }
  if (lowered.includes("forbidden") || lowered.includes("permission denied")) {
    return "You do not have access to that right now. If this keeps happening, open a support ticket.";
  }

  return fallback;
}
