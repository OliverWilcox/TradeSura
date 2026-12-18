import { adminRoute, parseBody } from "@/lib/admin-api/route";
import { ReasonBody } from "@/lib/admin-api/schemas";
import { removeReview } from "@/lib/admin/reviews";

export const POST = adminRoute<{ ratingId: string }>("reviews:report", async ({ req, admin, params }) => {
  const { reason } = await parseBody(req, ReasonBody);
  return removeReview(admin, params.ratingId, reason);
});
