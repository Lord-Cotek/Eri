#!/usr/bin/env bash
#
# Builds Ẹ̀rí for Android without Android Studio.
#
#   ./build.sh release          the version he installs, signed with the lasting key, and
#                               the same one as a bundle to upload to Google Play
#   ./build.sh debug            for tests: another server, and a way to pretend (Hooks.kt)
#   ./build.sh candidate        release code and no hooks, pointed at a test server
#
# Why not Gradle: Google's own download site could not be reached from the
# machine this was written on. Everything here comes from Ubuntu's packages
# (aapt, zipalign, apksigner, dalvik-exchange) and Maven Central, pinned below.
# bundle.py packs the bundle that Google Play wants.
#
# Release needs ERI_KEYSTORE (PKCS12) and ERI_KEYSTORE_PASSWORD_FILE. Neither
# belongs in this repository.

set -euo pipefail
cd "$(dirname "$0")"
VARIANT=${1:-debug}
VERSION_NAME=0.3.0
VERSION_CODE=3
LIB=${ERI_ANDROID_LIB:-$HOME/.cache/eri-android}
OUT=${ERI_ANDROID_OUT:-$PWD/build}/$VARIANT
MIN=30
TARGET=36
KOTLIN=2.4.21
export JAVA_TOOL_OPTIONS="${JAVA_TOOL_OPTIONS:-}"
JDK=$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")
quiet() { "$@" 2> >(grep -v 'Picked up JAVA_TOOL_OPTIONS' >&2); }

# ── Libraries ──────────────────────────────────────────────────────────────
mkdir -p "$LIB"
while read -r sum path; do
  [ -n "$sum" ] || continue
  file=$LIB/$(basename "$path")
  if [ ! -f "$file" ]; then
    curl -sfL --retry 5 --retry-delay 5 --retry-all-errors -o "$file.part" "https://repo1.maven.org/maven2/$path"
    mv "$file.part" "$file"
  fi
  [ -f "$file.ok" ] || { echo "$sum  $file" | sha256sum -c --quiet && touch "$file.ok"; }
done < libraries.txt
ANDROID=$LIB/android-all-16-robolectric-13921718-2.jar
# Ubuntu's aapt2 cannot read newer resource tables than Android 14's.
RES=$LIB/android-all-14-robolectric-10818077.jar
TOOLS=$(ls "$LIB"/*.jar | grep -vE 'android-all|onnxruntime' | paste -sd:)

rm -rf "$OUT"; mkdir -p "$OUT"/{gen,classes,dex,ort}
unzip -qo "$LIB/onnxruntime-android-1.23.2.aar" 'jni/*' -d "$OUT/ort"
# Its Java half ships as Java 17 bytecode. The same published source compiles as Java 8.
unzip -qo "$LIB/onnxruntime-android-1.23.2-sources.jar" 'ai/*' -d "$OUT/ort/src"; mkdir "$OUT/ort/classes"
quiet javac -nowarn -Xlint:-options --release 8 -d "$OUT/ort/classes" $(find "$OUT/ort/src" -name '*.java')

# ── What differs between the three ─────────────────────────────────────────
HOOKS=release; BASE=https://eri.cotek.app; ABIS="arm64-v8a armeabi-v7a"; EXTRA_RES=(); DEBUGGABLE=()
if [ "$VARIANT" != release ]; then
  BASE=${ERI_TEST_SERVER:-http://10.0.2.2:3000}; ABIS="${ERI_TEST_ABIS:-x86_64}"
  quiet aapt2 compile --dir app/src/debug/res -o "$OUT/debug-res.zip"; EXTRA_RES=(-R "$OUT/debug-res.zip")
fi
if [ "$VARIANT" = debug ]; then HOOKS=debug; DEBUGGABLE=(--debug-mode); fi
cat > "$OUT/gen/Config.kt" <<K
package app.cotek.eri

/** Written by build.sh. */
object Config {
    const val VERSION = "$VERSION_NAME"
    const val BASE = "$BASE"
}
K

# ── Resources ──────────────────────────────────────────────────────────────
aapt2 compile --dir app/src/main/res -o "$OUT/res.zip"
aapt2 link -o "$OUT/base.apk" -I "$RES" --manifest app/src/main/AndroidManifest.xml -A app/src/main/assets \
  --java "$OUT/gen" --min-sdk-version $MIN --target-sdk-version $TARGET --version-code $VERSION_CODE --version-name $VERSION_NAME \
  --auto-add-overlay --no-version-vectors "${DEBUGGABLE[@]}" "$OUT/res.zip" "${EXTRA_RES[@]}"

# ── Code ───────────────────────────────────────────────────────────────────
quiet javac -nowarn -Xlint:-options --release 8 -d "$OUT/classes" $(find "$OUT/gen" -name '*.java')
quiet java -cp "$TOOLS" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -Xjdk-release=1.8 -no-stdlib -no-reflect -nowarn \
  -jvm-target 1.8 -Xlambdas=class -Xsam-conversions=class -Xstring-concat=inline -Xno-call-assertions -Xno-param-assertions \
  -cp "$ANDROID:$LIB/kotlin-stdlib-$KOTLIN.jar:$LIB/tink-android-1.18.0.jar:$OUT/ort/classes:$OUT/classes" \
  -d "$OUT/classes" app/src/main/kotlin app/src/$HOOKS/kotlin "$OUT/gen/Config.kt"
(cd "$OUT/classes" && zip -qr ../app.jar .)
quiet java -cp "$TOOLS" proguard.ProGuard @proguard.txt \
  -injars "$OUT/app.jar" -injars "$LIB/kotlin-stdlib-$KOTLIN.jar(!META-INF/**)" \
  -injars "$LIB/tink-android-1.18.0.jar(!META-INF/**)" -injars "$OUT/ort/classes" \
  -libraryjars "$ANDROID" -libraryjars "$JDK/jmods/java.base.jmod(!**.jar;!module-info.class)" -outjars "$OUT/small.jar" -printmapping "$OUT/mapping.txt" >"$OUT/proguard.log" 2>&1 || { tail -30 "$OUT/proguard.log"; exit 1; }
# The dex step cannot translate lambdas or Java 11 private access. Better to stop here than on his phone.
LEFT=$(unzip -p "$OUT/small.jar" '*.class' | grep -caE 'LambdaMetafactory|StringConcatFactory|NestHost' || true)
[ "$LEFT" = 0 ] || { echo "Something in the libraries needs a newer Java than the dex step can read."; exit 1; }
quiet dalvik-exchange --dex --min-sdk-version=$MIN --output="$OUT/dex/classes.dex" "$OUT/small.jar"

# ── Package ────────────────────────────────────────────────────────────────
(cd "$OUT/dex" && zip -q ../base.apk classes.dex)
mkdir -p "$OUT/pack/lib"; for abi in $ABIS; do cp -r "$OUT/ort/jni/$abi" "$OUT/pack/lib/"; done
(cd "$OUT/pack" && zip -qr ../base.apk lib)
zipalign -f 4 "$OUT/base.apk" "$OUT/aligned.apk"
KEY=${ERI_KEYSTORE:-}; PASS=${ERI_KEYSTORE_PASSWORD_FILE:-}
if [ "$VARIANT" != release ] && [ -z "$KEY" ]; then
  KEY=$LIB/test.p12; PASS=$LIB/test.pass
  [ -f "$KEY" ] || { echo testing > "$PASS"; quiet keytool -genkeypair -keystore "$KEY" -storetype PKCS12 -storepass testing -alias eri -keyalg EC -groupname secp256r1 -validity 9000 -dname CN=test; }
fi
[ -n "$KEY" ] || { echo "Set ERI_KEYSTORE and ERI_KEYSTORE_PASSWORD_FILE to sign a release."; exit 1; }
APK=$OUT/eri-$VERSION_NAME-$VARIANT.apk
quiet apksigner sign --ks "$KEY" --ks-type PKCS12 --ks-pass "file:$PASS" --min-sdk-version $MIN --out "$APK" "$OUT/aligned.apk"
quiet apksigner verify --min-sdk-version $MIN "$APK"
if [ "$VARIANT" = release ]; then
  # The same app for Google Play, which signs it itself. Ours is only the upload signature.
  AAB=$OUT/eri-$VERSION_NAME-play.aab
  aapt2 link --proto-format -o "$OUT/proto.apk" -I "$RES" --manifest app/src/main/AndroidManifest.xml -A app/src/main/assets \
    --min-sdk-version $MIN --target-sdk-version $TARGET --version-code $VERSION_CODE --version-name $VERSION_NAME \
    --auto-add-overlay --no-version-vectors "$OUT/res.zip"
  python3 bundle.py "$OUT/proto.apk" "$OUT/dex/classes.dex" "$OUT/pack/lib" "$AAB"
  quiet jarsigner -keystore "$KEY" -storetype PKCS12 -storepass:file "$PASS" -sigalg SHA256withRSA -digestalg SHA-256 "$AAB" eri >/dev/null
  quiet jarsigner -verify "$AAB" >/dev/null
  ls -la "$AAB"
fi
rm -rf "$OUT"/{ort,pack,proto.apk,base.apk,aligned.apk,res.zip,debug-res.zip}
ls -la "$APK"
