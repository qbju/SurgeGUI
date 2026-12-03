# Surge GUI

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/qbju/SurgeGUI)

Web UI for [Surge](https://surge.sh): code login, deploys, revisions, custom domains, plans, file editor, GitHub auto-deploy.

- Source: https://github.com/qbju/SurgeGUI · https://surgegui.surge.sh
- `src/app.js` client SPA · `src/index.html` styles · `src/worker.js` Cloudflare worker (Surge API relay, server-side copy/download; stores nothing)

```sh
npm i
npm run deploy             # Cloudflare Workers (wrangler)
./build.sh                 # dist/_worker.js (also works as a Pages _worker.js)
CF_ACCOUNT_ID=... ./deploy.sh   # Cloudflare Pages via API
./build-static.sh          # source distribution (out/)
```

## License

MIT
