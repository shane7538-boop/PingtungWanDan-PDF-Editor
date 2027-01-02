/* #479 Bing 翻譯＋限流節流/退避重試/重試失敗段（真實滑鼠，mock 後端）
   執行：xvfb-run -a npx electron --no-sandbox test/ui-bing-translate-479-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const path = require('path');
const L = require('@cantoo/pdf-lib');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
const FIXTURE = path.join(ROOT, '.tmp', 'bing479-fixture.pdf');
async function makeFixture() {
  fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const p1 = doc.addPage([595, 842]);
  p1.drawText('Safety Guidelines', { x: 60, y: 760, size: 20, font });
  p1.drawText('Warning: read the safety guide before flight.',
    { x: 60, y: 700, size: 13, font });
  const p2 = doc.addPage([595, 842]);
  p2.drawText('Warranty terms apply to this product.',
    { x: 60, y: 700, size: 13, font });
  fs.writeFileSync(FIXTURE, await doc.save());
}
let prefs = { uiLanguage: 'zh-Hant', llmEngine: 'ollama',
  llmOllamaModel: 'test-model', llmTargetLang: 'zh-TW',
  llmSourceLang: 'auto', llmStream: false };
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
/* Google mock：Warning 段一直回 500（限流），其餘成功 */
let googleCalls = [];
ipcMain.handle('google-translate', async (_e, opts) => {
  googleCalls.push(opts);
  if (String(opts.text).includes('Warning'))
    throw new Error('Google 翻譯回應 500（可能被限流，稍後再試或改用 AI 模型）');
  return { text: 'Google譯文：' + opts.text.slice(0, 12),
    detectedLang: 'en', chunks: 1, backend: 'google' };
});
/* Bing mock：第一次呼叫回 500，之後成功（驗證退避自動重試） */
let bingCalls = [];
ipcMain.handle('bing-translate', async (_e, opts) => {
  bingCalls.push(opts);
  if (bingCalls.length === 1 ||
      String(opts.text).includes('ZZZFAIL'))
    throw new Error('Microsoft Bing 翻譯回應 500（非官方網頁端點，可能被限流或擋下）');
  return { text: 'Bing譯文：警告，飛行前請閱讀安全指南。',
    detectedLang: 'en', chunks: 1, backend: 'bing' };
});
ipcMain.handle('llm-chat', async () =>
  ({ text: '這是譯文。', backend: 'js' }));
for (const ch of ['pending-open', 'app-version', 'window-control',
  'open-external', 'open-pdf', 'open-files', 'save-pdf', 'save-file',
  'choose-folder', 'save-to-folder', 'url-to-pdf', 'encrypt-pdf',
  'sign-pdf', 'clipboard-read', 'clipboard-write-text',
  'clipboard-write-image', 'office-to-pdf', 'scanner-list',
  'scanner-scan', 'verify-signatures', 'tsa-request', 'open-app-folder',
  'watch-folder-start', 'watch-folder-stop', 'check-update',
  'rust-engine', 'web-search', 'email-document', 'save-overwrite',
  'html-to-pdf', 'open-folder', 'llm-test', 'model-search',
  'model-files', 'model-download', 'model-cancel', 'model-list',
  'model-start', 'model-stop', 'model-delete', 'model-status',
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
  async function waitFor(c, t = 40000) {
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
      if (!e) return null; e.scrollIntoView({block:'center'});
      const r = e.getBoundingClientRect();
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
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await sleep(2400);
  await click('#side-tabs button[data-side="ai"]');
  await click('#ai-dock-max');
  await click('[data-ai-tab="summary"]');
  /* 選 Bing：兩處同步、隱私/非官方提示、金鑰欄位出現 */
  await click('#ai-translate-engine-btn');
  check('點選 Bing 翻譯', await click(
    '#ai-tab-summary [data-translate-engine-option="bing"]'));
  await sleep(400);
  let m = await ev(`(() => ({
    b: document.querySelector(
      '#ai-tab-summary [data-translate-engine-option="bing"]')
      .getAttribute('aria-checked') === 'true',
    trb: document.querySelector(
      '#ai-tab-translate [data-translate-engine-option="bing"]')
      .getAttribute('aria-checked') === 'true',
    note: !document.querySelector('#ai-bing-note').hidden,
    noteText: document.querySelector('#ai-bing-note').textContent,
    trnote: !document.querySelector('#ai-tr-bing-note').hidden,
    keyBox: ![...document.querySelectorAll('.ai-bing-box')]
      .some(e => e.hidden),
    gnote: document.querySelector('#ai-google-note').hidden }))()`);
  check('選 Bing 兩處同步並顯示送出/非官方提示與金鑰欄位',
    m.b && m.trb && m.note && m.trnote && m.keyBox && m.gnote &&
    m.noteText.includes('Microsoft') && m.noteText.includes('非官方') &&
    m.noteText.includes('機密'),
    JSON.stringify(m));
  check('偏好記住 Bing', prefs.translateEngine === 'bing',
    JSON.stringify(prefs.translateEngine));
  /* 填 Azure 金鑰：存偏好、翻譯取代處欄位同步 */
  await click('#ai-bing-key');
  for (const ch of 'test-azure-key')
    wc.sendInputEvent({ type: 'char', keyCode: ch });
  await click('#ai-bing-region'); // 失焦觸發 change
  await sleep(500);
  m = await ev(`(() => ({
    trKey: document.querySelector('#ai-tr-bing-key').value }))()`);
  check('Azure 金鑰儲存並同步到翻譯取代欄位',
    prefs.bingApiKey === 'test-azure-key' &&
    m.trKey === 'test-azure-key',
    JSON.stringify({ saved: prefs.bingApiKey, trKey: m.trKey }));
  /* 清掉金鑰回到免金鑰（mock 不驗金鑰，順便驗清除路徑） */
  await ev(`(() => { const e = document.querySelector('#ai-bing-key');
    e.value = ''; e.dispatchEvent(new Event('change')); })()`);
  await sleep(400);
  check('清除 Azure 金鑰', !prefs.bingApiKey,
    JSON.stringify(prefs.bingApiKey));
  /* 貼上文字用 Bing 翻譯：第一次 500 自動退避重試後成功，
     不用啟動模型 */
  await ev(`document.querySelector('#ai-paste-input').value =
    'Warning: read the safety guide before flight.'`);
  await click('#ai-paste-run');
  check('Bing 貼上翻譯 500 後自動重試成功', await waitFor(
    `document.querySelector('#ai-result').value.includes('Bing譯文')`),
    'bingCalls=' + bingCalls.length);
  check('Bing 重試確實送了兩次', bingCalls.length === 2,
    'bingCalls=' + bingCalls.length);
  /* 長文多段：第二段一直失敗時成功段保留、失敗段明示，
     不整批丟棄 */
  await ev(`document.querySelector('#ai-paste-input').value =
    'Hello world. '.repeat(80) + 'ZZZFAIL'`);
  await click('#ai-paste-run');
  check('Bing 長文一段失敗保留成功段並標示失敗段', await waitFor(
    `document.querySelector('#ai-result').value.includes('Bing譯文') &&
     document.querySelector('#ai-result').value.includes('段翻譯失敗')`,
    60000));
  /* 翻譯取代：Google 批次，Warning 段一直 500 → 退避重試後
     標失敗段，出現「重試失敗段」按鈕，成功段保留 */
  await ev(`(async () => {
    const f = await window.api.readFilePath(${JSON.stringify(FIXTURE)});
    await window.AppBridge.openDocument(f.name, f.bytes, f.path, false);
  })()`);
  await waitFor('window.AppBridge.pages.length===2');
  await sleep(500);
  await click('[data-ai-tab="translate"]');
  await click('#ai-tr-translate-engine-btn');
  await click('#ai-tab-translate [data-translate-engine-option="google"]');
  await sleep(300);
  await ev(`document.querySelector('#ai-tr-scope').value='doc'`);
  await click('#ai-tr-plan');
  check('Google 批次完成（失敗段標記）', await waitFor(
    `!!document.querySelector('#ai-tr-retry-failed')`, 60000),
    await ev(`document.querySelector('#ai-tr-status').textContent`));
  m = await ev(`(() => ({
    status: document.querySelector('#ai-tr-status').textContent,
    picks: document.querySelectorAll('.ai-tr-pick').length,
    texts: [...document.querySelectorAll('.ai-tr-text')]
      .map(t => t.value),
    retryText: document.querySelector('#ai-tr-retry-failed')
      .textContent }))()`);
  check('進度/結果顯示成功與失敗數、重試按鈕含失敗段數',
    m.picks === 3 && m.status.includes('成功 2') &&
    m.status.includes('失敗 1') && m.retryText.includes('1'),
    JSON.stringify(m));
  const warningCalls = googleCalls
    .filter(c => String(c.text).includes('Warning')).length;
  check('失敗段已自動退避重試（共送 4 次）', warningCalls === 4,
    'warningCalls=' + warningCalls +
    ' googleCalls=' + googleCalls.length);
  /* 切 Bing 當備援，按「重試失敗段」只重跑失敗段 */
  await click('#ai-tr-translate-engine-btn');
  await click('#ai-tab-translate [data-translate-engine-option="bing"]');
  await sleep(300);
  const bingBefore = bingCalls.length;
  await click('#ai-tr-retry-failed');
  check('重試失敗段成功、按鈕消失', await waitFor(
    `!document.querySelector('#ai-tr-retry-failed') &&
     [...document.querySelectorAll('.ai-tr-text')]
       .some(t => t.value.includes('Bing譯文'))`, 30000),
    await ev(`document.querySelector('#ai-tr-status').textContent`));
  const retryCalls = bingCalls.slice(bingBefore);
  check('重試只送失敗段（1 段、Warning 原文）',
    retryCalls.length === 1 &&
    String(retryCalls[0].text).includes('Warning'),
    JSON.stringify(retryCalls));
  m = await ev(`(() => ({
    status: document.querySelector('#ai-tr-status').textContent,
    texts: [...document.querySelectorAll('.ai-tr-text')]
      .map(t => t.value) }))()`);
  check('重試結果顯示成功數、成功段譯文保留',
    m.status.includes('成功 1') &&
    m.texts.filter(t => t.includes('Google譯文')).length === 2 &&
    m.texts.some(t => t.includes('Bing譯文')),
    JSON.stringify(m));
  check('無主控台錯誤', errs.length === 0,
    errs.slice(0, 3).join(' | '));
  console.log(`\nui-bing-translate-479-test: ${pass} passed, ${fail} failed`);
  app.exit(fail ? 1 : 0);
});
