import { parseQuery } from "@/lib/admin-api/route";
import { webRoute } from "@/lib/web-api/route";
import { pageQuery } from "@/lib/web-api/params";
import { townPages } from "@/lib/web-api/listing";

// GET /api/web/v1/towns: town names and which ones admin holds back.
export const GET = webRoute(async ({ req }) => townPages(parseQuery(req, pageQuery(500, 500))));
