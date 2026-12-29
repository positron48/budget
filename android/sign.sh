#!/usr/bin/env bash
# Sign a reviewed CI output on the release Mac. No signing material goes to Actions.
set -euo pipefail
: "${ANDROID_HOME:?Set ANDROID_HOME}"
tools="$ANDROID_HOME/build-tools/34.0.0"
store="${BUDGET_ANDROID_KEYS:-$HOME/.local/share/budget-android}"
input="${1:?Unsigned APK required}"
output="${2:?Output APK required}"
"$tools/zipalign" -c 4 "$input"
"$tools/apksigner" sign --ks "$store/budget.p12" --ks-key-alias budget \
  --ks-pass "file:$store/storepass" --v4-signing-enabled false --out "$output" "$input"
"$tools/apksigner" verify --verbose --print-certs "$output"
(cd "$(dirname "$output")" && shasum -a 256 "$(basename "$output")" > "$(basename "$output").sha256")
