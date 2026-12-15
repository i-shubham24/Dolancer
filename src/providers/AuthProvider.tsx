import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { claimDeviceFor, purgeUserData } from "@/lib/session-purge";
import {
  api,
  clearStoredSession,
  isDoerRole,
  onAuthSessionChange,
  readStoredSession,
  refreshAccessToken,
  setStoredSession,
  type AuthSession,
  type AuthUser,
} from "@/lib/api-client";
import { demoAuth, isDemo } from "@/lib/demo-auth";

interface AuthContextValue {
  session: AuthSession | null;
  user: AuthUser | null;
  /** True until the initial session lookup settles. */
  loading: boolean;
  /** Role returned by /api/v1/auth/me (e.g. "doer", "user", "admin"). */
  role: string | null;
}

const AuthContext = createContext<AuthContextValue>({
  session: null,
  user: null,
  loading: true,
  role: null,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const lastUser = useRef<string | null>(null);
  const [session, setSession] = useState<AuthSession | null>(() =>
    isDemo() ? demoAuth.getSession() : readStoredSession(),
  );
  const [loading, setLoading] = useState(() => !isDemo());

  useEffect(() => {
    if (isDemo()) return demoAuth.onChange(setSession);

    let active = true;
    const unsubscribe = onAuthSessionChange((next) => {
      if (!active) return;
      setSession(next);
      setLoading(false);
    });

    const bootstrap = async () => {
      try {
        let current = readStoredSession();
        if (!current) {
          const token = await refreshAccessToken();
          if (token) current = readStoredSession();
        }
        if (current?.accessToken) {
          const me = await api.get<AuthUser>("/auth/me");
          if (!active) return;
          if (!isDoerRole(me?.role)) {
            clearStoredSession();
            setSession(null);
            return;
          }
          setStoredSession({
            ...current,
            user: { ...current.user, ...me },
          });
        } else if (active) {
          setSession(null);
        }
      } catch {
        if (active) clearStoredSession();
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
    }),
    [session, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
