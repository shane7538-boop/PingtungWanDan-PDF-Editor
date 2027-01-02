/* #506 翻譯一顆按鈕（split button）：主體直接用記住的引擎翻譯，
   ▾ 下拉選 AI/Google/Bing、選了即記住、兩處同步、標籤顯示引擎、
   隱私提醒一行、窄面板不重疊、深色對比（真實滑鼠/鍵盤，mock 後端）。
   執行：xvfb-run -a npx electron --no-sandbox \
     test/ui-translate-one-button-506-test.js
   SHOT=/path/out.png 時另存實作截圖（給 wang 看，不上 GitHub）。 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const path = require('path');
const L = require('@cantoo/pdf-lib');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
const FIXTURE = path.join(ROOT, '.tmp', 'onebtn506-fixture.pdf');
async function makeFixture() {
  fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const p1 = doc.addPage([595, 842]);
  p1.drawText('Warning: read the safety guide before flight.',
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
let googleCalls = [], bingCalls = [], llmCalls = 0;
ipcMain.handle('google-translate', async (_e, opts) => {
  googleCalls.push(opts);
  return { text: 'Google譯文：飛行前請閱讀安全指南。',
    detectedLang: 'en', chunks: 1, backend: 'google' };
});
ipcMain.handle('bing-translate', async (_e, opts) => {
  bingCalls.push(opts);
  return { text: 'Bing譯文：飛行前請閱讀安全指南。',
    detectedLang: 'en', chunks: 1, backend: 'bing' };
});
ipcMain.handle('llm-chat', async () => {
  llmCalls++;
  return { text: 'AI譯文。', backend: 'js' };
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
    await sleep(500); return true;
  }
  function key(keyCode) {
    wc.sendInputEvent({ type: 'keyDown', keyCode });
    wc.sendInputEvent({ type: 'keyUp', keyCode });
  }
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await sleep(2400);
  await click('#side-tabs button[data-side="ai"]');
  await click('#ai-dock-max');
  await click('[data-ai-tab="summary"]');
  /* 舊三選一 radio 已移除；一顆「翻譯」＋引擎標籤＋▾ */
  let m = await ev(`(() => ({
    radios: document.querySelectorAll(
      'input[name="ai-translate-engine"],' +
      'input[name="ai-tr-translate-engine"]').length,
    mainText: document.querySelector('#ai-paste-run').textContent.trim(),
    tag: document.querySelector('#ai-paste-run [data-engine-tag]')
      .textContent,
    arrow: !!document.querySelector('#ai-translate-engine-btn'),
    trTag: document.querySelector('#ai-tr-plan [data-engine-tag]')
      .textContent,
    pasteBtn: !!document.querySelector('#ai-paste-translate'),
    swap: !!document.querySelector('#ai-lang-swap'),
    srcAuto: document.querySelector('#ai-source-lang').value }))()`);
  check('舊 radio 移除，文字翻譯/翻譯取代各一顆翻譯按鈕＋標籤 AI',
    m.radios === 0 && m.mainText.includes('翻譯') && m.tag === 'AI' &&
    m.trTag === 'AI' && m.arrow && m.pasteBtn && m.swap &&
    m.srcAuto === 'auto', JSON.stringify(m));
  /* ▾ 開下拉：三個選項、目前 AI 打勾、aria-expanded */
  await click('#ai-translate-engine-btn');
  m = await ev(`(() => {
    const menu = document.querySelector(
      '#ai-tab-summary .ai-translate-menu');
    return { open: !menu.hidden,
      expanded: document.querySelector('#ai-translate-engine-btn')
        .getAttribute('aria-expanded'),
      opts: [...menu.querySelectorAll('[data-translate-engine-option]')]
        .map(o => o.dataset.translateEngineOption + ':' +
          o.getAttribute('aria-checked')) }; })()`);
  check('▾ 下拉有 AI/Google/Bing 三選項且 AI 打勾',
    m.open && m.expanded === 'true' &&
    m.opts.join(',') === 'ai:true,google:false,bing:false',
    JSON.stringify(m));
  /* 選 Google：即記住、兩處標籤同步、隱私一行、選單關閉 */
  await click('#ai-tab-summary [data-translate-engine-option="google"]');
  await sleep(400);
  m = await ev(`(() => ({
    tag: document.querySelector('#ai-paste-run [data-engine-tag]')
      .textContent,
    trTag: document.querySelector('#ai-tr-plan [data-engine-tag]')
      .textContent,
    menuHidden: document.querySelector(
      '#ai-tab-summary .ai-translate-menu').hidden,
    note: !document.querySelector('#ai-google-note').hidden,
    noteText: document.querySelector('#ai-google-note').textContent,
    trNote: !document.querySelector('#ai-tr-google-note').hidden,
    focusMain: document.activeElement.id }))()`);
  check('選 Google 即記住、兩處同步、隱私提醒看得到',
    m.tag === 'Google' && m.trTag === 'Google' && m.menuHidden &&
    m.note && m.trNote && m.noteText.includes('送到 Google') &&
    m.noteText.includes('機密') && prefs.translateEngine === 'google' &&
    m.focusMain === 'ai-paste-run', JSON.stringify(m));
  /* 主體直接翻譯：不用再選方式，走 Google mock */
  await ev(`document.querySelector('#ai-paste-input').value =
    'Warning: read the safety guide before flight.'`);
  await click('#ai-paste-run');
  check('按「翻譯」主體直接用記住的 Google 翻譯', await waitFor(
    `document.querySelector('#ai-result').value.includes('Google譯文')`),
    'googleCalls=' + googleCalls.length + ' llmCalls=' + llmCalls);
  /* 鍵盤：▾ ArrowDown 開選單聚焦目前項，再 ArrowDown+Enter 選 Bing */
  await ev(`document.querySelector('#ai-translate-engine-btn').focus()`);
  key('Down'); await sleep(300);
  m = await ev(`(() => ({
    open: !document.querySelector('#ai-tab-summary .ai-translate-menu')
      .hidden,
    focused: document.activeElement.dataset.translateEngineOption }))()`);
  check('鍵盤 ArrowDown 開下拉並聚焦目前引擎',
    m.open && m.focused === 'google', JSON.stringify(m));
  key('Down'); await sleep(200);
  key('Return'); await sleep(500);
  m = await ev(`(() => ({
    tag: document.querySelector('#ai-paste-run [data-engine-tag]')
      .textContent,
    trTag: document.querySelector('#ai-tr-plan [data-engine-tag]')
      .textContent,
    note: !document.querySelector('#ai-bing-note').hidden,
    noteText: document.querySelector('#ai-bing-note').textContent,
    keyBox: ![...document.querySelectorAll('.ai-bing-box')]
      .some(e => e.hidden),
    gnoteHidden: document.querySelector('#ai-google-note').hidden }))()`);
  check('鍵盤選 Bing：標籤同步、隱私/非官方提醒、金鑰欄位出現',
    m.tag === 'Bing' && m.trTag === 'Bing' && m.note && m.keyBox &&
    m.gnoteHidden && m.noteText.includes('Microsoft') &&
    m.noteText.includes('非官方') &&
    prefs.translateEngine === 'bing', JSON.stringify(m));
  /* Esc 與點外面關閉下拉 */
  await click('#ai-translate-engine-btn');
  key('Escape'); await sleep(300);
  check('Esc 關閉下拉', await ev(
    `document.querySelector('#ai-tab-summary .ai-translate-menu').hidden`));
  await click('#ai-translate-engine-btn');
  await click('#ai-paste-input');
  check('點下拉外面關閉下拉', await ev(
    `document.querySelector('#ai-tab-summary .ai-translate-menu').hidden`));
  /* 翻譯取代：主體直接用 Bing 產生預覽，取消/執行鈕保留 */
  await ev(`(async () => {
    const f = await window.api.readFilePath(${JSON.stringify(FIXTURE)});
    await window.AppBridge.openDocument(f.name, f.bytes, f.path, false);
  })()`);
  await waitFor('window.AppBridge.pages.length===1');
  await sleep(500);
  await click('#side-tabs button[data-side="ai"]');
  await click('#ai-dock-max');
  await click('[data-ai-tab="translate"]');
  m = await ev(`(() => ({
    mainText: document.querySelector('#ai-tr-plan').textContent.trim(),
    cancel: !!document.querySelector('#ai-tr-cancel'),
    run: !!document.querySelector('#ai-tr-run'),
    swap: !!document.querySelector('#ai-tr-lang-swap') }))()`);
  check('翻譯取代一顆翻譯按鈕，取消/執行/⇄ 保留',
    m.mainText.includes('翻譯') && m.mainText.includes('Bing') &&
    m.cancel && m.run && m.swap, JSON.stringify(m));
  await click('#ai-tr-plan');
  check('翻譯取代按主體直接用 Bing 產生預覽', await waitFor(
    `document.querySelectorAll('.ai-tr-pick').length > 0 &&
     [...document.querySelectorAll('.ai-tr-text')]
       .some(t => t.value.includes('Bing譯文'))`, 40000),
    'bingCalls=' + bingCalls.length);
  /* 截圖（給 wang）：文字翻譯頁、選 Google、下拉開著 */
  if (process.env.SHOT) {
    await click('[data-ai-tab="summary"]');
    await click('#ai-translate-engine-btn');
    await click('#ai-tab-summary [data-translate-engine-option="google"]');
    await sleep(400);
    await click('#ai-translate-engine-btn');
    await sleep(400);
    const img = await wc.capturePage();
    fs.mkdirSync(path.dirname(process.env.SHOT), { recursive: true });
    fs.writeFileSync(process.env.SHOT, img.toPNG());
    console.log('SHOT ' + process.env.SHOT);
    key('Escape');
  }
  /* 窄視窗：按鈕不重疊、不超出面板，下拉不超出視窗 */
  await click('[data-ai-tab="summary"]');
  win.setSize(1000, 900); /* dock 收窄為 320px（media query） */
  await sleep(800);
  await click('#ai-translate-engine-btn');
  await sleep(300);
  m = await ev(`(() => {
    const r = s => document.querySelector(s).getBoundingClientRect();
    const split = r('#ai-tab-summary .ai-translate-split');
    const paste = r('#ai-paste-translate');
    const menu = r('#ai-tab-summary .ai-translate-menu');
    const overlap = !(split.right <= paste.left ||
      paste.right <= split.left || split.bottom <= paste.top ||
      paste.bottom <= split.top);
    return { overlap, splitRight: split.right, pasteRight: paste.right,
      menuRight: menu.right, menuLeft: menu.left,
      vw: window.innerWidth }; })()`);
  check('窄面板按鈕不重疊不超出、下拉在視窗內',
    m.splitRight > 0 && m.menuRight > m.menuLeft &&
    !m.overlap && m.splitRight <= m.vw + 1 && m.pasteRight <= m.vw + 1 &&
    m.menuRight <= m.vw + 1 && m.menuLeft >= -1, JSON.stringify(m));
  key('Escape');
  win.setSize(1500, 950);
  await sleep(600);
  /* 深色模式：選單文字與標籤對比 >= 4.5 */
  await ev(`document.body.classList.add('dark')`);
  await click('#ai-translate-engine-btn');
  await sleep(300);
  m = await ev(`(() => {
    const lum = c => {
      const [r, g, b] = c.match(/\\d+/g).slice(0, 3).map(Number)
        .map(v => { v /= 255;
          return v <= 0.03928 ? v / 12.92
            : Math.pow((v + 0.055) / 1.055, 2.4); });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a, b) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    const menu = document.querySelector(
      '#ai-tab-summary .ai-translate-menu');
    const item = menu.querySelector('[data-translate-engine-option]');
    const tag = document.querySelector('#ai-paste-run [data-engine-tag]');
    const ms = getComputedStyle(menu), is = getComputedStyle(item),
      ts = getComputedStyle(tag);
    return { menuRatio: ratio(is.color, ms.backgroundColor),
      tagRatio: ratio(ts.color, ts.backgroundColor) }; })()`);
  check('深色模式下拉與引擎標籤對比正常',
    m.menuRatio >= 4.5 && m.tagRatio >= 4.5, JSON.stringify(m));
  check('無主控台錯誤', errs.length === 0, errs.join(' | '));
  console.log(`\n${pass} pass / ${fail} fail`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
