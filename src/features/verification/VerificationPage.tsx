import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Check,
  CheckCircle2,
  Clock,
  IdCard,
  Landmark,
  Lock,
  Pencil,
  ShieldCheck,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { CARD, cardMotion } from "@/components/app/card-styles";
import { CardGrid, EmptyPanel, PageHeader } from "@/components/app/page";
import { TickBox } from "@/components/app/TickBox";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/brutal/Skeleton";
import { cn } from "@/lib/cn";
import { toUserError } from "@/lib/user-error";
import { qk } from "@/lib/query-keys";
import { updateProfileBasics } from "@/features/auth/api";
import { useGateState, useProfile } from "@/features/dashboard/queries";
import { UNDER_VERIFICATION_MESSAGE } from "@/features/home/steps";
import { UPI_PATTERN } from "@/features/payouts/api";
import type { KycStatus } from "@/types/database";
import {
  IFSC_PATTERN,
  PAN_PATTERN,
  PHOTO_ID_OPTIONS,
  fetchKycStatus,
  prepareIdentityFile,
  requestVerificationPayoutCode,
  sameName,
  submitKyc,
  type PhotoIdType,
} from "./api";
import { NAME_PATTERN, cleanName } from "@/lib/input-safety";
import { isDemo } from "@/lib/demo-mode";
import { ResumeSection } from "@/features/resume/ResumeSection";

const STEPS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "identity", label: "Photo ID", icon: IdCard },
  { id: "pan", label: "PAN card", icon: ShieldCheck },
  { id: "payout", label: "Bank or UPI", icon: Landmark },
  { id: "review", label: "Review", icon: CheckCircle2 },
];

const SELECT_CLASS =
  "flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-line-card bg-surface px-4 text-sm font-medium shadow-soft-sm";

const nameOk = (value: string) => value.length >= 3 && value.length <= 100 && NAME_PATTERN.test(value);

function tenDigits(raw: string | null | undefined): string {
  const digits = (raw ?? "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

const maskPan = (pan: string) => (pan.length === 10 ? `${pan.slice(0, 5)}****${pan.slice(9)}` : pan);
const maskAccount = (account: string) => (account.length > 4 ? `**** ${account.slice(-4)}` : account);

function Stepper({ step, onJump }: { step: number; onJump: (step: number) => void }) {
  return (
    <ol className="grid grid-cols-4" aria-label="Verification steps">
      {STEPS.map((item, index) => {
        const done = index < step;
        const now = index === step;
        return (
          <li key={item.id} className="min-w-0">
            <button
              type="button"
              disabled={!done}
              onClick={() => onJump(index)}
              aria-current={now ? "step" : undefined}
              className="flex min-h-[44px] w-full flex-col items-center gap-2 text-center disabled:cursor-default"
            >
              <span className="relative flex w-full items-center">
                <span className={cn("h-1 flex-1 rounded-full", index === 0 ? "bg-transparent" : index <= step ? "bg-primary" : "bg-panel")} />
                <span
                  className={cn(
                    "mx-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors",
                    done ? "bg-success-dot text-white" : now ? "bg-primary text-white shadow-[0_6px_16px_-6px_rgba(10,101,192,0.7)]" : "bg-panel text-ink-3",
                  )}
                >
                  {done ? <Check className="h-5 w-5" strokeWidth={3} /> : <item.icon className="h-[18px] w-[18px]" />}
                </span>
                <span className={cn("h-1 flex-1 rounded-full", index === STEPS.length - 1 ? "bg-transparent" : index < step ? "bg-primary" : "bg-panel")} />
              </span>
              <span className={cn("truncate text-[12px] font-bold", now ? "text-primary" : done ? "text-ink" : "text-ink-3")}>{item.label}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function UploadTile({
  id,
  label,
  hint,
  file,
  error,
  icon: Icon,
  onPick,
}: {
  id: string;
  label: string;
  hint: string;
  file: File | null;
  error: string | null;
  icon: LucideIcon;
  onPick: (file: File | null) => void;
}) {
  const preview = useMemo(() => (file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview]);

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={id}
        className={cn(
          "flex min-h-[44px] cursor-pointer items-center gap-4 rounded-2xl p-3.5 transition-colors",
          "has-[+input:focus-visible]:outline-2 has-[+input:focus-visible]:outline-primary",
          error ? "bg-danger-bg" : file ? "bg-success-bg" : "bg-panel/60 hover:bg-panel",
        )}
      >
        <span
          className={cn(
            "flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white",
            error ? "text-danger-ink" : file ? "text-success-ink" : "text-primary",
          )}
          aria-hidden="true"
        >
          {preview ? <img src={preview} alt="" className="h-full w-full object-cover" /> : file ? <Check className="h-6 w-6" /> : <Icon className="h-6 w-6" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-bold text-ink">{label}</span>
          <span className="block truncate text-xs font-semibold text-ink-muted">{file ? file.name : hint}</span>
        </span>
        <span className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-primary">{file ? "Change" : "Upload"}</span>
      </label>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="sr-only"
        onChange={(event) => {
          onPick(event.target.files?.[0] ?? null);
          event.target.value = "";
        }}
      />
      {error ? (
        <p role="alert" className="px-1 text-xs font-semibold text-danger-ink">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Field({
  id,
  label,
  error,
  ok,
  children,
}: {
  id: string;
  label: string;
  error?: string | null;
  ok?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs font-bold text-ink-2">
        {label}
      </Label>
      {children}
      {error ? (
        <p className="flex items-center gap-1.5 px-1 text-xs font-semibold text-danger-ink">
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          {error}
        </p>
      ) : ok ? (
        <p className="flex items-center gap-1.5 px-1 text-xs font-semibold text-success-ink">
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          {ok}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The ID check runs in the background: once sent, the doer carries on with training
 * and the rest of the app. Training is the mandatory third step, and a supervisor
 * calls to confirm it before the ID is approved.
 */
function StatusCard({ status }: { status: KycStatus }) {
  const reduceMotion = useReducedMotion();
  const gate = useGateState();
  const approved = status === "approved";
  const trainingDone = Boolean(gate.data?.trainingDone);
  const stages = ["Sent", "Under verification", "Verified"];
  const reached = approved ? 3 : 1;
  return (
    <motion.section variants={cardMotion} className={cn(CARD, "items-center gap-5 px-6 py-8 text-center")}>
      <motion.span
        className={cn("flex h-20 w-20 items-center justify-center rounded-full", approved ? "bg-info-bg text-primary" : "bg-warning-bg text-warning-ink")}
        initial={reduceMotion ? false : { scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 18 }}
        aria-hidden="true"
      >
        {approved ? <BadgeCheck className="h-10 w-10" /> : <Clock className="h-10 w-10" />}
      </motion.span>
      <div>
        <h2 className="text-xl font-extrabold tracking-[-0.03em]">{approved ? "You are verified" : "Under verification, 24 to 48 hours"}</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-ink-2">
          {approved
            ? "Your PAN, government ID and payout account are confirmed."
            : trainingDone
              ? UNDER_VERIFICATION_MESSAGE
              : "We check your details in the background. You do not need to wait here. Carry on with the mandatory training meanwhile."}
        </p>
        {!approved ? (
          <p className="mx-auto mt-2 max-w-md text-xs font-semibold text-ink-muted">Raw ID files are deleted within 30 days of verification.</p>
        ) : null}
      </div>
      <ol className="grid w-full max-w-md grid-cols-3 gap-2" aria-label="Progress">
        {stages.map((label, index) => {
          const done = index < reached;
          const now = index === reached && !approved;
          return (
            <li key={label} className="space-y-2" aria-current={now ? "step" : undefined}>
              <span className="block h-2 overflow-hidden rounded-full bg-panel">
                <motion.span
                  className={cn("block h-full rounded-full", done ? "bg-success-dot" : "bg-primary")}
                  initial={reduceMotion ? false : { width: "0%" }}
                  animate={{ width: done ? "100%" : now ? "50%" : "0%" }}
                  transition={{ duration: 0.8, delay: 0.2 + index * 0.15, ease: [0.16, 1, 0.3, 1] }}
                />
              </span>
              <span className={cn("block text-xs font-bold", done ? "text-success-ink" : now ? "text-primary" : "text-ink-3")}>{label}</span>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap justify-center gap-3">
        {!approved && !trainingDone ? (
          <Button asChild>
            <Link to="/training">
              Go to training
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        ) : null}
        <Button asChild variant={approved || trainingDone ? "primary" : "outline"}>
          <Link to="/dashboard">
            Back to your dashboard
            {approved || trainingDone ? <ArrowRight className="h-4 w-4" aria-hidden="true" /> : null}
          </Link>
        </Button>
      </div>
    </motion.section>
  );
}

/**
 * Verification per PRD §10.4 / FR-DO-004:
 * Government photo ID (Aadhaar/Passport/Driving Licence/Voter ID) + PAN card + Bank or UPI payout details.
 */
export function VerificationPage() {
  const reduceMotion = useReducedMotion();
  const queryClient = useQueryClient();
  const profile = useProfile();
  const status = useQuery({
    queryKey: qk.kyc(),
    queryFn: fetchKycStatus,
    refetchInterval: (query) => (query.state.data === "submitted" ? (isDemo() ? 3000 : 30_000) : false),
  });

  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [seeded, setSeeded] = useState(false);

  const [photoIdType, setPhotoIdType] = useState<PhotoIdType>("AADHAAR");
  const [govIdFile, setGovIdFile] = useState<File | null>(null);
  const [govIdError, setGovIdError] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [mobile, setMobile] = useState("");

  const [pan, setPan] = useState("");
  const [panPhoto, setPanPhoto] = useState<File | null>(null);
  const [panPhotoError, setPanPhotoError] = useState<string | null>(null);
  const [panNameOk, setPanNameOk] = useState(false);

  const [payoutMethodKind, setPayoutMethodKind] = useState<"bank" | "upi">("bank");
  const [vpa, setVpa] = useState("");
  const [holder, setHolder] = useState("");
  const [account, setAccount] = useState("");
  const [account2, setAccount2] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [payoutCode, setPayoutCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [agree, setAgree] = useState(false);

  useEffect(() => {
    if (seeded || !profile.data) return;
    setFullName(profile.data.full_name ?? "");
    setMobile(tenDigits(profile.data.whatsapp));
    setHolder(profile.data.full_name ?? "");
    setSeeded(true);
  }, [profile.data, seeded]);

  const current = status.data ?? "pending";
  useEffect(() => {
    if (current !== "approved") return;
    void queryClient.invalidateQueries({ queryKey: qk.gate() });
    void queryClient.invalidateQueries({ queryKey: qk.notifications.all() });
  }, [current, queryClient]);

  const saveProfile = useMutation({
    mutationFn: () => updateProfileBasics({ fullName: fullName.trim().replace(/\s+/g, " "), whatsapp: `+91 ${mobile}` }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: qk.profile() }),
  });

  const sendOtp = useMutation({
    mutationFn: requestVerificationPayoutCode,
    onSuccess: () => {
      setCodeSent(true);
      toast.success(isDemo() ? "Demo code ready: enter 123456." : "Confirmation code sent to your email.");
    },
    onError: (cause: Error) => toast.error(toUserError(cause, "Could not send code right now.")),
  });

  const submit = useMutation({
    mutationFn: () =>
      submitKyc({
        document: panPhoto as File,
        photoId: govIdFile as File,
        photoIdType,
        panNumber: pan,
        payoutOtpCode: payoutCode.trim() || undefined,
        payout:
          payoutMethodKind === "upi"
            ? { method: "upi", vpa: vpa.trim() }
            : { method: "bank", accountNumber: account, ifsc, name: holder.trim() },
      }),
    onSuccess: () => {
      toast.success("Sent. We check it in the background, so carry on with your training.");
      void queryClient.invalidateQueries({ queryKey: qk.kyc() });
      void queryClient.invalidateQueries({ queryKey: qk.gate() });
      void queryClient.invalidateQueries({ queryKey: qk.payouts.methods() });
    },
    onError: (error: Error) => toast.error(toUserError(error, "Could not send. Check your details and try again.")),
  });

  const profileName = fullName.trim();
  const nameError = profileName && !nameOk(profileName) ? "Use letters and spaces only, as on your PAN card." : null;
  const mobileError = mobile && !/^[6-9]\d{9}$/.test(mobile) ? "Enter a 10 digit mobile number." : null;
  const idReady = Boolean(govIdFile && !govIdError && profileName.length >= 3 && !nameError && /^[6-9]\d{9}$/.test(mobile));

  const panError = pan.length === 10 && !PAN_PATTERN.test(pan) ? "That does not look like a PAN. It is 5 letters, 4 numbers, 1 letter." : null;
  const panReady = PAN_PATTERN.test(pan) && Boolean(panPhoto && !panPhotoError) && panNameOk;

  const holderMatches = sameName(holder, profileName);
  const holderError = holder.trim() && !holderMatches ? `Must match your profile name: ${profileName}` : null;
  const accountError = account && !/^\d{9,18}$/.test(account) ? "Account numbers are 9 to 18 digits." : null;
  const account2Error = account2 && account2 !== account ? "The two numbers do not match." : null;
  const ifscError = ifsc.length === 11 && !IFSC_PATTERN.test(ifsc) ? "That does not look like an IFSC code." : null;
  const vpaError = vpa.trim() && !UPI_PATTERN.test(vpa.trim()) ? "Enter a valid UPI ID (for example name@okhdfc)." : null;

  const bankReady = holderMatches && /^\d{9,18}$/.test(account) && account === account2 && IFSC_PATTERN.test(ifsc);
  const upiReady = UPI_PATTERN.test(vpa.trim());
  const payoutOtpOk = isDemo() ? true : /^\d{6}$/.test(payoutCode.trim());
  const payoutReady = (payoutMethodKind === "bank" ? bankReady : upiReady) && payoutOtpOk;

  const ready = idReady && panReady && payoutReady && agree;
  const canSubmit = current === "pending" || current === "rejected";

  function go(next: number) {
    setDirection(next > step ? 1 : -1);
    setStep(next);
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  }

  const latestPick = useRef<Record<string, number>>({});

  async function pickFile(box: string, file: File | null, set: (file: File | null) => void, setError: (error: string | null) => void) {
    const ticket = (latestPick.current[box] ?? 0) + 1;
    latestPick.current[box] = ticket;
    if (!file) {
      setError(null);
      set(null);
      return;
    }
    const prepared = await prepareIdentityFile(file);
    if (latestPick.current[box] !== ticket) return;
    if ("problem" in prepared) {
      setError(prepared.problem);
      set(null);
    } else {
      setError(null);
      set(prepared.file);
    }
  }

  async function continueFromProfile() {
    const changed = profileName !== (profile.data?.full_name ?? "").trim() || `+91 ${mobile}` !== (profile.data?.whatsapp ?? "");
    if (changed) {
      try {
        await saveProfile.mutateAsync();
      } catch (error) {
        toast.error(toUserError(error, "Could not save your profile. Try again."));
        return;
      }
    }
    if (!holder.trim() || !sameName(holder, profileName)) setHolder(profileName);
    go(1);
  }

  const slide = {
    initial: reduceMotion ? false : { opacity: 0, x: 24 * direction },
    animate: { opacity: 1, x: 0 },
    exit: reduceMotion ? undefined : { opacity: 0, x: -24 * direction, transition: { duration: 0.15 } },
    transition: { duration: 0.3, ease: [0.16, 1, 0.3, 1] as const },
  };

  const photoIdLabel = PHOTO_ID_OPTIONS.find((opt) => opt.value === photoIdType)?.label ?? "Government photo ID";

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Verification" sub="Government photo ID, resume or portfolio, PAN card, and bank or UPI payout details." />

      <CardGrid>
        {status.isLoading || profile.isLoading ? (
          <Skeleton className="h-80 w-full rounded-[20px]" />
        ) : status.isError ? (
          <EmptyPanel
            tone="danger"
            icon={<AlertTriangle />}
            title="Status did not load"
            action={
              <Button variant="outline" onClick={() => void status.refetch()}>
                Try again
              </Button>
            }
          />
        ) : !canSubmit ? (
          <>
            <StatusCard status={current} />
            <motion.section variants={cardMotion} className={cn(CARD, "p-4 sm:p-5")}>
              <ResumeSection />
            </motion.section>
          </>
        ) : (
          <motion.section variants={cardMotion} className={cn(CARD, "gap-6 overflow-hidden p-5 sm:p-7")}>
            {current === "rejected" ? (
              <p className="flex items-center gap-2.5 rounded-2xl bg-danger-bg px-4 py-3 text-[13px] font-bold text-danger-ink">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                We could not confirm your last details. Please upload clear scans and send again.
              </p>
            ) : null}

            <Stepper step={step} onJump={go} />

            <AnimatePresence mode="wait" initial={false}>
              {step === 0 ? (
                <motion.div key="identity" {...slide} className="space-y-5">
                  <div>
                    <h2 className="text-lg font-extrabold tracking-[-0.025em]">Government photo ID</h2>
                    <p className="text-sm text-ink-2">Upload a clear image or PDF of an official government photo ID matching your profile name.</p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="photo-id-type">Document type</Label>
                    <Select
                      id="photo-id-type"
                      value={photoIdType}
                      onChange={(value) => setPhotoIdType(value as PhotoIdType)}
                      options={PHOTO_ID_OPTIONS}
                      className={SELECT_CLASS}
                    />
                  </div>

                  <UploadTile
                    id="kyc-gov-id"
                    label={photoIdLabel}
                    hint="Front scan or clear photo (JPG, PNG, WEBP or PDF)"
                    icon={IdCard}
                    file={govIdFile}
                    error={govIdError}
                    onPick={(file) => void pickFile("govId", file, setGovIdFile, setGovIdError)}
                  />

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field id="full-name" label="Full name, as on PAN" error={nameError}>
                      <Input
                        id="full-name"
                        value={fullName}
                        maxLength={100}
                        onChange={(event) => {
                          setFullName(cleanName(event.target.value));
                          setPanNameOk(false);
                        }}
                        autoComplete="name"
                        placeholder="Shubham Kumar"
                      />
                    </Field>
                    <Field id="mobile" label="Mobile number" error={mobileError}>
                      <div className="flex items-stretch gap-2">
                        <span className="flex items-center rounded-xl bg-panel px-3 text-sm font-bold text-ink-2">+91</span>
                        <Input
                          id="mobile"
                          inputMode="numeric"
                          value={mobile}
                          maxLength={10}
                          onChange={(event) => setMobile(event.target.value.replace(/\D/g, "").slice(0, 10))}
                          autoComplete="tel-national"
                          placeholder="98765 43210"
                        />
                      </div>
                    </Field>
                  </div>
                  <p className="text-xs font-semibold text-ink-muted">Raw ID scans are deleted within 30 days once verification completes.</p>
                  <ResumeSection />
                  <Button size="lg" className="w-full" disabled={!idReady || saveProfile.isPending} onClick={() => void continueFromProfile()}>
                    {saveProfile.isPending ? "Saving..." : "Continue"}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </motion.div>
              ) : step === 1 ? (
                <motion.div key="pan" {...slide} className="space-y-5">
                  <div>
                    <h2 className="text-lg font-extrabold tracking-[-0.025em]">PAN card</h2>
                    <p className="text-sm text-ink-2">Required before any payout executes (Section 194J TDS).</p>
                  </div>

                  <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0a65c0] to-[#3d8bfd] p-5 text-white" aria-hidden="true">
                    <span className="absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10" />
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-white/75">Permanent account number</span>
                      <IdCard className="h-5 w-5 text-white/80" />
                    </div>
                    <p className="mt-4 font-mono text-[22px] font-extrabold tracking-[0.18em] sm:text-[26px]">{pan.padEnd(10, "_").replace(/(.{5})(.{4})(.)/, "$1 $2 $3")}</p>
                    <p className="mt-2 truncate text-sm font-bold text-white/90">{profileName || "Your name"}</p>
                  </div>

                  <Field id="pan" label="PAN number" error={panError} ok={PAN_PATTERN.test(pan) ? "Looks right" : null}>
                    <Input
                      id="pan"
                      value={pan}
                      maxLength={10}
                      onChange={(event) => setPan(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10))}
                      autoComplete="off"
                      placeholder="ABCDE1234F"
                      className="font-mono tracking-[0.12em]"
                    />
                  </Field>
                  <UploadTile
                    id="kyc-pan"
                    label="Photo or scan of your PAN card"
                    hint="Front side, all four corners showing"
                    icon={IdCard}
                    file={panPhoto}
                    error={panPhotoError}
                    onPick={(file) => void pickFile("pan", file, setPanPhoto, setPanPhotoError)}
                  />
                  <TickBox checked={panNameOk} onChange={setPanNameOk}>
                    The name on my PAN card is <span className="text-ink">{profileName}</span>
                  </TickBox>
                  <div className="grid grid-cols-[auto_1fr] gap-2.5">
                    <Button variant="outline" size="lg" onClick={() => go(0)} aria-label="Back">
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button size="lg" disabled={!panReady} onClick={() => go(2)}>
                      Continue
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </motion.div>
              ) : step === 2 ? (
                <motion.div key="payout" {...slide} className="space-y-5">
                  <div>
                    <h2 className="text-lg font-extrabold tracking-[-0.025em]">Payout method</h2>
                    <p className="text-sm text-ink-2">Add the Indian bank account or UPI ID in your own name where INR payouts will arrive.</p>
                  </div>

                  <div role="tablist" aria-label="Payout method type" className="grid grid-cols-2 gap-2 rounded-2xl bg-panel p-1.5">
                    {(["bank", "upi"] as const).map((kind) => {
                      const active = payoutMethodKind === kind;
                      return (
                        <button
                          key={kind}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setPayoutMethodKind(kind)}
                          className={cn(
                            "min-h-[44px] rounded-xl text-sm font-extrabold transition-colors",
                            active ? "bg-white text-ink shadow-soft-xs" : "text-ink-2 hover:text-ink",
                          )}
                        >
                          {kind === "bank" ? "Bank account" : "UPI ID"}
                        </button>
                      );
                    })}
                  </div>

                  {payoutMethodKind === "bank" ? (
                    <>
                      <Field
                        id="holder"
                        label="Account holder name"
                        error={holderError}
                        ok={holder.trim() && holderMatches ? "Matches your profile name" : null}
                      >
                        <Input id="holder" value={holder} maxLength={100} onChange={(event) => setHolder(cleanName(event.target.value))} autoComplete="off" />
                      </Field>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field id="account" label="Account number" error={accountError}>
                          <Input
                            id="account"
                            inputMode="numeric"
                            value={account}
                            onChange={(event) => setAccount(event.target.value.replace(/\D/g, "").slice(0, 18))}
                            autoComplete="off"
                          />
                        </Field>
                        <Field id="account2" label="Type it again" error={account2Error} ok={account2 && account2 === account && !accountError ? "Numbers match" : null}>
                          <Input
                            id="account2"
                            inputMode="numeric"
                            value={account2}
                            onChange={(event) => setAccount2(event.target.value.replace(/\D/g, "").slice(0, 18))}
                            autoComplete="off"
                          />
                        </Field>
                      </div>
                      <Field id="ifsc" label="IFSC code" error={ifscError} ok={IFSC_PATTERN.test(ifsc) ? "Looks right" : null}>
                        <Input
                          id="ifsc"
                          value={ifsc}
                          maxLength={11}
                          onChange={(event) => setIfsc(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 11))}
                          placeholder="SBIN0001234"
                          autoComplete="off"
                          className="font-mono tracking-[0.08em]"
                        />
                      </Field>
                    </>
                  ) : (
                    <Field id="upi-vpa" label="UPI ID" error={vpaError} ok={upiReady ? "Looks right" : null}>
                      <Input
                        id="upi-vpa"
                        value={vpa}
                        onChange={(event) => setVpa(event.target.value.trim())}
                        placeholder="yourname@okhdfcbank"
                        autoComplete="off"
                      />
                    </Field>
                  )}

                  {!isDemo() ? (
                    <div className="space-y-2 rounded-2xl bg-panel/60 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Label htmlFor="payout-otp" className="text-xs font-bold text-ink-2">
                          Email confirmation code to save payout details
                        </Label>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => sendOtp.mutate()}
                          disabled={sendOtp.isPending}
                        >
                          {sendOtp.isPending ? "Sending..." : codeSent ? "Resend code" : "Send code"}
                        </Button>
                      </div>
                      <Input
                        id="payout-otp"
                        inputMode="numeric"
                        maxLength={6}
                        value={payoutCode}
                        onChange={(event) => setPayoutCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                        placeholder="6-digit code"
                        className="font-mono tracking-[0.2em]"
                      />
                    </div>
                  ) : null}

                  <p className="flex items-start gap-2 text-[11.5px] font-medium text-ink-muted">
                    <Lock className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    We never store your raw account number or VPA. Only the verified tokenised reference and masked label are kept.
                  </p>
                  <div className="grid grid-cols-[auto_1fr] gap-2.5">
                    <Button variant="outline" size="lg" onClick={() => go(1)} aria-label="Back">
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button size="lg" disabled={!payoutReady} onClick={() => go(3)}>
                      Continue
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </motion.div>
              ) : (
                <motion.div key="review" {...slide} className="space-y-5">
                  <div>
                    <h2 className="text-lg font-extrabold tracking-[-0.025em]">Check and send</h2>
                    <p className="text-sm text-ink-2">Tap a section to change it.</p>
                  </div>
                  <ul className="space-y-2.5">
                    {[
                      { label: "Government ID", icon: UserRound, lines: [profileName, `+91 ${mobile}`, photoIdLabel, govIdFile ? "ID file attached" : ""], to: 0 },
                      { label: "PAN card", icon: IdCard, lines: [maskPan(pan), panPhoto ? "Card scan attached" : ""], to: 1 },
                      {
                        label: payoutMethodKind === "upi" ? "UPI ID" : "Bank account",
                        icon: Landmark,
                        lines: payoutMethodKind === "upi" ? [vpa.trim()] : [holder.trim(), maskAccount(account), ifsc],
                        to: 2,
                      },
                    ].map((row) => (
                      <li key={row.label}>
                        <button
                          type="button"
                          onClick={() => go(row.to)}
                          className="group flex w-full items-center gap-3.5 rounded-2xl bg-panel/60 p-3.5 text-left transition-colors hover:bg-panel focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-success-bg text-success-ink" aria-hidden="true">
                            <row.icon className="h-5 w-5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[13.5px] font-extrabold">{row.label}</span>
                            <span className="block truncate text-xs font-semibold text-ink-muted">{row.lines.filter(Boolean).join(" · ")}</span>
                          </span>
                          <Pencil className="h-4 w-4 shrink-0 text-ink-3 group-hover:text-primary" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <TickBox checked={agree} onChange={setAgree}>
                    These details are mine and accurate
                  </TickBox>
                  <div className="grid grid-cols-[auto_1fr] gap-2.5">
                    <Button variant="outline" size="lg" onClick={() => go(2)} aria-label="Back">
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button size="lg" disabled={!ready || submit.isPending} onClick={() => submit.mutate()}>
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      {submit.isPending ? "Sending..." : "Send for verification"}
                    </Button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.section>
        )}
      </CardGrid>
    </div>
  );
}
