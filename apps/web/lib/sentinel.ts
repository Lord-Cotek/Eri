/**
 * Sentinel request authentication.
 *
 * Every request from a device arrives as a signed envelope. This module is the
 * only place that decides whether one is genuine, so all four endpoints get the
 * same answer to the same question.
 *
 * The checks, in order:
 *
 *   1. The body parses as JSON and matches its zod schema. Anything else is
 *      MALFORMED — we never reason about a shape we have not validated.
 *   2. `sentAt` is within ±5 minutes of server time. CLOCK_SKEW otherwise.
 *   3. The nonce has not been seen. REPLAY otherwise. Recording it is the same
 *      write that claims it, so two concurrent replays cannot both win.
 *   4. The signature verifies against the device's stored public key.
 *   5. The device is not retired and its covenant is ACTIVE.
 *
 * Order matters for what an attacker learns: signature verification happens
 * before any covenant lookup, and every auth failure returns the same shape.
 */

import "server-only";

import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { JsonObject } from "@eri/protocol";
import {
  HEADER_SIGNATURE,
  MAX_CLOCK_SKEW_SECONDS,
  PROTOCOL_ERROR_STATUS,
  type ProtocolErrorCode,
} from "@eri/protocol";
import { checkFreshness, verifyEnvelope } from "@eri/protocol/signing";

import { prisma } from "@/lib/prisma";
import { LIMITS, callerAddress, takeOne, type Limit } from "@/lib/rate-limit";

export function protocolError(
  code: ProtocolErrorCode,
  message: string,
  headers?: Record<string, string>,
): NextResponse {
  return NextResponse.json({ error: code, message }, { status: PROTOCOL_ERROR_STATUS[code], headers });
}

function rateLimited(retryAfterSeconds: number): NextResponse {
  return protocolError("RATE_LIMITED", "Too many requests. Keep the event queued and try again later.", {
    "retry-after": String(retryAfterSeconds),
  });
}

/**
 * The largest body any envelope could honestly be. The biggest real one — a
 * registration — is well under a kilobyte.
 */
const MAX_BODY_BYTES = 8 * 1024;

/**
 * Wrap a sentinel handler.
 *
 * Two things every endpoint needs and none should have to remember: a cap on
 * how fast one address may call, taken before any work is done on its behalf,
 * and an answer in the protocol's own shape when something here breaks. A
 * sentinel retries on SERVER_ERROR; it cannot parse an HTML error page.
 */
export function sentinelRoute(
  handler: (request: NextRequest) => Promise<NextResponse>,
): (request: NextRequest) => Promise<NextResponse> {
  return async (request) => {
    try {
      const allowed = await takeOne(LIMITS.sentinelAddress, callerAddress(request.headers));
      if (!allowed.ok) return rateLimited(allowed.retryAfterSeconds);
      return await handler(request);
    } catch (error) {
      console.error("[sentinel] request failed", error);
      return protocolError("SERVER_ERROR", "Something failed here. Keep the event queued and try again.");
    }
  };
}

/** The cap on pairing attempts, counted per address. */
export async function limitRegistration(request: NextRequest): Promise<NextResponse | null> {
  const allowed = await takeOne(LIMITS.register, callerAddress(request.headers));
  return allowed.ok ? null : rateLimited(allowed.retryAfterSeconds);
}

export type Verified<T> = {
  envelope: T;
  signature: string;
  /** The raw parsed body, used as the signed object. */
  raw: JsonObject;
};

export type VerifyOutcome<T> = { ok: true; value: Verified<T> } | { ok: false; response: NextResponse };

/**
 * Parse and freshness-check a signed envelope, without yet verifying the
 * signature — the caller supplies the public key, which for `/register` comes
 * out of the envelope itself and for everything else comes from the database.
 */
export async function readEnvelope<T>(
  request: NextRequest,
  schema: z.ZodType<T>,
): Promise<VerifyOutcome<T>> {
  const signature = request.headers.get(HEADER_SIGNATURE);
  if (!signature) {
    return { ok: false, response: protocolError("BAD_SIGNATURE", "Missing signature header.") };
  }

  let raw: unknown;
  try {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
      return { ok: false, response: protocolError("MALFORMED", "Body is too large.") };
    }
    raw = JSON.parse(text);
  } catch {
    return { ok: false, response: protocolError("MALFORMED", "Body is not JSON.") };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: protocolError("MALFORMED", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")),
    };
  }

  const envelope = parsed.data as T & { sentAt: string; occurredAt?: string };
  const now = new Date();
  const fresh = checkFreshness(new Date(envelope.sentAt), now, MAX_CLOCK_SKEW_SECONDS);
  if (!fresh.ok) {
    return { ok: false, response: protocolError("CLOCK_SKEW", "Timestamp is outside the accepted window.") };
  }

  // Something may have happened long before it was sent — a phone can be
  // offline for days — but it cannot have happened after now.
  if (envelope.occurredAt) {
    const aheadMs = new Date(envelope.occurredAt).getTime() - now.getTime();
    if (aheadMs > MAX_CLOCK_SKEW_SECONDS * 1000) {
      return { ok: false, response: protocolError("CLOCK_SKEW", "occurredAt is in the future.") };
    }
  }

  return { ok: true, value: { envelope: parsed.data, signature, raw: raw as JsonObject } };
}

/**
 * Claim a nonce.
 *
 * The insert *is* the claim: a unique-constraint violation means somebody
 * already used it, which is exactly what a replay looks like. Doing it as one
 * write rather than a read-then-write closes the race between two copies of the
 * same captured request.
 */
export async function claimNonce(nonce: string, deviceId?: string): Promise<boolean> {
  try {
    await prisma.seenNonce.create({ data: { nonce, deviceId: deviceId ?? null } });
    return true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
    throw error;
  }
}

export type AuthedDevice = {
  id: string;
  subjectId: string;
  label: string;
  status: "ACTIVE" | "SILENT" | "RETIRED";
  covenantId: string;
  graceWindowMinutes: number;
  covenantActive: boolean;
};

/**
 * Verify a device-addressed envelope end to end.
 *
 * Returns the device *and* its covenant, because every caller needs both and
 * looking them up separately is how a covenant check gets skipped.
 */
export async function authenticateDevice(input: {
  deviceId: string;
  nonce: string;
  signature: string;
  raw: JsonObject;
  /** How often this device may do this. */
  limit: Limit;
  /** Heartbeats are accepted from an ended covenant so the sentinel learns to stop. */
  allowInactiveCovenant?: boolean;
}): Promise<{ ok: true; device: AuthedDevice } | { ok: false; response: NextResponse }> {
  const device = await prisma.device.findUnique({
    where: { id: input.deviceId },
    select: { id: true, subjectId: true, covenantId: true, label: true, status: true, publicKey: true },
  });

  // A wrong device id and a wrong signature return the same thing, so an
  // attacker cannot enumerate device ids by comparing error codes.
  if (!device || !verifyEnvelope(input.raw, input.signature, device.publicKey)) {
    return { ok: false, response: protocolError("BAD_SIGNATURE", "Signature did not verify.") };
  }

  // Counted only once the signature has verified, so nobody can use up a
  // device's allowance without its key — and before the nonce is claimed, so a
  // refused request can be sent again as it is.
  const allowed = await takeOne(input.limit, device.id);
  if (!allowed.ok) return { ok: false, response: rateLimited(allowed.retryAfterSeconds) };

  if (!(await claimNonce(input.nonce, device.id))) {
    return { ok: false, response: protocolError("REPLAY", "That nonce has already been used.") };
  }

  // The covenant this device was bound to at registration — looked up by id,
  // never re-derived from `subjectId`. A man who ends one covenant and starts
  // another must not have his old device adopted by the new one; its events
  // would reach an ally who never agreed to receive them.
  const covenant = await prisma.covenant.findUnique({
    where: { id: device.covenantId },
    select: { id: true, status: true, graceWindowMinutes: true },
  });

  if (!covenant || covenant.status === "PENDING" || covenant.status === "DECLINED") {
    return { ok: false, response: protocolError("COVENANT_INACTIVE", "No covenant for this device.") };
  }

  const covenantActive = covenant.status === "ACTIVE";
  if (!covenantActive && !input.allowInactiveCovenant) {
    return { ok: false, response: protocolError("COVENANT_INACTIVE", "This covenant has ended.") };
  }

  // After the covenant, not before it. Ending a covenant retires its devices,
  // and a phone told only "retired" would say that he had retired it himself.
  if (covenantActive && device.status === "RETIRED") {
    return { ok: false, response: protocolError("DEVICE_RETIRED", "This device has been retired.") };
  }

  return {
    ok: true,
    device: {
      id: device.id,
      subjectId: device.subjectId,
      label: device.label,
      status: device.status,
      covenantId: covenant.id,
      graceWindowMinutes: covenant.graceWindowMinutes,
      covenantActive,
    },
  };
}
