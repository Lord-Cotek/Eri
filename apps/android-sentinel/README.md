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
  (`Watcher.kt`). Every nine seconds while the phone is in use, sooner after he changes
  apps, never while it is locked. Nothing is drawn between looks. One frame of 448
  pixels across exists at a time, in memory, and is overwritten once it has a score.
- **Decides** with two small models that must agree (`Classifier.kt`), twice within
  twelve seconds (`Judge.kt`). One sitting is one event.
- **Asks him first**, by a notification, before anything reaches his ally. He answers on
  the website, where the window lives (`PromptActivity.kt`).
- **Says when it cannot look.** Android takes the permission back at every restart, and
  on newer versions at every lock. It asks him again, and after three minutes of use
  without sight the check-in says `watching: false`.
- **Notices circumstances**: a late hour, a long idle before unlocking, off the charger
  overnight, rapid app switching (`Signals.kt`). The last needs Usage access, which is
  optional. App names are compared in memory and never kept.
- **Is never hidden.** A notification says it is running and that he installed it.

`Envelope.kt` is the only place a request is built. `npm run check:privacy` reads it.

## What it cannot see

Windows that apps forbid others to see, such as a browser's private mode: Android hands
over black, and the app counts that as not being able to look. Text. Anything on the
screen for less than a few seconds. Photos in his files, unless he opens them.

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
