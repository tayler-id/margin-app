#!/bin/bash
# Throwaway. Builds the spike and measures both reveal rules in headless WebKit, so nothing reaches the screen.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.local/node/bin:$PATH"
ln -sfn ../../web/node_modules node_modules
trap 'rm -f node_modules' EXIT
../../web/node_modules/.bin/vite build --config vite.config.ts --logLevel warn
../../web/node_modules/.bin/playwright test --config=playwright.config.ts --workers=1
