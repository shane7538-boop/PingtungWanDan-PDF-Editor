/* 逐顆顯示方式真實滑鼠測試：右鍵四選項/即時生效/保存/重開/重設。
   執行：xvfb-run -a npx electron --no-sandbox test/ui-ribbon-button-mode-test.js
   MODE_SHOT=/path.png 存選單截圖（只放本機）。 */
/* #357 收合時 hover 頁籤浮動展開真實滑鼠/鍵盤測試：
   收合→hover 頁籤浮動展開不擠壓文件區→換頁籤切換→進展開區不關→
   分割選單開著移開不誤關、Esc 先關選單再關展開區→離開延遲關閉→
   點頁籤永久展開、展開狀態移開不隱藏→輸入控件焦點不誤關→
   鍵盤焦點展開→窄視窗/深色/英/俄/自訂頁籤。
   執行：xvfb-run -a npx electron --no-sandbox test/ui-ribbon-hover-test.js
   HOVER_SHOT=/path.png 存收合 hover 展開截圖（只放本機）。 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
let prefs = { uiLanguage: 'zh-Hant' };
let store = { prefs };
ipcMain.handle('store-get', async () => JSON.parse(JSON.stringify(store)));
ipcMain.handle('store-set', async (_e, d) => {
  store = Object.assign({}, store, JSON.parse(JSON.stringify(d || {})));
  if (store.prefs) prefs = store.prefs;
  return store;
});
ipcMain.handle('pending-open', async () => null);
ipcMain.handle('app-version', async () => '12.10.36-test');
ipcMain.handle('read-font', async () => new Uint8Array());
for (const ch of ['read-file-path', 'open-pdf', 'open-files', 'save-pdf', 'save-file',
  'choose-folder', 'save-to-folder', 'open-external', 'url-to-pdf', 'encrypt-pdf',
  'sign-pdf', 'clipboard-read', 'clipboard-write-text', 'clipboard-write-image',
  'office-to-pdf', 'scanner-list', 'scanner-scan', 'verify-signatures', 'tsa-request',
  'open-app-folder', 'watch-folder-start', 'watch-folder-stop', 'read-icc',
  'check-update', 'rust-engine', 'web-search', 'email-document', 'save-overwrite',
  'html-to-pdf', 'open-folder', 'llm-chat', 'llm-test', 'model-search', 'model-files',
  'model-download', 'model-cancel', 'model-list', 'model-start', 'model-stop',
  'model-status', 'model-runtime-install', 'list-printers', 'print-html', 'print-pdf',
  'open-image', 'decrypt-pdf', 'window-control', 'cad-dwg-to-pdf',
  'cad-dxf-to-dwg', 'cad-status', 'llm-chat-cancel']) ipcMain.handle(ch, async () => null);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 180000);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1400, height: 900, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  const errs = [];
  win.webContents.on('console-message', (_e, l, m) => { if (l >= 3) { errs.push(m); console.log('CONSOLE-ERR', m); } });
  const wc = win.webContents;
  const ev = c => wc.executeJavaScript(c, true);
  async function load() {
    store = { prefs };
    await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
    for (let i = 0; i < 60; i++) {
      if (await ev('!!window.AppBridge')) break;
      await sleep(300);
    }
    await sleep(1500);
  }
  const state = () => ev(`(() => {
    const p = document.querySelector('.panel.active');
    const pr = p ? p.getBoundingClientRect() : null;
    const tabs = document.querySelector('#tabs').getBoundingClientRect();
    return { collapsed: document.body.classList.contains('ribbon-collapsed'),
      hover: document.body.classList.contains('ribbon-hover-open'),
      dark: document.body.classList.contains('dark'),
      lang: document.documentElement.lang,
      activeTab: (document.querySelector('#tabs .tab.active') || {}).dataset?.tab,
      activePanel: p ? p.dataset.panel : null,
      panelVisible: !!(p && getComputedStyle(p).display !== 'none' && pr.height > 0),
      panelPos: p ? getComputedStyle(p).position : null,
      panelTop: pr ? Math.round(pr.top) : -1, tabsBottom: Math.round(tabs.bottom),
      panelW: pr ? Math.round(pr.width) : -1, innerW: window.innerWidth,
      mainTop: Math.round(document.querySelector('#main').getBoundingClientRect().top),
      splitOpen: [...document.querySelectorAll('.split-menu')].some(m => !m.hidden),
      ariaBtn: document.querySelector('#ribbon-collapse').getAttribute('aria-expanded'),
      ariaActive: (document.querySelector('#tabs .tab.active') || {})
        .getAttribute?.('aria-expanded') };
  })()`);
  async function center(sel) {
    return ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)});
      if (!e) return null; e.scrollIntoView({block:'nearest', inline:'center'});
      const r = e.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2),
        w: r.width, h: r.height }; })()`);
  }
  async function moveTo(sel) {
    const c = await center(sel);
    if (!c || !c.w) return false;
    wc.sendInputEvent({ type: 'mouseMove', x: c.x, y: c.y });
    return true;
  }
  async function moveXY(x, y) {
    wc.sendInputEvent({ type: 'mouseMove', x, y });
  }
  async function click(sel) {
    const c = await center(sel);
    if (!c || !c.w) return false;
    wc.sendInputEvent({ type: 'mouseMove', x: c.x, y: c.y });
    await sleep(60);
    wc.sendInputEvent({ type: 'mouseDown', x: c.x, y: c.y, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: c.x, y: c.y, button: 'left', clickCount: 1 });
    await sleep(200);
    return true;
  }
  async function key(k) {
    wc.sendInputEvent({ type: 'keyDown', keyCode: k });
    wc.sendInputEvent({ type: 'keyUp', keyCode: k });
    await sleep(200);
  }


  async function rightClick(sel) {
    const c = await center(sel);
    if (!c || !c.w) return false;
    wc.sendInputEvent({ type: 'mouseMove', x: c.x, y: c.y });
    await sleep(60);
    wc.sendInputEvent({ type: 'mouseDown', x: c.x, y: c.y, button: 'right', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: c.x, y: c.y, button: 'right', clickCount: 1 });
    await sleep(300);
    return true;
  }
  const btnSel = '#ribbon .panel.active .rb-lg[data-rb-key]';
  await load();
  const btnKey = await ev(`document.querySelector('${btnSel}').dataset.rbKey`);
  check('找到功能列大按鈕', !!btnKey, btnKey);
  await rightClick(btnSel);
  let menu = await ev(`(() => { const m = document.querySelector('#ribbon-ctx-menu');
    return { hidden: m.hidden, text: m.textContent, h: m.getBoundingClientRect().height, sliders: m.querySelectorAll('input[type=range]').length,
      modes: [...m.querySelectorAll('[data-rcm-btn-mode]')].map(b => b.dataset.rcmBtnMode) }; })()`);
  check('右鍵開顯示方式選單四選項', !menu.hidden &&
    menu.modes.join() === 'large,small,iconOnly,textOnly' &&
    menu.text.includes('重設全部') && menu.h < 320 && menu.sliders === 0, menu.modes.join() + ' h=' + menu.h);
  if (process.env.MODE_SHOT) {
    const img = await wc.capturePage();
    fs.writeFileSync(process.env.MODE_SHOT, img.toPNG());
  }
  await click('#ribbon-ctx-menu [data-rcm-kind="more"]');
  menu = await ev(`(() => { const m = document.querySelector('#ribbon-ctx-menu');
    return { sliders: m.querySelectorAll('input[type=range]').length }; })()`);
  check('更多顯示設定展開滑桿', menu.sliders > 0, String(menu.sliders));
  await rightClick(btnSel);
  await click('#ribbon-ctx-menu [data-rcm-btn-mode="small"]');
  let st = await ev(`(() => { const b = document.querySelector('[data-rb-key="${btnKey}"]');
    return { cls: b.className, modes: window.RibbonDisplay.buttonModes() }; })()`);
  check('切小按鈕即時生效', st.cls.includes('rb-sm') && st.modes[btnKey] === 'small', st.cls);
  check('保存到 prefs', !!(prefs.ribbonButtonModes && prefs.ribbonButtonModes[btnKey] === 'small'),
    JSON.stringify(prefs.ribbonButtonModes));
  await rightClick(`[data-rb-key="${btnKey}"]`);
  await click('#ribbon-ctx-menu [data-rcm-btn-mode="iconOnly"]');
  st = await ev(`(() => { const b = document.querySelector('[data-rb-key="${btnKey}"]');
    const lab = b.querySelector('.rb-label');
    return { cls: b.className, labDisplay: lab ? getComputedStyle(lab).display : 'none' }; })()`);
  check('僅圖示藏文字', st.cls.includes('rb-mode-icon-only') && st.labDisplay === 'none', JSON.stringify(st));
  await rightClick(`[data-rb-key="${btnKey}"]`);
  await click('#ribbon-ctx-menu [data-rcm-btn-mode="textOnly"]');
  st = await ev(`(() => { const b = document.querySelector('[data-rb-key="${btnKey}"]');
    const ic = b.querySelector('.ic');
    return { cls: b.className, icDisplay: ic ? getComputedStyle(ic).display : 'none' }; })()`);
  check('僅文字藏圖示', st.cls.includes('rb-mode-text-only') && st.icDisplay === 'none', JSON.stringify(st));
  /* 重開保留 */
  await load();
  st = await ev(`(() => { const b = document.querySelector('[data-rb-key="${btnKey}"]');
    return { cls: b ? b.className : '', modes: window.RibbonDisplay.buttonModes() }; })()`);
  check('重開保留僅文字', st.cls.includes('rb-mode-text-only') && st.modes[btnKey] === 'textOnly', st.cls);
  await rightClick(`[data-rb-key="${btnKey}"]`);
  await click('#ribbon-ctx-menu [data-rcm-kind="btn-mode-reset"]');
  st = await ev(`(() => { const b = document.querySelector('[data-rb-key="${btnKey}"]');
    return { cls: b.className, modes: window.RibbonDisplay.buttonModes() }; })()`);
  check('重設此按鈕回原廠', !st.modes[btnKey] && !st.cls.includes('rb-mode-'), st.cls);
  check('console error 0', errs.length === 0, errs.join(';'));
  console.log(`\nui-ribbon-button-mode-test: ${pass} passed, ${fail} failed`);
  app.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); app.exit(1); });
