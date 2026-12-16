import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";

vi.hoisted(() => {
  vi.stubEnv("VITE_BACKEND_MODE", "rest");
  vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/api/v1");
  vi.stubGlobal("__DOLANCER_DEMO__", false);
});

import {
  normalizeAvailability,
  normalizeCategorySlug,
  normalizeDoerLevel,
  normalizeDoerStatus,
  normalizeProjectStatus,
} from "@/api/adapters";
import { mapChatMessage } from "@/features/chat/api";
import { computeSection194JTds, TDS_194J_THRESHOLD_PAISE } from "@/lib/fy";
import { isDoerRole } from "@/lib/api-client";
import { NON_DOER_ERROR, verifyEmailOtp } from "@/features/auth/api";
import { mapOfferDto } from "@/features/pool/api";
import { mapProject } from "@/features/work/api";
import { workbenchGates } from "@/lib/status";

describe("DL-07 / DL-08 / DL-35: chat ownership and sender mapping", () => {
  it("maps sender.isOwn = true cleanly without a peer label", () => {
    const mapped = mapChatMessage("proj-1", {
      id: "msg-1",
      body: "Here is my update",
      createdAt: "2026-12-15T09:00:00.000Z",
      sender: { role: "expert", label: "Writer", isOwn: true, doerCode: "D1" },
      status: "sent",
    });

    expect(mapped.isOwn).toBe(true);
    expect(mapped.senderLabel).toBeNull();
    expect(mapped.state).toBe("delivered");
  });

  it("renders other experts as label + doerCode and maps supervisor/held states", () => {
    const coDoer = mapChatMessage("proj-1", {
      id: "msg-2",
      body: "Completed section A",
      createdAt: "2026-12-15T09:01:00.000Z",
      sender: { role: "expert", label: "Design", isOwn: false, doerCode: "D2" },
      status: "sent",
    });
    expect(coDoer.isOwn).toBe(false);
    expect(coDoer.senderLabel).toBe("Design · D2");

    const supervisor = mapChatMessage("proj-1", {
      id: "msg-3",
      body: "Please check page 2",
      createdAt: "2026-12-15T09:02:00.000Z",
      sender: { role: "coordinator", label: "Ananya", isOwn: false },
      status: "sent",
    });
    expect(supervisor.senderLabel).toBe("Ananya");

    const heldOwn = mapChatMessage("proj-1", {
      id: "msg-4",
      body: "Call me on 9876543210",
      createdAt: "2026-12-15T09:03:00.000Z",
      sender: { role: "expert", label: "Writer", isOwn: true },
      status: "blocked",
      heldReason: "contact",
    });
    expect(heldOwn.isOwn).toBe(true);
    expect(heldOwn.state).toBe("held");
    expect(heldOwn.heldReason).toBe("contact");

    const sending = mapChatMessage("proj-1", {
      id: "msg-5",
      body: "Checking attachment",
      createdAt: "2026-12-15T09:04:00.000Z",
      sender: { role: "expert", label: "Writer", isOwn: true },
      status: "sending",
    });
    expect(sending.state).toBe("pending");
  });

  it("never surfaces client identities in chat sender labels (BR-001)", () => {
    const leaked = mapChatMessage("proj-1", {
      id: "msg-6",
      body: "Hello",
      createdAt: "2026-12-15T09:05:00.000Z",
      sender: { role: "client", label: "Acme Corp Pvt Ltd", isOwn: false },
      status: "sent",
    });
    expect(leaked.senderLabel).toBe("Client");
  });
});

describe("DL-15 / DL-16: Section 194J TDS on cumulative FY payments over ₹50,000", () => {
  it("keeps the statutory ₹50,000 threshold (5,000,000 paise)", () => {
    expect(TDS_194J_THRESHOLD_PAISE).toBe(5_000_000);
  });

  it("withholds 0 TDS at or below ₹50,000 cumulative FY gross", () => {
    const under = computeSection194JTds({
      previousFyGrossPaise: 3_000_000,
      currentGrossPaise: 2_000_000,
    });
    expect(under.tdsPaise).toBe(0);
    expect(under.netPaise).toBe(2_000_000);
  });

  it("applies 10% cumulative TDS when FY gross exceeds ₹50,000", () => {
    const crossing = computeSection194JTds({
      previousFyGrossPaise: 4_000_000,
      currentGrossPaise: 2_000_000,
      previousFyTdsPaise: 0,
    });
    expect(crossing.grossPaise).toBe(2_000_000);
    expect(crossing.tdsPaise).toBe(600_000);
    expect(crossing.netPaise).toBe(1_400_000);

    const subsequent = computeSection194JTds({
      previousFyGrossPaise: 6_000_000,
      currentGrossPaise: 1_000_000,
      previousFyTdsPaise: 600_000,
    });
    expect(subsequent.tdsPaise).toBe(100_000);
    expect(subsequent.netPaise).toBe(900_000);
  });
});

describe("DL-02: sign-in role gate", () => {
  it("allows only doer role and rejects client or internal staff roles", () => {
    expect(isDoerRole("DOER")).toBe(true);
    expect(isDoerRole("doer")).toBe(true);
    expect(isDoerRole("USER")).toBe(false);
    expect(isDoerRole("CLIENT")).toBe(false);
    expect(isDoerRole("SUPERVISOR")).toBe(false);
    expect(isDoerRole("ADMIN")).toBe(false);
    expect(isDoerRole(null)).toBe(false);
    expect(NON_DOER_ERROR).toBe("This account can't be used on Dolancer.");
  });
});

describe("BR-001: no client identity or quote/margin fields on offer or project models", () => {
  it("strips extra client/pricing fields when mapping offers and projects", () => {
    const dirtyOfferPayload = {
      id: "offer-1",
      projectId: "proj-9",
      category: "Engineering",
      subCategory: "React Dashboard",
      status: "OFFERED",
      payoutInrMinor: 450000,
      doerBrief: "Build analytics charts",
      createdAt: "2026-12-15T08:00:00.000Z",
      supervisor: { firstName: "Riya" },
      clientName: "Secret Client Co",
      clientEmail: "founder@secretclient.in",
      quoteAmountInrMinor: 1500000,
      platformMarginPaise: 510000,
    };

    const offer = mapOfferDto(
      dirtyOfferPayload as Parameters<typeof mapOfferDto>[0],
      "offer",
    );
    const offerJson = JSON.stringify(offer);
    expect(offerJson).not.toContain("Secret Client Co");
    expect(offerJson).not.toContain("founder@secretclient.in");
    expect(offerJson).not.toContain("1500000");
    expect(offerJson).not.toContain("510000");
    expect(offer.payoutPaise).toBe(450000);
    expect(offer.supervisorFirstName).toBe("Riya");

    const dirtyProjectPayload = {
      id: "proj-9",
      category: "Engineering",
      doerStatus: "in_progress",
      createdAt: "2026-12-15T08:00:00.000Z",
      updatedAt: "2026-12-15T09:00:00.000Z",
      payoutInrMinor: 450000,
      doerBrief: "Build analytics charts",
      clientName: "Secret Client Co",
      clientPhone: "+919999988888",
      clientPrice: 15000,
    };

    const project = mapProject(
      dirtyProjectPayload as Parameters<typeof mapProject>[0],
    );
    const projectJson = JSON.stringify(project);
    expect(projectJson).not.toContain("Secret Client Co");
    expect(projectJson).not.toContain("+919999988888");
    expect(projectJson).not.toContain("clientPrice");
  });
});

describe("Dolancer Blockers: statuses, projectId for chat, listingId, availability, 2FA", () => {
  it("normalizes statuses, categories, numeric levels, and uppercase availability without crashing", () => {
    expect(normalizeProjectStatus("UNDER_REVIEW")).toBe("awaiting_quote");
    expect(normalizeProjectStatus("REVISION_REQUESTED")).toBe("in_progress");
    expect(normalizeProjectStatus("DRAFT")).toBe("DRAFT");
    expect(normalizeProjectStatus("CUSTOM_STATE")).toBe("CUSTOM_STATE");
    expect(normalizeDoerStatus("ACCEPTED")).toBe("not_started");
    expect(normalizeCategorySlug("CONTENT_WRITING")).toBe("writing");
    expect(normalizeCategorySlug("RESEARCH_BUSINESS")).toBe("research");
    expect(normalizeDoerLevel("L2")).toBe(2);
    expect(normalizeAvailability("BUSY")).toBe("busy");
    expect(normalizeAvailability("AWAY")).toBe("away");
    expect(normalizeAvailability("UNKNOWN")).toBe("available");
  });

  it("maps ACCEPTED to not_started, keeps projectId distinct from id, and enforces Start/Submit gates", () => {
    const accepted = mapProject({
      id: "pd-1",
      projectId: "proj-actual-99",
      category: "CONTENT_WRITING",
      doerStatus: "ACCEPTED",
      projectStatus: "IN_PROGRESS",
      createdAt: "2026-12-15T08:00:00.000Z",
      updatedAt: "2026-12-15T08:00:00.000Z",
    });

    expect(accepted.id).toBe("pd-1");
    expect(accepted.projectId).toBe("proj-actual-99");
    expect(accepted.doerStatus).toBe("not_started");
    expect(accepted.category).toBe("writing");

    const noLinkGates = workbenchGates(accepted);
    expect(noLinkGates.canStart).toBe(false);
    expect(noLinkGates.canSubmit).toBe(false);

    const readyGates = workbenchGates({ ...accepted, workingDocUrl: "https://docs.google.com/doc/1" });
    expect(readyGates.canStart).toBe(true);
    expect(readyGates.canSubmit).toBe(false);
  });

  it("keeps pool listingId separate from projectId on open pool offers", () => {
    const offer = mapOfferDto(
      {
        id: "listing-77",
        projectId: "proj-55",
        poolListingId: "listing-77",
        category: "UI_UX_DESIGN",
        status: "OFFERED",
        payoutInrMinor: 350000,
        createdAt: "2026-12-15T08:00:00.000Z",
      },
      "open_pool",
    );
    expect(offer.id).toBe("proj-55");
    expect(offer.listingId).toBe("listing-77");
    expect(offer.category).toBe("design");
  });

  it("handles requiresTwoFactor tempToken cleanly in verifyEmailOtp", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ verified: true, userExists: true, requiresTwoFactor: true, tempToken: "t-2fa" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const outcome = await verifyEmailOtp("doer@example.com", "123456", false);
    expect(outcome).toEqual({ status: "needs_2fa", email: "doer@example.com", tempToken: "t-2fa" });
    vi.unstubAllGlobals();
  });
});

describe("House copy rules across src/ and index.html", () => {
  it("contains no banned words, em/en dashes, or outdated tax thresholds", () => {
    const root = resolve(process.cwd());
    const srcRoot = join(root, "src");
    const files: string[] = [join(root, "index.html")];

    function walk(dir: string) {
      for (const entry of readdirSync(dir)) {
        if (entry.startsWith("._")) continue;
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if ([".ts", ".tsx", ".css", ".html"].includes(extname(full))) files.push(full);
      }
    }
    walk(srcRoot);

    const rules: Array<[RegExp, string]> = [
      [new RegExp(["esc", "row"].join(""), "i"), "banned financial term"],
      [new RegExp(["₹\\s*30", ",000"].join("")), "outdated 30,000 TDS figure"],
      [/\u2014/, "em dash"],
      [/\u2013/, "en dash"],
      [/\s--\s/, "double hyphen"],
    ];

    const violations: string[] = [];
    for (const file of files) {
      const lines = readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        for (const [pattern, label] of rules) {
          if (pattern.test(line)) {
            violations.push(`${file}:${idx + 1} (${label})`);
          }
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
