import { z } from "zod";
import { adminRoute, parseQuery } from "@/lib/admin-api/route";
import { pageParams } from "@/lib/admin-api/pagination";
import { listReviews } from "@/lib/admin/reviews";

const Query = z.strictObject({
  ...pageParams,
  tab: z.enum(["reported", "held", "removed", "all"]).default("reported"),
  q: z.string().trim().max(100).optional(),
});

export const GET = adminRoute("reviews:read", async ({ req }) => listReviews(parseQuery(req, Query)));
