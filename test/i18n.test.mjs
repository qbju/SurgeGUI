import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = {
  value: 'zh-CN',
  getItem(key) { return key === 'sg.lang' ? this.value : null; },
  setItem(key, value) { if (key === 'sg.lang') this.value = value; },
};
Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true });
globalThis.window = {};

const { EN, ZH, lang, locale, nextLang, nextLangLabel, tr } = await import('../src/i18n.js');

const placeholderCount = value => (value.match(/\{\}/g) || []).length;

test('Simplified Chinese covers every English translation key', () => {
  assert.deepEqual(Object.keys(ZH).sort(), Object.keys(EN).sort());
  for (const key of Object.keys(EN)) {
    assert.equal(typeof ZH[key], 'string', `missing Chinese translation: ${key}`);
    assert.ok(ZH[key].length > 0, `empty Chinese translation: ${key}`);
    assert.equal(placeholderCount(ZH[key]), placeholderCount(key), `placeholder mismatch: ${key}`);
    assert.doesNotMatch(ZH[key], /[\u3040-\u30ff]/, `Japanese kana remains: ${key}`);
  }
});

test('Chinese locale is selected and UI text is translated', () => {
  assert.equal(lang, 'zh-CN');
  assert.equal(locale, 'zh-CN');
  assert.equal(tr('アカウントを作成しました。確認メールを開いてください'), '账户已创建，请查看确认邮件');
  assert.equal(tr('5 ノードが古いリビジョン'), '5 个节点的版本较旧');
});

test('language button cycles from Chinese back to Japanese', () => {
  assert.equal(nextLang(), 'ja');
  assert.equal(nextLangLabel(), '日本語');
});

test('browser language is used when no saved choice exists', async () => {
  localStorage.value = null;
  for (const [preferred, expected] of [['ja-JP', 'ja'], ['en-US', 'en'], ['zh-CN', 'zh-CN']]) {
    Object.defineProperty(globalThis, 'navigator', { value: { language: preferred }, configurable: true });
    const detected = await import(`../src/i18n.js?preferred=${preferred}`);
    assert.equal(detected.lang, expected, `preference ${preferred}`);
  }
  localStorage.value = 'zh-CN';
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true });
});

test('unknown Japanese text is preserved and recorded for localization review', () => {
  window.__i18nMiss = new Set();
  assert.equal(tr('未登録の表示文言'), '未登録の表示文言');
  assert.ok(window.__i18nMiss.has('未登録の表示文言'));
});

test('Japanese text in the app source is covered by a translation key', () => {
  const source = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const japaneseRuns = [...new Set(source.match(/[\u3040-\u30ff\u4e00-\u9fff]+/g) || [])];
  const uncovered = japaneseRuns.filter(run => !Object.keys(EN).some(key => key.includes(run)));
  assert.deepEqual(uncovered, []);
});
