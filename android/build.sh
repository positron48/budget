#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ ! -x ../web/node_modules/.bin/tsc ]]; then
  npm ci --prefix ../web
fi
# Share Budget's lockfile, generated protobuf types, icons and fonts.
if [[ ! -e node_modules ]]; then ln -s ../web/node_modules node_modules; fi
node_modules/.bin/tsc
node_modules/.bin/vitest run tests
gradle --console=plain --max-workers=3 :app:assembleRelease -PreleaseName="${1:-1.1.0}"
