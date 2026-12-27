/**
 * Rate limits.
 *
 * Counted in the database, because a serverless function has no memory it
 * shares with its neighbours — a counter held in the process would be one
 * counter per instance and would limit nothing.
 *
 * Two rules:
 *
 *   - **Nothing identifying is stored.** The key is an HMAC of the scope and
 *     whatever is being counted, so the table holds no address, no email and no
 *     user id. A full dump of it says that somebody did something a few times.
 *   - **It fails open.** If the count cannot be taken, the request goes
 *     through. A limiter that could drop a man's event because a table was
 *     missing would be a worse fault than the one it guards against.
 */

import "server-only";

import { createHmac } from "node:crypto";

import { blank } from "@/lib/env";
import { prisma } from "@/lib/prisma";

export type Limit = { scope: string; max: number; windowSeconds: number };

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * The limits, in one place.
 *
 * The device limits are far above what a working sentinel does — a heartbeat
 * every fifteen minutes is four an hour — and exist for a stolen key, not a
 * busy phone. The per-address limit is generous on purpose: mobile carriers put
 * thousands of phones behind one address.
 */
export const LIMITS = {
  sentinelAddress: { scope: "sentinel-address", max: 300, windowSeconds: MINUTE },
  register: { scope: "register", max: 10, windowSeconds: 10 * MINUTE },
  event: { scope: "event", max: 60, windowSeconds: HOUR },
  heartbeat: { scope: "heartbeat", max: 120, windowSeconds: HOUR },
  antecedent: { scope: "antecedent", max: 120, windowSeconds: HOUR },

  signInEmail: { scope: "sign-in-email", max: 5, windowSeconds: 15 * MINUTE },
  signInAddress: { scope: "sign-in-address", max: 30, windowSeconds: 15 * MINUTE },
  invite: { scope: "invite", max: 10, windowSeconds: DAY },
  pairingCode: { scope: "pairing-code", max: 20, windowSeconds: HOUR },
  draft: { scope: "draft", max: 20, windowSeconds: HOUR },
} as const satisfies Record<string, Limit>;

export type LimitResult = { ok: true } | { ok: false; retryAfterSeconds: number };

function keyFor(scope: string, who: string): string {
  const secret = blank(process.env.NEXTAUTH_SECRET) ?? "eri-development";
  return createHmac("sha256", secret).update(`${scope}\n${who}`).digest("base64url");
}

/** Count one use, and say whether it was within the limit. */
export async function takeOne(limit: Limit, who: string, now = new Date()): Promise<LimitResult> {
  const windowMs = limit.windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);

  try {
    // One statement, so two requests arriving together cannot both read the
    // same count.
    const rows = await prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimit" ("key", "windowStart", "count")
      VALUES (${keyFor(limit.scope, who)}, ${windowStart}, 1)
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN "RateLimit"."windowStart" = EXCLUDED."windowStart" THEN "RateLimit"."count" + 1
          ELSE 1
        END,
        "windowStart" = EXCLUDED."windowStart"
      RETURNING "count"
    `;
    if ((rows[0]?.count ?? 1) <= limit.max) return { ok: true };
  } catch (error) {
    console.error("[rate-limit] could not count; letting the request through", error);
    return { ok: true };
  }

  const retryAfterSeconds = Math.max(1, Math.ceil((windowStart.getTime() + windowMs - now.getTime()) / 1000));
  return { ok: false, retryAfterSeconds };
}

/** Forget counters whose window closed long ago. Called by the sweep. */
export async function pruneRateLimits(now = new Date()): Promise<number> {
  const { count } = await prisma.rateLimit.deleteMany({
    where: { windowStart: { lt: new Date(now.getTime() - 2 * DAY * 1000) } },
  });
  return count;
}

/**
 * The caller's address, for counting only. Vercel sets `x-forwarded-for` itself
 * and overwrites anything the caller put there.
 */
export function callerAddress(headers: { get(name: string): string | null }): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}
