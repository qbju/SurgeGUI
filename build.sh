#!/bin/sh
# Bundles the client into index.html, then the worker into dist/_worker.js
set -e
cd "$(dirname "$0")"
mkdir -p dist
npx esbuild src/app.js --bundle --minify --format=iife --target=es2022 --outfile=dist/app.js --log-level=warning
cp src/index.html dist/index.html.txt
cp dist/app.js dist/app.js.txt
npx esbuild src/fmt.js --bundle --minify --format=iife --target=es2022 --outfile=dist/fmt.js.txt --log-level=warning
cp src/worker.js dist/worker.src.js
cp src/mcp.js dist/mcp.js
cp src/tar.js dist/tar.js
# Build id = SHA-256 of everything shipped, so any change (even one character, or fmt.js alone) refreshes clients.
BUILD=$(cat dist/index.html.txt dist/app.js.txt dist/fmt.js.txt src/worker.js src/mcp.js src/tar.js | sha256sum | cut -c1-16)
npx esbuild dist/worker.src.js --bundle --minify --format=esm --loader:.txt=text --define:__BUILD__='"'$BUILD'"' --outfile=dist/_worker.js --log-level=warning
ls -la dist/_worker.js
