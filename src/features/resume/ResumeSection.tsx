import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Plus,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { toUserError } from "@/lib/user-error";
import {
  MAX_LINK_LENGTH,
  MAX_PORTFOLIO_LINKS,
  RESUME_STATUS_LABEL,
  checkPortfolioLink,
  checkResumeFile,
  fetchResume,
  formatSize,
  submitResume,
  type ResumeReviewStatus,
} from "./api";

export const RESUME_QUERY_KEY = ["resume"] as const;

export function useResume() {
  return useQuery({ queryKey: RESUME_QUERY_KEY, queryFn: fetchResume });
}

const TONE: Record<ResumeReviewStatus, string> = {
  none: "bg-panel text-ink-2",
  review: "bg-warning-bg text-warning-ink",
  approved: "bg-success-bg text-success-ink",
  changes: "bg-danger-bg text-danger-ink",
};

export function ResumeStatusBadge({ status }: { status: ResumeReviewStatus }) {
  const Icon =
    status === "approved"
      ? CheckCircle2
      : status === "changes"
        ? AlertTriangle
        : Clock;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold",
        TONE[status],
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {RESUME_STATUS_LABEL[status]}
    </span>
  );
}

export function SafeLinkList({ links }: { links: string[] }) {
  if (links.length === 0) return null;
  return (
    <ul className="space-y-1">
      {links.map((link) => (
        <li key={link} className="min-w-0">
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex max-w-full items-center gap-1 text-xs font-bold text-primary hover:underline"
          >
            <span className="truncate">{link}</span>
            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Resume or portfolio, sent to the quality team for review. At least one of a file or a link. */
export function ResumeSection() {
  const queryClient = useQueryClient();
  const resume = useResume();
  const [editing, setEditing] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [links, setLinks] = useState<string[]>([""]);
  const [choice, setChoice] = useState<"resume" | "portfolio" | null>(null);

  const status = resume.data?.status ?? "none";
  const showForm = status === "none" || editing;

  useEffect(() => {
    if (window.location.hash !== "#resume" || !resume.isSuccess) return;
    document.getElementById("resume")?.scrollIntoView({ block: "start" });
  }, [resume.isSuccess]);

  const preview = useMemo(
    () =>
      file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
    [file],
  );
  useEffect(
    () => () => (preview ? URL.revokeObjectURL(preview) : undefined),
    [preview],
  );

  const linkErrors = links.map(checkPortfolioLink);
  const filledLinks = links.map((link) => link.trim()).filter(Boolean);
  const ready =
    choice === "resume"
      ? Boolean(file) && !fileError
      : choice === "portfolio"
        ? filledLinks.length > 0 && linkErrors.every((error) => !error)
        : false;

  const send = useMutation({
    mutationFn: () =>
      submitResume(
        choice === "resume"
          ? { file, links: [] }
          : { file: null, links: filledLinks },
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(RESUME_QUERY_KEY, data);
      void queryClient.invalidateQueries({ queryKey: RESUME_QUERY_KEY });
      setEditing(false);
      setFile(null);
      toast.success("Sent. The quality team will review it.");
    },
    onError: (error: Error) =>
      toast.error(toUserError(error, "Could not send. Try again.")),
  });

  async function pick(next: File | null) {
    if (!next) return;
    const checked = await checkResumeFile(next);
    if ("problem" in checked) {
      setFile(null);
      setFileError(checked.problem);
    } else {
      setFileError(null);
      setFile(checked.file);
    }
  }

  function startEdit() {
    setLinks(resume.data?.links.length ? [...resume.data.links] : [""]);
    setFile(null);
    setFileError(null);
    setChoice(null);
    setEditing(true);
  }

  return (
    <div
      id="resume"
      className="scroll-mt-24 space-y-4 rounded-2xl border border-line p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold tracking-[-0.025em]">
            Resume or portfolio
          </h2>
          <p className="text-sm text-ink-2">
            Send a resume or links to your work. Our quality team reviews
            it.
          </p>
        </div>
        {resume.isSuccess ? <ResumeStatusBadge status={status} /> : null}
      </div>

      {resume.isError ? (
        <p className="text-sm font-semibold text-danger-ink">
          Could not load this. Refresh to try again.
        </p>
      ) : null}

      {status === "changes" && resume.data?.note ? (
        <div className="rounded-2xl bg-danger-bg px-4 py-3 text-[13px] text-danger-ink">
          <p className="font-bold">Note from the reviewer</p>
          <p className="mt-1 whitespace-pre-line break-words font-medium">
            {resume.data.note}
          </p>
        </div>
      ) : null}

      {!showForm && resume.data ? (
        <div className="space-y-3">
          {resume.data.file ? (
            <p className="flex items-center gap-2 text-sm font-semibold">
              <FileText
                className="h-4 w-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <span className="truncate">{resume.data.file.name}</span>
              <span className="shrink-0 text-xs text-ink-muted">
                {formatSize(resume.data.file.size)}
              </span>
            </p>
          ) : null}
          <SafeLinkList links={resume.data.links} />
          {status === "review" ? (
            <p className="text-xs font-semibold text-ink-muted">
              Under review. This step counts as done while you wait.
            </p>
          ) : null}
          <Button
            variant={status === "changes" ? "primary" : "outline"}
            onClick={startEdit}
          >
            {status === "changes" ? "Fix and send again" : "Change"}
          </Button>
        </div>
      ) : null}

      {showForm && resume.isSuccess ? (
        <div className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-bold text-ink">
              What do you want to send?
            </legend>
            <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  { value: "resume", title: "Resume", sub: "Upload one file" },
                  {
                    value: "portfolio",
                    title: "Portfolio",
                    sub: "Add up to 3 links",
                  },
                ] as const
              ).map((option) => (
                <label
                  key={option.value}
                  className={cn(
                    "flex min-h-[56px] cursor-pointer items-center gap-3 rounded-2xl border-2 p-3.5 transition-colors has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-primary",
                    choice === option.value
                      ? "border-primary bg-info-bg"
                      : "border-line bg-panel/60 hover:bg-panel",
                  )}
                >
                  <input
                    type="radio"
                    name="resume-choice"
                    value={option.value}
                    checked={choice === option.value}
                    onChange={() => setChoice(option.value)}
                    className="h-4 w-4 accent-primary"
                  />
                  <span>
                    <span className="block text-[14px] font-extrabold text-ink">
                      {option.title}
                    </span>
                    <span className="block text-xs font-semibold text-ink-muted">
                      {option.sub}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {choice === "resume" ? (
            <div className="space-y-1.5">
              <label
                htmlFor="resume-file"
                className={cn(
                  "flex min-h-[44px] cursor-pointer items-center gap-3 rounded-2xl p-3.5 transition-colors",
                  "has-[+input:focus-visible]:outline-2 has-[+input:focus-visible]:outline-primary",
                  fileError
                    ? "bg-danger-bg"
                    : file
                      ? "bg-success-bg"
                      : "bg-panel/60 hover:bg-panel",
                )}
              >
                <span
                  className="flex h-12 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white text-primary"
                  aria-hidden="true"
                >
                  {preview ? (
                    <img
                      src={preview}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <FileText className="h-5 w-5" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-bold text-ink">
                    Resume file
                  </span>
                  <span className="block truncate text-xs font-semibold text-ink-muted">
                    {file
                      ? `${file.name}, ${formatSize(file.size)}`
                      : "PDF, JPG or PNG, up to 5 MB"}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-primary">
                  {file ? "Change" : "Upload"}
                </span>
              </label>
              <input
                id="resume-file"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                className="sr-only"
                onChange={(event) => {
                  void pick(event.target.files?.[0] ?? null);
                  event.target.value = "";
                }}
              />
              {fileError ? (
                <p
                  role="alert"
                  className="px-1 text-xs font-semibold text-danger-ink"
                >
                  {fileError}
                </p>
              ) : null}
              {file ? (
                <button
                  type="button"
                  onClick={() => setFile(null)}
                  className="px-1 text-xs font-bold text-ink-2 hover:text-ink"
                >
                  Remove file
                </button>
              ) : null}
            </div>
          ) : null}

          {choice === "portfolio" ? (
            <div className="space-y-2">
              <Label>Portfolio links (up to 3, https only)</Label>
              {links.map((link, index) => (
                <div key={index} className="space-y-1">
                  <div className="flex gap-2">
                    <Input
                      aria-label={`Portfolio link ${index + 1}`}
                      inputMode="url"
                      value={link}
                      maxLength={MAX_LINK_LENGTH}
                      placeholder="https://"
                      onChange={(event) =>
                        setLinks((all) =>
                          all.map((item, i) =>
                            i === index ? event.target.value : item,
                          ),
                        )
                      }
                    />
                    {links.length > 1 ? (
                      <Button
                        variant="outline"
                        aria-label="Remove link"
                        onClick={() =>
                          setLinks((all) => all.filter((_, i) => i !== index))
                        }
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                  {linkErrors[index] ? (
                    <p
                      role="alert"
                      className="px-1 text-xs font-semibold text-danger-ink"
                    >
                      {linkErrors[index]}
                    </p>
                  ) : null}
                </div>
              ))}
              {links.length < MAX_PORTFOLIO_LINKS ? (
                <button
                  type="button"
                  onClick={() => setLinks((all) => [...all, ""])}
                  className="inline-flex min-h-[36px] items-center gap-1 text-xs font-bold text-primary"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add another link
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!ready || send.isPending}
              onClick={() => send.mutate()}
            >
              {send.isPending ? "Sending..." : "Send for review"}
            </Button>
            {editing ? (
              <Button variant="outline" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
