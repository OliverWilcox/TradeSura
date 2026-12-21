import { parseQuery } from "@/lib/admin-api/route";
import { webRoute } from "@/lib/web-api/route";
import { limitQuery } from "@/lib/web-api/params";
import { latestReviews } from "@/lib/web-api/listing";

// GET /api/web/v1/reviews/latest: Home's pool, one review with words per listed engineer.
export const GET = webRoute(async ({ req }) => latestReviews(parseQuery(req, limitQuery).limit));
