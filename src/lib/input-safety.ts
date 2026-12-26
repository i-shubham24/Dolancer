/**
 * Input hygiene shared by every form.
 *
 * These checks run in the browser, so they keep honest mistakes and casual abuse
 * out and give instant feedback. They are not the last line: anyone can call the
 * API directly, so the NestJS DTO validators, Prisma parameterized queries, and server
 * checks stay the real controls. Values never reach SQL as text here.
 */

/**
 * Control characters (except tab and newline), zero-width spaces and the direction
 * marks and overrides used to disguise text, such as a file name that reads as
 * ".pdf" but ends in ".exe". The zero-width joiner and non-joiner (200C, 200D) are
 * kept: Hindi and other Indian scripts need them, and so do joined emoji.
 */
const HIDDEN_RANGES: [number, number][] = [
  [0x00, 0x08], [0x0b, 0x0c], [0x0e, 0x1f], [0x7f, 0x7f],
  [0x200b, 0x200b], [0x200e, 0x200f], [0x202a, 0x202e], [0x2060, 0x2064], [0x2066, 0x2069], [0xfeff, 0xfeff],
];
// Built from code points so the source holds no invisible characters itself.
const HIDDEN_CHARS = new RegExp(
  `[${HIDDEN_RANGES.map(([from, to]) => `${String.fromCharCode(from)}-${String.fromCharCode(to)}`).join("")}]`,
  "g",
);

/** Free text: hidden characters removed, cut to a maximum length. */
export function cleanText(value: string, max: number): string {
  return value.normalize("NFC").replace(HIDDEN_CHARS, "").slice(0, max);
}

/**
 * What a name may hold: letters in any script with their vowel signs and accents,
 * spaces, dots, apostrophes and hyphens. Every name check uses this one rule.
 */
export const NAME_PATTERN = /^[\p{L}\p{M}\s.'-]+$/u;

/** A person's name, keeping only what NAME_PATTERN allows. */
export function cleanName(value: string, max = 100): string {
  return cleanText(value, max).replace(/[^\p{L}\p{M}\s.'-]/gu, "").replace(/\s{2,}/g, " ");
}

/** A phone number as typed: digits, spaces, a leading plus and hyphens only. */
export function cleanPhone(value: string, max = 20): string {
  return cleanText(value, max).replace(/[^\d\s+-]/g, "");
}

/**
 * Detects contact leaks in in-app chat: email addresses, phone numbers,
 * WhatsApp, Telegram, or external chat handles, maintaining two-channel isolation
 * and doer anonymity (PRD BR-014, §13).
 */
/** Shown under the composer while a draft looks like it has contact details. */
export const CONTACT_HINT = "Messages with contact details are checked before delivery.";

/**
 * True when a draft looks like it carries an email, a phone number or an outside
 * chat link. Only a hint: the server screens every message and holds these for a
 * supervisor, so the doer is told, never stopped.
 */
export function looksLikeContactInfo(text: string): boolean {
  return checkDisallowedContactInfo(text) !== null;
}

export function checkDisallowedContactInfo(text: string): string | null {
  if (!text) return null;
  // Emails
  if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/i.test(text)) {
    return "Sharing personal email addresses is not permitted in task chat.";
  }
  // Phone numbers (10 digits, optional country code +91 or separators)
  if (/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/.test(text) || /\b\d{10,12}\b/.test(text.replace(/[\s-]/g, ""))) {
    return "Sharing phone numbers is not permitted in task chat.";
  }
  // External messaging links
  if (/(wa\.me|t\.me|telegram\.me|discord\.gg|chat\.whatsapp\.com)/i.test(text)) {
    return "Sharing external chat links is not permitted in task chat.";
  }
  return null;
}

/**
 * Strips prototype pollution keys and NoSQL operator injections from payloads.
 */
export function sanitizePayload<T>(input: T): T {
  if (input === null || typeof input !== "object") return input;
  if (Array.isArray(input)) {
    return input.map((item) => sanitizePayload(item)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype" || key.startsWith("$")) {
      continue;
    }
    clean[key] = sanitizePayload(value);
  }
  return clean as T;
}

export type SafeFileKind = "jpeg" | "png" | "webp" | "pdf";

/** What the first bytes say the file really is, whatever its name claims. */
function sniff(bytes: Uint8Array): SafeFileKind | null {
  const at = (offset: number, ...values: number[]) => values.every((value, index) => bytes[offset + index] === value);
  if (at(0, 0xff, 0xd8, 0xff)) return "jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "pdf";
  return null;
}

/**
 * PDF features that run code or carry other files. A scanned PAN card needs none of
 * them, so a PDF that has any is turned away. OpenAction is not listed: plain
 * exports use it to set the first page or zoom, and a script it starts is caught
 * by the JavaScript and JS names anyway.
 */
const PDF_ACTIVE = /\/(JavaScript|JS|Launch|EmbeddedFile|EmbeddedFiles|AA|RichMedia|XFA|SubmitForm|ImportData)(?![A-Za-z0-9])/;

/**
 * The parts of a PDF that describe it, without the stream data. Image data is
 * random bytes that can spell any keyword by chance, so it is cut out, and names
 * written in hex (#61 for "a") are spelled out so they cannot hide.
 */
function pdfStructure(bytes: Uint8Array): string {
  // windows-1252 keeps every byte as one character, so the keywords can be searched.
  const text = new TextDecoder("latin1").decode(bytes);
  return text
    .replace(/stream\r?\n[\s\S]*?endstream/g, " ")
    .replace(/#([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

/**
 * Check a file by its content: it must really be one of the allowed kinds, and a
 * PDF must be named as a PDF and carry no scripts or attachments. A photo may have
 * the wrong extension (a WEBP saved as .jpg is common): it is redrawn anyway.
 * Returns a problem to show, or null when the file is fine.
 *
 * Scripts inside compressed object streams cannot be seen from here; the server
 * scan is the check for those.
 */
export async function checkFileContent(file: File, allowed: SafeFileKind[]): Promise<string | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  if (!kind || !allowed.includes(kind)) return "That file is not a real photo or PDF. Upload a JPG, PNG, WEBP or PDF.";
  const namedPdf = file.type === "application/pdf";
  if ((kind === "pdf") !== namedPdf) return "The file type does not match its name. Upload the original file.";
  if (kind === "pdf") {
    const text = new TextDecoder("latin1").decode(bytes);
    if (!text.includes("%%EOF")) return "This PDF looks damaged. Upload it again.";
    if (PDF_ACTIVE.test(pdfStructure(bytes))) return "This PDF has scripts or attachments in it. Upload a plain scan or a photo.";
  }
  return null;
}

/**
 * Draw a photo onto a fresh canvas and save it as a new JPEG. Only the pixels
 * survive: anything hidden after or inside the image data is dropped, and so is
 * the location and camera data phones add. Large photos are scaled down.
 */
export async function redrawImage(file: File, maxSide = 2400): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not read that photo.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error("Could not read that photo.");
    const base = file.name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-").slice(0, 60) || "photo";
    return new File([blob], `${base}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
  } finally {
    bitmap.close();
  }
}

const PORTFOLIO_MAX_BYTES = 25 * 1024 * 1024;
const PORTFOLIO_BLOCKED_EXT = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|js|mjs|cjs|jar|sh|app|dmg|apk|html?|xhtml|svg|hta|lnk|iso|reg|wasm|php|py|rb)$/i;
const PORTFOLIO_ALLOWED_EXT = /\.(pdf|png|jpe?g|webp|docx?)$/i;

/**
 * Validates portfolio uploads (PDF, JPG, PNG, WEBP, DOC, DOCX) by filename hygiene,
 * size bounds, executable-header blocking, and magic bytes.
 */
export async function checkPortfolioFile(file: File): Promise<{ file: File } | { problem: string }> {
  const cleanedName = cleanText(file.name, 200);
  if (cleanedName !== file.name || file.name.includes("/") || file.name.includes("\\") || file.name.includes("..")) {
    return { problem: "Invalid filename characters. Rename the file and try again." };
  }
  if (PORTFOLIO_BLOCKED_EXT.test(cleanedName)) {
    return { problem: "Executable or script files are not allowed." };
  }
  if (!PORTFOLIO_ALLOWED_EXT.test(cleanedName)) {
    return { problem: "Upload a PDF, image or Word document." };
  }
  if (file.size === 0) return { problem: "That file is empty." };
  if (file.size > PORTFOLIO_MAX_BYTES) return { problem: "Work samples must be under 25MB." };

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { problem: "Could not read that file. Try again." };
  }
  const at = (offset: number, ...values: number[]) => values.every((value, index) => bytes[offset + index] === value);
  if (at(0, 0x4d, 0x5a) || at(0, 0x7f, 0x45, 0x4c, 0x46) || at(0, 0xcf, 0xfa, 0xed, 0xfe) || at(0, 0xfe, 0xed, 0xfa, 0xcf) || at(0, 0x23, 0x21)) {
    return { problem: "Executable programs cannot be uploaded." };
  }

  const ext = cleanedName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") {
    if (!at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return { problem: "That file is not a valid PDF." };
    const text = new TextDecoder("latin1").decode(bytes);
    if (!text.includes("%%EOF")) return { problem: "This PDF looks damaged. Upload it again." };
    if (PDF_ACTIVE.test(pdfStructure(bytes))) return { problem: "This PDF has scripts or attachments in it. Upload a plain PDF." };
    return { file };
  }
  if (ext === "docx") {
    if (!at(0, 0x50, 0x4b, 0x03, 0x04) && !at(0, 0x50, 0x4b, 0x05, 0x06)) {
      return { problem: "That file is not a valid Word (.docx) document." };
    }
    return { file };
  }
  if (ext === "doc") {
    if (!at(0, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) {
      return { problem: "That file is not a valid Word (.doc) document." };
    }
    return { file };
  }
  const kind = sniff(bytes);
  const expectedImage = ext === "jpg" || ext === "jpeg" ? "jpeg" : ext;
  if (!kind || kind !== expectedImage) {
    return { problem: "That image does not match its file extension." };
  }
  if (typeof createImageBitmap === "function") {
    try {
      return { file: await redrawImage(file) };
    } catch {
      return { problem: "Could not read that image. Save it again and retry." };
    }
  }
  return { file };
}
