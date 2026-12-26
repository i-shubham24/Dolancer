import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams, Link, useLocation } from "react-router-dom";
import { ArrowLeft, Mail } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { StitchCard } from "@/components/stitch/StitchPrimitives";
import { isDemo } from "@/lib/demo-mode";
import { safeNext } from "@/lib/safe-next";
import { toUserError } from "@/lib/user-error";
import { emailSchema, otpCodeSchema } from "@/lib/validations";
import { destinationAfterSignIn, NON_DOER_ERROR, sendEmailOtp, verifyEmailOtp, signInDemo } from "./api";
import { SignUpFlow } from "./SignUpFlow";

type Stage = "email" | "code";

export function SignInPage({ mode }: { mode: "sign-in" | "sign-up" }) {
  if (mode === "sign-up") {
    return <SignUpFlow />;
  }
  return <SignInForm />;
}

function SignInForm() {
  const titleRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [sends, setSends] = useState(0);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const reduceMotion = useReducedMotion();

  const next = safeNext(params.get("next"));
  const oauthError = params.get("error");
  const isSignUp = false;
  const sendLimitReached = sends >= 5;

  useEffect(() => {
    const refCode = params.get("ref")?.trim();
    if (!refCode) return;
    try {
      sessionStorage.setItem("dolancer.ref", refCode);
    } catch {
      // Ignore storage errors.
    }
  }, [params]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((left) => left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  /** Demo mode quick entry into the dashboard. */
  async function enterDemo() {
    await signInDemo();
    navigate(next, { replace: true });
  }

  async function handleSendCode(event: React.FormEvent) {
    event.preventDefault();
    const parseResult = emailSchema.safeParse(email.trim());
    if (!parseResult.success) {
      setError(parseResult.error.issues[0]?.message || "Invalid email");
      return;
    }

    if (isDemo()) {
      if (!isSignUp) return enterDemo();
      setError(null);
      setStage("code");
      setSends((count) => count + 1);
      setCooldown(30);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await sendEmailOtp(parseResult.data, isSignUp);
      setStage("code");
      setSends((count) => count + 1);
      setCooldown(30);
    } catch (cause) {
      setError(toUserError(cause, "Could not send the code. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    if (busy || cooldown > 0 || sendLimitReached) return;
    if (isDemo()) {
      setSends((count) => count + 1);
      setCooldown(30);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await sendEmailOtp(email.trim(), isSignUp);
      setSends((count) => count + 1);
      setCooldown(30);
    } catch (cause) {
      setError(toUserError(cause, "Could not resend the code. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(event: React.FormEvent) {
    event.preventDefault();

    const parseResult = otpCodeSchema.safeParse(code.trim());
    if (!parseResult.success) {
      setError(parseResult.error.issues[0]?.message || "Invalid code");
      return;
    }

    if (isDemo()) {
      await signInDemo();
      if (isSignUp) {
        navigate(`/onboarding/country?next=${encodeURIComponent(next)}`, { replace: true });
      } else {
        navigate(next, { replace: true });
      }
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const outcome = await verifyEmailOtp(email.trim(), parseResult.data, isSignUp);
      if (outcome.status === "needs_signup") {
        navigate(`/onboarding/country?next=${encodeURIComponent(next)}`, { replace: true });
        return;
      }
      navigate(await destinationAfterSignIn(next), { replace: true });
    } catch (cause) {
      if (cause instanceof Error && cause.message === NON_DOER_ERROR) {
        setError(NON_DOER_ERROR);
      } else {
        setError(toUserError(cause, "That code did not work. Request a new one and try again."));
      }
    } finally {
      setBusy(false);
    }
  }

  const rise = reduceMotion ? {} : { opacity: 0, y: 12 };
  const spring = { duration: 0.45, ease: [0.16, 1, 0.3, 1] as const };

  return (
    <div ref={titleRef} className="auth-form relative w-full max-w-lg py-1">
      <div className="pointer-events-none absolute -left-16 top-2 h-24 w-24 rounded-full bg-primary-light blur-2xl sm:-left-24" aria-hidden="true" />
      <div className="pointer-events-none absolute -right-10 bottom-10 h-28 w-28 rounded-full bg-primary-light blur-3xl" aria-hidden="true" />
      <motion.div initial={rise} animate={{ opacity: 1, y: 0 }} transition={spring} className="relative">
        <div className="mb-2">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 -ml-2 text-sm font-semibold text-ink-2 transition-colors hover:bg-surface hover:text-ink"
            aria-label="Back to main site"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to main site
          </Link>
        </div>

        <div className="mb-4 space-y-1">
          {isSignUp ? (
            <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-primary">
              Step 1 of 2 · Verify email
            </p>
          ) : null}
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-ink font-display">
            {isSignUp ? (
              <>
                Create your{" "}
                <span className="text-primary underline decoration-primary/40 decoration-4 underline-offset-4">
                  account
                </span>
              </>
            ) : (
              <>
                Welcome{" "}
                <span className="text-primary underline decoration-primary/40 decoration-4 underline-offset-4">
                  back
                </span>
              </>
            )}
          </h1>
          <p className="text-sm leading-relaxed text-ink-2">
            {isSignUp
              ? "Verify your email first, then complete your expert profile to join Dolancer."
              : "Sign in to review assigned offers, track your work and see your earnings."}
          </p>
        </div>

        {oauthError ? (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-danger-ink/15 bg-danger-bg px-4 py-2.5 text-sm font-semibold text-danger-ink"
          >
            {oauthError === "wrong-role"
              ? "That account is not a Dolancer account."
              : "Sign-in did not complete. Please try again."}
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-danger-ink/15 bg-danger-bg px-4 py-2.5 text-sm font-semibold text-danger-ink"
          >
            <p>{error}</p>
            {error === NON_DOER_ERROR ? (
              <p className="mt-1 text-xs">
                Need help?{" "}
                <Link to="/contact" className="font-bold underline underline-offset-2">
                  Contact Dolancer support
                </Link>
                .
              </p>
            ) : null}
          </div>
        ) : null}

        <StitchCard className="relative p-5 sm:p-6 bg-white border border-slate-200/80 shadow-[0_12px_36px_-6px_rgba(15,23,42,0.07),0_1px_3px_rgba(15,23,42,0.04)]">
          {stage === "email" ? (
            <form onSubmit={handleSendCode} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email">Email address</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  className="min-h-[44px]"
                />
              </div>
              {isSignUp ? (
                <p className="text-xs leading-relaxed text-ink-muted">
                  Next you fill in your identity, skills, experience, work sample, and accept the{" "}
                  <Link to="/legal/terms" className="font-bold underline underline-offset-2">Terms</Link> and{" "}
                  <Link to="/legal/privacy" className="font-bold underline underline-offset-2">Privacy Policy</Link>.
                </p>
              ) : null}
              <Button
                type="submit"
                size="lg"
                className="w-full min-h-[44px]"
                disabled={busy || !email.trim()}
              >
                <Mail className="h-4 w-4" aria-hidden="true" />
                {busy ? "Sending code..." : "Email me a code"}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleVerify} className="space-y-4">
              <button
                type="button"
                onClick={() => {
                  setStage("email");
                  setCode("");
                  setError(null);
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-bold text-ink-2 hover:text-ink"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Use a different email
              </button>
              <div className="space-y-1.5">
                <Label htmlFor="code">Six digit code</Label>
                <Input
                  id="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  maxLength={8}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder="123456"
                  className="text-center text-2xl font-extrabold tracking-[0.4em] min-h-[52px]"
                />
                <p className="text-xs text-ink-muted">
                  {isDemo()
                    ? `Local preview: enter any 6-digit code (e.g. 123456) for ${email}.`
                    : `Sent to ${email}. It expires shortly.`}
                </p>
              </div>
              <Button type="submit" size="lg" className="w-full min-h-[44px]" disabled={busy || !code.trim()}>
                {busy ? "Checking..." : "Continue"}
              </Button>
              <div className="flex items-center justify-between gap-3 text-xs">
                {sendLimitReached ? (
                  <p className="text-warning-ink" role="status">
                    Too many codes sent. Wait a few minutes, then start again.
                  </p>
                ) : (
                  <p className="text-ink-muted">
                    {cooldown > 0 ? `Resend available in ${cooldown}s.` : "No code yet?"}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void handleResend()}
                  disabled={busy || cooldown > 0 || sendLimitReached}
                  className="min-h-[36px] shrink-0 px-2 font-bold text-ink underline decoration-2 underline-offset-2 disabled:text-ink-3 disabled:no-underline"
                >
                  Resend code
                </button>
              </div>
            </form>
          )}

          <p className="mt-5 text-center text-sm text-ink-2">
            {isSignUp ? "Already have an account? " : "New to Dolancer? "}
            <Link
              to={isSignUp ? `/sign-in${location.search}` : `/sign-up${location.search}`}
              className="inline-flex min-h-[36px] items-center font-bold text-ink underline decoration-2 underline-offset-2 hover:text-primary"
            >
              {isSignUp ? "Sign in" : "Create one"}
            </Link>
          </p>
        </StitchCard>
      </motion.div>
    </div>
  );
}
