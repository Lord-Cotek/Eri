/**
 * The covenant: forming it, joining it, ending it.
 *
 * Two invariants live here rather than in the routes, so no route can forget
 * them:
 *
 *   - A covenant is only ACTIVE once *both* men have signed the same terms
 *     version. One-sided consent is not consent.
 *   - Revocation notifies the other man in the same transaction that records
 *     it. There is no code path that ends a covenant quietly.
 */

import "server-only";

import { randomBytes, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ActorRole, Covenant } from "@prisma/client";
import { GRACE_WINDOW_DEFAULT_MINUTES, GRACE_WINDOW_MAX_MINUTES, GRACE_WINDOW_MIN_MINUTES } from "@eri/protocol";

import { prisma } from "@/lib/prisma";
import { COPY, deliver, notify, recordNotification } from "@/lib/notify";
import { sendMail } from "@/lib/mailer";
import { siteUrl } from "@/lib/env";

/**
 * The version of `content/covenant-terms.md` currently in force.
 *
 * Bump this whenever that file changes. Each man's signature is recorded
 * against the version he read, and a later revision is never applied to him
 * retroactively.
 */
export const TERMS_VERSION = "2026-12-28.2";

const INVITE_TTL_MS = 7 * 86_400_000;
const PAIRING_TTL_MS = 15 * 60_000;

let cachedTerms: string | null = null;

/** The covenant terms, as authored. Read from disk once. */
export function covenantTerms(): string {
  cachedTerms ??= readFileSync(join(process.cwd(), "content", "covenant-terms.md"), "utf8");
  return cachedTerms;
}

/* ------------------------------------------------------------------ */
/* Forming                                                             */
/* ------------------------------------------------------------------ */

export type CreateCovenantInput = {
  subjectId: string;
  allyEmail?: string;
  graceWindowMinutes?: number;
};

export async function createCovenant(input: CreateCovenantInput): Promise<Covenant> {
  const existing = await prisma.covenant.findFirst({
    where: { subjectId: input.subjectId, status: { in: ["PENDING", "ACTIVE"] } },
  });
  if (existing) throw new Error("You already have a covenant open. End it before starting another.");

  return prisma.covenant.create({
    data: {
      subjectId: input.subjectId,
      status: "PENDING",
      termsVersion: TERMS_VERSION,
      subjectSignedAt: new Date(),
      graceWindowMinutes: clampGraceWindow(input.graceWindowMinutes ?? GRACE_WINDOW_DEFAULT_MINUTES),
      inviteToken: randomBytes(24).toString("base64url"),
      inviteEmail: input.allyEmail ?? null,
      inviteExpiresAt: new Date(Date.now() + INVITE_TTL_MS),
    },
  });
}

export function clampGraceWindow(minutes: number): number {
  if (!Number.isFinite(minutes)) return GRACE_WINDOW_DEFAULT_MINUTES;
  return Math.min(GRACE_WINDOW_MAX_MINUTES, Math.max(GRACE_WINDOW_MIN_MINUTES, Math.round(minutes)));
}

export function inviteUrl(token: string): string {
  return `${siteUrl()}/covenant/accept/${token}`;
}

/**
 * Send the invitation.
 *
 * The ally usually does **not** have an account yet — being invited is how most
 * men will first hear of Ẹ̀rí. So there are two paths, and the one for a
 * stranger is the common one:
 *
 *   - He already has an account → `notify`, which writes an in-app record and
 *     emails him.
 *   - He does not → email him directly. There is no user to attach a record to,
 *     and the link will ask him to sign in, which creates the account.
 *
 * Returns whether a mail transport accepted it. The subject is told the truth
 * either way; an invitation that silently failed is worse than one that
 * obviously did, because he waits on it.
 */
export async function sendInvite(covenant: Covenant, subjectName: string): Promise<boolean> {
  if (!covenant.inviteEmail) return false;

  const body = COPY.covenantInvited(subjectName, inviteUrl(covenant.inviteToken));
  const subject = "Ẹ̀rí — you have been asked to be an ally";

  const existing = await prisma.user.findUnique({
    where: { email: covenant.inviteEmail },
    select: { id: true },
  });

  const delivered = existing
    ? await notify({
        userId: existing.id,
        kind: "COVENANT_INVITED",
        body,
        covenantId: covenant.id,
        subject,
      })
    : await sendMail({ to: covenant.inviteEmail, subject, text: body });

  if (delivered) {
    await prisma.covenant.update({
      where: { id: covenant.id },
      data: { inviteSentAt: new Date() },
    });
  }

  return delivered;
}

/**
 * Re-send a pending invitation.
 *
 * Same token, so an invitation already in someone's inbox keeps working — a
 * second email that invalidates the first would be a trap for the man who
 * finally gets round to opening the older one.
 */
export async function resendInvite(input: { covenantId: string; subjectId: string }): Promise<boolean> {
  const covenant = await prisma.covenant.findUnique({
    where: { id: input.covenantId },
    include: { subject: { select: { name: true, email: true } } },
  });

  if (!covenant || covenant.subjectId !== input.subjectId) throw new Error("That is not your covenant.");
  if (covenant.status !== "PENDING") throw new Error("That invitation has already been settled.");
  if (!covenant.inviteEmail) throw new Error("There is no address to send it to.");

  if (covenant.inviteExpiresAt < new Date()) {
    // Extend rather than refuse. He is trying to do the right thing late, and
    // making him start the covenant again for that would be petty.
    await prisma.covenant.update({
      where: { id: covenant.id },
      data: { inviteExpiresAt: new Date(Date.now() + INVITE_TTL_MS) },
    });
  }

  return sendInvite(covenant, displayName(covenant.subject));
}

/* ------------------------------------------------------------------ */
/* Joining                                                             */
/* ------------------------------------------------------------------ */

export type AcceptResult = { ok: true; covenantId: string } | { ok: false; reason: string };

/**
 * The ally signs.
 *
 * Both signatures must be against the same terms version. If the subject signed
 * an older revision, the covenant does not activate — the two men would be in
 * different agreements.
 */
export async function acceptCovenant(input: { token: string; allyId: string }): Promise<AcceptResult> {
  const covenant = await prisma.covenant.findUnique({
    where: { inviteToken: input.token },
    include: { subject: { select: { id: true, name: true, email: true } } },
  });

  if (!covenant) return { ok: false, reason: "That invitation does not exist." };
  if (covenant.status !== "PENDING") return { ok: false, reason: "That invitation has already been settled." };
  if (covenant.inviteExpiresAt < new Date()) return { ok: false, reason: "That invitation has expired." };
  if (covenant.subjectId === input.allyId) return { ok: false, reason: "A man cannot be his own ally." };
  if (covenant.termsVersion !== TERMS_VERSION) {
    return { ok: false, reason: "The terms have changed since this invitation was sent. Ask him to send a new one." };
  }

  const now = new Date();

  const deliveries = await prisma.$transaction(async (tx) => {
    // Guarded on PENDING: two people holding the same link cannot both sign it.
    const signed = await tx.covenant.updateMany({
      where: { id: covenant.id, status: "PENDING" },
      data: { allyId: input.allyId, allySignedAt: now, status: "ACTIVE", activatedAt: now },
    });
    if (signed.count === 0) return null;

    const ally = await tx.user.findUnique({ where: { id: input.allyId }, select: { name: true, email: true } });
    const subject = "Ẹ̀rí — your covenant is active";

    return [
      await recordNotification(tx, {
        userId: covenant.subjectId,
        kind: "COVENANT_ACTIVATED",
        body: COPY.covenantActivated(displayName(ally)),
        covenantId: covenant.id,
        subject,
      }),
      await recordNotification(tx, {
        userId: input.allyId,
        kind: "COVENANT_ACTIVATED",
        body: COPY.covenantActivated(displayName(covenant.subject)),
        covenantId: covenant.id,
        subject,
      }),
    ];
  });
  if (!deliveries) return { ok: false, reason: "That invitation has already been settled." };

  await deliver(...deliveries);

  return { ok: true, covenantId: covenant.id };
}

export async function declineCovenant(input: { token: string; allyId: string }): Promise<AcceptResult> {
  const covenant = await prisma.covenant.findUnique({ where: { inviteToken: input.token } });
  if (!covenant) return { ok: false, reason: "That invitation does not exist." };
  if (covenant.status !== "PENDING") return { ok: false, reason: "That invitation has already been settled." };

  if (covenant.subjectId === input.allyId) return { ok: false, reason: "A man cannot be his own ally." };

  const outcome = await prisma.$transaction(async (tx) => {
    const declined = await tx.covenant.updateMany({
      where: { id: covenant.id, status: "PENDING" },
      data: { status: "DECLINED" },
    });
    if (declined.count === 0) return { declined: false as const };

    const ally = await tx.user.findUnique({ where: { id: input.allyId }, select: { name: true, email: true } });
    const delivery = await recordNotification(tx, {
      userId: covenant.subjectId,
      kind: "COVENANT_DECLINED",
      body: COPY.covenantDeclined(displayName(ally)),
      covenantId: covenant.id,
      subject: "Ẹ̀rí — your invitation was declined",
    });
    return { declined: true as const, delivery };
  });
  if (!outcome.declined) return { ok: false, reason: "That invitation has already been settled." };

  await deliver(outcome.delivery);

  return { ok: true, covenantId: covenant.id };
}

/**
 * Take back an invitation nobody has answered.
 *
 * Without this a mistyped address was a dead end: the covenant stayed PENDING,
 * and a man with a covenant open cannot start another. Nothing was ever in
 * force, so there is nobody to notify — the link simply stops working.
 */
export async function withdrawInvite(input: { covenantId: string; subjectId: string }): Promise<void> {
  const withdrawn = await prisma.covenant.updateMany({
    where: { id: input.covenantId, subjectId: input.subjectId, status: "PENDING" },
    data: { status: "REVOKED", revokedAt: new Date(), revokedBy: "SUBJECT" },
  });
  if (withdrawn.count === 0) throw new Error("There is no open invitation to withdraw.");
}

/* ------------------------------------------------------------------ */
/* Ending                                                              */
/* ------------------------------------------------------------------ */

/**
 * End a covenant.
 *
 * Consent is revocable but never silently. The notification is written inside
 * the same transaction as the revocation, so there is no window in which the
 * covenant is over and the other man does not know.
 */
export async function revokeCovenant(input: { covenantId: string; actorId: string }): Promise<void> {
  const covenant = await prisma.covenant.findUnique({
    where: { id: input.covenantId },
    include: {
      subject: { select: { id: true, name: true, email: true } },
      ally: { select: { id: true, name: true, email: true } },
    },
  });
  if (!covenant) throw new Error("No such covenant.");

  const isSubject = covenant.subjectId === input.actorId;
  const isAlly = covenant.allyId === input.actorId;
  if (!isSubject && !isAlly) throw new Error("You are not in this covenant.");
  if (covenant.status !== "ACTIVE") return;

  const role: ActorRole = isSubject ? "SUBJECT" : "ALLY";
  const now = new Date();

  const delivery = await prisma.$transaction(async (tx) => {
    const ended = await tx.covenant.updateMany({
      where: { id: covenant.id, status: "ACTIVE" },
      data: { status: "REVOKED", revokedAt: now, revokedBy: role },
    });
    if (ended.count === 0) return null;

    // Retire this covenant's devices. A sentinel that keeps reporting into an
    // ended covenant is reporting on a man who withdrew his consent. Scoped by
    // `covenantId`, not `subjectId`, so ending one covenant cannot retire the
    // devices of another.
    await tx.device.updateMany({
      where: { covenantId: covenant.id, status: { not: "RETIRED" } },
      data: { status: "RETIRED", retiredAt: now },
    });
    await tx.silence.updateMany({
      where: { device: { covenantId: covenant.id }, endedAt: null },
      data: { endedAt: now },
    });
    await tx.gap.updateMany({
      where: { device: { covenantId: covenant.id }, endedAt: null },
      data: { endedAt: now },
    });

    const other = isSubject ? covenant.ally : covenant.subject;
    if (!other) return null;
    return recordNotification(tx, {
      userId: other.id,
      kind: "COVENANT_REVOKED",
      body: isSubject
        ? COPY.covenantRevoked(displayName(covenant.subject))
        : COPY.allySteppedDown(displayName(covenant.ally)),
      covenantId: covenant.id,
      subject: "Ẹ̀rí — the covenant has ended",
    });
  });

  await deliver(delivery);
}

/* ------------------------------------------------------------------ */
/* Retiring a device                                                   */
/* ------------------------------------------------------------------ */

/**
 * Retire a device, and tell the ally.
 *
 * A retired device is no longer expected to report, so it never raises a
 * silence. Done quietly, that made retiring the last device the one way to go
 * dark with nobody told — which is the thing this product exists not to allow.
 */
export async function retireDevice(input: { deviceId: string; subjectId: string }): Promise<void> {
  const device = await prisma.device.findUnique({
    where: { id: input.deviceId },
    include: {
      subject: { select: { name: true, email: true } },
      covenant: { select: { id: true, status: true, allyId: true } },
    },
  });
  if (!device || device.subjectId !== input.subjectId) throw new Error("That is not your device.");
  if (device.status === "RETIRED") return;

  const now = new Date();
  const delivery = await prisma.$transaction(async (tx) => {
    const retired = await tx.device.updateMany({
      where: { id: device.id, status: { not: "RETIRED" } },
      data: { status: "RETIRED", retiredAt: now },
    });
    if (retired.count === 0) return null;

    // It has stopped being expected, so it has stopped being silent.
    await tx.silence.updateMany({ where: { deviceId: device.id, endedAt: null }, data: { endedAt: now } });
    await tx.gap.updateMany({ where: { deviceId: device.id, endedAt: null }, data: { endedAt: now } });

    if (device.covenant.status !== "ACTIVE" || !device.covenant.allyId) return null;
    const remaining = await tx.device.count({
      where: { covenantId: device.covenantId, status: { not: "RETIRED" } },
    });
    return recordNotification(tx, {
      userId: device.covenant.allyId,
      kind: "DEVICE_RETIRED",
      body: COPY.deviceRetired(displayName(device.subject), device.label, remaining),
      covenantId: device.covenantId,
      subject: "Ẹ̀rí — a device was retired",
    });
  });

  await deliver(delivery);
}

/* ------------------------------------------------------------------ */
/* Pairing codes                                                       */
/* ------------------------------------------------------------------ */

/** Unambiguous alphabet — no O/0, no I/1/L. Read aloud between two phones. */
const PAIRING_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export async function issuePairingCode(covenantId: string): Promise<{ code: string; expiresAt: Date }> {
  const code = Array.from({ length: 8 }, () => PAIRING_ALPHABET[randomInt(PAIRING_ALPHABET.length)]).join("");
  const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);
  await prisma.pairingCode.create({ data: { code, covenantId, expiresAt } });
  return { code, expiresAt };
}

/* ------------------------------------------------------------------ */
/* Lookups                                                             */
/* ------------------------------------------------------------------ */

export function displayName(user: { name?: string | null; email?: string | null } | null | undefined): string {
  if (!user) return "He";
  if (user.name) return user.name;
  if (user.email) return user.email.split("@")[0] ?? "He";
  return "He";
}

export const NAME_MAX_LENGTH = 40;

/**
 * A name as he typed it, made safe to put in an email to somebody else.
 *
 * Letters, marks, spaces, hyphens, apostrophes and full stops between letters.
 * No line breaks and nothing that could be read as a link: this string goes to
 * an address he chose, in a message we send.
 */
export function cleanName(input: string): string | null {
  const name = input
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}' ’.-]/gu, " ")
    .replace(/\.(?=\S)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_MAX_LENGTH)
    .trim();
  return /\p{L}/u.test(name) ? name : null;
}

/** The covenant this man is the subject of, if any. */
export async function subjectCovenant(userId: string) {
  return prisma.covenant.findFirst({
    where: { subjectId: userId, status: { in: ["PENDING", "ACTIVE"] } },
    include: {
      subject: { select: { timeZone: true } },
      ally: { select: { id: true, name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * The most recently ended covenant this man was in, either side of it.
 *
 * Once a covenant is revoked it drops out of `subjectCovenant`, which would
 * otherwise leave a man who has just ended one looking at a page that says he
 * is not in a covenant — with no confirmation that his ally was told. Being
 * told is the one condition he agreed to, so he is shown that it happened.
 */
export async function endedCovenant(userId: string) {
  return prisma.covenant.findFirst({
    // `activatedAt` keeps out an invitation that was withdrawn before anyone
    // answered it. Nothing was in force, so nothing ended.
    where: { status: "REVOKED", activatedAt: { not: null }, OR: [{ subjectId: userId }, { allyId: userId }] },
    include: {
      subject: { select: { id: true, name: true, email: true, timeZone: true } },
      ally: { select: { id: true, name: true, email: true } },
    },
    orderBy: { revokedAt: "desc" },
  });
}

/** The last invitation he sent, if it was declined and he has not started again. */
export async function declinedInvite(userId: string) {
  const latest = await prisma.covenant.findFirst({
    where: { subjectId: userId },
    orderBy: { createdAt: "desc" },
    select: { status: true, inviteEmail: true },
  });
  return latest?.status === "DECLINED" ? latest : null;
}

/**
 * Every covenant this man is the ally in: the open ones, newest first, and
 * otherwise the last one that ended.
 *
 * A man may be asked by more than one friend. Reading only the newest covenant
 * meant that signing a second one hid the first — and that a second one ending
 * hid a first that was still open.
 */
export async function allyCovenants(userId: string) {
  const include = { subject: { select: { id: true, name: true, email: true, timeZone: true } } } as const;

  const active = await prisma.covenant.findMany({
    where: { allyId: userId, status: "ACTIVE" },
    include,
    orderBy: { createdAt: "desc" },
  });
  if (active.length > 0) return active;

  return prisma.covenant.findMany({
    where: { allyId: userId, status: "REVOKED" },
    include,
    orderBy: { revokedAt: "desc" },
    take: 1,
  });
}
