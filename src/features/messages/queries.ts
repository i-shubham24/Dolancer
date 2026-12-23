import { useQuery } from "@tanstack/react-query";
import { qk } from "@/lib/query-keys";
import { fetchInbox } from "@/features/chat/api";

/** Every conversation with server unread counts. Live updates refetch it; the poll is a backstop. */
export function useInbox() {
  return useQuery({ queryKey: qk.work.inbox(), queryFn: fetchInbox, refetchInterval: 60_000 });
}

/** Unread messages across every conversation, for the nav badge. */
export function useUnreadChats(): number {
  return useInbox().data?.totalUnread ?? 0;
}
