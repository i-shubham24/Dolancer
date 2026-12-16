import type { DoerProject } from "@/types/domain";

/** Work the doer can do now: ready to start, or under way. */
const WORKABLE: DoerProject["status"][] = ["in_progress"];

export function pickUpNext(projects: DoerProject[]): DoerProject | null {
  const byDeadline = (a: DoerProject, b: DoerProject) => {
    if (!a.deliveryAt || !b.deliveryAt) return Number(!a.deliveryAt) - Number(!b.deliveryAt);
    return +new Date(a.deliveryAt) - +new Date(b.deliveryAt);
  };
  const workable = projects.filter((p) => WORKABLE.includes(p.status));
  return [...workable].sort(byDeadline)[0] ?? null;
}
