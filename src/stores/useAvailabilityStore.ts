import { create } from "zustand";
import { MAX_ACTIVE_PROJECTS } from "@/lib/constants";
export { MAX_ACTIVE_PROJECTS };

export type DoerAvailability = "available" | "busy" | "away";

interface AvailabilityState {
  status: DoerAvailability;
  available: boolean;
  activeCount: number;
  hydrated: boolean;
  setStatus: (status: DoerAvailability) => void;
  setAvailable: (available: boolean) => void;
  setActiveCount: (activeCount: number) => void;
  hydrate: (input: { status?: DoerAvailability; available: boolean; activeCount: number }) => void;
}

export const useAvailabilityStore = create<AvailabilityState>((set) => ({
  status: "available",
  available: true,
  activeCount: 0,
  hydrated: false,
  setStatus: (status) => set({ status, available: status === "available" }),
  setAvailable: (available) => set({ available, status: available ? "available" : "busy" }),
  setActiveCount: (activeCount) => set({ activeCount }),
  hydrate: ({ status, available, activeCount }) =>
    set({
      status: status ?? (available ? "available" : "busy"),
      available: status ? status === "available" : available,
      activeCount,
      hydrated: true,
    }),
}));

export function isAtCap(activeCount?: number): boolean {
  return (activeCount ?? 0) >= MAX_ACTIVE_PROJECTS;
}

export type AvailabilityState_ = "available" | "busy" | "away";

export function availabilityState(input: {
  activeCount: number;
  available: boolean;
  status?: DoerAvailability;
}): AvailabilityState_ {
  if (isAtCap(input.activeCount)) return "busy";
  if (input.status) return input.status;
  return input.available ? "available" : "busy";
}

export const AVAILABILITY_COPY: Record<
  AvailabilityState_,
  { label: string; detail: string; canToggle: boolean }
> = {
  available: {
    label: "Available",
    detail: "Visible in supervisor search and open to new offers.",
    canToggle: true,
  },
  busy: {
    label: "Busy",
    detail: "Hidden from default search; finishes active tasks or waits on explicit offers.",
    canToggle: true,
  },
  away: {
    label: "Away",
    detail: "Paused from all offers until you switch back.",
    canToggle: true,
  },
};
