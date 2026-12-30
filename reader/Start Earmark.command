#!/bin/sh
# Double-click on a Mac. Keep this window open while you listen.
cd "$(dirname "$0")" || exit 1
if ! command -v npm >/dev/null; then echo "Install Node.js first: https://nodejs.org (pick LTS), then open this again."; read -r _; exit 1; fi
[ -d node_modules/tesseract.js ] || npm install || exit 1
npm run build && npm run preview -- --port 4199 --strictPort --open
