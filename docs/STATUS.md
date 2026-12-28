# Where Ẹ̀rí stands

Checked against the code on 27 December 2026. This is the short account;
`docs/DECISIONS.md` says why.

## Built — the web app

- Sign-in by emailed link. No passwords.
- The covenant: invite, resend, withdraw, sign, decline, end, step down.
- The window in which he tells his ally himself, contests, or lets it lapse.
- Drafting help, the weekly question and the pattern note from Ẹlẹ́rìí, each with
  a plain version that works without the AI service.
- Devices: pairing, checking in, going quiet, retiring.
- The ally's page: one question, the timeline, quiet devices.
- The sweep that closes windows, reports silence and writes weekly digests. It
  stays for a window about to end, so the ally hears within seconds of the time
  running out.
- Public pages: privacy, terms, deleting an account.
- Rate limits on devices, sign-in links, invitations, drafts and pairing codes.
- A simulated phone, so all of it can be tried before a real one exists.

## Pending — the web app

- **Deleting an account another man shared.** Done by hand until the choice in
  `docs/DECISIONS.md` § 41 is made. Both stores require it before a phone app is
  submitted.
- **Legal review** of the covenant terms and the privacy policy, and the
  registered company name in the policy.
- **The terms version 2026-12-28.2** adds the accessibility permission and what the
  ally is told about gaps. A covenant signed before it stays on the wording it was
  signed on, so the two men in it should read the new one, or end it and sign
  again. An iPhone app that blocks would need another revision.

## Built — the first Android app

`apps/android-sentinel`, version 0.3.0. Installed by hand, not on Google Play. It
pairs, checks in, looks at the screen, asks him first, and says how long it went on
and when it could not see. Its README says how it was tested and what only a real phone can show.

- **The server side** went live with it on 27 December 2026: one additive
  migration, `20261227120000_android_watching`, so the site can tell "checking
  in, cannot see" from a good week.
- **For 0.3.0** the site needs a second additive migration,
  `20261228090000_gaps` and `20261228090100_event_went_on`. Until it is live the app
  works, and the site ignores what it says about gaps and lengths: an ally hears that
  it is off after six hours, as before.
- **Not done:** Google Play, in-app account deletion, a longer trial on a phone
  he really uses, and any measurement of what it misses.

## Not started — iPhone

`apps/ios-sentinel` holds a README.

## What changed in the store rules

The August plan does not survive a reading of the current rules. Sources were
read on 27 December 2026.

### iPhone: the filter in the plan is not available to our users

`docs/ERI-PHASE-2-HANDOFF.md` § 2 builds on `NEFilterDataProvider`. Apple's
[TN3134](https://developer.apple.com/documentation/technotes/tn3134-network-extension-provider-deployment)
limits it on iPhone to supervised devices, managed devices, and a **child's**
device through Screen Time. An adult's own phone is none of these, and Apple's
engineers say on the
[developer forums](https://developer.apple.com/forums/thread/775112) that this is
deliberate.

iOS 26 added a URL filter that does work on an ordinary phone. It needs our own
lookup server and an approval from Apple, and Apple's engineers say there is
[no supported way](https://developer.apple.com/forums/thread/842671) for the app
to learn that something was blocked. So it can block, and it cannot report.

What looks possible on iPhone, to be proved with a prototype first:

- Screen Time shields on apps and sites he chooses, with a report when he
  reaches one and taps its button.
- Reporting that Ẹ̀rí went quiet, or that its Screen Time access was removed.
- The ally holding the Screen Time passcode. Since iOS 26.4 it guards that
  access, though developers were still
  [reporting ways round it](https://developer.apple.com/forums/thread/821959) in
  September.

### Android: possible, with a real chance of refusal

Play's [monitoring policy](https://support.google.com/googleplay/android-developer/answer/9888380)
allows apps that monitor another person only for parents and employers, and says
others may not be tracked "even with their knowledge and permission". Every such
app must carry a
[monitoring flag](https://support.google.com/googleplay/android-developer/answer/12955211);
one of its values is `other`, which Google's reviewers judge case by case.

Accountability apps are on Play today, Truple and Accountable2You among them, so
it is not a closed door. At least one,
[Ever Accountable](https://support.everaccountable.com/hc/en-us/articles/42173414542107-How-to-Download-Ever-Accountable-on-Your-Device),
also offers a direct download for people who cannot install from Play. Plan for
both. Direct downloads will need a verified developer identity as Google extends
that rule worldwide from 2027.

Also current:

- New apps must target Android 16 (API 36).
- The accessibility permission, which the app uses since 0.3.0, needs a
  [declaration, a video and a disclosure in the app](https://support.google.com/googleplay/android-developer/answer/10964491)
  that he agrees to first. Google says that monitoring apps are not accessibility
  tools, so each one is judged by a reviewer.
- The Play data safety form must declare what the web app collects: email, name,
  events and notes. `docs/PHASE-2-PREREQUISITES.md` used to say to declare that
  nothing leaves the device, which is not true.

### Both

An app with accounts must let a man start deleting his from inside it. Apple
[accepts](https://developer.apple.com/support/offering-account-deletion-in-your-app)
a link to a page that finishes the job, and does not accept "write to us".
`/delete-account` is that page once the choice above is built.

## Recommended order

1. Put the web app live.
2. Decide what deleting an account does to a shared record, and build it.
3. Android first. It is the only platform where Ẹ̀rí can do what it says. Build
   it, use it on one phone for a few weeks by direct install, then submit to Play.
4. Start Apple's Family Controls requests at the same time, one for the app and
   one for each extension, because they take weeks.
5. A small iPhone prototype to prove what can be reported, before any design.
6. Legal review of the terms and policy, rewritten for the phone apps.
7. iPhone.
