import {
  AlertTriangle,
  Award,
  Briefcase,
  CircleHelp,
  IdCard,
  KeyRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { TicketStatus } from "@/types/database";

export const STATUS_TONE: Record<TicketStatus, { tone: "progress" | "review" | "approved" | "changes"; label: string }> = {
  open: { tone: "progress", label: "Open" },
  pending: { tone: "review", label: "Waiting on you" },
  resolved: { tone: "approved", label: "Resolved" },
  closed: { tone: "changes", label: "Closed" },
};

/** One icon and colour per PRD §23.3 subject, matched by slug or display label. */
const TOPIC: Record<string, { icon: LucideIcon; tone: string; short: string }> = {
  payout: { icon: Wallet, tone: "bg-success-bg text-success-ink", short: "Payments" },
  verification: { icon: IdCard, tone: "bg-info-bg text-primary", short: "Verification" },
  my_project: { icon: Briefcase, tone: "bg-info-bg text-primary", short: "My project" },
  level_rating: { icon: Award, tone: "bg-violet-light text-violet", short: "Level & rating" },
  account_access: { icon: KeyRound, tone: "bg-violet-light text-violet", short: "Account" },
  report_problem: { icon: AlertTriangle, tone: "bg-warning-bg text-warning-ink", short: "Problem" },
  other: { icon: CircleHelp, tone: "bg-panel text-ink-2", short: "Other" },
  quality: { icon: Briefcase, tone: "bg-info-bg text-primary", short: "My project" },
  account: { icon: KeyRound, tone: "bg-violet-light text-violet", short: "Account" },
  general: { icon: CircleHelp, tone: "bg-panel text-ink-2", short: "Other" },
};

export const topicOf = (id: string) => {
  const key = id.trim().toLowerCase();
  return (
    TOPIC[key] ??
    Object.values(TOPIC).find((entry) => entry.short.toLowerCase() === key) ??
    TOPIC.other!
  );
};
