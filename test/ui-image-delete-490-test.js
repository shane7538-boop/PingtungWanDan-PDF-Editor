/* #490 圖片刪除後殘留框線/殘影（真實滑鼠）：
   既有圖片選取→拖曳移動→Delete：當下控制點消失、原處以背景
   遮蓋乾淨、點刪除處不可重選出遮蓋大框、已刪圖片不可再被
   偵測回來；Ctrl+Z 復原→重選框與圖片位置一致；存檔重開紅圖
   真消失。連續捲動模式刪除當下遮蓋即畫上（不等定時器）。
   貼上圖片刪除/復原/重選；註解清單刪除既有圖片留遮蓋。
   只用自產測試 PDF。執行：
   xvfb-run -a npx electron --no-sandbox test/ui-image-delete-490-test.js */
const { app, BrowserWindow, ipcMain, clipboard, nativeImage } =
  require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const ROOT = path.join(__dirname, '..');
const L = require('@cantoo/pdf-lib');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
let store = {};
ipcMain.handle('read-file-path', async (_e, p) => fs.existsSync(p)
  ? { name: path.basename(p), path: p,
      bytes: new Uint8Array(fs.readFileSync(p)) } : null);
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => {
  store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(
  fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(
  fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
ipcMain.handle('clipboard-write-text', async (_e, t) => {
  clipboard.writeText(String(t || '')); return true; });
ipcMain.handle('clipboard-write-image', async (_e, d) => {
  clipboard.writeImage(nativeImage.createFromDataURL(d)); return true; });
ipcMain.handle('clipboard-read', async () => {
  const i = clipboard.readImage();
  return { hasImage: !i.isEmpty(),
    imageDataUrl: i.isEmpty() ? null : i.toDataURL(),
    text: clipboard.readText() || '' }; });
ipcMain.handle('pending-open', async () => null);
ipcMain.handle('app-version', async () => 'test');
for (const ch of ['open-pdf', 'open-files', 'open-external', 'save-pdf',
  'save-file', 'choose-folder', 'save-to-folder', 'save-overwrite',
  'print-pdf', 'open-image', 'url-to-pdf', 'html-to-pdf', 'email-document',
  'web-search', 'llm-chat', 'llm-test', 'encrypt-pdf', 'sign-pdf',
  'office-to-pdf', 'scanner-list', 'scanner-scan', 'verify-signatures',
  'tsa-request', 'open-app-folder', 'watch-folder-start',
  'watch-folder-stop', 'check-update', 'rust-engine', 'ocr-start',
  'ocr-recognize', 'ocr-cancel', 'model-search', 'model-files',
  'model-download', 'model-cancel', 'model-list', 'model-start',
  'model-stop', 'model-status', 'model-runtime-install', 'list-printers',
  'print-html', 'print-images', 'model-delete', 'window-control'])
  ipcMain.handle(ch, async () => null);
let pass = 0, fail = 0;
const ok = (c, n, d) => { if (c) { pass++; console.log('  ok', n); }
  else { fail++; console.log('  FAIL', n, d ? '— ' + d : ''); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 不透明紅圖（黑邊）PNG 最小編碼器 */
function encodePng(w, h) {
  const crcT = [];
  for (let n = 0; n < 256; n++) { let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcT[n] = c; }
  const crc32 = b => { let c = 0xffffffff;
    for (let i = 0; i < b.length; i++)
      c = crcT[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4);
    l.writeUInt32BE(d.length);
    const body = Buffer.concat([Buffer.from(t, 'ascii'), d]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc32(body));
    return Buffer.concat([l, body, c]); };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * (1 + w * 4) + 1 + x * 4;
    const border = x < 6 || y < 6 || x >= w - 6 || y >= h - 6;
    raw[i] = border ? 0 : 220; raw[i + 1] = border ? 0 : 40;
    raw[i + 2] = border ? 0 : 40; raw[i + 3] = 255; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))]);
}

app.whenReady().then(async () => {
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText('Hello original text', { x: 60, y: 760, size: 16, font });
  const img = await doc.embedPng(encodePng(240, 120));
  page.drawImage(img, { x: 100, y: 350, width: 400, height: 200 });
  const pdfPath = path.join(os.tmpdir(), 'pwd-490-image-delete.pdf');
  fs.writeFileSync(pdfPath, await doc.save());
  const doc2 = await L.PDFDocument.create();
  const font2 = await doc2.embedFont(L.StandardFonts.Helvetica);
  const page2 = doc2.addPage([595, 842]);
  page2.drawText('Paste target page', { x: 60, y: 760, size: 16, font: font2 });
  const pdf2Path = path.join(os.tmpdir(), 'pwd-490-paste-target.pdf');
  fs.writeFileSync(pdf2Path, await doc2.save());

  const win = new BrowserWindow({ width: 1500, height: 950, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'),
      contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, lv, m) => {
    if (lv >= 3) errors.push(m); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await sleep(1500);
  const wc = win.webContents;
  const ev = c => wc.executeJavaScript(c, true);
  async function waitFor(c, t = 15000) { const t0 = Date.now();
    while (Date.now() - t0 < t) {
      try { if (await ev(c)) return true; } catch (e) { /* retry */ }
      await sleep(120); } return false; }
  const anns = () => ev(`window.AppBridge.pages[0].anns.map(a =>
    ({ type: a.type, x: a.x, y: a.y, w: a.w, h: a.h,
       erase: !!a._eraseCover, bgPatch: !!a.bgPatch,
       orig: a.orig || null }))`);
  const selType = () => ev(`(() => { const B = window.AppBridge;
    const a = B.pages[0].anns.find(x => x.id === B.selectedId);
    return a ? a.type : null; })()`);
  const handles = () => ev(
    `document.querySelectorAll('#ux-handles > *').length`);
  const overlayPx = (x, y) => ev(`(() => {
    const c = document.querySelector('#overlay');
    const v = window.AppBridge.pdfToView(${x}, ${y});
    const dpr = c.width / c.clientWidth;
    const d = c.getContext('2d').getImageData(
      Math.round(v[0] * dpr), Math.round(v[1] * dpr), 1, 1).data;
    return [d[0], d[1], d[2], d[3]]; })()`);
  const basePx = (x, y) => ev(`(() => {
    const c = document.querySelector('#page-canvas');
    const v = window.AppBridge.pdfToView(${x}, ${y});
    const dpr = c.width / c.clientWidth;
    const d = c.getContext('2d').getImageData(
      Math.round(v[0] * dpr), Math.round(v[1] * dpr), 1, 1).data;
    return [d[0], d[1], d[2], d[3]]; })()`);
  /* 選取框（控制點層第一個 div）與圖片 bbox 的螢幕座標差 */
  const frameDelta = () => ev(`(() => { const B = window.AppBridge;
    const a = B.pages[0].anns.find(x => x.id === B.selectedId);
    const box = document.querySelector('#ux-handles > div');
    if (!a || !box) return null;
    const r = box.getBoundingClientRect();
    const ov = document.querySelector('#overlay').getBoundingClientRect();
    const tl = B.pdfToView(a.x, a.y + a.h);
    return { dx: Math.abs(r.left - (ov.left + tl[0])),
      dy: Math.abs(r.top - (ov.top + tl[1])),
      dw: Math.abs(r.width - a.w * B.scale),
      dh: Math.abs(r.height - a.h * B.scale) }; })()`);
  const pdfClient = (x, y) => ev(`(() => {
    const r = document.querySelector('#overlay').getBoundingClientRect();
    const v = window.AppBridge.pdfToView(${x}, ${y});
    return { x: Math.round(r.left + v[0]),
             y: Math.round(r.top + v[1]) }; })()`);
  async function clickPt(p, wait = 800) {
    wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y,
      button: 'left', clickCount: 1 });
    await sleep(150);
    wc.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y,
      button: 'left', clickCount: 1 });
    await sleep(wait); }
  const clickPdf = async (x, y, wait) =>
    clickPt(await pdfClient(x, y), wait);
  async function dragPdf(x, y, dx, dy) {
    const p = await pdfClient(x, y);
    wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y,
      button: 'left', clickCount: 1 });
    await sleep(200);
    for (let i = 1; i <= 8; i++) {
      wc.sendInputEvent({ type: 'mouseMove',
        x: Math.round(p.x + dx * i / 8),
        y: Math.round(p.y + dy * i / 8), button: 'left' });
      await sleep(60); }
    wc.sendInputEvent({ type: 'mouseUp', x: p.x + dx, y: p.y + dy,
      button: 'left', clickCount: 1 });
    await sleep(700); }
  async function key(code, mods, wait = 60) {
    wc.sendInputEvent({ type: 'keyDown', keyCode: code,
      modifiers: mods || [] });
    await sleep(120);
    wc.sendInputEvent({ type: 'keyUp', keyCode: code,
      modifiers: mods || [] });
    await sleep(wait); }
  const openPdf = async (p, name) => {
    await ev(`(async () => { const f =
      await window.api.readFilePath(${JSON.stringify(p)});
      await window.AppBridge.openDocument(
        ${JSON.stringify(name)}, f.bytes, f.path, false); })()`);
    await waitFor('window.AppBridge.pages.length === 1');
    await sleep(800);
    await ev('window.AppBridge.fitPage()');
    await sleep(700); };

  /* ---- 1) 既有圖片：選取→移動→刪除→點殘影處→復原重選 ---- */
  await openPdf(pdfPath, 'pwd-490.pdf');
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(300, 450, 400);
  ok(await waitFor(`window.AppBridge.pages[0].anns.some(
    a => a.type === 'imageedit' && a.bgPatch)`),
    '選取既有圖片並擷取背景');
  ok(await selType() === 'imageedit', '選取型別 imageedit');
  let fd = await frameDelta();
  ok(fd && fd.dx <= 3 && fd.dy <= 3 && fd.dw <= 3 && fd.dh <= 3,
    '選取框與圖片位置一致', JSON.stringify(fd));
  await dragPdf(300, 450, 40, 24);
  let list = await anns();
  const moved = list.find(a => a.type === 'imageedit');
  ok(moved && moved.x > 120, '拖曳移動圖片', JSON.stringify(moved));
  await key('Delete');
  ok(await handles() === 0, '刪除當下控制點立即消失（不等定時器）');
  ok(await selType() === null, '刪除後無選取');
  list = await anns();
  ok(list.length === 1 && list[0].erase &&
     Math.abs(list[0].x - 100) <= 1 && Math.abs(list[0].y - 350) <= 1,
    '只留內部擦除遮蓋在原位置', JSON.stringify(list));
  let px = await overlayPx(300, 450);
  ok(px[3] === 255 && px[0] > 200 && px[1] > 200 && px[2] > 200,
    '刪除當下原處以背景遮蓋、無紅圖殘影', JSON.stringify(px));
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(300, 450, 1000);
  ok(await selType() === null && await handles() === 0,
    '點刪除處（所有內容）不可重選遮蓋/已刪圖片');
  list = await anns();
  ok(list.length === 1 && list[0].erase,
    '點刪除處不新增圖片物件', JSON.stringify(list));
  await ev(`window.AppBridge.setTool('select')`);
  await clickPdf(300, 450, 700);
  ok(await selType() === null, '點刪除處（選取工具）無選取大框');
  await key('Z', ['control'], 300);
  list = await anns();
  ok(list.some(a => a.type === 'imageedit' && a.x > 120),
    'Ctrl+Z 復原移動後圖片', JSON.stringify(list));
  ok(await handles() === 0, '復原當下無殘留控制點');
  const cx = moved.x + moved.w / 2, cy = moved.y + moved.h / 2;
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(cx, cy, 1000);
  ok(await selType() === 'imageedit', '復原後重選到圖片');
  fd = await frameDelta();
  ok(fd && fd.dx <= 3 && fd.dy <= 3 && fd.dw <= 3 && fd.dh <= 3,
    '復原重選框與圖片位置一致', JSON.stringify(fd));

  /* ---- 2) 刪除後存檔重開：紅圖真消失 ---- */
  await key('Delete', [], 400);
  await ev(`(async () => { window.__out =
    await window.AppBridge.buildOutput(null);
    await window.AppBridge.openDocument('pwd-490-deleted.pdf',
      window.__out, null, false); })()`);
  await sleep(1300);
  await ev('window.AppBridge.fitPage()');
  await sleep(700);
  list = await anns();
  ok(!list.some(a => a.type === 'imageedit'),
    '存檔重開無圖片編輯物件', JSON.stringify(list));
  px = await basePx(300, 450);
  ok(px[0] > 200 && px[1] > 200 && px[2] > 200,
    '存檔重開原圖位置為背景、紅圖消失', JSON.stringify(px));

  /* ---- 3) 連續捲動：刪除當下遮蓋即畫上 ---- */
  await openPdf(pdfPath, 'pwd-490-scroll.pdf');
  await ev(`window.AppBridge.setViewMode('scroll')`);
  await sleep(1200);
  const scrollClient = (x, y) => ev(`(() => {
    const ov = document.querySelector(
      '.scroll-page[data-idx="0"] canvas.ann');
    const r = ov.getBoundingClientRect();
    const ss = window.ScrollView.getScale();
    return { x: Math.round(r.left + ${x} * ss),
             y: Math.round(r.top + (842 - ${y}) * ss) }; })()`);
  const scrollPx = (x, y) => ev(`(() => {
    const ov = document.querySelector(
      '.scroll-page[data-idx="0"] canvas.ann');
    const ss = window.ScrollView.getScale();
    const dpr = ov.width / ov.clientWidth;
    const d = ov.getContext('2d').getImageData(
      Math.round(${x} * ss * dpr),
      Math.round((842 - ${y}) * ss * dpr), 1, 1).data;
    return [d[0], d[1], d[2], d[3]]; })()`);
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPt(await scrollClient(300, 450), 500);
  ok(await waitFor(`window.AppBridge.pages[0].anns.some(
    a => a.type === 'imageedit' && a.bgPatch)`),
    '連續模式選取既有圖片');
  await key('Delete');
  px = await scrollPx(300, 450);
  ok(px[3] === 255 && px[0] > 200 && px[1] > 200,
    '連續模式刪除當下遮蓋已畫上、無殘影', JSON.stringify(px));
  ok(await handles() === 0, '連續模式刪除當下控制點消失');
  await key('Z', ['control'], 200);
  px = await scrollPx(300, 450);
  ok(px[3] === 0, '連續模式復原當下遮蓋消失、原圖透出',
    JSON.stringify(px));
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPt(await scrollClient(300, 450), 1000);
  ok(await selType() === 'imageedit', '連續模式復原後可重選圖片');
  await ev(`window.AppBridge.setViewMode('single')`);
  await sleep(900);

  /* ---- 4) 貼上圖片：刪除/復原/重選 ---- */
  await openPdf(pdf2Path, 'pwd-490-paste.pdf');
  const buf = Buffer.alloc(200 * 120 * 4);
  for (let i = 0; i < 200 * 120; i++) {
    buf[i * 4] = 30; buf[i * 4 + 1] = 120;
    buf[i * 4 + 2] = 220; buf[i * 4 + 3] = 255; }
  clipboard.writeImage(nativeImage.createFromBitmap(buf,
    { width: 200, height: 120 }));
  await ev(`if (document.activeElement) document.activeElement.blur()`);
  await key('V', ['control'], 900);
  ok(await waitFor(`window.AppBridge.pages[0].anns.some(
    a => a.type === 'image')`), 'Ctrl+V 貼上圖片');
  list = await anns();
  const pasted = list.find(a => a.type === 'image');
  ok(await selType() === 'image', '貼上後圖片被選取');
  await key('Delete');
  ok(await handles() === 0, '貼上圖片刪除當下控制點消失');
  list = await anns();
  ok(!list.some(a => a.type === 'image'),
    '貼上圖片刪除後物件消失', JSON.stringify(list));
  px = await overlayPx(pasted.x + pasted.w / 2,
    pasted.y + pasted.h / 2);
  ok(px[3] === 0, '貼上圖片刪除後畫面無殘影', JSON.stringify(px));
  await key('Z', ['control'], 400);
  list = await anns();
  ok(list.some(a => a.type === 'image'), 'Ctrl+Z 復原貼上圖片');
  await ev(`window.AppBridge.setTool('select')`);
  await clickPdf(pasted.x + pasted.w / 2, pasted.y + pasted.h / 2, 800);
  ok(await selType() === 'image', '復原後重選貼上圖片');
  fd = await frameDelta();
  ok(fd && fd.dx <= 3 && fd.dy <= 3 && fd.dw <= 3 && fd.dh <= 3,
    '貼上圖片重選框與圖片一致', JSON.stringify(fd));

  /* ---- 5) 註解清單刪除既有圖片 ---- */
  await openPdf(pdfPath, 'pwd-490-list.pdf');
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(300, 450, 500);
  await waitFor(`window.AppBridge.pages[0].anns.some(
    a => a.type === 'imageedit' && a.bgPatch)`);
  await ev(`window.AppBridge.showSide('annots')`);
  await sleep(600);
  const delBtn = await ev(`(() => {
    const b = document.querySelector('#annot-list .annot-item button');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2),
             y: Math.round(r.top + r.height / 2) }; })()`);
  ok(!!delBtn, '註解清單有圖片項目刪除鈕');
  if (delBtn) await clickPt(delBtn, 700);
  list = await anns();
  ok(list.length === 1 && list[0].erase,
    '清單刪除留內部擦除遮蓋、原圖不復活', JSON.stringify(list));
  px = await overlayPx(300, 450);
  ok(px[3] === 255 && px[0] > 200 && px[1] > 200,
    '清單刪除後原處背景遮蓋乾淨', JSON.stringify(px));
  ok(await ev(`document.querySelectorAll(
    '#annot-list .annot-item').length`) === 0,
    '擦除遮蓋不進註解清單');

  console.log('errors', errors.slice(0, 5));
  console.log(`\nIMAGE DELETE 490 UI: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
