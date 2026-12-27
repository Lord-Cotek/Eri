/**
 * Ẹlẹ́rìí — the three jobs.
 *
 * Server-only. Every function here takes counts, categories and timings. None
 * of them takes content, because none exists to take. Read the input types as
 * the enforcement: there is no field to put a URL in.
 *
 * Every job has a plain fallback. If the API key is missing, the model errors,
 * or the crisis tripwire fires, the covenant carries on — Ẹlẹ́rìí is an
 * assistant to it, never a dependency of it.
 */

import "server-only";

import { unstable_cache } from "next/cache";

import type Anthropic from "@anthropic-ai/sdk";
import {
  ANTECEDENT_KIND_LABELS,
  EVENT_CATEGORY_LABELS,
  type AntecedentKind,
  type EventCategory,
  type EventState,
} from "@eri/protocol";

import { DRAFTING_MODEL, ROUTINE_MODEL, anthropic, isEleriiConfigured } from "@/lib/anthropic";
import { clockTime, longDate } from "@/lib/time";
import { namesOnly } from "./days";
import { checkForCrisis } from "./safety";
import { systemPrompt, type EleriiTask } from "./system-prompt";

export { crisisResources, crisisResponse } from "./safety";
export { COTEK_DOCTRINE_BLOCK, systemPrompt } from "./system-prompt";

export type EleriiResult = {
  text: string;
  /** True when this came from the model; false when it is the plain fallback. */
  generated: boolean;
  /** Set when the crisis tripwire fired. The caller must surface people, not text. */
  crisis?: boolean;
};

/**
 * Room to think as well as to answer.
 *
 * Current models reason before they write, and the reasoning is counted
 * against `max_tokens`. At the 200 and 400 this used to allow, a model could
 * spend the lot thinking and return no text — which looked exactly like Ẹlẹ́rìí
 * being unreachable, and quietly fell back to the plain copy. Length is asked
 * for in the prompt; this is only a ceiling.
 */
const MAX_TOKENS = 4000;

async function ask(task: EleriiTask, model: string, userContent: string): Promise<string | null> {
  if (!isEleriiConfigured()) return null;
  try {
    const message = await anthropic.messages.create({
      model,
      max_tokens: MAX_TOKENS,
      system: systemPrompt(task),
      messages: [{ role: "user", content: userContent }],
    });
    // Cut off, or declined. Half a disclosure is not something to hand a man to
    // send, so anything but a finished answer is treated as no answer.
    if (message.stop_reason !== "end_turn") {
      console.error(`[elerii] ${task} stopped early: ${message.stop_reason}`);
      return null;
    }
    const text = message.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("")
      .trim();
    return text.length > 0 ? text : null;
  } catch (error) {
    // A witness who cannot speak is not a reason to break the covenant.
    console.error("[elerii] generation failed", error);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* 1. Draft the disclosure                                             */
/* ------------------------------------------------------------------ */

export type DraftDisclosureInput = {
  category: EventCategory;
  occurredAt: Date;
  /** The subject's time zone. The draft states the time he lived it at. */
  zone: string;
  windowMinutesRemaining: number;
  /** Optional: anything the subject has already typed, in his own words. */
  startingWords?: string;
  allyName?: string;
};

export async function draftDisclosure(input: DraftDisclosureInput): Promise<EleriiResult> {
  if (input.startingWords) {
    const check = checkForCrisis(input.startingWords);
    if (check.crisis) return { text: check.response, generated: false, crisis: true };
  }

  const prompt = [
    `Category: ${EVENT_CATEGORY_LABELS[input.category]}`,
    `Detected at: ${clockTime(input.occurredAt, input.zone)} on ${longDate(input.occurredAt, input.zone)}`,
    `He has ${input.windowMinutesRemaining} minutes of his window left.`,
    input.allyName ? `His ally is called ${input.allyName}.` : null,
    input.startingWords ? `\nHe has started writing:\n"""\n${input.startingWords}\n"""` : null,
    "",
    "Draft what he might send.",
  ]
    .filter(Boolean)
    .join("\n");

  const text = await ask("draft-disclosure", DRAFTING_MODEL, prompt);
  if (text) return { text, generated: true };

  return { text: fallbackDisclosure(input), generated: false };
}

/** Plain, factual, and entirely usable as-is. Not a placeholder. */
function fallbackDisclosure(input: DraftDisclosureInput): string {
  return `Something was flagged at ${clockTime(input.occurredAt, input.zone)} — ${EVENT_CATEGORY_LABELS[
    input.category
  ].toLowerCase()}. I wanted you to hear it from me rather than from the report.`;
}

/* ------------------------------------------------------------------ */
/* 2. The ally's weekly question                                       */
/* ------------------------------------------------------------------ */

export type WeekRhythm = {
  totalEvents: number;
  disclosedByHim: number;
  lapsed: number;
  contested: number;
  /** Hours of day the week's events fell in, local time. */
  hours: number[];
  /** The days that had events, each with its hours, local time. Calendar-day labels, oldest first. */
  days: { day: Date; hours: number[] }[];
  /** Consecutive days on which every event was disclosed. Never "days clean". */
  disclosureStreakDays: number;
  silenceHours: number;
  /** Hours a device checked in and could not look. Not silence, and not quiet. */
  unseenHours: number;
  /** Minutes the phone was in use while Ẹ̀rí was switched off, as the phone counted them. */
  offMinutes: number;
  /** Minutes on screens that hid themselves: private tabs, and bank apps too. */
  hiddenMinutes: number;
  /** How often the app itself was stopped in the phone's settings. */
  timesStopped: number;
};

const minutes = (n: number) => `${n} minute${n === 1 ? "" : "s"}`;

/** What the phone said about itself. The same sentences for the page and for the question. */
function gapsOf(rhythm: WeekRhythm): string[] {
  const parts: string[] = [];
  if (rhythm.offMinutes > 0) {
    parts.push(`Ẹ̀rí was switched off while his phone was in use, for ${minutes(rhythm.offMinutes)} in all.`);
  }
  if (rhythm.timesStopped > 0) {
    parts.push(`The app was stopped in his phone's settings ${rhythm.timesStopped === 1 ? "once" : `${rhythm.timesStopped} times`}.`);
  }
  if (rhythm.hiddenMinutes > 0) {
    parts.push(
      `His phone was used for ${minutes(rhythm.hiddenMinutes)} on screens that hide themselves. A private browser tab does that, and so do bank apps and some films.`,
    );
  }
  return parts;
}

const UNSEEN = (hours: number) => `For ${hours} hours his device was checking in and could not see the screen.`;

/** "Sunday 27 December at 21:00, 22:00". */
const dayOf = ({ day, hours }: WeekRhythm["days"][number]) =>
  `${longDate(day, "UTC")} at ${hours.map((h) => `${String(h).padStart(2, "0")}:00`).join(", ")}`;

export async function weeklyQuestion(rhythm: WeekRhythm): Promise<EleriiResult> {
  // When the week began is left out on purpose. It was the only date given, so
  // it was taken for the day of an event. See ./days.ts.
  const prompt = [
    `Events: ${rhythm.totalEvents}.`,
    `He came forward himself: ${rhythm.disclosedByHim}.`,
    `Window lapsed without a word: ${rhythm.lapsed}.`,
    `He contested as a false positive: ${rhythm.contested}.`,
    rhythm.days.length > 0 ? `When: ${rhythm.days.map(dayOf).join("; ")}.` : "No events this week.",
    `Consecutive days of honest disclosure: ${rhythm.disclosureStreakDays}.`,
    rhythm.silenceHours > 0 ? `His device was silent for ${rhythm.silenceHours} hours.` : null,
    rhythm.unseenHours > 0 ? UNSEEN(rhythm.unseenHours) : null,
    ...gapsOf(rhythm),
    "",
    "Write the one question he should bring this week.",
  ]
    .filter(Boolean)
    .join("\n");

  // Twice at most. A plain question is better than one about a day that was not so.
  const days = rhythm.days.map(({ day }) => day);
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await ask("weekly-question", ROUTINE_MODEL, prompt);
    if (!text) break;
    if (namesOnly(text, days)) return { text, generated: true };
    console.error("[elerii] weekly-question named a day without an event, and was not used");
  }

  return { text: fallbackQuestion(rhythm), generated: false };
}

function fallbackQuestion(rhythm: WeekRhythm): string {
  if (rhythm.totalEvents === 0) {
    return "What did an ordinary evening look like this week?";
  }
  if (rhythm.lapsed > 0) {
    return "There was a window you let pass — what was happening in the half hour before it?";
  }
  if (rhythm.hours.some((h) => h >= 22 || h <= 4)) {
    return "What is keeping you up past midnight at the moment?";
  }
  return "You came forward this week. What made it possible to say it out loud?";
}

/* ------------------------------------------------------------------ */
/* 3. Name a pattern — to the subject only                             */
/* ------------------------------------------------------------------ */

export type AntecedentSummary = {
  counts: Partial<Record<AntecedentKind, number>>;
  /** Hours of day the signals clustered in, local time. */
  hours: number[];
  days: number;
};

export async function namePattern(summary: AntecedentSummary): Promise<EleriiResult> {
  const lines = Object.entries(summary.counts)
    .filter(([, count]) => (count ?? 0) > 0)
    .map(([kind, count]) => `${ANTECEDENT_KIND_LABELS[kind as AntecedentKind]}: ${count}`);

  if (lines.length === 0) return { text: "", generated: false };

  const prompt = [
    `Signals over the last ${summary.days} days:`,
    ...lines,
    summary.hours.length > 0
      ? `Clustered around: ${summary.hours.map((h) => `${String(h).padStart(2, "0")}:00`).join(", ")}.`
      : null,
    "",
    "Is there a pattern worth naming? If not, say so.",
  ]
    .filter(Boolean)
    .join("\n");

  const text = await cachedPattern(prompt);
  if (text) return { text, generated: true };

  return { text: fallbackPattern(summary), generated: false };
}

/**
 * The same signals get the same sentence for six hours.
 *
 * His page names the pattern every time it is opened, and it used to ask the
 * model every time too: a paid request and a wait of seconds to be told what he
 * was told a minute ago. The key is the prompt — counts and hours, nothing that
 * says whose they are. A failure throws, because a cached failure would last.
 */
const generatePattern = unstable_cache(
  async (prompt: string): Promise<string> => {
    const text = await ask("name-pattern", ROUTINE_MODEL, prompt);
    if (!text) throw new Error("no pattern generated");
    return text;
  },
  ["elerii-name-pattern"],
  { revalidate: 6 * 3600 },
);

async function cachedPattern(prompt: string): Promise<string | null> {
  if (!isEleriiConfigured()) return null;
  try {
    return await generatePattern(prompt);
  } catch {
    return null; // `ask` has already logged why.
  }
}

function fallbackPattern(summary: AntecedentSummary): string {
  const dominant = Object.entries(summary.counts).sort(([, a], [, b]) => (b ?? 0) - (a ?? 0))[0];
  if (!dominant) return "";
  const [kind, count] = dominant;
  const label = ANTECEDENT_KIND_LABELS[kind as AntecedentKind].toLowerCase();
  const times = count === 1 ? "once" : `${count} times`;
  return `Your devices noted this ${times} in the last ${summary.days} days: ${label}. That is a circumstance, and circumstances can be changed.`;
}

/**
 * The plain summary of a week's shape, written without a model.
 *
 * The digest always has this; the generated question sits above it. Facts do
 * not need a language model and should not wait on one.
 */
export function plainWeekSummary(rhythm: WeekRhythm): string {
  if (rhythm.totalEvents === 0) {
    return [
      "No events this week.",
      rhythm.silenceHours > 0 ? `His device was silent for ${rhythm.silenceHours} hours.` : null,
      rhythm.unseenHours > 0 ? UNSEEN(rhythm.unseenHours) : null,
      ...gapsOf(rhythm),
    ]
      .filter(Boolean)
      .join(" ");
  }

  const parts: string[] = [
    `${rhythm.totalEvents} event${rhythm.totalEvents === 1 ? "" : "s"}.`,
    `He came forward on ${rhythm.disclosedByHim} of them.`,
  ];
  if (rhythm.lapsed > 0) {
    parts.push(`${rhythm.lapsed} window${rhythm.lapsed === 1 ? "" : "s"} lapsed without a word.`);
  }
  if (rhythm.contested > 0) {
    parts.push(`${rhythm.contested} contested as a false positive.`);
  }
  if (rhythm.silenceHours > 0) {
    parts.push(`His device was silent for ${rhythm.silenceHours} hours.`);
  }
  if (rhythm.unseenHours > 0) parts.push(UNSEEN(rhythm.unseenHours));
  parts.push(...gapsOf(rhythm));
  return parts.join(" ");
}

/** Shared shape used by the ally timeline. Declared here so copy cannot drift. */
export type ResolvedOutcome = Exclude<EventState, "PENDING">;
