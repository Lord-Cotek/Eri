/**
 * Which days a sentence names, and whether something happened on them.
 *
 * The weekly question is written by a model and read by an ally as fact. The
 * first one a real covenant got asked about "the one on the 21st", when all
 * three events were on the 27th: the model had only been told when the week
 * began. It is now told the days, and what it writes is checked here all the
 * same, because an instruction is not a mechanism.
 *
 * Pure and without imports, so `scripts/days-check.mjs` can run it as it is.
 * When in doubt it says no. A question that names no day is always allowed, and
 * the plain fallback names none.
 */

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];
const SMALL = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"];
const TEENS = [
  "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth",
  "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth",
];

const WEEKDAY = "(?<weekday>sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?s?\\b\\.?";
const MONTH = "(?<month>jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
const NUMBER = "(?<day>\\d{1,2})(?!\\d|:\\d|\\.\\d)";
const BEFORE = `(?:\\b${WEEKDAY},?\\s+)?(?:the\\s+)?`;

/** "Sunday 27 December", "the 27th of December", "26 and 27 December". */
const DAY_THEN_MONTH = new RegExp(`${BEFORE}\\b${NUMBER}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}`, "g");
/** "Sunday, December 27th". */
const MONTH_THEN_DAY = new RegExp(`${BEFORE}\\b${MONTH}\\s+(?:the\\s+)?${NUMBER}(?:st|nd|rd|th)?\\b`, "g");
/** "the 27th", "Sunday the 27th". */
const ORDINAL = new RegExp(`${BEFORE}\\b${NUMBER}(?:st|nd|rd|th)\\b`, "g");
/** "on the 27", "Sunday 27". Not "Sunday 21:00", and not "Sunday 9 pm". */
const BARE = new RegExp(`(?:\\b${WEEKDAY},?\\s+(?:the\\s+)?|\\bon\\s+the\\s+)${NUMBER}(?!\\s*(?:am|pm|a\\.m|p\\.m|o'clock)\\b)\\b`, "g");
/** The first half of "26 and 27 December" and "the 26 to 27th". */
const PAIRED = new RegExp(`\\b${NUMBER}\\s*(?:and|or|to|until|through|&|,|-|–|—)\\s*(?=(?:the\\s+)?\\d{1,2}(?:(?:st|nd|rd|th)\\b|\\s+(?:of\\s+)?(?:${MONTHS.map((m) => m.slice(0, 3)).join("|")})))`, "g");

/** A day named by where the reader stands. He reads it days later, so it is never right. */
const RELATIVE = /\b(?:yesterday|today|tonight|tomorrow|last night|the other (?:day|night)|this (?:morning|afternoon|evening))\b/;
/** 27/12, 2026-12-27. */
const NUMERIC = /\b\d{1,4}\/\d{1,2}\b|\b\d{1,4}[-.]\d{1,2}[-.]\d{1,4}\b/;

/** Spelled-out ordinals become digits. "The second time" is not a date, so the first three need a month beside them. */
function digits(text: string): string {
  const month = `(?:${MONTHS.join("|")})`;
  return text
    .replace(/\b(twenty|thirty)[\s-]+(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\b/g, (_, tens, one) =>
      `${(tens === "twenty" ? 20 : 30) + SMALL.indexOf(one) + 1}th`)
    .replace(/\btwentieth\b/g, "20th")
    .replace(/\bthirtieth\b/g, "30th")
    .replace(new RegExp(`\\b(${TEENS.join("|")})\\b`, "g"), (word) => `${TEENS.indexOf(word) + 10}th`)
    .replace(new RegExp(`\\b(${SMALL.slice(3).join("|")})\\b`, "g"), (word) => `${SMALL.indexOf(word) + 1}th`)
    .replace(new RegExp(`\\b(first|second|third)(?=\\s+(?:of\\s+)?${month}\\b)`, "g"), (word) => `${SMALL.indexOf(word) + 1}th`)
    .replace(new RegExp(`(\\b${month}\\s+(?:the\\s+)?)(first|second|third)\\b`, "g"), (_, before, word) => `${before}${SMALL.indexOf(word) + 1}th`);
}

/**
 * True when every day the text names is one of `days`.
 *
 * `days` are calendar-day labels: midnight UTC of the day it was where he is.
 * See `lib/time.ts`.
 */
export function namesOnly(text: string, days: Date[]): boolean {
  const said = digits(text.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'"));
  if (RELATIVE.test(said) || NUMERIC.test(said)) return false;

  // Whatever is named together has to be true of one day: not the Monday of one
  // event with the date of another.
  const holds = (groups: Record<string, string | undefined>): boolean =>
    days.some((day) =>
      (!groups.weekday || (WEEKDAYS[day.getUTCDay()] ?? "").startsWith(groups.weekday.slice(0, 3))) &&
      (!groups.month || (MONTHS[day.getUTCMonth()] ?? "").startsWith(groups.month.slice(0, 3))) &&
      (!groups.day || day.getUTCDate() === Number(groups.day)));

  for (const pattern of [DAY_THEN_MONTH, MONTH_THEN_DAY, ORDINAL, BARE, PAIRED]) {
    for (const match of said.matchAll(pattern)) if (!holds(match.groups ?? {})) return false;
  }

  // A weekday on its own. "Sun", "sat" and "wed" are words too, so the short
  // forms count only beside a number, which is above.
  for (const [name] of said.matchAll(/\b(?:sun|mon|tues|wednes|thurs|fri|satur)day/g)) if (!holds({ weekday: name })) return false;
  // A month on its own. "May" and "march" are words too.
  for (const [, name] of said.matchAll(new RegExp(`\\b(${MONTHS.filter((m) => m !== "may" && m !== "march").join("|")})\\b`, "g"))) {
    if (!holds({ month: name })) return false;
  }

  const weekend = (day: Date) => day.getUTCDay() === 0 || day.getUTCDay() === 6;
  if (/\bweekends?\b/.test(said) && !days.some(weekend)) return false;
  if (/\b(?:weekdays?|weeknights?|midweek|mid-week)\b/.test(said) && !days.some((day) => !weekend(day))) return false;
  return true;
}
