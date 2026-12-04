import QRCode from "qrcode";
import {
  ApiError,
  api,
  clearStoredSession,
  readStoredSession,
  refreshAccessToken,
  setStoredSession,
  type AuthUser,
} from "@/lib/api-client";
import { demo, demoAuth, demoRespond, isDemo } from "@/lib/demo-data";

/**
 * Auth flows targeting NestJS `/api/v1/auth/*` and `/api/v1/doer/profile`.
 *
 * Sign-in uses email OTP (`LOGIN` / `DOLANCER_SIGNUP`). Google social sign-in checks
 * `/auth/social` and handles `501 Not Implemented` gracefully until server-side ID
 * token verification lands.
 */

export async function sendEmailOtp(
  email: string,
  shouldCreateUser: boolean,
): Promise<void> {
  await api.post(
    "/auth/request-code",
    {
      email,
      purpose: shouldCreateUser ? "DOLANCER_SIGNUP" : "LOGIN",
    },
    { skipAuth: true, skipRefresh: true },
  );
}

interface VerifyCodeResponse {
  accessToken: string;
  refreshToken?: string | null;
  user?: AuthUser;
  requiresTwoFactor?: boolean;
  twoFactorRequired?: boolean;
  mfaRequired?: boolean;
}

export async function verifyEmailOtp(email: string, token: string): Promise<void> {
  const res = await api.post<VerifyCodeResponse>(
    "/auth/verify-code",
    { email, code: token },
    { skipAuth: true, skipRefresh: true },
  );

  if (!res?.accessToken) {
    throw new Error("Could not complete sign-in.");
  }

  let user = res.user;
  const pending2fa = Boolean(res.requiresTwoFactor || res.twoFactorRequired || res.mfaRequired);

  if (!user?.id) {
    setStoredSession({
      accessToken: res.accessToken,
      refreshToken: res.refreshToken ?? null,
      user: {
        id: "pending",
        email,
        role: "doer",
        twoFactorEnabled: pending2fa,
        mfaVerified: !pending2fa,
      },
    });
    const me = await api.get<AuthUser>("/auth/me");
    user = me;
  }

  setStoredSession({
    accessToken: res.accessToken,
    refreshToken: res.refreshToken ?? null,
    user: {
      ...user,
      twoFactorEnabled: Boolean(user.twoFactorEnabled || pending2fa),
      mfaVerified: pending2fa ? false : (user.mfaVerified ?? true),
    },
  });
}

export async function signInWithGoogle(): Promise<void> {
  try {
    const res = await api.post<{ url?: string }>(
      "/auth/social",
      { provider: "google" },
      { skipAuth: true, skipRefresh: true },
    );
    if (res?.url) {
      window.location.assign(res.url);
      return;
    }
    throw new Error("Google sign-in is not available yet. Use an email code above.");
  } catch (cause) {
    if (cause instanceof ApiError && (cause.status === 501 || cause.status === 404)) {
      throw new Error("Google sign-in is coming soon. Please sign in with your email code above.");
    }
    throw cause;
  }
}

export async function forgotPassword(email: string): Promise<void> {
  if (isDemo()) {
    await demoRespond(() => null);
    return;
  }
  await api.post("/auth/forgot-password", { email }, { skipAuth: true, skipRefresh: true });
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  if (isDemo()) {
    await demoRespond(() => null);
    return;
  }
  await api.post("/auth/reset-password", { token, newPassword }, { skipAuth: true, skipRefresh: true });
}

export async function refreshAuthSession(): Promise<void> {
  if (isDemo()) return;
  await refreshAccessToken();
}

/** Demo mode only. Signs in as the sample doer. */
export function signInDemo(): void {
  demoMfa.passed = false;
  saveDemoMfa();
  demoAuth.signIn();
}

export async function signOut(): Promise<void> {
  if (isDemo()) {
    demoAuth.signOut();
    return;
  }
  try {
    await api.post("/auth/logout", {}, { skipRefresh: true });
  } catch {
    // Always clear client session even if the server request fails.
  } finally {
    clearStoredSession();
  }
}

interface DoerProfileDto {
  fullName?: string | null;
  whatsapp?: string | null;
  country?: string | null;
  available?: boolean;
}

/** Country is set once at signup and drives currency, tax and timezone. */
export async function fetchMyCountry(): Promise<string | null> {
  if (isDemo()) return demoRespond(() => demo.profile.country);
  const profile = await api.get<DoerProfileDto>("/doer/profile");
  const value = profile?.country;
  if (!value || value === "XX") return null;
  return value;
}

/**
 * Where to go once signed in: the country step first if it was never done (it sets
 * currency, tax and timezone), otherwise where the person was heading. A failed read
 * must not strand anyone, so it falls through to the destination.
 */
export async function destinationAfterSignIn(next: string): Promise<string> {
  try {
    const country = await fetchMyCountry();
    return country ? next : `/onboarding/country?next=${encodeURIComponent(next)}`;
  } catch {
    return next;
  }
}

export async function setMyCountry(code: string): Promise<void> {
  if (isDemo()) {
    return demoRespond(() => {
      demo.profile.country = code.toUpperCase();
    });
  }
  await api.put("/doer/profile/country", { country: code.toUpperCase() });
}

export async function updateProfileBasics(input: {
  fullName: string;
  whatsapp: string | null;
}): Promise<void> {
  if (isDemo()) {
    return demoRespond(() => {
      demo.profile.full_name = input.fullName;
      demo.profile.whatsapp = input.whatsapp;
    });
  }
  await api.patch("/doer/profile", {
    fullName: input.fullName,
    whatsapp: input.whatsapp,
  });
}

/**
 * The demo's authenticator, kept for the visit so turning 2FA on and signing in again
 * can be tried end to end.
 */
type DemoMfa = { factor: { id: string; status: "unverified" | "verified" } | null; passed: boolean };
const DEMO_MFA_KEY = "dolancer.demo.mfa";

function readDemoMfa(): DemoMfa {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DEMO_MFA_KEY) ?? "null") as DemoMfa | null;
    if (saved && typeof saved === "object") return { factor: saved.factor ?? null, passed: Boolean(saved.passed) };
  } catch {
    // Unreadable or blocked: start without 2FA.
  }
  return { factor: null, passed: false };
}

const demoMfa: DemoMfa = readDemoMfa();

function saveDemoMfa(): void {
  try {
    sessionStorage.setItem(DEMO_MFA_KEY, JSON.stringify(demoMfa));
  } catch {
    // Storage blocked.
  }
}

interface TwoFactorSetupResponse {
  secret: string;
  qrCode?: string;
  qrCodeDataUrl?: string;
  uri?: string;
  otpauthUrl?: string;
}

/**
 * Multi-Factor Authentication (MFA / TOTP)
 * Calls POST /api/v1/auth/2fa/setup
 */
export async function enrollMfaTotp(): Promise<{
  id: string;
  type: "totp";
  totp: { qr_code: string; secret: string; uri: string };
}> {
  if (isDemo()) {
    const uri = "otpauth://totp/Dolancer:demo@dolancer.com?secret=DEMOAUTHENTICATORSECRET123&issuer=Dolancer";
    let qr_code = "";
    try {
      qr_code = await QRCode.toDataURL(uri, {
        margin: 1,
        width: 256,
        color: { dark: "#0f172a", light: "#ffffff" },
      });
    } catch {
      qr_code = "";
    }
    demoMfa.factor = { id: "demo-mfa-factor", status: "unverified" };
    saveDemoMfa();
    return {
      id: "demo-mfa-factor",
      type: "totp",
      totp: { qr_code, secret: "DEMOAUTHENTICATORSECRET123", uri },
    };
  }

  const res = await api.post<TwoFactorSetupResponse>("/auth/2fa/setup", {});
  const uri = res.otpauthUrl || res.uri || "";
  let qr_code = res.qrCodeDataUrl || res.qrCode || "";
  if (!qr_code && uri) {
    try {
      qr_code = await QRCode.toDataURL(uri, {
        margin: 1,
        width: 256,
        color: { dark: "#0f172a", light: "#ffffff" },
      });
    } catch {
      qr_code = "";
    }
  }
  return {
    id: "totp",
    type: "totp",
    totp: {
      qr_code,
      secret: res.secret,
      uri,
    },
  };
}

export async function verifyMfaChallenge(factorId: string, code: string): Promise<void> {
  if (isDemo()) {
    await demoRespond(() => null);
    if (!/^\d{6}$/.test(code)) throw new Error("Enter the 6-digit code from your app.");
    if (demoMfa.factor?.id === factorId) demoMfa.factor.status = "verified";
    demoMfa.passed = true;
    saveDemoMfa();
    return;
  }

  const isLoginChallenge = factorId === "login-challenge";
  const endpoint = isLoginChallenge ? "/auth/2fa/validate" : "/auth/2fa/enable";
  const res = await api.post<{ accessToken?: string; refreshToken?: string | null; user?: AuthUser }>(endpoint, {
    code,
  });

  const current = readStoredSession();
  if (current) {
    setStoredSession({
      accessToken: res?.accessToken || current.accessToken,
      refreshToken: res?.refreshToken ?? current.refreshToken ?? null,
      user: {
        ...current.user,
        ...(res?.user ?? {}),
        twoFactorEnabled: true,
        mfaVerified: true,
      },
    });
  }
}

export async function unenrollMfa(factorId: string): Promise<void> {
  if (isDemo()) {
    if (demoMfa.factor?.id === factorId) demoMfa.factor = null;
    saveDemoMfa();
    return;
  }

  await api.delete("/auth/2fa");
  const current = readStoredSession();
  if (current) {
    setStoredSession({
      ...current,
      user: {
        ...current.user,
        twoFactorEnabled: false,
        mfaVerified: true,
      },
    });
  }
}

export async function listMfaFactors(): Promise<Array<{ id: string; status: string; factor_type: string }>> {
  if (isDemo()) return demoRespond(() => (demoMfa.factor ? [{ ...demoMfa.factor, factor_type: "totp" }] : []));
  const me = await api.get<AuthUser>("/auth/me");
  if (!me?.twoFactorEnabled) return [];
  return [{ id: "totp", status: "verified", factor_type: "totp" }];
}

/**
 * Whether this session still owes its 2FA code before accessing app routes.
 */
export async function pendingMfaFactor(): Promise<string | null> {
  if (isDemo()) return demoMfa.factor?.status === "verified" && !demoMfa.passed ? demoMfa.factor.id : null;
  const session = readStoredSession();
  if (!session) return null;
  if (session.user.twoFactorEnabled && session.user.mfaVerified === false) {
    return "login-challenge";
  }
  return null;
}
