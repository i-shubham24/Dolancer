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
  setAvailable: (available) => set({ available, status: available ? "available" : "away" }),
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

/** What the switch shows: on (Available) or off (Paused). The API keeps its own words. */
export type AvailabilityState_ = "available" | "paused";

export function availabilityState(input: {
  activeCount: number;
  available: boolean;
  status?: DoerAvailability;
}): AvailabilityState_ {
  if (isAtCap(input.activeCount)) return "paused";
  if (input.status) return input.status === "available" ? "available" : "paused";
  return input.available ? "available" : "paused";
}

export const AVAILABILITY_COPY: Record<
  AvailabilityState_,
  { label: string; detail: string; canToggle: boolean }
> = {
  available: {
    label: "Available",
    detail: "Offers that match your skills reach you.",
    canToggle: true,
  },
  paused: {
    label: "Paused",
    detail: "You turned new offers off. Work you already hold carries on as normal.",
    canToggle: true,
  },
};
