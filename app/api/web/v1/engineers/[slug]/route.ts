import { webNotFound, webRoute } from "@/lib/web-api/route";
import { slugParam } from "@/lib/web-api/params";
import { engineerBySlug } from "@/lib/web-api/listing";

// GET /api/web/v1/engineers/{slug}: a profile, plans only (listed false), or moved.
export const GET = webRoute<{ slug: string }>(async ({ params }) => {
  const found = await engineerBySlug(slugParam(params.slug));
  if (!found) throw webNotFound("There's no engineer at that address.");
  return found;
});
