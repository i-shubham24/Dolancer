import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isDemo } from "@/lib/demo-data";
import { track } from "@/lib/analytics";
import { qk } from "@/lib/query-keys";
import { fetchPool, claimProject, declineOffer, type PoolSort } from "./api";

export function usePool(sort: PoolSort) {
  return useQuery({
    queryKey: [...qk.pool.list(), sort],
    queryFn: () => fetchPool({ sort }),
    // Polling fallback until live offer:new / offer:withdrawn / offer:expired socket events land.
    refetchInterval: isDemo() ? false : 30_000,
  });
}

/**
 * Accepting an assigned offer.
 *
 * On success the offer list and the work list are invalidated, because acceptance
 * changes both: the offer leaves the assigned list and appears in active work, which also
 * moves the concurrency count and can trigger the auto-flip to At capacity.
 */
export function useClaimProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: claimProject,
    onSuccess: (result) => {
      if (!result.ok) {
        // A rejection is a legitimate outcome, not a failure. The offer is no longer available.
        toast.warning(result.message);
      } else {
        track("offer_accepted", { minutes_to_accept: 0 });
        toast.success("Accepted. It is in your work now.");
      }
      void queryClient.invalidateQueries({ queryKey: qk.pool.all() });
      void queryClient.invalidateQueries({ queryKey: qk.work.all() });
      void queryClient.invalidateQueries({ queryKey: qk.profile() });
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });
}

/** Declining a direct offer. The offer leaves the list either way. */
export function useDeclineOffer() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: declineOffer,
    onSuccess: (result, variables) => {
      if (!result.ok) {
        toast.warning(result.message);
      } else {
        track("offer_declined", { reason: variables.reason?.trim() || "not_specified" });
        toast.success("Declined. Your supervisor has been told.");
      }
      void queryClient.invalidateQueries({ queryKey: qk.pool.all() });
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });
}
