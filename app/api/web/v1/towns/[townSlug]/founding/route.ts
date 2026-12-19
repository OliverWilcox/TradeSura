import { webRoute } from "@/lib/web-api/route";
import { slugParam } from "@/lib/web-api/params";
import { foundingPlaces } from "@/lib/web-api/listing";

// GET /api/web/v1/towns/{townSlug}/founding: how many Founding Member places are free.
export const GET = webRoute<{ townSlug: string }>(async ({ params }) => foundingPlaces(slugParam(params.townSlug)));
