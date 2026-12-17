import { api } from "@/lib/api-client";
import { hoursBetween, track } from "@/lib/analytics";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { checkFileContent, redrawImage } from "@/lib/input-safety";
import { savePayoutMethod, sendPayoutCode } from "@/features/payouts/api";
import type { KycStatus } from "@/types/database";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export type PhotoIdType = "AADHAAR" | "PASSPORT" | "DRIVING_LICENCE" | "VOTER_ID";

export const PHOTO_ID_OPTIONS: { value: PhotoIdType; label: string }[] = [
  { value: "AADHAAR", label: "Aadhaar card" },
  { value: "PASSPORT", label: "Passport" },
  { value: "DRIVING_LICENCE", label: "Driving licence" },
  { value: "VOTER_ID", label: "Voter ID" },
];

const EXTENSIONS_FOR_TYPE: Record<string, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "application/pdf": ["pdf"],
};

const DANGEROUS_EXTENSIONS = /\.(exe|sh|bat|cmd|ps1|php|phtml|py|rb|pl|cgi|asp|aspx|jsp|jar|vbs|js|mjs|cjs|wasm|svg|html|htm)$/i;

export function mapVerificationStatus(raw: string | null | undefined): KycStatus {
  const normalized = (raw ?? "").trim().toLowerCase();
  if (normalized === "verified" || normalized === "approved") return "approved";
  if (normalized === "submitted") return "submitted";
  if (normalized === "rejected") return "rejected";
  return "pending";
}

export function validateIdentityFile(file: File): string | null {
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_UPLOAD_BYTES) return "Files must be under 10MB.";
  if (file.name.includes("/") || file.name.includes("\\") || file.name.includes("..")) {
    return "Invalid filename characters.";
  }
  if (DANGEROUS_EXTENSIONS.test(file.name)) {
    return "Executable or script files are not allowed.";
  }
  const raw = file.name.split(".").pop()?.toLowerCase() ?? "";
  const allowed = EXTENSIONS_FOR_TYPE[file.type];
  if (!allowed || !allowed.includes(raw)) return "Upload a JPG, PNG, WEBP or PDF.";
  return null;
}

export async function prepareIdentityFile(file: File): Promise<{ file: File } | { problem: string }> {
  const quick = validateIdentityFile(file);
  if (quick) return { problem: quick };
  try {
    const content = await checkFileContent(file, ["jpeg", "png", "webp", "pdf"]);
    if (content) return { problem: content };
    if (file.type === "application/pdf") return { file };
    return { file: await redrawImage(file) };
  } catch {
    return { problem: "Could not read that file. Save it to your device and try again." };
  }
}

export async function fetchKycStatus(): Promise<KycStatus> {
  if (isDemo()) {
    const { demo, demoRespond } = await loadDemoData();
    return demoRespond(() => demo.kyc);
  }

  // DO-005: `{ status, rejectedReason, submittedAt, verifiedAt, documents, panLast4, payoutMethodOnFile }`.
  const res = await api.get<{ status?: string; submittedAt?: string | null; verifiedAt?: string | null }>(
    "/doer/verification",
  );
  const mapped = mapVerificationStatus(res?.status);
  trackVerificationChange(mapped, res?.submittedAt, res?.verifiedAt);
  return mapped;
}

const KYC_SEEN_KEY = "dolancer.kyc.seen";

/** `verification_approved` fires once, on the change to approved, with the real wait if known. */
function trackVerificationChange(status: KycStatus, submittedAt?: string | null, verifiedAt?: string | null): void {
  try {
    const previous = localStorage.getItem(KYC_SEEN_KEY);
    if (status === "approved" && previous !== null && previous !== "approved") {
      const hours = hoursBetween(submittedAt, verifiedAt);
      track("verification_approved", hours === undefined ? {} : { hours_to_approve: hours });
    }
    localStorage.setItem(KYC_SEEN_KEY, status);
  } catch {
    // Storage blocked: skip the event rather than fire it on every read.
  }
}

async function uploadIdentityDocument(type: "PAN" | "PHOTO_ID", file: File): Promise<string> {
  const problem = validateIdentityFile(file) ?? (await checkFileContent(file, ["jpeg", "png", "webp", "pdf"]));
  if (problem) throw new Error(problem);

  const form = new FormData();
  form.append("type", type);
  form.append("file", file);

  const res = await api.upload<{ id?: string; documentId?: string }>("/doer/verification/documents", form);
  const docId = res?.documentId ?? res?.id;
  if (!docId) throw new Error("Document upload failed.");
  return docId;
}

export type PayoutInput =
  | { method: "upi"; vpa: string }
  | { method: "bank"; accountNumber: string; ifsc: string; name: string };

export const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

/** Names compared the way a person would: case, dots and extra spaces ignored. */
export function sameName(a: string, b: string): boolean {
  const clean = (value: string) => value.toLowerCase().replace(/\./g, " ").replace(/\s+/g, " ").trim();
  return clean(a).length > 0 && clean(a) === clean(b);
}

export async function requestVerificationPayoutCode(): Promise<void> {
  await sendPayoutCode();
}

export async function submitKyc(input: {
  /** Photo or PDF scan of the PAN card. */
  document: File;
  /** Photo or PDF scan of the government-issued photo ID. */
  photoId: File;
  photoIdType: PhotoIdType;
  payout: PayoutInput;
  payoutOtpCode?: string;
  panNumber: string;
}): Promise<KycStatus> {
  if (isDemo()) {
    await savePayoutMethod(
      input.payout.method === "upi"
        ? { kind: "upi", vpa: input.payout.vpa }
        : {
            kind: "bank",
            accountNumber: input.payout.accountNumber,
            ifsc: input.payout.ifsc,
            holderName: input.payout.name,
          },
      input.payoutOtpCode?.trim() || "123456",
      null,
    );
    const { demo, demoApproveKycSoon, demoRespond } = await loadDemoData();
    return demoRespond(() => {
      demo.kyc = "submitted";
      demoApproveKycSoon();
      track("verification_submitted", {});
      return demo.kyc;
    });
  }

  const newMethod =
    input.payout.method === "upi"
      ? { kind: "upi" as const, vpa: input.payout.vpa }
      : {
          kind: "bank" as const,
          accountNumber: input.payout.accountNumber,
          ifsc: input.payout.ifsc,
          holderName: input.payout.name,
        };

  await api.post("/doer/payout-methods/check", {
    kind: newMethod.kind,
    ...(newMethod.kind === "upi"
      ? { vpa: newMethod.vpa }
      : { accountNumber: newMethod.accountNumber, ifsc: newMethod.ifsc, holderName: newMethod.holderName }),
  });

  if (input.payoutOtpCode && /^\d{6}$/.test(input.payoutOtpCode.trim())) {
    await savePayoutMethod(newMethod, input.payoutOtpCode.trim(), null);
  }

  const [panDocumentId, photoIdDocumentId] = await Promise.all([
    uploadIdentityDocument("PAN", input.document),
    uploadIdentityDocument("PHOTO_ID", input.photoId),
  ]);

  const res = await api.post<{ status?: string }>("/doer/verification", {
    panNumber: input.panNumber,
    panDocumentId,
    photoIdDocumentId,
    photoIdType: input.photoIdType,
  });
  // Days since signup is left out: no endpoint returns the signup date yet.
  track("verification_submitted", {});
  return mapVerificationStatus(res?.status ?? "SUBMITTED");
}
