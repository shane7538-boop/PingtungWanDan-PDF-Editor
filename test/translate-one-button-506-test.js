/* #506 翻譯一顆按鈕（split button）靜態回歸：
   舊三選一 radio 移除、兩處共用同一顆「翻譯」＋▾ 下拉、
   隱私提醒一行、英/俄字典齊、窄面板 CSS。
   執行：node test/translate-one-button-506-test.js */
const assert = require('assert');
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

const v10 = read('src/renderer/v10.js');
const tr = read('src/renderer/translate-replace.js');
const css = read('src/renderer/styles.css');
const I = require('../src/i18n-core.js');

/* 舊 radio 佔位完全移除 */
for (const [name, src] of [['v10', v10], ['translate-replace', tr]]) {
  ok(!src.includes('name="ai-translate-engine"'), name + ' 無舊 radio');
  ok(!src.includes('name="ai-tr-translate-engine"'),
    name + ' 無舊翻譯取代 radio');
  ok(!src.includes('ai-engine-pair'), name + ' 無舊三選一列');
}
ok(!css.includes('.ai-engine-pair'), 'CSS 無舊三選一樣式');

/* 共用 split button：主體翻譯＋標籤＋▾＋三選項下拉 */
ok(v10.includes('function translateSplitHtml'), '共用 split button 產生器');
ok(v10.includes("item('ai', 'AI 模型')"), '下拉含 AI 模型');
ok(v10.includes("item('google', 'Google 翻譯')"), '下拉含 Google');
ok(v10.includes("item('bing', 'Microsoft Bing 翻譯')"), '下拉含 Bing');
ok(v10.includes('data-engine-tag'), '按鈕顯示目前引擎標籤');
ok(v10.includes('aria-haspopup="menu"'), '▾ 有 menu 語意');
ok(v10.includes('role="menuitemradio"'), '選項為 menuitemradio');
ok(v10.includes("translateSplitHtml('ai-paste-run'"),
  '文字翻譯主體沿用 ai-paste-run');
ok(tr.includes("translateSplitHtml('ai-tr-plan'"),
  '翻譯取代主體沿用 ai-tr-plan');
ok(v10.includes('bindTranslateSplitButtons'), '下拉綁定函式');
ok(tr.includes('bindTranslateSplitButtons'), '翻譯取代綁定下拉');
/* 選了即記住、兩處同步走既有共用偏好 */
ok(v10.includes('setTranslateEngine(it.dataset.translateEngineOption)'),
  '下拉選擇即存共用偏好');
ok(v10.includes("querySelectorAll('[data-engine-tag]')"),
  '同步更新兩處標籤');
ok(v10.includes("querySelectorAll('[data-translate-engine-option]')"),
  '同步更新兩處打勾');

/* 保留既有功能入口 */
for (const id of ['ai-paste-translate', 'ai-lang-swap', 'ai-source-lang',
  'ai-lang'])
  ok(v10.includes(id), '文字翻譯保留 ' + id);
for (const id of ['ai-tr-cancel', 'ai-tr-run', 'ai-tr-lang-swap',
  'ai-tr-source-lang', 'ai-tr-lang'])
  ok(tr.includes(id), '翻譯取代保留 ' + id);
ok(tr.includes('ai-tr-retry-failed'), '保留重試失敗段');

/* 隱私提醒簡短一行，兩處都有 */
for (const [name, src] of [['v10', v10], ['translate-replace', tr]]) {
  ok(src.includes('文字會送到 Google（免費線上、免金鑰），機密文件請用 AI 模型（本機）。'),
    name + ' Google 隱私一行');
  ok(src.includes('文字會送到 Microsoft（免費線上）；免金鑰為非官方端點，可能限流或失效，機密文件請用 AI 模型（本機）。'),
    name + ' Bing 隱私一行');
  ok(src.includes('ai-bing-box'), name + ' Bing 金鑰欄位保留');
}

/* CSS：下拉定位、窄面板換行、深色用變數不寫死顏色 */
ok(css.includes('.ai-translate-split{position:relative'), 'split 定位');
ok(css.includes('.ai-translate-menu{position:absolute'), '下拉絕對定位');
ok(css.includes('max-width:min(260px,90vw)'), '下拉不超出視窗');
ok(css.includes('.ai-btn-row .ai-translate-split{flex:1 1 45%}'),
  '窄面板整組換行');
ok(css.includes('background:var(--card)'), '下拉/標籤用主題變數');
ok(css.includes('.ai-translate-engine-tag'), '引擎標籤樣式');

/* 新字串英/俄齊 */
for (const z of ['選擇翻譯方式',
  '文字會送到 Google（免費線上、免金鑰），機密文件請用 AI 模型（本機）。',
  '文字會送到 Microsoft（免費線上）；免金鑰為非官方端點，可能限流或失效，機密文件請用 AI 模型（本機）。',
  '（AI 模型請按「翻譯」整批重跑）',
  '，請重新按「翻譯」（段落會依新語言重新篩選）。']) {
  ok(z in I.DICT.en, 'en 字典：' + z);
  ok(z in I.DICT.ru, 'ru 字典：' + z);
}

console.log('translate-one-button-506: ' + n + ' pass / 0 fail');
