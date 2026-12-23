import { Logo } from "@/components/ui/Logo";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Globe2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/Select";
import { StitchBadge, StitchCard, StitchColorCard } from "@/components/stitch/StitchPrimitives";
import { completeDoerSignup, consentGiven, CONSENT_REQUIRED, E164_PATTERN, refreshAuthSession, toE164 } from "./api";
import { ConsentTick } from "./ConsentTick";
import { safeNext } from "@/lib/safe-next";
import { toUserError } from "@/lib/user-error";
import { isDemo } from "@/lib/demo-mode";
import { checkPortfolioFile, cleanName, cleanPhone } from "@/lib/input-safety";
import { safeHttpsUrlSchema } from "@/lib/validations";
import { track } from "@/lib/analytics";
import { SKILL_AREAS, areaSlug, skillSlug } from "@/features/skills/catalog";

/**
 * Fields and sub-categories come from the same taxonomy as client question sets
 * (PRD §10.2). Until SUB-001 serves it from config, the local catalogue is used, with
 * slugs in the SUB-001 shape (`writing-content`, `blog-writing`).
 */
const FIELD_OPTIONS = SKILL_AREAS.map((area) => ({
  slug: areaSlug(area.name),
  label: area.name,
  subs: area.skills.map((name) => ({ slug: skillSlug(name), label: name })),
}));

const PORTFOLIO_MAX_BYTES = 25 * 1024 * 1024;
const PORTFOLIO_TYPES = /\.(pdf|png|jpe?g|webp|docx?)$/i;

function portfolioFileProblem(file: File): string | null {
  if (file.size === 0) return "That file is empty.";
  if (file.size > PORTFOLIO_MAX_BYTES) return "Work samples must be under 25MB.";
  if (!PORTFOLIO_TYPES.test(file.name)) return "Upload a PDF, image or Word document.";
  return null;
}

/**
 * Light onboarding (PRD §10.2): name, phone, 18+ date of birth, fields and
 * sub-categories, experience, at least one work sample, and the terms, then straight
 * to the dashboard.
 *
 * India only for now: payouts are INR to an Indian bank account or UPI ID, and
 * verification needs a PAN, so a doer outside India could never be paid. DO-001 plans
 * `COUNTRY_NOT_SUPPORTED` for other countries until product decides otherwise.
 */
const COUNTRY = { code: "IN", name: "India" } as const;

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

const normalizeE164 = toE164;

export function CountryOnboardingPage() {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [birthDay, setBirthDay] = useState("");
  const [birthMonth, setBirthMonth] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [selectedFields, setSelectedFields] = useState<string[]>([]);
  const [selectedSubs, setSelectedSubs] = useState<string[]>([]);
  const [portfolioFile, setPortfolioFile] = useState<File | null>(null);
  const [adult, setAdult] = useState(false);
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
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

  function toggleField(slug: string) {
    if (selectedFields.includes(slug)) {
      // Sub-categories are filtered by the selected fields, so they go with it.
      const field = FIELD_OPTIONS.find((entry) => entry.slug === slug);
      const dropped = new Set(field?.subs.map((sub) => sub.slug) ?? []);
      setSelectedFields((prev) => prev.filter((item) => item !== slug));
      setSelectedSubs((prev) => prev.filter((item) => !dropped.has(item)));
    } else {
      setSelectedFields((prev) => [...prev, slug]);
    }
  }

  function toggleSub(slug: string) {
    setSelectedSubs((prev) => (prev.includes(slug) ? prev.filter((item) => item !== slug) : [...prev, slug]));
  }

  const consent = { adult, terms, privacy };
  const visibleFields = FIELD_OPTIONS.filter((field) => selectedFields.includes(field.slug));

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
    if (!E164_PATTERN.test(phoneE164)) {
      setError("Enter a valid phone number (with country code, e.g. +919876543210).");
      return;
    }

    const whatsappE164 = whatsapp.trim() ? normalizeE164(whatsapp) : phoneE164;
    if (!E164_PATTERN.test(whatsappE164)) {
      setError("Enter WhatsApp with its country code, or leave it blank to use your mobile number.");
      return;
    }

    if (selectedFields.length === 0 || selectedSubs.length === 0) {
      setError("Pick at least one field and one kind of work in it.");
      return;
    }

    const trimmedUrl = portfolioUrl.trim();
    if (!trimmedUrl && !portfolioFile) {
      setError("Add at least one work sample: a link, a file, or both.");
      return;
    }
    let verifiedPortfolioFile = portfolioFile;
    if (portfolioFile) {
      const quickProblem = portfolioFileProblem(portfolioFile);
      if (quickProblem) {
        setError(quickProblem);
        return;
      }
      const checked = await checkPortfolioFile(portfolioFile);
      if ("problem" in checked) {
        setError(checked.problem);
        return;
      }
      verifiedPortfolioFile = checked.file;
    }
    if (trimmedUrl) {
      const checkUrl = safeHttpsUrlSchema.safeParse(trimmedUrl);
      if (!checkUrl.success) {
        setError(checkUrl.error.issues[0]?.message ?? "Enter a valid https:// portfolio URL.");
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

    if (!consentGiven(consent)) {
      setError(CONSENT_REQUIRED);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await completeDoerSignup({
        consent,
        fullName: fullName.trim(),
        phoneE164,
        whatsappE164,
        dateOfBirth: dob,
        country: COUNTRY.code,
        timezone,
        fields: selectedFields,
        subCategories: selectedSubs,
        experienceTier,
        yearsExperience: safeYears,
        portfolioUrl: trimmedUrl || null,
        portfolioFile: verifiedPortfolioFile,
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
          Dolancer is open to experts in India. Payouts are in INR to an Indian bank account or UPI ID.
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
            <Label htmlFor="country">Country</Label>
            <Input id="country" value={COUNTRY.name} disabled readOnly />
            <p className="text-xs text-ink-muted">Open to India only for now, because payouts need a PAN and an Indian account.</p>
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

          {visibleFields.length > 0 ? (
            <div className="space-y-3">
              <Label>What you do in those fields (pick at least one)</Label>
              {visibleFields.map((field) => (
                <div key={field.slug} className="space-y-2">
                  <p className="text-xs font-bold text-ink-muted">{field.label}</p>
                  <div className="flex flex-wrap gap-2">
                    {field.subs.map((sub) => {
                      const picked = selectedSubs.includes(sub.slug);
                      return (
                        <button
                          key={sub.slug}
                          type="button"
                          aria-pressed={picked}
                          onClick={() => toggleSub(sub.slug)}
                          className={
                            picked
                              ? "min-h-[36px] rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-white"
                              : "min-h-[36px] rounded-full border border-line-card bg-surface px-3 py-1.5 text-xs font-bold text-ink-2 hover:bg-panel"
                          }
                        >
                          {sub.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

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
            <Label htmlFor="portfolioUrl">Work sample link (https://)</Label>
            <Input
              id="portfolioUrl"
              type="url"
              value={portfolioUrl}
              maxLength={2048}
              onChange={(event) => setPortfolioUrl(event.target.value)}
              placeholder="https://github.com/you or https://drive.google.com/..."
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="portfolioFile">Or upload a file (PDF, image or Word, up to 25MB)</Label>
            <Input
              id="portfolioFile"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
              onChange={(event) => setPortfolioFile(event.target.files?.[0] ?? null)}
            />
            <p className="text-xs text-ink-muted">
              Add at least one: a link, a file, or both. Supervisors see your samples, clients never do. You can add more from Profile.
            </p>
          </div>

          <div className="space-y-3 rounded-2xl border border-line-card bg-surface-2 p-4 text-sm text-ink-2">
            <ConsentTick checked={adult} onChange={setAdult}>
              I confirm that I am 18 years of age or older.
            </ConsentTick>
            <ConsentTick checked={terms} onChange={setTerms}>
              I agree to the <Link to="/legal/terms" className="font-bold underline underline-offset-2">Terms and Conditions</Link>, including assignment of IP from creation and confidentiality.
            </ConsentTick>
            <ConsentTick checked={privacy} onChange={setPrivacy}>
              I have read the <Link to="/legal/privacy" className="font-bold underline underline-offset-2">Privacy Policy</Link>.
            </ConsentTick>
          </div>

          <Button type="submit" size="lg" className="w-full min-h-[44px]" disabled={busy || !fullName.trim() || !consentGiven(consent)}>
            {busy ? "Saving..." : "Continue to dashboard"}
          </Button>
        </form>
      </StitchCard>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <StitchColorCard tone="lilac" className="p-4">
          <Globe2 className="mb-3 h-5 w-5 text-primary" />
          <p className="text-sm font-bold">Deadlines in your timezone</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-2">Payouts are in INR, and deadlines show on your local clock.</p>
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
