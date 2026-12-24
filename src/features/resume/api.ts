import { api } from "@/lib/api-client";
import { withRouteFallback } from "@/lib/backend-capabilities";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";

export const RESUME_MAX_BYTES = 5 * 1024 * 1024;
export const MAX_PORTFOLIO_LINKS = 3;
export const MAX_LINK_LENGTH = 300;

export type ResumeReviewStatus = "none" | "review" | "approved" | "changes";

export interface ResumeState {
  status: ResumeReviewStatus;
  file: { name: string; size: number } | null;
  links: string[];
  /** The reviewer's note when changes are needed. */
  note: string | null;
}

export const RESUME_STATUS_LABEL: Record<ResumeReviewStatus, string> = {
  none: "Not sent",
  review: "Under review",
  approved: "Approved",
  changes: "Needs changes",
};

type ResumeKind = "pdf" | "jpeg" | "png";

const EXTENSION_KIND: Record<string, ResumeKind> = { pdf: "pdf", jpg: "jpeg", jpeg: "jpeg", png: "png" };

function sniffResume(bytes: Uint8Array): ResumeKind | null {
  const at = (...values: number[]) => values.every((value, index) => bytes[index] === value);
  if (at(0x25, 0x50, 0x44, 0x46, 0x2d)) return "pdf";
  if (at(0xff, 0xd8, 0xff)) return "jpeg";
  if (at(0x89, 0x50, 0x4e, 0x47)) return "png";
  return null;
}

/** Drop any path, keep safe characters only, and keep the extension. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  const stem = (dot > 0 ? base.slice(0, dot) : base).replace(/[^A-Za-z0-9 _-]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  return `${stem || "resume"}${ext ? `.${ext}` : ""}`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Checks a resume by name, size and its first bytes. Returns a safe copy or a problem to show. */
export async function checkResumeFile(file: File): Promise<{ file: File } | { problem: string }> {
  if (file.size === 0) return { problem: "That file is empty." };
  if (file.size > RESUME_MAX_BYTES) return { problem: "That file is over 5 MB. Upload a smaller one." };
  const name = safeFileName(file.name);
  const ext = name.includes(".") ? name.split(".").pop() ?? "" : "";
  const expected = EXTENSION_KIND[ext];
  if (!expected) return { problem: "Upload a PDF, JPG or PNG." };
  try {
    const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    if (sniffResume(head) !== expected) return { problem: "That file is not a real PDF, JPG or PNG. Upload the original file." };
  } catch {
    return { problem: "Could not read that file. Try again." };
  }
  const type = expected === "pdf" ? "application/pdf" : expected === "png" ? "image/png" : "image/jpeg";
  return { file: new File([file], name, { type }) };
}

/** Returns a problem for a portfolio link, or null when it is fine. */
export function checkPortfolioLink(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (value.length > MAX_LINK_LENGTH) return "Links can be up to 300 characters.";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "That is not a full link. Start it with https://";
  }
  if (url.protocol !== "https:") return "Only https:// links are allowed.";
  if (!url.hostname.includes(".")) return "That is not a full link.";
  return null;
}

/** Only https links leave this file, so a bad server value cannot become a script link. */
export function safeLinks(links: unknown): string[] {
  if (!Array.isArray(links)) return [];
  return links.filter((link): link is string => typeof link === "string" && checkPortfolioLink(link) === null && link.trim() !== "").slice(0, MAX_PORTFOLIO_LINKS);
}

function mapStatus(raw: unknown): ResumeReviewStatus {
  const value = String(raw ?? "").toLowerCase();
  if (value === "approved") return "approved";
  if (value === "changes_requested" || value === "changes" || value === "rejected") return "changes";
  if (value === "under_review" || value === "review" || value === "submitted") return "review";
  return "none";
}

export async function fetchResume(): Promise<ResumeState> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => ({ ...demo.resume, links: [...demo.resume.links] }));
  }
  type ResumeDto = {
    status?: string;
    file?: { name?: string; size?: number } | null;
    links?: unknown;
    reviewerNote?: string | null;
  };
  // Not on the backend yet: nothing has been sent, so the step reads "none" and the
  // upload says plainly that it is not available yet.
  const res = await withRouteFallback<ResumeDto | null>(
    "doer-resume",
    () => api.get<ResumeDto>("/doer/resume"),
    () => null,
  );
  return {
    status: mapStatus(res?.status),
    file: res?.file?.name ? { name: safeFileName(res.file.name), size: Number(res.file.size ?? 0) } : null,
    links: safeLinks(res?.links),
    note: typeof res?.reviewerNote === "string" ? res.reviewerNote.slice(0, 1000) : null,
  };
}

/** Sends the doer's choice: a resume file, or portfolio links. */
export async function submitResume(input: { file: File | null; links: string[] }): Promise<ResumeState> {
  const links = input.links.map((link) => link.trim()).filter(Boolean);
  if (links.some((link) => checkPortfolioLink(link))) throw new Error("Fix the links first.");
  if (links.length > MAX_PORTFOLIO_LINKS) throw new Error("Add up to 3 links.");
  let file: File | null = null;
  if (input.file) {
    const checked = await checkResumeFile(input.file);
    if ("problem" in checked) throw new Error(checked.problem);
    file = checked.file;
  }

  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      if (!file && links.length === 0) throw new Error("Add a resume or at least one link.");
      demo.resume = {
        status: "review",
        file: file ? { name: file.name, size: file.size } : null,
        links,
        note: null,
      };
      return { ...demo.resume, links: [...links] };
    });
  }

  if (file) {
    const form = new FormData();
    form.append("file", file, file.name);
    await api.upload("/doer/resume", form);
  } else {
    await api.put("/doer/portfolio-links", { links });
  }
  return fetchResume();
}
