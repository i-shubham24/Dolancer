import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";

export interface MultiSelectOption {
  value: string;
  label: string;
  group?: string;
}

interface Position {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  width: number;
  above: boolean;
}

const MAX_LIST_HEIGHT = 276;

/**
 * Searchable themed multi-select dropdown matching the Stitch design system.
 * Uses a fixed portal panel so tall suggestion lists never stretch auth cards
 * or trigger vertical page scroll.
 */
export function MultiSelectDropdown({
  values,
  onChange,
  options,
  placeholder = "Choose one or more",
  searchPlaceholder = "Type to filter suggestions...",
  emptyMessage = "No matching options found.",
  disabled = false,
  disabledText,
  maxSummaryTags = 1,
  portal = true,
  className,
  id: givenId,
  label,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  options: MultiSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  disabledText?: string;
  maxSummaryTags?: number;
  portal?: boolean;
  className?: string;
  id?: string;
  label?: string;
}) {
  const reduceMotion = useReducedMotion();
  const autoId = useId();
  const id = givenId ?? autoId;
  const listId = `${id}-listbox`;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState<Position | null>(null);

  const selectedSet = useMemo(() => new Set(values), [values]);

  const optionByValue = useMemo(() => {
    const map = new Map<string, MultiSelectOption>();
    for (const opt of options) map.set(opt.value, opt);
    return map;
  }, [options]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.group && opt.group.toLowerCase().includes(q)),
    );
  }, [options, query]);

  const grouped = useMemo(() => {
    const groups = new Map<string, MultiSelectOption[]>();
    for (const opt of filtered) {
      const key = opt.group ?? "";
      const list = groups.get(key) ?? [];
      list.push(opt);
      groups.set(key, list);
    }
    return Array.from(groups.entries());
  }, [filtered]);

  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const estimatedHeight = Math.min(MAX_LIST_HEIGHT, filtered.length * 40 + 76);
    const above =
      rect.bottom + 8 + estimatedHeight > window.innerHeight &&
      rect.top - 8 - estimatedHeight > 0;
    const horizontal =
      rect.left + Math.max(rect.width, 320) > window.innerWidth - 12
        ? { right: Math.max(8, window.innerWidth - rect.right) }
        : { left: rect.left };

    setPosition({
      ...horizontal,
      ...(above
        ? { bottom: window.innerHeight - rect.top + 8 }
        : { top: rect.bottom + 8 }),
      width: Math.max(rect.width, 280),
      above,
    });
  }, [filtered.length]);

  function openMenu() {
    if (disabled || options.length === 0) return;
    setQuery("");
    if (portal) place();
    setOpen(true);
  }

  function closeMenu(refocus = true) {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }

  function toggleValue(val: string) {
    if (selectedSet.has(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  }

  function removeValue(val: string, event: React.MouseEvent | React.KeyboardEvent) {
    event.stopPropagation();
    onChange(values.filter((v) => v !== val));
  }

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    if (portal) {
      window.addEventListener("resize", place);
      window.addEventListener("scroll", place, true);
    }
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
      if (portal) {
        window.removeEventListener("resize", place);
        window.removeEventListener("scroll", place, true);
      }
    };
  }, [open, portal, place]);

  const selectedItems = values
    .map((val) => optionByValue.get(val))
    .filter((opt): opt is MultiSelectOption => Boolean(opt));

  const visibleTags = selectedItems.slice(0, maxSummaryTags);
  const overflowCount = Math.max(0, selectedItems.length - visibleTags.length);

  const panel = (
    <AnimatePresence>
      {open ? (
        <motion.div
          ref={panelRef}
          id={listId}
          initial={
            reduceMotion
              ? { opacity: 0 }
              : { opacity: 0, y: position?.above ? 6 : -6, scale: 0.98 }
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={
            reduceMotion
              ? { opacity: 0 }
              : { opacity: 0, y: position?.above ? 4 : -4, scale: 0.98 }
          }
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          style={
            portal && position
              ? {
                  position: "fixed",
                  left: position.left,
                  right: position.right,
                  top: position.top,
                  bottom: position.bottom,
                  width: Math.min(position.width, window.innerWidth - 16),
                  transformOrigin: `${position.above ? "bottom" : "top"} left`,
                }
              : { transformOrigin: "top left" }
          }
          className={cn(
            "z-[65] overflow-hidden rounded-2xl bg-white text-ink",
            "shadow-[0_18px_44px_-14px_rgba(11,31,58,0.35)] ring-1 ring-ink/[0.08]",
            !portal && "absolute left-0 right-0 top-full mt-2",
          )}
        >
          <div className="flex items-center gap-2 border-b border-line-subtle px-3 py-2.5">
            <Search className="h-4 w-4 shrink-0 text-ink-3" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="min-w-0 flex-1 bg-transparent text-xs font-medium text-ink placeholder:text-ink-3 focus:outline-none"
            />
            {values.length > 0 ? (
              <button
                type="button"
                onClick={() => onChange([])}
                className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold text-ink-muted hover:bg-panel hover:text-ink"
              >
                Clear ({values.length})
              </button>
            ) : null}
          </div>

          <ul
            role="listbox"
            aria-multiselectable="true"
            aria-label={label ?? placeholder}
            className="max-h-[224px] overflow-y-auto p-1.5"
          >
            {filtered.length === 0 ? (
              <li className="px-3 py-4 text-center text-xs font-medium text-ink-muted">
                {emptyMessage}
              </li>
            ) : (
              grouped.map(([groupName, items]) => (
                <li key={groupName || "__root"} className="space-y-0.5">
                  {groupName ? (
                    <div className="px-2.5 pt-2 pb-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-ink-3">
                      {groupName}
                    </div>
                  ) : null}
                  {items.map((option) => {
                    const checked = selectedSet.has(option.value);
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="option"
                        aria-selected={checked}
                        onClick={() => toggleValue(option.value)}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition-colors",
                          checked
                            ? "bg-primary-light/70 font-bold text-primary"
                            : "font-medium text-ink-2 hover:bg-panel hover:text-ink",
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                            checked
                              ? "border-primary bg-primary text-white"
                              : "border-line-card bg-white",
                          )}
                          aria-hidden="true"
                        >
                          {checked ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{option.label}</span>
                      </button>
                    );
                  })}
                </li>
              ))
            )}
          </ul>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );

  return (
    <div className={cn("relative w-full", !portal && "z-20")}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? closeMenu() : openMenu())}
        className={cn(
          "flex h-[42px] w-full items-center gap-2 rounded-xl border border-line-card bg-surface px-3 py-1 text-left text-sm shadow-soft-sm transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35",
          disabled && "cursor-not-allowed bg-surface-2 opacity-65",
          className,
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          {selectedItems.length === 0 ? (
            <span className="truncate text-sm font-medium text-ink-3">
              {disabled && disabledText ? disabledText : placeholder}
            </span>
          ) : (
            <>
              {visibleTags.map((item) => (
                <span
                  key={item.value}
                  className="inline-flex max-w-[150px] items-center gap-1 rounded-full bg-primary-light px-2.5 py-0.5 text-xs font-bold text-primary"
                >
                  <span className="truncate">{item.label}</span>
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={`Remove ${item.label}`}
                    onClick={(e) => removeValue(item.value, e)}
                    className="rounded-full p-0.5 hover:bg-primary/15"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </span>
                </span>
              ))}
              {overflowCount > 0 ? (
                <span className="inline-flex items-center rounded-full border border-line-card bg-surface-2 px-2 py-0.5 text-[11px] font-bold text-ink-2">
                  +{overflowCount} more
                </span>
              ) : null}
            </>
          )}
        </div>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-ink-3 transition-transform duration-200",
            open && "rotate-180 text-primary",
          )}
          aria-hidden="true"
        />
      </button>
      {portal ? createPortal(panel, document.body) : panel}
    </div>
  );
}
