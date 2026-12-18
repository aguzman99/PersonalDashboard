#!/usr/bin/env bash
# Stamps a new version on the page's CSS and JS links so phones fetch the new files
# instead of a cached copy. Run before committing any change to style.css, app.js or themes.js.
set -euo pipefail
cd "$(dirname "$0")/.."
v=$(date +%Y%m%d%H%M)
sed -i.bak -E "s/(style\.css|themes\.js|app\.js)\?v=[0-9a-z]+/\1?v=$v/g" index.html && rm -f index.html.bak
echo "Version set to $v"
