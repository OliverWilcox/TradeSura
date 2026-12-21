import { parseQuery } from "@/lib/admin-api/route";
import { webNotFound, webRoute } from "@/lib/web-api/route";
import { pageQuery, slugParam } from "@/lib/web-api/params";
import { engineerReviews } from "@/lib/web-api/listing";

// GET /api/web/v1/engineers/{slug}/reviews: every counted review, newest first.
export const GET = webRoute<{ slug: string }>(async ({ req, params }) => {
  const found = await engineerReviews(slugParam(params.slug), parseQuery(req, pageQuery(50, 10)));
  if (!found) throw webNotFound("There's no listed engineer at that address.");
  return found;
});
