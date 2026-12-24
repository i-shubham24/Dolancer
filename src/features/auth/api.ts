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
import { skillSlug } from "@/features/skills/catalog";
import { isRouteMissing, withRouteFallback } from "@/lib/backend-capabilities";

export const TERMS_VERSION = "dolancer-tos-2026-12";
export const PRIVACY_VERSION = "dolancer-privacy-2026-12";
export const NON_DOER_ERROR = "This account can't be used on Dolancer.";

/**
 * Auth flows targeting NestJS `/api/v1/auth/*` and `/api/v1/doer/profile`.
 *
 * Sign-in uses email OTP (`LOGIN` / `DOLANCER_SIGNUP`). A new email signs up with
 * passwordless `POST /auth/register`. Google sign-in is not offered until the backend
 * verifies ID tokens.
 */

/**
 * `POST /auth/request-code` accepts exactly `{ email, purpose }` today (`RequestCodeDto`).
 * The backend rejects unknown fields (`forbidNonWhitelisted`), so no captcha token is
 * sent until AUTH-001 adds a field for it (see docs/BACKEND-ASKS.md).
 */
export function requestCodeBody(email: string, shouldCreateUser: boolean): { email: string; purpose: "DOLANCER_SIGNUP" | "LOGIN" } {
  return { email, purpose: shouldCreateUser ? "DOLANCER_SIGNUP" : "LOGIN" };
}

export async function sendEmailOtp(email: string, shouldCreateUser: boolean): Promise<void> {
  await api.post("/auth/request-code", requestCodeBody(email, shouldCreateUser), {
    skipAuth: true,
    skipRefresh: true,
  });
}

/**
 * `POST /auth/verify-code` response. Today (backend `auth.service.ts` verifyCode) an
 * existing user gets `{ verified, userExists: true, user, accessToken, refreshToken }`
 * and a new email gets `{ verified, userExists: false, email, message }` with no token.
 * AUTH-002 adds `signupToken` + `expiresInSeconds` for new emails.
 */
export interface VerifyCodeResponse {
  verified?: boolean;
  userExists?: boolean;
  signupToken?: string;
  expiresInSeconds?: number;
  accessToken?: string;
  refreshToken?: string | null;
  user?: AuthUser;
}

export type VerifyOtpResult = { status: "authenticated" } | { status: "needs_signup" };

export const SIGNUP_NOT_AVAILABLE = "Creating a new account with an email code is not available yet. Please try again later.";

/** How long a verified email may create an account (backend `EMAIL_VERIFIED_TTL_MS`). */
export const EMAIL_VERIFIED_SIGNUP_SECONDS = 30 * 60;

/** Backend `RegisterDto` fields a doer signup sends (`auth.service.ts` register, no password). */
export interface RegisterDoerBody {
  email: string;
  role: "DOER";
  fullName: string;
  phoneE164: string;
  dateOfBirth: string;
  timezone: string;
  fields: string[];
  subCategories: string[];
  experienceTier: "NEW" | "INTERMEDIATE" | "EXPERIENCED" | "EXPERT";
  yearsExperience: number;
}

/**
 * `POST /auth/register` body for a doer whose email was just verified with a code.
 * Only `RegisterDto` fields: WhatsApp, country, consent versions and a referral code
 * have no field there yet and would be a 400 (docs/BACKEND-ASKS.md, AUTH-002).
 */
export function registerDoerBody(input: {
  email: string;
  fullName: string;
  phoneE164: string;
  dateOfBirth: string;
  timezone: string;
  fields: string[];
  subCategories: string[];
  experienceTier: RegisterDoerBody["experienceTier"];
  yearsExperience: number;
}): RegisterDoerBody {
  return {
    email: input.email.trim().toLowerCase(),
    role: "DOER",
    fullName: input.fullName.trim(),
    phoneE164: input.phoneE164,
    dateOfBirth: input.dateOfBirth,
    timezone: input.timezone,
    fields: input.fields,
    subCategories: input.subCategories,
    experienceTier: input.experienceTier,
    yearsExperience: Math.max(0, Math.trunc(input.yearsExperience)),
  };
}

interface AuthTokensResponse {
  accessToken?: string;
  refreshToken?: string | null;
  user?: AuthUser;
}

function storeSignupSession(res: AuthTokensResponse | null | undefined): boolean {
  if (!res?.accessToken || !res.user) return false;
  if (!isDoerRole(res.user.role)) {
    clearStoredSession();
    throw new Error(NON_DOER_ERROR);
  }
  setStoredSession({
    accessToken: res.accessToken,
    refreshToken: res.refreshToken ?? null,
    user: { ...res.user, mfaVerified: true },
  });
  return true;
}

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
      setSignupContext(res.signupToken, email, res.expiresInSeconds);
      return { status: "needs_signup" };
    }
    // Backend today: no token. The email is now verified and `POST /auth/register`
    // accepts a passwordless doer signup for it within 30 minutes (EMAIL_VERIFIED_TTL_MS).
    setSignupContext("", email, EMAIL_VERIFIED_SIGNUP_SECONDS);
    return { status: "needs_signup" };
  }

  if (!res?.accessToken) {
    throw new Error("Could not complete sign-in.");
  }

  let user = res.user;

  if (!user?.id) {
    setStoredSession({
      accessToken: res.accessToken,
      refreshToken: res.refreshToken ?? null,
      user: { id: "pending", email, role: "doer" },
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
  // Two-factor sign-in is not part of the live flow until AUTH-005 ships a challenge
  // step, so a live session is never marked as owing a 2FA code.
  setStoredSession({
    accessToken: res.accessToken,
    refreshToken: res.refreshToken ?? null,
    user: { ...user, mfaVerified: true },
  });
  return { status: "authenticated" };
}

export const GOOGLE_NOT_AVAILABLE = "Google sign-in is coming soon. Please sign in with your email code above.";

/**
 * `POST /auth/social` takes `{ provider, idToken }` from Google's own sign-in, which the
 * app does not load, and the backend answers 501 until it verifies ID tokens. There is no
 * redirect flow to start, so nothing is sent: a body without `idToken` is a 400.
 */
export async function signInWithGoogle(): Promise<void> {
  throw new Error(GOOGLE_NOT_AVAILABLE);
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
    // `POST /auth/logout` requires `{ refreshToken }` (RefreshTokenDto); without one there
    // is nothing to revoke and an empty body would be a 400.
    if (current?.refreshToken) {
      await api.post("/auth/logout", { refreshToken: current.refreshToken }, { skipRefresh: true, headers });
    }
  } catch {
    // Always clear client session even if the server request fails.
  } finally {
    clearStoredSession();
  }
}

/** The DO-001 `GET /doer/profile` fields this file reads. */
interface DoerProfileDto {
  fullName?: string | null;
  whatsappE164?: string | null;
  country?: string | null;
}

/**
 * `POST /auth/signup` body, exactly as AUTH-002 plans it. `acceptIpAndConfidentiality`
 * is not in the planned body, so it is not sent (it would be a 400 under
 * forbidNonWhitelisted). The IP and confidentiality consent is recorded through
 * `termsVersion`, which names the Terms that contain it (proposed change to AUTH-002
 * in docs/BACKEND-ASKS.md).
 */
export function signupBody(input: {
  fullName: string;
  phoneE164: string;
  whatsappE164?: string | null;
  dateOfBirth: string;
  country: string;
  timezone: string;
  referralCode?: string | null;
}): Record<string, string> {
  return {
    fullName: input.fullName,
    phoneE164: input.phoneE164,
    whatsappE164: input.whatsappE164 || input.phoneE164,
    dateOfBirth: input.dateOfBirth,
    country: input.country.toUpperCase(),
    timezone: input.timezone,
    termsVersion: TERMS_VERSION,
    privacyVersion: PRIVACY_VERSION,
    ...(input.referralCode ? { referralCode: input.referralCode } : {}),
  };
}

export interface ConsentState {
  adult: boolean;
  terms: boolean;
  privacy: boolean;
}

export const CONSENT_REQUIRED =
  "Confirm that you are 18 or older and accept the Terms and Privacy Policy to finish setting up.";

export function consentGiven(consent: ConsentState | null | undefined): boolean {
  return Boolean(consent?.adult && consent.terms && consent.privacy);
}

export async function completeDoerSignup(input: {
  consent: ConsentState;
  fullName: string;
  phoneE164: string;
  whatsappE164?: string | null;
  dateOfBirth: string;
  country: string;
  timezone: string;
  fields: string[];
  subCategories: string[];
  experienceTier: "NEW" | "INTERMEDIATE" | "EXPERIENCED" | "EXPERT";
  yearsExperience: number;
  portfolioUrl?: string | null;
  portfolioFile?: File | null;
  referralCode?: string | null;
}): Promise<void> {
  // FR-DO-003 / FR-DO-018: nothing is recorded as agreed unless the ticks were given.
  if (!consentGiven(input.consent)) throw new Error(CONSENT_REQUIRED);
  if (!input.portfolioUrl && !input.portfolioFile) {
    throw new Error("Add at least one work sample: a link or a file.");
  }
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      demo.profile.full_name = input.fullName;
      demo.profile.country = input.country.toUpperCase();
      demo.profile.whatsapp = input.whatsappE164 ?? input.phoneE164;
      for (const skill of demo.skills) {
        if (input.subCategories.includes(skillSlug(skill.name))) skill.selected = true;
      }
      if (input.portfolioUrl || input.portfolioFile) {
        demo.portfolio.unshift({
          id: `port-${Date.now()}`,
          title: input.portfolioFile?.name ?? "Work sample",
          category: input.fields[0] ?? "Writing & Content",
          url: input.portfolioUrl ?? null,
          createdAt: new Date().toISOString(),
        });
      }
    });
  }

  const signup = getSignupContext();
  if (signup && !signup.token) {
    // Backend today: passwordless `POST /auth/register` for the email verified a moment
    // ago. It creates the DOER account with its profile (fields, sub-categories,
    // experience) and answers with tokens, so no profile PATCH is needed afterwards.
    const res = await api.post<AuthTokensResponse>(
      "/auth/register",
      registerDoerBody({ ...input, email: signup.email }),
      { skipAuth: true, skipRefresh: true },
    );
    clearSignupContext();
    if (!storeSignupSession(res)) throw new Error("Could not complete sign-up. Please sign in with your email.");
  } else if (signup) {
    const res = await api.post<AuthTokensResponse>(
      "/auth/signup",
      signupBody(input),
      {
        skipAuth: true,
        skipRefresh: true,
        headers: { Authorization: `Signup ${signup.token}` },
      },
    );
    clearSignupContext();
    if (!storeSignupSession(res)) await refreshAccessToken();
    await saveOnboardingProfile(input);
  } else {
    await ignoreMissingRoute(async () => {
      try {
        await setMyCountry(input.country);
      } catch (cause) {
        if (!(cause instanceof ApiError && cause.status === 409)) throw cause;
      }
    });
    await ignoreMissingRoute(() =>
      api.post("/doer/terms/accept", {
        documentVersion: TERMS_VERSION,
        privacyVersion: PRIVACY_VERSION,
      }),
    );
    await saveOnboardingProfile(input);
  }

  // DO-002: a link is JSON `{ type: "link", url, title }`; a file is multipart. The
  // backend has no portfolio route yet, so a missing route does not undo the signup
  // that already succeeded (docs/BACKEND-ASKS.md).
  if (input.portfolioUrl) {
    const url = input.portfolioUrl;
    await ignoreMissingRoute(() => api.post("/doer/portfolio", portfolioLinkBody(url, "Work sample")));
  }
  if (input.portfolioFile) {
    const file = input.portfolioFile;
    await ignoreMissingRoute(() => api.upload("/doer/portfolio", portfolioFileForm(file, file.name)));
  }
}

/** Runs a call to a planned route; a route the backend does not have yet is skipped. */
async function ignoreMissingRoute(call: () => Promise<unknown>): Promise<void> {
  try {
    await call();
  } catch (cause) {
    if (!isRouteMissing(cause)) throw cause;
  }
}

/** DO-001 PATCH: only the planned fields. Fields and sub-categories are config slugs. */
async function saveOnboardingProfile(input: {
  fullName: string;
  phoneE164: string;
  whatsappE164?: string | null;
  timezone: string;
  fields: string[];
  subCategories: string[];
  experienceTier: RegisterDoerBody["experienceTier"];
  yearsExperience: number;
}): Promise<void> {
  await ignoreMissingRoute(() =>
    api.patch("/doer/profile", {
      fullName: input.fullName,
      whatsappE164: input.whatsappE164 || input.phoneE164,
      timezone: input.timezone,
      fields: input.fields,
      subCategories: input.subCategories,
      experienceTier: input.experienceTier,
      yearsExperience: input.yearsExperience,
    }),
  );
}

/** DO-002 link body. */
export function portfolioLinkBody(url: string, title: string): { type: "link"; url: string; title: string } {
  return { type: "link", url, title };
}

/** DO-002 multipart body for a file item: `type=file`, `file`, `title`. */
export function portfolioFileForm(file: File, title: string): FormData {
  const form = new FormData();
  form.append("type", "file");
  form.append("file", file);
  form.append("title", title.slice(0, 120));
  return form;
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

/** Strip spaces and dashes; a bare 10-digit number is treated as Indian (+91). */
export function toE164(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  if (/^\d{10}$/.test(digits)) return `+91${digits}`;
  return digits ? `+${digits}` : "";
}

export const E164_PATTERN = /^\+[1-9]\d{6,14}$/;

/** DO-001 PATCH body for name and WhatsApp: `{ fullName, whatsappE164 }`, E.164 without spaces. */
export function profileBasicsBody(input: { fullName: string; whatsapp: string | null }): {
  fullName: string;
  whatsappE164?: string;
} {
  const body: { fullName: string; whatsappE164?: string } = { fullName: input.fullName };
  if (input.whatsapp && input.whatsapp.trim()) {
    const e164 = toE164(input.whatsapp);
    if (!E164_PATTERN.test(e164)) throw new Error("Enter WhatsApp with its country code, for example +919876543210.");
    body.whatsappE164 = e164;
  }
  return body;
}

export async function updateProfileBasics(input: {
  fullName: string;
  whatsapp: string | null;
}): Promise<void> {
  const body = profileBasicsBody(input);
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      demo.profile.full_name = body.fullName;
      demo.profile.whatsapp = body.whatsappE164 ?? null;
    });
  }
  await withRouteFallback(
    "doer-profile-write",
    () => api.patch("/doer/profile", body),
    // Backend today: no doer profile route, but `PUT /users/me/personal-info` is open to
    // every role and takes `fullName` and `phoneE164`. The app shows that phone as the
    // WhatsApp number (see `profileFromMe`), so it is saved back to the same field.
    () => api.put("/users/me/personal-info", personalInfoBody(body)),
  );
}

/** `UpdatePersonalInfoDto` body for the name and WhatsApp edit. */
export function personalInfoBody(body: { fullName: string; whatsappE164?: string }): { fullName: string; phoneE164?: string } {
  return body.whatsappE164 ? { fullName: body.fullName, phoneE164: body.whatsappE164 } : { fullName: body.fullName };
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

/**
 * Two-factor sign-in is demo only until AUTH-005. The live backend's
 * `/auth/2fa/validate` needs `{ email, code, tempToken }`, never checks the temp token,
 * and OTP sign-in never asks for the code, so offering it live would be a false
 * promise of protection. The profile card and sign-in step are hidden outside demo.
 */
export const TWO_FACTOR_AVAILABLE = false;
export const TWO_FACTOR_UNAVAILABLE = "Two-factor sign-in is not available yet.";

interface TwoFactorSetupResponse {
  secret: string;
  /** Backend field name (`auth.service.ts` setup2FA). */
  otpAuthUrl?: string;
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

  if (!TWO_FACTOR_AVAILABLE) throw new Error(TWO_FACTOR_UNAVAILABLE);
  const res = await api.post<TwoFactorSetupResponse>("/auth/2fa/setup", {});
  const uri = res.otpAuthUrl || "";
  // The QR is drawn here from the otpauth URL. The backend's third-party `qrCodeUrl`
  // would send the secret to another site, so it is never used.
  let qr_code = "";
  if (uri) {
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

  if (!TWO_FACTOR_AVAILABLE || factorId === "login-challenge") throw new Error(TWO_FACTOR_UNAVAILABLE);
  const res = await api.post<{ accessToken?: string; refreshToken?: string | null; user?: AuthUser }>(
    "/auth/2fa/enable",
    { code },
  );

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

  throw new Error(TWO_FACTOR_UNAVAILABLE);
}

export async function listMfaFactors(): Promise<Array<{ id: string; status: string; factor_type: string }>> {
  if (isDemo()) {
    const { demoRespond } = await loadDemoData();
    return demoRespond(() => (demoMfa.factor ? [{ ...demoMfa.factor, factor_type: "totp" }] : []));
  }
  return [];
}

/**
 * Whether this session still owes its 2FA code before accessing app routes.
 */
export async function pendingMfaFactor(): Promise<string | null> {
  if (isDemo()) return demoMfa.factor?.status === "verified" && !demoMfa.passed ? demoMfa.factor.id : null;
  // Live: no 2FA step until AUTH-005 (see TWO_FACTOR_AVAILABLE).
  return null;
}
