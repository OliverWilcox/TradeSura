import { adminRoute, notFound } from "@/lib/admin-api/route";
import { ndjson } from "@/lib/admin-api/stream";
import { customerExists } from "@/lib/admin/customers";
import { exportCustomerNotices } from "@/lib/admin/notices";

export const GET = adminRoute<{ customerId: string }>("data:export", async ({ params, requestId }) => {
  if (!(await customerExists(params.customerId))) throw notFound("There's no customer with that ID.");
  return ndjson(exportCustomerNotices(params.customerId), requestId);
});
