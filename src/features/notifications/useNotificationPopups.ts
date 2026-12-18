import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/query-keys";
import { useNotificationStream } from "@/lib/realtime";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { useAuth } from "@/providers/AuthProvider";
import { popupKindFor, usePopupStore } from "@/stores/usePopupStore";
import { useNotifications } from "./api";

const DEMO_EVENT_AFTER_MS = 25_000;
const DEMO_INVITE_AFTER_MS = 60_000;
const DEMO_FLAG = "dolancer.demo.eventShown";
const DEMO_INVITE_FLAG = "dolancer.demo.inviteShown";

/**
 * What to refetch for an account-wide socket event. Read on another device, a project
 * change or lost access moves unread counts; a new alert (new messages are batched
 * into one) means the alerts and the inbox both changed.
 */
export function queriesForAccountEvent(event?: string): ReadonlyArray<readonly unknown[]> {
  if (event === "chat:read" || event === "project:updated" || event === "chat:access-revoked") {
    return [qk.work.inbox()];
  }
  return [qk.notifications.all(), qk.work.inbox()];
}

/**
 * Turns new alerts into pop-ups, wherever the doer is in the app.
 *
 * The first list that loads is treated as already seen, so opening the app never
 * replays old alerts; only ones that arrive afterwards pop up. New ones come in
 * over the private realtime channel, with a light poll behind it.
 */
export function useNotificationPopups() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const notifications = useNotifications();
  const push = usePopupStore((state) => state.push);
  const seen = useRef<Set<string> | null>(null);

  const refresh = useCallback(
    (event?: string) => {
      for (const queryKey of queriesForAccountEvent(event)) void queryClient.invalidateQueries({ queryKey });
    },
    [queryClient],
  );
  useNotificationStream(user?.id ?? null, refresh);

  useEffect(() => {
    const items = notifications.data;
    if (!items) return;
    if (seen.current === null) {
      seen.current = new Set(items.map((item) => item.id));
      return;
    }
    for (const item of [...items].reverse()) {
      if (seen.current.has(item.id)) continue;
      seen.current.add(item.id);
      if (item.readAt) continue;
      push({ id: item.id, kind: popupKindFor(item.type), title: item.title, href: item.deepLink });
    }
  }, [notifications.data, push]);

  // The demo has no server to send anything, so once per visit it plays one
  // supervisor message, to show what a live alert looks like.
  useEffect(() => {
    if (!isDemo()) return;
    try {
      if (sessionStorage.getItem(DEMO_FLAG)) return;
    } catch {
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(DEMO_FLAG, "1");
      } catch {
        // Storage blocked: it may play again next visit, which is harmless.
      }
      void loadDemoData().then(({ demoSimulateEvent }) => {
        demoSimulateEvent();
        refresh();
        void queryClient.invalidateQueries({ queryKey: qk.work.all() });
      });
    }, DEMO_EVENT_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [refresh, queryClient]);

  // And once, a little later, a supervisor starts a chat about new work.
  useEffect(() => {
    if (!isDemo()) return;
    try {
      if (sessionStorage.getItem(DEMO_INVITE_FLAG)) return;
    } catch {
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(DEMO_INVITE_FLAG, "1");
      } catch {
        // Storage blocked: harmless, it may play again next visit.
      }
      void loadDemoData().then(({ demoSimulateInvite }) => {
        if (!demoSimulateInvite()) return;
        refresh();
        void queryClient.invalidateQueries({ queryKey: qk.work.inbox() });
      });
    }, DEMO_INVITE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [refresh, queryClient]);
}
