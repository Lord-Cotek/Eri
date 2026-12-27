# apps/android-sentinel

Ẹ̀rí for Android, version 0.1.0. App id `app.cotek.eri`. Kotlin, no AndroidX, plain
views. Android 10 or newer; built for Android 16.

Read [`docs/PRIVACY-INVARIANTS.md`](../../docs/PRIVACY-INVARIANTS.md) before changing
anything. This is the one component that ever holds content, so it is the one where an
invariant can actually be broken.

## What it does

- **Pairs** with a code from `/devices`. It makes an Ed25519 key; the private half is
  kept encrypted by a key in the Android Keystore and never leaves the phone. Every
  request is signed (`Keys.kt`, `Canonical.kt`, `Server.kt`).
- **Checks in** every fifteen minutes, by an alarm that may fire while the phone sleeps
  and by a job that Android keeps across restarts (`Clock.kt`). What could not be sent
  waits, in order, and is sent with the time it happened.
- **Looks** at the screen through Android's own screen capture, which he allows
  (`Watcher.kt`). Every four seconds while the phone is in use, sooner after he changes
  apps, never while it is locked. Nothing is drawn between looks. One frame of 448
  pixels across exists at a time, in memory, and is overwritten once it has a score.
- **Decides** with two small models that must agree (`Classifier.kt`), twice within
  thirty seconds (`Judge.kt`). Each picture on the screen is judged by itself
  (`Regions.kt`). One sitting is one event.
- **Asks him first**, by a notification, before anything reaches his ally. He answers on
  the website, where the window lives (`PromptActivity.kt`).
- **Says when it cannot look.** Android takes the permission back at every restart, and
  on newer versions at every lock. It asks him again, and after three minutes of use
  without sight the check-in says `watching: false`.
- **Notices circumstances**: a late hour, a long idle before unlocking, off the charger
  overnight, rapid app switching (`Signals.kt`). The last needs Usage access, which is
  optional. App names are compared in memory and never kept.
- **Shows him how the last looks went** (`Looks.kt`): times and scores, in memory, never
  sent. It is there while the app is being tried out.
- **Is never hidden.** A notification says it is running and that he installed it.

`Envelope.kt` is the only place a request is built. `npm run check:privacy` reads it.

## What it asks for

| Permission | Why |
|---|---|
| Notifications | so he hears first, and can see that it is running |
| Screen capture, asked by Android each time | to look at all |
| Running in the background | so a sleeping phone is not reported as a quiet one |
| Usage access, optional | to look sooner after he changes apps, and notice restless switching |
| Network, wake lock, start after a restart, foreground service | to check in and to stay visible while it runs |
| Ask to remove an app | the "Remove Ẹ̀rí from this phone" link once it has stopped |

It asks for no accessibility service, no storage, no contacts, no location, no camera
and no microphone.

## What it cannot see

Windows that apps forbid others to see, such as a browser's private mode: Android hands
over black, and the app counts that as not being able to look. Text. Anything on the
screen for less than a few seconds. Photos in his files, unless he opens them.

## How often it is wrong

**What went wrong in 0.1.0.** On a real phone it caught a full-screen scene and missed
a post on X. It judged three squares as wide as the screen, so a picture inside a post
was a third of what the models saw, with words around it. Since 0.2.0 the screen is
first cut along its plain lines and every picture on it is judged by itself
(`Regions.kt`). The squares are still judged too.

How much that matters, measured with a harmless stand-in: 300 ordinary pictures that the
first model is sure are drawings, and how often it is still sure (0.7 or more) once they
are on a screen.

| Where the picture was | 0.1.0 | 0.2.0 |
|---|---|---|
| Opened in a viewer | 81% | 97% |
| One picture in a post | 52% | 97% |
| One of four in a post | 6% | 80% |

It also looks every 4 seconds instead of 9, skips a screen that has not moved, and takes
two hits within 30 seconds, instead of 12, of the same picture or the next one down.

**False alarms, measured here** on ordinary pictures from COCO, ImageNet samples, an
anatomy textbook and a clothing set, with the models and the arithmetic the app uses:

| What was on the screen | 0.1.0 | 0.2.0 | Of | Rate now |
|---|---|---|---|---|
| A feed with up to four pictures on screen | 1 | 7 | 3,489 | 0.2% |
| A photo of people opened in a viewer | 1 | 2 | 2,693 | 0.07% |
| A photo of people zoomed to fill the whole screen | 14 | 14 | 2,693 | 0.5% |

Seeing more has a price: about one ordinary picture in 1,400 now scores high enough, so a
man who scrolls past hundreds a day should expect a false alarm now and then. Both looks
usually fall on the same picture, so asking for two does not remove these.

**Misses, not measured.** That would take explicit pictures, and none were downloaded,
opened or made. What the makers say about their own models: nsfwjs gives about 93%
accuracy for this one; Yahoo publishes no figure for open_nsfw and says it does not
guarantee its accuracy. Asking two models to agree lowers false alarms and must also
raise misses, by how much nobody has measured. "How the last looks went" in the app shows
what each look came to, on that phone only, so a miss there can be explained.

**Not covered:** paintings and sculpture, drawings and games beyond a handful, and any
picture of how it does over weeks of one man's real use.

## How it was tested

On emulated phones running Android 14 and Android 16, against a local copy of the web
app, never the live one. The path from a flag to the ally was run with a test colour in
place of anything explicit.

- Pairing with a right, a wrong and a short code; every permission; every button and link
- A flag, then telling him, and marking a false positive, through to what the ally sees
- No connection: he is asked at once, and it is sent by itself when the phone is back
- A restart: it checks in without being opened, and asks to look again
- A lock on Android 16: capture ends, the app asks on unlock, and one tap allows it
- Saying no: the site knows after three minutes of use, and the ally after six hours
- A screen that hides itself, large text, the phone on its side, a clock wrong by hours
- Asleep on Android 16, in its deepest idle: it checked in by itself, twice in a row, each
  time inside sixteen minutes
- The covenant ended, the phone retired, a key the server does not know
- A late hour, a long idle and rapid switching. The charger signal in `tests/` only

**Only a real phone can show** battery use, how long one look takes, whether a maker's
own battery saver stops it overnight, and how often it is wrong over weeks of real use.
An emulated processor took a minute or more for one look, so its speed says nothing.

## Building

```bash
./build.sh debug       # for tests: a test server, and a way to pretend
./build.sh candidate   # the release code, pointed at a test server
ERI_KEYSTORE=… ERI_KEYSTORE_PASSWORD_FILE=… ./build.sh release
./tests/run.sh         # the parts that need no phone
```

Needs Java 21, `aapt`, `zipalign`, `apksigner` and `dalvik-exchange` from Ubuntu. The
rest is fetched from Maven Central and checked against `libraries.txt`.

**The signing key is not in this repository.** Every version must be signed with the
same one, or Android refuses the update and he would have to remove the app and pair
again. Raise `VERSION_CODE` in `build.sh` each time.

`app/src/debug/.../Hooks.kt` lets a test run the whole path without anything explicit:
a screen that is mostly one odd magenta counts as a hit. The release is compiled
without it.
