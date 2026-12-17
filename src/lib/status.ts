import type { DoerProjectStatus, ProjectStatus } from "@/types/database";
import type { StatusTone, WorkBucket } from "@/types/domain";
import { ACTIVE_STATUSES, CLOSED_STATUSES } from "./constants";

const DISPLAY: Record<string, { tone: StatusTone; label: string }> = {
  DRAFT: { tone: "assigned", label: "Draft" },
  awaiting_quote: { tone: "assigned", label: "Awaiting quote" },
  awaiting_payment: { tone: "assigned", label: "Awaiting payment" },
  in_progress: { tone: "progress", label: "In progress" },
  in_review: { tone: "review", label: "With your supervisor" },
  delivered: { tone: "review", label: "Awaiting approval" },
  completed: { tone: "approved", label: "Completed" },
  cancelled: { tone: "changes", label: "Cancelled" },
};

export function statusDisplay(
  status: ProjectStatus,
  workingDocUrl?: string | null,
  doerStatus?: DoerProjectStatus | null,
): { tone: StatusTone; label: string } {
  if (doerStatus === "not_started") {
    return workingDocUrl?.trim()
      ? { tone: "assigned", label: "Ready to start" }
      : { tone: "changes", label: "Link needed" };
  }
  if (doerStatus === "changes_requested") {
    return { tone: "changes", label: "Changes requested" };
  }
  if (status === "in_progress" && !workingDocUrl?.trim()) {
    return { tone: "changes", label: "Link needed" };
  }
  return DISPLAY[status] ?? { tone: "assigned", label: String(status) };
}

export function bucketStatuses(bucket: WorkBucket): readonly string[] {
  return bucket === "active" ? ACTIVE_STATUSES : CLOSED_STATUSES;
}

export function isActiveStatus(status: ProjectStatus): boolean {
  return (ACTIVE_STATUSES as readonly string[]).includes(status);
}

/**
 * Which workbench actions are available.
 *
 * The working-link rule (PRD FR-DO-012, BR-018): the supervisor provides the workspace link,
 * Start requires the link, and Submit requires Start (`in_progress` / `changes_requested`).
 */
export function workbenchGates(project: {
  status: ProjectStatus;
  doerStatus?: DoerProjectStatus | null;
  workingDocUrl: string | null;
}) {
  const hasWorkingDoc = Boolean(project.workingDocUrl?.trim());
  const isNotStarted = project.doerStatus === "not_started";
  const isWorking =
    !isNotStarted &&
    (project.doerStatus === "in_progress" ||
      project.doerStatus === "changes_requested" ||
      project.status === "in_progress");

  return {
    hasWorkingDoc,
    canSetWorkingDoc: false, // PRD BR-018: Supervisor sets this, not the doer.
    canStart: isNotStarted && project.status === "in_progress" && hasWorkingDoc,
    canSetProgress: hasWorkingDoc && (isWorking || project.status === "in_review"),
    canSubmit: hasWorkingDoc && isWorking && project.status === "in_progress",
    blockedReason: hasWorkingDoc
      ? null
      : "Waiting for your supervisor to set up the company workspace. You can start work once the link appears.",
  };
}

export type TimelineStep = "offer" | "accepted" | "working" | "review" | "approved";

export function timelineStep(
  status: ProjectStatus,
  doerStatus?: DoerProjectStatus | null,
): TimelineStep {
  if (doerStatus === "not_started") return "accepted";
  switch (status) {
    case "in_progress":
      return "working";
    case "in_review":
    case "delivered":
      return "review";
    case "completed":
      return "approved";
    default:
      return "offer";
  }
}

/**
 * Where a part of the work stands, as lifecycle stages rather than a percent.
 * Progress is a stage note the doer writes (PRD §10.5); the supervisor decides what
 * the client sees, so the doer app never shows or sets a percentage.
 */
export function workStage(project: {
  status: ProjectStatus;
  doerStatus?: DoerProjectStatus | null;
}): { step: 0 | 1 | 2 | 3; total: 3; label: string } {
  if (project.status === "completed" || project.doerStatus === "approved") return { step: 3, total: 3, label: "Done" };
  if (project.status === "in_review" || project.status === "delivered" || project.doerStatus === "submitted" || project.doerStatus === "awaiting_client") {
    return { step: 2, total: 3, label: "With supervisor" };
  }
  if (project.doerStatus === "not_started") return { step: 0, total: 3, label: "Not started" };
  return { step: 1, total: 3, label: project.doerStatus === "changes_requested" ? "Making changes" : "Working" };
}
