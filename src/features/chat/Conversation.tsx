import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Send, Paperclip, MessagesSquare, Lock, RotateCcw, X } from "lucide-react";
import { Skeleton } from "@/components/brutal/Skeleton";
import { CARD } from "@/components/app/card-styles";
import { formatDayRelative, formatTime } from "@/features/calendar/dates";
import { cn } from "@/lib/cn";
import { qk } from "@/lib/query-keys";
import { toUserError } from "@/lib/user-error";
import { MAX_MESSAGE_LENGTH } from "@/lib/constants";
import { useAuth } from "@/providers/AuthProvider";
import { hasAbusiveWord } from "@/lib/abuse-words";
import { cleanText, CONTACT_HINT, looksLikeContactInfo } from "@/lib/input-safety";
import { fetchAttachmentBlobUrl, fetchChatMeta, markThreadRead, type ChatChannel, type ChatMessage } from "./api";
import { blockedCopy, heldCopy, readTarget } from "./thread";
import { addChatFiles, CHAT_ATTACHMENT_ACCEPT, formatBytes } from "./attachments";
import { useConversation } from "./useConversation";
import { VIRTUALIZE_ABOVE, VirtualMessageList } from "./VirtualMessageList";

/**
 * One conversation: a header, the messages, and the composer. The task page and the
 * inbox both use it, so a thread looks and behaves the same wherever it is opened.
 *
 * `threadId` is the project id; `channel` picks the client thread or the supervisor
 * thread. The server decides who may read and send, and its reason is shown when the
 * composer is off.
 */
export function Conversation({
  threadId,
  channel = "internal",
  header,
  label,
  fill = false,
  className,
  placeholder = "Message your supervisor",
  emptyText = "No messages yet. Ask your supervisor anything here.",
  renderOffer,
}: {
  threadId: string;
  channel?: ChatChannel;
  header: React.ReactNode;
  /** Accessible name for the whole conversation. */
  label: string;
  /** Fill the parent's height, with the messages scrolling inside. */
  fill?: boolean;
  className?: string;
  placeholder?: string;
  emptyText?: string;
  /** Draws an offer the supervisor shared, under the message that shared it. */
  renderOffer?: (offerId: string) => React.ReactNode;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const draftKey = `dolancer.chat.draft.${threadId}.${channel}`;

  const meta = useQuery({
    queryKey: qk.work.chatMeta(threadId),
    queryFn: () => fetchChatMeta(threadId),
  });
  const access = meta.data?.channels[channel];
  const canCompose = access ? access.canSend : true;

  const convo = useConversation(threadId, channel);
  const items = convo.messages;

  // Drafts survive a reload or a trip to another page, per thread and channel.
  const [hydratedFor, setHydratedFor] = useState<string | null>(null);
  useEffect(() => {
    if (hydratedFor === draftKey) return;
    let saved = "";
    try {
      saved = localStorage.getItem(draftKey) ?? "";
    } catch {
      // Private mode. Typing still works, it just will not persist.
    }
    setDraft(saved);
    setHydratedFor(draftKey);
  }, [draftKey, hydratedFor]);
  useEffect(() => {
    if (hydratedFor !== draftKey) return;
    try {
      if (draft) localStorage.setItem(draftKey, draft);
      else localStorage.removeItem(draftKey);
    } catch {
      // Private mode. Ignore.
    }
  }, [draftKey, draft, hydratedFor]);

  useEffect(() => {
    if (convo.error && convo.state === "ready") toast.error(convo.error);
  }, [convo.error, convo.state]);

  const lastId = items[items.length - 1]?.id ?? null;
  const virtual = items.length > VIRTUALIZE_ABOVE;

  // A new newest message scrolls to the bottom when the reader is already there.
  useEffect(() => {
    if (virtual) return;
    const list = scrollRef.current;
    if (!list || !atBottom.current) return;
    list.scrollTop = list.scrollHeight;
    const frame = requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [lastId, virtual]);

  // Read up to the newest message from someone else, a second after it is on screen
  // with the tab visible. The marker only moves forward, so a repeat is harmless.
  const target = convo.state === "ready" ? (readTarget(items)?.id ?? null) : null;
  const marked = useRef<string | null>(null);
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    if (!target || !visible || marked.current === target) return;
    const timer = window.setTimeout(() => {
      marked.current = target;
      markThreadRead(threadId, channel, target)
        .then(() => queryClient.invalidateQueries({ queryKey: qk.work.inbox() }))
        .catch(() => {
          marked.current = null;
        });
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [target, visible, threadId, channel, queryClient]);

  // Older history: keep the reader's place when a page is added above.
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const { hasMore, loadingOlder, loadOlder: fetchOlder } = convo;
  const loadOlder = useCallback(() => {
    const list = scrollRef.current;
    if (!list || !hasMore || loadingOlder) return;
    anchor.current = { height: list.scrollHeight, top: list.scrollTop };
    void fetchOlder();
  }, [hasMore, loadingOlder, fetchOlder]);
  useLayoutEffect(() => {
    const list = scrollRef.current;
    const saved = anchor.current;
    if (!list || !saved || loadingOlder) return;
    list.scrollTop = saved.top + (list.scrollHeight - saved.height);
    anchor.current = null;
  }, [items.length, loadingOlder]);

  const onScroll = () => {
    const list = scrollRef.current;
    if (!list) return;
    atBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    if (list.scrollTop < 120) loadOlder();
  };

  async function openAttachment(attachmentId: string) {
    try {
      const url = await fetchAttachmentBlobUrl(threadId, attachmentId);
      window.open(url, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      toast.error(toUserError(error, "Could not open that file."));
    }
  }

  const overLimit = draft.length > MAX_MESSAGE_LENGTH;
  const contactHint = looksLikeContactInfo(draft.trim());
  const canSend = canCompose && (draft.trim().length > 0 || files.length > 0) && !overLimit;

  function submit() {
    if (!canSend) return;
    atBottom.current = true;
    convo.send(draft, files);
    setDraft("");
    setFiles([]);
  }

  function pickFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    const result = addChatFiles(files, Array.from(list));
    setFiles(result.files);
    result.rejected.forEach((reason) => toast.error(reason));
    if (fileInput.current) fileInput.current.value = "";
  }

  const renderMessage = (message: ChatMessage, index: number) => {
    const prev = items[index - 1];
    const day = formatDayRelative(new Date(message.createdAt));
    const showDay = !prev || formatDayRelative(new Date(prev.createdAt)) !== day;
    const mine =
      typeof message.isOwn === "boolean" ? message.isOwn : Boolean(user?.id && message.authorId === user.id);
    const isSystem = message.kind === "system" || message.senderRole === "system";
    const local = message.local;
    const checking = mine && !local && message.state === "pending";
    const held = mine && message.state === "held";
    const attached = message.attachments ?? [];
    return (
      <div className={cn("transition-opacity duration-400", message.fading && "opacity-0")} data-message-id={message.id}>
        {showDay ? (
          <p className="my-3 text-center text-[10.5px] font-bold uppercase tracking-[0.08em] text-ink-3">{day}</p>
        ) : null}
        {isSystem ? (
          <div className="my-2 flex items-center gap-3 px-2" role="note">
            <span className="h-px flex-1 bg-line-subtle" aria-hidden="true" />
            <p className="text-center text-[11px] font-bold uppercase tracking-[0.06em] text-ink-3">{message.body}</p>
            <span className="h-px flex-1 bg-line-subtle" aria-hidden="true" />
          </div>
        ) : (
          <div className={cn("flex flex-col gap-2", mine ? "items-end" : "items-start")}>
            {!mine && message.senderLabel ? (
              <span className="px-1 text-[10.5px] font-bold text-ink-3">{message.senderLabel}</span>
            ) : null}
            <div
              className={cn(
                "max-w-[85%] rounded-2xl px-3.5 py-2.5 @xl:max-w-[70%]",
                mine ? "rounded-br-md bg-primary text-inverse" : "rounded-bl-md bg-white text-ink ring-1 ring-ink/[0.05]",
                (local || checking || held) && "opacity-60",
              )}
            >
              <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed">{message.body}</p>
              {attached.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  disabled={Boolean(local)}
                  onClick={() => void openAttachment(file.id)}
                  className={cn(
                    "mt-2 flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-bold",
                    mine ? "bg-white/15 hover:bg-white/25" : "bg-panel hover:bg-hover",
                  )}
                >
                  <Paperclip className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{file.filename}</span>
                  {file.sizeBytes ? <span className="ml-auto shrink-0 font-semibold opacity-70">{formatBytes(file.sizeBytes)}</span> : null}
                </button>
              ))}
              <p className={cn("mt-1 text-right text-[10.5px] font-semibold", mine ? "text-inverse/70" : "text-ink-3")}>
                {formatTime(new Date(message.createdAt))}
              </p>
            </div>
            {local === "sending" ? (
              <p className="px-1 text-right text-[11px] font-semibold italic text-ink-3">Sending...</p>
            ) : local === "queued" || local === "failed" ? (
              <div className="flex items-center gap-2 px-1 text-[11px] font-semibold">
                <span className={local === "failed" ? "text-danger-ink" : "text-ink-3"}>
                  {local === "failed" ? "Not sent." : "Waiting to send."}
                </span>
                <button
                  type="button"
                  onClick={() => message.clientMessageId && convo.retry(message.clientMessageId)}
                  className="inline-flex items-center gap-1 font-bold text-primary"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" /> Retry
                </button>
                <button
                  type="button"
                  onClick={() => message.clientMessageId && convo.discard(message.clientMessageId)}
                  className="inline-flex items-center gap-1 font-bold text-ink-3"
                  aria-label="Discard message"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            ) : checking ? (
              <p className="max-w-[85%] px-1 text-right text-[11px] font-semibold italic text-ink-3">
                Checking before delivery...
              </p>
            ) : held ? (
              <p className="max-w-[85%] px-1 text-right text-[11px] font-semibold text-warning-ink">
                {heldCopy(message.heldReason)}
              </p>
            ) : null}
            {message.offerId && renderOffer ? renderOffer(message.offerId) : null}
          </div>
        )}
      </div>
    );
  };

  return (
    <section aria-label={label} className={cn(CARD, "overflow-hidden p-0", fill ? "h-full min-h-[420px]" : "", className)}>
      {header}

      <div
        ref={scrollRef}
        onScroll={onScroll}
        className={cn(
          "@container flex-1 overflow-y-auto bg-panel/40 px-4 py-4",
          !virtual && "space-y-2.5",
          fill ? "min-h-0" : "max-h-[26rem] min-h-[12rem]",
        )}
      >
        {convo.state === "loading" ? (
          <>
            <Skeleton className="h-14 w-3/4 rounded-2xl" />
            <Skeleton className="ml-auto h-14 w-2/3 rounded-2xl" />
          </>
        ) : convo.state === "error" ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-8 text-center">
            <p className="text-sm font-bold">Messages did not load.</p>
            <button type="button" onClick={() => void convo.reload()} className="text-xs font-bold text-primary">
              Try again
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-8 text-center">
            <MessagesSquare className="h-6 w-6 text-ink-3" aria-hidden="true" />
            <p className="max-w-[16rem] text-xs font-semibold text-ink-muted">{emptyText}</p>
          </div>
        ) : (
          <>
            {hasMore ? (
              <div className="pb-2 text-center">
                <button
                  type="button"
                  onClick={loadOlder}
                  disabled={loadingOlder}
                  className="text-[11px] font-bold text-primary disabled:text-ink-3"
                >
                  {loadingOlder ? "Loading earlier messages..." : "Load earlier messages"}
                </button>
              </div>
            ) : null}
            {virtual ? (
              <VirtualMessageList
                count={items.length}
                getKey={(i) => items[i]?.id ?? String(i)}
                renderRow={(i) => {
                  const m = items[i];
                  return m ? renderMessage(m, i) : null;
                }}
                getScrollElement={() => scrollRef.current}
                lastKey={lastId ?? undefined}
                stickToBottom={() => atBottom.current}
                gap={10}
              />
            ) : (
              items.map((message, index) => <div key={message.id}>{renderMessage(message, index)}</div>)
            )}
          </>
        )}
      </div>

      {canCompose ? (
        <div className="border-t border-line-subtle bg-white p-3">
          {hasAbusiveWord(draft) ? (
            <p role="status" className="mb-2 rounded-xl bg-warning-bg px-3 py-2 text-xs font-semibold text-warning-ink">
              Please keep it respectful. Chats are monitored by our team.
            </p>
          ) : null}
          {files.length > 0 ? (
            <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="Files to send">
              {files.map((file, i) => (
                <li key={`${file.name}-${i}`} className="flex max-w-[14rem] items-center gap-1.5 rounded-full bg-panel px-2.5 py-1 text-[11.5px] font-bold">
                  <Paperclip className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{file.name}</span>
                  <span className="shrink-0 font-semibold text-ink-3">{formatBytes(file.size)}</span>
                  <button
                    type="button"
                    onClick={() => setFiles((list) => list.filter((_, j) => j !== i))}
                    aria-label={`Remove ${file.name}`}
                    className="shrink-0 text-ink-3 hover:text-ink"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex items-end gap-1 rounded-2xl bg-panel/70 p-1.5 pl-1.5 ring-1 ring-transparent focus-within:ring-primary/30">
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={CHAT_ATTACHMENT_ACCEPT}
              className="hidden"
              onChange={(event) => pickFiles(event.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              aria-label="Attach files"
              className="flex h-10 w-8 shrink-0 items-center justify-center text-ink-3 hover:text-ink"
            >
              <Paperclip className="h-4 w-4" aria-hidden="true" />
            </button>
            <textarea
              rows={1}
              value={draft}
              onChange={(event) => setDraft(cleanText(event.target.value, MAX_MESSAGE_LENGTH + 100))}
              onKeyDown={(event) => {
                // Enter sends on a pointer device; Shift+Enter makes a newline. On touch
                // the on-screen keyboard's Enter should insert a newline.
                if (event.key === "Enter" && !event.shiftKey && window.matchMedia("(pointer: fine)").matches) {
                  event.preventDefault();
                  submit();
                }
              }}
              placeholder={placeholder}
              aria-label={placeholder}
              maxLength={MAX_MESSAGE_LENGTH + 100}
              className="max-h-32 min-h-[40px] flex-1 resize-none bg-transparent py-2.5 text-[13.5px] font-medium text-ink outline-none [field-sizing:content] placeholder:text-ink-3"
            />
            <button
              type="button"
              disabled={!canSend}
              onClick={submit}
              aria-label="Send message"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-white transition-all hover:bg-primary-hover disabled:bg-ink/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {overLimit ? (
            <p className="mt-1.5 px-1 text-[11px] font-bold text-danger-ink">
              {draft.length - MAX_MESSAGE_LENGTH} characters over the limit
            </p>
          ) : contactHint ? (
            <p role="status" className="mt-1.5 px-1 text-[11px] font-semibold text-warning-ink">
              {CONTACT_HINT}
            </p>
          ) : null}
        </div>
      ) : (
        <div role="status" className="flex items-center gap-2 border-t border-line-subtle bg-panel px-4 py-3 text-[12px] font-semibold text-ink-muted">
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {blockedCopy(access?.blockedReason ?? null, channel)}
        </div>
      )}
    </section>
  );
}
