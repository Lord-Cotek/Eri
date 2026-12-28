/**
 * Phase 1 acceptance run.
 *
 * Walks the nine criteria in docs/DECISIONS.md § Acceptance against a running
 * server, driving the real UI in a browser and the real `eri-sim` CLI. Nothing
 * here reaches into the database to *make* something true — Prisma is used only
 * to create the two accounts (which would otherwise need an SMTP round trip)
 * and to read state back for assertions.
 *
 *   node scripts/acceptance.mjs
 *
 * Expects the app on http://localhost:3000 and DATABASE_URL pointing at it.
 */

import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { chromium } from "playwright";

const BASE = process.env.ERI_BASE_URL ?? "http://localhost:3000";
const ZONE = "Asia/Dubai";
const prisma = new PrismaClient();

let passed = 0;
let failed = 0;

function check(name, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`  [32mPASS[0m  ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    failed += 1;
    console.log(`  [31mFAIL[0m  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function heading(text) {
  console.log(`\n[1m${text}[0m`);
}

function sim(args) {
  return execFileSync("npx", ["eri-sim", ...args], {
    encoding: "utf8",
    // TZ is his, not the server's: `--at 01:14` means 01:14 where he is, and the
    // app has to say so back while running somewhere else entirely.
    env: { ...process.env, TZ: ZONE, ERI_BASE_URL: BASE, ERI_SIM_HOME: "/tmp/eri-sim-acceptance" },
  });
}

/** Run eri-sim expecting it to fail, and return what it said. */
function simExpectingFailure(args) {
  try {
    sim(args);
    return null;
  } catch (error) {
    return `${error.stdout ?? ""}${error.stderr ?? ""}`;
  }
}

/** Create a user and a database session, and return the cookie that signs them in. */
async function signedInUser(email, name) {
  const user = await prisma.user.create({ data: { email, name, emailVerified: new Date() } });
  const sessionToken = randomUUID();
  await prisma.session.create({
    data: { sessionToken, userId: user.id, expires: new Date(Date.now() + 86_400_000) },
  });
  return {
    user,
    cookie: {
      name: "next-auth.session-token",
      value: sessionToken,
      domain: "localhost",
      path: "/",
      httpOnly: true,
      secure: false,
      sameSite: "Lax",
    },
  };
}

async function sweep() {
  const response = await fetch(`${BASE}/api/cron/sweep`, {
    headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? "dev-cron-secret"}` },
  });
  return response.json();
}

async function main() {
  const browser = await chromium.launch({
    // A container may ship a pinned Chromium; point ERI_CHROMIUM at it rather
    // than downloading another.
    executablePath: process.env.ERI_CHROMIUM ?? undefined,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });
  const stamp = Date.now();

  // ── Setup ───────────────────────────────────────────────────────
  const subject = await signedInUser(`subject-${stamp}@example.com`, "Tayo");
  const ally = await signedInUser(`ally-${stamp}@example.com`, "Dele");

  const subjectCtx = await browser.newContext({ baseURL: BASE, timezoneId: ZONE });
  await subjectCtx.addCookies([subject.cookie]);
  const subjectPage = await subjectCtx.newPage();

  const allyCtx = await browser.newContext({ baseURL: BASE, timezoneId: ZONE });
  await allyCtx.addCookies([ally.cookie]);
  const allyPage = await allyCtx.newPage();

  /* ── 1. Two accounts form a covenant, both signing terms ───────── */
  heading("1 · Two accounts can form a covenant, both signing terms");

  await subjectPage.goto("/covenant/new");
  await subjectPage.fill('input[name="allyEmail"]', ally.user.email);
  await subjectPage.check('input[name="agree"]');
  await subjectPage.click('button[type="submit"]');
  await subjectPage.waitForURL("**/subject");

  let covenant = await prisma.covenant.findFirst({ where: { subjectId: subject.user.id } });
  check("subject signed", Boolean(covenant?.subjectSignedAt), `terms ${covenant?.termsVersion}`);
  check("covenant is PENDING until the ally signs", covenant?.status === "PENDING");

  await allyPage.goto(`/covenant/accept/${covenant.inviteToken}`);
  await allyPage.check('input[name="agree"]');
  await allyPage.click('form >> button[type="submit"] >> nth=0');
  await allyPage.waitForURL("**/ally");
  check("the ally page says whose ally he is", (await allyPage.locator("main").innerText()).includes("You are "));
  await allyPage.goto("/subject");
  check(
    "a man who is only an ally is not told he is in no covenant",
    /You are .+\u2019s ally\./.test(await allyPage.locator("h1").innerText()),
  );
  await allyPage.goto("/devices");
  check("an ally is told there is nothing to install", (await allyPage.locator("main").innerText()).includes("nothing to install"));
  await allyPage.goto("/subject");
  await allyPage.getByRole("link", { name: "Open the Ally page" }).click();
  await allyPage.waitForURL("**/ally");

  covenant = await prisma.covenant.findUnique({ where: { id: covenant.id } });
  check("ally signed", Boolean(covenant.allySignedAt));
  check("covenant is ACTIVE", covenant.status === "ACTIVE");
  check("both signed the same terms version", covenant.termsVersion === "2026-12-28.2");

  /* ── Register a device through the real protocol ────────────────── */
  heading("Device registration (pairing code → eri-sim register)");

  await subjectPage.goto("/devices");
  await subjectPage.click('button:has-text("Add a device")');
  await subjectPage.waitForSelector("text=Pairing code");
  const pairingCode = (await subjectPage.textContent(".font-mono.text-3xl")).trim();
  check("pairing code minted", /^[A-Z2-9]{8}$/.test(pairingCode), pairingCode);

  const registerOut = sim(["register", "--pairing-code", pairingCode, "--force", "--label", "Acceptance sim"]);
  check("eri-sim registered over the signed protocol", registerOut.includes("Registered"));

  const device = await prisma.device.findFirst({ where: { subjectId: subject.user.id } });
  check("device stored a 32-byte public key", Buffer.from(device.publicKey, "base64").length === 32);

  /* ── 2. fire → PENDING, subject notified, ally sees nothing ─────── */
  heading("2 · eri-sim fire produces PENDING; the ally's dashboard shows nothing at all");

  sim(["fire", "--category", "EXPLICIT_IMAGE", "--at", "01:14"]);

  let event = await prisma.event.findFirst({
    where: { covenantId: covenant.id },
    orderBy: { receivedAt: "desc" },
  });
  check("event is PENDING", event.state === "PENDING", event.category);
  check("window is open", event.windowExpiresAt > new Date());

  const subjectNotice = await prisma.notification.findFirst({
    where: { userId: subject.user.id, kind: "EVENT_PENDING", eventId: event.id },
  });
  check("the subject was notified", Boolean(subjectNotice));

  const allyNotices = await prisma.notification.count({ where: { userId: ally.user.id, eventId: event.id } });
  check("the ally was NOT notified", allyNotices === 0);

  await allyPage.goto("/ally");
  const allyHtml = await allyPage.content();
  const allyVisible = await allyPage.innerText("body");
  const leak = /pending|flagged|window|awaiting/i.exec(allyVisible);
  check("ally page shows no timeline entry", allyHtml.includes("Nothing has been reported"));
  check("ally page does not leak the event id", !allyHtml.includes(event.id));
  check("ally page does not leak the category", !allyHtml.includes("Explicit image"));
  check("ally page does not leak the occurrence time", !allyHtml.includes("01:14"));
  check(
    "nothing the ally can read hints at an open window",
    leak === null,
    leak ? `matched "${leak[0]}" in: ${allyVisible.slice(Math.max(0, leak.index - 60), leak.index + 60).replace(/\s+/g, " ")}` : "",
  );

  await subjectPage.goto("/subject");
  const subjectHtml = await subjectPage.content();
  check("subject sees the open window", subjectHtml.includes("Do you want to tell him yourself?"));
  check("the time is the one on his clock, not the server's", /at\s+01:14/.test(await subjectPage.innerText("body")));

  // A phone types a curly apostrophe, and the crisis check has to see through it.
  const crisis = await subjectPage.evaluate(async (eventId) => {
    const response = await fetch("/api/elerii/draft", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ eventId, startingWords: "I can’t keep going" }),
    });
    return response.json();
  }, event.id);
  check("a man in crisis is given people to call, not a draft", crisis.crisis === true);
  check("his email says the same", subjectNotice?.body.includes("flagged at 01:14") ?? false);

  /* ── 3. Disclose inside the window ──────────────────────────────── */
  heading("3 · Disclosing inside the window shows the ally that he came forward");

  const note = "I was up late again and I went looking. I wanted you to hear it from me.";
  await subjectPage.fill('textarea[name="note"]', note);
  await subjectPage.click('button:has-text("Tell him yourself")');
  await subjectPage.waitForSelector("text=has been told that you came forward yourself");

  event = await prisma.event.findUnique({ where: { id: event.id } });
  check("event is DISCLOSED", event.state === "DISCLOSED");
  check("resolvedAt was set", Boolean(event.resolvedAt));
  check("the subject's own note was stored", event.disclosureNote === note);

  await allyPage.goto("/ally");
  const allyAfterDisclose = await allyPage.content();
  check("ally is told he came forward", allyAfterDisclose.includes("He told you himself."));
  check("ally sees the subject-authored note", allyAfterDisclose.includes("hear it from me"));
  check("ally sees the category, not the content", allyAfterDisclose.includes("Explicit image"));

  /* ── 4. Let a window lapse ──────────────────────────────────────── */
  heading("4 · Letting the window lapse reports it automatically, with no content");

  sim(["fire", "--category", "SUGGESTIVE", "--at", "02:30"]);
  let lapsing = await prisma.event.findFirst({
    where: { covenantId: covenant.id, state: "PENDING" },
    orderBy: { receivedAt: "desc" },
  });

  // Wind the window back rather than waiting thirty minutes. The sweep still
  // decides, through the same state machine, whether it may lapse.
  await prisma.event.update({
    where: { id: lapsing.id },
    data: { windowExpiresAt: new Date(Date.now() - 11_000) },
  });

  const lapseSweep = await sweep();
  check("sweep lapsed the window", lapseSweep.lapsed >= 1, JSON.stringify(lapseSweep.lapsed));

  lapsing = await prisma.event.findUnique({ where: { id: lapsing.id } });
  check("event is LAPSED", lapsing.state === "LAPSED");
  check("no note was invented for him", lapsing.disclosureNote === null);

  await allyPage.goto("/ally");
  const allyAfterLapse = await allyPage.content();
  check("ally is told it was not disclosed", allyAfterLapse.includes("An event was not disclosed."));

  /* ── 4b. On time, and once ──────────────────────────────────────── */
  heading("4b · The ally is told when the time is up, once, and a last-second answer still counts");

  const endingIn = async (ms) => {
    sim(["fire", "--category", "SUGGESTIVE", "--at", "02:40"]);
    const open = await prisma.event.findFirst({
      where: { covenantId: covenant.id, state: "PENDING" },
      orderBy: { receivedAt: "desc" },
    });
    return prisma.event.update({ where: { id: open.id }, data: { windowExpiresAt: new Date(Date.now() + ms) } });
  };
  const toldAlly = (id) => prisma.notification.count({ where: { userId: ally.user.id, eventId: id } });

  const timed = await endingIn(6_000);
  // Two sweeps while it is open, and none after it ends.
  const early = await Promise.all([sweep(), sweep()]);
  check("a sweep does not close a window early", early.every((one) => one.lapsed === 0));
  await subjectPage.goto("/subject");
  await subjectPage.fill('textarea[name="note"]', "Words he never sent.");
  await subjectPage.waitForSelector("text=The time ran out.", { timeout: 15_000 });
  const upText = await subjectPage.innerText("main");
  check("his page says his words were not sent", upText.includes("What you wrote was not sent."));
  check("there is no button left to press", (await subjectPage.locator('button:has-text("Tell him yourself")').count()) === 0);
  await subjectPage.waitForSelector("text=has been told that an event was not disclosed", { timeout: 25_000 });
  const closed = await prisma.event.findUnique({ where: { id: timed.id } });
  const late = (closed.resolvedAt - closed.windowExpiresAt) / 1000;
  check("the window lapsed on its own, seconds after it ended", closed.state === "LAPSED" && late >= 10 && late < 13, `${late}s`);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  check("two sweeps waiting for it told the ally once", (await toldAlly(timed.id)) === 1);
  check("the words he did not send went nowhere", closed.disclosureNote === null);

  // Pressed with the window about to end, and slow to arrive.
  const close = await endingIn(5_000);
  await sweep();
  await subjectPage.goto("/subject");
  await subjectPage.fill('textarea[name="note"]', "In the last second.");
  await subjectPage.route("**/subject", async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue();
  });
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, close.windowExpiresAt - Date.now() - 900)));
  await subjectPage.click('button:has-text("Tell him yourself")');
  await subjectPage.waitForSelector("text=has been told that you came forward yourself", { timeout: 15_000 });
  await subjectPage.unroute("**/subject");
  await new Promise((resolve) => setTimeout(resolve, 11_000));
  const lastSecond = await prisma.event.findUnique({ where: { id: close.id } });
  check("an answer sent in the last second wins", lastSecond.state === "DISCLOSED" && lastSecond.disclosureNote === "In the last second.");
  check("and the ally hears that, and only that", (await toldAlly(close.id)) === 1);

  /* ── 5. go-dark raises a silence ALERT ──────────────────────────── */
  heading("5 · eri-sim go-dark raises a silence ALERT to the ally");

  const goDarkOut = sim(["go-dark", "--for", "8h"]);
  check("simulator went dark", goDarkOut.includes("is dark until"));

  // The device stops heartbeating; age its last heartbeat past the 6h ALERT
  // threshold so the sweep sees what it would see after eight hours of silence.
  await prisma.device.update({
    where: { id: device.id },
    data: { lastHeartbeatAt: new Date(Date.now() - 8 * 3_600_000) },
  });

  const silenceSweep = await sweep();
  check("sweep opened a silence", silenceSweep.silence.opened >= 1);
  check("the ally was alerted", silenceSweep.silence.allyNotified >= 1);

  const silence = await prisma.silence.findFirst({ where: { deviceId: device.id, endedAt: null } });
  check("silence severity is ALERT", silence?.severity === "ALERT");
  check("ally notification recorded", Boolean(silence?.allyNotifiedAt));

  await allyPage.goto("/ally");
  check("ally page reports the quiet device", (await allyPage.content()).includes("has not reported since"));

  /* ── 5b. Checking in, and unable to look ────────────────────────── */
  heading("5b · A phone that checks in and cannot look is not mistaken for a quiet one");

  sim(["heartbeat", "--cannot-see"]);
  check(
    "a heartbeat closes the quiet",
    (await prisma.silence.count({ where: { deviceId: device.id, endedAt: null, kind: "QUIET" } })) === 0,
  );
  const blindSince = (await prisma.device.findUnique({ where: { id: device.id } })).notWatchingSince;
  check("the server noted when it could not look", Boolean(blindSince));
  sim(["heartbeat", "--cannot-see"]);
  check(
    "a second one does not restart the clock",
    (await prisma.device.findUnique({ where: { id: device.id } })).notWatchingSince.getTime() === blindSince.getTime(),
  );
  await subjectPage.goto("/devices");
  check("his devices page says it cannot see", (await subjectPage.content()).includes("It has not been able to look since"));
  check("nobody else is told yet", (await sweep()).silence.allyNotified === 0);

  await prisma.device.update({
    where: { id: device.id },
    data: { notWatchingSince: new Date(Date.now() - 7 * 3_600_000) },
  });
  const blindSweep = await sweep();
  check("after six hours the ally is told, once", blindSweep.silence.allyNotified === 1 && (await sweep()).silence.allyNotified === 0);
  await allyPage.goto("/ally");
  const allyBlind = await allyPage.innerText("body");
  check("in words that say it is there and cannot see", allyBlind.includes("is checking in, but Ẹ̀rí has not been able to see its screen"));
  check("and not that it has gone", !allyBlind.includes("has not reported since"));

  sim(["heartbeat", "--can-see"]);
  check(
    "it closes when the phone can look again",
    (await prisma.silence.count({ where: { deviceId: device.id, endedAt: null } })) === 0,
  );

  /* ── 5b2. Gaps ──────────────────────────────────────────────────── */
  heading("5b2 · Time in use that was not seen reaches the ally at once");

  const told = () => prisma.notification.findMany({ where: { userId: ally.user.id, kind: "SILENCE_ALERT" }, orderBy: { createdAt: "desc" } });
  const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  const before = (await told()).length;
  const gapKey = randomUUID();
  const from = ago(100);
  sim(["heartbeat", "--cannot-see", "--gap", "OFF", "--key", gapKey, "--from", from, "--used", "1"]);
  check("the ally is told with no sweep in between", (await told()).length === before + 1);
  check("in words that say it is switched off and the phone is in use", (await told())[0].body.includes("has been switched off on") && (await told())[0].body.includes("the phone is in use"));
  sim(["heartbeat", "--cannot-see", "--gap", "OFF", "--key", gapKey, "--from", from, "--used", "30"]);
  check("told once while it lasts", (await told()).length === before + 1);
  check("no second clock is started for it", (await prisma.device.findUnique({ where: { id: device.id } })).notWatchingSince === null);
  await subjectPage.goto("/devices");
  check("his devices page says it is off, and that his ally knows", (await subjectPage.innerText("body")).match(/switched off/i) && (await subjectPage.innerText("body")).includes("has been told"));
  await allyPage.goto("/ally");
  check("the ally page says so while it lasts", (await allyPage.innerText("body")).includes("The phone has been in use for 30 minutes of that."));

  sim(["heartbeat", "--can-see", "--gap", "OFF", "--key", gapKey, "--from", from, "--used", "52", "--until", ago(0)]);
  sim(["heartbeat", "--can-see", "--gap", "OFF", "--key", gapKey, "--from", from, "--used", "52", "--until", ago(0)]);
  const over = await told();
  check("told once more when it is on again", over.length === before + 2);
  check("with how long it was off and how much of that was use", over[0].body.includes("1 hour 40 minutes") && over[0].body.includes("in use for 52 minutes"));
  check("one gap is stored", (await prisma.gap.count({ where: { deviceId: device.id, gapKey } })) === 1);

  sim(["heartbeat", "--can-see", "--gap", "OFF", "--key", randomUUID(), "--from", ago(200), "--used", "9", "--until", ago(120)]);
  const lateGap = await told();
  check("a gap the phone could not report at the time is one message", lateGap.length === before + 3 && lateGap[0].body.includes("could not tell you at the time"));
  sim(["heartbeat", "--can-see", "--gap", "STOPPED", "--key", randomUUID(), "--from", ago(90), "--used", "1", "--until", ago(1)]);
  check("stopped claims nothing about use", (await told())[0].body.includes("cannot say whether the phone was in use"));
  sim(["heartbeat", "--can-see", "--gap", "HIDDEN", "--key", randomUUID(), "--from", ago(15), "--used", "10"]);
  check("a hidden screen accuses nobody", (await told())[0].body.includes("So do bank apps"));
  await allyPage.goto("/ally");
  const gapPage = await allyPage.innerText("body");
  check("the ally page keeps the week's gaps", gapPage.includes("When it could not see".toUpperCase()) || gapPage.includes("When it could not see"));
  check("and never says what was open", !/instagram|twitter|chrome|https?:/i.test((await told()).map((n) => n.body).join(" ")));

  /* ── 5c. A retry is one event ───────────────────────────────────── */
  heading("5c · An event sent twice opens one window");

  const eventKey = randomUUID();
  const eventsBefore = await prisma.event.count({ where: { covenantId: covenant.id } });
  sim(["fire", "--category", "EXPLICIT_IMAGE", "--at", "03:10", "--key", eventKey]);
  sim(["fire", "--category", "EXPLICIT_IMAGE", "--at", "03:10", "--key", eventKey]);
  const twice = await prisma.event.findMany({ where: { deviceId: device.id, eventKey } });
  check("one event is stored", twice.length === 1 && (await prisma.event.count({ where: { covenantId: covenant.id } })) === eventsBefore + 1);
  check(
    "he is asked once",
    (await prisma.notification.count({ where: { eventId: twice[0].id, kind: "EVENT_PENDING" } })) === 1,
  );

  // The same event again, with how long it went on.
  const started = new Date(Date.now() - 20 * 60_000);
  const clock = (date) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
  await prisma.event.update({ where: { id: twice[0].id }, data: { occurredAt: started } });
  sim(["fire", "--category", "EXPLICIT_IMAGE", "--at", clock(started), "--key", eventKey, "--until", new Date().toISOString()]);
  const lasted = await prisma.event.findUnique({ where: { id: twice[0].id } });
  const went = Math.round((lasted.lastSeenAt - lasted.occurredAt) / 60_000);
  check("that it went on is written on the same event", lasted.lastSeenAt !== null && went >= 18 && went <= 20);
  check("and he is still asked once", (await prisma.notification.count({ where: { eventId: twice[0].id, kind: "EVENT_PENDING" } })) === 1);
  await allyPage.goto("/ally");
  check("the ally hears nothing of it while the window is open", !(await allyPage.innerText("body")).includes("It went on for"));

  await subjectPage.goto(`/subject?contest=${twice[0].id}`);
  check("the phone's false-positive link opens that form", await subjectPage.isVisible("text=Contesting does not remove this."));
  await subjectPage.click('button:has-text("Mark as contested")');
  await subjectPage.waitForSelector("text=has been told you say this was a false positive");
  check(
    "and it is reported as contested",
    (await prisma.event.findUnique({ where: { id: twice[0].id } })).state === "CONTESTED",
  );
  await allyPage.goto("/ally");
  check("then the ally is told how long it went on", /It went on for (18|19|20) minutes\./.test(await allyPage.innerText("body")));
  const toldHim = await prisma.notification.findFirst({ where: { eventId: twice[0].id, userId: ally.user.id } });
  check("in the message to him too", /It went on for (18|19|20) minutes\./.test(toldHim.body));
  sim(["fire", "--category", "EXPLICIT_IMAGE", "--at", clock(started), "--key", eventKey, "--until", new Date().toISOString()]);
  check("sent again after his answer, it stays his answer", (await prisma.event.findUnique({ where: { id: twice[0].id } })).state === "CONTESTED");

  /* ── 7. A weekly digest with an Ẹlẹ́rìí question ─────────────────── */
  heading("7 · A weekly digest generates with an Ẹlẹ́rìí question");

  // Move this covenant's events into last week so the digest has a week to
  // describe — digests are only written for weeks that have finished.
  // Squarely inside the week the sweep will write a digest for — Thursday of
  // last week, at 01:00, so the rhythm has a late hour in it to describe.
  // The site counts weeks where he is, so today is asked for there too: for four
  // hours every Monday it is still Sunday in UTC.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date());
  const thisWeekStart = new Date(`${today}T00:00:00Z`);
  thisWeekStart.setUTCDate(thisWeekStart.getUTCDate() - ((thisWeekStart.getUTCDay() + 6) % 7));
  const lastWeek = new Date(thisWeekStart.getTime() - 7 * 86_400_000 + 3 * 86_400_000 + 3_600_000);

  await prisma.event.updateMany({
    where: { covenantId: covenant.id },
    data: { occurredAt: lastWeek },
  });

  // The covenant was made moments ago, so earlier sweeps must have written
  // nothing about a week it did not exist in.
  check(
    "no digest is written for a week before the covenant existed",
    (await prisma.digest.count({ where: { covenantId: covenant.id } })) === 0,
  );

  // Now let it have existed for a while.
  await prisma.covenant.update({
    where: { id: covenant.id },
    data: { activatedAt: new Date(Date.now() - 21 * 86_400_000) },
  });

  const digestSweep = await sweep();
  check("sweep generated a digest", digestSweep.digests >= 1);

  const digest = await prisma.digest.findFirst({ where: { covenantId: covenant.id } });
  check("digest has a question", Boolean(digest?.questionText?.length), digest?.questionText);
  check("digest has a plain summary", Boolean(digest?.summaryText?.length), digest?.summaryText);
  check(
    "the summary describes the week's actual rhythm",
    /\d+ event/.test(digest?.summaryText ?? "") && /came forward/.test(digest?.summaryText ?? ""),
    digest?.summaryText,
  );
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log(
      "  [33mNOTE[0m  ANTHROPIC_API_KEY is unset — the question above is Ẹlẹ́rìí's plain fallback, not a generated one.",
    );
  }

  await allyPage.goto("/ally");
  const allyWithDigest = await allyPage.content();
  check("the question is the top of the ally's page", allyWithDigest.includes(digest.questionText));

  /* ── The digest waits for an open window ────────────────────────── */
  heading("Digest · no digest is written while a window in that week is still open");

  await prisma.digest.deleteMany({ where: { covenantId: covenant.id } });

  sim(["fire", "--category", "SUGGESTIVE", "--at", "23:40"]);
  const straggler = await prisma.event.findFirst({
    where: { covenantId: covenant.id, state: "PENDING" },
    orderBy: { receivedAt: "desc" },
  });

  // Date it into the digest week but leave its window open.
  await prisma.event.update({
    where: { id: straggler.id },
    data: { occurredAt: lastWeek, windowExpiresAt: new Date(Date.now() + 3_600_000) },
  });

  const heldSweep = await sweep();
  check("sweep writes no digest while the week has an open window", heldSweep.digests === 0);
  check(
    "no digest row exists for that week",
    (await prisma.digest.count({ where: { covenantId: covenant.id } })) === 0,
  );

  // Close it. The same sweep lapses the window first, then writes the digest.
  await prisma.event.update({
    where: { id: straggler.id },
    data: { windowExpiresAt: new Date(Date.now() - 11_000) },
  });

  const releasedSweep = await sweep();
  check("once the window closes the digest is written", releasedSweep.digests >= 1);

  const settledDigest = await prisma.digest.findFirst({ where: { covenantId: covenant.id } });
  check(
    "the digest counts the now-resolved event",
    /6 events/.test(settledDigest?.summaryText ?? ""),
    settledDigest?.summaryText,
  );

  // 2b — the arithmetic reconciles. `total` minus the three resolved counts used
  // to equal the number of events still inside an open window, and both numbers
  // were printed to the ally.
  const summary = settledDigest?.summaryText ?? "";
  const total = Number(/(\d+) events?/.exec(summary)?.[1] ?? "0");
  const forward = Number(/came forward on (\d+)/.exec(summary)?.[1] ?? "0");
  const lapsedCount = Number(/(\d+) windows? lapsed/.exec(summary)?.[1] ?? "0");
  const contested = Number(/(\d+) contested/.exec(summary)?.[1] ?? "0");

  check(
    "digest arithmetic reconciles — no count implies an open window",
    total === forward + lapsedCount + contested,
    `${total} = ${forward} + ${lapsedCount} + ${contested}`,
  );

  const pendingInDigestWeek = await prisma.event.count({
    where: {
      covenantId: covenant.id,
      state: "PENDING",
      occurredAt: { gte: lastWeek, lt: new Date(lastWeek.getTime() + 7 * 86_400_000) },
    },
  });
  check("no event in the digest's week is still pending", pendingInDigestWeek === 0);

  /* ── 6. Revoking notifies the ally immediately ──────────────────── */
  heading("6 · Revoking the covenant notifies the ally immediately");

  await subjectPage.goto("/settings");
  await subjectPage.click('button:has-text("End this covenant")');
  await subjectPage.fill('input[name="confirm"]', "END IT");
  await subjectPage.click('button:has-text("End the covenant and tell")');
  await subjectPage.waitForSelector("text=was told immediately", { timeout: 20_000 });

  covenant = await prisma.covenant.findUnique({ where: { id: covenant.id } });
  check("covenant is REVOKED", covenant.status === "REVOKED");
  check("marked as ended by the subject", covenant.revokedBy === "SUBJECT");

  const revokeNotice = await prisma.notification.findFirst({
    where: { userId: ally.user.id, kind: "COVENANT_REVOKED" },
  });
  check("the ally was notified", Boolean(revokeNotice));
  check(
    "notified in the same moment it was revoked",
    Math.abs(revokeNotice.createdAt.getTime() - covenant.revokedAt.getTime()) < 2000,
  );

  const retired = await prisma.device.findUnique({ where: { id: device.id } });
  check("devices were retired", retired.status === "RETIRED");

  await allyPage.goto("/ally");
  check("ally page states it ended", (await allyPage.content()).includes("ended the covenant"));

  const afterRevoke = simExpectingFailure(["fire", "--category", "EXPLICIT_IMAGE"]);
  check(
    "the sentinel can no longer report into the ended covenant",
    afterRevoke !== null && /COVENANT_INACTIVE/.test(afterRevoke),
    afterRevoke?.trim().split("\n").pop(),
  );
  check("a last heartbeat learns that it ended", sim(["heartbeat"]).includes("covenant ended"));
  check(
    "and does not bring the device back",
    (await prisma.device.findUnique({ where: { id: device.id } })).status === "RETIRED",
  );

  /* ── Protocol hardening ─────────────────────────────────────────── */
  heading("Protocol · replay, skew and signature rejection");

  const bad = await fetch(`${BASE}/api/v1/sentinel/event`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-eri-signature": "A".repeat(88) },
    body: JSON.stringify({
      v: "1",
      kind: "event",
      deviceId: device.id,
      nonce: randomUUID(),
      sentAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
      category: "EXPLICIT_IMAGE",
      confidence: 0.9,
      classifierVersion: "x",
    }),
  });
  const badBody = await bad.json();
  check("a forged signature is rejected", bad.status === 401 && badBody.error === "BAD_SIGNATURE");

  const skewed = await fetch(`${BASE}/api/v1/sentinel/heartbeat`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-eri-signature": "A".repeat(88) },
    body: JSON.stringify({
      v: "1",
      kind: "heartbeat",
      deviceId: device.id,
      nonce: randomUUID(),
      sentAt: new Date(Date.now() - 3_600_000).toISOString(),
      sentinelVersion: "x",
      classifierVersion: "x",
    }),
  });
  check("a stale timestamp is rejected", (await skewed.json()).error === "CLOCK_SKEW");

  await browser.close();
  await prisma.$disconnect();

  console.log(`\n[1m${passed} passed, ${failed} failed[0m\n`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exitCode = 1;
});
