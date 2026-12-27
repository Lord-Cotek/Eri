# Decisions

Everything the phase 1 brief left open, and what was decided instead. Recorded
so the divergences are visible on review rather than buried in a diff.

---

## Divergences from the brief

### 1. Acceptance criterion 8 cannot pass as literally written

The criterion is:

```bash
grep -riE "screenshot|imageData|url|pageText" prisma/schema.prisma   # → nothing
```

Run verbatim it returns one line:

```
19:  url      = env("DATABASE_URL")
```

Prisma requires `url` in the `datasource` block; there is no schema without it,
and it cannot hold a column. Rather than game the check by moving the datasource
out of the file, `scripts/privacy-check.sh` strips the `generator` and
`datasource` blocks and applies the criterion to the model definitions — which
is what it was written to protect — then extends it to
`packages/protocol/src`, since a content field would reach the database through
the wire schemas just as easily.

It is wired to `npm run check:privacy`, passes clean, and was verified to fail
when a `pageText String?` column is added to `Event`.

### 2. `public/brand/` is not empty

The brief said to leave `public/brand/` empty with a README, and not to generate
placeholder logos. No placeholders were generated — but the brand kit had
already been delivered into this repository, so it is wired in per its own
`BRAND.md` instructions rather than left on the floor:

- `icons/`, `social/`, `svg/` → `apps/web/public/brand/`
- `favicon.ico`, `site.webmanifest` → `apps/web/public/`
- `web/tokens.css` → merged into `app/globals.css`
- `web/HEAD-SNIPPET.html` → expressed as `metadata` in `app/layout.tsx`
- `react/EriMark.tsx` → `components/ui/EriMark.tsx`

The stray `/public/` at the repo root — where the kit was originally delivered
— has since been removed. `apps/web/public/brand/` is now the only copy of the
served assets, and the brand guide moved to `docs/BRAND.md` rather than being
deleted with it. Everything else in that directory was either already wired in
or is recoverable from git history.

`app/icon.tsx`, `app/apple-icon.tsx` and `app/opengraph-image.tsx` were
**deliberately not created**, per BRAND.md's warning: the App Router gives those
generators precedence over static files, so the delivered assets would silently
never appear.

### 3. Three models the brief did not list

- **`PairingCode`** — `/register` "exchanges a short-lived pairing code for a
  device record", which needs somewhere to keep the codes. Single-use,
  15-minute life, shown once in the browser, never emailed.
- **`SeenNonce`** — replay rejection is required for all four endpoints, not
  just `/event`, so nonces need a home outside the `Event` table.
- **`Notification`** — the brief says the subject is notified and the ally is
  notified, without saying by what. Push belongs with the native sentinels, and
  email alone would make the acceptance criteria unverifiable and the product
  undemonstrable without an SMTP server. Every notification body comes from a
  fixed template in `lib/notify.ts` that interpolates only a category label, a
  clock time and a state.

`Covenant` also gained `inviteToken`, `inviteEmail` and `inviteExpiresAt`,
because `/covenant/accept/[token]` needs a token to exist.

### 4. The grace window runs from receipt, not from `occurredAt`

The brief says `windowExpiresAt = now + grace`. Made explicit: "now" is server
receipt. A device that was offline for six hours would otherwise hand its owner
an already-expired window, and he would be reported for failing to answer a
question nobody had asked him yet.

### 5. Notifications: in-app always, email best-effort, push deferred

The in-app record is written first and is the source of truth; email is
attempted after and its failure is recorded but never fatal. With no
`EMAIL_SERVER` configured the would-be email is logged to the server console, so
the whole covenant is demonstrable locally.

### 6. Server actions rather than REST for the app's own mutations

`/api/v1/sentinel/*` is a real public API and is versioned as one. The app's own
mutations (disclose, contest, sign, revoke, change the grace window) are Next.js
server actions — less surface, no hand-rolled CSRF, and every action re-derives
the acting user from the session rather than trusting a form field.

Two app-facing routes remain, because both are called by client fetch:
`/api/elerii/draft` and `/api/dev/simulator`.

### 7. `/simulator` is blocked in production with a 404, not a 403

A 403 advertises that the route exists. Both the page and
`/api/dev/simulator` return 404 when `NODE_ENV === "production"`. There is no
override env var: an escape hatch on this would eventually be set on a real
deployment.

A consequence worth knowing: a production Vercel deployment has no `/simulator`
page. Demo from a preview deployment, or use the CLI, which works against any
host via `ERI_BASE_URL`.

The browser simulator's device keys were first held in module memory. That is
not durable enough — Next re-evaluates route modules on recompilation, and a
device registered before a reload lost its key mid-demo. They now go to
`.eri-sim/`, the same store `eri-sim` uses, which also means a device registered
in the browser can be continued from the CLI with
`eri-sim run --device web-<id>`.

### 8. A dev sign-in fallback

Without SMTP, NextAuth's email provider cannot sign anyone in, which would make
the app unrunnable locally. When `EMAIL_SERVER` is unset **and**
`NODE_ENV !== "production"`, the sign-in link is printed to the server console
instead. Guarded on both conditions so a production deploy that has lost its
mail config fails loudly rather than printing sign-in links into a log
aggregator.

### 9. Ẹlẹ́rìí degrades rather than fails

Every one of the three jobs has a plain, non-generated fallback that is usable
as written — not a placeholder. Without `ANTHROPIC_API_KEY`, or when the API
errors, the covenant carries on. Ẹlẹ́rìí is an assistant to it, never a
dependency of it.

`plainWeekSummary()` is deliberately not generated at all: the digest's factual
half is arithmetic and should not wait on a language model.

### 10. The crisis tripwire is code, not instruction

The system prompt tells Ẹlẹ́rìí to stop on any sign of despair or self-harm.
Instruction is not a mechanism, so `lib/elerii/safety.ts` pattern-matches the
subject's own text **before** the request is sent, short-circuits, and returns a
fixed response that cannot drift or be argued past. It over-triggers on purpose.

### 11. Model choice

`claude-sonnet-5` for drafting a disclosure — the one place the output stands in
for a man's voice. `claude-haiku-4-5` for the weekly question and pattern notes,
which are short and frequent. Nothing here is hard enough to want Opus. Both are
overridable by env var.

### 12. Raw Ed25519 keys on the wire, not DER

32-byte public keys and 64-byte signatures, base64. That is what CryptoKit and
Tink produce natively, so the Swift and Kotlin work does not have to learn DER.
Node needs DER, so the server wraps and unwraps in one file.

### 13. Canonical JSON is defined, not assumed

`JSON.stringify` does not guarantee key order across implementations, so
`packages/protocol/src/canonical.ts` defines it: sorted keys, no whitespace,
shortest round-tripping numbers. The signature covers the whole envelope
**including `kind`**, so a signature captured at one endpoint cannot be replayed
at another. Documented with a worked example in `docs/PROTOCOL.md`.

### 14. Monorepo tooling

npm workspaces. `@eri/protocol` and `@eri/simulator` compile with `tsc` to
`dist/` (NodeNext, ESM); the web app consumes the built package rather than the
source, so there is one consumption path and no `transpilePackages` divergence
between the simulator and Next.

`npm run build` at the root builds protocol → simulator → web in order, and
typechecks all three.

### 15. Two product gaps found by the acceptance run and fixed

Both were the same class of bug — a confirmation rendered from client state that
gets unmounted the moment the server revalidates:

- After disclosing, the event stops being pending, so `PendingEventCard`
  unmounted and the subject saw **no confirmation that his ally had been told**.
  Now derived from the server (`justResolvedEvent`) so it survives a reload.
- After revoking, the covenant left `subjectCovenant()`, so `/settings` showed
  "you are not in a covenant" with no confirmation that the ally was notified —
  the one condition he agreed to. Now shown via `endedCovenant()`.

### 16. Hardening after the first review

Four changes made after the phase-1 build, each closing a gap rather than
adding a feature.

**`weekRhythm()` counts resolved events only, and `generateDigest` refuses to
run on an unsettled week.** The digest is written for the ally, so it must not
be built from anything the ally may not see. Previously a PENDING event was
counted, which meant a digest could reach him saying "2 events, he came forward
on 1" while the second window was still open and the man still had his chance to
speak — the one thing the grace window exists to prevent. `weekRhythm` now
filters on `RESOLVED_STATES` in the query, and `weekHasOpenWindow()` makes the
generator wait. Waiting costs nothing: the sweep runs every ten minutes and
picks the week up as soon as the last window closes.

**`Device.covenantId` is bound at registration and matched on thereafter.**
`authenticateDevice` used to re-derive the covenant from `subjectId`, taking the
most recent ACTIVE or REVOKED one. A man who ended one covenant and started
another would have had his old device silently adopted by the new one, and its
events reported to an ally who never agreed to receive them. The covenant is now
recorded on the device inside the registration transaction and looked up by id.
The same fix was applied to the silence sweep, and revocation now retires
devices by `covenantId` rather than `subjectId`, so ending one covenant cannot
retire another's devices.

**The crisis line is required, with no default.** It used to fall back to UK
Samaritans. That was worse than no fallback: a deployment serving another
country would have silently told a man in trouble to call a line that cannot
help him, and nothing would have looked wrong. `CRISIS_LINE_NAME` and
`CRISIS_LINE_CONTACT` are now required in every environment — development, build
and runtime — and `lib/env.ts` throws without them. Other production
requirements (`DATABASE_URL`, `NEXTAUTH_SECRET`, `CRON_SECRET`, `EMAIL_SERVER`
and the two URLs) are checked when a production server starts, but not during
`next build`, since a build machine legitimately has no database or SMTP.

**The stray `/public/` at the repo root is gone.** See § 2.

### 17. Vercel applies migrations; nothing is run by hand

The schema is now under `prisma/migrations/`, and `apps/web`'s build script is:

```
npm run build --workspace @eri/protocol --prefix ../..
prisma generate
prisma migrate deploy
next build
```

`migrate deploy` is the production-safe command — it applies what is committed,
never generates, never prompts, never resets. A failed migration fails the build
and the previous deployment stays live.

The protocol package is rebuilt in the build step rather than relied on from the
root `postinstall`, because Vercel's install cache can skip `postinstall` on a
warm build.

The root `npm run build` calls `build:local` for the web app, which omits
`migrate deploy` — the local and CI path typechecks without touching a database.

Vercel's Root Directory must be `apps/web`, so `vercel.json` moved there; Vercel
reads it relative to the Root Directory. Full walkthrough in `docs/DEPLOY.md`.

### 18. Mail: Resend over HTTPS, SMTP as the fallback

Sign-in is a magic link, so mail is not optional — without a transport nobody
can sign in at all.

`lib/mailer.ts` is now the single place that decides how a message leaves:
`RESEND_API_KEY` first (one HTTPS request, which suits a serverless function
better than holding an SMTP socket open across a cold start), then
`EMAIL_SERVER` over nodemailer, then — in development only — the server
console. `lib/env.ts` requires one of the first two in production, and either
satisfies it.

NextAuth's `sendVerificationRequest` is overridden so the sign-in link goes
through the same transport as everything else, rather than nodemailer
separately. It throws when the send fails, so the "check your inbox" page is
never shown for a message that was not sent.

Sent with `fetch` rather than the Resend SDK: it is one POST, and a transport
this small does not justify a dependency whose major versions we would then
have to track.

### 19. Empty is not unset

A variable added in the Vercel UI and left blank arrives as `""`, which is not
nullish — so `process.env.X ?? default` yielded `""` and the default never
applied. Three consequences, found by reading a real project's variable list:

- `NEXT_PUBLIC_SITE_URL=""` put an empty string into `new URL()` in the root
  layout, which **throws** — the whole site would have 500'd.
- `ANTHROPIC_MODEL_DRAFTING=""` sent an empty model name to the API. Every
  Ẹlẹ́rìí call would have failed into the plain fallback, silently.
- `EMAIL_FROM=""` would have been rejected by the provider.

`blank()` in `lib/env.ts` trims and treats empty as undefined, and every
fallback now reads through it. `siteUrl()` is a single definition, because
invite links, OG metadata, robots and the sitemap must agree — an invitation
built against the wrong origin is one a man cannot accept.

The literal `process.env.NEXT_PUBLIC_SITE_URL` reference is kept inside
`siteUrl()`: Next only inlines `NEXT_PUBLIC_*` where it appears literally.

### 20. The connection string is resolved, not assumed

The first Vercel deploy failed at `prisma migrate deploy` with *"Environment
variable not found: DATABASE_URL"* — after `prisma generate` had just succeeded,
because generate does not need the URL resolved and deploy does.

Two things commonly cause it, and both are outside the repo's control:

- The Neon integration names its variables after the **store**, not the app:
  `eri_DATABASE_URL`, `eri_POSTGRES_PRISMA_URL`. A plain `DATABASE_URL` may not
  exist at all.
- Vercel **withholds variables marked Sensitive from the build step**. They are
  available at runtime only, so a Sensitive `DATABASE_URL` is invisible to a
  migration.

Rather than tell the operator to go find the right toggle, `lib/database-url.mjs`
resolves the string from a list of names — and matches any variable *ending* in
one of them, which is what makes an integration prefix work with no
configuration. It reports which name it used.

`lib/prisma.ts` reads the same resolver and passes the URL to `PrismaClient`
explicitly rather than leaving it to `env("DATABASE_URL")` in the schema. One
resolver, so the thing that migrates the database and the thing that queries it
cannot end up pointed at different databases.

Migrations prefer a **direct** connection (`DIRECT_URL`, `*_DATABASE_URL_UNPOOLED`,
`*_POSTGRES_URL_NON_POOLING`) and fall back to pooled; DDL and advisory locks do
not survive a transaction-mode pooler reliably. Runtime prefers pooled.

Plain JavaScript with JSDoc types, not TypeScript: the build script runs before
anything is compiled and must import it directly, and one file beats two that
drift.

### 21. Preview deployments do not migrate

Migrating from the build introduced a hazard worth naming: a branch carrying a
new migration would apply it the moment somebody opened its preview — to
production's data, if preview and production share a database.

A Vercel build only ever sees its own environment's variables, so a preview
**cannot** determine whether its database is production's. My first attempt
compared the migration URL against the runtime URL, which is nonsense — those
are the direct and pooled strings for the same database, so the guard fired on
every preview and no preview could ever migrate its own branch database.

The rule is now explicit rather than inferred: production migrates, preview does
not unless `ERI_ALLOW_PREVIEW_MIGRATE=1`, and anything not on Vercel migrates.
The cost is that a preview of a schema change runs against the old schema and
may error. That is the right way round — a broken preview is recoverable, a
migrated production database is not.

`scripts/migrate.mjs` also loads `.env` itself, since wrapping the Prisma CLI
lost the automatic loading it used to do. Real environment variables win.

### 22. The invitation was never sent to anyone without an account

`sendInvite` looked the invited address up as a `User` and returned early when
it found nothing:

```ts
const user = await prisma.user.findUnique({ where: { email: covenant.inviteEmail } });
if (!user) return; // He is invited by link; there is nobody to notify in-app yet.
```

The comment was true and the code was wrong. An ally who has never heard of Ẹ̀rí
is the **normal** case for a first invitation — being invited is how most men
will encounter it — so that branch was the one that mattered, and it sent
nothing at all. The subject was left looking at a waiting page with no way to
tell that nothing had happened.

Two paths now. An existing user gets `notify`, which writes an in-app record and
emails him. Everyone else is emailed directly; there is no user to attach a
record to, and the link asks him to sign in, which creates the account.

Three things follow from it:

- **`Covenant.inviteSentAt`** records when a transport actually accepted the
  message. `notify` and `sendInvite` return whether it was delivered rather than
  `void`, so this is a fact rather than an assumption.
- **The waiting page says who was invited and whether it sent.** Waiting on an
  invitation is the one moment in this product where a man is waiting on
  something he cannot see, and silence there is ambiguous between "not yet" and
  "never arrived". It now says which, shows the address, and offers the link.
- **`resendInvite`** re-sends on the same token, so an invitation already in
  somebody's inbox keeps working — a second email that invalidated the first
  would be a trap for the man who finally gets round to opening the older one.
  An expired invitation is extended rather than refused.

The invitation copy was also rewritten. It was addressed to someone who already
knew what Ẹ̀rí was; it now says what being an ally means, that he will never be
shown what the subject saw, that he may decline, and that the link will sign him
in without needing an account first.

## Phase 2 groundwork

### 23. The UAE support line does not answer at 01:14

The handoff asked for the crisis resources to be set for the UAE. The national
line is the **Mental Support Line, 800 HOPE (800 4673)**, run by MOHAP and the
National Programme for Happiness and Wellbeing, in Arabic and English — and it
is open **8am to 8pm**, not around the clock.

Ẹ̀rí's own canonical example is an event at 01:14. Shipping a daytime-only
number as the crisis contact would have been a quiet way of offering nothing at
exactly the hour this product exists to be useful at.

So there are two numbers now, and both are required: `CRISIS_LINE_CONTACT` for
the counselling line, with optional `CRISIS_LINE_HOURS` so nobody dials a closed
line, and `CRISIS_EMERGENCY_CONTACT` for a number that always answers (999 / 998
in the UAE). `lib/env.ts` refuses to boot without either, in every environment.

Sources: the number and its hours were verified against
[u.ae](https://u.ae/en/information-and-services/health-and-fitness/handling-the-covid-19-outbreak/maintaining-mental-health-in-times-of-covid19)
and [Khaleej Times](https://www.khaleejtimes.com/lifestyle/mental-health/mental-health-hotlines-in-uae-residents-can-call-text-these-numbers-in-times-of-need).
Nobody has dialled it from a UAE number to confirm — that is on the
prerequisites list.

### 24. Silence thresholds are per-platform

iOS cannot hold a 15-minute heartbeat. `BGAppRefreshTask` is best-effort and the
system decides when it runs; an idle phone overnight may not run one for hours.
Holding an iPhone to Android's six-hour ALERT would fire on a device behaving
exactly as Apple intends — and an ally who learns to ignore silence alerts is an
ally who ignores the one that matters.

`SILENCE_THRESHOLDS` in `packages/protocol` gives iOS 4 hours to WARNING and 18
to ALERT, against Android's 1 and 6. It lives in the protocol rather than the
server so the sweep, the devices page and the sentinels all quote the same
numbers.

### 25. A quiet iPhone timeline means something different

iOS v1 is Tier A — a content filter and Screen Time shields. A filter sees flow
metadata, never pixels, so **every event an iPhone can produce is
`BLOCKED_ATTEMPT`**, and material reached by a route the filter does not cover
produces no event at all.

An ally reading an empty week has to know which kind of empty he is looking at.
`PLATFORM_CAPABILITIES` carries the caveat in the protocol — not in a web
template — because it changes what the data *means*, and it is surfaced on both
the devices page and the ally's timeline:

> On iPhone, Ẹ̀rí reports attempts it blocked — not everything that happened.
> Apple gives no app sight of another app's screen. A quiet iPhone timeline is
> not evidence that a week went well.

The ally's guidance copy gained a matching line. Letting a man infer "quiet week,
good week" from a platform limitation would be the most damaging thing this
product could do silently.

### 26. Device attestation is a documented TODO

App Attest and Play Integrity are the right answer to a stolen device key: a
signature proves possession of the key, not that the key still lives on the
phone it was minted on. Both cost real integration work and neither is free at
scale.

Not in v1, and named here rather than left implicit. The mitigation meanwhile is
that a stolen key can only *manufacture* events about a man, not read anything —
the database holds nothing worth stealing, by design.

### 27. The privacy policy is written from the schema

`/privacy` is public, indexable, needs no account, and is in the sitemap —
because a store reviewer should not have to be told where it is, and neither
should a man deciding whether to install this at all.

Every claim in `content/privacy-policy.md` is checkable against
`prisma/schema.prisma`, `packages/protocol/src/schemas.ts` and
`docs/PRIVACY-INVARIANTS.md`. It was written from those rather than from a
template, which is why it can list what is collected field by field and put the
longer list — what is *never* collected — first.

Two disclosures worth calling out, because a template would have missed both:

- **Ẹlẹ́rìí receives the subject's own typed words** when he asks for a draft, so
  the draft sounds like him. That is real personal data going to a third party
  and the policy says so plainly, along with the fact that the covenant works
  identically if he never presses that button.
- **Events are never deleted.** The policy states it rather than hiding behind a
  generic retention clause: the honesty of the record is the product, and a
  record that could be quietly edited would not be worth having.

Marked `<!-- REVIEW: legal -->` like the covenant terms. Two facts the build
cannot know are flagged in the file and in the prerequisites: the registered
legal entity and its address, and whether `support@cotek.live` actually receives
mail.

Account deletion is described honestly as a manual process, because that is what
it currently is. Google Play requires a deletion *URL* for apps with accounts,
so a self-serve route is likely needed before submission — recorded in the
prerequisites rather than half-built.

### 28. Three bugs in the Markdown renderer, found by using it

The renderer written for the covenant terms had never met a document with
links. Rendering the policy surfaced three faults, all fixed:

- `**[Vercel](https://…)**` rendered as literal markup, because bold was matched
  first and its contents were not re-parsed. Inline parsing is recursive now.
- A wrapped list item closed the list and became a paragraph glued to the text
  above it. Indented continuation lines now join the item they belong to.
- `*italic*` was not supported at all and rendered with its asterisks showing.

Links are built as elements with an allowlisted scheme — http(s), mailto, or a
site-relative path — and anything else renders as plain text. A legal document
is the last place to introduce a `dangerouslySetInnerHTML`.

The covenant terms render through the same component and were re-checked.

---

## Finishing the web app — December 2026

### 29. Times are his, not the server's

The server runs in UTC and every time was formatted there, so something flagged
at 01:14 in Dubai was reported to both men as 21:14 the evening before. The
hours Ẹlẹ́rìí is given were wrong by the same four hours, which matters when the
question he writes is about late nights.

`User.timeZone` now holds the zone his browser reports, `lib/time.ts` takes a
zone on every call with no default to forget, and the ally's page and emails use
the **subject's** zone. Until his browser has reported one, the default is
`ERI_DEFAULT_TIME_ZONE`, or Asia/Dubai.

A week also turns over at midnight where he is. `Digest.weekStart` is still
stored as midnight UTC of the Monday, now read as a label for that date rather
than an instant, so digests already written keep their keys.

### 30. A new covenant does not claim a past

A man who signed this morning was shown "180 days of honest disclosure", and his
ally was sent a digest for the week before the covenant existed. The count now
starts on the day it became active, and no digest is written for a week it did
not exist in. Hours of silence are counted within the covenant and within the
week, where they used to include other covenants and whole gaps that ran past
the end of it.

### 31. Every open window is shown

Only the newest was. A second event hid the first, whose window then ran out
unseen and was reported as undisclosed.

### 32. Retiring a device is told to the ally

A retired device is not expected to report, so it raises no silence. That made
retiring the last one a way to go dark with nobody told. The ally is now told at
once, the button says so before it is pressed, and his page says plainly when no
device is registered.

### 33. The crisis tripwire warns, and then lets him speak

It used to stop the disclosure outright. The window then lapsed behind the
warning, so a man who told his friend he could not go on was reported to that
friend as having said nothing. He is still shown who to call before anything
else happens. He can then send his ally exactly what he wrote.

The same change fixed a worse fault: when the tripwire fired on a request for a
draft, the fixed crisis message was written **into his note**, where the next
button would have sent it to his ally as his own words.

### 34. Nothing reaches the ally after the covenant ends

An event whose window was still open when the covenant ended used to be reported
when it ran out, after both men had been told in writing that no further events
would be. It is now closed without a report. Ending the covenant is itself
reported at once, so this is not a quiet way out.

### 35. An unanswered invitation can be withdrawn

A mistyped address was a dead end: the covenant stayed PENDING, and a man with
one open cannot start another.

### 36. An ally may stand with more than one man

The schema always allowed it and the pages read only the newest covenant, so
signing a second hid the first. The ally's page lists them.

### 37. Rate limits

Counted in Postgres, because serverless instances share no memory. The key is an
HMAC, so the table holds no address, email or id. It fails open: a limiter that
dropped a man's event because it could not count would be worse than none.
Limits are in `lib/rate-limit.ts` and, for sentinels, in `docs/PROTOCOL.md` § 6.

Sign-in links, invitations, drafts and pairing codes are limited as well as the
sentinel endpoints. Without that, anybody could fill a stranger's inbox with
sign-in links from an app he may not want named there.

### 38. Email is sent after the transaction, not inside it

An email inside a transaction holds it open while a mail server answers. Past
five seconds the database rolls back, and a man has been emailed that a covenant
ended which has not. Records are written in the transaction with the change they
report; emails go once it has committed.

### 39. Next.js 15, React 19

Next.js 14 has published vulnerabilities with no fix on that line, including one
that lets anybody exhaust a server that uses server actions, which this one
does. 15.5 is the oldest line still patched. zod and nodemailer moved for the
same reason. `next-auth` still asks for nodemailer 7; it is overridden, which is
safe because `sendVerificationRequest` is replaced and its own mail code never
runs.

### 40. Room for the model to think

`max_tokens` was 200 and 400. Current models reason before they write and the
reasoning counts, so a call could spend it all and return no text, which looked
like Ẹlẹ́rìí being unreachable. The ceiling is 4000, and an answer that was cut
off is discarded rather than handed to a man to send.

### 41. Deleting an account

Self-serve at `/delete-account`, **only where nobody else is involved**: a man
who was never in a covenant both men signed can delete everything himself. For
anyone else the page says what will be deleted and who to write to.

What should happen to a shared record is Temi's decision:

1. **End it, tell him, delete everything (recommended).** Any open covenant ends
   and the other man is told at once, as it already works. Then the man's
   account, devices, events and notes go, along with the copies of them in the
   other man's notifications. The other man keeps his account and sees that the
   covenant ended. This is what the privacy policy already promises, and it is
   the plainest fit with both stores' rules.
2. **Keep an unnamed record for the ally.** Name, email and notes go; the times
   and outcomes stay. The history survives, but it is still his data and there
   is only one man it could be about.
3. **Wait seven days.** As the first, but the other man is told on the day it is
   asked for and it can be undone for a week. Kinder to a bad night, slower for
   a man who means it.

When the one leaving is the ally, the record is the subject's and stays with
him; only the ally's name, email and account go.

---

### 42. What the click-through on 27 December found

Every page, button and form was tried in a browser as both men, at 390 and 1440
pixels wide. What it changed, and the rule behind each:

- **The crisis check reads curly apostrophes.** Phones type `’`, and every
  pattern with an apostrophe in it missed. The text is normalised first.
- **A form keeps what he typed.** React empties a form when its action finishes,
  even when it came back with a complaint. `lib/forms.ts` submits without that.
- **A covenant that ended says so**, and who ended it, instead of "not yet".
- **The Devices page says what there is to install.** It used to show a terminal
  command to everybody. Change the sentence when an app reaches a store.
- **Not found and failure have pages of their own.**
- **The tone marks in the app's name sit over the letter.** Plex Mono cannot
  place them, so four characters come from JetBrains Mono (OFL, in `app/fonts`).

## The first Android app — December 2026

### 43. It looks at the screen, through Android's own capture

*Reversed by § 50, after one evening on a real phone.*

Reading the screen through an accessibility service would survive a lock and a
restart. It is also what spyware does, Play forbids it for this, and it can read
words. Screen capture asks him in plain words, shows its own mark, and gives
pixels only. The price is that Android takes it back, on newer versions at every
lock, and he has to allow it again. We chose the price.

### 44. A phone that cannot look says so

*The six hours are replaced by § 51 for app 0.3.0 and newer.*

Because of § 43, a phone can check in all week and have seen nothing. The
heartbeat carries `watching`, and after six hours the ally is told, in words that
do not accuse: he may not have got to it, or he may have chosen not to. The phone
says it only after three minutes of use without sight, added up, so that a glance
at the time is not reported.

### 45. Two models that must agree

One small public model raised about ten times the false alarms of the two
together. A man who is wrongly flagged in front of his ally stops trusting it, so
the app would rather miss than accuse: the average of both must reach 0.7, twice
within twelve seconds. What it misses has not been measured, because that would
take explicit pictures. The figures are in `apps/android-sentinel/README.md`.

### 46. He answers on the website

The prompt on the phone opens `/subject`. The window lives on the server, so there
is one clock, one set of words and one place where an answer is given. The phone
holds no account and cannot answer for him. `/subject?contest=<id>` opens the
false-positive form.

### 47. One event, however often it is sent

`eventKey` is made once on the phone and repeated on each retry. The server
answers with the first event.

### 48. Hand-built, without Google's tools

`apps/android-sentinel/build.sh` uses Ubuntu's packages and Maven Central, because
Google's download site could not be reached from the machine it was built on. Play
wants a bundle, which needs Android Studio or its command-line tools. The sources
are ordinary Kotlin and open there.

## Reports on time — December 2026

### 49. The sweep stays for a window that is about to end

The sweep comes every ten minutes, so an ally was told up to ten minutes late.
On the first real evening a window ended at 22:05:31 and his email went at
22:10:43. To both men it looked broken.

After its jobs, each sweep now looks for a window that ends before the next one,
sleeps until then, and lapses it (`lapseOnTime`). No window is shorter than ten
minutes, so a sweep always runs while each one is open. It works for a window of
any length, and there is nothing to chain or to keep alive.

- **The database is left alone while it waits.** Neon goes to sleep as usual.
  Sweeping every minute would have kept it awake all day. The connection may be
  gone when the wait ends, so the first question is asked again if it fails.
- **What it costs** is the memory of one waiting function, for at most eleven
  minutes: about a third of a cent for a window at the December 2026 prices, and
  nothing when no window is open. No new service was added. Vercel Queues would
  fit too, but it was in beta.
- **If the wait is cut short**, the next sweep lapses the window, as before.
- **One report.** Every path claims the event with the same guarded update, so
  two sweeps waiting for one window report it once.
- **His answer outranks the clock.** Reporting on the second would beat words he
  sent in the last one. An answer counts if it reaches the server within five
  seconds of the end, and the window lapses ten seconds after it
  (`ANSWER_ARRIVAL_MS`, `LAPSE_AFTER_MS`).

At 00:00 his page used to keep his words in the box over a dead button, and still
said that nothing had been sent. The form now goes. The page says that the time
ran out, that his ally is being told, then that he has been, and that what he
wrote was not sent. The countdown follows the server's clock, not his phone's.

## Allowed once, and never quietly off — December 2026

### 50. It looks through the accessibility permission, and § 43 is reversed

Screen capture was chosen because it asks in plain words, shows its own mark and
Play allows it. One evening on a real phone showed what it costs. Android ended it
at every lock, hid the words of his notifications while it ran, and showed a
recording mark all day. And it left the easy way out open: a man could leave it off
after a lock, do what he liked, and allow it again. In his words, "a sinner would
leave it off and relax in sin and turn it on when done".

With the accessibility permission he allows it once. It stays through locks and
restarts, takes one picture at a time, covers nothing and shows no recording mark.
So being off is something he does, not something Android did, and it can be told.

What § 43 said against it is still true, and this is how each part is met:

- **It is what spyware uses.** So it is never hidden, it says what it is for before
  Android's page is opened, and he has to agree there. That is also what Play asks.
- **It can read words, follow typing and press buttons.** `res/xml/look.xml` asks
  Android for pictures and for nothing else: no window content, no events, no
  gestures, no keys. Android then refuses the rest, whatever the code says.
  `scripts/privacy-check.sh` fails if a line is added there, or if the code names
  any of those things.
- **Play may refuse it.** It reviews every use by an app that is not an aid for
  disabled people, and wants a declaration and a video. That risk is open. The app is
  installed by hand for now, and then Android 13 and newer want one more step from
  him, "Allow restricted settings".
- **Some bank apps will not open while any app has the permission.** He is told
  before he agrees, and so is his ally when it is off.

Android 11 or newer, because older ones cannot take the picture this way.

### 51. A gap is counted in use, and told at once

§ 44 waited six hours, because Android itself was the usual cause. It no longer is.
The phone keeps account (`Gaps.kt`): seconds in use, unlocked, that it did not see.
A night, a locked phone, a restart and a phone that is switched off add nothing, so
none of them can accuse him.

| What happened | Said after | What the ally reads |
|---|---|---|
| Switched off in the settings | half a minute of use | off since when, then how long and how much of it in use |
| The app was stopped in the settings | when he next opens it | from when to when. It cannot say whether the phone was in use |
| On, but Android gives no picture | three minutes of use | most likely a fault, not his doing |
| The app on the screen hides itself | ten minutes in one sitting | how long, and that bank apps do it too |

He is told first, by a notification, the moment it is off. The ally is told when it
begins and again when it is over. Without a connection the phone keeps the account
and sends it later, and the message says that it is late.

What it cannot say: a stopped app says nothing until it is opened, and a removed one
never does. Then only § 5's silence speaks, after six hours. A second phone, and a
phone started in safe mode, are the same.

### 52. One event while it goes on, a new one after his answer

An event used to cover everything until its window ran out, so a man who told his
ally at once could go on for the rest of it with nothing noted. Now:

- **He goes on:** still one question, and the event is sent again with `lastSeenAt`.
  The ally reads how long it went on.
- **Two minutes without any of it:** the next is a new event.
- **He has answered, or his window has run out:** the next is a new event.

Two mercies. The picture that is still on the page when he comes back from answering
is not a new event until he has stayed two minutes more. And a picture that he called
a false positive is not flagged again. Both compare the screen as 16 by 32 greys, in
memory (`Again.kt`).

### 53. The weekly question names a day only if something happened on it

The first question written for a real covenant asked about "the one on the 21st".
All three events were on the 27th. The model was told only when the week began, and
took that for the day of an event. An ally reads the question as fact, so:

- It is told the days that had events, with their hours, and not when the week began.
- What it writes is checked (`lib/elerii/days.ts`): every weekday, date or month it
  names must belong to one event's day, and "last night" never does. If not, it is
  asked once more, and after that the plain question is used, which names no day.

The check would rather refuse a good question than pass a wrong one. `npm run
check:days` holds the sentences it was tried on. Questions already written stay.

---

## Things left open on purpose

- **`content/covenant-terms.md` is marked `<!-- REVIEW: legal -->`.** It is a
  plain-English description of what the software actually does, written by the
  build and not reviewed by a lawyer. No legal boilerplate was invented. Bump
  `TERMS_VERSION` in `lib/covenant.ts` when the wording changes; the version
  each man signed is recorded and a later revision is never applied
  retroactively.
- **Crisis resources are env-configured** and have no default. Set them for the
  region the product is offered in.
- **One ally per covenant**, and one open covenant per subject. Multi-ally was
  out of scope; the schema does not preclude it later.
- **Digests are generated for the *previous* week**, not the current one. A
  digest for a week still in progress is a partial account and an ally would
  read it as the whole one.

---

## Acceptance

`scripts/acceptance.mjs` walks all nine criteria against a running server. It
drives the real UI in a browser and the real `eri-sim` CLI; Prisma is used only
to create the two accounts (which would otherwise need an SMTP round trip) and
to read state back for assertions.

```bash
npm run build
npm run db:push
npm run start --workspace @eri/web        # in one shell
npm run acceptance                        # in another
```

Last run: **104 passed, 0 failed** on 27 December 2026, against a database built by
`prisma migrate deploy` from empty.

| # | Criterion | Result |
|---|---|---|
| 1 | Two accounts form a covenant, both signing terms | pass |
| 2 | `eri-sim fire` → PENDING, subject notified, **ally's dashboard shows nothing at all** | pass |
| 3 | Disclosing inside the window shows the ally "he told me himself" with his note | pass |
| 4 | A lapsed window is reported automatically, with no content | pass |
| 4b | It is reported when the time is up, once, and a last-second answer still wins | pass |
| 5 | `eri-sim go-dark --for 8h` raises a silence ALERT to the ally | pass |
| 6 | Revoking notifies the ally immediately | pass |
| 7 | A weekly digest generates with an Ẹlẹ́rìí question | pass (see below) |
| 8 | Privacy grep returns nothing | pass, with the amendment above |
| 9 | `npm run build` typechecks clean | pass |
| 2b | Digest arithmetic reconciles; no count implies an open window | pass |

Criterion 2 is asserted four ways: the ally has no notification row, his page
contains no timeline entry, the HTML does not contain the event id, the category
or the occurrence time, and no text he can read matches
`/pending|flagged|window|awaiting/i`.

**Criterion 7 caveat.** The run above had no `ANTHROPIC_API_KEY` set, so the
question came from Ẹlẹ́rìí's plain fallback path rather than from the model. The
fallback is real product behaviour and it responded correctly to the week's
rhythm — a lapsed window produced *"There was a window you let pass — what was
happening in the half hour before it?"*. The generated path runs in production,
where the weekly question has come from the model since August 2026.

Beyond the criteria, the run also asserts that a forged signature is rejected
with `BAD_SIGNATURE`, a stale timestamp with `CLOCK_SKEW`, that no digest is
written while a window in that week is still open (and that one appears as soon
as it closes), and that a sentinel cannot report into a covenant that has ended.
