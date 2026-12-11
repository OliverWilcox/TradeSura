import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";

// Ensure a deterministic test secret before importing lib/auth.
process.env.SESSION_SECRET = process.env.SESSION_SECRET || "test-session-secret-32-chars-minimum!!";

const mockHeaders = new Map<string, string>();

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (key: string) => mockHeaders.get(key.toLowerCase()) ?? null,
  }),
}));

const findUniqueEngineer = vi.fn();
const findFirstCustomer = vi.fn();
const findFirstTier = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    engineer: { findUnique: (...args: unknown[]) => findUniqueEngineer(...args) },
    customer: { findFirst: (...args: unknown[]) => findFirstCustomer(...args) },
    planTier: { findFirst: (...args: unknown[]) => findFirstTier(...args) },
  },
}));

describe("Security: Authentication, Token Isolation & Authorization", () => {
  beforeEach(() => {
    mockHeaders.clear();
    vi.clearAllMocks();
  });

  it("rejects missing, malformed, and invalid-signature Bearer tokens", async () => {
    const { getActor, verifyToken } = await import("@/lib/auth");

    // No header
    expect(await getActor()).toBeNull();

    // Wrong scheme
    mockHeaders.set("authorization", "Basic dXNlcjpwYXNz");
    expect(await getActor()).toBeNull();

    // Tampered / wrong-secret JWT
    const forged = await new SignJWT({ engineerId: "eng_victim" })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("wrong-secret-key-for-attacker-test!!"));
    expect(await verifyToken(forged)).toBeNull();

    mockHeaders.set("authorization", `Bearer ${forged}`);
    expect(await getActor()).toBeNull();
  });

  it("rejects alg=none unsigned JWT tokens", async () => {
    const { verifyToken } = await import("@/lib/auth");
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ engineerId: "eng_victim", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
    const unsignedToken = `${header}.${payload}.`;
    expect(await verifyToken(unsignedToken)).toBeNull();
  });

  it("rejects expired access tokens", async () => {
    const { signToken, verifyToken } = await import("@/lib/auth");
    const expired = await signToken({ engineerId: "eng_1" }, "-10s");
    expect(await verifyToken(expired)).toBeNull();
  });

  it("blocks cross-purpose token replay (non-session JWTs cannot authenticate as an engineer)", async () => {
    const { signToken, getActor } = await import("@/lib/auth");
    const statementToken = await signToken(
      { engineerId: "eng_1", statementFor: "eng_1", purpose: "fee-statement" },
      "15m",
    );
    mockHeaders.set("authorization", `Bearer ${statementToken}`);
    expect(await getActor()).toBeNull();
    expect(findUniqueEngineer).not.toHaveBeenCalled();
  });

  it("immediately revokes access for deleted owners and removed staff even before JWT expiry", async () => {
    const { signToken, getActor } = await import("@/lib/auth");

    // Deleted owner
    const ownerToken = await signToken({ engineerId: "eng_deleted" }, "30d");
    mockHeaders.set("authorization", `Bearer ${ownerToken}`);
    findUniqueEngineer.mockResolvedValueOnce({
      ownerId: null,
      staffRemovedAt: null,
      deletedAt: new Date("2026-12-01T00:00:00Z"),
      owner: null,
    });
    expect(await getActor()).toBeNull();

    // Removed staff member
    const staffToken = await signToken({ engineerId: "staff_1", biz: "owner_1" }, "30d");
    mockHeaders.set("authorization", `Bearer ${staffToken}`);
    findUniqueEngineer.mockResolvedValueOnce({
      ownerId: "owner_1",
      staffRemovedAt: new Date("2026-12-05T00:00:00Z"),
      deletedAt: null,
      owner: { deletedAt: null },
    });
    expect(await getActor()).toBeNull();
  });

  it("blocks staff tokens with a tampered biz claim targeting another owner's business", async () => {
    const { signToken, getActor } = await import("@/lib/auth");
    const tamperedStaff = await signToken({ engineerId: "staff_1", biz: "victim_owner_2" }, "30d");
    mockHeaders.set("authorization", `Bearer ${tamperedStaff}`);
    findUniqueEngineer.mockResolvedValueOnce({
      ownerId: "real_owner_1",
      staffRemovedAt: null,
      deletedAt: null,
      owner: { deletedAt: null },
    });
    expect(await getActor()).toBeNull();
  });

  it("enforces owner-only RBAC: staff tokens are denied by getEngineerId()", async () => {
    const { signToken, getActor, getEngineerId } = await import("@/lib/auth");
    const staffToken = await signToken({ engineerId: "staff_1", biz: "owner_1" }, "30d");
    mockHeaders.set("authorization", `Bearer ${staffToken}`);
    findUniqueEngineer.mockResolvedValue({
      ownerId: "owner_1",
      staffRemovedAt: null,
      deletedAt: null,
      owner: { deletedAt: null },
    });

    const actor = await getActor();
    expect(actor).toEqual({ actorId: "staff_1", businessId: "owner_1", role: "staff" });
    // Owner-only endpoints (payouts, settings, plans, imports) must receive null
    expect(await getEngineerId()).toBeNull();
  });

  it("prevents cross-tenant IDOR on /api/customers/[id] (User A token cannot access User B customer)", async () => {
    const { signToken } = await import("@/lib/auth");
    const attackerToken = await signToken({ engineerId: "eng_attacker" }, "1h");
    mockHeaders.set("authorization", `Bearer ${attackerToken}`);
    findUniqueEngineer.mockResolvedValueOnce({
      ownerId: null,
      staffRemovedAt: null,
      deletedAt: null,
      owner: null,
    });
    // Customer belongs to eng_victim, so scoping by engineerId: "eng_attacker" returns null
    findFirstCustomer.mockResolvedValueOnce(null);

    const { GET } = await import("@/app/api/customers/[id]/route");
    const res = await GET(new Request("http://localhost/api/customers/cust_victim"), {
      params: Promise.resolve({ id: "cust_victim" }),
    });
    expect(res.status).toBe(404);
    expect(findFirstCustomer).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "cust_victim", engineerId: "eng_attacker" }),
      }),
    );
  });

  it("prevents cross-tenant IDOR on /api/tiers/[tierId] (User A token cannot modify User B plan)", async () => {
    const { signToken } = await import("@/lib/auth");
    const attackerToken = await signToken({ engineerId: "eng_attacker" }, "1h");
    mockHeaders.set("authorization", `Bearer ${attackerToken}`);
    findUniqueEngineer.mockResolvedValueOnce({
      ownerId: null,
      staffRemovedAt: null,
      deletedAt: null,
      owner: null,
    });
    findFirstTier.mockResolvedValueOnce(null);

    const { PUT } = await import("@/app/api/tiers/[tierId]/route");
    const res = await PUT(
      new Request("http://localhost/api/tiers/tier_victim", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Hacked Plan" }),
      }),
      { params: Promise.resolve({ tierId: "tier_victim" }) },
    );
    expect(res.status).toBe(404);
    expect(findFirstTier).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "tier_victim", engineerId: "eng_attacker" }),
      }),
    );
  });
});
