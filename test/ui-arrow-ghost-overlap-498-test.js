/* #498 箭頭殘影＋粗紅線無法選取 UI 真實滑鼠測試：
   兩張全頁寬圖片重疊（下層圖含粗紅直線像素）→ 真實拖曳畫
   箭頭 → 存檔重開 → 點箭頭線身整支選取（不是大圖片框）→
   拖曳移動 → Delete 整支刪除 → 存檔重開箭頭無殘影、圖片
   仍在 → 同位置連點循環選到下層圖片 → 刪除下層圖存檔重開
   只剩上層圖。只用自產測試 PDF。執行：
   xvfb-run -a npx electron --no-sandbox test/ui-arrow-ghost-overlap-498-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const os = require('os');
const path = require('path'); const zlib = require('zlib');
const ROOT = path.join(__dirname, '..');
const L = require('@cantoo/pdf-lib');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
let store = { prefs: { uiLanguage: 'zh-Hant' } };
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
  'print-html', 'print-images', 'model-delete', 'window-control',
  'clipboard-read', 'clipboard-write-text', 'clipboard-write-image'])
  ipcMain.handle(ch, async () => null);
let pass = 0, fail = 0;
const ok = (c, n, d) => { if (c) { pass++; console.log('  ok', n); }
  else { fail++; console.log('  FAIL', n, d ? '— ' + d : ''); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function encodePng(w, h, rgb, redBar) {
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
    const bar = redBar && x >= 90 && x < 110;
    raw[i] = bar ? 211 : rgb[0];
    raw[i + 1] = bar ? 47 : rgb[1];
    raw[i + 2] = bar ? 47 : rgb[2];
    raw[i + 3] = 255; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))]);
}

app.whenReady().then(async () => {
  /* 下層圖：白底＋粗紅直線像素；上層圖：淺藍底，幾乎同位置 */
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText('Overlap test', { x: 60, y: 800, size: 16, font });
  const imgLow = await doc.embedPng(
    encodePng(360, 203, [255, 255, 255], true));
  page.drawImage(imgLow, { x: 0, y: 390, width: 595, height: 335 });
  const imgTop = await doc.embedPng(
    encodePng(320, 180, [210, 225, 245], false));
  page.drawImage(imgTop, { x: 0, y: 390, width: 595, height: 335 });
  const pdfPath = path.join(os.tmpdir(), 'pwd-498-overlap.pdf');
  fs.writeFileSync(pdfPath, await doc.save());

  const win = new BrowserWindow({ width: 1500, height: 1000,
    show: true, webPreferences: {
      preload: path.join(ROOT, 'src/preload.js'),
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
    ({ id: a.id, type: a.type, x: a.x, y: a.y, w: a.w, h: a.h,
       points: a.points || null, restored: !!a._restoredData,
       erase: !!a._eraseCover, orig: a.orig || null }))`);
  const sel = () => ev(`(() => { const B = window.AppBridge;
    const a = B.pages[0].anns.find(x => x.id === B.selectedId);
    return a ? { id: a.id, type: a.type } : null; })()`);
  const pdfClient = (x, y) => ev(`(() => {
    const r = document.querySelector('#overlay').getBoundingClientRect();
    const v = window.AppBridge.pdfToView(${x}, ${y});
    return { x: Math.round(r.left + v[0]),
             y: Math.round(r.top + v[1]) }; })()`);
  async function clickPt(p, wait = 800) {
    wc.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
    wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y,
      button: 'left', clickCount: 1 });
    await sleep(150);
    wc.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y,
      button: 'left', clickCount: 1 });
    await sleep(wait); }
  const clickPdf = async (x, y, wait) =>
    clickPt(await pdfClient(x, y), wait);
  async function dragPdf(x1, y1, x2, y2) {
    const p1 = await pdfClient(x1, y1), p2 = await pdfClient(x2, y2);
    wc.sendInputEvent({ type: 'mouseMove', x: p1.x, y: p1.y });
    wc.sendInputEvent({ type: 'mouseDown', x: p1.x, y: p1.y,
      button: 'left', clickCount: 1 });
    await sleep(250);
    for (let i = 1; i <= 10; i++) {
      wc.sendInputEvent({ type: 'mouseMove',
        x: Math.round(p1.x + (p2.x - p1.x) * i / 10),
        y: Math.round(p1.y + (p2.y - p1.y) * i / 10),
        button: 'left' });
      await sleep(60); }
    wc.sendInputEvent({ type: 'mouseUp', x: p2.x, y: p2.y,
      button: 'left', clickCount: 1 });
    await sleep(800); }
  async function key(code, mods, wait = 400) {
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
  const saveReopen = async name => {
    await ev(`(async () => { window.__out =
      await window.AppBridge.buildOutput(null);
      await window.AppBridge.openDocument(${JSON.stringify(name)},
        window.__out, null, false); })()`);
    await sleep(1300);
    await ev('window.AppBridge.fitPage()');
    await sleep(700); };
  const basePx = (x, y) => ev(`(() => {
    const c = document.querySelector('#page-canvas');
    const v = window.AppBridge.pdfToView(${x}, ${y});
    const dpr = c.width / c.clientWidth;
    const d = c.getContext('2d').getImageData(
      Math.round(v[0] * dpr), Math.round(v[1] * dpr), 1, 1).data;
    return [d[0], d[1], d[2], d[3]]; })()`);

  /* 1) 真實拖曳在重疊圖片上畫水平箭頭 */
  await openPdf(pdfPath, 'pwd-498.pdf');
  await ev(`window.AppBridge.setTool('arrow')`);
  await dragPdf(120, 600, 420, 600);
  let list = await anns();
  let arrow = list.find(a => a.type === 'arrow');
  ok(!!arrow, '真實拖曳畫出箭頭', JSON.stringify(list));
  const ay = arrow ? arrow.points[0][1] : 600;

  /* 2) 存檔重開：箭頭整顆還原，點線身選到箭頭不是圖片大框 */
  await saveReopen('pwd-498-arrow.pdf');
  list = await anns();
  arrow = list.find(a => a.type === 'arrow');
  ok(!!arrow && arrow.restored, '存檔重開箭頭整顆還原',
    JSON.stringify(list));
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(250, ay, 1000);
  let s = await sel();
  ok(s && s.type === 'arrow', '點箭頭線身選到整支箭頭',
    JSON.stringify(s));
  /* 點箭頭包圍盒內空白（線下 60pt）應落到圖片，不是箭頭 */
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(250, ay - 60, 1000);
  s = await sel();
  ok(s && (s.type === 'imageedit' || s.type === 'image'),
    '點箭頭盒內空白落到下層圖片', JSON.stringify(s));

  /* 3) 重新選箭頭、拖曳移動、Delete 整支刪除 */
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(250, ay, 1000);
  s = await sel();
  ok(s && s.type === 'arrow', '再點線身重選箭頭', JSON.stringify(s));
  await dragPdf(250, ay, 250, ay - 80);
  list = await anns();
  arrow = list.find(a => a.type === 'arrow');
  ok(arrow && Math.abs(arrow.points[0][1] - (ay - 80)) < 6,
    '拖曳移動整支箭頭', JSON.stringify(arrow && arrow.points));
  await key('Delete', [], 600);
  list = await anns();
  ok(!list.some(a => a.type === 'arrow'),
    'Delete 後箭頭物件消失', JSON.stringify(list));

  /* 4) 存檔重開：箭頭無殘影、兩張圖片仍在 */
  await saveReopen('pwd-498-no-arrow.pdf');
  list = await anns();
  ok(!list.some(a => a.type === 'arrow'),
    '存檔重開無箭頭物件', JSON.stringify(list));
  let px = await basePx(250, ay - 80);
  ok(!(px[0] > 150 && px[1] < 110 && px[2] < 110),
    '存檔重開原箭頭處無紅色殘影', JSON.stringify(px));
  px = await basePx(500, 500);
  ok(px[2] > 200 && px[0] < 240, '上層圖片仍在（淺藍）',
    JSON.stringify(px));

  /* 5) 同位置連點循環：第一點上層圖、第二點下層圖、
        第三點回上層圖（以選取 id 變化判定） */
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(400, 500, 1100);
  const s1 = await sel();
  ok(s1 && s1.type === 'imageedit', '第一點選到上層圖片',
    JSON.stringify(s1));
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(400, 500, 1100);
  const s2 = await sel();
  ok(s2 && s2.type === 'imageedit' && s2.id !== (s1 && s1.id),
    '同位置第二點循環到下層圖片',
    JSON.stringify({ s1, s2 }));
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(400, 500, 1100);
  const s3 = await sel();
  ok(s3 && s3.id === (s1 && s1.id),
    '同位置第三點循環回上層圖片',
    JSON.stringify({ s1, s3 }));

  /* 6) 刪上層圖露出下層粗紅線，再選下層圖刪除，紅線消失
        （wang 情境：粗紅線在圖片像素裡，要能選到那張圖刪） */
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(400, 500, 1100);
  const s4 = await sel();
  ok(s4 && s4.id === (s2 && s2.id), '再點循環到下層圖片',
    JSON.stringify({ s2, s4 }));
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(400, 500, 1100);
  const s5 = await sel();
  ok(s5 && s5.id === (s1 && s1.id), '再點循環回上層圖片',
    JSON.stringify({ s1, s5 }));
  await key('Delete', [], 600);
  await saveReopen('pwd-498-top-deleted.pdf');
  px = await basePx(165, 500);
  ok(px[0] > 150 && px[1] < 110 && px[2] < 110,
    '刪上層圖存檔重開露出下層粗紅線', JSON.stringify(px));
  await ev(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(165, 500, 1100);
  const s6 = await sel();
  ok(s6 && s6.type === 'imageedit',
    '點粗紅線選到含紅線的下層圖片', JSON.stringify(s6));
  await key('Delete', [], 600);
  await saveReopen('pwd-498-red-deleted.pdf');
  px = await basePx(165, 500);
  ok(!(px[0] > 150 && px[1] < 110 && px[2] < 110),
    '刪下層圖存檔重開粗紅線消失', JSON.stringify(px));

  console.log('errors', errors.slice(0, 5));
  console.log(`\nARROW GHOST OVERLAP 498 UI: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
