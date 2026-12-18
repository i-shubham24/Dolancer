import { useEffect, useRef } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/query-keys";
import { useAuth } from "@/providers/AuthProvider";
import { useAvailabilityStore, isAtCap, type DoerAvailability } from "@/stores/useAvailabilityStore";
import { usePopupStore } from "@/stores/usePopupStore";
import {
  fetchActiveProjects,
  fetchEarningsSummary,
  fetchGateState,
  fetchPoolPreview,
  fetchProfile,
  setAvailability,
} from "./api";

export function useProfile() {
  return useQuery({ queryKey: qk.profile(), queryFn: fetchProfile });
}

export function useGateState() {
  const { role } = useAuth();
  return useQuery({
    queryKey: [...qk.gate(), role],
    queryFn: () => fetchGateState(),
    // A token refresh can change the role in the key. Keeping the last answer meanwhile
    // stops locked pages and the setup view from flashing back to loading.
    placeholderData: keepPreviousData,
  });
}

export function useActiveProjects() {
  return useQuery({ queryKey: qk.work.list("active"), queryFn: fetchActiveProjects });
}

export function useEarningsSummary() {
  return useQuery({ queryKey: qk.earnings.summary(), queryFn: fetchEarningsSummary });
}

export const POOL_PREVIEW_LIMIT = 20;

export function usePoolPreview() {
  // Enough to count them on the dashboard; the card itself lists the first two.
  return useQuery({ queryKey: qk.pool.list(), queryFn: () => fetchPoolPreview(POOL_PREVIEW_LIMIT) });
}

/**
 * Availability, the concurrency cap, and the link between them.
 *
 * Query owns the server truth; the Zustand store holds the optimistic value so the
 * toggle responds instantly. Reaching the cap flips availability off (see
 * useAvailabilityAutopilot), which is a real effect rather than a cosmetic one:
 * doer_pool requires profiles.available, so the board genuinely empties.
 *
 * The cap itself is only a UI guardrail. claim_project_as_doer has no such
 * predicate and is directly callable, so this stops the button, not the claim.
 */
export function useAvailability() {
  const queryClient = useQueryClient();
  const profile = useProfile();
  const projects = useActiveProjects();

  const status = useAvailabilityStore((state) => state.status);
  const available = useAvailabilityStore((state) => state.available);
  const activeCount = useAvailabilityStore((state) => state.activeCount);
  const hydrate = useAvailabilityStore((state) => state.hydrate);
  const setStatusLocal = useAvailabilityStore((state) => state.setStatus);

  const serverStatus = profile.data?.availability;
  const serverAvailable = profile.data?.available;
  const serverCount = projects.data?.length;

  useEffect(() => {
    if (serverAvailable === undefined || serverCount === undefined) return;
    hydrate({ status: serverStatus, available: serverAvailable, activeCount: serverCount });
  }, [serverStatus, serverAvailable, serverCount, hydrate]);

  const mutation = useMutation({
    mutationFn: (next: DoerAvailability) => setAvailability(next),
    onMutate: (next: DoerAvailability) => {
      const previous = useAvailabilityStore.getState().status;
      setStatusLocal(next);
      return { previous };
    },
    onError: (_error, _next, context) => {
      if (context) setStatusLocal(context.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: qk.profile() });
      void queryClient.invalidateQueries({ queryKey: qk.pool.all() });
    },
  });

  const atCap = isAtCap(activeCount);

  return {
    status: atCap ? ("busy" as DoerAvailability) : status,
    available: !atCap && available,
    activeCount,
    atCap,
    isLoading: profile.isLoading || projects.isLoading,
    isSaving: mutation.isPending,
    setStatus: (next: DoerAvailability) => {
      if (next === "available" && atCap) return;
      writeAutoOff(false);
      mutation.mutate(next);
    },
    setAvailable: (next: boolean) => {
      // On is "available"; off is "away", which pauses all new offers until switched back.
      const target: DoerAvailability = next ? "available" : "away";
      if (target === "available" && atCap) return;
      writeAutoOff(false);
      mutation.mutate(target);
    },
  };
}

const AUTO_OFF_KEY = "dolancer.availability.autoOff";

function readAutoOff(): boolean {
  try {
    return localStorage.getItem(AUTO_OFF_KEY) === "1";
  } catch {
    return false;
  }
}

function writeAutoOff(on: boolean): void {
  try {
    if (on) localStorage.setItem(AUTO_OFF_KEY, "1");
    else localStorage.removeItem(AUTO_OFF_KEY);
  } catch {
    // Storage blocked: the switch still flips, it just will not flip back by itself.
  }
}

/**
 * Turns availability off when the third task lands, and back on when a slot frees
 * up, but only if it was this that turned it off. A doer who switched off by hand
 * stays off. Mounted once, in the app shell, so two toggles on screen never race.
 */
export function useAvailabilityAutopilot() {
  const queryClient = useQueryClient();
  const profile = useProfile();
  const projects = useActiveProjects();
  const push = usePopupStore((state) => state.push);
  const busy = useRef(false);

  const serverAvailable = profile.data?.available;
  const count = projects.data?.length;

  useEffect(() => {
    if (serverAvailable === undefined || count === undefined || busy.current) return;
    const full = isAtCap(count);
    let next: boolean | null = null;
    if (full && serverAvailable) next = false;
    else if (!full && !serverAvailable && readAutoOff()) next = true;
    else if (!full && serverAvailable) writeAutoOff(false);
    if (next === null) return;

    busy.current = true;
    useAvailabilityStore.getState().setAvailable(next);
    writeAutoOff(!next);
    // The cap pauses offers as "busy"; a doer switching off by hand sends "away".
    setAvailability(next ? "available" : "busy")
      .then(() => {
        push(
          next
            ? { kind: "availability", title: "You are available again", body: "New offers can now reach you.", href: "/pool" }
            : {
                kind: "availability",
                title: "Set to Paused",
                body: "Availability is paused. New offers won't be sent until you resume.",
                href: "/work",
              },
        );
      })
      .catch(() => {
        useAvailabilityStore.getState().setAvailable(!next);
        writeAutoOff(false);
      })
      .finally(() => {
        busy.current = false;
        void queryClient.invalidateQueries({ queryKey: qk.profile() });
        void queryClient.invalidateQueries({ queryKey: qk.pool.all() });
      });
  }, [serverAvailable, count, push, queryClient]);
}
