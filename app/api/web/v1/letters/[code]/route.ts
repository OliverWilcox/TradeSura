import { exists, webNotFound, webRoute } from "@/lib/web-api/route";
import { codeParam } from "@/lib/web-api/params";
import { letterByCode, letterExists } from "@/lib/web-api/accounts";

// GET /api/web/v1/letters/{code}: what's printed on the letter.
export const GET = webRoute<{ code: string }>(async ({ params }) => {
  const letter = await letterByCode(codeParam(params.code));
  if (!letter) throw webNotFound("There's no letter with that code.");
  return letter;
});

// HEAD: whether it exists, for the website's proxy to answer a real 404.
export const HEAD = webRoute<{ code: string }>(async ({ params }) => exists(await letterExists(codeParam(params.code))));
