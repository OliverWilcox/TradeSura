import { z } from "zod";
import { adminRoute, parseQuery } from "@/lib/admin-api/route";
import { inbox } from "@/lib/admin/inbox";

const Page = z.coerce.number().int().min(1).max(1000).optional();
const Query = z.strictObject({ reports: Page, payments: Page, founding: Page });

export const GET = adminRoute("inbox:read", async ({ admin, req }) => inbox(admin, new Date(), parseQuery(req, Query)));
