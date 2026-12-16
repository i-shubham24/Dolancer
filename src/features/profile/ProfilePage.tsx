import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import QRCode from "qrcode";
import {
  Bell,
  Check,
  ChevronRight,
  ExternalLink,
  FolderPlus,
  Gift,
  LifeBuoy,
  Star,
  Shield,
  Smartphone,
  KeyRound,
  Trash2,
  Wallet,
} from "lucide-react";
import { api } from "@/lib/api-client";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { normalizeDoerLevel } from "@/api/adapters";
import { track } from "@/lib/analytics";
import { qk } from "@/lib/query-keys";
import { useAuth } from "@/providers/AuthProvider";
import { CARD, cardMotion } from "@/components/app/card-styles";
import { CardGrid, PageHeader } from "@/components/app/page";
import { LineTexture } from "@/components/app/LineTexture";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Label } from "@/components/ui/input";
import { useGateState, useProfile } from "@/features/dashboard/queries";
import {
  fetchNotificationPreferences,
  updateNotificationPreferences,
  useNotifications,
} from "@/features/notifications/api";
import { preloadRoute } from "@/lib/preload";
import { toUserError } from "@/lib/user-error";
import { enrollMfaTotp, verifyMfaChallenge, unenrollMfa, listMfaFactors, updateProfileBasics } from "@/features/auth/api";
import { useSetupSteps } from "@/features/home/steps";
import { profileBasicsSchema, safeHttpsUrlSchema, validateOrThrow } from "@/lib/validations";
import { cleanName, cleanPhone, cleanText } from "@/lib/input-safety";
import type { PortfolioItem } from "@/types/domain";

interface LevelApiDto {
  level?: number | string;
  averageRating?: number | null;
  ratingAvg?: number | null;
  ratingCount?: number;
  completedProjects?: number;
  projectsCompleted?: number;
  portfolio?: PortfolioItem[];
  recentRatings?: Array<{ id: string; category?: string; rating: number; comment?: string | null; ratedAt?: string }>;
}

/**
 * 3-tier PRD level ladder (`GET /api/v1/doer/level`): 1 -> 2 (10 & 4.0) -> 3 (30 & 4.0)
 */
async function fetchLevel(): Promise<{
  average: number | null;
  count: number;
  level: 1 | 2 | 3;
  portfolio: PortfolioItem[];
  recentRatings: Array<{ id: string; category?: string; rating: number; comment?: string | null; ratedAt?: string }>;
}> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => ({
      ...demo.rating,
      level: normalizeDoerLevel(demo.rating.level),
      portfolio: demo.portfolio,
      recentRatings: [],
    }));
  }

  const data = await api.get<LevelApiDto>("/doer/level");
  const rawAvg = data?.averageRating ?? data?.ratingAvg ?? null;
  const average = rawAvg == null ? null : Number(rawAvg);
  const count = Number(data?.completedProjects ?? data?.projectsCompleted ?? data?.ratingCount ?? 0);
  const numericLevel = normalizeDoerLevel(data?.level);
  if (numericLevel > 1) {
    track("level_up", { new_level: `L${numericLevel}`, projects_completed: count });
  }
  return {
    average: average !== null && Number.isFinite(average) ? average : null,
    count,
    level: numericLevel,
    portfolio: data?.portfolio ?? [],
    recentRatings: data?.recentRatings ?? [],
  };
}

async function addPortfolioItem(input: {
  title: string;
  category: string;
  url: string | null;
  description?: string;
}): Promise<PortfolioItem> {
  if (isDemo()) {
    const { demo, demoId, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      const item: PortfolioItem = {
        id: demoId("port"),
        title: input.title,
        category: input.category,
        url: input.url,
        description: input.description,
        createdAt: new Date().toISOString(),
      };
      demo.portfolio.unshift(item);
      return item;
    });
  }

  return api.post<PortfolioItem>("/doer/portfolio", input);
}

async function removePortfolioItem(id: string): Promise<void> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      demo.portfolio = demo.portfolio.filter((item) => item.id !== id);
    });
  }

  await api.delete(`/doer/portfolio/${encodeURIComponent(id)}`);
}

const L2_REVIEWS = 10;
const L3_REVIEWS = 30;
const TARGET_AVERAGE = 4.0;

function levelName(level: 1 | 2 | 3 | undefined): string {
  if (level === 3) return "Level 3";
  if (level === 2) return "Level 2";
  return "Level 1";
}

function levelProgress(data: { average: number | null; count: number; level: 1 | 2 | 3 } | undefined): number {
  if (!data) return 0;
  if (data.level === 3) return 100;
  const targetCount = data.level === 2 ? L3_REVIEWS : L2_REVIEWS;
  const byCount = Math.min(1, data.count / targetCount);
  const byAverage = data.average == null ? 0 : Math.min(1, data.average / TARGET_AVERAGE);
  return Math.round(Math.min(byCount, byAverage) * 100);
}

export function ProfilePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const profile = useProfile();
  const gate = useGateState();

  const level = useQuery({ queryKey: qk.rating(), queryFn: fetchLevel });

  const [fullName, setFullName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [portTitle, setPortTitle] = useState("");
  const [portCategory, setPortCategory] = useState("Writing & Content");
  const [portUrl, setPortUrl] = useState("");
  const [portDesc, setPortDesc] = useState("");

  const seeded = useRef(false);
  useEffect(() => {
    if (!profile.data || seeded.current) return;
    seeded.current = true;
    setFullName(profile.data.full_name ?? "");
    setWhatsapp(profile.data.whatsapp ?? "");
  }, [profile.data]);

  const nameLocked = Boolean(gate.data?.kycDone);

  const save = useMutation({
    mutationFn: () => {
      const parsed = validateOrThrow(profileBasicsSchema, {
        fullName: fullName.trim(),
        whatsapp: whatsapp.trim() || undefined,
      });
      return updateProfileBasics({ fullName: parsed.fullName, whatsapp: parsed.whatsapp || null });
    },
    onSuccess: () => {
      toast.success("Saved.");
      void queryClient.invalidateQueries({ queryKey: qk.profile() });
    },
    onError: (error: Error) => toast.error(toUserError(error, "Could not save profile.")),
  });

  const addPortfolio = useMutation({
    mutationFn: () => {
      const title = cleanText(portTitle, 120).trim();
      if (title.length < 3) throw new Error("Add a short title (at least 3 characters).");
      const trimmedUrl = portUrl.trim();
      if (trimmedUrl) {
        validateOrThrow(safeHttpsUrlSchema, trimmedUrl);
      }
      return addPortfolioItem({
        title,
        category: cleanText(portCategory, 60).trim() || "General",
        url: trimmedUrl || null,
        description: cleanText(portDesc, 400).trim() || undefined,
      });
    },
    onSuccess: () => {
      toast.success("Portfolio sample added.");
      setPortTitle("");
      setPortUrl("");
      setPortDesc("");
      void queryClient.invalidateQueries({ queryKey: qk.rating() });
    },
    onError: (error: Error) => toast.error(toUserError(error, "Could not add portfolio sample.")),
  });

  const deletePortfolio = useMutation({
    mutationFn: removePortfolioItem,
    onSuccess: () => {
      toast.success("Removed.");
      void queryClient.invalidateQueries({ queryKey: qk.rating() });
    },
    onError: (error: Error) => toast.error(toUserError(error, "Could not remove sample.")),
  });

  const name = profile.data?.full_name?.trim() || user?.email || "Your account";
  const initial = (profile.data?.full_name?.trim()?.[0] ?? user?.email?.[0] ?? "D").toUpperCase();
  const average = level.data?.average ?? null;
  const portfolioItems = level.data?.portfolio ?? [];

  const setupSteps = useSetupSteps();
  const setup = setupSteps.loading
    ? []
    : setupSteps.steps.map((step) => ({
        id: step.id,
        label: step.title,
        done: step.state === "done",
        to: step.href,
        icon: step.icon,
      }));
  const setupDone = setup.filter((step) => step.done).length;

  return (
    <div>
      <PageHeader title="Profile" sub="Your details, standing and portfolio." />

      <CardGrid className="lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <motion.section
          variants={cardMotion}
          className={cn(
            CARD,
            "relative isolate overflow-hidden bg-gradient-to-r from-[#0d3b66] via-[#092d52] to-[#061e38] p-6 text-white ring-0 lg:col-span-2",
          )}
        >
          <LineTexture className="pointer-events-none absolute inset-0 -z-10 h-full w-full text-white/[0.06]" />
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[var(--dl-card-yellow)] text-2xl font-black text-ink shadow-[0_8px_20px_-6px_rgba(0,0,0,0.35)]">
                {initial}
              </span>
              <div className="min-w-0">
                <h1 className="truncate text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-white">
                  {profile.isLoading ? "..." : name}
                </h1>
                <p className="mt-0.5 truncate text-sm font-medium text-white/75">
                  {user?.email}
                  {profile.data?.country ? ` · ${profile.data.country}` : ""}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-6 border-t border-white/10 pt-3 sm:border-t-0 sm:pt-0">
              <div>
                <p className="text-[11px] font-semibold text-white/60">Tier</p>
                <p className="text-base font-extrabold text-white">{level.isLoading ? "..." : levelName(level.data?.level)}</p>
              </div>
              <div className="h-7 w-px bg-white/15" />
              <div>
                <p className="text-[11px] font-semibold text-white/60">Rating</p>
                <p className="flex items-center gap-1 text-base font-extrabold text-white">
                  <Star className="h-3.5 w-3.5 fill-[var(--dl-card-yellow)] text-[var(--dl-card-yellow)]" />
                  {level.isLoading ? "..." : average != null ? average.toFixed(1) : "New"}
                </p>
              </div>
              <div className="h-7 w-px bg-white/15" />
              <div>
                <p className="text-[11px] font-semibold text-white/60">Completed</p>
                <p className="text-base font-extrabold text-white">{level.isLoading ? "..." : (level.data?.count ?? 0)}</p>
              </div>
            </div>
          </div>
        </motion.section>

        <Shortcuts />

        <motion.section variants={cardMotion} className={cn(CARD, "gap-4")} aria-labelledby="setup">
          <div className="flex items-center gap-4">
            <SetupRing done={setupDone} total={setup.length || 4} />
            <div>
              <h2 id="setup" className="text-[15px] font-extrabold tracking-[-0.02em]">Your setup</h2>
              <p className="text-xs font-semibold text-ink-muted">
                {gate.data?.unlocked ? "Verified and ready for offers." : "Complete verification and skills to receive offers."}
              </p>
            </div>
          </div>
          <ul className="space-y-2">
            {setup.map((step) => (
              <li key={step.id}>
                <Link
                  to={step.to}
                  className="group flex items-center gap-3 rounded-2xl bg-panel/60 px-3 py-2.5 transition-colors hover:bg-panel focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <span
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                      step.done ? "bg-success-bg text-success-ink" : "bg-warning-bg text-warning-ink",
                    )}
                    aria-hidden="true"
                  >
                    {step.done ? <Check className="h-4 w-4" /> : <step.icon className="h-4 w-4" />}
                  </span>
                  <span className="flex-1 text-[13.5px] font-bold">{step.label}</span>
                  <span className={cn("text-xs font-bold", step.done ? "text-success-ink" : "text-warning-ink")}>
                    {step.done ? "Done" : "To do"}
                  </span>
                  <ChevronRight className="h-4 w-4 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </motion.section>

        {/* Standing and 3-tier PRD ladder: L1 -> L2 (10 & 4.0) -> L3 (30 & 4.0) */}
        <motion.section variants={cardMotion} className={cn(CARD, "gap-4")} aria-labelledby="standing">
          <div className="flex items-center justify-between">
            <h2 id="standing" className="text-[15px] font-extrabold tracking-[-0.02em]">Standing &amp; level</h2>
            <span className="text-xs font-bold text-primary">{levelName(level.data?.level)}</span>
          </div>

          <div className="space-y-4 pt-1">
            <div className="flex items-center gap-4">
              <div
                className={cn(
                  "flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-panel font-black text-ink shadow-xs",
                  average != null ? "text-2xl" : "text-sm",
                )}
              >
                {average != null ? average.toFixed(1) : "New"}
              </div>
              <div>
                <Stars value={average} />
                <p className="mt-1 text-xs font-semibold text-ink-muted">
                  {(level.data?.count ?? 0) > 0
                    ? `${level.data?.count} completed project${level.data?.count === 1 ? "" : "s"}`
                    : "No ratings yet. They appear after clients or supervisors close finished work."}
                </p>
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-line-subtle bg-panel/40 p-4">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className={level.data?.level === 1 || !level.data?.level ? "font-black text-primary" : "text-ink-muted"}>Level 1</span>
                <span className={level.data?.level === 2 ? "font-black text-primary" : "text-ink-muted"}>Level 2 (10 · 4.0)</span>
                <span className={level.data?.level === 3 ? "font-black text-primary" : "text-ink-muted"}>Level 3 (30 · 4.0)</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-line-subtle">
                <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${levelProgress(level.data)}%` }} />
              </div>
              <p className="text-[11px] font-semibold text-ink-muted">
                {level.data?.level === 3
                  ? "Level 3 gives priority access to high-tier direct offers."
                  : level.data?.level === 2
                    ? `Level 3 needs ${L3_REVIEWS} completed projects averaging ${TARGET_AVERAGE.toFixed(1)} or more. You have ${level.data?.count ?? 0}${average != null ? ` at ${average.toFixed(1)}` : ""}.`
                    : `Level 2 needs ${L2_REVIEWS} completed projects averaging ${TARGET_AVERAGE.toFixed(1)} or more. You have ${level.data?.count ?? 0}${average != null ? ` at ${average.toFixed(1)}` : ""}.`}
              </p>
            </div>
            {(level.data?.recentRatings?.length ?? 0) > 0 ? (
              <ul className="space-y-2 border-t border-line-subtle pt-3">
                {level.data?.recentRatings.slice(0, 4).map((item) => (
                  <li key={item.id} className="rounded-xl bg-panel/60 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between font-bold text-ink">
                      <span>{item.category ?? "Completed project"}</span>
                      <span>{item.rating.toFixed(1)} / 5</span>
                    </div>
                    {item.comment ? <p className="mt-1 text-ink-2">{item.comment}</p> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </motion.section>

        <motion.section variants={cardMotion} className={cn(CARD, "gap-4 lg:col-span-2")} aria-labelledby="portfolio">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-info-bg text-primary">
                <FolderPlus className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 id="portfolio" className="text-[15px] font-extrabold tracking-[-0.02em]">Portfolio samples</h2>
                <p className="text-xs text-ink-muted">Add past work links so supervisors see your strengths before sending offers.</p>
              </div>
            </div>
          </div>

          {portfolioItems.length > 0 ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {portfolioItems.map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-3 rounded-2xl bg-panel/60 p-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold">{item.title}</p>
                    <p className="text-xs font-semibold text-ink-muted">{item.category}</p>
                    {item.description ? <p className="mt-1 text-xs text-ink-2 line-clamp-2">{item.description}</p> : null}
                    {item.url ? (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                      >
                        View sample
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${item.title}`}
                    disabled={deletePortfolio.isPending}
                    onClick={() => deletePortfolio.mutate(item.id)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-danger-bg hover:text-danger-ink"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="grid gap-3 rounded-2xl border border-line-subtle bg-panel/30 p-4 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="portTitle" className="text-xs text-ink-2">Sample title</Label>
              <Input
                id="portTitle"
                value={portTitle}
                maxLength={120}
                onChange={(e) => setPortTitle(cleanText(e.target.value, 120))}
                placeholder="e.g. Fintech product launch guide"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="portCategory" className="text-xs text-ink-2">Discipline</Label>
              <Input
                id="portCategory"
                value={portCategory}
                maxLength={60}
                onChange={(e) => setPortCategory(cleanText(e.target.value, 60))}
                placeholder="Writing & Content"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="portUrl" className="text-xs text-ink-2">Public HTTPS link</Label>
              <Input
                id="portUrl"
                type="url"
                value={portUrl}
                maxLength={2048}
                onChange={(e) => setPortUrl(cleanText(e.target.value, 2048))}
                placeholder="https://..."
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="portDesc" className="text-xs text-ink-2">Short note (optional)</Label>
              <Textarea
                id="portDesc"
                rows={1}
                value={portDesc}
                maxLength={400}
                onChange={(e) => setPortDesc(cleanText(e.target.value, 400))}
                placeholder="What problem it solved and your role..."
              />
            </div>
            <div className="flex items-end">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={portTitle.trim().length < 3 || addPortfolio.isPending}
                onClick={() => addPortfolio.mutate()}
              >
                {addPortfolio.isPending ? "Adding..." : "Add sample"}
              </Button>
            </div>
          </div>
        </motion.section>

        <motion.section variants={cardMotion} className={cn(CARD, "gap-4 lg:col-span-2")} aria-labelledby="details">
          <h2 id="details" className="text-[15px] font-extrabold tracking-[-0.02em]">Your details</h2>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="fullName" className="text-xs text-ink-2">Full name</Label>
              <Input
                id="fullName"
                value={fullName}
                maxLength={100}
                onChange={(event) => setFullName(cleanName(event.target.value))}
                autoComplete="name"
                disabled={nameLocked}
                readOnly={nameLocked}
                aria-describedby={nameLocked ? "name-locked" : undefined}
              />
              {nameLocked ? (
                <p id="name-locked" className="text-[11.5px] font-semibold text-ink-muted">
                  Matches your PAN. Ask Support to change it.
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="whatsapp" className="text-xs text-ink-2">WhatsApp number</Label>
              <Input
                id="whatsapp"
                type="tel"
                value={whatsapp}
                maxLength={20}
                onChange={(event) => setWhatsapp(cleanPhone(event.target.value))}
                autoComplete="tel"
                placeholder="+91 00000 00000"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="country" className="text-xs text-ink-2">Country</Label>
              <Input id="country" value={profile.data?.country ?? ""} disabled readOnly />
            </div>
          </div>
          <p className="text-xs font-medium text-ink-muted">
            WhatsApp is only used to reach you about work. Country is set once at sign up; ask Support to change it.
          </p>
          <Button className="w-full sm:w-auto sm:self-end" disabled={save.isPending || !fullName.trim()} onClick={() => save.mutate()}>
            {save.isPending ? "Saving..." : "Save changes"}
          </Button>
        </motion.section>

        <NotificationPreferencesCard />

        {(isDemo() || import.meta.env.VITE_ENABLE_2FA === "true") ? <MfaSecurityCard /> : null}
      </CardGrid>
    </div>
  );
}

function NotificationPreferencesCard() {
  const queryClient = useQueryClient();
  const prefs = useQuery({
    queryKey: ["notifications", "preferences"],
    queryFn: fetchNotificationPreferences,
  });

  const update = useMutation({
    mutationFn: updateNotificationPreferences,
    onSuccess: (next) => {
      queryClient.setQueryData(["notifications", "preferences"], next);
      toast.success("Notification preferences updated.");
    },
    onError: (err: Error) => toast.error(toUserError(err, "Could not update notification preferences.")),
  });

  const emailEnabled = prefs.data?.emailEnabled ?? true;
  const pushEnabled = prefs.data?.pushEnabled ?? false;

  return (
    <motion.section variants={cardMotion} className={cn(CARD, "gap-4 lg:col-span-2")} aria-labelledby="notif-prefs">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-info-bg text-primary">
          <Bell className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h2 id="notif-prefs" className="text-[15px] font-extrabold tracking-[-0.02em]">
            Notification preferences
          </h2>
          <p className="text-xs text-ink-muted">
            In-app alerts stay on for active work, offers and payouts. Choose optional email and browser alerts below.
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-2xl bg-panel/60 px-4 py-3">
          <div>
            <p className="text-sm font-bold text-ink">Email notifications</p>
            <p className="text-xs text-ink-muted">New offers, revisions and payout confirmations.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Email notifications"
            aria-checked={emailEnabled}
            disabled={prefs.isLoading || update.isPending}
            onClick={() => update.mutate({ emailEnabled: !emailEnabled, pushEnabled })}
            className={cn(
              "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50",
              emailEnabled ? "bg-primary" : "bg-line-subtle",
            )}
          >
            <span
              className={cn(
                "block h-6 w-6 rounded-full bg-white shadow-sm transition-transform",
                emailEnabled ? "translate-x-5" : "translate-x-0",
              )}
            />
          </button>
        </div>

        <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-2xl bg-panel/60 px-4 py-3">
          <div>
            <p className="text-sm font-bold text-ink">Push alerts</p>
            <p className="text-xs text-ink-muted">Time-sensitive offer and message alerts.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Push alerts"
            aria-checked={pushEnabled}
            disabled={prefs.isLoading || update.isPending}
            onClick={() => update.mutate({ emailEnabled, pushEnabled: !pushEnabled })}
            className={cn(
              "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50",
              pushEnabled ? "bg-primary" : "bg-line-subtle",
            )}
          >
            <span
              className={cn(
                "block h-6 w-6 rounded-full bg-white shadow-sm transition-transform",
                pushEnabled ? "translate-x-5" : "translate-x-0",
              )}
            />
          </button>
        </div>
      </div>
    </motion.section>
  );
}

function MfaSecurityCard() {
  const queryClient = useQueryClient();
  const [enrollData, setEnrollData] = useState<{
    id: string;
    totp: { qr_code: string; secret: string; uri: string };
  } | null>(null);
  const [verificationCode, setVerificationCode] = useState("");
  const [copiedSecret, setCopiedSecret] = useState(false);

  const mfaFactors = useQuery({
    queryKey: qk.mfa(),
    queryFn: listMfaFactors,
  });

  const enrolledFactor = mfaFactors.data?.find(
    (factor) => factor.status === "verified" || factor.status === "active",
  );

  const enrollMutation = useMutation({
    mutationFn: enrollMfaTotp,
    onSuccess: (data) => {
      setEnrollData(data);
      setVerificationCode("");
    },
    onError: (err: Error) => toast.error(toUserError(err, "Could not start 2FA setup.")),
  });

  const verifyMutation = useMutation({
    mutationFn: async () => {
      if (!enrollData) throw new Error("No enrollment in progress.");
      const cleaned = verificationCode.trim().replace(/\s+/g, "");
      if (cleaned.length !== 6) throw new Error("Please enter the 6-digit code.");
      await verifyMfaChallenge(enrollData.id, cleaned);
    },
    onSuccess: () => {
      toast.success("Two-factor authentication enabled successfully!");
      setEnrollData(null);
      setVerificationCode("");
      void queryClient.invalidateQueries({ queryKey: qk.mfa() });
    },
    onError: (err: Error) => toast.error(toUserError(err, "Invalid verification code.")),
  });

  const unenrollMutation = useMutation({
    mutationFn: async (factorId: string) => {
      await unenrollMfa(factorId);
    },
    onSuccess: () => {
      toast.success("Two-factor authentication disabled.");
      void queryClient.invalidateQueries({ queryKey: qk.mfa() });
    },
    onError: (err: Error) => toast.error(toUserError(err, "Could not disable 2FA.")),
  });

  function copySecret() {
    if (!enrollData?.totp.secret) return;
    navigator.clipboard.writeText(enrollData.totp.secret);
    setCopiedSecret(true);
    toast.success("Secret key copied to clipboard.");
    setTimeout(() => setCopiedSecret(false), 2000);
  }

  return (
    <motion.section variants={cardMotion} className={cn(CARD, "gap-4 lg:col-span-2")} aria-labelledby="security">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Shield className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 id="security" className="text-[15px] font-extrabold tracking-[-0.02em]">
              Two-factor authentication (MFA)
            </h2>
            <p className="text-xs text-ink-muted">
              Add an extra layer of protection using Google Authenticator, Authy, or 1Password.
            </p>
          </div>
        </div>
        {enrolledFactor ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-success-bg px-3 py-1 text-xs font-bold text-success-ink">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            Active
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-bg px-3 py-1 text-xs font-bold text-warning-ink">
            Not configured
          </span>
        )}
      </div>

      {enrolledFactor ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line-subtle bg-panel/50 p-4">
          <div className="flex items-center gap-3">
            <Smartphone className="h-5 w-5 text-ink-2" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-ink">Authenticator App (TOTP)</p>
              <p className="text-xs text-ink-muted">Asked for each time you sign in.</p>
            </div>
          </div>
          <Button
            variant="outline"
            className="text-danger-ink border-danger-ink/30 hover:bg-danger-bg"
            disabled={unenrollMutation.isPending}
            onClick={() => unenrollMutation.mutate(enrolledFactor.id)}
          >
            {unenrollMutation.isPending ? "Disabling..." : "Disable 2FA"}
          </Button>
        </div>
      ) : enrollData ? (
        <div className="space-y-4 rounded-2xl border border-primary/20 bg-primary/5 p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-ink">Set up Authenticator App</h3>
              <p className="mt-0.5 text-xs text-ink-muted">
                Scan the QR code in your authenticator app, or enter the secret key manually.
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setEnrollData(null);
              }}
            >
              Cancel
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <AuthenticatorQrView qrCode={enrollData.totp.qr_code} uri={enrollData.totp.uri} />
            <div className="min-w-0 flex-1 space-y-2">
              <Label className="text-xs font-bold text-ink-2">Secret key (manual entry):</Label>
              <div className="flex items-center gap-2">
                <code className="rounded-xl border border-line-subtle bg-panel px-3 py-1.5 font-mono text-xs font-bold text-ink select-all">
                  {enrollData.totp.secret}
                </code>
                <Button variant="outline" size="sm" onClick={copySecret}>
                  {copiedSecret ? "Copied!" : "Copy"}
                </Button>
              </div>
            </div>
          </div>

          <div className="pt-2">
            <Label htmlFor="mfaCode" className="text-xs font-bold text-ink-2">
              Enter 6-digit verification code from your authenticator:
            </Label>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <Input
                id="mfaCode"
                value={verificationCode}
                onChange={(e) => setVerificationCode(e.target.value)}
                maxLength={6}
                placeholder="123456"
                className="max-w-[180px] font-mono tracking-widest text-center font-bold"
              />
              <Button
                disabled={verificationCode.trim().length !== 6 || verifyMutation.isPending}
                onClick={() => verifyMutation.mutate()}
              >
                {verifyMutation.isPending ? "Verifying..." : "Verify & Activate"}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <p className="max-w-md text-xs text-ink-muted">
            Protects your earnings, personal details, and assigned projects by requiring a 6-digit code from your phone whenever you log in.
          </p>
          <Button
            variant="outline"
            disabled={enrollMutation.isPending}
            onClick={() => enrollMutation.mutate()}
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            {enrollMutation.isPending ? "Starting..." : "Configure 2FA"}
          </Button>
        </div>
      )}
    </motion.section>
  );
}

/** How many setup steps are done, as a ring. */
function SetupRing({ done, total }: { done: number; total: number }) {
  const reduceMotion = useReducedMotion();
  const radius = 24;
  return (
    <span className="relative flex h-16 w-16 shrink-0 items-center justify-center" role="img" aria-label={`${done} of ${total} setup steps done`}>
      <svg viewBox="0 0 60 60" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="30" cy="30" r={radius} fill="none" stroke="var(--color-panel)" strokeWidth="7" />
        {done > 0 ? (
          <motion.circle
            cx="30"
            cy="30"
            r={radius}
            fill="none"
            stroke={done === total ? "var(--color-success-dot)" : "var(--color-primary)"}
            strokeWidth="7"
            strokeLinecap="round"
            initial={reduceMotion ? false : { pathLength: 0 }}
            animate={{ pathLength: done / total }}
            transition={{ duration: 1, delay: 0.35, ease: [0.16, 1, 0.3, 1] }}
          />
        ) : null}
      </svg>
      <span className="text-sm font-extrabold">
        {done}/{total}
      </span>
    </span>
  );
}

/** Five stars, filled to the average rating. */
function Stars({ value }: { value: number | null }) {
  return (
    <div className="flex items-center gap-1" role="img" aria-label={value != null ? `Rated ${value.toFixed(1)} out of 5` : "Not rated yet"}>
      {Array.from({ length: 5 }, (_, index) => {
        const fill = value == null ? 0 : Math.max(0, Math.min(1, value - index));
        return (
          <span key={index} className="relative h-6 w-6" aria-hidden="true">
            <Star className="absolute inset-0 h-6 w-6 text-line-subtle" />
            <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
              <Star className="h-6 w-6 fill-[var(--dl-card-yellow)] text-[#e0b100]" />
            </span>
          </span>
        );
      })}
    </div>
  );
}

const SHORTCUTS = [
  { to: "/dashboard?view=earnings", label: "Earnings", sub: "Payouts and tax", icon: Wallet, tone: "bg-success-bg text-success-ink" },
  { to: "/notifications", label: "Alerts", sub: "Updates on your work", icon: Bell, tone: "bg-info-bg text-primary" },
  { to: "/refer", label: "Refer and earn", sub: "Invite friends", icon: Gift, tone: "bg-violet-light text-violet" },
  { to: "/tickets", label: "Support", sub: "Ask us anything", icon: LifeBuoy, tone: "bg-warning-bg text-warning-ink" },
];

/** The account pages that live under the profile rather than in the sidebar. */
function Shortcuts() {
  const notifications = useNotifications();
  const unread = (notifications.data ?? []).filter((item) => !item.readAt).length;
  return (
    <motion.nav variants={cardMotion} aria-label="Account shortcuts" className="grid grid-cols-1 gap-3 min-[440px]:grid-cols-2 lg:col-span-2 lg:grid-cols-4">
      {SHORTCUTS.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          onMouseEnter={() => preloadRoute(item.to)}
          className={cn(
            CARD,
            "group flex-row items-center gap-3 p-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:p-4",
          )}
        >
          <span className={cn("relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-105", item.tone)} aria-hidden="true">
            <item.icon className="h-5 w-5" />
            {item.to === "/notifications" && unread > 0 ? (
              <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10.5px] font-extrabold text-white ring-2 ring-white">
                {unread}
              </span>
            ) : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-extrabold tracking-[-0.01em]">{item.label}</span>
            <span className="block truncate text-xs font-semibold text-ink-muted">
              {item.to === "/notifications" && unread > 0 ? `${unread} unread` : item.sub}
            </span>
          </span>
          <ChevronRight className="hidden h-4 w-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 sm:block" aria-hidden="true" />
        </Link>
      ))}
    </motion.nav>
  );
}

/** Crisp Authenticator QR Code renderer with fallback on-the-fly generation from URI */
function AuthenticatorQrView({ qrCode, uri }: { qrCode?: string; uri?: string }) {
  const [dataUrl, setDataUrl] = useState<string | null>(
    qrCode && qrCode.startsWith("data:image/") ? qrCode : null,
  );

  useEffect(() => {
    if (dataUrl) return;
    if (uri) {
      void QRCode.toDataURL(uri, {
        margin: 1,
        width: 256,
        color: { dark: "#0a1e3b", light: "#ffffff" },
      })
        .then(setDataUrl)
        .catch(() => {});
    }
  }, [uri, dataUrl]);

  return (
    <div className="relative flex h-36 w-36 shrink-0 items-center justify-center rounded-2xl border border-line-subtle bg-white p-2.5 shadow-xs">
      {dataUrl ? (
        <img
          src={dataUrl}
          alt="Authenticator setup QR code"
          className="h-full w-full rounded-xl object-contain"
        />
      ) : (
        <div className="flex flex-col items-center justify-center text-center text-xs text-ink-muted">
          <Smartphone className="mb-1 h-5 w-5 text-ink-3 animate-pulse" />
          <span>Generating QR...</span>
        </div>
      )}
    </div>
  );
}
