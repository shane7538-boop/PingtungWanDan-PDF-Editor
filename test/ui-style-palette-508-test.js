/* #508 UI：真實滑鼠新增樣式、輸入文字大小、連點編輯。執行：xvfb-run -a npx electron --no-sandbox test/ui-style-palette-508-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TEST_PDF = process.env.TEST_PDF || path.join(__dirname, 'fixtures', 'sample.pdf');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
if (process.env.UI_DPR) app.commandLine.appendSwitch('force-device-scale-factor', process.env.UI_DPR);

let store = { prefs: { uiLanguage: 'zh-Hant' } };
let savedFiles = [];
ipcMain.handle('read-file-path', async (_e, p) => fs.existsSync(p)
  ? { name: path.basename(p), path: p, bytes: new Uint8Array(fs.readFileSync(p)) } : null);
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('clipboard-write-text', async () => true);
ipcMain.handle('clipboard-write-image', async () => true);
ipcMain.handle('pending-open', async () => null);
ipcMain.handle('app-version', async () => '6.0.0-test');
ipcMain.handle('save-file', async (_e, bytes, name) => { savedFiles.push({ name, size: bytes.length }); return '/tmp/' + name; });
ipcMain.handle('save-pdf', async (_e, bytes, name) => { savedFiles.push({ name, size: bytes.length }); return '/tmp/' + name; });
for (const ch of ['open-pdf', 'open-files', 'choose-folder', 'save-to-folder', 'open-external',
  'url-to-pdf', 'encrypt-pdf', 'sign-pdf', 'clipboard-read', 'office-to-pdf', 'scanner-list',
  'scanner-scan', 'verify-signatures', 'tsa-request', 'open-app-folder', 'watch-folder-start',
  'watch-folder-stop', 'read-icc', 'check-update', 'print-pdf', 'open-image']) {
  ipcMain.handle(ch, async () => null);
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

app.whenReady().then(async () => {
  const shot = process.env.V6_SCREENSHOT === '1';
  const win = new BrowserWindow({
    width: shot ? 1920 : 1500, height: shot ? 1080 : 950, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  const consoleErrors = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) consoleErrors.push(message);
  });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  const wc = win.webContents;
  const ev = code => wc.executeJavaScript(code, true);
  async function waitFor(code, timeout = 15000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await ev(code)) return true;
      await sleep(120);
    }
    return false;
  }
  const mouse = (type, x, y, extra = {}) =>
    wc.sendInputEvent(Object.assign({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 }, extra));
  async function click(x, y, extra = {}) {
    mouse('mouseDown', x, y, extra); await sleep(70); mouse('mouseUp', x, y, extra); await sleep(380);
  }
  async function clickSel(sel) {
    const c = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return null; el.scrollIntoView({inline:'center',block:'nearest'});
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    if (!c) throw new Error('找不到元素 ' + sel);
    await sleep(120);
    const c2 = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)});
      const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await click(c2.x, c2.y);
  }
  async function modalOk(setupCode) {
    check('對話框開啟', await waitFor(`!document.querySelector('#modal-back').hidden`));
    if (setupCode) await ev(setupCode);
    await sleep(150);
    await clickSel('#modal-ok');
    await waitFor(`document.querySelector('#modal-back').hidden`);
    await sleep(300);
  }

  try {
    check('載入', await waitFor('!!window.AppBridge && !!window.StylePaletteCore'));
    await ev(`(async () => { const f = await window.api.readFilePath(${JSON.stringify(TEST_PDF)});
      await window.AppBridge.openDocument(f.name, f.bytes, f.path, false); })()`);
    await waitFor('window.AppBridge.pages.length >= 1'); await sleep(600);
    await clickSel('#rail-more');
    await clickSel('[data-rail-more="styles"]');
    check('調色盤六種+新增/編輯按鈕', await waitFor(
      `document.querySelectorAll('[data-style-id]').length===6 && !!document.querySelector('#style-add') && !!document.querySelector('#style-edit')`));
    await clickSel('#style-add');
    check('新增樣式視窗', await waitFor(`!document.querySelector('#modal-back').hidden && !!document.querySelector('#se-size')`));
    await ev(`(() => { const set=(id,v)=>{const e=document.querySelector(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));};
      set('#se-name','我的藍筆'); set('#se-size','27.5'); set('#se-textcolor-hex','#0D47A1'); set('#se-bgcolor-hex','#E3F2FD');
      document.querySelector('#se-font').value='dfkai'; })()`);
    await sleep(200);
    if (process.env.STYLE_SHOT) { const img = await wc.capturePage();
      fs.writeFileSync(process.env.STYLE_SHOT, img.toPNG()); }
    check('編輯視窗緊湊非寬版', await ev(`!document.querySelector('#modal').classList.contains('modal-wide') && document.querySelector('#modal').getBoundingClientRect().width < 700`));
    check('即時預覽字級', await ev(`document.querySelector('#se-preview-text').style.fontSize`) === '27.5px');
    await clickSel('#modal-ok');
    check('新增後七種且套用字級', await waitFor(
      `document.querySelectorAll('[data-style-id]').length===7 && document.querySelector('#opt-size').value==='27.5'`));
    check('已存本機', await ev(`(window.AppBridge.store.annStyles||[]).some(s=>s.name==='我的藍筆'&&s.size===27.5)`));
    /* 複驗補：套用後實際畫文字，小數大小不得被 parseInt 截斷成 27 */
    await ev(`window.AppBridge.setTool('text')`);
    const pr = await ev(`(() => { const r = document.querySelector('#page-holder').getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
    const tx1 = pr.x + pr.w * 0.25, ty1 = pr.y + pr.h * 0.25;
    const tx2 = pr.x + pr.w * 0.65, ty2 = pr.y + pr.h * 0.4;
    mouse('mouseDown', tx1, ty1); await sleep(80);
    for (let i = 1; i <= 5; i++) { mouse('mouseMove', tx1 + (tx2 - tx1) * i / 5, ty1 + (ty2 - ty1) * i / 5); await sleep(50); }
    mouse('mouseUp', tx2, ty2); await sleep(600);
    await ev(`(() => { const ed = document.querySelector('.ann-editor, [contenteditable="true"]');
      if (ed) { ed.focus(); document.execCommand('insertText', false, '小數字級'); } })()`);
    await sleep(300);
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await sleep(500);
    check('新文字標註字級 27.5 不截斷', await ev(
      `window.AppBridge.pages.flatMap(p => p.anns || []).some(a => a.text && a.text.includes('小數字級') && a.size === 27.5)`));
    await ev(`window.AppBridge.setTool('select')`);
    /* 連點兩下直接編輯 */
    const c = await ev(`(() => { const el=[...document.querySelectorAll('[data-style-id]')].find(e=>e.textContent.includes('我的藍筆'));
      const r=el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()`);
    mouse('mouseDown', c.x, c.y, { clickCount: 1 }); mouse('mouseUp', c.x, c.y, { clickCount: 1 });
    await sleep(120);
    mouse('mouseDown', c.x, c.y, { clickCount: 2 }); mouse('mouseUp', c.x, c.y, { clickCount: 2 });
    check('連點開啟編輯', await waitFor(`!document.querySelector('#modal-back').hidden && document.querySelector('#se-name').value==='我的藍筆'`));
    await ev(`(() => { const e=document.querySelector('#se-size'); e.value='18'; e.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await clickSel('#modal-ok');
    check('編輯後字級18', await waitFor(`document.querySelector('#opt-size').value==='18'`));
    check('console error 0', consoleErrors.length === 0, consoleErrors.join(' | '));
  } catch (e) { check('例外', false, e.message); }
  const pass = results.filter(r => r.ok).length;
  console.log('ui-style-palette-508: ' + pass + '/' + results.length + ' passed');
  app.exit(pass === results.length ? 0 : 1);
});
