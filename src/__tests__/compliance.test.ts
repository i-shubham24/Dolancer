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
import { clearSignupContext, getSignupContext, isDoerRole, setSignupContext } from "@/lib/api-client";
import {
  completeDoerSignup,
  consentGiven,
  NON_DOER_ERROR,
  profileBasicsBody,
  requestCodeBody,
  SIGNUP_NOT_AVAILABLE,
  signupBody,
  verifyEmailOtp,
} from "@/features/auth/api";
import { declineBody, mapOfferDto } from "@/features/pool/api";
import { mapProject } from "@/features/work/api";
import { workbenchGates, workStage } from "@/lib/status";
import { mapReadiness } from "@/features/dashboard/api";
import { createTicketBody, createdTicketId, publicContactBody, ticketThread } from "@/features/tickets/api";
import { mapSkillOptions, skillsPatchBody } from "@/features/skills/api";
import { mapEarningsSummary, mapTdsCertificates } from "@/features/earnings/api";
import { mapPayouts } from "@/features/payouts/api";
import { mapLevel, mapPortfolio } from "@/features/profile/api";
import { mapNotificationPreferences } from "@/features/notifications/api";
import { checkPortfolioFile } from "@/lib/input-safety";

/*
 * Chat fixtures follow the backend serializer at 546768d
 * (`src/modules/chat/chat.serializer.ts` SerializedMessage): `sender { role, label,
 * isOwn, doerCode? }` with role `coordinator | expert | client | system`, the label
 * "Supervisor" for the coordinator on the internal channel, `status` `sending | sent |
 * in_review | blocked | held | removed`, and `heldReason` `contact_details | identity_reveal`.
 */
describe("DL-07 / DL-08 / DL-35: chat ownership and sender mapping", () => {
  it("maps sender.isOwn = true cleanly without a peer label", () => {
    const mapped = mapChatMessage("proj-1", {
      id: "msg-1",
      body: "Here is my update",
      createdAt: "2026-12-15T09:00:00.000Z",
      sender: { role: "expert", label: null, isOwn: true, doerCode: "D1" },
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
      sender: { role: "expert", label: "Design Expert", isOwn: false, doerCode: "D2" },
      status: "sent",
    });
    expect(coDoer.isOwn).toBe(false);
    expect(coDoer.senderLabel).toBe("Design Expert · D2");

    const supervisor = mapChatMessage("proj-1", {
      id: "msg-3",
      body: "Please check page 2",
      createdAt: "2026-12-15T09:02:00.000Z",
      sender: { role: "coordinator", label: "Supervisor", isOwn: false },
      status: "sent",
    });
    expect(supervisor.senderLabel).toBe("Supervisor");

    const heldOwn = mapChatMessage("proj-1", {
      id: "msg-4",
      body: "Call me on 9876543210",
      createdAt: "2026-12-15T09:03:00.000Z",
      sender: { role: "expert", label: null, isOwn: true },
      status: "blocked",
      heldReason: "contact_details",
    });
    expect(heldOwn.isOwn).toBe(true);
    expect(heldOwn.state).toBe("held");
    expect(heldOwn.heldReason).toBe("contact_details");

    const sending = mapChatMessage("proj-1", {
      id: "msg-5",
      body: "Checking attachment",
      createdAt: "2026-12-15T09:04:00.000Z",
      sender: { role: "expert", label: null, isOwn: true },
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

describe("DL-16 / DLN-10: earnings shown exactly as DO-010 returns them", () => {
  // Fixture copied from backend-tickets.md DO-010 `GET /api/v1/doer/earnings`.
  const earnings = {
    balances: { availableInrMinor: 1800000, pendingInrMinor: 950000, lifetimePaidInrMinor: 12400000, pendingExplanation: "Earned on delivered work." },
    fy: { label: "2026-27", grossInrMinor: 13200000, tdsInrMinor: 1320000, netInrMinor: 11880000, tdsThresholdCrossed: true },
    payouts: [
      { id: "po_1", projectId: "p_9a", projectLabel: "Design · Brand identity", grossInrMinor: 1800000, tdsInrMinor: 180000, netInrMinor: 1620000, status: "paid", method: { kind: "upi" as const, label: "jane***@okhdfc" }, utr: "412345678901", approvedAt: "2026-12-01T10:00:00Z", settledAt: "2026-12-02T10:00:00Z", kind: "project" },
    ],
    nextCursor: null,
  };

  it("uses the FY block for gross, TDS and net so they describe the same year", () => {
    const summary = mapEarningsSummary(earnings);
    expect(summary).toMatchObject({ grossPaise: 13200000, taxWithheldPaise: 1320000, netPaise: 11880000, fy: "2026-27" });
    expect(summary.balances?.lifetimePaidInrMinor).toBe(12400000);
  });

  it("keeps gross, TDS and net per payout and reads method { kind, label }", () => {
    const [row] = mapPayouts([...earnings.payouts, { bogus: true } as never]);
    expect(row).toMatchObject({ grossPaise: 1800000, tdsPaise: 180000, netPaise: 1620000, status: "paid", methodKind: "upi", methodName: "jane***@okhdfc", projectLabel: "Design · Brand identity" });
    expect(mapPayouts([...earnings.payouts, { bogus: true } as never])).toHaveLength(1);
  });

  it("only offers a TDS certificate download when DO-010 says it is available", () => {
    // DO-010: `[{ fy, quarter, available, url }]`.
    const certs = mapTdsCertificates([
      { fy: "2026-27", quarter: "Q3", available: true, url: "https://files.example/16a.pdf" },
      { fy: "2026-27", quarter: "Q4", available: false, url: null },
    ]);
    expect(certs.map((cert) => cert.available)).toEqual([true, false]);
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

  it("DLN-04: reads the working link from the DO-009 row, so Start unlocks", () => {
    // DO-009 list/detail item (backend-tickets.md).
    const project = mapProject({
      id: "pd_1",
      projectId: "p_9a",
      category: "design",
      doerStatus: "not_started",
      projectStatus: "in_progress",
      workingLink: "https://docs.google.com/document/d/1",
      createdAt: "2026-12-01T10:00:00Z",
      updatedAt: "2026-12-01T10:00:00Z",
    });
    expect(project.workingDocUrl).toBe("https://docs.google.com/document/d/1");
    expect(workbenchGates(project).canStart).toBe(true);
    expect(workStage(project).label).toBe("Not started");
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

describe("P0: sign-in and onboarding contracts", () => {
  it("DL-38: request-code sends only the RequestCodeDto fields", () => {
    expect(Object.keys(requestCodeBody("doer@example.com", true)).sort()).toEqual(["email", "purpose"]);
    expect(requestCodeBody("doer@example.com", true).purpose).toBe("DOLANCER_SIGNUP");
  });

  it("DL-01: a new email with no signup token opens onboarding for /auth/register", async () => {
    // Backend main 78eb657 (`auth.service.ts` verifyCode, new email): no token. The email is
    // verified and passwordless `POST /auth/register` accepts it for 30 minutes.
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ verified: true, userExists: false, email: "new@example.com", message: "Email verified. Please complete your registration." }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    await expect(verifyEmailOtp("new@example.com", "123456", true)).resolves.toEqual({ status: "needs_signup" });
    expect(getSignupContext()).toEqual(expect.objectContaining({ token: "", email: "new@example.com" }));
    expect(SIGNUP_NOT_AVAILABLE).toMatch(/not available yet/);
    clearSignupContext();
    vi.unstubAllGlobals();
  });

  it("DLN-01: keeps the AUTH-002 signup token across a reload until it expires", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
    // AUTH-002 verify-code (new email): `{ verified, userExists: false, signupToken, expiresInSeconds }`.
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ verified: true, userExists: false, signupToken: "eyJ.signup", expiresInSeconds: 1800 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    const outcome = await verifyEmailOtp("new@example.com", "123456", true);
    expect(outcome).toEqual({ status: "needs_signup" });
    const stored = JSON.parse(sessionStorage.getItem("dolancer.signup") ?? "null") as { token: string } | null;
    expect(stored?.token).toBe("eyJ.signup");
    expect(getSignupContext()?.token).toBe("eyJ.signup");
    expect(getSignupContext(Date.now() + 1801 * 1000)).toBeNull();
    expect(store.has("dolancer.signup")).toBe(false);
    clearSignupContext();
    vi.unstubAllGlobals();
  });

  it("DLN-02: nothing is sent unless all three consent ticks are given", async () => {
    setSignupContext("eyJ.signup", "new@example.com", 1800);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const base = {
      fullName: "Jane Doe",
      phoneE164: "+919876543210",
      dateOfBirth: "1998-04-02",
      country: "IN",
      timezone: "Asia/Kolkata",
      fields: ["design"],
      subCategories: ["logo-design"],
      experienceTier: "INTERMEDIATE" as const,
      yearsExperience: 3,
      portfolioUrl: "https://behance.net/jane",
    };
    await expect(completeDoerSignup({ ...base, consent: { adult: true, terms: false, privacy: true } })).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(consentGiven({ adult: true, terms: true, privacy: true })).toBe(true);
    clearSignupContext();
    vi.unstubAllGlobals();
  });

  it("AUTH-002: the signup body has exactly the planned fields", () => {
    const body = signupBody({ fullName: "Jane Doe", phoneE164: "+919876543210", dateOfBirth: "1998-04-02", country: "in", timezone: "Asia/Kolkata", referralCode: "MAYA-7F3K" });
    expect(Object.keys(body).sort()).toEqual(
      ["country", "dateOfBirth", "fullName", "phoneE164", "privacyVersion", "referralCode", "termsVersion", "timezone", "whatsappE164"].sort(),
    );
    expect(body.country).toBe("IN");
  });

  it("DLN-05: profile PATCH sends whatsappE164 in E.164 without spaces", () => {
    expect(profileBasicsBody({ fullName: "Jane", whatsapp: "+91 98765 43210" })).toEqual({ fullName: "Jane", whatsappE164: "+919876543210" });
    expect(profileBasicsBody({ fullName: "Jane", whatsapp: null })).toEqual({ fullName: "Jane" });
  });
});

describe("P1: readiness, skills, tickets", () => {
  it("DLN-03: maps DO-004 eligibleForOffers and items; training never unlocks or locks", () => {
    // Fixture copied from backend-tickets.md DO-004.
    const gate = mapReadiness({
      prompt: "Want to start earning? Get verified.",
      eligibleForOffers: false,
      items: [
        { key: "profile", label: "Complete your profile", done: true },
        { key: "portfolio", label: "Add a portfolio item", done: true },
        { key: "verification", label: "Verify your identity", done: false, state: "UNVERIFIED" },
        { key: "payout", label: "Add payout details", done: false },
      ],
      done: 2,
      total: 4,
      training: { recommendedModules: 3, completed: 1, gating: false },
    });
    expect(gate).toMatchObject({ unlocked: false, kycDone: false, skillsDone: true, portfolioDone: true, payoutDone: false, stepsDone: 2, totalSteps: 4, verificationState: "UNVERIFIED" });
    expect(mapReadiness({ eligibleForOffers: true, items: [{ key: "verification", done: true }], training: { recommendedModules: 3, completed: 0 } }).unlocked).toBe(true);
  });

  it("DLN-05: skills use slugs and a field never selects all its sub-categories", () => {
    // SUB-001 categories + DO-001 profile.
    const options = mapSkillOptions(
      { version: 3, categories: [{ slug: "design", name: "Design", subCategories: [{ slug: "logo", name: "Logo" }, { slug: "brand-identity", name: "Brand identity" }] }] },
      { fields: ["design"], subCategories: ["logo"] },
    );
    expect(options.filter((option) => option.selected).map((option) => option.id)).toEqual(["logo"]);
    expect(skillsPatchBody(options.filter((option) => option.selected))).toEqual({ fields: ["design"], subCategories: ["logo"] });
  });

  it("DL-26: ticket create matches CreateTicketDto and reads { ticket } from the response", () => {
    const body = createTicketBody({ subject: "Payout not received", category: "payout", body: "My payout for last week is missing.", projectId: "p_9a" });
    expect(Object.keys(body).sort()).toEqual(["description", "issueType", "projectId", "subject"]);
    // Today: `tickets.service.ts` createTicket returns `{ success, message, ticket }`.
    expect(createdTicketId({ success: true, message: "Support ticket submitted successfully.", ticket: { id: "t-uuid" } })).toBe("t-uuid");
    // SUP-001: `{ id, reference, status, message }`.
    expect(createdTicketId({ id: "t_1" })).toBe("t_1");
  });

  it("DL-26: the opening description shows as the first message", () => {
    // `support_tickets` row shape (prisma SupportTicket).
    const thread = ticketThread({ id: "t-1", userId: "u-1", subject: "Payout", issueType: "Payment or payout", description: "Missing payout for project.", status: "Open", createdAt: "2026-12-10T10:00:00Z" });
    expect(thread).toHaveLength(1);
    expect(thread[0]).toMatchObject({ authorId: "u-1", body: "Missing payout for project." });
  });
});

describe("P2: planned-shape alignment", () => {
  it("DLN-10: decline sends { reason } as DO-007 plans", () => {
    expect(declineBody("deadline_tight")).toEqual({ reason: "Deadline too tight" });
    expect(declineBody()).toEqual({});
  });

  it("DLN-10: public contact sends the SUP-002 body", () => {
    const body = publicContactBody({ name: "Jane", email: "jane@example.com", category: "payout", subject: "Late payout", message: "Still waiting on it.", website: "" });
    expect(Object.keys(body).sort()).toEqual(["brand", "email", "message", "name", "projectId", "subject", "website"]);
    expect(body).toMatchObject({ brand: "dolancer", subject: "payout" });
  });

  it("DLN-10: level and portfolio read DO-011 and DO-001 shapes", () => {
    const level = mapLevel({
      level: 1,
      projectsCompleted: 7,
      averageRating: 4.3,
      ratingsCount: 9,
      recentRatings: [{ projectLabel: "Design · Logo", stars: 5, source: "client", dimension: "overall", at: "2026-12-01T10:00:00Z" }],
    });
    expect(level).toMatchObject({ level: 1, count: 7, average: 4.3 });
    expect(level.recentRatings[0]).toMatchObject({ projectLabel: "Design · Logo", stars: 5 });
    const portfolio = mapPortfolio([
      { id: "pf_1", type: "link", url: "https://behance.net/x", title: "Brand work" },
      { id: "pf_2", type: "file", fileName: "deck.pdf" },
    ]);
    expect(portfolio.map((item) => item.type)).toEqual(["link", "file"]);
    expect(portfolio[1]?.url).toBeNull();
  });

  it("DL-30: notification preferences read the NT-006 doer shape", () => {
    expect(mapNotificationPreferences({ inApp: { enabled: true, locked: true }, email: false, push: true })).toEqual({ emailEnabled: false, pushEnabled: true, available: true });
  });

  it("validates portfolio uploads with magic bytes and blocks disguised executables and scripted PDFs", async () => {
    const fakeDocx = new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00])], "resume.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    const fakeSvg = new File(["<svg onload='alert(1)'/>"], "logo.svg", { type: "image/svg+xml" });
    const scriptPdf = new File(["%PDF-1.7\n<< /JS (1) >>\n%%EOF"], "sample.pdf", { type: "application/pdf" });
    const validDocx = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])], "sample.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });

    expect("problem" in (await checkPortfolioFile(fakeDocx))).toBe(true);
    expect("problem" in (await checkPortfolioFile(fakeSvg))).toBe(true);
    expect("problem" in (await checkPortfolioFile(scriptPdf))).toBe(true);
    const ok = await checkPortfolioFile(validDocx);
    expect("file" in ok).toBe(true);
  });
});
