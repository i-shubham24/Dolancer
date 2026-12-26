import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton, LoadingAnnounce } from "@/components/brutal/Skeleton";
import { CARD } from "@/components/app/card-styles";
import { SupervisorAvatar } from "@/components/app/SupervisorAvatar";
import { cn } from "@/lib/cn";
import { qk } from "@/lib/query-keys";
import { ApiError } from "@/lib/api-client";
import { fetchChatMeta, type ChatChannel } from "./api";
import { Conversation } from "./Conversation";
import { defaultChannel, readableChannels } from "./thread";

/** The task chat header. */
export function SupervisorHeader({ category, channel = "internal" }: { category?: string; channel?: ChatChannel }) {
  return (
    <div className="flex items-center gap-3 border-b border-line-subtle px-4 py-3.5">
      <SupervisorAvatar category={category} size="sm" />
      <div className="min-w-0">
        <h2 className="text-[15px] font-extrabold tracking-[-0.02em]">{channel === "client" ? "Client chat" : "Supervisor chat"}</h2>
        <p className="text-[11.5px] font-semibold text-ink-muted">
          {channel === "client"
            ? "The client, your supervisor and the other experts on this task"
            : "Only you and your supervisor see this"}
        </p>
      </div>
    </div>
  );
}

const TAB_LABEL: Record<ChatChannel, string> = { client: "Client", internal: "Supervisor" };

/** Client and Supervisor tabs, shown only when the doer may read both threads. */
export function ChannelTabs({
  channels,
  value,
  onChange,
  unread,
}: {
  channels: ChatChannel[];
  value: ChatChannel;
  onChange: (channel: ChatChannel) => void;
  unread?: Partial<Record<ChatChannel, number>>;
}) {
  if (channels.length < 2) return null;
  return (
    <div role="tablist" aria-label="Conversation" className="flex gap-1 border-b border-line-subtle bg-white px-3 py-2">
      {channels.map((channel) => {
        const count = unread?.[channel] ?? 0;
        return (
          <button
            key={channel}
            type="button"
            role="tab"
            aria-selected={value === channel}
            onClick={() => onChange(channel)}
            className={cn(
              "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-bold",
              value === channel ? "bg-primary text-inverse" : "text-ink-2 hover:bg-panel",
            )}
          >
            {TAB_LABEL[channel]}
            {count > 0 && value !== channel ? (
              <span className="rounded-full bg-primary px-1.5 text-[10px] font-extrabold text-inverse" aria-label={`${count} unread`}>
                {count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * One project's chat with its two threads: the client thread (client, supervisor and
 * the experts) and the supervisor thread (experts and supervisor only). The client tab
 * is the default once work is underway; before that only the supervisor thread opens.
 */
export function ProjectChat({
  projectId,
  header,
  label,
  fill = false,
  className,
  unread,
  initialChannel,
  renderOffer,
}: {
  projectId: string;
  /** Drawn above the tabs; given the open channel. */
  header: (channel: ChatChannel) => React.ReactNode;
  label: string;
  fill?: boolean;
  className?: string;
  unread?: Partial<Record<ChatChannel, number>>;
  initialChannel?: ChatChannel;
  renderOffer?: (offerId: string) => React.ReactNode;
}) {
  const meta = useQuery({
    queryKey: qk.work.chatMeta(projectId),
    queryFn: () => fetchChatMeta(projectId),
    enabled: Boolean(projectId),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
  const [picked, setPicked] = useState<ChatChannel | null>(null);

  if (meta.isLoading) {
    return (
      <div className={cn(CARD, "gap-3", fill && "h-full", className)}>
        <LoadingAnnounce label="Loading your conversation" />
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-16 w-3/4 rounded-2xl" />
        <Skeleton className="ml-auto h-16 w-2/3 rounded-2xl" />
      </div>
    );
  }

  const channels = meta.data ? readableChannels(meta.data) : [];
  if (!meta.data || channels.length === 0) {
    const missing = !meta.isError || (meta.error instanceof ApiError && meta.error.status === 404);
    return (
      <div className={cn(CARD, "items-center justify-center gap-3 py-10 text-center", fill && "h-full", className)}>
        <p className="text-sm font-bold">{missing ? "There is no conversation for this task yet." : "The conversation did not load."}</p>
        {!missing ? (
          <Button variant="outline" size="sm" onClick={() => void meta.refetch()}>
            Try again
          </Button>
        ) : null}
      </div>
    );
  }

  const fallback = initialChannel && channels.includes(initialChannel) ? initialChannel : defaultChannel(meta.data);
  const channel = picked && channels.includes(picked) ? picked : fallback;

  return (
    <Conversation
      key={`${projectId}:${channel}`}
      threadId={projectId}
      channel={channel}
      header={
        <>
          {header(channel)}
          <ChannelTabs channels={channels} value={channel} onChange={setPicked} unread={unread} />
        </>
      }
      label={label}
      fill={fill}
      className={className}
      placeholder={channel === "client" ? "Message the client" : "Message your supervisor"}
      emptyText={
        channel === "client"
          ? "No messages yet. Questions and updates for the client go here."
          : "No messages yet. Send your supervisor updates and questions here."
      }
      renderOffer={renderOffer}
    />
  );
}

/** The chat on the task page. */
export function ChatPanel({
  projectId,
  category,
  fill = false,
  className,
}: {
  projectId: string;
  category?: string;
  /** Fill the parent's height, with the messages scrolling inside. */
  fill?: boolean;
  className?: string;
}) {
  return (
    <ProjectChat
      projectId={projectId}
      header={(channel) => <SupervisorHeader category={category} channel={channel} />}
      label="Project discussion"
      fill={fill}
      className={className}
    />
  );
}
