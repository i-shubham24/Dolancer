import { ApiError, api, type RpcResult } from "@/lib/api-client";
import { toPaise } from "@/lib/paise";
import { bucketStatuses } from "@/lib/status";
import { demo, demoRespond, isDemo } from "@/lib/demo-data";
import type { DoerProjectStatus, ProjectStatus } from "@/types/database";
import type { DoerProject, WorkBucket } from "@/types/domain";

interface DoerProjectDto {
  id: string;
  category?: string;
  discipline?: string;
  doerStatus?: DoerProjectStatus;
  status?: ProjectStatus;
  createdAt: string;
  updatedAt: string;
  workingLink?: string | null;
  workingDocUrl?: string | null;
  progressPct?: number | null;
  supervisorId?: string | null;
  qcBounceCount?: number | null;
  lastBounceReason?: string | null;
  payoutInrMinor?: string | number | null;
  doerPayoutPaise?: string | number | null;
  payoutPaise?: string | number | null;
  doerBrief?: string | null;
  brief?: string | null;
  deadlineAt?: string | null;
  deliveryAt?: string | null;
  userRevisionReason?: string | null;
  revisionReason?: string | null;
  userRevisionCount?: number | null;
  revisionCount?: number | null;
  partSubmittedAt?: string | null;
}

function mapDoerStatus(doerStatus?: DoerProjectStatus, fallback?: ProjectStatus): ProjectStatus {
  if (!doerStatus) return fallback ?? "paid";
  switch (doerStatus) {
    case "not_started":
      return "paid";
    case "in_progress":
    case "changes_requested":
      return "in_progress";
    case "submitted":
      return "in_review";
    case "awaiting_client":
      return "delivered";
    case "approved":
      return "approved";
    case "cancelled":
    case "removed":
      return "cancelled";
    default:
      return fallback ?? "paid";
  }
}

export function mapProject(row: DoerProjectDto): DoerProject {
  const status = mapDoerStatus(row.doerStatus, row.status);
  const revisionCount = row.userRevisionCount ?? row.revisionCount ?? 0;
  const qcBounceCount = row.qcBounceCount ?? (row.doerStatus === "changes_requested" && revisionCount === 0 ? 1 : 0);

  return {
    id: row.id,
    category: row.category ?? row.discipline ?? "General",
    status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    workingDocUrl: row.workingLink ?? row.workingDocUrl ?? null,
    progressPct: row.progressPct ?? 0,
    supervisorId: row.supervisorId ?? null,
    qcBounceCount,
    lastBounceReason: row.lastBounceReason ?? null,
    payoutPaise: toPaise(row.payoutInrMinor ?? row.doerPayoutPaise ?? row.payoutPaise),
    brief: row.doerBrief ?? row.brief ?? null,
    deliveryAt: row.deadlineAt ?? row.deliveryAt ?? null,
    revisionReason: row.userRevisionReason ?? row.revisionReason ?? null,
    revisionCount,
    partSubmittedAt: row.partSubmittedAt ?? null,
  };
}

export async function fetchProjects(bucket: WorkBucket): Promise<DoerProject[]> {
  const statuses = bucketStatuses(bucket);
  if (isDemo()) {
    return demoRespond(() =>
      demo.projects
        .filter((project) => statuses.includes(project.status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  }

  const res = await api.get<{ items?: DoerProjectDto[] } | DoerProjectDto[]>(`/doer/projects?bucket=${bucket}`);
  const rows = Array.isArray(res) ? res : (res?.items ?? []);
  return rows
    .map(mapProject)
    .filter((project) => statuses.includes(project.status))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function fetchProject(projectId: string): Promise<DoerProject | null> {
  if (isDemo()) {
    return demoRespond(() => demo.projects.find((project) => project.id === projectId) ?? null);
  }

  try {
    const row = await api.get<DoerProjectDto>(`/doer/projects/${encodeURIComponent(projectId)}`);
    return row ? mapProject(row) : null;
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404) return null;
    throw cause;
  }
}

const REJECTED = {
  start: "This project is not ready to start. It may have already moved on.",
  submit: "This could not be submitted. It may already be with your supervisor.",
  progress: "Progress could not be updated. This project may no longer be active.",
} as const;

function demoTransition(
  projectId: string,
  from: readonly ProjectStatus[],
  change: (project: DoerProject) => void,
  rejectedMessage: string,
): Promise<RpcResult<true>> {
  return demoRespond((): RpcResult<true> => {
    const project = demo.projects.find((entry) => entry.id === projectId);
    if (!project || !from.includes(project.status)) {
      return { ok: false, kind: "rejected", message: rejectedMessage };
    }
    change(project);
    project.updatedAt = new Date().toISOString();
    return { ok: true, data: true };
  });
}

async function callProjectAction(
  fn: () => Promise<unknown>,
  rejectedMessage: string,
): Promise<RpcResult<true>> {
  try {
    await fn();
    return { ok: true, data: true };
  } catch (cause) {
    if (cause instanceof ApiError && (cause.status === 409 || cause.status === 422 || cause.status === 404)) {
      return { ok: false, kind: "rejected", message: cause.message || rejectedMessage };
    }
    return {
      ok: false,
      kind: "error",
      message: cause instanceof Error ? cause.message : rejectedMessage,
    };
  }
}

export async function startWork(projectId: string): Promise<RpcResult<true>> {
  if (isDemo()) {
    return demoTransition(
      projectId,
      ["paid"],
      (project) => {
        project.status = "in_progress";
      },
      REJECTED.start,
    );
  }
  return callProjectAction(
    () => api.post(`/doer/projects/${encodeURIComponent(projectId)}/start`, {}),
    REJECTED.start,
  );
}

export async function submitForReview(projectId: string): Promise<RpcResult<true>> {
  if (isDemo()) {
    return demoTransition(
      projectId,
      ["in_progress"],
      (project) => {
        project.status = "in_review";
      },
      REJECTED.submit,
    );
  }
  return callProjectAction(
    () => api.post(`/doer/projects/${encodeURIComponent(projectId)}/submit`, {}),
    REJECTED.submit,
  );
}

/** Update work progress note/percentage (`PUT /api/v1/doer/projects/:id/stage-note`). */
export async function setProgress(
  projectId: string,
  pct: number,
): Promise<RpcResult<true>> {
  const clamped = Number.isFinite(pct) ? Math.max(0, Math.min(100, Math.round(pct))) : 0;
  if (isDemo()) {
    return demoTransition(
      projectId,
      ["in_progress", "in_review"],
      (project) => {
        project.progressPct = clamped;
      },
      REJECTED.progress,
    );
  }
  return callProjectAction(
    () => api.put(`/doer/projects/${encodeURIComponent(projectId)}/stage-note`, { progressPct: clamped }),
    REJECTED.progress,
  );
}
