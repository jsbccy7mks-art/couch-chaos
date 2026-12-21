#!/bin/sh
# Copies the phone page into relay/public so the relay can serve it to phones anywhere.
# The only difference from the page the TV serves is a flag that makes it ask for a room code first.
set -e
here="$(cd "$(dirname "$0")" && pwd)"
src="$here/../app/src/main/assets/web"
out="$here/public"
rm -rf "$out"
mkdir -p "$out"
for f in play.css content.js draw.js play.js; do cp "$src/$f" "$out/$f"; done
mkdir -p "$out/fonts"
cp "$src"/fonts/*.woff "$src"/fonts/OFL-*.txt "$out/fonts/"
sed 's#<script src="content.js"></script>#<script>window.CC_ONLINE = true;</script>\n<script src="content.js"></script>#' "$src/play.html" > "$out/index.html"
grep -q 'CC_ONLINE' "$out/index.html" || { echo "could not mark the phone page as online" >&2; exit 1; }
echo "phone page ready in $out"
