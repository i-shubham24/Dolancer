/**
 * Chat attachment rules, mirroring the backend (chat.constants.ts): 50 MB a file, at
 * most 10 files a message, and a MIME allowlist without SVG or HTML, which can carry
 * script. Checking here only saves a wasted upload; the server checks again.
 */

export const CHAT_MAX_FILE_BYTES = 50 * 1024 * 1024;
export const CHAT_MAX_FILES = 10;

/** Extension to MIME type, for every type the server accepts. */
const ALLOWED: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  txt: "text/plain",
  csv: "text/csv",
  md: "text/markdown",
  json: "application/json",
  zip: "application/zip",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  mp4: "video/mp4",
  mov: "video/quicktime",
};

const ALLOWED_MIME = new Set([...Object.values(ALLOWED), "application/x-zip-compressed"]);

/** For the file picker's `accept`. */
export const CHAT_ATTACHMENT_ACCEPT = Object.keys(ALLOWED)
  .map((ext) => `.${ext}`)
  .join(",");

function extension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

/** True when the server would accept this type. A blank type falls back to the extension. */
export function isAllowedChatFile(file: Pick<File, "name" | "type">): boolean {
  if (file.type) return ALLOWED_MIME.has(file.type.toLowerCase());
  return extension(file.name) in ALLOWED;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Adds picked files to what is already attached. Returns the files to keep and one
 * message per file that was left out, so the doer knows why.
 */
export function addChatFiles(current: File[], picked: File[]): { files: File[]; rejected: string[] } {
  const files = [...current];
  const rejected: string[] = [];
  for (const file of picked) {
    if (!isAllowedChatFile(file)) {
      rejected.push(`${file.name}: this file type cannot be sent in chat.`);
    } else if (file.size > CHAT_MAX_FILE_BYTES) {
      rejected.push(`${file.name}: files must be 50 MB or smaller.`);
    } else if (file.size === 0) {
      rejected.push(`${file.name}: the file is empty.`);
    } else if (files.length >= CHAT_MAX_FILES) {
      rejected.push(`${file.name}: up to ${CHAT_MAX_FILES} files per message.`);
    } else {
      files.push(file);
    }
  }
  return { files, rejected };
}
