import { useQuery } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/api-client";
import { internalPath } from "@/lib/safe-next";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { qk } from "@/lib/query-keys";

const TEMPLATES: Record<string, string> = {
  quote_ready: "A task is being set up for you",
  payment_held: "Your task is ready to start",
  project_delivered: "Your work went to the final check",
  project_approved: "Your work was approved",
  revision_requested: "Changes requested",
  payout_released: "A payout reached your account",
  payout_sent: "A payout reached your account",
  payout_failed: "A payout did not go through",
  message_posted: "New message from your supervisor",
  message_new: "New message from your supervisor",
  work_invite: "A supervisor has new work for you",
  offer_new: "A supervisor has a new project offer for you",
  offer_expiring: "An offer ends in 30 minutes",
  working_link_ready: "Your workspace link is ready",
  level_up: "You reached the next Dolancer level",
  support_reply: "Support replied to your request",
  support_resolved: "Your support request is resolved",
  verification_approved: "You are verified",
  verification_rejected: "Verification needs another look",
  referral_bonus_earned: "You earned a referral bonus",
};

export interface Notification {
  id: string;
  type: string;
  title: string;
  message?: string | null;
  deepLink: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPreferences {
  emailEnabled: boolean;
  pushEnabled: boolean;
  /** False while the backend has no doer preferences endpoint (NT-006). */
  available: boolean;
}

interface NotificationDto {
  id: string;
  templateType?: string;
  template_type?: string;
  type?: string;
  title?: string;
  message?: string;
  deepLink?: string | null;
  deep_link?: string | null;
  actionRoute?: string | null;
  isRead?: boolean;
  readAt?: string | null;
  read_at?: string | null;
  createdAt?: string;
  created_at?: string;
}

export async function fetchNotifications(): Promise<Notification[]> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() =>
      demo.notifications.map((row) => ({
        id: row.id,
        type: row.template_type,
        title: TEMPLATES[row.template_type] ?? "Something happened on your work",
        message: null,
        deepLink: internalPath(row.deep_link),
        readAt: row.read_at,
        createdAt: row.created_at,
      })),
    );
  }

  const res = await api.get<
    { notifications?: NotificationDto[]; items?: NotificationDto[] } | NotificationDto[]
  >("/notifications");
  const rows = Array.isArray(res) ? res : (res?.notifications ?? res?.items ?? []);
  return rows.map((row) => {
    const type = row.type ?? row.templateType ?? row.template_type ?? "general";
    const readAt = row.readAt ?? row.read_at ?? (row.isRead ? (row.createdAt ?? new Date().toISOString()) : null);
    return {
      id: row.id,
      type,
      title: row.title || TEMPLATES[type] || "Something happened on your work",
      message: row.message ?? null,
      deepLink: internalPath(row.deepLink ?? row.deep_link ?? row.actionRoute ?? null),
      readAt,
      createdAt: row.createdAt ?? row.created_at ?? new Date().toISOString(),
    };
  });
}

export async function markAllRead(): Promise<void> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      const readAt = new Date().toISOString();
      for (const row of demo.notifications) row.read_at ??= readAt;
    });
  }

  await api.patch("/notifications/read-all", {});
}

export async function markRead(id: string): Promise<void> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      const row = demo.notifications.find((item) => item.id === id);
      if (row) row.read_at ??= new Date().toISOString();
    });
  }

  await api.patch(`/notifications/${encodeURIComponent(id)}/read`, {});
}

let demoPrefs: NotificationPreferences = { emailEnabled: true, pushEnabled: false, available: true };

/**
 * NT-006 shape: `GET` returns `{ inApp: { enabled, locked }, email, push }` for a doer,
 * `PUT` takes `{ email, push }`. Today the endpoint is client-only (`@Roles(CLIENT)`),
 * so a doer gets 403 and the card says the settings are not available yet instead of
 * showing switches that save nothing.
 */
export interface NotificationPreferencesDto {
  inApp?: { enabled?: boolean; locked?: boolean };
  email?: boolean;
  push?: boolean;
}

export function mapNotificationPreferences(dto: NotificationPreferencesDto | null | undefined): NotificationPreferences {
  return { emailEnabled: dto?.email ?? true, pushEnabled: dto?.push ?? false, available: true };
}

export async function fetchNotificationPreferences(): Promise<NotificationPreferences> {
  if (isDemo()) {
    const { demoRespond } = await loadDemoData();
    return demoRespond(() => demoPrefs);
  }
  try {
    return mapNotificationPreferences(await api.get<NotificationPreferencesDto>("/users/me/notification-preferences"));
  } catch (cause) {
    if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404 || cause.status === 501)) {
      return { emailEnabled: true, pushEnabled: false, available: false };
    }
    throw cause;
  }
}

export async function updateNotificationPreferences(next: NotificationPreferences): Promise<NotificationPreferences> {
  if (isDemo()) {
    const { demoRespond } = await loadDemoData();
    return demoRespond(() => {
      demoPrefs = { ...next, available: true };
      return demoPrefs;
    });
  }
  if (!next.available) throw new Error("Notification settings are not available yet.");
  await api.put("/users/me/notification-preferences", { email: next.emailEnabled, push: next.pushEnabled });
  return next;
}

/** The alert list, shared by the Alerts page and the bell in the app shell. */
export function useNotifications() {
  return useQuery({ queryKey: qk.notifications.list(), queryFn: fetchNotifications, refetchInterval: 60_000 });
}
