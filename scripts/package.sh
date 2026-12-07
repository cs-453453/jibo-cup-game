#!/bin/sh
# Builds dist/cup-shuffle.zip for BEacon -> Store -> ... -> Upload Skill ZIP.
# The files must sit at the ROOT of the zip (no enclosing folder).
set -e
cd "$(dirname "$0")/.."
mkdir -p dist
rm -f dist/cup-shuffle.zip
zip dist/cup-shuffle.zip manifest.json icon.png README.md package.json index.html compat.js game.js index.js
echo "Built dist/cup-shuffle.zip"
