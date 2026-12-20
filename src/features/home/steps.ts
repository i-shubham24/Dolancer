import { useQuery } from "@tanstack/react-query";
import { FileText, GraduationCap, PencilRuler, ScrollText, ShieldCheck, type LucideIcon } from "lucide-react";
import { qk } from "@/lib/query-keys";
import { isDemo } from "@/lib/demo-mode";
import { useActiveProjects, useGateState } from "@/features/dashboard/queries";
import { useProjects } from "@/features/work/queries";
import { fetchKycStatus } from "@/features/verification/api";
import { fetchLessons } from "@/features/training/api";
import { fetchResume } from "@/features/resume/api";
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
  /** A step that is nice to have and never holds the setup back. */
  optional?: boolean;
  /** Set when our team turned the last attempt down and the step has to be done again. */
  problem?: string;
}

/**
 * Onboarding setup steps:
 * 1. Guidelines. 2. ID, PAN and payout, checked in the background. 3. Resume or
 * portfolio, sent from the verification screen and reviewed by the quality team. 4. Mandatory training. 5. Skills. No step locks another: while the ID is being checked the doer
 * carries on with training, skills and the rest of the app.
 */
export function useSetupSteps() {
  const gate = useGateState();
  const kyc = useQuery({ queryKey: qk.kyc(), queryFn: fetchKycStatus });
  const lessons = useQuery({ queryKey: qk.training.lessons(), queryFn: fetchLessons });
  const resume = useQuery({ queryKey: ["resume"], queryFn: fetchResume });
  const resumeStatus = resume.data?.status ?? "none";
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
      title: kycSubmitted ? "Under verification, 24 to 48 hours" : "Verify ID, PAN and payout",
      short: "verify your identity and payout details",
      detail: kycSubmitted ? "We check it in the background. Carry on with the next steps." : "So offers can reach you and payouts can clear.",
      about: kycRejected
        ? "Please upload clear scans again. Your payout account must be in the same name as your profile and PAN."
        : "Required before your first offer and payout. We check it in the background, so you can carry on with training meanwhile. Raw ID files are deleted within 30 days of verification.",
      needs: ["A government photo ID (Aadhaar, passport, driving licence or voter ID)", "Your PAN card number and scan", "Your Indian bank account or UPI ID"],
      time: "About 5 minutes",
      href: "/verification",
      action: kycRejected ? "Send again" : "Verify now",
      icon: ShieldCheck,
      done: Boolean(gate.data?.kycDone),
      waiting: kycSubmitted,
      problem: kycRejected ? "Your last details were not approved." : undefined,
    },
    {
      id: "portfolio",
      title: resumeStatus === "review" ? "Resume under review" : "Add your resume or portfolio",
      short: "add your resume or portfolio",
      detail:
        resumeStatus === "review"
          ? "The quality team is checking it."
          : resumeStatus === "approved"
            ? "Approved by the quality team."
            : resumeStatus === "changes"
              ? "The reviewer asked for changes."
              : "Upload a resume or add links to your work.",
      about:
        "On the verification screen, right after your ID. Upload a resume (PDF, JPG or PNG, up to 5 MB) or add up to 3 https links to your work. The quality team reviews it.",
      needs: ["A resume as PDF, JPG or PNG, up to 5 MB, or", "Links to work you have done"],
      time: "About 3 minutes",
      href: "/verification#resume",
      action: resumeStatus === "changes" ? "Fix and send" : resumeStatus === "none" ? "Add now" : "View",
      icon: FileText,
      done: resumeStatus !== "none" && resumeStatus !== "changes",
      problem: resumeStatus === "changes" ? "The reviewer asked for changes." : undefined,
    },
    {
      id: "training",
      title: "Complete the training",
      short: "complete the training",
      detail: required.length > 0 ? `${lessonsDone} of ${required.length} short modules done.` : "A few short modules.",
      about:
        "Short modules on how a task goes here, from the offer to getting paid. This step is required. Once it is done, your ID goes under verification and a supervisor calls you.",
      time: "About 20 minutes",
      href: "/training",
      action: lessonsDone > 0 ? "Continue" : "Start",
      icon: GraduationCap,
      // Either the readiness check says so, or every required module is done here.
      done: Boolean(gate.data?.trainingDone) || (lessons.isSuccess && lessonsDone === required.length),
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
  ];

  let blocked = false;
  const steps: SetupStep[] = raw.map(({ done, waiting, ...step }) => {
    let state: StepState;
    if (step.optional || step.id === "skills" || step.id === "verify" || step.id === "portfolio" || step.id === "training") {
      state = done ? "done" : waiting ? "waiting" : "current";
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
    /** The ID was sent and is still being checked. Nothing to do for it meanwhile. */
    underVerification: kycSubmitted,
    waiting: steps.filter((step) => step.state === "waiting"),
    loading: gate.isLoading || kyc.isLoading || lessons.isLoading || resume.isLoading,
    error: gate.isError || kyc.isError || lessons.isError || resume.isError,
  };
}

/** Shown once the mandatory training is done while the ID is still being checked. */
export const UNDER_VERIFICATION_MESSAGE =
  "Your ID is now under verification. This usually takes 24 to 48 hours. Meanwhile, one of our supervisors will call you to confirm you have completed the training.";

export type DoerStage = "setup" | "review" | "approved" | "working";

/**
 * Doers who are not verified yet keep the dashboard, training, skills, verification,
 * payouts and profile. Only receiving and accepting offers waits for setup and verification.
 */
const STEP_PAGES: { to: string; label: string; step: string }[] = [];

export const LOCKED_PAGES: { to: string; label: string; opensAt: DoerStage; when: string }[] = [
  { to: "/pool", label: "Assigned offers", opensAt: "approved", when: "Opens when your setup is done and your ID is verified" },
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
  // Review only when the doer has nothing left to do and is waiting on our team.
  else if (setup.waiting.length > 0 && !setup.next) stage = "review";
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
