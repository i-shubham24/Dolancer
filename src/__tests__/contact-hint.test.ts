import { describe, expect, it } from "vitest";
import { CONTACT_HINT, looksLikeContactInfo } from "@/lib/input-safety";

describe("contact details hint (DL-CH-05)", () => {
  it("flags emails, phone numbers and outside chat links", () => {
    expect(looksLikeContactInfo("mail me at a.b@example.com")).toBe(true);
    expect(looksLikeContactInfo("call 98765 43210")).toBe(true);
    expect(looksLikeContactInfo("join wa.me/919876543210")).toBe(true);
    expect(looksLikeContactInfo("the draft is ready for review")).toBe(false);
  });

  it("uses the non-blocking copy", () => {
    expect(CONTACT_HINT).toBe("Messages with contact details are checked before delivery.");
  });
});
