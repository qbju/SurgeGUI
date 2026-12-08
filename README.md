# Surge GUI

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/qbju/SurgeGUI)

Web UI for [Surge](https://surge.sh): code login, deploys, revisions, custom domains, plans, file editor, GitHub auto-deploy.

- Source: https://github.com/qbju/SurgeGUI · https://surgegui.surge.sh
- `src/app.js` client SPA · `src/index.html` styles · `src/worker.js` Cloudflare worker (Surge API relay, server-side copy/download; stores nothing) · `src/mcp.js` MCP endpoint

```sh
npm i
npm run deploy             # Cloudflare Workers (wrangler)
./build.sh                 # dist/_worker.js (also works as a Pages _worker.js)
CF_ACCOUNT_ID=... ./deploy.sh   # Cloudflare Pages via API
./build-static.sh          # source distribution (out/)
```

## MCP

Every deployment also serves an MCP endpoint at `/mcp` (Streamable HTTP, stateless). Pass your Surge token (`surge token`) as a Bearer header; it only passes through.

```sh
claude mcp add --transport http surge https://<your-deployment>/mcp --header "Authorization: Bearer $(surge token)"
```

ChatGPT (web) can't send headers: add `https://<your-deployment>/mcp/<token>` as a custom MCP server with No authentication. Use a dedicated token you can revoke.

Safety: teardown / delete_revision / dns_remove are off unless the deployment sets `MCP_DESTRUCTIVE=1`. `/mcp/ro/<token>` (or header `x-mcp-read-only: 1`) exposes read tools only. Writes are limited to 5/min and 30/hour per token, new sites to 3/hour, deploys to 20 MB / 1000 files. Every deploy keeps the previous revision, so `rollback` undoes it.

Tools: whoami, list_sites, list_revisions, list_files, read_file, deploy (inline files, optional overlay on the live revision), rollback, set_live_revision, delete_revision, teardown, purge_cache, analytics, get/update_settings, domain_status, issue_certificate, dns_list/add/remove, audit.

## License

MIT

## Tests

```sh
npm test   # node --test, no dependencies: tar/zip/base64/path helpers and MCP dispatch
```

## Password gate

Set the `SITE_PASSWORD` secret to lock a deployment. Use a long random value (e.g. `openssl rand -base64 24`): the login cookie is a signed, expiring session, but a short password is still guessable.
