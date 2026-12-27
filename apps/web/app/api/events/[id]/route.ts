/**
 * GET /api/events/:id
 *
 * Where one of his own events stands, for the card he is looking at: the
 * server's clock, so his countdown does not trust his phone's, and whether his
 * ally has been told once the time is up.
 *
 * His alone. To anyone else, the ally included, the event does not exist.
 */

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { currentUserId } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });

  const { id } = await params;
  const event = await prisma.event.findUnique({
    where: { id },
    select: {
      state: true,
      covenant: { select: { subjectId: true, allyId: true } },
      notifications: { select: { userId: true } },
    },
  });
  if (!event || event.covenant.subjectId !== userId) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  return NextResponse.json(
    {
      now: new Date().toISOString(),
      state: event.state,
      allyTold: event.notifications.some((notification) => notification.userId === event.covenant.allyId),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
