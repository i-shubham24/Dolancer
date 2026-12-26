import { Navigate, useLocation, useSearchParams } from "react-router-dom";
import { useAuth } from "@/providers/AuthProvider";
import { SkeletonCard, SkeletonTile } from "@/components/brutal/Skeleton";
import { MfaGate } from "@/features/auth/MfaGate";
import { signOut } from "@/features/auth/api";
import { getSignupContext } from "@/lib/api-client";
import { isDemo } from "@/lib/demo-mode";
import { safeNext } from "@/lib/safe-next";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Ban } from "lucide-react";

/**
 * Requires a session, checks account status (`SUSPENDED` / `REMOVED`), and
 * enforces 2FA when the account has it turned on.
 */
export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1320px] space-y-6 px-4 py-10">
        <span role="status" aria-live="polite" className="sr-only">
          Loading Dolancer
        </span>
        <SkeletonCard />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <SkeletonTile />
          <SkeletonTile />
          <SkeletonTile />
        </div>
      </div>
    );
  }

  if (!session) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/sign-in?next=${encodeURIComponent(next)}`} replace />;
  }

  const accountStatus = (session.user.status ?? "ACTIVE").toUpperCase();
  if (accountStatus === "REMOVED") {
    return (
      <div className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-6 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-bg text-danger-ink">
          <Ban className="h-6 w-6" aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-2xl font-extrabold tracking-[-0.02em] text-ink">Account access removed</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">
          Your access to Dolancer has been removed. Cleared earnings already approved remain payable to your saved payout account. Contact support@dolancer.com if you believe this is an error.
        </p>
        <Button className="mt-6" variant="outline" onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
    );
  }

  // Accounts with 2FA turned on must pass it before the app opens.
  return (
    <MfaGate userId={session.user.id}>
      {accountStatus === "SUSPENDED" ? (
        <div
          role="alert"
          className="border-b border-warning-ink/20 bg-warning-bg px-4 py-2.5 text-center text-xs font-bold text-warning-ink"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Your account is suspended. You have read-only access to completed work and payout records, and cannot accept new offers.
          </span>
        </div>
      ) : null}
      {children}
    </MfaGate>
  );
}

/**
 * Onboarding guard (PRD §10.2, FR-DO-001). A brand-new doer holds only the short-lived
 * signup token from `verify-code` and has no session yet, so `ProtectedRoute` would
 * bounce them to sign-in. This lets through either a session (checked the usual way)
 * or a live signup token.
 */
export function SignupRoute({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();
  const location = useLocation();

  if (!isDemo() && !session && getSignupContext()) return <>{children}</>;
  if (loading || session) return <ProtectedRoute>{children}</ProtectedRoute>;

  // No session and no signup token (or it expired): start again from the email step.
  const next = new URLSearchParams(location.search).get("next");
  return <Navigate to={next ? `/sign-up?next=${encodeURIComponent(next)}` : "/sign-up"} replace />;
}

/** Redirects already-authenticated users straight to the dashboard instead of showing Login/Sign-Up. */
export function GuestOnlyRoute({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();
  const [params] = useSearchParams();

  if (loading) {
    return (
      <div className="w-full max-w-lg py-6">
        <SkeletonCard />
      </div>
    );
  }
  if (session) {
    return <Navigate to={safeNext(params.get("next"))} replace />;
  }
  return <>{children}</>;
}
