/**
 * Time formatting, in a stated time zone.
 *
 * Ẹ̀rí talks about times a lot and it must do so plainly. No "3 minutes ago!!",
 * no relative-time cuteness where a clock time is clearer. An event at 01:14 is
 * described as 01:14, because that is the fact.
 *
 * Which 01:14 matters. The server runs in UTC, so formatting in the server's
 * zone told a man in Dubai that something happened at 21:14 the evening before.
 * Every function here that reads a clock or a calendar therefore takes the zone
 * as an argument — there is no default to forget. The zone is always the
 * **subject's**, on his page and on his ally's, because a late hour is only
 * late where he is.
 */

/** Where a man is assumed to be until his own browser has said otherwise. */
export const DEFAULT_TIME_ZONE = validTimeZone(process.env.ERI_DEFAULT_TIME_ZONE) ?? "Asia/Dubai";

/** The zone name if the runtime knows it, otherwise undefined. */
export function validTimeZone(zone: string | null | undefined): string | undefined {
  const name = zone?.trim();
  if (!name || name.length > 64) return undefined;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: name });
    return name;
  } catch {
    return undefined;
  }
}

/** A stored zone, or the default when there is none or it is not usable. */
export function zoneOf(user: { timeZone?: string | null } | null | undefined): string {
  return validTimeZone(user?.timeZone) ?? DEFAULT_TIME_ZONE;
}

/* ------------------------------------------------------------------ */
/* Reading a clock                                                     */
/* ------------------------------------------------------------------ */

const formatters = new Map<string, Intl.DateTimeFormat>();

function format(date: Date, zone: string, key: string, options: Intl.DateTimeFormatOptions): string {
  const id = `${zone}|${key}`;
  let formatter = formatters.get(id);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-GB", { ...options, timeZone: zone });
    formatters.set(id, formatter);
  }
  return formatter.format(date);
}

export function clockTime(date: Date, zone: string): string {
  return format(date, zone, "time", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

export function longDate(date: Date, zone: string): string {
  return format(date, zone, "day", { weekday: "long", day: "numeric", month: "long" });
}

/** "Monday 4 August, 01:14" */
export function dayAndTime(date: Date, zone: string): string {
  return `${longDate(date, zone)}, ${clockTime(date, zone)}`;
}

/** Hour of the day, 0–23, where he is. */
export function hourOf(date: Date, zone: string): number {
  return Number(format(date, zone, "hour", { hour: "2-digit", hourCycle: "h23" }));
}

/** "11 minutes", "1 hour 4 minutes". Used for durations, never for countdowns. */
export function humanDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.round(ms / 60_000));
  if (totalMinutes < 60) return `${totalMinutes} minute${totalMinutes === 1 ? "" : "s"}`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const h = `${hours} hour${hours === 1 ? "" : "s"}`;
  return minutes === 0 ? h : `${h} ${minutes} minute${minutes === 1 ? "" : "s"}`;
}

/** "It went on for 14 minutes.", or nothing if it did not go on for one. */
export function wentOnFor(event: { occurredAt: Date; lastSeenAt: Date | null }): string | null {
  const ms = event.lastSeenAt ? event.lastSeenAt.getTime() - event.occurredAt.getTime() : 0;
  return ms < 60_000 ? null : `It went on for ${humanDuration(ms)}.`;
}

/* ------------------------------------------------------------------ */
/* Calendar days                                                       */
/* ------------------------------------------------------------------ */

/**
 * A calendar day, held as midnight UTC of that date.
 *
 * It is a label, not an instant: "Monday 21 December" with no zone attached.
 * Arithmetic on labels cannot be thrown off by a clock change, and
 * `dayStart` turns one into the moment that day began somewhere.
 */
export type CalendarDay = Date;

export function addDays(day: Date, days: number): Date {
  return new Date(day.getTime() + days * 86_400_000);
}

/** The calendar day it is, where he is, at this instant. */
export function calendarDay(date: Date, zone: string): CalendarDay {
  const [day, month, year] = format(date, zone, "ymd", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .split("/")
    .map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day));
}

/** The instant a calendar day began in a zone. */
export function dayStart(day: CalendarDay, zone: string): Date {
  // Start from the label read as UTC and correct by the zone's offset there.
  // Twice, because the first correction can cross a clock change.
  let instant = day.getTime();
  for (let i = 0; i < 2; i++) instant = day.getTime() - offsetMs(new Date(instant), zone);
  return new Date(instant);
}

function offsetMs(date: Date, zone: string): number {
  const label = calendarDay(date, zone).getTime();
  const [hour, minute, second] = format(date, zone, "hms", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
    .split(":")
    .map(Number) as [number, number, number];
  const wall = label + ((hour * 60 + minute) * 60 + second) * 1000;
  return wall - Math.floor(date.getTime() / 1000) * 1000;
}

/** `2026-12-27`, for grouping a rhythm chart. */
export function dayKey(day: CalendarDay): string {
  return day.toISOString().slice(0, 10);
}

/** The Monday of the week it is where he is. Digests are keyed on this label. */
export function weekStart(date: Date, zone: string): CalendarDay {
  const today = calendarDay(date, zone);
  return addDays(today, -((today.getUTCDay() + 6) % 7)); // Monday = 0
}

/** The instants a week ran between, where he is. */
export function weekBounds(week: CalendarDay, zone: string): { start: Date; end: Date } {
  return { start: dayStart(week, zone), end: dayStart(addDays(week, 7), zone) };
}
