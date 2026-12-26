import type { AuthSession, AuthUser } from "./api-client";
import { env } from "./env";

/**
 * The demo flag and the demo sign-in, kept small and separate from the sample data in
 * demo-data.ts. The auth provider loads with the very first page, so anything here is
 * downloaded by every visitor; the sample data is only fetched by the app's own pages.
 */

export function isDemo(): boolean {
  return env.demoMode;
}

export const DEMO_USER_ID = "5b1f0c3e-8a47-4d2b-9e6a-1c7d2f4a8b90";

const DEMO_USER: AuthUser = {
  id: DEMO_USER_ID,
  email: "shubham@example.com",
  role: "doer",
  fullName: "Shubham",
};

function demoSession(): AuthSession {
  return {
    accessToken: "demo",
    refreshToken: "demo",
    user: DEMO_USER,
  };
}

/*
 * Any email signs in, and there is no code to enter. The flag lives in
 * sessionStorage, so a reload keeps you signed in and closing the tab signs you out.
 */
const SIGNED_IN_KEY = "dolancer.demo.signedIn";
const authListeners = new Set<(session: AuthSession | null) => void>();

function readSignedIn(): boolean {
  try {
    if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(SIGNED_IN_KEY) === "true") {
      return true;
    }
  } catch {
    // Ignore restricted sessionStorage.
  }
  if (typeof document !== "undefined") {
    return /(?:^|;\s*)dolancer\.demo\.signedIn=1(?:;|$)/.test(document.cookie);
  }
  return false;
}

function writeSignedIn(signedIn: boolean): void {
  try {
    if (typeof sessionStorage !== "undefined") {
      if (signedIn) sessionStorage.setItem(SIGNED_IN_KEY, "true");
      else sessionStorage.removeItem(SIGNED_IN_KEY);
    }
  } catch {
    // Storage can be blocked.
  }
  if (typeof document !== "undefined") {
    if (signedIn) {
      document.cookie = `${SIGNED_IN_KEY}=1; Path=/; Max-Age=604800; SameSite=Lax`;
    } else {
      document.cookie = `${SIGNED_IN_KEY}=; Path=/; Max-Age=0; SameSite=Lax`;
    }
  }
}

function emitAuth(session: AuthSession | null): void {
  for (const listener of authListeners) listener(session);
}

export const demoAuth = {
  getSession(): AuthSession | null {
    return readSignedIn() ? demoSession() : null;
  },
  signIn(): void {
    writeSignedIn(true);
    emitAuth(demoSession());
  },
  signOut(): void {
    writeSignedIn(false);
    emitAuth(null);
  },
  onChange(listener: (session: AuthSession | null) => void): () => void {
    authListeners.add(listener);
    return () => {
      authListeners.delete(listener);
    };
  },
};
