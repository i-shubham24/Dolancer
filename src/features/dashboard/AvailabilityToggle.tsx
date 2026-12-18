import * as Switch from "@radix-ui/react-switch";
import { cn } from "@/lib/cn";
import { availabilityState, AVAILABILITY_COPY, MAX_ACTIVE_PROJECTS } from "@/stores/useAvailabilityStore";
import { useAuth } from "@/providers/AuthProvider";
import { useAvailability } from "./queries";

const DOT = {
  available: "bg-success-dot status-dot-pulse",
  paused: "bg-neutral-dot",
} as const;

/**
 * A simple on/off switch: Available or Paused. On sends "available" to the backend,
 * off sends "away". At the task cap it reads Paused and cannot be switched on until
 * a task finishes.
 */
export function AvailabilityToggle({ collapsed = false }: { collapsed?: boolean }) {
  const { isSuspended } = useAuth();
  const { status, available, activeCount, atCap, isLoading, isSaving, setAvailable } = useAvailability();

  if (isLoading) {
    return (
      <div
        className={cn("skeleton rounded-xl", collapsed ? "mx-auto h-10 w-10" : "h-11 w-full")}
        aria-hidden="true"
      />
    );
  }

  if (collapsed) {
    return null;
  }

  const state = availabilityState({ activeCount, available, status });
  const copy = AVAILABILITY_COPY[state];
  const on = state === "available";
  const detail = atCap
    ? `You hold ${MAX_ACTIVE_PROJECTS} tasks, the most at once. Available comes back when one finishes.`
    : copy.detail;

  return (
    <div
      title={detail}
      className={cn(
        "flex h-11 w-full items-center justify-between rounded-xl bg-white px-3.5 ring-1 ring-ink/[0.05] shadow-xs transition-colors",
        isSaving && "opacity-70",
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", DOT[state])} />
        <span className="truncate text-[13px] font-bold tracking-[-0.01em] text-ink">{copy.label}</span>
      </div>
      <Switch.Root
        checked={on}
        onCheckedChange={setAvailable}
        disabled={isSaving || isSuspended || (atCap && !on)}
        aria-label={`Available for new work: ${on ? "on" : "off"}. ${detail}`}
        className={cn(
          // The invisible ring around it gives a finger a 44px target without moving anything.
          "relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors before:absolute before:-inset-[11px] before:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60",
          on ? "bg-success-dot" : "bg-muted",
        )}
      >
        <Switch.Thumb className="block h-4 w-4 translate-x-[3px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-transform data-[state=checked]:translate-x-[19px]" />
      </Switch.Root>
    </div>
  );
}
