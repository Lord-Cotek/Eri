#!/usr/bin/env bash
# The parts that need no phone. Uses the compiler build.sh has already fetched.
set -euo pipefail
cd "$(dirname "$0")/.."
LIB=${ERI_ANDROID_LIB:-$HOME/.cache/eri-android}
OUT=$(mktemp -d); trap 'rm -r "$OUT"' EXIT
SRC=app/src/main/kotlin/app/cotek/eri
printf 'package app.cotek.eri\nobject Config { const val VERSION = "0" }\ninternal object Classifier { const val VERSION = "0" }\n' > "$OUT/Stubs.kt"
TOOLS=$(ls "$LIB"/*.jar | grep -vE 'android-all|onnxruntime' | paste -sd:)
STD=$(ls "$LIB"/kotlin-stdlib-*.jar | head -1)
java -cp "$TOOLS" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -nowarn -cp "$STD" -d "$OUT/classes" \
  $SRC/{Again,Canonical,Gaps,Judge,Regions,Signals,Envelope}.kt tests/Tests.kt "$OUT/Stubs.kt"
java -cp "$OUT/classes:$STD" app.cotek.eri.TestsKt

echo "Canonical JSON, against the JavaScript that verifies it"
java -Dstdout.encoding=UTF-8 -cp "$OUT/classes:$STD" app.cotek.eri.TestsKt canonical > "$OUT/lines"
node --input-type=module -e '
  import { readFileSync } from "node:fs";
  const { canonicalize } = await import(process.argv[1]);
  const lines = readFileSync(process.argv[2], "utf8").split("\n").filter(Boolean);
  const bad = lines.filter((l) => canonicalize(JSON.parse(l)) !== l);
  for (const l of bad) console.log("  FAIL  " + l);
  console.log(`  ${lines.length - bad.length} of ${lines.length} byte for byte the same`);
  process.exit(bad.length || lines.length < 20 ? 1 : 0);
' "$PWD/../../packages/protocol/dist/canonical.js" "$OUT/lines"
