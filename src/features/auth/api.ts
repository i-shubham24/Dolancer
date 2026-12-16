import QRCode from "qrcode";
import {
  ApiError,
  api,
  clearSignupContext,
  clearStoredSession,
  getSignupContext,
  isDoerRole,
  readStoredSession,
  refreshAccessToken,
  setSignupContext,
  setStoredSession,
  type AuthUser,
} from "@/lib/api-client";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoAuth, loadDemoData } from "@/lib/demo-load";

export const TERMS_VERSION = "dolancer-tos-2026-12";
export const PRIVACY_VERSION = "dolancer-privacy-2026-12";
export const NON_DOER_ERROR = "This account can't be used on Dolancer.";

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
  captchaToken?: string | null,
): Promise<void> {
  await api.post(
    "/auth/request-code",
    {
      email,
      purpose: shouldCreateUser ? "DOLANCER_SIGNUP" : "LOGIN",
      ...(captchaToken ? { captchaToken } : {}),
    },
    { skipAuth: true, skipRefresh: true },
  );
}

interface VerifyCodeResponse {
  verified?: boolean;
  userExists?: boolean;
  signupToken?: string;
  accessToken?: string;
  refreshToken?: string | null;
  user?: AuthUser;
  requires2FA?: boolean;
  requiresTwoFactor?: boolean;
  twoFactorRequired?: boolean;
  mfaRequired?: boolean;
  tempToken?: string;
}

export type VerifyOtpResult =
  | { status: "authenticated" }
  | { status: "needs_signup" }
  | { status: "needs_2fa"; email: string; tempToken: string };

export async function verifyEmailOtp(
  email: string,
  token: string,
  shouldCreateUser = false,
): Promise<VerifyOtpResult> {
  const res = await api.post<VerifyCodeResponse>(
    "/auth/verify-code",
    {
      email,
      code: token,
      purpose: shouldCreateUser ? "DOLANCER_SIGNUP" : "LOGIN",
    },
    { skipAuth: true, skipRefresh: true },
  );

  if (res?.verified && res?.userExists === false) {
    if (res.signupToken) {
      setSignupContext(res.signupToken, email);
      return { status: "needs_signup" };
    }
    throw new Error("Account creation via email code is not available yet. Please try again later.");
  }

  const pending2fa = Boolean(res?.requires2FA || res?.requiresTwoFactor || res?.twoFactorRequired || res?.mfaRequired);
  if (pending2fa && res?.tempToken && !res?.accessToken) {
    return { status: "needs_2fa", email, tempToken: res.tempToken };
  }

  if (!res?.accessToken) {
    throw new Error("Could not complete sign-in.");
  }

  let user = res.user;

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

  // BR-026 / FR-DO-002: Block client or internal staff accounts from signing into Dolancer.
  if (!isDoerRole(user?.role)) {
    clearStoredSession();
    throw new Error(NON_DOER_ERROR);
  }

  clearSignupContext();
  setStoredSession({
    accessToken: res.accessToken,
    refreshToken: res.refreshToken ?? null,
    user: {
      ...user,
      twoFactorEnabled: Boolean(user.twoFactorEnabled || pending2fa),
      mfaVerified: pending2fa ? false : (user.mfaVerified ?? true),
    },
  });
  return { status: "authenticated" };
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
    const { demoRespond } = await loadDemoData();
    await demoRespond(() => null);
    return;
  }
  await api.post("/auth/forgot-password", { email }, { skipAuth: true, skipRefresh: true });
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  if (isDemo()) {
    const { demoRespond } = await loadDemoData();
    await demoRespond(() => null);
    return;
  }
  await api.post("/auth/reset-password", { token, newPassword }, { skipAuth: true, skipRefresh: true });
}

export async function refreshAuthSession(): Promise<void> {
  if (isDemo()) return;
  await refreshAccessToken();
}

export async function signInDemo(): Promise<void> {
  demoMfa.passed = false;
  saveDemoMfa();
  const { demoAuth } = await loadDemoAuth();
  demoAuth.signIn();
}

export async function signOut(): Promise<void> {
  if (isDemo()) {
    const { demoAuth } = await loadDemoAuth();
    demoAuth.signOut();
    return;
  }
  const current = readStoredSession();
  const headers: Record<string, string> = {};
  if (current?.accessToken) headers.Authorization = `Bearer ${current.accessToken}`;
  try {
    await api.post(
      "/auth/logout",
      current?.refreshToken ? { refreshToken: current.refreshToken } : {},
      { skipRefresh: true, headers },
    );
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

export async function completeDoerSignup(input: {
  fullName: string;
  phoneE164: string;
  whatsappE164?: string | null;
  dateOfBirth: string;
  country: string;
  timezone: string;
  fields: string[];
  experienceTier: "NEW" | "INTERMEDIATE" | "EXPERIENCED" | "EXPERT";
  yearsExperience: number;
  portfolioUrl?: string | null;
  referralCode?: string | null;
}): Promise<void> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      demo.profile.full_name = input.fullName;
      demo.profile.country = input.country.toUpperCase();
      demo.profile.whatsapp = input.whatsappE164 ?? input.phoneE164;
      for (const skill of demo.skills) {
        if (input.fields.includes(skill.category)) skill.selected = true;
      }
      if (input.portfolioUrl) {
        demo.portfolio.unshift({
          id: `port-${Date.now()}`,
          title: "Primary work sample",
          category: input.fields[0] ?? "Writing & Content",
          url: input.portfolioUrl,
          createdAt: new Date().toISOString(),
        });
      }
    });
  }

  const signup = getSignupContext();
  if (signup) {
    const res = await api.post<{
      accessToken?: string;
      refreshToken?: string | null;
      user?: AuthUser;
    }>(
      "/auth/signup",
      {
        fullName: input.fullName,
        phoneE164: input.phoneE164,
        whatsappE164: input.whatsappE164 || input.phoneE164,
        dateOfBirth: input.dateOfBirth,
        country: input.country.toUpperCase(),
        timezone: input.timezone,
        termsVersion: TERMS_VERSION,
        privacyVersion: PRIVACY_VERSION,
        acceptIpAndConfidentiality: true,
        ...(input.referralCode ? { referralCode: input.referralCode } : {}),
      },
      {
        skipAuth: true,
        skipRefresh: true,
        headers: { Authorization: `Signup ${signup.token}` },
      },
    );
    clearSignupContext();
    if (res?.accessToken && res?.user) {
      if (!isDoerRole(res.user.role)) {
        clearStoredSession();
        throw new Error(NON_DOER_ERROR);
      }
      setStoredSession({
        accessToken: res.accessToken,
        refreshToken: res.refreshToken ?? null,
        user: res.user,
      });
    } else {
      await refreshAccessToken();
    }
  } else {
    try {
      await setMyCountry(input.country);
    } catch (cause) {
      if (!(cause instanceof ApiError && cause.status === 409)) throw cause;
    }
    await api.post("/doer/terms/accept", {
      documentVersion: TERMS_VERSION,
      privacyVersion: PRIVACY_VERSION,
    });
  }

  await api.patch("/doer/profile", {
    fullName: input.fullName,
    whatsappE164: input.whatsappE164 || input.phoneE164,
    timezone: input.timezone,
    fields: input.fields,
    experienceTier: input.experienceTier,
    yearsExperience: input.yearsExperience,
  });

  if (input.portfolioUrl) {
    await api.post("/doer/portfolio", {
      type: "link",
      url: input.portfolioUrl,
      title: "Primary work sample",
    });
  }
}

/** Country is set once at signup and keeps timezone and tax rules accurate. Payouts are INR only. */
export async function fetchMyCountry(): Promise<string | null> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.profile.country);
  }
  const profile = await api.get<DoerProfileDto>("/doer/profile");
  const value = profile?.country;
  if (!value || value === "XX") return null;
  return value;
}

/**
 * Where to go once signed in: onboarding first if country was never set, otherwise
 * where the person was heading. A failed read must not strand anyone.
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
    const { demo, demoRespond } = await loadDemoData();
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
    const { demo, demoRespond } = await loadDemoData();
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
    const { DEMO_MFA_SETUP } = await loadDemoData();
    const { uri, secret } = DEMO_MFA_SETUP;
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
      totp: { qr_code, secret, uri },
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
    const { demoRespond } = await loadDemoData();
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

  throw new Error("Disabling two-factor authentication is not available yet. Contact support for help.");
}

export async function listMfaFactors(): Promise<Array<{ id: string; status: string; factor_type: string }>> {
  if (isDemo()) {
    const { demoRespond } = await loadDemoData();
    return demoRespond(() => (demoMfa.factor ? [{ ...demoMfa.factor, factor_type: "totp" }] : []));
  }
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
