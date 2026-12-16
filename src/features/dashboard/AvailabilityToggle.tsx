import { cn } from "@/lib/cn";
import {
  AVAILABILITY_COPY,
  MAX_ACTIVE_PROJECTS,
  type DoerAvailability,
} from "@/stores/useAvailabilityStore";
import { normalizeAvailability } from "@/api/adapters";
import { useAuth } from "@/providers/AuthProvider";
import { useAvailability } from "./queries";

const DOT: Record<DoerAvailability, string> = {
  available: "bg-success-dot status-dot-pulse",
  busy: "bg-warning-dot",
  away: "bg-neutral-dot",
};

const OPTIONS: { value: DoerAvailability; label: string }[] = [
  { value: "available", label: "Available" },
  { value: "busy", label: "Busy" },
  { value: "away", label: "Away" },
];

/**
 * Three-state availability control (Available / Busy / Away) with auto-busy cap display.
 * When 3 active projects are held, "Available" cannot be selected until one closes.
 */
export function AvailabilityToggle({ collapsed = false }: { collapsed?: boolean }) {
  const { isSuspended } = useAuth();
  const { status, activeCount, atCap, isLoading, isSaving, setStatus } = useAvailability();
  const safeStatus = normalizeAvailability(status);

  if (isLoading) {
    return (
      <div
        className={cn(
          "skeleton rounded-xl",
          collapsed ? "mx-auto h-10 w-10" : "h-16 w-full",
        )}
        aria-hidden="true"
      />
    );
  }

  if (collapsed) {
    return null;
  }

  const copy = AVAILABILITY_COPY[safeStatus] ?? AVAILABILITY_COPY.busy;
  const detail = atCap
    ? `At ${activeCount}/${MAX_ACTIVE_PROJECTS} active projects (auto-busy). Switches back when one finishes.`
    : copy.detail;

  return (
    <div
      title={detail}
      className={cn(
        "flex w-full flex-col gap-2 rounded-xl bg-white p-2.5 ring-1 ring-ink/[0.05] shadow-xs transition-opacity",
        isSaving && "opacity-70",
      )}
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="flex items-center gap-2 min-w-0">
          <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", DOT[safeStatus])} />
          <span className="truncate text-[12.5px] font-extrabold tracking-[-0.01em] text-ink">
            {atCap ? "Auto-busy (3/3)" : copy.label}
          </span>
        </span>
      </div>

      <div role="radiogroup" aria-label="Availability status" className="grid grid-cols-3 gap-1 rounded-lg bg-panel p-1">
        {OPTIONS.map((option) => {
          const selected = safeStatus === option.value;
          const disabled = isSuspended || isSaving || (option.value === "available" && atCap);
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              title={option.value === "available" && atCap ? `Disabled at ${MAX_ACTIVE_PROJECTS}/${MAX_ACTIVE_PROJECTS} active projects` : undefined}
              onClick={() => setStatus(option.value)}
              className={cn(
                "min-h-[32px] rounded-md px-1.5 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                selected
                  ? "bg-white text-ink shadow-xs"
                  : "text-ink-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-45",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {atCap ? (
        <p className="px-1 text-[10.5px] font-semibold leading-snug text-warning-ink">
          Cap reached (3/3). Available returns when one finishes.
        </p>
      ) : null}
    </div>
  );
}
