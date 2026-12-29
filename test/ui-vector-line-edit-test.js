/* #406 既有向量線條編輯 UI 實測（真實滑鼠/鍵盤）：
   CAD CTM 縮小座標線條選取不粗藍、選取工具拖移、改色/粗細、Delete 刪除。
   執行：xvfb-run -a npx electron --no-sandbox test/ui-vector-line-edit-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
let store = {};
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
for (const ch of ['open-pdf','open-files','open-external','save-pdf','save-file','choose-folder',
  'clipboard-read','clipboard-write-text','clipboard-write-image','encrypt-pdf','sign-pdf',
  'office-to-pdf','scanner-list','scanner-scan','verify-signatures','tsa-request','pending-open',
  'app-version','read-file-path','open-image','save-overwrite','save-to-folder','email-document',
  'url-to-pdf','html-to-pdf','ocr-start','ocr-recognize','ocr-cancel','check-update',
  'open-app-folder','watch-folder-start','watch-folder-stop','rust-engine','llm-chat','llm-test',
  'model-search','model-files','model-download','model-cancel','model-list','model-start',
  'model-stop','model-status','model-runtime-install','list-printers','print-html','print-pdf',
  'print-images','model-delete'])
  ipcMain.handle(ch, async () => null);
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1500, height: 950, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'), contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) errors.push(msg); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await sleep(1500);
  const js = s => win.webContents.executeJavaScript(s);
  const L = require('@cantoo/pdf-lib');
  const doc = await L.PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const stream = doc.context.flateStream(
    'q 0.2 0 0 0.2 0 0 cm 1 0 0 RG 5 w 500 3500 m 1500 3500 l S ' +
    '0 0 1 RG 500 3000 m 1500 3000 l S Q');
  page.node.set(L.PDFName.of('Contents'), doc.context.register(stream));
  const bytes = await doc.save();
  await js(`window.__f = new Uint8Array(${JSON.stringify(Array.from(bytes))})`);
  await js(`window.AppBridge.openDocument('cad-lines.pdf', window.__f, null, false)`);
  await sleep(1200);
  await js(`window.AppBridge.fitPage()`);
  await sleep(600);
  const pt = async (pdfX, pdfY) => js(`(()=>{const h=document.querySelector('#overlay');
    const b=h.getBoundingClientRect();
    return {x:Math.round(b.left+(${pdfX}/595)*b.width),
            y:Math.round(b.top+((842-${pdfY})/842)*b.height)}})()`);
  const click = async (pdfX, pdfY) => {
    const p = await pt(pdfX, pdfY);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await sleep(150);
    win.webContents.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await sleep(900);
    return p;
  };
  await js(`document.querySelector('[data-tool="select"]').click()`);
  await sleep(250);
  await click(200, 700);
  ok(await js(`!!window.AppBridge.selectedVector`), '#406 選取工具點 CTM 線條有選取');
  ok(await js(`document.querySelector('#v8-sh-lw') &&
    Math.abs(parseFloat(document.querySelector('#v8-sh-lw').value) - 1) < 0.01`),
    '#406 編輯器粗細顯示有效值 1pt（非原始 5）');
  // 拖移線條（真實滑鼠）
  const p0 = await pt(200, 700);
  win.webContents.sendInputEvent({ type: 'mouseDown', x: p0.x, y: p0.y, button: 'left', clickCount: 1 });
  await sleep(200);
  for (let i = 1; i <= 5; i++) {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: p0.x + i * 10, y: p0.y + i * 8 });
    await sleep(90);
  }
  win.webContents.sendInputEvent({ type: 'mouseUp', x: p0.x + 50, y: p0.y + 40, button: 'left', clickCount: 1 });
  await sleep(600);
  const moved = await js(`JSON.stringify(window.AppBridge.pages[0].vectorEdits || [])`);
  const mv = JSON.parse(moved)[0] || {};
  ok(mv.dx > 5 && mv.dy < -5, '#406 選取工具拖移線條 dx/dy=' + mv.dx + '/' + mv.dy);
  // 改色 + 改粗細（左側編輯器）
  await js(`(()=>{const c=document.querySelector('#v8-sh-stroke');
    c.value='#00aa00'; c.dispatchEvent(new Event('change',{bubbles:true}));
    const w=document.querySelector('#v8-sh-lw');
    w.value='3'; w.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await sleep(500);
  const styled = JSON.parse(await js(`JSON.stringify(window.AppBridge.pages[0].vectorEdits || [])`))[0] || {};
  ok(styled.stroke === '#00aa00' && styled.lineWidth === 3,
    '#406 改色/粗細生效 ' + styled.stroke + '/' + styled.lineWidth);
  // 取消選取後編輯仍在（預覽遮原線，不殘留）
  await click(500, 200);
  ok(await js(`!window.AppBridge.selectedVector &&
    (window.AppBridge.pages[0].vectorEdits || []).length === 1`),
    '#406 取消選取後編輯保留');
  // 選第二條線 Delete 刪除
  await click(200, 600);
  ok(await js(`!!window.AppBridge.selectedVector`), '#406 選取第二條線');
  await js(`document.activeElement && document.activeElement.blur()`);
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Delete' });
  await sleep(150);
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Delete' });
  await sleep(600);
  const edits = JSON.parse(await js(`JSON.stringify(window.AppBridge.pages[0].vectorEdits || [])`));
  ok(edits.some(e => e.index === 1 && e.delete), '#406 Delete 刪除線條');
  const img = await win.webContents.capturePage();
  fs.mkdirSync(path.join(ROOT, '..', '..', 'your_files'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, '..', '..', 'your_files', 'vector-line-edit-preview.png'),
    img.toPNG());
  ok(errors.length === 0, 'console error 0' + (errors.length ? ': ' + errors[0] : ''));
  console.log(pass + ' pass, ' + fail + ' fail');
  app.exit(fail ? 1 : 0);
});
