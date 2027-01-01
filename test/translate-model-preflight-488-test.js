/* #488 AI 模型翻譯未啟動 llama.cpp 時先停止並跳「我的模型」（Node 核心）
   真因：validateConfig 只看偏好裡的模型名，上次啟動留下的名字
   也通過，llama.cpp 沒在跑仍送翻譯才連不上/久等。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Llm = require('../src/llm-core.js');
const I18n = require('../src/i18n-core.js');
let pass = 0;
function ok(name, fn) { fn(); pass++; console.log('PASS ' + name); }

const llamaCfg = Llm.normalizeConfig({ llmEngine: 'llama',
  llmLlamaModel: 'gemma-4-E2B.gguf',
  llmLlamaUrl: 'http://localhost:8080/v1' });
const apiCfg = Llm.normalizeConfig({ llmEngine: 'api',
  llmApiBaseUrl: 'https://api.example.com/v1',
  llmApiKey: 'test-key', llmApiModel: 'cloud-model' });
const ollamaCfg = Llm.normalizeConfig({ llmEngine: 'ollama',
  llmOllamaModel: 'qwen2.5:7b' });

ok('真因回歸：有模型名時 validateConfig 通過（所以需要前置檢查）', () => {
  assert.strictEqual(Llm.validateConfig(llamaCfg), null);
});

ok('llama 未啟動（running:false）擋下並給明確提示', () => {
  const r = Llm.translateModelPreflight(llamaCfg, 'ai',
    { running: false });
  assert(r && r.code === 'llama-not-running');
  assert(r.message.includes('已停止'));
  assert(r.message.includes('我的模型'));
  assert(r.message.includes('重新按翻譯'));
});

ok('llama 狀態查不到（null/undefined）也擋下，不假裝能翻', () => {
  assert(Llm.translateModelPreflight(llamaCfg, 'ai', null));
  assert(Llm.translateModelPreflight(llamaCfg, 'ai', undefined));
  assert(Llm.translateModelPreflight(llamaCfg, 'ai', {}));
});

ok('跑的是 Ollama 不是 llama 時仍擋（llama.cpp 未啟動）', () => {
  assert(Llm.translateModelPreflight(llamaCfg, 'ai',
    { running: true, kind: 'ollama', model: 'qwen2.5:7b' }));
});

ok('llama 使用中放行', () => {
  assert.strictEqual(Llm.translateModelPreflight(llamaCfg, 'ai',
    { running: true, kind: 'llama', model: 'gemma-4-E2B.gguf' }), null);
});

ok('Google/Bing 不受影響（未啟動模型也不擋）', () => {
  assert.strictEqual(Llm.translateModelPreflight(llamaCfg, 'google',
    { running: false }), null);
  assert.strictEqual(Llm.translateModelPreflight(llamaCfg, 'bing',
    null), null);
});

ok('雲端 API 已設定不誤擋', () => {
  assert.strictEqual(Llm.validateConfig(apiCfg), null);
  assert.strictEqual(Llm.translateModelPreflight(apiCfg, 'ai',
    { running: false }), null);
});

ok('Ollama 引擎不擋（不是 llama.cpp 未啟動問題）', () => {
  assert.strictEqual(Llm.translateModelPreflight(ollamaCfg, 'ai',
    { running: false }), null);
});

ok('尚未選 llama 模型也擋下跳我的模型（不只給文字提示）', () => {
  const cfg = Llm.normalizeConfig({ llmEngine: 'llama' });
  assert(Llm.validateConfig(cfg));
  assert(Llm.translateModelPreflight(cfg, 'ai', { running: false }));
});

ok('新提示字串英/俄 i18n 同步', () => {
  const zh = Llm.LLAMA_NOT_RUNNING_MESSAGE;
  assert(zh in I18n.DICT.en, 'en missing');
  assert(zh in I18n.DICT.ru, 'ru missing');
  assert(I18n.t('en', zh).includes('My Models'));
  assert(I18n.t('ru', zh).includes('Мои модели'));
});

ok('兩處翻譯入口都接同一前置檢查（靜態接線）', () => {
  const root = path.join(__dirname, '..');
  const v10 = fs.readFileSync(
    path.join(root, 'src/renderer/v10.js'), 'utf8');
  const tr = fs.readFileSync(
    path.join(root, 'src/renderer/translate-replace.js'), 'utf8');
  const mm = fs.readFileSync(
    path.join(root, 'src/renderer/model-manager.js'), 'utf8');
  assert(v10.includes('ensureAiTranslateModelReady'));
  assert(v10.includes("openPanel('mine')"));
  assert(tr.includes('ensureAiTranslateModelReady'));
  /* 翻譯取代檢查在收集段落之前（makeTranslatePreview 函式內） */
  const previewFn = tr.slice(tr.indexOf('async function makeTranslatePreview'));
  assert(previewFn.indexOf('ensureAiTranslateModelReady') <
    previewFn.indexOf('collectSegments(scope'));
  assert(mm.includes('function showTab'));
  assert(mm.includes('async function openPanel(tab)'));
});

console.log('\ntranslate-model-preflight-488-test: ' + pass +
  ' passed, 0 failed');
