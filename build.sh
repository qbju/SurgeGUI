#!/bin/sh
# Bundles the client into index.html, then the worker into dist/_worker.js
set -e
cd "$(dirname "$0")"
mkdir -p dist
npx esbuild src/app.js --bundle --minify --format=iife --target=es2022 --outfile=dist/app.js --log-level=warning
node -e "const f=require('fs');const s=f.readFileSync('src/index.html','utf8'),a=f.readFileSync('dist/app.js','utf8').replace(/<\/script/g,'<\\\\/script');f.writeFileSync('dist/index.html.txt',s.replace('/*APP*/',()=>a))"
npx esbuild src/fmt.js --bundle --minify --format=iife --target=es2022 --outfile=dist/fmt.js.txt --log-level=warning
cp src/worker.js dist/worker.src.js
cp src/mcp.js dist/mcp.js
npx esbuild dist/worker.src.js --bundle --minify --format=esm --loader:.txt=text --outfile=dist/_worker.js --log-level=warning
ls -la dist/_worker.js
