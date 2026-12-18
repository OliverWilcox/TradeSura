import { z } from "zod";
import { adminRoute, parseBody } from "@/lib/admin-api/route";
import { optionalReason } from "@/lib/admin-api/schemas";
import { INBOX_KEY, resolveInboxItem } from "@/lib/admin/inbox";

const Body = z.strictObject({
  key: z.string().regex(INBOX_KEY, "That isn't an inbox item."),
  note: optionalReason,
});

export const POST = adminRoute("inbox:resolve", async ({ req, admin }) => {
  const { key, note } = await parseBody(req, Body);
  return resolveInboxItem(admin, key, note ? note : null);
});
