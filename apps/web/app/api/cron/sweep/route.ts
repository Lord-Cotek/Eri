/**
 * The sweep. Vercel Cron, every 10 minutes. See vercel.json.
 *
 * Five jobs, and one failing does not stop the others:
 *   1. Lapse windows that ran out, and tell the allies.
 *   2. Open and escalate Silence records; tell the ally on ALERT.
 *   3. Generate last week's digests.
 *   4. Prune nonces that are older than any replay could still use.
 *   5. Prune request counters whose window closed long ago.
 *
 * Then it stays for any window that ends before the next sweep, so that the ally
 * hears when the time is up and not at the next round ten minutes. That wait
 * runs after the response, and asks the database nothing until it is due.
 *
 * This is the only place in the system where an event resolves without a man
 * touching anything, and it is the reason the covenant does not depend on the
 * subject remembering to do the honest thing.
 */

import type { NextRequest } from "next/server";
import { NextResponse, after } from "next/server";
import { MAX_CLOCK_SKEW_SECONDS } from "@eri/protocol";
import { safeEqual } from "@eri/protocol/signing";

import { generateDueDigests } from "@/lib/digest";
import { lapseExpiredEvents, lapseOnTime } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { pruneRateLimits } from "@/lib/rate-limit";
import { sweepSilences } from "@/lib/silence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** The wait, and room for the five jobs before it. Vercel's Pro limit. */
export const maxDuration = 800;

/** Until the next sweep, and a minute more: a cron may start late in its minute. */
const STAY_MS = 11 * 60_000;

function authorised(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  // Without a configured secret the endpoint is closed rather than open. A
  // sweep that anybody can trigger is a way to force windows shut early.
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice(7) : "";
  return safeEqual(presented, secret);
}

async function pruneNonces(now: Date): Promise<number> {
  // Past the skew window a replayed request would be rejected on its timestamp
  // anyway, so the nonce no longer earns its row.
  const cutoff = new Date(now.getTime() - MAX_CLOCK_SKEW_SECONDS * 1000 * 2);
  const { count } = await prisma.seenNonce.deleteMany({ where: { seenAt: { lt: cutoff } } });
  return count;
}

export async function GET(request: NextRequest) {
  if (!authorised(request)) {
    return NextResponse.json({ error: "UNAUTHORISED" }, { status: 401 });
  }

  const now = new Date();

  // Each job on its own. A digest that cannot be written must not stop the next
  // sweep from lapsing windows, and neither may fail without the sweep saying so.
  const failed: string[] = [];
  async function run<T>(name: string, job: () => Promise<T>): Promise<T | null> {
    try {
      return await job();
    } catch (error) {
      console.error(`[sweep] ${name} failed`, error);
      failed.push(name);
      return null;
    }
  }

  const lapsed = await run("lapse", () => lapseExpiredEvents(now));
  const silence = await run("silence", () => sweepSilences(now));
  const digests = await run("digests", () => generateDueDigests(now));
  const noncesPruned = await run("nonces", () => pruneNonces(now));
  const limitsPruned = await run("limits", () => pruneRateLimits(now));

  after(async () => {
    try {
      const onTime = await lapseOnTime(new Date(now.getTime() + STAY_MS));
      if (onTime > 0) console.info(`[sweep] ${onTime} lapsed on time`);
    } catch (error) {
      console.error("[sweep] waiting for a window failed; the next sweep will close it", error);
    }
  });

  return NextResponse.json(
    { sweptAt: now.toISOString(), lapsed, silence, digests, noncesPruned, limitsPruned, failed },
    { status: failed.length > 0 ? 500 : 200 },
  );
}

/** Vercel Cron issues GET; POST is here for manual invocation with the same secret. */
export const POST = GET;
