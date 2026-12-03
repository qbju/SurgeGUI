#!/bin/sh
# Deploys dist/_worker.js to Cloudflare a Pages project via API (needs CF_ACCOUNT_ID, CF_PROJECT and an API token)
set -e
cd "$(dirname "$0")"
./build.sh >/dev/null
curl -s -X POST https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID:?set CF_ACCOUNT_ID}/pages/projects/${CF_PROJECT:-surgegui}/deployments \
  -F 'manifest={}' -F '_worker.js=@dist/_worker.js;type=application/javascript' \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['success'],d.get('errors'),(d.get('result') or {}).get('url'))"
