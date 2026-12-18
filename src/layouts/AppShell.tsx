import { useState, useEffect } from "react";
import { NavLink, Outlet, Link, useLocation } from "react-router-dom";
import { ScrollToTop } from "@/routes/ScrollToTop";
import {
  LayoutDashboard,
  Layers,
  Briefcase,
  MessageCircle,
  CalendarDays,
  Bell,
  ShieldCheck,
  GraduationCap,
  PencilRuler,
  Menu,
  X,
  LogOut,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Lock,
  BadgeCheck,
} from "lucide-react";
import { motion, AnimatePresence, useReducedMotion, type Variants } from "framer-motion";
import { cn } from "@/lib/cn";
import { preloadRoute } from "@/lib/preload";
import { CommandMenu } from "@/components/CommandMenu";
import { useAuth } from "@/providers/AuthProvider";
import { signOut } from "@/features/auth/api";
import { useAvailabilityAutopilot, useGateState, useProfile } from "@/features/dashboard/queries";
import { AvailabilityToggle } from "@/features/dashboard/AvailabilityToggle";
import { useNotifications } from "@/features/notifications/api";
import { useReminderAlerts } from "@/features/calendar/useReminderAlerts";
import { useNotificationPopups } from "@/features/notifications/useNotificationPopups";
import { PopupStack } from "@/features/notifications/PopupStack";
import { usePopupStore } from "@/stores/usePopupStore";
import { useUnreadChats } from "@/features/messages/queries";
import { LOCKED_PAGES, useDoerStage } from "@/features/home/steps";
import { Logo } from "@/components/ui/Logo";

type NavEntry = { to: string; label: string; icon: typeof LayoutDashboard; isNew?: boolean };

const NAV: NavEntry[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/work", label: "My work", icon: Briefcase },
  { to: "/messages", label: "Messages", icon: MessageCircle, isNew: true },
  { to: "/notifications", label: "Alerts", icon: Bell },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/pool", label: "Assigned offers", icon: Layers },
];

const SECONDARY: NavEntry[] = [
  { to: "/verification", label: "Verification", icon: ShieldCheck },
  { to: "/skills", label: "Skills", icon: PencilRuler },
  { to: "/training", label: "Training", icon: GraduationCap },
];


/** Nav items slide in one after another when the shell first appears. */
const navList: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.035, delayChildren: 0.05 } } };
const navEntry: Variants = {
  hidden: { opacity: 0, x: -12 },
  show: { opacity: 1, x: 0, transition: { duration: 0.35, ease: [0.16, 1, 0.3, 1] } },
};

function useUnreadCount(): number {
  const notifications = useNotifications();
  return (notifications.data ?? []).filter((item) => !item.readAt).length;
}

function NavItem({
  to,
  label,
  icon: Icon,
  isNew,
  badge,
  onNavigate,
  collapsed,
}: NavEntry & { badge?: number; onNavigate?: () => void; collapsed?: boolean }) {
  return (
    <NavLink
      to={to}
      onClick={onNavigate}
      onMouseEnter={() => preloadRoute(to)}
      onFocus={() => preloadRoute(to)}
      title={collapsed ? label : undefined}
      className={({ isActive }) =>
        cn(
          "group relative flex items-center rounded-[14px] px-3 py-2.5 text-[13.5px] font-semibold tracking-[-0.01em] transition-colors duration-200",
          "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary",
          collapsed ? "justify-center" : "gap-3",
          isActive
            ? "bg-white font-extrabold text-primary shadow-[0_2px_8px_-2px_rgba(15,23,42,0.12)]"
            : "text-ink-2 hover:bg-white/70 hover:text-ink",
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive ? (
            <motion.span
              layoutId="nav-indicator"
              className="absolute -left-4 bottom-2.5 top-2.5 w-1 rounded-r-full bg-primary"
              transition={{ type: "spring", stiffness: 500, damping: 40 }}
              aria-hidden="true"
            />
          ) : null}
          <Icon
            className={cn("h-[18px] w-[18px] shrink-0", isActive ? "text-primary" : "text-ink-2 group-hover:text-ink")}
            aria-hidden="true"
          />
          {!collapsed ? <span className="whitespace-nowrap">{label}</span> : null}
          {!collapsed && badge ? (
            <span className="ml-auto rounded-full bg-primary px-1.5 py-px text-[10.5px] font-extrabold text-white">
              {badge}
              <span className="sr-only"> unread</span>
            </span>
          ) : null}
          {!collapsed && !badge && isNew ? (
            <span className="ml-auto rounded-md bg-secondary-light px-1.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-secondary-hover">
              New
            </span>
          ) : null}
          {collapsed && badge ? (
            <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-danger-dot ring-2 ring-side" aria-hidden="true" />
          ) : null}
        </>
      )}
    </NavLink>
  );
}


function SidebarContent({
  onNavigate,
  collapsed,
  onToggleCollapsed,
}: {
  onNavigate?: () => void;
  collapsed?: boolean;
  onToggleCollapsed?: (collapsed: boolean) => void;
}) {
  const { user } = useAuth();
  const profile = useProfile();
  const unread = useUnreadCount();
  const unreadChats = useUnreadChats();
  const gate = useGateState();
  // Unknown until the readiness check answers: then the avatar shows neither mark.
  const verified = gate.data ? gate.data.kycDone : null;
  const { isLocked, isLockable, lockFor, loading: stageLoading } = useDoerStage();
  // Until the stage is known, pages that might be locked are left out, so the menu
  // does not show them and then fold them away.
  const shown = (item: NavEntry) => !isLocked(item.to) && !(stageLoading && isLockable(item.to));
  const nav = NAV.filter(shown);
  const secondary = SECONDARY.filter(shown);
  // Listed in the order they open: the setup pages, then the rest.
  const locked = [
    ...SECONDARY.filter((item) => isLocked(item.to)),
    ...LOCKED_PAGES.map((page) => NAV.find((item) => item.to === page.to && isLocked(item.to))).filter(
      (item): item is NavEntry => Boolean(item),
    ),
  ];

  const reduceMotion = useReducedMotion();
  const name = profile.data?.full_name?.trim() || user?.email || "Your account";
  const initial = (profile.data?.full_name?.trim()?.[0] ?? user?.email?.[0] ?? "D").toUpperCase();

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Scrollable upper navigation section */}
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide pr-0.5 space-y-3.5">
        <div className={cn("flex items-center px-1", collapsed ? "justify-center" : "justify-between")}>
          <Link to="/dashboard" onClick={onNavigate} className="flex shrink-0 items-center gap-2.5 overflow-hidden">
            <Logo size="md" className="rounded-[10px]" />
            {!collapsed ? (
              <span className="whitespace-nowrap text-xl font-extrabold tracking-[-0.04em]">Dolancer</span>
            ) : null}
          </Link>
          {!collapsed && onToggleCollapsed ? (
            <div className="hidden lg:flex items-center gap-1">
              <Link
                to="/notifications"
                onClick={onNavigate}
                onMouseEnter={() => preloadRoute("/notifications")}
                aria-label={unread > 0 ? `Alerts, ${unread} unread` : "Alerts"}
                className="relative flex h-8 w-8 items-center justify-center rounded-xl text-ink-2 transition-colors hover:bg-white hover:text-ink focus-visible:outline-2 focus-visible:outline-primary"
              >
                <BellIcon />
                {unread > 0 ? (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-danger-dot ring-2 ring-side" aria-hidden="true" />
                ) : null}
              </Link>
              <button
                type="button"
                onClick={() => onToggleCollapsed(true)}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="flex h-8 w-8 items-center justify-center rounded-xl text-ink-muted transition-colors hover:bg-white hover:text-ink focus-visible:outline-2 focus-visible:outline-primary"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>

        {/* In closed state, replace green dot with expand button. In open state, show Available toggle. */}
        {collapsed ? (
          onToggleCollapsed ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => onToggleCollapsed(false)}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-ink-2 shadow-[0_2px_8px_-2px_rgba(15,23,42,0.08)] ring-1 ring-ink/[0.05] transition-all hover:bg-white hover:text-primary hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : null
        ) : (
          <div>
            <AvailabilityToggle />
          </div>
        )}

        <motion.nav
          className="space-y-0.5"
          aria-label="Main"
          variants={navList}
          initial={reduceMotion ? false : "hidden"}
          animate="show"
        >
          {nav.map((item) => (
            <motion.div key={item.to} variants={navEntry}>
              <NavItem
                {...item}
                badge={
                  item.to === "/messages"
                    ? unreadChats
                    : item.to === "/notifications"
                      ? (unread > 0 ? unread : undefined)
                      : undefined
                }
                onNavigate={onNavigate}
                collapsed={collapsed}
              />
            </motion.div>
          ))}
        </motion.nav>

        {locked.length > 0 ? <LockedPages pages={locked} whenFor={(to) => lockFor(to)?.when} collapsed={collapsed} /> : null}

        <div className="mx-2 my-2.5 h-px bg-line-subtle/50" />

        <motion.nav
          className="space-y-0.5"
          aria-label="Additional"
          variants={navList}
          initial={reduceMotion ? false : "hidden"}
          animate="show"
        >
          {secondary.map((item) => (
            <motion.div key={item.to} variants={navEntry}>
              <NavItem {...item} onNavigate={onNavigate} collapsed={collapsed} />
            </motion.div>
          ))}
        </motion.nav>
      </div>

      {/* Fixed bottom profile box */}
      <div className="shrink-0 pt-3 border-t border-line-subtle/60 mt-1">
        <ProfileMenu name={name} initial={initial} unread={unread} verified={verified} collapsed={collapsed} onNavigate={onNavigate} />
      </div>
    </div>
  );
}

/**
 * The pages that open later, folded into one row so a new doer is not faced with a
 * menu of empty pages. Opening it lists each page and when it opens.
 */
function LockedPages({
  pages,
  whenFor,
  collapsed,
}: {
  pages: NavEntry[];
  whenFor: (to: string) => string | undefined;
  collapsed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const names = pages.map((page) => page.label.toLowerCase()).join(", ");

  if (collapsed) {
    return (
      <div className="flex justify-center" title={`${pages.length} more pages open later: ${names}`}>
        <span className="flex h-10 w-10 items-center justify-center rounded-[14px] border border-dashed border-line-card text-ink-3">
          <Lock className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only">{`${pages.length} more pages open later: ${names}`}</span>
        </span>
      </div>
    );
  }

  return (
    <div className="rounded-[14px] border border-dashed border-line-card">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 rounded-[14px] px-3 py-2.5 text-left transition-colors hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Lock className="h-[18px] w-[18px] shrink-0 text-ink-3" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-bold text-ink-2">
            {pages.length} more {pages.length === 1 ? "page" : "pages"}
          </span>
          <span className="block truncate text-[11.5px] font-semibold text-ink-3">{names.charAt(0).toUpperCase() + names.slice(1)}</span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-ink-3 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.ul
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden px-3"
          >
            {pages.map((page) => (
              <li key={page.to} className="flex items-start gap-3 border-t border-line-subtle/70 py-2.5">
                <page.icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-bold text-ink-2">{page.label}</span>
                  <span className="block text-[11.5px] font-semibold text-ink-3">
                    {whenFor(page.to)}
                  </span>
                </span>
              </li>
            ))}
          </motion.ul>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/**
 * The account card at the foot of the sidebar: it opens the profile, where Earnings,
 * Alerts, Refer and Support live as shortcuts. Once the doer is verified the avatar
 * carries a blue verified tick; until then a red dot says there is something to do.
 */
function ProfileMenu({
  name,
  initial,
  unread,
  verified,
  collapsed,
  onNavigate,
}: {
  name: string;
  initial: string;
  unread: number;
  /** null while the readiness check is loading. */
  verified: boolean | null;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const avatar = (
    <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--dl-card-yellow)] text-sm font-extrabold text-ink">
      {initial}
      {verified === true ? (
        <span className="absolute -bottom-1 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-white ring-2 ring-white">
          <BadgeCheck className="h-[18px] w-[18px] fill-primary text-white" strokeWidth={2.25} aria-hidden="true" />
        </span>
      ) : verified === false ? (
        <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-danger-dot ring-2 ring-white" aria-hidden="true" />
      ) : null}
    </span>
  );

  return (
    <div
      className={cn(
        "rounded-2xl border border-line-subtle/70 bg-white p-3 shadow-[0_2px_8px_-2px_rgba(15,23,42,0.06)] transition-all hover:border-line-subtle",
        collapsed && "flex justify-center p-2",
      )}
    >
      <Link
        to="/profile"
        onClick={onNavigate}
        onMouseEnter={() => preloadRoute("/profile")}
        title={collapsed ? "Your profile" : undefined}
        aria-label={`${name}${verified === true ? ", Verified" : verified === false ? ", not verified yet" : ""}, open your profile${unread > 0 ? `, ${unread} unread alerts` : ""}`}
        className="flex items-center gap-2.5 rounded-xl focus-visible:outline-2 focus-visible:outline-primary"
      >
        {avatar}
        {!collapsed ? (
          <span className="min-w-0 flex-1 whitespace-nowrap">
            <span className="block truncate text-sm font-extrabold tracking-[-0.01em] text-ink">
              {name}
              {verified === true ? <span className="sr-only"> Verified</span> : null}
            </span>
            <span className="block truncate text-xs font-semibold text-ink-muted">View profile</span>
          </span>
        ) : null}
      </Link>

      <div className={cn("mt-2.5 border-t border-line-subtle pt-2", collapsed && "flex justify-center")}>
        {/* Collapsed, it is an icon with its name kept for screen readers and the tooltip. */}
        <button
          type="button"
          onClick={() => void signOut()}
          title={collapsed ? "Sign out" : undefined}
          aria-label={collapsed ? "Sign out" : undefined}
          className={cn(
            "flex items-center gap-2 whitespace-nowrap rounded-xl text-xs font-bold text-ink-muted transition-colors hover:bg-danger-bg hover:text-danger-ink",
            collapsed ? "h-9 w-9 justify-center" : "min-h-[36px] w-full px-2 py-1.5",
          )}
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {collapsed ? null : "Sign out"}
        </button>
      </div>
    </div>
  );
}

function BellLink({ className }: { className?: string }) {
  const unread = useUnreadCount();
  return (
    <Link
      to="/notifications"
      onMouseEnter={() => preloadRoute("/notifications")}
      aria-label={unread > 0 ? `Alerts, ${unread} unread` : "Alerts"}
      className={cn(
        "relative flex h-11 w-11 items-center justify-center rounded-[14px] bg-white text-ink-2 ring-1 ring-ink/[0.05] transition-colors hover:text-ink",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        className,
      )}
    >
      <BellIcon />
      {unread > 0 ? (
        <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-danger-dot ring-2 ring-white" aria-hidden="true" />
      ) : null}
    </Link>
  );
}

/** The bell gives a small shake each time a pop-up arrives. */
function BellIcon() {
  const reduceMotion = useReducedMotion();
  const bumps = usePopupStore((state) => state.bumps);
  return (
    <motion.span
      key={bumps}
      className="flex"
      initial={false}
      animate={reduceMotion || bumps === 0 ? undefined : { rotate: [0, -16, 13, -9, 6, 0] }}
      transition={{ duration: 0.7, ease: "easeInOut" }}
      style={{ transformOrigin: "50% 10%" }}
    >
      <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
    </motion.span>
  );
}

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("sidebar-collapsed") === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!mobileOpen) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Escape closes the menu, as it does every other overlay.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = original;
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen]);

  useReminderAlerts();
  useNotificationPopups();
  useAvailabilityAutopilot();
  const onAlerts = location.pathname.startsWith("/notifications");

  const toggleCollapsed = (v: boolean) => {
    setCollapsed(v);
    try {
      localStorage.setItem("sidebar-collapsed", String(v));
    } catch {
      // Storage can be blocked. The choice then lasts until the next reload.
    }
  };

  return (
    <div className="app-shell min-h-dvh overflow-x-clip bg-panel lg:bg-frame">
      <ScrollToTop />
      <PopupStack />
      <CommandMenu />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:border focus:border-line-card focus:bg-[var(--dl-card-yellow)] focus:px-4 focus:py-2 focus:text-sm focus:font-extrabold"
      >
        Skip to content
      </a>

      {/* Mobile bar */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-ink/[0.06] bg-side/95 px-4 py-2.5 backdrop-blur-xl lg:hidden">
        <Link to="/dashboard" className="flex min-w-0 items-center gap-2">
          <Logo size="sm" className="rounded-lg" />
          <span className="hidden truncate text-lg font-extrabold tracking-[-0.04em] sm:block">Dolancer</span>
        </Link>
        <div className="flex shrink-0 items-center gap-2">
          {onAlerts ? null : <BellLink />}
          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-white ring-1 ring-ink/[0.05]"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {mobileOpen ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-40 lg:hidden"
          >
            <button
              type="button"
              aria-label="Close menu"
              className="absolute inset-0 h-full w-full cursor-default bg-ink/30 touch-none"
              onClick={() => setMobileOpen(false)}
            />
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.1}
              onDragEnd={(_e, { offset, velocity }) => {
                if (offset.x < -50 || velocity.x < -500) {
                  setMobileOpen(false);
                }
              }}
              className="absolute inset-y-0 left-0 flex w-[85%] max-w-xs flex-col overflow-y-auto overscroll-contain bg-side px-4 py-5 shadow-soft-lg scrollbar-hide"
            >
              <div className="flex-1">
                <SidebarContent onNavigate={() => setMobileOpen(false)} />
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="mx-auto flex w-full max-w-[1640px] 2xl:max-w-[1800px] gap-3.5 lg:p-3.5">
        <div className="sticky top-3.5 hidden h-[calc(100dvh-1.75rem)] shrink-0 lg:block">
          <aside
            className={cn(
              "flex h-full flex-col overflow-hidden rounded-3xl bg-side p-4 transition-[width] duration-300 ease-in-out",
              collapsed ? "w-[84px]" : "w-60",
            )}
          >
            <SidebarContent collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
          </aside>
        </div>

        <main id="main" className="min-w-0 flex-1 px-4 py-5 lg:min-h-[calc(100dvh-1.75rem)] lg:rounded-3xl lg:bg-panel lg:px-6 lg:py-5">
          {/* Each page eases in as you move between them, like the reel's screen changes. */}
          {/* Threads under /messages share the same key so switching chats does not remount the page. */}
          <motion.div
            key={location.pathname.startsWith("/messages") ? "/messages" : location.pathname}
            initial={reduceMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className={location.pathname.startsWith("/messages") ? "h-full" : undefined}
          >
            <Outlet />
          </motion.div>
        </main>
      </div>
    </div>
  );
}
