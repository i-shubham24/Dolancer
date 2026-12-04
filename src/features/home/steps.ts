import { useQuery } from "@tanstack/react-query";
import { GraduationCap, PencilRuler, ScrollText, ShieldCheck, type LucideIcon } from "lucide-react";
import { qk } from "@/lib/query-keys";
import { isDemo } from "@/lib/demo-auth";
import { useActiveProjects, useGateState } from "@/features/dashboard/queries";
import { useProjects } from "@/features/work/queries";
import { fetchKycStatus } from "@/features/verification/api";
import { fetchLessons } from "@/features/training/api";
import { useOnboardingStore } from "@/stores/useOnboardingStore";

/**
 * done: finished. waiting: sent, now with our team; the steps after it wait for the
 * approval. current: the one to do now. locked: opens once the prerequisite step is done.
 */
export type StepState = "done" | "waiting" | "current" | "locked";

export interface SetupStep {
  id: string;
  title: string;
  /** The step as the end of "Opens after you ...". */
  short: string;
  detail: string;
  /** A few plain sentences on what the step is and why it is needed. */
  about: string;
  /** What to have ready, when there is something. */
  needs?: string[];
  /** Roughly how long it takes. */
  time?: string;
  href: string;
  action: string;
  icon: LucideIcon;
  state: StepState;
  /** Non-blocking readiness item (training never locks offer eligibility). */
  optional?: boolean;
  /** Set when our team turned the last attempt down and the step has to be done again. */
  problem?: string;
}

/**
 * Onboarding setup steps:
 * - Guidelines -> PAN & Bank Verification -> Skills -> Training (readiness indicator).
 * Training is non-blocking per PRD FR-DO-007 and never locks /pool or offers.
 */
export function useSetupSteps() {
  const gate = useGateState();
  const kyc = useQuery({ queryKey: qk.kyc(), queryFn: fetchKycStatus });
  const lessons = useQuery({ queryKey: qk.training.lessons(), queryFn: fetchLessons });
  const guidelinesAt = useOnboardingStore((state) => state.guidelinesAt);

  const required = (lessons.data ?? []).filter((lesson) => !lesson.category);
  const lessonsDone = required.filter((lesson) => lesson.completed).length;
  const kycSubmitted = kyc.data === "submitted";
  const kycRejected = kyc.data === "rejected";

  const raw: (Omit<SetupStep, "state"> & { done: boolean; waiting?: boolean })[] = [
    {
      id: "guidelines",
      title: "Read the guidelines",
      short: "read the guidelines",
      detail: "How work, pay and conduct work here.",
      about: "The short rules for how offers, work, pay and conduct work on Dolancer. Read them once and agree at the end.",
      time: "About 5 minutes",
      href: "/guidelines",
      action: "Read now",
      icon: ScrollText,
      done: Boolean(guidelinesAt) || Boolean(gate.data?.kycDone),
    },
    {
      id: "verify",
      title: kycSubmitted ? "PAN and bank being checked" : "Verify your PAN and bank",
      short: "verify your PAN and bank",
      detail: kycSubmitted ? "We will tell you as soon as it is done." : "So your pay can reach you.",
      about: kycRejected
        ? "Please send them again with clear photos. The bank account must be in the same name as your profile."
        : "We need these so your pay can reach your bank. A person on our team checks them.",
      needs: ["Your photo and mobile number", "Your PAN card number and a photo of it", "Your bank account number and IFSC"],
      time: "About 5 minutes",
      href: "/verification",
      action: kycRejected ? "Send again" : "Verify now",
      icon: ShieldCheck,
      done: Boolean(gate.data?.kycDone),
      waiting: kycSubmitted,
      problem: kycRejected ? "Your last details were not approved." : undefined,
    },
    {
      id: "skills",
      title: "Pick your skills",
      short: "pick your skills",
      detail: "Offers match the skills you pick.",
      about: "Pick the kinds of work you are good at. Offers only come for the skills you pick, and you can change them later.",
      time: "About 2 minutes",
      href: "/skills",
      action: "Pick skills",
      icon: PencilRuler,
      done: Boolean(gate.data?.skillsDone),
    },
    {
      id: "training",
      title: "Boost readiness score (training)",
      short: "complete the readiness modules",
      detail: required.length > 0 ? `${lessonsDone} of ${required.length} short modules done.` : "A few short modules.",
      about: "Optional readiness modules on how a task goes here, from the offer to getting paid. Does not block offers.",
      href: "/training",
      action: lessonsDone > 0 ? "Continue" : "Start",
      icon: GraduationCap,
      optional: true,
      done: Boolean(gate.data?.trainingDone),
    },
  ];

  let blocked = false;
  const steps: SetupStep[] = raw.map(({ done, waiting, ...step }) => {
    let state: StepState;
    if (step.optional) {
      state = done ? "done" : "current";
    } else if (blocked) {
      state = "locked";
    } else if (done) {
      state = "done";
    } else {
      state = waiting ? "waiting" : "current";
      blocked = true;
    }
    return { ...step, state };
  });

  const requiredSteps = steps.filter((step) => !step.optional);
  const doneCount = steps.filter((step) => step.state === "done").length;
  const requiredDone = requiredSteps.every((step) => step.state === "done");

  return {
    steps,
    doneCount,
    total: steps.length,
    allDone: requiredDone,
    next: requiredSteps.find((step) => step.state === "current") ?? steps.find((step) => step.state === "current") ?? null,
    waiting: steps.filter((step) => step.state === "waiting"),
    loading: gate.isLoading || kyc.isLoading || lessons.isLoading,
    error: gate.isError || kyc.isError || lessons.isError,
  };
}

export type DoerStage = "setup" | "review" | "approved" | "working";

/** Verification & Skills open in order; Training is always accessible as non-blocking readiness. */
const STEP_PAGES: { to: string; label: string; step: string }[] = [
  { to: "/verification", label: "Verification", step: "verify" },
  { to: "/skills", label: "Skills", step: "skills" },
];

/** The pages that stay locked until a stage, and why, in the doer's words. */
export const LOCKED_PAGES: { to: string; label: string; opensAt: DoerStage; when: string }[] = [
  { to: "/pool", label: "Assigned offers", opensAt: "approved", when: "Opens when verification and skills are complete" },
  { to: "/messages", label: "Messages", opensAt: "approved", when: "Opens when verification and skills are complete" },
  { to: "/payouts", label: "Payouts", opensAt: "approved", when: "Opens when verification and skills are complete" },
  { to: "/work", label: "My work", opensAt: "working", when: "Opens when you take your first task" },
  { to: "/calendar", label: "Calendar", opensAt: "working", when: "Opens when you take your first task" },
];

const ORDER: DoerStage[] = ["setup", "review", "approved", "working"];

export function useDoerStage() {
  const setup = useSetupSteps();
  const active = useActiveProjects();
  const closed = useProjects("closed");
  const hasTask = (active.data?.length ?? 0) + (closed.data?.length ?? 0) > 0;
  const loading = setup.loading || active.isLoading || closed.isLoading;
  const failed = setup.error || active.isError || closed.isError;

  let stage: DoerStage;
  if (failed || (hasTask && (setup.allDone || !isDemo()))) stage = "working";
  else if (setup.allDone) stage = "approved";
  else if (setup.waiting.length > 0) stage = "review";
  else stage = "setup";

  const matches = (path: string, to: string) => {
    const lower = path.toLowerCase();
    return lower === to || lower.startsWith(`${to}/`);
  };
  const blocker = setup.steps.find((step) => !step.optional && (step.state === "current" || step.state === "waiting"));

  const lockFor = (path: string): { label: string; when: string } | null => {
    if (loading) return null;
    const stepPage = STEP_PAGES.find((item) => matches(path, item.to));
    if (stepPage) {
      const step = setup.steps.find((item) => item.id === stepPage.step);
      if (stage === "working" || !step || step.state !== "locked") return null;
      const when =
        blocker?.state === "waiting"
          ? "Opens when our team approves your PAN and bank"
          : `Opens after you ${blocker?.short ?? "finish the step before"}`;
      return { label: stepPage.label, when };
    }
    const page = LOCKED_PAGES.find((item) => matches(path, item.to));
    if (page && ORDER.indexOf(stage) < ORDER.indexOf(page.opensAt)) return { label: page.label, when: page.when };
    return null;
  };

  const isLockable = (path: string) => [...STEP_PAGES, ...LOCKED_PAGES].some((item) => matches(path, item.to));

  return { stage, loading, setup, lockFor, isLockable, isLocked: (path: string) => lockFor(path) !== null };
}
