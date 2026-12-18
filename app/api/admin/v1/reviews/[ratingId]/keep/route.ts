import { adminRoute, parseBody } from "@/lib/admin-api/route";
import { ReasonBody } from "@/lib/admin-api/schemas";
import { keepReview } from "@/lib/admin/reviews";

export const POST = adminRoute<{ ratingId: string }>("reviews:moderate", async ({ req, admin, params }) => {
  const { reason } = await parseBody(req, ReasonBody);
  return keepReview(admin, params.ratingId, reason);
});
