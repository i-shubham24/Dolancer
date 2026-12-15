import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/providers/AuthProvider";
import { SkeletonCard, SkeletonTile } from "@/components/brutal/Skeleton";
import { MfaGate } from "@/features/auth/MfaGate";
import { signOut } from "@/features/auth/api";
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
