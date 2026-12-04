import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { internalPath } from "@/lib/safe-next";
import { demo, demoRespond, isDemo } from "@/lib/demo-data";
import { qk } from "@/lib/query-keys";

const TEMPLATES: Record<string, string> = {
  quote_ready: "A task is being set up for you",
  payment_held: "Your task is ready to start",
  project_delivered: "Your work went to the final check",
  project_approved: "Your work was approved",
  revision_requested: "Changes requested",
  payout_released: "A payout reached your account",
  payout_failed: "A payout did not go through",
  message_posted: "New message from your supervisor",
  work_invite: "A supervisor has new work for you",
  offer_expiring: "An offer ends in 30 minutes",
  support_reply: "Support replied to your request",
  support_resolved: "Your support request is resolved",
  verification_approved: "You are verified",
  verification_rejected: "Verification needs another look",
};

export interface Notification {
  id: string;
  type: string;
  title: string;
  deepLink: string | null;
  readAt: string | null;
  createdAt: string;
}

interface NotificationDto {
  id: string;
  templateType?: string;
  template_type?: string;
  type?: string;
  deepLink?: string | null;
  deep_link?: string | null;
  readAt?: string | null;
  read_at?: string | null;
  createdAt?: string;
  created_at?: string;
}

export async function fetchNotifications(): Promise<Notification[]> {
  if (isDemo()) {
    return demoRespond(() =>
      demo.notifications.map((row) => ({
        id: row.id,
        type: row.template_type,
        title: TEMPLATES[row.template_type] ?? "Something happened on your work",
        deepLink: internalPath(row.deep_link),
        readAt: row.read_at,
        createdAt: row.created_at,
      })),
    );
  }

  const res = await api.get<{ items?: NotificationDto[] } | NotificationDto[]>("/notifications");
  const rows = Array.isArray(res) ? res : (res?.items ?? []);
  return rows.map((row) => {
    const type = row.templateType ?? row.template_type ?? row.type ?? "general";
    return {
      id: row.id,
      type,
      title: TEMPLATES[type] ?? "Something happened on your work",
      deepLink: internalPath(row.deepLink ?? row.deep_link ?? null),
      readAt: row.readAt ?? row.read_at ?? null,
      createdAt: row.createdAt ?? row.created_at ?? new Date().toISOString(),
    };
  });
}

export async function markAllRead(): Promise<void> {
  if (isDemo()) {
    return demoRespond(() => {
      const readAt = new Date().toISOString();
      for (const row of demo.notifications) row.read_at ??= readAt;
    });
  }

  await api.patch("/notifications/read-all", {});
}

export async function markRead(id: string): Promise<void> {
  if (isDemo()) {
    return demoRespond(() => {
      const row = demo.notifications.find((item) => item.id === id);
      if (row) row.read_at ??= new Date().toISOString();
    });
  }

  await api.patch(`/notifications/${encodeURIComponent(id)}/read`, {});
}

/** The alert list, shared by the Alerts page and the bell in the app shell. */
export function useNotifications() {
  return useQuery({ queryKey: qk.notifications.list(), queryFn: fetchNotifications, refetchInterval: 60_000 });
}
