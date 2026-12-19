import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("VITE_BACKEND_MODE", "rest");
  vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/api/v1");
  vi.stubGlobal("__DOLANCER_DEMO__", false);
});

import { ApiError } from "@/lib/api-client";
import { addChatFiles, CHAT_MAX_FILE_BYTES, isAllowedChatFile } from "@/features/chat/attachments";
import { ChatOutbox, type OutboxItem } from "@/features/chat/outbox";

const file = (name: string, type: string, size = 10) => ({ name, type, size }) as File;

describe("chat attachments (DL-CH-03)", () => {
  it("rejects types the server refuses, including SVG and HTML", () => {
    expect(isAllowedChatFile(file("logo.svg", "image/svg+xml"))).toBe(false);
    expect(isAllowedChatFile(file("page.html", "text/html"))).toBe(false);
    expect(isAllowedChatFile(file("run.exe", ""))).toBe(false);
    expect(isAllowedChatFile(file("brief.pdf", "application/pdf"))).toBe(true);
    expect(isAllowedChatFile(file("notes.md", ""))).toBe(true);
  });

  it("explains each file it leaves out", () => {
    const { files, rejected } = addChatFiles(
      [],
      [file("a.png", "image/png"), file("b.svg", "image/svg+xml"), file("c.zip", "application/zip", CHAT_MAX_FILE_BYTES + 1)],
    );
    expect(files.map((f) => f.name)).toEqual(["a.png"]);
    expect(rejected).toEqual(["b.svg: this file type cannot be sent in chat.", "c.zip: files must be 50 MB or smaller."]);
  });

  it("caps a message at 10 files", () => {
    const many = Array.from({ length: 12 }, (_, i) => file(`f${i}.txt`, "text/plain"));
    const { files, rejected } = addChatFiles([], many);
    expect(files).toHaveLength(10);
    expect(rejected).toHaveLength(2);
  });

  it("does not upload a file again when the send is retried", async () => {
    let failSend = true;
    const uploads: string[] = [];
    const item: OutboxItem = {
      clientMessageId: "cm_f",
      body: "",
      createdAt: "2026-12-19T10:00:00.000Z",
      files: [file("a.pdf", "application/pdf"), file("b.pdf", "application/pdf")],
      attachmentIds: [],
      attachments: [],
    };
    const box = new ChatOutbox(
      "p1:internal",
      async (job) => {
        while (job.attachmentIds.length < job.files.length) {
          const f = job.files[job.attachmentIds.length]!;
          uploads.push(f.name);
          job.attachmentIds.push(`att-${f.name}`);
        }
        if (failSend) throw new ApiError(0, "offline");
        return { id: "srv", authorId: "u", body: "", createdAt: job.createdAt, clientMessageId: job.clientMessageId };
      },
      () => undefined,
      { storage: null, isOnline: () => true },
    );
    await box.submit(item);
    failSend = false;
    await box.flush();
    expect(uploads).toEqual(["a.pdf", "b.pdf"]);
    expect(box.items()).toHaveLength(0);
  });
});
