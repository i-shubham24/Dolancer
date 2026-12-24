import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { claimDeviceFor, purgeUserData } from "@/lib/session-purge";
import {
  api,
  clearStoredSession,
  getAccessToken,
  hasRefreshToken,
  isDoerRole,
  onAuthSessionChange,
  readStoredSession,
  setStoredSession,
  type AuthSession,
  type AuthUser,
} from "@/lib/api-client";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoAuth } from "@/lib/demo-load";

interface AuthContextValue {
  session: AuthSession | null;
  user: AuthUser | null;
  /** True until the initial session lookup settles. */
  loading: boolean;
  /** Role returned by /api/v1/auth/me (e.g. "doer", "user", "admin"). */
  role: string | null;
  /** True when the account is suspended (read-only access, offers and work disabled). */
  isSuspended: boolean;
}

const AuthContext = createContext<AuthContextValue>({
  session: null,
  user: null,
  loading: true,
  role: null,
  isSuspended: false,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const lastUser = useRef<string | null>(null);
  const [session, setSession] = useState<AuthSession | null>(() =>
    isDemo() ? null : readStoredSession(),
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    if (isDemo()) {
      let unsub = () => {};
      void loadDemoAuth().then(({ demoAuth }) => {
        if (!active) return;
        setSession(demoAuth.getSession());
        setLoading(false);
        unsub = demoAuth.onChange((next) => {
          if (active) setSession(next);
        });
      });
      return () => {
        active = false;
        unsub();
      };
    }

    const unsubscribe = onAuthSessionChange((next) => {
      if (!active) return;
      setSession(next);
      setLoading(false);
    });

    const bootstrap = async () => {
      // Nothing to restore: no access token in memory and no refresh token in this tab
      // (the backend has no cookie sessions yet), so skip the round trip that can only 401.
      if (!getAccessToken() && !hasRefreshToken()) {
        if (active) {
          setSession(null);
          setLoading(false);
        }
        return;
      }
      try {
        // Always try /auth/me first (auto-refreshes via sessionStorage refresh token or HTTP-only cookie).
        const me = await api.get<AuthUser>("/auth/me");
        if (!active) return;
        if (!isDoerRole(me?.role)) {
          clearStoredSession();
          setSession(null);
          return;
        }
        const current = readStoredSession();
        setStoredSession({
          accessToken: current?.accessToken ?? "",
          refreshToken: current?.refreshToken ?? null,
          user: { ...(current?.user ?? {}), ...me },
        });
      } catch {
        if (active) {
          clearStoredSession();
          setSession(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void bootstrap();

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // When an account signs out, or another one takes its place, drop everything the
  // last one left behind: cached pages and device-local drafts.
  useEffect(() => {
    const id = session?.user?.id ?? null;
    if (id && claimDeviceFor(id)) {
      queryClient.clear();
      window.location.reload();
      return;
    }
    const previous = lastUser.current;
    lastUser.current = id;
    if (!previous || previous === id) return;
    queryClient.clear();
    purgeUserData();
    window.location.replace(id ? "/start" : "/sign-in");
  }, [session, queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      role: isDemo() ? (session ? "doer" : null) : (isDoerRole(session?.user?.role) ? "doer" : null),
      isSuspended: (session?.user?.status ?? "").toUpperCase() === "SUSPENDED",
    }),
    [session, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
