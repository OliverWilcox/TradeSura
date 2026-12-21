import { parseQuery } from "@/lib/admin-api/route";
import { webRoute } from "@/lib/web-api/route";
import { pageQuery } from "@/lib/web-api/params";
import { listedEngineers } from "@/lib/web-api/listing";

// GET /api/web/v1/engineers: every listed engineer, a page at a time.
export const GET = webRoute(async ({ req }) => listedEngineers(parseQuery(req, pageQuery(200, 100))));
