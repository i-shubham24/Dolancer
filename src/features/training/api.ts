import { ApiError, api } from "@/lib/api-client";
import { track } from "@/lib/analytics";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";

export interface TrainingAttachment {
  id: string;
  fileName: string;
  downloadUrl?: string | null;
}

export interface TrainingProjectLink {
  projectDoerId: string;
  label: string;
}

export interface Lesson {
  id: string;
  title: string;
  moduleOrder: number | null;
  completed: boolean;
  /** Null for the core readiness modules; a category for optional skill courses. */
  category: string | null;
  minutes: number | null;
  questionCount: number | null;
  requiredForProjects?: TrainingProjectLink[];
}

export interface LessonDetail {
  id: string;
  title: string;
  body: string | null;
  moduleOrder: number | null;
  completed: boolean;
  category: string | null;
  videoUrl?: string | null;
  attachments?: TrainingAttachment[];
  requiredForProjects?: TrainingProjectLink[];
}

/** About 180 words a minute, and never less than two. */
export function readingMinutes(body: string | null | undefined): number | null {
  if (!body) return null;
  const words = body.trim().split(/\s+/).length;
  return Math.max(2, Math.round(words / 180));
}

export interface LessonQuestion {
  id: string;
  prompt: string;
  options: string[];
  sortOrder: number | null;
}

interface TrainingModuleDto {
  id: string;
  title: string;
  body?: string | null;
  moduleOrder?: number | null;
  completed?: boolean;
  category?: string | null;
  videoUrl?: string | null;
  attachments?: TrainingAttachment[];
  requiredForProjects?: TrainingProjectLink[];
  questionCount?: number | null;
  questions?: Array<{
    id: string;
    prompt: string;
    options: string[];
    sortOrder?: number | null;
  }>;
}

export async function fetchLessons(): Promise<Lesson[]> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() =>
      demo.lessons.map(({ id, title, moduleOrder, completed, category, body, questions }) => ({
        id,
        title,
        moduleOrder,
        completed,
        category,
        minutes: readingMinutes(body),
        questionCount: questions.length,
      })),
    );
  }

  const res = await api.get<{ items?: TrainingModuleDto[] } | TrainingModuleDto[]>("/doer/training");
  const rows = Array.isArray(res) ? res : (res?.items ?? []);
  return rows
    .map((row) => ({
      id: row.id,
      title: row.title,
      moduleOrder: row.moduleOrder ?? null,
      completed: Boolean(row.completed),
      category: row.category ?? null,
      minutes: readingMinutes(row.body),
      questionCount: row.questionCount ?? row.questions?.length ?? null,
      requiredForProjects: row.requiredForProjects,
    }))
    .sort((a, b) => (a.moduleOrder ?? 999) - (b.moduleOrder ?? 999));
}

export async function fetchLesson(lessonId: string): Promise<LessonDetail | null> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      const lesson = demo.lessons.find((entry) => entry.id === lessonId);
      if (!lesson) return null;
      const { id, title, body, moduleOrder, completed, category } = lesson;
      return { id, title, body, moduleOrder, completed, category };
    });
  }

  try {
    const row = await api.get<TrainingModuleDto>(`/doer/training/${encodeURIComponent(lessonId)}`);
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      body: row.body ?? null,
      moduleOrder: row.moduleOrder ?? null,
      completed: Boolean(row.completed),
      category: row.category ?? null,
      videoUrl: row.videoUrl ?? null,
      attachments: row.attachments ?? [],
      requiredForProjects: row.requiredForProjects ?? [],
    };
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404) return null;
    throw cause;
  }
}

export async function fetchQuestions(lessonId: string): Promise<LessonQuestion[]> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(
      () => demo.lessons.find((entry) => entry.id === lessonId)?.questions ?? [],
    );
  }

  const row = await api.get<TrainingModuleDto>(`/doer/training/${encodeURIComponent(lessonId)}`);
  return (row?.questions ?? [])
    .map((q) => ({
      id: q.id,
      prompt: q.prompt,
      options: q.options ?? [],
      sortOrder: q.sortOrder ?? null,
    }))
    .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
}

/** Server-side grading (`POST /api/v1/doer/training/:id/grade`). */
export async function gradeLesson(
  lessonId: string,
  answers: number[],
): Promise<{ score: number; passed: boolean }> {
  if (isDemo()) {
    const { demoGradeLesson, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      const outcome = demoGradeLesson(lessonId, answers);
      if (outcome.passed) track("training_completed", { module_id: lessonId });
      return outcome;
    });
  }

  const res = await api.post<{ score?: number; passed?: boolean }>(
    `/doer/training/${encodeURIComponent(lessonId)}/grade`,
    { answers },
  );
  const outcome = { score: res?.score ?? 0, passed: Boolean(res?.passed) };
  if (outcome.passed) track("training_completed", { module_id: lessonId });
  return outcome;
}

/** Mark module complete (`POST /api/v1/doer/training/:id/complete`). */
export async function markComplete(lessonId: string): Promise<void> {
  if (isDemo()) {
    const { demo, demoApproveKycSoon, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      const lesson = demo.lessons.find((entry) => entry.id === lessonId);
      if (lesson) lesson.completed = true;
      demoApproveKycSoon();
      track("training_completed", { module_id: lessonId });
    });
  }

  await api.post(`/doer/training/${encodeURIComponent(lessonId)}/complete`, {});
  track("training_completed", { module_id: lessonId });
}
