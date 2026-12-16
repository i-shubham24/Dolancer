import { Logo } from "@/components/ui/Logo";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Globe2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/Select";
import { StitchBadge, StitchCard, StitchColorCard } from "@/components/stitch/StitchPrimitives";
import { completeDoerSignup, refreshAuthSession } from "./api";
import { safeNext } from "@/lib/safe-next";
import { toUserError } from "@/lib/user-error";
import { isDemo } from "@/lib/demo-mode";
import { normalizeCategorySlug } from "@/api/adapters";
import { cleanName, cleanPhone } from "@/lib/input-safety";
import { safeHttpsUrlSchema } from "@/lib/validations";
import { track } from "@/lib/analytics";
import { CATEGORIES } from "@/features/marketing/content";

const FIELD_OPTIONS = CATEGORIES.map((cat) => ({
  slug: normalizeCategorySlug(cat.name),
  label: cat.name,
}));

/**
 * Light onboarding (PRD §10.2) collecting identity basics, 18+ DOB, E.164 phone,
 * work fields, experience tier, and an initial work sample before landing directly
 * in the working dashboard. All payouts are INR only regardless of country.
 */
const COUNTRIES = [
  { code: "IN", name: "India" },
  { code: "GB", name: "United Kingdom" },
  { code: "US", name: "United States" },
  { code: "AE", name: "United Arab Emirates" },
  { code: "CA", name: "Canada" },
  { code: "AU", name: "Australia" },
  { code: "SG", name: "Singapore" },
  { code: "DE", name: "Germany" },
];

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
  "flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-line-card bg-surface px-4 text-sm font-medium shadow-soft-sm";

function normalizeE164(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  if (/^\d{10}$/.test(digits)) return `+91${digits}`;
  return digits ? `+${digits}` : "";
}

export function CountryOnboardingPage() {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [country, setCountry] = useState("IN");
  const [birthDay, setBirthDay] = useState("");
  const [birthMonth, setBirthMonth] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [selectedFields, setSelectedFields] = useState<string[]>([FIELD_OPTIONS[0]?.slug ?? "writing"]);
  const [experienceTier, setExperienceTier] = useState<"NEW" | "INTERMEDIATE" | "EXPERIENCED" | "EXPERT">("INTERMEDIATE");
  const [yearsExperience, setYearsExperience] = useState("2");
  const [portfolioUrl, setPortfolioUrl] = useState("");

  const dob = birthDay && birthMonth && birthYear ? `${birthYear}-${birthMonth.padStart(2, "0")}-${birthDay.padStart(2, "0")}` : "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const reduceMotion = useReducedMotion();

  function toggleField(name: string) {
    setSelectedFields((prev) =>
      prev.includes(name) ? (prev.length > 1 ? prev.filter((item) => item !== name) : prev) : [...prev, name],
    );
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    if (!dob) {
      setError("Please enter your date of birth.");
      return;
    }
    const birthDate = new Date(Date.UTC(Number(birthYear), Number(birthMonth) - 1, Number(birthDay)));
    if (birthDate.getUTCDate() !== Number(birthDay) || birthDate.getUTCMonth() !== Number(birthMonth) - 1) {
      setError("That date does not exist. Check the day and month.");
      return;
    }
    const now = new Date();
    const cutoff = new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()));
    if (birthDate > cutoff) {
      setError("You must be 18 or older to use Dolancer.");
      return;
    }

    const phoneE164 = normalizeE164(phone);
    if (!/^\+[1-9]\d{6,14}$/.test(phoneE164)) {
      setError("Enter a valid phone number (with country code, e.g. +919876543210).");
      return;
    }

    const trimmedUrl = portfolioUrl.trim();
    if (trimmedUrl) {
      const checkUrl = safeHttpsUrlSchema.safeParse(trimmedUrl);
      if (!checkUrl.success) {
        setError(checkUrl.error.errors[0]?.message ?? "Enter a valid https:// portfolio URL.");
        return;
      }
    }

    const parsedYears = Number(yearsExperience);
    const safeYears = Number.isFinite(parsedYears) ? Math.max(0, Math.min(60, Math.round(parsedYears))) : 0;

    let referralCode: string | null = null;
    try {
      referralCode = sessionStorage.getItem("dolancer.ref");
    } catch {
      referralCode = null;
    }

    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

    setBusy(true);
    setError(null);
    try {
      await completeDoerSignup({
        fullName: fullName.trim(),
        phoneE164,
        whatsappE164: whatsapp.trim() ? normalizeE164(whatsapp) : phoneE164,
        dateOfBirth: dob,
        country,
        timezone,
        fields: selectedFields,
        experienceTier,
        yearsExperience: safeYears,
        portfolioUrl: trimmedUrl || null,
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

  const rise = reduceMotion ? {} : { opacity: 0, y: 14 };
  return (
    <motion.div initial={rise} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }} className="relative w-full max-w-2xl py-4 sm:py-8">
      <div className="pointer-events-none absolute -left-16 top-0 h-32 w-32 rounded-full bg-primary-light blur-3xl" aria-hidden="true" />
      <div className="pointer-events-none absolute -right-12 bottom-4 h-40 w-40 rounded-full bg-secondary-light blur-3xl" aria-hidden="true" />
      <div className="relative mb-7 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Logo size="lg" className="rotate-[-5deg]" />
          <span className="text-sm font-extrabold tracking-[-0.02em] text-ink">Dolancer</span>
        </div>
        <StitchBadge tone="neutral"><ShieldCheck className="h-3.5 w-3.5 text-success-ink" /> Your details are private</StitchBadge>
      </div>
      <div className="relative mb-7">
        <p className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-primary">Profile setup</p>
        <h1 className="text-3xl font-extrabold tracking-[-0.045em] sm:text-4xl lg:text-5xl">Tell us what you deliver.</h1>
        <p className="mt-4 max-w-xl text-md leading-relaxed text-ink-2">
          All Dolancer payouts are in INR to an Indian bank account or UPI ID. Your country and timezone keep every project deadline accurate.
        </p>
      </div>

      <StitchCard className="relative overflow-hidden p-5 sm:p-7">
        <form onSubmit={handleSubmit} className="space-y-5">
          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-danger-ink/15 bg-danger-bg px-4 py-3 text-sm font-semibold text-danger-ink"
            >
              {error}
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="fullName">Full name (2 to 80 characters)</Label>
            <Input
              id="fullName"
              required
              autoComplete="name"
              value={fullName}
              minLength={2}
              maxLength={80}
              onChange={(event) => setFullName(cleanName(event.target.value, 80))}
              placeholder="As it appears on your PAN card"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="phone">Mobile number (required)</Label>
              <Input
                id="phone"
                type="tel"
                required
                autoComplete="tel"
                value={phone}
                maxLength={20}
                onChange={(event) => setPhone(cleanPhone(event.target.value))}
                placeholder="+91 98765 43210"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="whatsapp">WhatsApp number (optional)</Label>
              <Input
                id="whatsapp"
                type="tel"
                autoComplete="tel"
                value={whatsapp}
                maxLength={20}
                onChange={(event) => setWhatsapp(cleanPhone(event.target.value))}
                placeholder="Same as mobile if blank"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label id="dob-label">Date of birth (must be 18+)</Label>
            <div className="grid grid-cols-[1fr_1.2fr_1.4fr] gap-2" role="group" aria-labelledby="dob-label">
              <Select label="Day of birth" placeholder="Day" value={birthDay} onChange={setBirthDay} options={DAY_OPTIONS} className={SELECT_CLASS} />
              <Select label="Month of birth" placeholder="Month" value={birthMonth} onChange={setBirthMonth} options={MONTH_OPTIONS} className={SELECT_CLASS} />
              <Select label="Year of birth" placeholder="Year" value={birthYear} onChange={setBirthYear} options={YEAR_OPTIONS} className={SELECT_CLASS} />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="country">Country (sets timezone)</Label>
            <Select
              id="country"
              value={country}
              onChange={setCountry}
              options={COUNTRIES.map((entry) => ({ value: entry.code, label: entry.name }))}
              className={SELECT_CLASS}
            />
          </div>

          <div className="space-y-2">
            <Label>Fields you work in (pick at least one)</Label>
            <div className="flex flex-wrap gap-2">
              {FIELD_OPTIONS.map((field) => {
                const picked = selectedFields.includes(field.slug);
                return (
                  <button
                    key={field.slug}
                    type="button"
                    aria-pressed={picked}
                    onClick={() => toggleField(field.slug)}
                    className={
                      picked
                        ? "min-h-[44px] rounded-full bg-primary px-3.5 py-2 text-xs font-bold text-white"
                        : "min-h-[44px] rounded-full border border-line-card bg-surface px-3.5 py-2 text-xs font-bold text-ink-2 hover:bg-panel"
                    }
                  >
                    {field.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="tier">Experience tier</Label>
              <Select
                id="tier"
                value={experienceTier}
                onChange={(val) => setExperienceTier(val as typeof experienceTier)}
                options={[...EXPERIENCE_TIERS]}
                className={SELECT_CLASS}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="years">Years of experience</Label>
              <Input
                id="years"
                type="number"
                min={0}
                max={60}
                value={yearsExperience}
                onChange={(event) => setYearsExperience(event.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="portfolioUrl">Work sample or portfolio link (https://)</Label>
            <Input
              id="portfolioUrl"
              type="url"
              value={portfolioUrl}
              maxLength={2048}
              onChange={(event) => setPortfolioUrl(event.target.value)}
              placeholder="https://github.com/you or https://drive.google.com/..."
            />
            <p className="text-xs text-ink-muted">
              Supervisors review your portfolio before sending offers. You can upload PDFs or add more links from Profile anytime.
            </p>
          </div>

          <Button type="submit" size="lg" className="w-full min-h-[44px]" disabled={busy || !fullName.trim()}>
            {busy ? "Saving..." : "Continue to dashboard"}
          </Button>
        </form>
      </StitchCard>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <StitchColorCard tone="lilac" className="p-4">
          <Globe2 className="mb-3 h-5 w-5 text-primary" />
          <p className="text-sm font-bold">Deadlines in your timezone</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-2">Your payouts are always in INR, and deadlines adjust to your local clock.</p>
        </StitchColorCard>
        <StitchColorCard tone="mint" className="p-4">
          <Check className="mb-3 h-5 w-5 text-success-ink" />
          <p className="text-sm font-bold">Dashboard ready right away</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-2">Browse your dashboard and training immediately while verification clears.</p>
        </StitchColorCard>
      </div>
    </motion.div>
  );
}
