import { z } from "zod";
import { adminRoute, parseQuery } from "@/lib/admin-api/route";
import { pageParams } from "@/lib/admin-api/pagination";
import { listReferrers } from "@/lib/admin/referrals";

const Query = z.strictObject({ ...pageParams, q: z.string().trim().max(100).optional() });

export const GET = adminRoute("referrals:read", async ({ req }) => listReferrers(parseQuery(req, Query)));
