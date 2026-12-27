import type { GapReason } from "@eri/protocol";

import { dayAndTime, humanDuration } from "@/lib/time";

type GapLine = { reason: GapReason; startedAt: Date; endedAt: Date | null; usedMinutes: number | null };

/** One gap in a sentence or two, the same on his page and on his ally's. */
export function gapLine(gap: GapLine, label: string, zone: string): string {
  const from = dayAndTime(gap.startedAt, zone);
  const used = humanDuration(Math.max(1, gap.usedMinutes ?? 0) * 60_000);
  const span = gap.endedAt
    ? `from ${from} for ${humanDuration(gap.endedAt.getTime() - gap.startedAt.getTime())}`
    : `since ${from}`;

  switch (gap.reason) {
    case "OFF":
      return gap.endedAt
        ? `Ẹ̀rí was switched off on ${label} ${span}. The phone was in use for ${used} of that.`
        : `Ẹ̀rí has been switched off on ${label} ${span}. The phone has been in use for ${used} of that.`;
    case "STOPPED":
      return gap.endedAt
        ? `Ẹ̀rí was stopped in the settings of ${label} ${span}. It cannot say whether the phone was in use.`
        : `Ẹ̀rí has been stopped in the settings of ${label} ${span}. It has been opened since, and cannot see yet.`;
    case "BLOCKED":
      return `${label} gave it nothing to look at ${span}, with the phone in use for ${used} of that. Most likely a fault, and not his doing.`;
    case "HIDDEN":
      return `${label} was used for ${used} on screens that hide themselves, ${gap.endedAt ? `on ${from}` : span}. A private browser tab does that, and so do bank apps, passwords and some films.`;
  }
}
