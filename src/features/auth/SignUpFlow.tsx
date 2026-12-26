import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Mail, ShieldCheck } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/Select";
import { MultiSelectDropdown, type MultiSelectOption } from "@/components/ui/MultiSelectDropdown";
import { StitchBadge, StitchCard } from "@/components/stitch/StitchPrimitives";
import { Logo } from "@/components/ui/Logo";
import { ConsentTick } from "./ConsentTick";
import {
  CONSENT_REQUIRED,
  E164_PATTERN,
  NON_DOER_ERROR,
  completeDoerSignup,
  consentGiven,
  destinationAfterSignIn,
  refreshAuthSession,
  sendEmailOtp,
  signInDemo,
  toE164,
  verifyEmailOtp,
} from "./api";
import { isDemo } from "@/lib/demo-mode";
import { safeNext } from "@/lib/safe-next";
import { toUserError } from "@/lib/user-error";
import { cleanName, cleanPhone } from "@/lib/input-safety";
import { emailSchema, otpCodeSchema } from "@/lib/validations";
import { track } from "@/lib/analytics";
import { SKILL_AREAS, areaSlug, skillSlug } from "@/features/skills/catalog";

const FIELD_OPTIONS = SKILL_AREAS.map((area) => ({
  slug: areaSlug(area.name),
  label: area.name,
  subs: area.skills.map((name) => ({ slug: skillSlug(name), label: name })),
}));

const FIELD_DROPDOWN_OPTIONS: MultiSelectOption[] = FIELD_OPTIONS.map((f) => ({
  value: f.slug,
  label: f.label,
}));

const COUNTRY = { code: "IN" } as const;

const EXPERIENCE_TIERS = [
  { value: "NEW", label: "New (getting started)" },
  { value: "INTERMEDIATE", label: "Intermediate (1 to 3 years)" },
  { value: "EXPERIENCED", label: "Experienced (3 to 6 years)" },
  { value: "EXPERT", label: "Expert (6+ years)" },
] as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const THIS_YEAR = new Date().getFullYear();
const DAY_OPTIONS = Array.from({ length: 31 }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }));
const MONTH_OPTIONS = MONTHS.map((name, index) => ({ value: String(index + 1), label: name }));
const YEAR_OPTIONS = Array.from({ length: 83 }, (_, index) => String(THIS_YEAR - 18 - index)).map((year) => ({ value: year, label: year }));

const SELECT_CLASS =
  "flex h-[40px] w-full items-center justify-between gap-2 rounded-xl border border-line-card bg-surface px-3 text-sm font-medium shadow-soft-sm";

function detectBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
  } catch {
    return "Asia/Kolkata";
  }
}

/**
 * Unified 2-step expert Sign-Up wizard (`RegisterDto` compliant):
 * - Step 1: Identity (Name, Email, Mobile, 18+ DOB) + inline email OTP verification
 * - Step 2: Expertise (Fields & Specialties side-by-side, Tier, Years) + 18+/IP/Privacy consents -> Dashboard
 *
 * Country ("IN") and browser timezone are attached automatically behind the scenes.
 */
export function SignUpFlow() {
  const [step, setStep] = useState<1 | 2>(1);
  const [otpStage, setOtpStage] = useState<"form" | "code">("form");

  // Step 1: Identity & email verification
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [birthDay, setBirthDay] = useState("");
  const [birthMonth, setBirthMonth] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [sends, setSends] = useState(0);

  // Step 2: Expertise & Terms
  const [selectedFields, setSelectedFields] = useState<string[]>([]);
  const [selectedSubs, setSelectedSubs] = useState<string[]>([]);
  const [experienceTier, setExperienceTier] = useState<"NEW" | "INTERMEDIATE" | "EXPERIENCED" | "EXPERT">("INTERMEDIATE");
  const [yearsExperience, setYearsExperience] = useState("2");
  const [adult, setAdult] = useState(false);
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const reduceMotion = useReducedMotion();

  const next = safeNext(params.get("next"));
  const sendLimitReached = sends >= 5;
  const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();
  const dob =
    birthDay && birthMonth && birthYear
      ? `${birthYear}-${birthMonth.padStart(2, "0")}-${birthDay.padStart(2, "0")}`
      : "";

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

  const subCategoryOptions = useMemo<MultiSelectOption[]>(() => {
    const selectedSet = new Set(selectedFields);
    const items: MultiSelectOption[] = [];
    for (const field of FIELD_OPTIONS) {
      if (!selectedSet.has(field.slug)) continue;
      for (const sub of field.subs) {
        items.push({ value: sub.slug, label: sub.label, group: field.label });
      }
    }
    return items;
  }, [selectedFields]);

  function handleFieldsChange(nextFields: string[]) {
    const allowedSubs = new Set<string>();
    for (const field of FIELD_OPTIONS) {
      if (nextFields.includes(field.slug)) {
        for (const sub of field.subs) allowedSubs.add(sub.slug);
      }
    }
    setSelectedFields(nextFields);
    setSelectedSubs((prev) => prev.filter((slug) => allowedSubs.has(slug)));
    setError(null);
  }

  function validateStep1(): { cleanEmail: string; phoneE164: string } | null {
    if (firstName.trim().length < 1 || fullName.length < 2 || fullName.length > 80) {
      setError("Enter your first and last name (2 to 80 characters combined, matching your PAN).");
      return null;
    }
    const emailResult = emailSchema.safeParse(email.trim());
    if (!emailResult.success) {
      setError(emailResult.error.issues[0]?.message || "Enter a valid email address.");
      return null;
    }
    const phoneE164 = toE164(phone);
    if (!E164_PATTERN.test(phoneE164)) {
      setError("Enter a valid mobile number (e.g. +919876543210).");
      return null;
    }
    if (!dob) {
      setError("Please select your complete date of birth.");
      return null;
    }
    const birthDate = new Date(Date.UTC(Number(birthYear), Number(birthMonth) - 1, Number(birthDay)));
    if (birthDate.getUTCDate() !== Number(birthDay) || birthDate.getUTCMonth() !== Number(birthMonth) - 1) {
      setError("That date does not exist. Check the day and month.");
      return null;
    }
    const now = new Date();
    const cutoff = new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()));
    if (birthDate > cutoff) {
      setError("You must be 18 or older to use Dolancer.");
      return null;
    }
    setError(null);
    return { cleanEmail: emailResult.data, phoneE164 };
  }

  async function handleRequestOtp(event: React.FormEvent) {
    event.preventDefault();
    const checked = validateStep1();
    if (!checked) return;

    if (isDemo()) {
      setOtpStage("code");
      setSends((count) => count + 1);
      setCooldown(30);
      return;
    }

    setBusy(true);
    try {
      await sendEmailOtp(checked.cleanEmail, true);
      setOtpStage("code");
      setSends((count) => count + 1);
      setCooldown(30);
    } catch (cause) {
      setError(toUserError(cause, "Could not send verification code. Try again."));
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
      await sendEmailOtp(email.trim(), true);
      setSends((count) => count + 1);
      setCooldown(30);
    } catch (cause) {
      setError(toUserError(cause, "Could not resend the code. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(event: React.FormEvent) {
    event.preventDefault();
    const codeResult = otpCodeSchema.safeParse(code.trim());
    if (!codeResult.success) {
      setError(codeResult.error.issues[0]?.message || "Enter the 6-digit verification code.");
      return;
    }

    if (isDemo()) {
      setError(null);
      setStep(2);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const outcome = await verifyEmailOtp(email.trim(), codeResult.data, true);
      if (outcome.status === "authenticated") {
        navigate(await destinationAfterSignIn(next), { replace: true });
        return;
      }
      setStep(2);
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

  async function handleCreateAccount(event: React.FormEvent) {
    event.preventDefault();
    const checked = validateStep1();
    if (!checked) {
      setStep(1);
      setOtpStage("form");
      return;
    }

    if (selectedFields.length === 0) {
      setError("Pick at least one field you work in.");
      return;
    }
    if (selectedSubs.length === 0) {
      setError("Pick at least one specialty under your selected fields.");
      return;
    }
    const parsedYears = Number(yearsExperience);
    if (!Number.isFinite(parsedYears) || parsedYears < 0 || parsedYears > 60) {
      setError("Enter years of experience between 0 and 60.");
      return;
    }
    const safeYears = Math.max(0, Math.min(60, Math.round(parsedYears)));

    const consent = { adult, terms, privacy };
    if (!consentGiven(consent)) {
      setError(CONSENT_REQUIRED);
      return;
    }

    let referralCode: string | null = null;
    try {
      referralCode = sessionStorage.getItem("dolancer.ref");
    } catch {
      referralCode = null;
    }

    setBusy(true);
    setError(null);
    try {
      await completeDoerSignup({
        consent,
        fullName,
        phoneE164: checked.phoneE164,
        whatsappE164: checked.phoneE164,
        dateOfBirth: dob,
        country: COUNTRY.code,
        timezone: detectBrowserTimezone(),
        fields: selectedFields,
        subCategories: selectedSubs,
        experienceTier,
        yearsExperience: safeYears,
        referralCode,
      });

      track("doer_signup_completed", {
        fields: selectedFields,
        experience_tier: experienceTier,
      });

      if (isDemo()) {
        await signInDemo();
      } else {
        await refreshAuthSession();
      }
      navigate(next, { replace: true });
    } catch (cause) {
      setError(toUserError(cause, "Could not create your account. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const rise = reduceMotion ? {} : { opacity: 0, y: 10 };

  return (
    <motion.div
      initial={rise}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="relative w-full max-w-xl"
    >
      <div className="pointer-events-none absolute -left-14 top-0 h-24 w-24 rounded-full bg-primary-light blur-3xl" aria-hidden="true" />
      <div className="pointer-events-none absolute -right-10 bottom-4 h-28 w-28 rounded-full bg-secondary-light blur-3xl" aria-hidden="true" />

      {/* Consistent brand header & step indicator shown on every signup step */}
        <div className="relative mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Logo size="md" className="rotate-[-5deg]" />
          <div>
            <span className="text-sm font-extrabold tracking-[-0.02em] text-ink">Dolancer</span>
            <p className="text-[11px] font-semibold text-ink-3">Expert registration</p>
          </div>
        </div>
        <StitchBadge tone="neutral">
          <ShieldCheck className="h-3.5 w-3.5 text-success-ink" />
          Step {step} of 2
        </StitchBadge>
      </div>

      {/* 2-segment progress bar */}
      <div className="relative mb-3.5 grid grid-cols-2 gap-2" aria-label={`Step ${step} of 2`}>
        {[1, 2].map((idx) => (
          <div
            key={idx}
            className={`h-1.5 rounded-full transition-colors ${
              idx <= step ? "bg-primary" : "bg-line-card"
            }`}
          />
        ))}
      </div>

      <StitchCard className="relative overflow-hidden p-5 sm:p-6 bg-white border border-slate-200/80 shadow-[0_12px_36px_-6px_rgba(15,23,42,0.07),0_1px_3px_rgba(15,23,42,0.04)]">
        {error ? (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-danger-ink/15 bg-danger-bg px-3 py-2 text-xs font-semibold text-danger-ink"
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

        {step === 1 && otpStage === "form" ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div className="mb-1">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-[-0.03em] text-ink font-display">
                Create your expert account
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm text-ink-2">
                Match your PAN name and verify your email to continue.
              </p>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="firstName">First name</Label>
                <Input
                  id="firstName"
                  required
                  autoComplete="given-name"
                  value={firstName}
                  maxLength={40}
                  onChange={(e) => {
                    setError(null);
                    setFirstName(cleanName(e.target.value, 40));
                  }}
                  placeholder="First name (on PAN)"
                  className="h-[44px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lastName">Last name</Label>
                <Input
                  id="lastName"
                  autoComplete="family-name"
                  value={lastName}
                  maxLength={40}
                  onChange={(e) => {
                    setError(null);
                    setLastName(cleanName(e.target.value, 40));
                  }}
                  placeholder="Last name"
                  className="h-[44px]"
                />
              </div>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="signup-email">Email address</Label>
                <Input
                  id="signup-email"
                  type="email"
                  required
                  autoComplete="email"
                  maxLength={254}
                  value={email}
                  onChange={(e) => {
                    setError(null);
                    setEmail(e.target.value);
                  }}
                  placeholder="you@example.com"
                  className="h-[44px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="signup-phone">Mobile number</Label>
                <Input
                  id="signup-phone"
                  type="tel"
                  required
                  autoComplete="tel"
                  maxLength={20}
                  value={phone}
                  onChange={(e) => {
                    setError(null);
                    setPhone(cleanPhone(e.target.value));
                  }}
                  placeholder="+91 98765 43210"
                  className="h-[44px]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label id="signup-dob-label">Date of birth (must be 18+)</Label>
              <div className="grid grid-cols-[1fr_1.15fr_1.25fr] gap-2.5" role="group" aria-labelledby="signup-dob-label">
                <Select
                  label="Day of birth"
                  placeholder="Day"
                  value={birthDay}
                  onChange={(v) => {
                    setError(null);
                    setBirthDay(v);
                  }}
                  options={DAY_OPTIONS}
                  className="flex h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-line-card bg-surface px-3 text-sm font-medium shadow-soft-sm"
                />
                <Select
                  label="Month of birth"
                  placeholder="Month"
                  value={birthMonth}
                  onChange={(v) => {
                    setError(null);
                    setBirthMonth(v);
                  }}
                  options={MONTH_OPTIONS}
                  className="flex h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-line-card bg-surface px-3 text-sm font-medium shadow-soft-sm"
                />
                <Select
                  label="Year of birth"
                  placeholder="Year"
                  value={birthYear}
                  onChange={(v) => {
                    setError(null);
                    setBirthYear(v);
                  }}
                  options={YEAR_OPTIONS}
                  className="flex h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-line-card bg-surface px-3 text-sm font-medium shadow-soft-sm"
                />
              </div>
            </div>

            <div className="pt-1">
              <Button type="submit" size="lg" className="w-full h-[44px]" disabled={busy}>
                <Mail className="h-4 w-4" aria-hidden="true" />
                {busy ? "Sending code..." : "Verify email & continue"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            <p className="text-center text-xs sm:text-sm text-ink-2">
              Already have an account?{" "}
              <Link
                to={`/sign-in${location.search}`}
                className="font-bold text-ink underline decoration-2 underline-offset-2 hover:text-primary"
              >
                Sign in
              </Link>
            </p>
          </form>
        ) : null}

        {step === 1 && otpStage === "code" ? (
          <form onSubmit={handleVerifyOtp} className="space-y-3.5">
            <button
              type="button"
              onClick={() => {
                setOtpStage("form");
                setCode("");
                setError(null);
              }}
              className="inline-flex min-h-[32px] items-center gap-1.5 text-xs font-bold text-ink-2 hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Edit your details
            </button>

            <div>
              <h1 className="text-lg sm:text-xl font-extrabold tracking-[-0.03em] text-ink font-display">
                Confirm your email code
              </h1>
              <p className="mt-0.5 text-xs text-ink-2">
                {isDemo()
                  ? `Local preview: enter any 6-digit code (e.g. 123456) for ${email}.`
                  : `We sent a 6-digit verification code to ${email}.`}
              </p>
            </div>

            <div className="space-y-1">
              <Label htmlFor="signup-code">Six digit code</Label>
              <Input
                id="signup-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={8}
                value={code}
                onChange={(e) => {
                  setError(null);
                  setCode(e.target.value);
                }}
                placeholder="123456"
                className="text-center text-2xl font-extrabold tracking-[0.4em] h-[48px]"
              />
            </div>

            <Button type="submit" size="lg" className="w-full h-[42px]" disabled={busy || !code.trim()}>
              {busy ? "Verifying..." : "Verify & continue to expertise"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>

            <div className="flex items-center justify-between gap-3 text-xs">
              {sendLimitReached ? (
                <p className="text-warning-ink" role="status">
                  Too many codes sent. Wait a few minutes, then try again.
                </p>
              ) : (
                <p className="text-ink-muted">
                  {cooldown > 0 ? `Resend available in ${cooldown}s.` : "Did not get the email?"}
                </p>
              )}
              <button
                type="button"
                onClick={() => void handleResend()}
                disabled={busy || cooldown > 0 || sendLimitReached}
                className="min-h-[32px] shrink-0 px-2 font-bold text-ink underline decoration-2 underline-offset-2 disabled:text-ink-3 disabled:no-underline"
              >
                Resend code
              </button>
            </div>
          </form>
        ) : null}

        {step === 2 ? (
          <form onSubmit={handleCreateAccount} className="space-y-2.5">
            <div className="mb-0.5">
              <h1 className="text-lg sm:text-xl font-extrabold tracking-[-0.03em] text-ink font-display">
                Expertise &amp; agreements
              </h1>
              <p className="text-xs text-ink-2">
                These fill your Dashboard Skills right away. Resume &amp; portfolio live inside Verification.
              </p>
            </div>

            {/* Fields & Specialties side by side on one clean row */}
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="signup-fields">Fields you work in</Label>
                <MultiSelectDropdown
                  id="signup-fields"
                  label="Fields you work in"
                  values={selectedFields}
                  onChange={handleFieldsChange}
                  options={FIELD_DROPDOWN_OPTIONS}
                  placeholder="Pick fields..."
                  searchPlaceholder="Search fields..."
                  className="h-[40px]"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="signup-subs">Specialties</Label>
                <MultiSelectDropdown
                  id="signup-subs"
                  label="Specialties"
                  values={selectedSubs}
                  onChange={(nextSubs) => {
                    setError(null);
                    setSelectedSubs(nextSubs);
                  }}
                  options={subCategoryOptions}
                  disabled={selectedFields.length === 0}
                  disabledText="Pick a field first"
                  placeholder="Pick specialties..."
                  searchPlaceholder="Search skills (e.g. React)..."
                  className="h-[40px]"
                />
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="signup-tier">Experience tier</Label>
                <Select
                  id="signup-tier"
                  value={experienceTier}
                  onChange={(val) => setExperienceTier(val as typeof experienceTier)}
                  options={[...EXPERIENCE_TIERS]}
                  className={SELECT_CLASS}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="signup-years">Years of experience</Label>
                <Input
                  id="signup-years"
                  type="number"
                  min={0}
                  max={60}
                  value={yearsExperience}
                  onChange={(e) => setYearsExperience(e.target.value)}
                  className="h-[40px]"
                />
              </div>
            </div>

            <div className="space-y-1.5 rounded-xl border border-line-card bg-surface-2 p-2.5 text-xs text-ink-2">
              <ConsentTick checked={adult} onChange={setAdult}>
                I confirm that I am 18 years of age or older.
              </ConsentTick>
              <ConsentTick checked={terms} onChange={setTerms}>
                I agree to the{" "}
                <Link to="/legal/terms" className="font-bold underline underline-offset-2">
                  Terms and Conditions
                </Link>
                , including IP assignment from creation and confidentiality.
              </ConsentTick>
              <ConsentTick checked={privacy} onChange={setPrivacy}>
                I have read the{" "}
                <Link to="/legal/privacy" className="font-bold underline underline-offset-2">
                  Privacy Policy
                </Link>
                .
              </ConsentTick>
            </div>

            <div className="flex flex-col-reverse gap-2 pt-0.5 sm:flex-row sm:items-center sm:gap-2.5">
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-[42px] w-full sm:w-auto"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setStep(1);
                }}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back
              </Button>
              <Button
                type="submit"
                size="lg"
                className="h-[42px] w-full sm:flex-1"
                disabled={busy || !consentGiven({ adult, terms, privacy })}
              >
                {busy ? "Creating account..." : "Create account & go to dashboard"}
              </Button>
            </div>
          </form>
        ) : null}
      </StitchCard>
    </motion.div>
  );
}
