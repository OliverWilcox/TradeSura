import { z } from "zod";
import { adminRoute, parseQuery } from "@/lib/admin-api/route";
import { pageParams } from "@/lib/admin-api/pagination";
import { listReferralPayouts } from "@/lib/admin/referrals";

const Query = z.strictObject({ ...pageParams, status: z.enum(["paid", "owed", "reversed"]).optional() });

export const GET = adminRoute("referrals:read", async ({ req }) => listReferralPayouts(parseQuery(req, Query)));
