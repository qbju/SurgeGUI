#!/bin/sh
# Source distribution for surgegui.surge.sh: code viewer, zip and a dumb-HTTP git repo (no app).
set -e
cd "$(dirname "$0")"
./build.sh >/dev/null
rm -rf out && mkdir -p out/dist && cp dist/_worker.js out/dist/_worker.js
node -e "const s=require('fs').readFileSync('src/worker.js','utf8');require('fs').writeFileSync('out/favicon.svg',s.match(/const ICON = \`([^\`]+)\`/)[1])"
FILES="README.md LICENSE wrangler.jsonc package.json package-lock.json .gitignore build.sh build-static.sh deploy.sh src/app.js src/i18n.js src/index.html src/worker.js src/fmt.js src/mcp.js src/tar.js test/tar.test.mjs test/mcp.test.mjs"
T=$(mktemp -d); mkdir -p $T/surgegui
for f in $FILES; do mkdir -p "$T/surgegui/$(dirname $f)"; cp "$f" "$T/surgegui/$f"; done
(cd $T/surgegui && git init -q -b main && git add -A && git -c user.name="Surge GUI" -c user.email="noreply@surgegui.surge.sh" commit -qm "Surge GUI $(date -u +%F)")
(cd $T && zip -qr surgegui.zip surgegui -x 'surgegui/.git/*') && mv $T/surgegui.zip out/
git clone -q --bare $T/surgegui out/surgegui.git && (cd out/surgegui.git && git update-server-info && rm -rf hooks)
python3 - "$T/surgegui" $FILES <<'PY'
import sys,html,os
root=sys.argv[1]; files=sys.argv[2:]
css="body{margin:0;font:14px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0a0a0a;background:#fafafa}a{color:inherit}header{display:flex;gap:16px;align-items:center;padding:14px 24px;border-bottom:1px solid #eaeaea;background:#fff;position:sticky;top:0}header b{flex:1}main{max-width:1000px;margin:24px auto;padding:0 16px}.card{background:#fff;border:1px solid #eaeaea;border-radius:10px;overflow:hidden}.row{display:flex;justify-content:space-between;padding:10px 16px;border-top:1px solid #f0f0f0;text-decoration:none}.row:first-child{border:0}.row:hover{background:#fafafa}.m{color:#666;font-size:12px}pre{margin:0;padding:16px;overflow:auto;font:12.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;tab-size:2}code{font:13px ui-monospace,Menlo,monospace;background:#f2f2f2;padding:2px 6px;border-radius:5px;word-break:break-all}.btn{border:1px solid #eaeaea;border-radius:6px;padding:5px 10px;text-decoration:none;background:#fff;font-size:13px}.btn.pri{background:#0a0a0a;color:#fff;border-color:#0a0a0a}"
def page(t,body,up):
  return f"<!doctype html><html lang=ja><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>{html.escape(t)} · Surge GUI</title><link rel=icon href='{up}favicon.svg'><style>{css}</style><header><b><a href='{up}source.html' style='text-decoration:none'>surgegui</a></b><a class=btn href='https://github.com/qbju/SurgeGUI'>GitHub</a><a class=btn href='{up}surgegui.zip'>Zip</a><a class='btn pri' href='{up}deploy.html'>デプロイ</a></header><main>{body}</main></html>"
def sz(n): return f"{n/1024:.1f} KB" if n>=1024 else f"{n} B"
rows=""
for f in files:
  p=os.path.join(root,f); n=os.path.getsize(p); out=f"out/{f}.html"
  os.makedirs(os.path.dirname(out),exist_ok=True)
  rel="../"*f.count('/')
  if f=='src/fmt.js' or f=='package-lock.json' and n>200000: code="(省略: 大きいファイルです。Zip か git clone で取得してください)"
  else: code=html.escape(open(p,encoding='utf-8').read())
  open(out,'w').write(page(f,f"<div class=card><div class=row><b>{html.escape(f)}</b><span class=m>{sz(n)}</span></div><pre>{code}</pre></div>",rel))
  rows+=f"<a class=row href='{html.escape(f)}.html'><span>{html.escape(f)}</span><span class=m>{sz(n)}</span></a>"
readme=html.escape(open(os.path.join(root,"README.md"),encoding="utf-8").read())
body=f"<p><code>git clone https://surgegui.surge.sh/surgegui.git</code></p><div class=card>{rows}</div><div class=card style='margin-top:16px'><pre>{readme}</pre></div>"
open("out/source.html","w").write(page("source",body,""))
import shutil; shutil.copy("site/landing.html","out/index.html")
js=open("dist/app.js.txt").read().replace("</script","<\\/script"); app=open("dist/index.html.txt").read().replace('<script src="/app.js?v=/*BUILD*/" defer></script>', "<script>"+js+"</script>"); shim=open("site/demo-shim.js").read()
open("out/demo.html","w").write(app.replace("<head>","<head><meta name=robots content=noindex><script>"+shim+"</script>",1))
shutil.copy("dist/fmt.js.txt","out/fmt.js")
cmd="mkdir -p surgegui && curl -fsSo surgegui/_worker.js https://surgegui.surge.sh/dist/_worker.js && npx wrangler pages deploy surgegui --project-name surgegui"
dep=f"""<h2 style='margin:8px 0 4px'>Cloudflare にデプロイ</h2><p><a href='https://deploy.workers.cloudflare.com/?url=https://github.com/qbju/SurgeGUI'><img alt='Deploy to Cloudflare' src='https://deploy.workers.cloudflare.com/button' height=32></a></p><p class=m>または、ビルド済みの _worker.js を Pages に置く:</p>
<div class=card><div class=row><b>1. コマンド一発</b><button class=btn onclick="navigator.clipboard.writeText(document.getElementById('c').textContent);this.textContent='コピーしました'">コピー</button></div><pre id=c>{html.escape(cmd)}</pre></div>
<div class=card style='margin-top:16px'><div class=row><b>2. 手動</b><a class='btn pri' href='dist/_worker.js' download>_worker.js</a></div><pre>wrangler login 済みの環境で:
mkdir surgegui && mv _worker.js surgegui/
npx wrangler pages deploy surgegui --project-name surgegui</pre></div>"""
open("out/deploy.html","w").write(page("デプロイ",dep,""))
PY
rm -rf $T
du -sh out; find out -type f | wc -l
