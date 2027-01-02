/* #488 AI 模型翻譯未啟動 llama.cpp：先停止並跳「我的模型」
   （真實滑鼠/鍵盤，mock 後端、自產測試 PDF）
   執行：xvfb-run -a npx electron --no-sandbox \
     test/ui-translate-model-preflight-488-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const path = require('path');
const L = require('@cantoo/pdf-lib');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
const FIXTURE = path.join(ROOT, '.tmp', 'preflight488-fixture.pdf');
async function makeFixture() {
  fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const p = doc.addPage([595, 842]);
  p.drawText('Safety Guidelines', { x: 60, y: 760, size: 20, font });
  p.drawText('Warning: read the safety guide before flight.',
    { x: 60, y: 700, size: 13, font });
  fs.writeFileSync(FIXTURE, await doc.save());
}
let prefs = { uiLanguage: 'zh-Hant', llmEngine: 'llama',
  llmLlamaModel: 'model-a.gguf',
  llmLlamaUrl: 'http://localhost:8080/v1',
  llmTargetLang: 'zh-TW', llmSourceLang: 'auto', llmStream: false,
  translateEngine: 'ai' };
let inference = { running: false };
let llmCalls = 0, googleCalls = 0, bingCalls = 0, statusDelay = 0;
ipcMain.handle('store-get', async () => ({ prefs }));
ipcMain.handle('store-set', async (_e, d) => {
  if (d && d.prefs) prefs = d.prefs; return d;
});
ipcMain.handle('read-file-path', async (_e, p) => fs.existsSync(p)
  ? { name: 'manual.pdf', path: p,
      bytes: new Uint8Array(fs.readFileSync(p)) } : null);
ipcMain.handle('read-font', async () =>
  new Uint8Array(fs.readFileSync(
    path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () =>
  new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
ipcMain.handle('model-status', async () => {
  if (statusDelay) await new Promise(r => setTimeout(r, statusDelay));
  return { dir: '/tmp/models',
  inference,
  llamaServer: { found: true, path: '/tmp/llama-server',
    source: '本程式內建', filesOk: true, missingFiles: [] },
  ollama: { running: false, url: 'http://localhost:11434', models: [] },
  llamaRuntime: {}, gpus: [] }; });
ipcMain.handle('model-list', async () => ({ dir: '/tmp/models',
  recommended: [],
  models: [{ name: 'model-a.gguf', repoId: 'org/a',
    repoFolder: 'org__a', size: 2000000000, partial: false,
    path: '/tmp/models/org__a/model-a.gguf' }] }));
ipcMain.handle('llm-chat', async (_e, req) => {
  llmCalls++;
  const user = req.messages[req.messages.length - 1].content;
  const segs = [...String(user).matchAll(/\[(p\d+b\d+(?:s\d+)?)\]\n([^\n]+)/g)];
  if (segs.length)
    return { text: JSON.stringify({ translations: segs.map(m =>
      ({ id: String(segs.indexOf(m) + 1),
        text: ['安全指南', '飛行前請閱讀安全指南'][segs.indexOf(m)] || '這是譯文內容' })) }), backend: 'js' };
  return { text: 'AI譯文：飛行前請閱讀安全指南。', backend: 'js' };
});
ipcMain.handle('google-translate', async (_e, opts) => {
  googleCalls++;
  return { text: 'Google譯文：' + String(opts.text).slice(0, 12),
    detectedLang: 'en', chunks: 1, backend: 'google' };
});
ipcMain.handle('bing-translate', async () => {
  bingCalls++;
  return { text: 'Bing譯文：飛行前請閱讀安全指南。',
    detectedLang: 'en', chunks: 1, backend: 'bing' };
});
for (const ch of ['pending-open', 'app-version', 'window-control',
  'open-external', 'open-pdf', 'open-files', 'save-pdf', 'save-file',
  'choose-folder', 'save-to-folder', 'url-to-pdf', 'encrypt-pdf',
  'sign-pdf', 'clipboard-read', 'clipboard-write-text',
  'clipboard-write-image', 'office-to-pdf', 'scanner-list',
  'scanner-scan', 'verify-signatures', 'tsa-request', 'open-app-folder',
  'watch-folder-start', 'watch-folder-stop', 'check-update',
  'rust-engine', 'web-search', 'email-document', 'save-overwrite',
  'html-to-pdf', 'open-folder', 'llm-test', 'model-search',
  'model-files', 'model-download', 'model-cancel',
  'model-start', 'model-stop', 'model-delete',
  'model-runtime-install', 'ocr-start', 'ocr-recognize', 'ocr-cancel',
  'list-printers', 'print-pdf', 'print-html', 'open-image',
  'llm-chat-cancel'])
  ipcMain.handle(ch, async () => null);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('PASS ' + name +
    (detail ? ' — ' + detail : '')); }
  else { fail++; console.log('FAIL ' + name +
    (detail ? ' — ' + detail : '')); }
}
app.whenReady().then(async () => {
  await makeFixture();
  const win = new BrowserWindow({ width: 1500, height: 950, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  const errs = [];
  win.webContents.on('console-message',
    (_e, l, m) => { if (l >= 3) errs.push(m); });
  const wc = win.webContents;
  const ev = c => wc.executeJavaScript(c, true);
  async function waitFor(c, t = 30000) {
    const t0 = Date.now();
    while (Date.now() - t0 < t) {
      try { if (await ev(c)) return true; } catch (e) { /* retry */ }
      await sleep(200);
    }
    return false;
  }
  async function click(sel) {
    const pt = await ev(`(() => {
      const e = document.querySelector(${JSON.stringify(sel)});
      if (!e) return null;
      let r = e.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight ||
          r.right < 0 || r.left > innerWidth) {
        e.scrollIntoView({block:'center'});
        r = e.getBoundingClientRect();
      }
      return { x: Math.round(r.left + r.width/2),
        y: Math.round(r.top + r.height/2) }; })()`);
    if (!pt) return false;
    await sleep(150);
    wc.sendInputEvent({ type: 'mouseMove', x: pt.x, y: pt.y });
    wc.sendInputEvent({ type: 'mouseDown', x: pt.x, y: pt.y,
      button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: pt.x, y: pt.y,
      button: 'left', clickCount: 1 });
    await sleep(600); return true;
  }
  async function closeMm() {
    for (let i = 0; i < 3; i++) {
      await click('#mm-close');
      if (await waitFor(
        `document.querySelector('#mm-back').hidden`, 3000)) return true;
    }
    return false;
  }
  const mmState = () => ev(`(() => {
    const back = document.querySelector('#mm-back');
    const mine = document.querySelector('[data-mm-pane="mine"]');
    const tab = document.querySelector('[data-mm-tab="mine"]');
    return { open: !!(back && !back.hidden),
      mineVisible: !!(mine && !mine.hidden),
      mineSelected: !!(tab && tab.getAttribute('aria-selected') === 'true'),
      progress: (document.querySelector('#ai-progress') || {}).textContent || '',
      trStatus: (document.querySelector('#ai-tr-status') || {}).textContent || '',
      paste: (document.querySelector('#ai-paste-input') || {}).value || '',
      result: (document.querySelector('#ai-result') || {}).value || '' };
  })()`);
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await sleep(2400);
  await click('#side-tabs button[data-side="ai"]');
  await click('#ai-dock-max');
  await click('[data-ai-tab="summary"]');
  /* 真實鍵盤輸入貼上文字 */
  await click('#ai-paste-input');
  for (const ch of 'Warning: read the safety guide.')
    wc.sendInputEvent({ type: 'char', keyCode: ch });
  await sleep(300);

  /* 1) AI 模型 + llama 未啟動：停止、不送 llmChat、跳我的模型 */
  await click('#ai-paste-run');
  check('未啟動點翻譯跳出模型管理「我的模型」', await waitFor(
    `(() => { const b = document.querySelector('#mm-back');
      const mine = document.querySelector('[data-mm-pane="mine"]');
      return b && !b.hidden && mine && !mine.hidden; })()`));
  let m = await mmState();
  check('明確提示已停止並請選模型啟動後重新按翻譯',
    m.progress.includes('已停止') && m.progress.includes('我的模型') &&
    m.progress.includes('重新按翻譯'), m.progress);
  check('未送出 AI 翻譯請求、貼上文字保留',
    llmCalls === 0 && m.paste.includes('Warning'),
    'llmCalls=' + llmCalls + ' paste=' + m.paste);
  check('「我的模型」頁籤為選取狀態', m.mineSelected);
  /* 複驗小修：AI 面板放大時模型管理須在最上層，關閉鈕點得到 */
  const atClose = await ev(`(() => {
    const c = document.querySelector('#mm-close');
    const r = c.getBoundingClientRect();
    const el = document.elementFromPoint(
      r.left + r.width / 2, r.top + r.height / 2);
    return el ? (el.id || el.tagName) : 'none'; })()`);
  check('「我的模型」在 AI 放大面板之上、關閉鈕可點',
    atClose === 'mm-close', 'atPoint=' + atClose);


  /* 2) Google 不被擋（模型仍未啟動） */
  await closeMm();
  await sleep(300);
  await click('#ai-translate-engine-btn');
  await click('#ai-tab-summary [data-translate-engine-option="google"]');
  await click('#ai-paste-run');
  check('Google 翻譯不需本機模型、正常完成', await waitFor(
    `document.querySelector('#ai-result').value.includes('Google譯文')`),
    'googleCalls=' + googleCalls);
  m = await mmState();
  check('Google 翻譯沒有跳模型管理', !m.open && llmCalls === 0,
JSON.stringify(m));

  /* 3) Bing 不被擋 */
  await click('#ai-translate-engine-btn');
  await click('#ai-tab-summary [data-translate-engine-option="bing"]');
  await click('#ai-paste-run');
  check('Bing 翻譯不需本機模型、正常完成', await waitFor(
    `document.querySelector('#ai-result').value.includes('Bing譯文')`),
    'bingCalls=' + bingCalls);
  m = await mmState();
  check('Bing 翻譯沒有跳模型管理', !m.open && llmCalls === 0);

  /* 4) 已啟動（mock 使用中）：AI 翻譯正常 */
  inference = { running: true, kind: 'llama',
    model: 'model-a.gguf', port: 8080 };
  await click('#ai-translate-engine-btn');
  await click('#ai-tab-summary [data-translate-engine-option="ai"]');
  await click('#ai-paste-run');
  check('模型使用中 AI 翻譯正常完成', await waitFor(
    `document.querySelector('#ai-result').value.includes('AI譯文')`),
    'llmCalls=' + llmCalls);
  m = await mmState();
  check('模型使用中沒有跳模型管理', !m.open && llmCalls === 1);

  /* 5) 雲端 API 已設定：llama 未啟動也不誤擋 */
  inference = { running: false };
  await ev(`(() => { const p = window.AppBridge.store.prefs;
    p.llmEngine = 'api';
    p.llmApiBaseUrl = 'https://api.example.com/v1';
    p.llmApiKey = 'test-key'; p.llmApiModel = 'cloud-model';
    return window.api.storeSet({ prefs: p }); })()`);
  await click('#ai-paste-run');
  check('雲端 API 已設定時 AI 翻譯不被擋', await waitFor(
    `document.querySelector('#ai-progress').textContent.includes('完成')`),
    'llmCalls=' + llmCalls);
  m = await mmState();
  check('雲端 API 沒有跳模型管理', !m.open && llmCalls === 2);

  /* 6) 翻譯取代：AI + 未啟動同樣停止並跳我的模型 */
  await ev(`(() => { const p = window.AppBridge.store.prefs;
    p.llmEngine = 'llama'; return window.api.storeSet({ prefs: p }); })()`);
  await ev(`(async () => {
    const f = await window.api.readFilePath(${JSON.stringify(FIXTURE)});
    await window.AppBridge.openDocument(f.name, f.bytes, f.path, false);
  })()`);
  await waitFor('window.AppBridge.pages.length===1');
  await sleep(500);
  await click('[data-ai-tab="translate"]');
  await click('#ai-tr-translate-engine-btn');
  await click('#ai-tab-translate [data-translate-engine-option="ai"]');
  const llmBefore = llmCalls;
  await click('#ai-tr-plan');
  check('翻譯取代未啟動跳出「我的模型」', await waitFor(
    `(() => { const b = document.querySelector('#mm-back');
      const mine = document.querySelector('[data-mm-pane="mine"]');
      return b && !b.hidden && mine && !mine.hidden; })()`));
  m = await mmState();
  check('翻譯取代明確提示已停止、未送請求',
    m.trStatus.includes('已停止') && llmCalls === llmBefore,
    m.trStatus + ' llmCalls=' + llmCalls);

  /* 7) 翻譯取代 Google 不被擋 */
  await closeMm();
  await sleep(300);
  await click('#ai-tr-translate-engine-btn');
  await click('#ai-tab-translate [data-translate-engine-option="google"]');
  await click('#ai-tr-plan');
  check('翻譯取代 Google 正常產生預覽', await waitFor(
    `document.querySelectorAll('.ai-tr-pick').length > 0 &&
     document.querySelector('#ai-tr-status').textContent.includes('翻譯完成')`,
    40000),
    await ev(`document.querySelector('#ai-tr-status').textContent`));

  /* 8) 翻譯取代模型使用中正常 */
  inference = { running: true, kind: 'llama',
    model: 'model-a.gguf', port: 8080 };
  await click('#ai-tr-translate-engine-btn');
  await click('#ai-tab-translate [data-translate-engine-option="ai"]');
  await click('#ai-tr-plan');
  check('翻譯取代模型使用中正常產生預覽', await waitFor(
    `document.querySelectorAll('.ai-tr-pick').length > 0 &&
     [...document.querySelectorAll('.ai-tr-text')]
       .some(t => t.value.includes('安全指南')) &&
     document.querySelector('#ai-tr-status').textContent.includes('翻譯完成')`,
    40000),
    await ev(`document.querySelector('#ai-tr-status').textContent`));
  m = await mmState();
  check('翻譯取代使用中沒有跳模型管理', !m.open);

  /* 9) 複驗小修：狀態查詢慢時連點翻譯取代只送一次請求 */
  statusDelay = 900;
  const llmBeforeRace = llmCalls;
  for (let i = 0; i < 3; i++) {
    const pt = await ev(`(() => {
      const e = document.querySelector('#ai-tr-plan');
      const r = e.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2),
        y: Math.round(r.top + r.height / 2) }; })()`);
    wc.sendInputEvent({ type: 'mouseMove', x: pt.x, y: pt.y });
    wc.sendInputEvent({ type: 'mouseDown', x: pt.x, y: pt.y,
      button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: pt.x, y: pt.y,
      button: 'left', clickCount: 1 });
    await sleep(120);
  }
  await waitFor(
    `document.querySelector('#ai-tr-status').textContent.includes('翻譯完成')`,
    40000);
  await sleep(2500);
  statusDelay = 0;
  check('連點翻譯取代只送一次請求（檢查期間不上鎖會送三次）',
    llmCalls - llmBeforeRace === 1,
    'delta=' + (llmCalls - llmBeforeRace));

  check('無主控台錯誤', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`\nui-translate-model-preflight-488-test: ${pass} passed, ${fail} failed`);
  app.exit(fail ? 1 : 0);
});
