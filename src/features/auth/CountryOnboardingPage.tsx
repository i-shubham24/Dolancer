import { Logo } from "@/components/ui/Logo";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/Select";
import { MultiSelectDropdown, type MultiSelectOption } from "@/components/ui/MultiSelectDropdown";
import { StitchBadge, StitchCard } from "@/components/stitch/StitchPrimitives";
import { completeDoerSignup, consentGiven, CONSENT_REQUIRED, E164_PATTERN, refreshAuthSession, toE164 } from "./api";
import { ConsentTick } from "./ConsentTick";
import { safeNext } from "@/lib/safe-next";
import { toUserError } from "@/lib/user-error";
import { isDemo } from "@/lib/demo-mode";
import { cleanName, cleanPhone } from "@/lib/input-safety";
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

const STEP_TITLES = [
  { title: "Personal identity", hint: "Match your PAN and Indian payout details" },
  { title: "Expertise & agreements", hint: "These fill your Dashboard Skills right away" },
] as const;

function detectBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
  } catch {
    return "Asia/Kolkata";
  }
}

/**
 * Fallback onboarding route (`/onboarding/country`) for half-registered live accounts.
 * Matches the compact 2-step SignUpFlow layout (Fields + Specialties on one row,
 * country and timezone resolved silently in the background).
 */
export function CountryOnboardingPage() {
  const [step, setStep] = useState<1 | 2>(1);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [birthDay, setBirthDay] = useState("");
  const [birthMonth, setBirthMonth] = useState("");
  const [birthYear, setBirthYear] = useState("");

  const [selectedFields, setSelectedFields] = useState<string[]>([]);
  const [selectedSubs, setSelectedSubs] = useState<string[]>([]);
  const [experienceTier, setExperienceTier] = useState<"NEW" | "INTERMEDIATE" | "EXPERIENCED" | "EXPERT">("INTERMEDIATE");
  const [yearsExperience, setYearsExperience] = useState("2");
  const [adult, setAdult] = useState(false);
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const reduceMotion = useReducedMotion();

  const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();
  const dob =
    birthDay && birthMonth && birthYear
      ? `${birthYear}-${birthMonth.padStart(2, "0")}-${birthDay.padStart(2, "0")}`
      : "";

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

  function validateStep1(): boolean {
    if (firstName.trim().length < 1 || fullName.length < 2 || fullName.length > 80) {
      setError("Enter your first and last name (2 to 80 characters combined, matching your PAN).");
      return false;
    }
    const phoneE164 = toE164(phone);
    if (!E164_PATTERN.test(phoneE164)) {
      setError("Enter a valid mobile number (e.g. +919876543210).");
      return false;
    }
    if (!dob) {
      setError("Please select your complete date of birth.");
      return false;
    }
    const birthDate = new Date(Date.UTC(Number(birthYear), Number(birthMonth) - 1, Number(birthDay)));
    if (birthDate.getUTCDate() !== Number(birthDay) || birthDate.getUTCMonth() !== Number(birthMonth) - 1) {
      setError("That date does not exist. Check the day and month.");
      return false;
    }
    const now = new Date();
    const cutoff = new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()));
    if (birthDate > cutoff) {
      setError("You must be 18 or older to use Dolancer.");
      return false;
    }
    setError(null);
    return true;
  }

  function handleNext() {
    if (step === 1 && validateStep1()) {
      setStep(2);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!validateStep1()) {
      setStep(1);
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

    const phoneE164 = toE164(phone);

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
        phoneE164,
        whatsappE164: phoneE164,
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

      if (!isDemo()) await refreshAuthSession();
      navigate(next, { replace: true });
    } catch (cause) {
      setError(toUserError(cause, "Could not save your details. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const rise = reduceMotion ? {} : { opacity: 0, y: 10 };
  const currentMeta = STEP_TITLES[step - 1] ?? STEP_TITLES[0];

  return (
    <motion.div
      initial={rise}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="relative w-full max-w-xl"
    >
      <div className="pointer-events-none absolute -left-14 top-0 h-24 w-24 rounded-full bg-primary-light blur-3xl" aria-hidden="true" />
      <div className="pointer-events-none absolute -right-10 bottom-4 h-28 w-28 rounded-full bg-secondary-light blur-3xl" aria-hidden="true" />

      <div className="relative mb-2 flex items-center justify-between gap-3">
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

      <div className="relative mb-2.5 grid grid-cols-2 gap-2" aria-label={`Step ${step} of 2`}>
        {[1, 2].map((idx) => (
          <div
            key={idx}
            className={`h-1.5 rounded-full transition-colors ${
              idx <= step ? "bg-primary" : "bg-line-card"
            }`}
          />
        ))}
      </div>

      <StitchCard className="relative overflow-hidden p-4 sm:p-5 bg-white border border-slate-200/80 shadow-[0_12px_36px_-6px_rgba(15,23,42,0.07),0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="mb-3">
          <h1 className="text-lg sm:text-xl font-extrabold tracking-[-0.03em] text-ink font-display">
            {currentMeta.title}
          </h1>
          <p className="mt-0.5 text-xs text-ink-2">{currentMeta.hint}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2.5">
          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-danger-ink/15 bg-danger-bg px-3 py-2 text-xs font-semibold text-danger-ink"
            >
              {error}
            </div>
          ) : null}

          {step === 1 ? (
            <>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="firstName">First name</Label>
                  <Input
                    id="firstName"
                    required
                    autoComplete="given-name"
                    value={firstName}
                    maxLength={40}
                    onChange={(event) => {
                      setError(null);
                      setFirstName(cleanName(event.target.value, 40));
                    }}
                    placeholder="First name (on PAN)"
                    className="h-[40px]"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lastName">Last name</Label>
                  <Input
                    id="lastName"
                    autoComplete="family-name"
                    value={lastName}
                    maxLength={40}
                    onChange={(event) => {
                      setError(null);
                      setLastName(cleanName(event.target.value, 40));
                    }}
                    placeholder="Last name"
                    className="h-[40px]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="phone">Mobile number</Label>
                <Input
                  id="phone"
                  type="tel"
                  required
                  autoComplete="tel"
                  value={phone}
                  maxLength={20}
                  onChange={(event) => {
                    setError(null);
                    setPhone(cleanPhone(event.target.value));
                  }}
                  placeholder="+91 98765 43210"
                  className="h-[40px]"
                />
              </div>

              <div className="space-y-1">
                <Label id="dob-label">Date of birth (must be 18+)</Label>
                <div className="grid grid-cols-[1fr_1.15fr_1.25fr] gap-2" role="group" aria-labelledby="dob-label">
                  <Select
                    label="Day of birth"
                    placeholder="Day"
                    value={birthDay}
                    onChange={(v) => {
                      setError(null);
                      setBirthDay(v);
                    }}
                    options={DAY_OPTIONS}
                    className={SELECT_CLASS}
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
                    className={SELECT_CLASS}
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
                    className={SELECT_CLASS}
                  />
                </div>
              </div>

              <div className="pt-0.5">
                <Button type="button" size="lg" className="w-full h-[42px]" onClick={handleNext}>
                  Continue to expertise
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="fields-select">Fields you work in</Label>
                  <MultiSelectDropdown
                    id="fields-select"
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
                  <Label htmlFor="subs-select">Specialties</Label>
                  <MultiSelectDropdown
                    id="subs-select"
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
                  <Label htmlFor="tier">Experience tier</Label>
                  <Select
                    id="tier"
                    value={experienceTier}
                    onChange={(val) => setExperienceTier(val as typeof experienceTier)}
                    options={[...EXPERIENCE_TIERS]}
                    className={SELECT_CLASS}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="years">Years of experience</Label>
                  <Input
                    id="years"
                    type="number"
                    min={0}
                    max={60}
                    value={yearsExperience}
                    onChange={(event) => setYearsExperience(event.target.value)}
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
                  {busy ? "Creating account..." : "Create account & continue"}
                </Button>
              </div>
            </>
          ) : null}
        </form>
      </StitchCard>
    </motion.div>
  );
}
