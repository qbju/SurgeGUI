// i18n: Japanese is the source language. In English mode the DOM (text, placeholder, title, aria-label)
// and native dialogs are translated from this table. Keys may contain {} for dynamic parts.
const EN = {
  '*.surge.sh のワイルドカード証明書で配信中': 'Served with the *.surge.sh wildcard certificate',
  '/ 月': '/ mo', '公開中のファイル': 'Published files', 'CDN に配信中': 'Live on CDN',
  'CDN のキャッシュを今すぐ破棄します。': 'Purge the CDN cache now.', 'DNS 待ち': 'Waiting for DNS',
  'Git リポジトリ': 'Git repository', 'GitHub に接続': 'Connect to GitHub', 'GitHub を接続': 'Connect GitHub',
  'GitHub エラー ({})': 'GitHub error ({})', 'SPA フォールバック（200.html）': 'SPA fallback (200.html)',
  'SSL 証明書': 'SSL certificate', 'Secrets を設定中': 'Setting secrets', 'Surge で承認する': 'Approve on Surge',
  'Surge に接続できませんでした': 'Could not reach Surge', 'Surge アカウントで続行': 'Continue with Surge account',
  'Surge トークン': 'Surge token', '{} に公開中': 'Publishing to {}',
  '{} の公開を停止して Surge から削除します。': 'Stops serving {} and removes it from Surge.',
  '{} は既に他の人が使っています': '{} is already taken by someone else',
  '{} は既に他の人が使っています。別の名前にしてください': '{} is already taken. Please choose another name',
  '{} を Surge から完全に削除します。元に戻せません。': 'Permanently deletes {} from Surge. This cannot be undone.',
  '{} を同期しました': 'Synced {}', '{} ファイル': '{} files', '{} ファイルを保持中{}': 'Holding {} files{}',
  '{} ファイルを圧縮中': 'Compressing {} files', '{} 件の変更を {} に公開しますか？': 'Publish {} change(s) to {}?',
  '{} 件を追加しました': 'Added {}', '{} 件（最新 100 件まで保持）': '{} (latest 100 kept)', '{}を更新しました': '{} updated',
  '· {} を検出': '· {} detected', '↓ ダウンロード': '↓ Download', '● 公開中': '● Live', '● 公開済み': '● Published',
  '● 成功': '● Success', '● 本番': '● Production', 'このコードを Surge の画面で確認': 'Confirm this code on Surge',
  'このトークンを失効させますか？': 'Revoke this token?',
  'このメールアドレスは登録済みです（パスワードが違います）': 'This email is already registered (wrong password)',
  'このリビジョンはもう取得できません': 'This revision is no longer available',
  'この値は一度しか表示されません': 'This value is shown only once', 'さらに表示（残り {}）': 'Show more ({} left)',
  'すでに追加されています': 'Already added', 'すべてのリビジョンが削除されます。': 'All revisions will be deleted.',
  'たった今': 'just now', 'と入力': 'to confirm', 'ひとつ先へ進める': 'Step forward', 'ひとつ前に戻す': 'Step back',
  'または ネームサーバーを ns1〜ns4.surge.world に変更': 'or change nameservers to ns1–ns4.surge.world',
  'またはクリックして選択': 'or click to choose', 'まだプロジェクトがありません': 'No projects yet',
  'まだ実行されていません': 'Not run yet', 'アカウント': 'Account', 'アカウントを作成': 'Create account',
  'アカウントを作成しました。確認メールを開いてください': 'Account created. Check your confirmation email',
  'アップロード': 'Upload', 'アップロード中 ({})': 'Uploading ({})', 'アナリティクス': 'Analytics', 'エラー ({})': 'Error ({})',
  'カスタム': 'Custom', 'キャッシュ': 'Cache', 'キャッシュを削除': 'Purge cache', 'キャッシュを削除しました': 'Cache purged',
  'キャンセル': 'Cancel', 'コピー': 'Copy', 'コピーしました': 'Copied', 'コピーに失敗しました ({})': 'Copy failed ({})',
  'コミット': 'Commit', 'コミットしました ({})。自動デプロイが始まります': 'Committed ({}). Auto-deploy is starting',
  'コミットメッセージ': 'Commit message', 'サイズ': 'Size', 'サイトを開く ↗': 'Open site ↗',
  'サイト全体や特定のパスに、パスワードやメールアドレスでのサインインを付けます。': 'Require a password or email sign-in for the whole site or specific paths.',
  'セッションが切れました': 'Session expired', 'ソースコード': 'Source code', 'ダウンロード': 'Download',
  'ダウンロードを開始しました': 'Download started', 'テンプレート': 'Template', 'デプロイ': 'Deployments',
  'デプロイがありません': 'No deployments', 'デプロイを開始しました': 'Deploy started', 'デプロイ用トークンを発行中': 'Issuing deploy token',
  'トークン': 'Tokens', 'トークンでログイン': 'Log in with token', 'トークンはありません': 'No tokens', 'トークンを作成': 'Create token',
  'トークンを作成 ↗': 'Create token ↗', 'トークン名': 'Token name', 'ドメイン': 'Domains', 'ドメインが正しくありません': 'Invalid domain',
  'ドメインを削除': 'Remove domain', 'ドメインを追加': 'Add domain', 'パスワード': 'Password', 'パスワードが一致しません': 'Passwords do not match',
  'パスワード保護': 'Password protection', 'パスワード（確認）': 'Password (confirm)', 'ビルドコマンド': 'Build command', 'ファイル': 'Files',
  'ファイルがありません': 'No files', 'ファイルのパス': 'File path', 'ファイルを読み込み中': 'Reading files', 'ファイルを読み込み中 {}{}': 'Reading files {}{}',
  'ファイルを選択': 'Select a file', 'フォルダをアップロードして最初のサイトを公開しましょう。': 'Upload a folder to publish your first site.',
  'フォルダをドロップ': 'Drop a folder', 'ブランチ': 'Branch', 'プラン': 'Plan', 'プレビューできないファイルです': 'This file cannot be previewed',
  'プロジェクト': 'Projects', 'プロジェクトを削除': 'Delete project', 'メール': 'Email', 'メールアドレス': 'Email',
  'メールアドレスが一致しません': 'Emails do not match', 'メールアドレス（確認）': 'Email (confirm)', 'メール確認待ち': 'Email not verified',
  'リダイレクト': 'Redirects', 'リポジトリ': 'Repository',
  'リモートに新しいコミットがあります。その上に重ねてコミットしますか？': 'The remote has new commits. Commit on top of them?',
  'リンクを取得できませんでした': 'Could not get the link', 'ルートから': 'From root', 'ルートディレクトリ': 'Root directory',
  'ログアウト': 'Log out', 'ログイン': 'Log in', 'ログインしました': 'Logged in', 'ワークフローをプレビュー': 'Preview workflow',
  'ワークフローを追加中': 'Adding workflow', '一致するプロジェクトはありません': 'No matching projects', '不正なリクエストです': 'Invalid request',
  '中止しました': 'Cancelled', '今すぐデプロイ': 'Deploy now', '任意': 'optional', '作成': 'Create', '先にデプロイしてください': 'Deploy first',
  '先にデプロイしてください。': 'Deploy first.', '公開': 'Publish', '公開しました': 'Published', '公開を確認できませんでした': 'Could not confirm the publish',
  '公開ディレクトリ': 'Publish directory', '公開中…': 'Publishing…', '再デプロイ': 'Redeploy', '再試行': 'Retry', '再読み込み': 'Reload',
  '{}分前': '{}m ago', '{}時間前': '{}h ago', '{}日前': '{}d ago', '切断': 'Disconnect', '削除': 'Delete', '削除しました': 'Deleted', '削除する': 'Delete',
  '前のデプロイに戻しました': 'Rolled back to the previous deploy', '前回失敗した {} ファイルを保持中': 'Holding {} files from the failed deploy',
  '取得できませんでした': 'Could not load', '取得できませんでした ({})': 'Could not load ({})', '取得に失敗しました ({})': 'Failed to load ({})',
  '古い URL を新しい URL に転送します（301 / 302 / 307）。': 'Forward old URLs to new ones (301 / 302 / 307).', '同期': 'Sync', '名前': 'Name',
  '圧縮後 {} はブラウザからの上限（約95MB）を超えています。Git 連携か Surge CLI を使ってください': 'Compressed size {} exceeds the browser limit (~95MB). Use Git or the Surge CLI',
  '失効しました': 'Revoked', '失敗': 'Failed', '失敗しました ({})': 'Failed ({})', '実行中': 'Running', '実行履歴': 'Runs', '待機': 'Standby',
  '戻る': 'Back', '承認を待っています': 'Waiting for approval', '接続': 'Connect', '接続してデプロイ': 'Connect & deploy',
  '接続しました。push で自動デプロイされます': 'Connected. Every push deploys automatically',
  '接続を解除しました（ワークフローはリポジトリに残ります）': 'Disconnected (the workflow stays in the repo)', '接続中のリポジトリ': 'Connected repository',
  '接続解除': 'Disconnect', '整形しました': 'Formatted', '整形できません:': 'Cannot format:', '新規': 'New', '新規デプロイ': 'New deploy',
  '新規ファイル': 'New file', '既存のアカウントにログインしました': 'Logged in to your existing account', '書き方 ↗': 'Syntax ↗', '有効': 'Active',
  '未保存の変更があります': 'Unsaved changes', '未設定': 'Not set', '本番にする': 'Promote', '本番を切り替えました': 'Production switched',
  '本番デプロイ': 'Production deploy', '検出中…': 'Detecting…', '概要': 'Overview',
  '権限: Contents・Secrets・Workflows の読み書き（Fine-grained token）': 'Permissions: read/write Contents, Secrets, Workflows (fine-grained token)',
  '次のデプロイへ進めました': 'Moved to the next deploy', '混み合っています。自動で再試行します': 'Busy. Retrying automatically', '準備中': 'Preparing',
  '無料': 'Free', '状態': 'Status', '現在: {}': 'Current: {}', '現在のデプロイをコピー中': 'Copying current deploy',
  '現在のファイルを取得できませんでした': 'Could not load current files', '現在のプラン': 'Current plan', '破棄': 'Discard', '確認のため': 'To confirm, type',
  '確認メールが届きます。未確認のうちは公開回数に制限があります。': 'You will get a confirmation email. Publishing is rate-limited until you verify.',
  '確認メールを送信しました': 'Confirmation email sent', '続ける': 'Continue', '続行': 'Continue', '訪問数': 'Visits', '設定': 'Settings',
  '証明書はまだありません': 'No certificates yet', '証明書を発行中': 'Issuing certificate', '試行回数が多すぎます。1時間ほど待ってください': 'Too many attempts. Wait about an hour',
  '該当なし': 'No results', '読み込み中…': 'Loading…', '読み込み失敗': 'Failed to load', '読み込めませんでした': 'Could not load', '追加': 'Add',
  '追加しました': 'Added', '追加しました（GitHub からのデプロイにも反映）': 'Added (also used by GitHub deploys)', '過去 {} 日': 'Last {} days',
  '開く ↗': 'Open ↗', '集計を取得中': 'Fetching stats', '静的サイト': 'Static site',

  'surge token で表示される値': 'The value shown by surge token', '検索': 'Search', '（ドメインを変えて再試行できます）': ' (you can retry with another domain)',
  'サイトをダウンロード': 'Download site', 'リビジョン': 'Revision', '公開者': 'Published by', 'ソース': 'Source', '訪問': 'Visits', 'ユニーク': 'Uniques',
  '{}の集計を表示中・更新しています': 'Showing stats from {} · refreshing', 'ファイルを検索': 'Search files', '整形': 'Format', '元に戻す': 'Revert',
  'リポジトリを接続': 'Connect repository', 'プライマリ': 'Primary', '再確認': 'Recheck', 'DNS プロバイダで次のレコードを設定': 'Add these records at your DNS provider',
  'タイプ': 'Type', '値': 'Value', '未解決': 'Unresolved', '残り {} 日': '{} days left', '保存して公開': 'Save & publish',
  'この機能は Surge Pro（$30/月）で使えます。課金してください': 'This is a Surge Pro feature ($30/mo). Please upgrade', 'アップグレード': 'Upgrade',
  'アップグレード ↗': 'Upgrade ↗', '変更 ↗': 'Change ↗', '確認済み': 'Verified', '未確認': 'Unverified', '確認メールを再送': 'Resend confirmation email',
  '支払いを管理 ↗': 'Manage billing ↗', 'Free プランのすべて': 'Everything in Free', '変更': 'Change', '失効': 'Revoke',
  'すべての Free プランの機能': 'Everything in Free',
  '# パス  許可する人\n/*         viewer:letmein\n/admin/*   you@example.com\n/drafts/*  *@example.com collaborators': '# path     who is allowed\n/*         viewer:letmein\n/admin/*   you@example.com\n/drafts/*  *@example.com collaborators',
  '# コード  元のパス  転送先\n301   /contact          /about\n301   /blog/:slug       /articles/:slug\n307   /code             https://github.com/you/repo': '# code  from              to\n301   /contact          /about\n301   /blog/:slug       /articles/:slug\n307   /code             https://github.com/you/repo',
};
export const lang = (() => { try { const v = localStorage.getItem('sg.lang'); if (v) return v; } catch {} return /^ja\b/i.test(navigator.language || '') ? 'ja' : 'en'; })();
export const locale = lang === 'ja' ? 'ja-JP' : 'en-US';
export function setLang(v) { localStorage.setItem('sg.lang', v); location.reload(); }
const exact = new Map(), pats = [];
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function addStrings(o) {
  for (const [k, v] of Object.entries(o)) {
    if (k.includes('{}')) pats.push([new RegExp('^' + k.split('{}').map(reEsc).join('(.*?)') + '$', 's'), v]);
    else exact.set(k, v);
  }
}
addStrings(EN);
const JP = /[\u3040-\u30ff\u4e00-\u9fff\uff01-\uff5e]/;
export function tr(s) {
  if (lang === 'ja' || !s || !JP.test(s)) return s;
  const lead = s.match(/^\s*/)[0], tail = s.match(/\s*$/)[0], t = s.trim();
  let r = exact.get(t);
  if (r == null) for (const [re, v] of pats) { const m = t.match(re); if (m) { let i = 1; r = v.replace(/\{\}/g, () => tr(m[i++] || '')); break; } }
  if (r == null) { (window.__i18nMiss ||= new Set()).add(t); return s; }
  return lead + r + tail;
}
const ATTRS = ['placeholder', 'title', 'aria-label'];
function walk(n) {
  if (n.nodeType === 3) { const v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; return; }
  if (n.nodeType !== 1 || n.tagName === 'SCRIPT' || n.tagName === 'STYLE' || n.tagName === 'TEXTAREA' && n.classList.contains('code-ed')) return;
  for (const a of ATTRS) if (n.hasAttribute(a)) { const o = n.getAttribute(a), v = tr(o); if (v !== o) n.setAttribute(a, v); }
  for (const c of n.childNodes) walk(c);
}
export function startI18n() {
  document.documentElement.lang = lang;
  if (lang === 'ja') return;
  const c = window.confirm.bind(window), p = window.prompt.bind(window), a = window.alert.bind(window);
  window.confirm = m => c(tr(m)); window.prompt = (m, d) => p(tr(m), d); window.alert = m => a(tr(m));
  walk(document.body);
  new MutationObserver(ms => { for (const m of ms) { if (m.type === 'characterData') walk(m.target); else if (m.type === 'attributes') walk(m.target); else m.addedNodes.forEach(walk); } })
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
