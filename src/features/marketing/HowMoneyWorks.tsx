import { motion, useReducedMotion } from "framer-motion";
import { ShieldCheck, Layers, Scale, IndianRupee } from "lucide-react";
import { StitchBadge } from "@/components/stitch/StitchPrimitives";
import { CurvedSectionDivider } from "@/components/stitch/CurvedSectionDivider";

const SPLIT_PARTS = [
  {
    pct: "33%",
    title: "Doer pool",
    body: "Shared by the expert or experts assigned to deliver the project. Your exact fixed INR payout is agreed before you accept.",
    cardClass: "bg-[color-mix(in_srgb,var(--dl-card-mint)_65%,var(--color-surface))] border-emerald-200/80",
    badgeClass: "bg-emerald-700 text-white",
  },
  {
    pct: "33%",
    title: "Supervisor",
    body: "Covers project scoping, brief redaction, workspace setup, quality checks, client communication, and delivery.",
    cardClass: "bg-[color-mix(in_srgb,var(--dl-card-lilac)_65%,var(--color-surface))] border-indigo-200/80",
    badgeClass: "bg-[#0a65c0] text-white",
  },
  {
    pct: "34%",
    title: "Assign Experts (platform)",
    body: "Covers finding and winning clients, quoting and quality operations, payment processing, refunds when work falls short, and payouts when you deliver to brief.",
    cardClass: "bg-[color-mix(in_srgb,var(--dl-card-yellow)_65%,var(--color-surface))] border-amber-200/80",
    badgeClass: "bg-slate-900 text-white",
  },
];

const POINTS = [
  {
    icon: IndianRupee,
    title: "Fixed INR pay, agreed upfront",
    body: "Every offer states your exact payout in INR before tax. There is no category rate card and no surprise fee cut after you finish.",
  },
  {
    icon: Scale,
    title: "Better than agency or bidding margins",
    body: "Traditional agencies routinely keep 50 to 70 percent. Open marketplaces charge fees while leaving you to pitch unpaid and chase invoices.",
  },
  {
    icon: ShieldCheck,
    title: "Paid on approval or after 14 days",
    body: "Payouts release to your registered Indian bank account or UPI within 24 hours of client approval, or after 14 days if the client does not reply after delivery.",
  },
];

export function HowMoneyWorks({ nextFill = "fill-white" }: { nextFill?: string }) {
  const reduceMotion = useReducedMotion();

  return (
    <section
      id="how-money-works"
      aria-labelledby="how-money-works-heading"
      className="relative bg-[#f0f5fc] pt-6 sm:pt-10 pb-24 sm:pb-28 lg:pb-32 overflow-hidden scroll-mt-20"
    >
      <div className="fresh-container relative z-10">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <StitchBadge tone="neutral">How the money works</StitchBadge>
          <h2
            id="how-money-works-heading"
            className="mt-4 text-3xl sm:text-5xl font-extrabold text-ink tracking-[-0.04em] font-display"
          >
            Where every rupee{" "}
            <span className="fresh-underline fresh-underline-yellow">actually goes.</span>
          </h2>
          <p className="mt-4 text-base sm:text-lg text-ink-2 font-medium">
            Nothing is hidden behind marketplace fees or vague rates. Every project quote follows one open split.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 max-w-5xl mx-auto">
          {SPLIT_PARTS.map((item, idx) => (
            <motion.div
              key={item.title}
              initial={reduceMotion ? false : { opacity: 0, y: 16 }}
              whileInView={reduceMotion ? undefined : { opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ duration: 0.4, delay: idx * 0.06, ease: [0.16, 1, 0.3, 1] }}
              className={`rounded-[2rem] border p-7 shadow-soft-xs ${item.cardClass}`}
            >
              <span className={`inline-flex items-center rounded-full px-3.5 py-1 text-lg font-extrabold tracking-tight tabular-nums ${item.badgeClass}`}>
                {item.pct}
              </span>
              <h3 className="mt-4 text-xl font-extrabold tracking-[-0.025em] text-ink">{item.title}</h3>
              <p className="mt-2 text-sm font-medium leading-relaxed text-ink-2">{item.body}</p>
            </motion.div>
          ))}
        </div>

        <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-5 max-w-5xl mx-auto">
          {POINTS.map((point) => {
            const Icon = point.icon;
            return (
              <div
                key={point.title}
                className="rounded-2xl border border-line-card bg-white p-5 shadow-soft-xs"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e8f1fa] text-[#0a65c0]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="mt-3 text-base font-extrabold text-ink">{point.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{point.body}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-6 max-w-5xl mx-auto rounded-2xl border border-line-card bg-white/85 px-5 py-3.5 flex items-center gap-3 text-xs sm:text-sm font-semibold text-ink-2">
          <Layers className="h-4 w-4 shrink-0 text-[#0a65c0]" aria-hidden="true" />
          <span>
            Higher levels unlock priority on offers and complex briefs, while the 33% project doer pool keeps every offer clear and predictable. Section 194J TDS (10% over ₹50,000 in a financial year) is itemised separately on every payout.
          </span>
        </div>
      </div>

      <CurvedSectionDivider
        variant="wave"
        position="bottom"
        fillColor={nextFill}
        showBorderLine={false}
        showAccentGlow={false}
      />
    </section>
  );
}
