import { ApiError, api, type RpcResult } from "@/lib/api-client";
import { toPaise } from "@/lib/paise";
import { bucketStatuses } from "@/lib/status";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { normalizeDoerStatus, normalizeProjectStatus, partCategorySlug } from "@/api/adapters";
import type { DoerProjectStatus, ProjectStatus } from "@/types/database";
import type { DoerProject, WorkBucket } from "@/types/domain";

interface DoerProjectDto {
  id: string;
  projectId?: string;
  category?: string;
  discipline?: string;
  doerStatus?: DoerProjectStatus | string;
  projectStatus?: string;
  status?: ProjectStatus | string;
  started?: boolean;
  createdAt: string;
  updatedAt: string;
  workingLink?: string | null;
  workingDocUrl?: string | null;
  stageNote?: string | null;
  progressPercent?: number | null;
  progressPct?: number | null;
  supervisorId?: string | null;
  supervisor?: { firstName?: string | null } | null;
  qcBounceCount?: number | null;
  lastBounceReason?: string | null;
  payoutInrMinor?: string | number | null;
  doerPayoutPaise?: string | number | null;
  payoutPaise?: string | number | null;
  doerBrief?: string | null;
  brief?: string | null;
  deadlineUtc?: string | null;
  deadlineAt?: string | null;
  deliveryAt?: string | null;
  userRevisionReason?: string | null;
  revisionReason?: string | null;
  userRevisionCount?: number | null;
  revisionCount?: number | null;
  partSubmittedAt?: string | null;
  rating?: number | null;
  ratingComment?: string | null;
}

const UNPAID_PROJECT_STATUSES = new Set<string>(["DRAFT", "awaiting_quote", "awaiting_payment"]);

function resolveDoerAndProjectStatus(
  doerStatusRaw: string | undefined,
  projectStatusRaw: string | undefined,
  started: boolean | undefined,
): { status: ProjectStatus; doerStatus: DoerProjectStatus } {
  const mappedProject = normalizeProjectStatus(projectStatusRaw);
  const explicitDoer = normalizeDoerStatus(doerStatusRaw);

  if (explicitDoer === "not_started") {
    return { status: mappedProject === "DRAFT" ? "in_progress" : mappedProject, doerStatus: "not_started" };
  }
  if (explicitDoer === "submitted") {
    return { status: "in_review", doerStatus: "submitted" };
  }
  if (explicitDoer === "awaiting_client") {
    return { status: "delivered", doerStatus: "awaiting_client" };
  }
  if (explicitDoer === "approved") {
    return { status: "completed", doerStatus: "approved" };
  }
  if (explicitDoer === "cancelled" || explicitDoer === "removed") {
    return { status: "cancelled", doerStatus: explicitDoer };
  }
  if (explicitDoer === "changes_requested") {
    return { status: "in_progress", doerStatus: "changes_requested" };
  }
  if (explicitDoer === "in_progress") {
    return {
      status: mappedProject === "DRAFT" ? "in_progress" : mappedProject,
      doerStatus: started === false ? "not_started" : "in_progress",
    };
  }

  const fallbackDoer: DoerProjectStatus =
    mappedProject === "completed"
      ? "approved"
      : mappedProject === "cancelled"
        ? "cancelled"
        : mappedProject === "delivered"
          ? "awaiting_client"
          : mappedProject === "in_review"
            ? "submitted"
            : started === false
              ? "not_started"
              : "in_progress";

  return { status: mappedProject, doerStatus: fallbackDoer };
}

export function mapProject(row: DoerProjectDto): DoerProject {
  const { status, doerStatus } = resolveDoerAndProjectStatus(
    row.doerStatus,
    row.projectStatus ?? row.status,
    row.started,
  );
  const revisionCount = row.userRevisionCount ?? row.revisionCount ?? 0;
  const normalizedDoerStatus = (row.doerStatus ?? "").toString().trim().toLowerCase();
  const qcBounceCount =
    row.qcBounceCount ?? (normalizedDoerStatus === "changes_requested" && revisionCount === 0 ? 1 : 0);

  return {
    id: row.id,
    projectId: row.projectId ?? row.id,
    category: partCategorySlug(row.discipline, row.category),
    status,
    doerStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    // DO-009 returns `workingLink` on the list and detail rows, to the assigned doer only.
    workingDocUrl: row.workingLink ?? row.workingDocUrl ?? null,
    stageNote: row.stageNote ?? null,
    progressPct: row.progressPercent ?? row.progressPct ?? 0,
    supervisorId: row.supervisorId ?? null,
    qcBounceCount,
    lastBounceReason: row.lastBounceReason ?? null,
    payoutPaise: toPaise(row.payoutInrMinor ?? row.doerPayoutPaise ?? row.payoutPaise),
    brief: row.doerBrief ?? row.brief ?? null,
    deliveryAt: row.deadlineUtc ?? row.deadlineAt ?? row.deliveryAt ?? null,
    revisionReason: row.userRevisionReason ?? row.revisionReason ?? null,
    revisionCount,
    partSubmittedAt: row.partSubmittedAt ?? null,
    rating: row.rating ?? null,
    ratingComment: row.ratingComment ?? null,
  };
}

export async function fetchProjects(bucket: WorkBucket): Promise<DoerProject[]> {
  const statuses = bucketStatuses(bucket);
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() =>
      demo.projects
        .filter((project) => !UNPAID_PROJECT_STATUSES.has(project.status) && statuses.includes(project.status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  }

  const rows = await fetchProjectRows(bucket);
  // One bad row must not break the whole list.
  return rows
    .flatMap((row) => {
      try {
        return row && typeof row.id === "string" ? [mapProject(row)] : [];
      } catch {
        return [];
      }
    })
    .filter((project) => !UNPAID_PROJECT_STATUSES.has(project.status) && statuses.includes(project.status))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Largest page `GET /doer/projects` allows (`DoerProjectsQueryDto` `@Max(100)`). */
const PROJECT_PAGE_SIZE = 100;
/** Enough for any real doer; stops a runaway cursor from looping. */
const MAX_PROJECT_PAGES = 10;

/**
 * `GET /doer/projects?bucket=&limit=&cursor=` returns `{ items, nextCursor }`, newest
 * first, 50 a page by default. Every page is read so no work goes missing past the first.
 */
export async function fetchProjectRows(bucket: WorkBucket): Promise<DoerProjectDto[]> {
  const rows: DoerProjectDto[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PROJECT_PAGES; page += 1) {
    const query = new URLSearchParams({ bucket, limit: String(PROJECT_PAGE_SIZE) });
    if (cursor) query.set("cursor", cursor);
    const res: { items?: DoerProjectDto[]; nextCursor?: string | null } | DoerProjectDto[] = await api.get(
      `/doer/projects?${query.toString()}`,
    );
    if (Array.isArray(res)) return [...rows, ...res];
    rows.push(...(res?.items ?? []));
    cursor = typeof res?.nextCursor === "string" && res.nextCursor ? res.nextCursor : null;
    if (!cursor) break;
  }
  return rows;
}

export async function fetchProject(projectId: string): Promise<DoerProject | null> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.projects.find((project) => project.id === projectId) ?? null);
  }

  try {
    const row = await api.get<DoerProjectDto>(`/doer/projects/${encodeURIComponent(projectId)}`);
    if (!row) return null;
    const mapped = mapProject(row);
    if (UNPAID_PROJECT_STATUSES.has(mapped.status)) return null;
    return mapped;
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

async function demoTransition(
  projectId: string,
  check: (project: DoerProject) => boolean,
  change: (project: DoerProject) => void,
  rejectedMessage: string,
): Promise<RpcResult<true>> {
  const { demo, demoRespond } = await loadDemoData();
  return demoRespond((): RpcResult<true> => {
    const project = demo.projects.find((entry) => entry.id === projectId);
    if (!project || !check(project)) {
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
      (project) => project.status === "in_progress" && project.doerStatus === "not_started" && Boolean(project.workingDocUrl?.trim()),
      (project) => {
        project.status = "in_progress";
        project.doerStatus = "in_progress";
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
      (project) =>
        project.status === "in_progress" &&
        project.doerStatus !== "not_started" &&
        Boolean(project.workingDocUrl?.trim()),
      (project) => {
        project.status = "in_review";
        project.doerStatus = "submitted";
      },
      REJECTED.submit,
    );
  }
  return callProjectAction(
    () => api.post(`/doer/projects/${encodeURIComponent(projectId)}/submit`, {}),
    REJECTED.submit,
  );
}

/** Save a short stage note for active work (`PUT /api/v1/doer/projects/:id/stage-note`). */
export async function saveStageNote(
  projectId: string,
  note: string,
): Promise<RpcResult<true>> {
  const cleaned = note.trim().slice(0, 160);
  if (!cleaned) {
    return { ok: false, kind: "rejected", message: "Write a short stage note before saving." };
  }
  if (isDemo()) {
    return demoTransition(
      projectId,
      (project) => (project.status === "in_progress" || project.status === "in_review") && project.doerStatus !== "not_started",
      (project) => {
        project.stageNote = cleaned;
      },
      REJECTED.progress,
    );
  }
  return callProjectAction(
    () => api.put(`/doer/projects/${encodeURIComponent(projectId)}/stage-note`, { note: cleaned }),
    REJECTED.progress,
  );
}
