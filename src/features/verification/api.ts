import { api } from "@/lib/api-client";
import { demo, demoApproveKycSoon, demoRespond, isDemo } from "@/lib/demo-data";
import { checkFileContent, redrawImage } from "@/lib/input-safety";
import type { KycStatus } from "@/types/database";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const EXTENSIONS_FOR_TYPE: Record<string, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "application/pdf": ["pdf"],
};

const DANGEROUS_EXTENSIONS = /\.(exe|sh|bat|cmd|ps1|php|phtml|py|rb|pl|cgi|asp|aspx|jsp|jar|vbs|js|mjs|cjs|wasm|svg|html|htm)$/i;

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
    return { problem: "Could not read that file. Save it to your phone and try again." };
  }
}

export async function fetchKycStatus(): Promise<KycStatus> {
  if (isDemo()) return demoRespond(() => demo.kyc);

  const res = await api.get<{ status?: KycStatus }>("/doer/verification");
  return res?.status ?? "pending";
}

async function uploadIdentityDocument(type: "pan" | "photo_id", file: File): Promise<string> {
  const problem = validateIdentityFile(file) ?? (await checkFileContent(file, ["jpeg", "png", "webp", "pdf"]));
  if (problem) throw new Error(problem);

  const form = new FormData();
  form.append("type", type);
  form.append("file", file);

  const res = await api.upload<{ id: string }>("/doer/verification/documents", form);
  if (!res?.id) throw new Error("Document upload failed.");
  return res.id;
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

export async function submitKyc(input: {
  /** A photo of the PAN card. */
  document: File;
  /** A clear photo of the doer, for their profile. */
  selfie: File;
  payout: PayoutInput;
  panNumber: string;
}): Promise<KycStatus> {
  if (isDemo()) {
    return demoRespond(() => {
      demo.kyc = "submitted";
      demoApproveKycSoon();
      return demo.kyc;
    });
  }

  // Verify payout account ownership first if bank details were provided.
  if (input.payout.method === "bank") {
    await api.post("/doer/payout-methods/check", {
      kind: "bank",
      accountNumber: input.payout.accountNumber,
      ifsc: input.payout.ifsc,
      holderName: input.payout.name,
    });
  }

  const [panDocumentId, photoIdDocumentId] = await Promise.all([
    uploadIdentityDocument("pan", input.document),
    uploadIdentityDocument("photo_id", input.selfie),
  ]);

  const res = await api.post<{ status?: KycStatus }>("/doer/verification", {
    panNumber: input.panNumber,
    panDocumentId,
    photoIdDocumentId,
    photoIdType: "selfie",
  });
  return res?.status ?? "submitted";
}
