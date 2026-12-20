import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { Star } from "lucide-react";
import { ApiError, api } from "@/lib/api-client";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import type { SupervisorReview } from "@/lib/demo-data";
import { cn } from "@/lib/cn";
import { toUserError } from "@/lib/user-error";
import { Button } from "@/components/ui/button";
import { CARD, cardMotion } from "@/components/app/card-styles";

const MAX_COMMENT = 500;
const LABELS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

const reviewKey = (projectId: string) => ["supervisor-review", projectId] as const;

/** `GET /doer/projects/:id/supervisor-review`: `{ rating, comment, createdAt }`, 404 when not rated yet. */
async function fetchReview(projectId: string): Promise<SupervisorReview | null> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.supervisorReviews[projectId] ?? null);
  }
  try {
    const res = await api.get<Partial<SupervisorReview>>(`/doer/projects/${encodeURIComponent(projectId)}/supervisor-review`);
    if (!res || typeof res.rating !== "number") return null;
    return { rating: res.rating, comment: res.comment ?? null, createdAt: res.createdAt ?? "" };
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404) return null;
    throw cause;
  }
}

/** `POST /doer/projects/:id/supervisor-review` with `{ rating: 1-5, comment? }`. Once per project. */
async function sendReview(projectId: string, rating: number, comment: string): Promise<void> {
  const body = { rating, comment: comment.trim() || null };
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    await demoRespond(() => {
      demo.supervisorReviews[projectId] = { ...body, createdAt: new Date().toISOString() };
      return true;
    });
    return;
  }
  await api.post(`/doer/projects/${encodeURIComponent(projectId)}/supervisor-review`, body);
}

/** On a completed project: the doer rates the supervisor who guided the work. Only our team sees it. */
export function SupervisorReviewCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const review = useQuery({ queryKey: reviewKey(projectId), queryFn: () => fetchReview(projectId) });
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");

  const save = useMutation({
    mutationFn: () => sendReview(projectId, rating, comment),
    onSuccess: () => {
      toast.success("Thanks. Your review was sent.");
      void queryClient.invalidateQueries({ queryKey: reviewKey(projectId) });
    },
    onError: (error: Error) => toast.error(toUserError(error, "Could not send your review. Try again.")),
  });

  if (review.isLoading || review.isError) return null;
  const done = review.data;

  return (
    <motion.section variants={cardMotion} className={cn(CARD, "gap-3")} aria-labelledby="supervisor-review-title">
      <div>
        <h2 id="supervisor-review-title" className="text-[15px] font-extrabold tracking-[-0.02em]">
          {done ? "Your review of your supervisor" : "How was your supervisor?"}
        </h2>
        <p className="text-xs text-ink-muted">Only our team sees this. It helps us keep guidance good.</p>
      </div>

      {done ? (
        <div className="flex flex-col gap-1">
          <Stars value={done.rating} />
          {done.comment ? <p className="text-sm leading-relaxed text-ink-2">{done.comment}</p> : null}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Rating out of 5">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={rating === value}
                aria-label={`${value} of 5, ${LABELS[value]}`}
                onClick={() => setRating(value)}
                className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <Star className={cn("h-6 w-6", value <= rating ? "fill-warning-dot text-warning-dot" : "text-ink-3")} aria-hidden="true" />
              </button>
            ))}
            {rating > 0 ? <span className="text-xs font-bold text-ink-2">{LABELS[rating]}</span> : null}
          </div>
          <textarea
            value={comment}
            onChange={(event) => setComment(event.target.value.slice(0, MAX_COMMENT))}
            rows={3}
            maxLength={MAX_COMMENT}
            placeholder="Anything to add? Optional."
            aria-label="Review, optional"
            className="w-full resize-none rounded-2xl bg-panel/70 p-3 text-[13.5px] font-medium text-ink outline-none ring-1 ring-transparent placeholder:text-ink-3 focus:ring-primary/30"
          />
          <Button className="w-full sm:w-auto sm:self-start" disabled={rating === 0 || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Sending..." : "Send review"}
          </Button>
        </>
      )}
    </motion.section>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-1" aria-label={`${value} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cn("h-5 w-5", n <= value ? "fill-warning-dot text-warning-dot" : "text-ink-3")} aria-hidden="true" />
      ))}
    </span>
  );
}
