import { exists, webNotFound, webRoute } from "@/lib/web-api/route";
import { tokenParam } from "@/lib/web-api/params";
import { planByToken, planExists } from "@/lib/web-api/accounts";

// GET /api/web/v1/portal/{token}: the plan page's facts.
export const GET = webRoute<{ token: string }>(async ({ params }) => {
  const plan = await planByToken(tokenParam(params.token));
  if (!plan) throw webNotFound("There's no plan at that address.");
  return plan;
});

// HEAD: whether it exists, for the website's proxy to answer a real 404.
export const HEAD = webRoute<{ token: string }>(async ({ params }) => exists(await planExists(tokenParam(params.token))));
