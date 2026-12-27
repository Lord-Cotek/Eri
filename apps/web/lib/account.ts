/**
 * Closing an account.
 *
 * Self-serve only where nobody else is involved. A man who has never been in a
 * covenant that both men signed can delete everything himself, at once.
 *
 * Once another man has been in it, the record is partly his too — he was told
 * things, and he was promised a record that is not quietly edited. What should
 * happen to it then is a product decision that has not been made, so this
 * refuses and says who to write to rather than choosing. See
 * docs/DECISIONS.md § Deleting an account.
 */

import "server-only";

import { prisma } from "@/lib/prisma";

export type AccountStanding =
  /** Nobody else is involved. He can delete it himself. */
  | "ALONE"
  /** He is in a covenant now, on either side. */
  | "IN_COVENANT"
  /** He was in one that has ended, and its record is shared. */
  | "HAS_HISTORY";

export async function accountStanding(userId: string): Promise<AccountStanding> {
  const shared = await prisma.covenant.findMany({
    where: { activatedAt: { not: null }, OR: [{ subjectId: userId }, { allyId: userId }] },
    select: { status: true },
  });
  if (shared.some((covenant) => covenant.status === "ACTIVE")) return "IN_COVENANT";
  return shared.length > 0 ? "HAS_HISTORY" : "ALONE";
}

export async function deleteAccount(userId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  return prisma.$transaction(
    async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
      if (!user) return { ok: true as const };

      // Read again inside the transaction: an ally may have signed while the
      // confirmation was being typed.
      const shared = await tx.covenant.count({
        where: { activatedAt: { not: null }, OR: [{ subjectId: userId }, { allyId: userId }] },
      });
      if (shared > 0) {
        return { ok: false as const, reason: "Another man is part of this record. Write to us and we will do it with you." };
      }

      // Everything hanging off the user goes with him by cascade: sessions,
      // unanswered invitations, notifications. Sign-in tokens are keyed on the
      // address rather than the user, so they are cleared by name.
      // So is his address on invitations another man sent him that came to nothing.
      if (user.email) {
        await tx.verificationToken.deleteMany({ where: { identifier: user.email } });
        await tx.covenant.updateMany({
          where: { inviteEmail: user.email, status: { in: ["DECLINED", "REVOKED"] }, activatedAt: null },
          data: { inviteEmail: null },
        });
      }
      await tx.user.delete({ where: { id: userId } });
      return { ok: true as const };
    },
    { isolationLevel: "Serializable" },
  );
}
