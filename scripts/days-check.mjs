/**
 * The weekly question may name a day only if something happened on it.
 *
 *   npm run check:days
 */
import { readFileSync } from "node:fs";
import ts from "typescript";

// Compiled here, so that it is the file the site runs, on any Node.
const source = readFileSync(new URL("../apps/web/lib/elerii/days.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { namesOnly } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const day = (label) => new Date(`${label}T00:00:00Z`);
const sunday = [day("2026-12-27")];
const two = [day("2026-12-24"), day("2026-12-27")]; // a Thursday and a Sunday
let failed = 0;
const expect = (allowed, days, lines) => {
  for (const line of lines) {
    if (namesOnly(line, days) === allowed) continue;
    failed += 1;
    console.log(`  FAIL  ${allowed ? "should pass" : "should not"}: ${line}`);
  }
};

const wrong = [
  "What was different about the one on the 21st, when you let it pass?",
  "What happened on Monday 21 December?", "What happened on Monday?", "What do Mondays look like?",
  "What was going on on December 21?", "What was going on on the twenty-first?", "And on the 21?",
  "What happened on 21/12?", "What happened on 2026-12-21?", "What happened between 21 and 27 December?",
  "What happened on Monday the 27th?", "What happened on Sunday the 21st?", "What happened on 27 November?",
  "What happened last night?", "What did yesterday look like?", "How is today different?",
  "What was Mon 21 like?", "What was the twentieth like?", "What made November hard?",
  "What are your weeknights like?", "Was it the second of December?", "What changed on Friday’s late hours?",
  "What happened on Dec. 21?", "What was MONDAY like?",
];
const right = [
  "What was happening on Sunday the 27th?", "What was happening on Sunday 27 December, before nine?",
  "What was going on on December 27th?", "What was going on on the twenty-seventh?", "On the 27, what changed?",
  "What was Sunday evening like before 21:00?", "What was it like on Sunday at 9 pm?", "What was Sunday 21:00 like?",
];
const none = [
  "What was happening in the half hour before the three of them?", "What may have made the second time easier to say?",
  "What did an ordinary evening look like this week?", "What is keeping you up past midnight at the moment?",
  "There was a window you let pass — what was happening in the half hour before it?",
  "You came forward this week. What made it possible to say it out loud?", "At 23:00 and 01:00, who else is awake?",
  "The first 2 came at 21:00. What was the hour before like?", "Where do you sit when the sun goes down?",
];

expect(false, sunday, wrong);
expect(true, sunday, right);
expect(true, sunday, ["What does a weekend evening look like?"]);
expect(true, sunday, none);
expect(true, two, ["What did Thursday the 24th and Sunday the 27th share?", "What happened on 24 and 27 December?"]);
expect(false, two, ["What happened on Thursday the 27th?", "What happened on Sunday 24 December?", "What happened on 25 and 27 December?"]);
// A quiet week has no day to name.
expect(true, [], none);
expect(false, [], [...wrong, ...right]);

console.log(failed ? `${failed} wrong` : `Days check clean: ${wrong.length + right.length + none.length} sentences, against three kinds of week.`);
process.exit(failed ? 1 : 0);
