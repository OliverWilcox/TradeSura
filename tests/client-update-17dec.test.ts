import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: { visitReasonContent: { findMany: vi.fn(async () => []) } } }));

import { emailText, hideLinkCodes } from "@/lib/email";
import { VISIT_REASONS, defaultContent, labelProblem, safeLabel } from "@/lib/visit-reasons";

describe("the email copy kept as evidence", () => {
  it("is the email's text, links written out, without markup", () => {
    const text = emailText(`<style>p{color:red}</style><p>Hi Sarah,</p><p>Your plan ends on <b>1 January</b> &amp; that&#39;s that.<br>Thanks</p><p><a href="https://tradesura.com/rejoin/abc">Rejoin</a></p>`);
    expect(text).toBe("Hi Sarah,\nYour plan ends on 1 January & that's that.\nThanks\nRejoin (https://tradesura.com/rejoin/abc)");
  });

  it("hides the codes in a customer's links, which work like passwords", () => {
    expect(hideLinkCodes("Your plan: https://tradesura.com/portal/AbC_123-xyzQwErTy9 and https://tradesura.com/smith?o=Q1w2E3r4T5y6U7i8&demo=1")).toBe(
      "Your plan: https://tradesura.com/portal/… and https://tradesura.com/smith?o=…&demo=1",
    );
    expect(hideLinkCodes("Call 01234 567890, ref TS-P12345678901234567")).toBe("Call 01234 567890, ref TS-P12345678901234567");
  });
});

describe("visit reason labels (Engineer 6.3.2)", () => {
  it("refuses cover, breakdowns and emergencies in any reason's label, however it's spelt", () => {
    for (const label of ["Breakdown / repair", "Break-down", "Boiler broken down", "Brokendown boiler", "Emergency call-out", "Boiler cover", "Landlord covered"]) {
      expect(labelProblem(label), label).not.toBeNull();
    }
    for (const label of ["Repair", "Landlord safety check", "Boiler recovery check", "Discovered a leak"]) {
      expect(labelProblem(label), label).toBeNull();
    }
  });

  it("ships labels that pass, and reads a label that doesn't as the shipped one", () => {
    for (const reason of VISIT_REASONS) expect(labelProblem(defaultContent(reason).label), reason).toBeNull();
    expect(defaultContent("breakdown").label).toBe("Repair");
    expect(safeLabel("breakdown", "Breakdown / repair")).toBe("Repair");
    expect(safeLabel("landlord", "Landlord emergency cover")).toBe("Landlord safety check");
    expect(safeLabel("my_reason", "Emergency")).toBe(defaultContent("other").label);
    expect(safeLabel("breakdown", "Fixed it")).toBe("Fixed it");
  });
});
