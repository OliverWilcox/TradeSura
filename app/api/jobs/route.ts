import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getActor } from "@/lib/auth";
import { dueServices } from "@/lib/reminders";

// Mobile counterpart to the jobs queries in app/jobs/page.tsx (Screen 07, lite).
export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const engineerId = actor.businessId;
  const addedById = actor.role === "staff" ? actor.actorId : undefined;

  const now = new Date();
  const [due, pastAppliances] = await Promise.all([
    dueServices(engineerId, { addedById }),
    prisma.appliance.findMany({
      where: {
        lastServicedAt: { not: null, lt: now },
        property: { customer: { engineerId, ...(addedById ? { addedById } : {}) } },
      },
      select: {
        id: true,
        make: true,
        model: true,
        lastServicedAt: true,
        property: { select: { customer: { select: { firstName: true, lastName: true } } } },
      },
      orderBy: { lastServicedAt: "desc" },
    }),
  ]);
  const upcoming = due.filter((d) => d.dueDate >= now);
  const overdue = due.filter((d) => d.dueDate < now);

  return NextResponse.json({
    upcoming: upcoming.map((d) => ({ ...d, dueDate: d.dueDate.toISOString() })),
    overdue: overdue.map((d) => ({ ...d, dueDate: d.dueDate.toISOString() })),
    past: pastAppliances.map((a) => ({
      id: a.id,
      customerName: `${a.property.customer.firstName} ${a.property.customer.lastName}`,
      applianceLabel: `${a.make ?? ""} ${a.model ?? ""}`.trim() || "Boiler",
      lastServicedAt: a.lastServicedAt!.toISOString(),
    })),
  });
}
