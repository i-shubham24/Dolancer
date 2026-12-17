import { Check } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * A consent tick in the app's own style. It stays a real checkbox inside a label,
 * because the text holds links, and a link cannot sit inside a button.
 */
export function ConsentTick({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-1">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="peer sr-only" />
      <span
        className={cn(
          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary",
          checked ? "bg-success-dot text-white" : "bg-white ring-2 ring-line-card",
        )}
        aria-hidden="true"
      >
        {checked ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
      </span>
      <span>{children}</span>
    </label>
  );
}
