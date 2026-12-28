<!-- REVIEW: legal -->
<!--
     This is a plain-English draft written by the build, not legal boilerplate,
     and it has not been reviewed by a lawyer. It describes what the software
     actually does, which is the part worth getting right first. Have counsel
     review it before Ẹ̀rí is offered to anyone outside a test group, and bump
     `termsVersion` in lib/covenant.ts whenever the wording changes — the
     version each man signed is recorded against him and a later revision is
     never applied retroactively.
-->

**Version 2026-12-28.2**

# The covenant

This is an agreement between two adults. One of you is the **subject** — the
man who installed this on his own devices. One of you is the **ally** — the man
he asked to be told.

Read it before you sign it. It asks something of both of you.

## What the subject agrees to

You are installing this on yourself. Nobody may install it on you, and if
somebody has asked you to sign this under pressure, stop and do not sign.

You agree that a program on your devices will watch for explicit content and
will report that it found some. You agree that when it does, you get a short
window — thirty minutes by default — to tell your ally yourself, and that if
you say nothing, the fact that you said nothing will be reported.

You agree that marking something as a false positive is not a way out. It is
still reported, labelled as contested. There is no button that makes an event
disappear.

You may end this covenant at any time, for any reason, without explaining
yourself. Your ally will be told immediately when you do.

## What the ally agrees to

You are agreeing to be told things. That is most of it, and it is more than it
sounds.

You will be told when an event was disclosed, when a window lapsed, when a
device stops reporting, and when one was in use and Ẹ̀rí could not see it. You will
get one question a week to bring him. You will
never be shown what he saw, because nobody has it — not us, not the server, and
not you.

You agree not to use what you are told to shame him, to hold it over him, or to
tell anyone else. What reaches you is his, and he gave it to you.

You are not his counsellor, not his pastor, and not responsible for his
choices. You are a man who agreed to know, and to stay.

## What the software does

- A program on the subject's devices classifies content **on the device**. The
  image, the page, the video, the text — none of it is ever sent anywhere.
- On Android it does this by looking at the screen. While the phone is in use
  and he has allowed it, it takes a picture of the screen every few seconds,
  judges it on the phone, and throws it away at once. The picture may hold
  anything that was on the screen at that moment, his messages included. It is
  never saved, and it never leaves the phone.
- He allows this once, through Android's accessibility permission. That
  permission can also let an app read the words on a screen, follow what is
  typed and press buttons. Ẹ̀rí asks Android for pictures only, so Android
  refuses it the rest.
- When it flags something, it sends a coarse category, the time, a confidence
  number and a classifier version. That is the whole message.
- The subject is notified. The ally is not, and will not be, until the window
  closes one way or another.
- If the subject discloses, the ally is told he came forward himself.
- If the window lapses, the ally is told an event was not disclosed.
- If the subject's device stops reporting, the ally is told it went quiet.
- If Ẹ̀rí is switched off on his Android phone while the phone is in use, the ally
  is told within minutes, when the phone has a connection. He is told again when
  it is on, with how long it was off and how much of that the phone was in use.
- The ally is told in the same way if the app was stopped in the phone's
  settings, if the phone gave it nothing to look at, and if the phone was used
  for ten minutes or more on screens that hide themselves, such as a private
  browser tab. Bank apps, passwords and some films hide themselves too.
- He is never told which app or page was open, because Ẹ̀rí does not know. A
  locked phone, a night and a restart are not reported.

## What the software does not do

- It does not keep a picture of his screen and never sends one, to the ally, to
  us, or to anyone.
- It does not see everything. It looks a moment at a time, it can be wrong in
  both directions, and some apps hide their screen from it. A quiet week is not
  proof of a good one.
- It does not record addresses, page text, search terms, or app names.
- It does not block anything. It is a witness, not a wall.
- It does not measure "days clean". It measures days of honest disclosure, and
  that is a different thing on purpose.
- It cannot stop the subject uninstalling it. Nothing can. It can only report
  that his device went quiet.

## What is stored

For each event: a category, when it happened, when it arrived, a confidence
number, a classifier version, which device, what state it ended in, and — if
the subject wrote one — the note he chose to write.

For each device: its label, its software versions, when it last reported, and
since when it has not been able to look, if it has not. For each gap: which of
those kinds it was, when it began and ended, and the minutes of use in it.

Nothing about what was on a screen. If the database were stolen in full, the worst a reader could
learn is that an event of some category occurred at some time and whether it
was owned.

## Ending it

Either man may walk away.

If the subject ends it, the ally is told at once and the covenant is marked as
ended by the subject. If the ally steps down, the subject is told at once.

Ending a covenant does not delete its history. Events are never deleted.

## What this is not

This is not therapy, not treatment, not pastoral care, and not a substitute for
any of them. If you are in crisis, this software is the wrong tool and it will
say so and point you at a person.

---

By signing you confirm you are over 18, that you are entering this freely, and
that you have read what is written above.
