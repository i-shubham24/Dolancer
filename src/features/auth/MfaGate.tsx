import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { SkeletonCard } from "@/components/brutal/Skeleton";
import { toUserError } from "@/lib/user-error";
import { pendingMfaFactor, signOut, verifyMfaChallenge } from "./api";

/**
 * Holds the app back until a session with 2FA turned on has passed it. Signing in with
 * an email code or Google is only the first step for those accounts; this asks for
 * the authenticator code before anything else renders.
 *
 * It is a convenience in front of the real control: the database must also refuse
 * sensitive writes from a session that has not passed 2FA.
 */
export function MfaGate({ userId, children }: { userId: string; children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const key = ["mfa", "pending", userId];
  const pending = useQuery({ queryKey: key, queryFn: pendingMfaFactor, staleTime: Infinity, retry: 1 });
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  const verify = useMutation({
    mutationFn: (factorId: string) => verifyMfaChallenge(factorId, code.trim()),
    onSuccess: () => {
      queryClient.setQueryData(key, null);
      void queryClient.invalidateQueries({ queryKey: ["mfa"] });
    },
    onError: (cause: Error) => {
      setError(toUserError(cause, "That code did not work. Check the time on your phone and try again."));
      setCode("");
    },
  });

  if (pending.isLoading) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-16" aria-busy="true">
        <SkeletonCard />
      </div>
    );
  }

  // A failed check falls through to the app: the database is the real gate.
  const factorId = pending.data;
  if (!factorId) return <>{children}</>;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10">
      <form
        className="w-full max-w-md space-y-5 rounded-[22px] bg-white p-6 shadow-soft-lg sm:p-8"
        onSubmit={(event) => {
          event.preventDefault();
          setError(null);
          verify.mutate(factorId);
        }}
        aria-labelledby="mfa-title"
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-info-bg text-primary" aria-hidden="true">
          <ShieldCheck className="h-6 w-6" />
        </span>
        <div>
          <h1 id="mfa-title" className="text-[22px] font-extrabold tracking-[-0.03em]">
            Enter your 2FA code
          </h1>
          <p className="mt-1 text-sm font-medium text-ink-2">Open your authenticator app and type the 6-digit code for Dolancer.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="mfa-code">Six digit code</Label>
          <Input
            id="mfa-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="123456"
            className="min-h-[56px] text-center text-2xl font-extrabold tracking-[0.4em]"
          />
          {error ? (
            <p role="alert" className="text-xs font-semibold text-danger-ink">
              {error}
            </p>
          ) : null}
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={code.length !== 6 || verify.isPending}>
          {verify.isPending ? "Checking..." : "Continue"}
        </Button>
        <button
          type="button"
          onClick={() => void signOut()}
          className="mx-auto block min-h-[44px] text-sm font-bold text-ink-2 underline underline-offset-2 hover:text-ink"
        >
          Sign out
        </button>
      </form>
    </main>
  );
}
