import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CalendarClock, ChevronDown, Hourglass, Info, Lock, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CategoryTile } from "@/components/app/ui";
import { LineTexture } from "@/components/app/LineTexture";
import { cn } from "@/lib/cn";
import { formatPaise } from "@/lib/paise";
import { relativeDeadline } from "@/lib/datetime";
import { taskTitle } from "@/lib/task-title";
import { formatDayShort, formatTime } from "@/features/calendar/dates";
import type { PoolOffer } from "@/types/domain";
import { type DeclineReasonCode } from "./api";
import { useClaimProject, useDeclineOffer } from "./queries";

const DECLINE_REASONS: Array<{ code: DeclineReasonCode; label: string }> = [
  { code: "not_my_area", label: "Not my area" },
  { code: "schedule_full", label: "Schedule is full" },
  { code: "payout_low", label: "Payout too low" },
  { code: "deadline_tight", label: "Deadline too tight" },
  { code: "other", label: "Other" },
];

/** The brief without its headline, which is already the drawer's title. */
function briefParagraphs(brief: string | null): string[] {
  const lines = brief?.trim().split("\n") ?? [];
  return lines
    .slice(1)
    .join("\n")
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * One offer, sliding in from the right. Accepting is a two-step decision, because
 * it is a commitment to a deadline and uses one of the three slots.
 */
export function ClaimDrawer({
  offer,
  open,
  onOpenChange,
  blockedReason,
}: {
  offer: PoolOffer | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  blockedReason: string | null;
}) {
  const reduceMotion = useReducedMotion();
  const [confirming, setConfirming] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reasonCode, setReasonCode] = useState<DeclineReasonCode | undefined>(undefined);
  const [briefOpen, setBriefOpen] = useState(false);
  const accept = useClaimProject();
  const decline = useDeclineOffer();
  // Keep the last offer on screen while the drawer slides away.
  const last = useRef<PoolOffer | null>(null);
  if (offer) last.current = offer;
  const shown = offer ?? last.current;

  function close() {
    setConfirming(false);
    setDeclining(false);
    setReasonCode(undefined);
    setBriefOpen(false);
    onOpenChange(false);
  }

  async function handleAccept() {
    if (!shown) return;
    try {
      const result = await accept.mutateAsync({
        id: shown.id,
        listingId: shown.listingId ?? shown.id,
        offerId: shown.offerId,
        source: shown.source,
        termsVersion: shown.termsVersion,
      });
      if (result.ok || result.kind === "rejected") close();
    } catch {
      // The mutation's own error handler has already told the doer; keep the drawer open.
    }
  }

  async function handleDecline() {
    if (!shown?.offerId) return;
    try {
      const result = await decline.mutateAsync({ offerId: shown.offerId, reasonCode });
      if (result.ok || result.kind === "rejected") close();
    } catch {
      // The mutation's own error handler has already told the doer; keep the drawer open.
    }
  }

  const due = shown?.deliveryAt ? new Date(shown.deliveryAt) : null;
  const paragraphs = briefParagraphs(shown?.brief ?? null);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <AnimatePresence>
        {open && shown ? (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-ink/25 backdrop-blur-[3px]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
              />
            </Dialog.Overlay>
            <Dialog.Content asChild forceMount aria-describedby={undefined}>
              <motion.aside
                className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[440px] flex-col bg-white shadow-[-24px_0_60px_-30px_rgba(11,31,58,0.5)] focus:outline-none sm:inset-y-3 sm:right-3 sm:rounded-[24px]"
                initial={reduceMotion ? { opacity: 0 } : { x: "105%" }}
                animate={reduceMotion ? { opacity: 1 } : { x: 0 }}
                exit={reduceMotion ? { opacity: 0 } : { x: "105%" }}
                transition={{ type: "spring", stiffness: 320, damping: 34 }}
              >
                <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex items-center gap-2.5">
                      <CategoryTile category={shown.category} />
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-ink-muted">
                          {shown.subCategory ? `${shown.category} · ${shown.subCategory}` : shown.category}
                        </span>
                        {shown.supervisorFirstName ? (
                          <span className="block text-[11px] font-semibold text-ink-3">
                            Supervisor: {shown.supervisorFirstName}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <Dialog.Close
                      aria-label="Close"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-panel hover:text-ink focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </Dialog.Close>
                  </div>

                  <Dialog.Title className="mt-4 text-xl font-extrabold leading-tight tracking-[-0.03em]">{taskTitle(shown)}</Dialog.Title>

                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.12, duration: 0.35 }}
                    className="relative isolate mt-5 overflow-hidden rounded-2xl bg-gradient-to-br from-primary to-primary-hover p-5 text-white"
                  >
                    <LineTexture className="pointer-events-none absolute inset-0 -z-10 h-full w-full text-white/[0.1]" />
                    <p className="text-xs font-bold text-white/80">You earn</p>
                    <p className="mt-1 text-[38px] font-extrabold leading-none tracking-[-0.04em] tabular-nums">{formatPaise(shown.payoutPaise)}</p>
                    <p className="mt-1.5 text-xs font-semibold text-white/85">Fixed payout, Section 194J TDS (10% over ₹50,000 in a financial year) credited to PAN</p>
                    {shown.attachments && shown.attachments.length > 0 ? (
                      <div className="mt-4 space-y-1.5">
                        <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">Attachments</p>
                        <ul className="space-y-1">
                          {shown.attachments.map((att) => (
                            <li key={att.id} className="rounded-lg bg-panel/60 px-3 py-1.5 text-xs font-semibold text-ink-2">
                              {att.fileName}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </motion.div>

                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.18, duration: 0.35 }}
                    className="mt-3 flex items-center gap-3 rounded-2xl bg-panel/60 p-3"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-info-bg text-primary" aria-hidden="true">
                      <CalendarClock className="h-[18px] w-[18px]" />
                    </span>
                    <div>
                      <p className="text-[11px] font-bold text-ink-muted">Due</p>
                      <p className="text-[15px] font-extrabold">{due ? `${formatDayShort(due)}, ${formatTime(due)}` : "Not set"}</p>
                    </div>
                    <span className="ml-auto rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-ink-2">{relativeDeadline(shown.deliveryAt)}</span>
                    {shown.attachments && shown.attachments.length > 0 ? (
                      <div className="mt-4 space-y-1.5">
                        <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">Attachments</p>
                        <ul className="space-y-1">
                          {shown.attachments.map((att) => (
                            <li key={att.id} className="rounded-lg bg-panel/60 px-3 py-1.5 text-xs font-semibold text-ink-2">
                              {att.fileName}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </motion.div>

                  {shown.offerExpiresAt ? (
                    <p className="mt-3 flex items-center gap-2 text-xs font-bold text-warning-ink">
                      <Hourglass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Offer ends {relativeDeadline(shown.offerExpiresAt) === "Overdue" ? "now" : `in ${relativeDeadline(shown.offerExpiresAt).replace(/ left$/, "")}`}. After that it goes to someone else.
                    </p>
                  ) : shown.source === "open_pool" ? (
                    <p className="mt-3 text-xs font-semibold text-ink-muted">Open to every matching expert. The first to accept gets it.</p>
                  ) : null}

                  {shown.scopeNote ? (
                    <div className="mt-5 rounded-2xl bg-panel/60 p-4">
                      <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">Your part</p>
                      <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{shown.scopeNote}</p>
                    </div>
                  ) : null}

                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.24, duration: 0.35 }}
                    className="mt-5"
                  >
                    <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">The brief</p>
                    {paragraphs.length === 0 ? (
                      <p className="mt-1.5 text-sm text-ink-2">Your supervisor shares the detail once you accept.</p>
                    ) : (
                      <>
                        <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{paragraphs[0]}</p>
                        {briefOpen
                          ? paragraphs.slice(1).map((part, index) => (
                              <p key={index} className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">
                                {part}
                              </p>
                            ))
                          : null}
                        {paragraphs.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => setBriefOpen((value) => !value)}
                            aria-expanded={briefOpen}
                            className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary"
                          >
                            {briefOpen ? "Show less" : "Read the full brief"}
                            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", briefOpen && "rotate-180")} aria-hidden="true" />
                          </button>
                        ) : null}
                      </>
                    )}
                    {shown.attachments && shown.attachments.length > 0 ? (
                      <div className="mt-4 space-y-1.5">
                        <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">Attachments</p>
                        <ul className="space-y-1">
                          {shown.attachments.map((att) => (
                            <li key={att.id} className="rounded-lg bg-panel/60 px-3 py-1.5 text-xs font-semibold text-ink-2">
                              {att.fileName}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </motion.div>

                  <p className="mt-5 flex items-center gap-2 text-xs font-semibold text-ink-muted">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-success-ink" aria-hidden="true" />
                    The client never sees your name or contact details.
                  </p>
                </div>

                <div className="space-y-2.5 border-t border-line-subtle p-5 sm:px-6">
                  {blockedReason ? (
                    <p className="flex items-start gap-2 rounded-xl bg-warning-bg px-3 py-2.5 text-xs font-bold text-warning-ink">
                      <Lock className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {blockedReason}
                    </p>
                  ) : confirming ? (
                    <>
                      <p className="flex items-start gap-2 rounded-xl bg-info-bg px-3 py-2.5 text-xs font-bold text-info-ink">
                        <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        You agree to deliver by {due ? `${formatDayShort(due)}, ${formatTime(due)}` : "the agreed date"}, keep all details confidential, and assign all intellectual property rights in the work from creation to Assign Experts Private Limited.
                      </p>
                      <div className="grid grid-cols-2 gap-2.5">
                        <Button variant="outline" onClick={() => setConfirming(false)} disabled={accept.isPending}>
                          Back
                        </Button>
                        <Button onClick={() => void handleAccept()} disabled={accept.isPending}>
                          {accept.isPending ? "Accepting..." : "Accept task"}
                        </Button>
                      </div>
                    </>
                  ) : declining ? (
                    <>
                      <p className="text-xs font-bold text-ink-2">
                        Why not? <span className="font-semibold text-ink-muted">Optional, only your supervisor sees it.</span>
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {DECLINE_REASONS.map((opt) => (
                          <button
                            key={opt.code}
                            type="button"
                            onClick={() => setReasonCode(reasonCode === opt.code ? undefined : opt.code)}
                            className={cn(
                              "min-h-[36px] rounded-full border px-3 py-1 text-xs font-bold transition",
                              reasonCode === opt.code
                                ? "border-primary bg-accent-soft text-primary-ink"
                                : "border-border-subtle bg-card text-ink-2 hover:bg-panel",
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <Button variant="outline" onClick={() => setDeclining(false)} disabled={decline.isPending}>
                          Back
                        </Button>
                        <Button variant="outline" onClick={() => void handleDecline()} disabled={decline.isPending}>
                          {decline.isPending ? "Declining..." : "Decline offer"}
                        </Button>
                      </div>
                    </>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5">
                      {shown.offerId ? (
                        <Button variant="outline" onClick={() => setDeclining(true)}>
                          Decline
                        </Button>
                      ) : (
                        <Button variant="outline" onClick={close}>
                          Not now
                        </Button>
                      )}
                      <Button onClick={() => setConfirming(true)}>Accept offer</Button>
                    </div>
                  )}
                </div>
              </motion.aside>
            </Dialog.Content>
          </Dialog.Portal>
        ) : null}
      </AnimatePresence>
    </Dialog.Root>
  );
}
