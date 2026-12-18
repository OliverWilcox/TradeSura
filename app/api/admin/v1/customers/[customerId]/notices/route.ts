import { z } from "zod";
import { adminRoute, parseQuery } from "@/lib/admin-api/route";
import { pageParams } from "@/lib/admin-api/pagination";
import { customerNoticesPage } from "@/lib/admin/notices";

const Query = z.strictObject({ ...pageParams });

export const GET = adminRoute<{ customerId: string }>("customers:read", async ({ req, params }) =>
  customerNoticesPage(params.customerId, parseQuery(req, Query)),
);
