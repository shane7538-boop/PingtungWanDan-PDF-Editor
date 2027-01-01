/* #502 框選線條移開後再框選原位置，白色殘影不得浮現（真實滑鼠）
   自產向量密集頁（360 條短線）重現：框選整組拖移 → 未選取檢查 →
   按住再框選原位置（框選拖曳中像素檢查）→ 放開選取數 → 縮放後
   再框選 → Ctrl+Z/重做 → 存檔重開（原位置無形狀、無白色描邊）。
   執行：xvfb-run -a npx electron --no-sandbox test/ui-marquee-white-ghost-502-test.js */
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
  /* 360 條黑色短線：18 欄 x 20 列，x 90..285、y 530..682（原位置區） */
  let content = '0 0 0 RG 2 w ';
  for (let i = 0; i < 360; i++) {
    const x = 90 + (i % 18) * 11, y = 530 + Math.floor(i / 18) * 8;
    content += x + ' ' + y + ' m ' + (x + 8) + ' ' + y + ' l S ';
  }
  const stream = doc.context.flateStream(content);
  page.node.set(L.PDFName.of('Contents'), doc.context.register(stream));
  const bytes = await doc.save();
  await js(`window.__f = new Uint8Array(${JSON.stringify(Array.from(bytes))})`);
  await js(`window.AppBridge.openDocument('dense502.pdf', window.__f, null, false)`);
  await sleep(1200);
  await js(`window.AppBridge.fitPage()`);
  await sleep(600);
  const pt = async (pdfX, pdfY) => js(`(()=>{const h=document.querySelector('#overlay');
    const b=h.getBoundingClientRect();
    return {x:Math.round(b.left+(${pdfX}/595)*b.width),
            y:Math.round(b.top+((842-${pdfY})/842)*b.height)}})()`);
  const mouse = (type, p, modifiers) => win.webContents.sendInputEvent(
    { type, x: p.x, y: p.y, button: 'left', clickCount: 1, modifiers: modifiers || [] });
  const dragPdf = async (x1, y1, x2, y2, opts) => {
    opts = opts || {};
    const a = await pt(x1, y1), b = await pt(x2, y2);
    mouse('mouseDown', a, opts.modifiers);
    await sleep(200);
    const steps = opts.steps || 8;
    for (let i = 1; i <= steps; i++) {
      mouse('mouseMove', { x: Math.round(a.x + (b.x - a.x) * i / steps),
        y: Math.round(a.y + (b.y - a.y) * i / steps) }, opts.modifiers);
      await sleep(60);
    }
    if (opts.hold) { await sleep(350); return async () => {
      mouse('mouseUp', b, opts.modifiers); await sleep(900); }; }
    mouse('mouseUp', b, opts.modifiers);
    await sleep(900);
    return null;
  };
  const pixelAt = async (pdfX, pdfY) => {
    const shot = await win.webContents.capturePage();
    const bmp = shot.toBitmap(); const size = shot.getSize();
    const p = await pt(pdfX, pdfY);
    const o = (p.y * size.width + p.x) * 4;
    return { r: bmp[o + 2], g: bmp[o + 1], b: bmp[o] };
  };
  const pxText = p => 'rgb(' + p.r + ',' + p.g + ',' + p.b + ')';
  await js(`document.querySelector('[data-tool="select"]').click()`);
  await sleep(250);
  /* 框選全部 360 條 */
  const t0 = Date.now();
  await dragPdf(80, 710, 310, 510);
  const selCount = await js(`window.AppBridge.selectedVectors.length`);
  ok(selCount === 360, '#502 框選選到 360 條，實際=' + selCount);
  /* 拖已選線本身整組移開（dx 約 +190、dy 約 -200） */
  await dragPdf(94, 530, 284, 330, { steps: 10 });
  const edits = JSON.parse(await js(`JSON.stringify(window.AppBridge.pages[0].vectorEdits||[])`));
  const moved = edits.filter(e => Math.abs((e.dx || 0) - 190) < 6 && Math.abs((e.dy || 0) + 200) < 6);
  ok(moved.length === 360, '#502 整組同量移動 360 條，實際=' + moved.length +
    '（框選+拖移耗時 ' + (Date.now() - t0) + 'ms）');
  /* 點空白取消選取：原位置未選取時應為白底、無黑線 */
  await dragPdf(60, 780, 62, 778);
  await sleep(400);
  const idle = await pixelAt(94, 530);
  ok(idle.r > 245 && idle.g > 245 && idle.b > 245,
    '#502 移開後未選取原位置乾淨 ' + pxText(idle));
  /* 核心重現：按住再框選原位置，框選藍色填色內原線位置像素
     不得是純白（白色遮罩畫在藍色填色之上＝白線殘影），
     應與框內非線位置同為藍色半透明填色。 */
  const checkMarqueeGhost = async (label) => {
    const release = await dragPdf(80, 710, 310, 510, { hold: true });
    const onLine = await pixelAt(94, 530);
    const offLine = await pixelAt(94, 534);
    const pureWhite = onLine.r >= 250 && onLine.g >= 250 && onLine.b >= 250;
    const diff = Math.max(Math.abs(onLine.r - offLine.r),
      Math.abs(onLine.g - offLine.g), Math.abs(onLine.b - offLine.b));
    ok(!pureWhite && diff <= 12,
      label + ' 框選中原線位置無白線殘影 on=' + pxText(onLine) +
      ' off=' + pxText(offLine) + ' diff=' + diff);
    await release();
    const n = await js(`window.AppBridge.selectedVectors.length`);
    ok(n === 0, label + ' 放開後原位置選到 0 條（已移走），實際=' + n);
  };
  await checkMarqueeGhost('#502');
  /* 雙頁右頁/分割/連續捲動共用 drawAnnsToCanvas：離屏合成白底+
     框選草稿，原線位置像素同樣不得純白（遮罩在框選填色之下） */
  const altPx = JSON.parse(await js(`(()=>{
    const B = window.AppBridge;
    const base = document.createElement('canvas');
    base.width = 595; base.height = 842;
    const bctx = base.getContext('2d');
    bctx.fillStyle = '#fff'; bctx.fillRect(0, 0, 595, 842);
    const ann = document.createElement('canvas');
    ann.width = 595; ann.height = 842;
    ann.style.width = '595px'; ann.style.height = '842px';
    B.drawAnnsToCanvas(ann, 0, 1, B.marqueeDraftAnn({ x: 80, y: 510, w: 230, h: 200 }));
    bctx.drawImage(ann, 0, 0);
    const on = bctx.getImageData(94, 842 - 530, 1, 1).data;
    const off = bctx.getImageData(94, 842 - 534, 1, 1).data;
    return JSON.stringify({ on: [on[0], on[1], on[2]], off: [off[0], off[1], off[2]] });
  })()`));
  const altDiff = Math.max(...altPx.on.map((v, i) => Math.abs(v - altPx.off[i])));
  ok(!(altPx.on[0] >= 250 && altPx.on[1] >= 250 && altPx.on[2] >= 250) && altDiff <= 12,
    '#502 雙頁/分割/連續共用路徑無白線殘影 on=rgb(' + altPx.on.join(',') +
    ') off=rgb(' + altPx.off.join(',') + ') diff=' + altDiff);
  /* 縮放後再框選原位置仍無殘影 */
  await js(`window.AppBridge.setScale(window.AppBridge.scale * 0.75)`);
  await sleep(900);
  await checkMarqueeGhost('#502 縮放後');
  await js(`window.AppBridge.fitPage()`);
  await sleep(700);
  /* Ctrl+Z 復原移動、Ctrl+Y 重做（真實鍵盤事件） */
  const key = async (keyCode, modifiers) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    await sleep(80);
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await sleep(500);
  };
  await js(`document.body.focus()`);
  await key('Z', ['control']);
  const afterUndo = JSON.parse(await js(`JSON.stringify(window.AppBridge.pages[0].vectorEdits||[])`));
  ok(afterUndo.every(e => Math.abs(e.dx || 0) < 6),
    '#502 Ctrl+Z 復原整組移動，edits=' + afterUndo.length);
  await key('Y', ['control']);
  const afterRedo = JSON.parse(await js(`JSON.stringify(window.AppBridge.pages[0].vectorEdits||[])`));
  ok(afterRedo.filter(e => Math.abs((e.dx || 0) - 190) < 6).length === 360,
    '#502 Ctrl+Y 重做整組移動，實際=' +
    afterRedo.filter(e => Math.abs((e.dx || 0) - 190) < 6).length);
  /* 存檔重開：原位置無形狀、新位置 360 條、無白色描邊形狀寫入 */
  const outInfo = JSON.parse(await js(`(async()=>{
    const out = await window.AppBridge.buildOutput();
    window.__out = out;
    return JSON.stringify({ len: out.length });
  })()`));
  ok(outInfo.len > 0, '#502 存檔輸出 ' + outInfo.len + ' bytes');
  await js(`window.AppBridge.openDocument('dense502-saved.pdf', window.__out, null, false)`);
  await sleep(1200);
  await js(`window.AppBridge.fitPage()`);
  await sleep(600);
  const reopened = JSON.parse(await js(`(async()=>{
    const shapes = await window.AppBridge.loadVectorShapes(0);
    const inRect = (s, x1, y1, x2, y2) => s.bbox &&
      s.bbox[0] >= x1 && s.bbox[1] >= y1 &&
      s.bbox[0] + s.bbox[2] <= x2 && s.bbox[1] + s.bbox[3] <= y2;
    return JSON.stringify({
      total: shapes.length,
      original: shapes.filter(s => inRect(s, 80, 510, 310, 710)).length,
      movedArea: shapes.filter(s => inRect(s, 270, 310, 500, 510)).length,
      whiteStroke: shapes.filter(s => Array.isArray(s.stroke) &&
        s.stroke.length >= 3 && Math.min(s.stroke[0], s.stroke[1], s.stroke[2]) > 0.95).length
    });
  })()`));
  ok(reopened.original === 0 && reopened.movedArea === 360 && reopened.whiteStroke === 0,
    '#502 存檔重開：原位置 0、新位置 360、白色描邊 0，實際=' + JSON.stringify(reopened));
  /* 重開後再框選原位置（真實滑鼠）：無殘影、選到 0 */
  await js(`document.querySelector('[data-tool="select"]').click()`);
  await sleep(250);
  await checkMarqueeGhost('#502 存檔重開後');
  ok(errors.length === 0, 'console error 0' + (errors.length ? ': ' + errors[0] : ''));
  console.log(pass + ' pass, ' + fail + ' fail');
  app.exit(fail ? 1 : 0);
});
