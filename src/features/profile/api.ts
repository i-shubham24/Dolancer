import { api } from "@/lib/api-client";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { levelFromMe, normalizeDoerLevel, portfolioFromMe } from "@/api/adapters";
import { fetchMe } from "@/api/me";
import { withRouteFallback } from "@/lib/backend-capabilities";
import { track } from "@/lib/analytics";
import { portfolioFileForm, portfolioLinkBody } from "@/features/auth/api";
import type { PortfolioItem } from "@/types/domain";

/**
 * `GET /api/v1/doer/level` as DO-011 plans it: `{ level, cutPct, projectsCompleted,
 * averageRating, ratingsCount, next, underReview, recentRatings: [{ projectLabel,
 * stars, source, dimension, at }] }`.
 */
export interface LevelApiDto {
  level?: number | string;
  projectsCompleted?: number;
  averageRating?: number | null;
  ratingsCount?: number;
  recentRatings?: Array<{ projectLabel?: string; stars?: number; source?: string; dimension?: string; at?: string }>;
}

export interface RecentRating {
  id: string;
  projectLabel: string;
  stars: number;
  source: string | null;
  at: string | null;
}

export function mapLevel(data: LevelApiDto | null | undefined): {
  average: number | null;
  count: number;
  level: 1 | 2 | 3;
  recentRatings: RecentRating[];
} {
  const rawAvg = data?.averageRating ?? null;
  const average = rawAvg == null ? null : Number(rawAvg);
  const recentRatings: RecentRating[] = (data?.recentRatings ?? []).flatMap((item, index) =>
    item && typeof item.stars === "number"
      ? [
          {
            id: `${item.at ?? "rating"}-${index}`,
            projectLabel: item.projectLabel ?? "Completed project",
            stars: item.stars,
            source: item.source ?? null,
            at: item.at ?? null,
          },
        ]
      : [],
  );
  return {
    average: average !== null && Number.isFinite(average) ? average : null,
    count: Number(data?.projectsCompleted ?? 0),
    level: normalizeDoerLevel(data?.level),
    recentRatings,
  };
}

const LEVEL_SEEN_KEY = "dolancer.level.seen";

/** `level_up` fires once, when the level is higher than the last one this device saw. */
function trackLevelChange(level: 1 | 2 | 3, projectsCompleted: number): void {
  try {
    const seen = Number(localStorage.getItem(LEVEL_SEEN_KEY) ?? "0");
    if (seen > 0 && level > seen) track("level_up", { new_level: `L${level}`, projects_completed: projectsCompleted });
    localStorage.setItem(LEVEL_SEEN_KEY, String(level));
  } catch {
    // Storage blocked: skip the event rather than fire it on every read.
  }
}

export async function fetchLevel(): Promise<ReturnType<typeof mapLevel>> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => ({
      average: demo.rating.average,
      count: demo.rating.count,
      level: normalizeDoerLevel(demo.rating.level),
      recentRatings: [],
    }));
  }

  const mapped = mapLevel(
    await withRouteFallback(
      "doer-level",
      () => api.get<LevelApiDto>("/doer/level"),
      // Backend today: level, completed count and average rating live on the profile
      // that `/auth/me` returns; individual ratings are not exposed yet.
      async (): Promise<LevelApiDto> => levelFromMe(await fetchMe()),
    ),
  );
  trackLevelChange(mapped.level, mapped.count);
  return mapped;
}

/** DO-001 profile `portfolio`: `[{ id, type: "link", url, title } | { id, type: "file", fileId, fileName }]`. */
interface PortfolioDto {
  id?: string;
  type?: "link" | "file";
  url?: string;
  title?: string;
  fileName?: string;
}

export function mapPortfolio(rows: PortfolioDto[] | null | undefined): PortfolioItem[] {
  return (rows ?? []).flatMap((row) =>
    row && typeof row.id === "string"
      ? [
          {
            id: row.id,
            type: row.type === "file" ? ("file" as const) : ("link" as const),
            title: row.title ?? row.fileName ?? "Work sample",
            category: row.type === "file" ? "File" : "Link",
            url: row.type === "file" ? null : (row.url ?? null),
            fileName: row.fileName ?? null,
            createdAt: "",
          },
        ]
      : [],
  );
}

export async function fetchPortfolio(): Promise<PortfolioItem[]> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.portfolio);
  }
  const portfolio = await withRouteFallback(
    "doer-profile",
    async () => (await api.get<{ portfolio?: PortfolioDto[] }>("/doer/profile"))?.portfolio,
    async (): Promise<PortfolioDto[]> => portfolioFromMe(await fetchMe()),
  );
  return mapPortfolio(portfolio);
}

export async function openPortfolioFile(id: string): Promise<void> {
  const res = await api.get<{ url?: string }>(`/doer/portfolio/${encodeURIComponent(id)}/file`);
  if (!res?.url) throw new Error("That file can't be opened right now.");
  window.open(res.url, "_blank", "noopener,noreferrer");
}

export async function addPortfolioItem(input: { title: string; url: string | null; file: File | null }): Promise<void> {
  if (isDemo()) {
    const { demo, demoId, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      demo.portfolio.unshift({
        id: demoId("port"),
        type: input.file ? "file" : "link",
        title: input.title,
        category: input.file ? "File" : "Link",
        url: input.url,
        fileName: input.file?.name ?? null,
        createdAt: new Date().toISOString(),
      });
    });
  }
  // DO-002: JSON `{ type: "link", url, title }` for a link, multipart for a file.
  if (input.file) {
    await api.upload("/doer/portfolio", portfolioFileForm(input.file, input.title));
  } else if (input.url) {
    await api.post("/doer/portfolio", portfolioLinkBody(input.url, input.title));
  }
}

export async function removePortfolioItem(id: string): Promise<void> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      demo.portfolio = demo.portfolio.filter((item) => item.id !== id);
    });
  }

  await api.delete(`/doer/portfolio/${encodeURIComponent(id)}`);
}
