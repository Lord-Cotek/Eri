"use server";

/**
 * The ally's reply surface, in full.
 *
 * One button. "I saw it. I'm still here." It sends exactly that and nothing
 * else — there is no free-text reply here on purpose. An ally who wants to say
 * more should say it to his face, and the product should not make a comment box
 * feel like it counts.
 */

import { revalidatePath } from "next/cache";

import { currentUserId } from "@/lib/auth";
import { displayName } from "@/lib/covenant";
import { COPY, deliver, recordNotification } from "@/lib/notify";
import { prisma } from "@/lib/prisma";
import type { ActionState } from "@/app/actions/covenant";

export async function stillHereAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const userId = await currentUserId();
  if (!userId) return { error: "Sign in first." };

  const eventId = String(formData.get("eventId") ?? "") || null;
  const digestId = String(formData.get("digestId") ?? "") || null;
  if (Boolean(eventId) === Boolean(digestId)) return { error: "Nothing to acknowledge." };

  // The covenant is read from the thing being acknowledged, then checked
  // against him — so an ally to two men can answer either of them.
  const mine = { allyId: userId, status: "ACTIVE" } as const;
  const target = eventId
    ? await prisma.event.findFirst({
        where: { id: eventId, state: { not: "PENDING" }, covenant: mine },
        select: { covenant: { select: { id: true, subjectId: true } } },
      })
    : await prisma.digest.findFirst({
        where: { id: digestId as string, covenant: mine },
        select: { covenant: { select: { id: true, subjectId: true } } },
      });
  if (!target) return { error: "There is nothing here to acknowledge." };
  const { covenant } = target;

  const existing = await prisma.allyAck.findFirst({
    where: { allyId: userId, eventId, digestId, kind: "STILL_HERE" },
    select: { id: true },
  });
  if (existing) return { ok: true };

  const me = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });

  const delivery = await prisma.$transaction(async (tx) => {
    await tx.allyAck.create({ data: { allyId: userId, eventId, digestId, kind: "STILL_HERE" } });
    return recordNotification(tx, {
      userId: covenant.subjectId,
      kind: "ALLY_ACK",
      body: COPY.allyAck(displayName(me)),
      eventId: eventId ?? undefined,
      covenantId: covenant.id,
      digestId: digestId ?? undefined,
      subject: "Ẹ̀rí",
    });
  });
  await deliver(delivery);

  revalidatePath("/ally");
  revalidatePath("/subject");
  return { ok: true };
}
