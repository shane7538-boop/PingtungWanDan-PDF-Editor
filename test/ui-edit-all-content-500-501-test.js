/* #500 編輯所有內容選線條/文字/圖片（單選/Shift/Ctrl/圈選/整組移動刪除）
   #501 圖片方形把手穩定出現（主頁/右頁/分割/連續、縮放後、拖曳縮放、Shift 等比）
   真實滑鼠/鍵盤。執行：xvfb-run -a npx electron --no-sandbox test/ui-edit-all-content-500-501-test.js */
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
  const win = new BrowserWindow({ width: 1600, height: 972, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'), contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) errors.push(msg); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await sleep(1500);
  const js = s => win.webContents.executeJavaScript(s);
  const { PDFDocument, rgb } = require('pdf-lib');
  const doc = await PDFDocument.create();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
  const img = await doc.embedPng(png);
  for (let i = 0; i < 3; i++) {
    const pg = doc.addPage([595, 842]);
    pg.drawText('HELLO500', { x: 100, y: 650, size: 20 });
    pg.drawLine({ start: { x: 100, y: 600 }, end: { x: 480, y: 600 },
      thickness: 3, color: rgb(0, 0, 1) });
    pg.drawImage(img, { x: 100, y: 430, width: 140, height: 90 });
  }
  const bytes = await doc.save();
  await js(`window.__f = new Uint8Array(${JSON.stringify(Array.from(bytes))})`);
  const reopen = async () => {
    await js(`window.AppBridge.openDocument('all500.pdf', window.__f, null, false)`);
    await sleep(1100);
    await js(`window.AppBridge.fitPage()`);
    await sleep(500);
    await js(`document.querySelector('[data-tool="editobjects"]').click()`);
    await sleep(250);
  };
  const rectOf = sel => js(`(()=>{const h=document.querySelector(${JSON.stringify(sel)});
    if(!h)return null;const b=h.getBoundingClientRect();
    return {l:b.left,t:b.top,w:b.width,h:b.height}})()`);
  const pt = async (sel, pdfX, pdfY) => {
    const r = await rectOf(sel);
    return { x: Math.round(r.l + (pdfX / 595) * r.w),
      y: Math.round(r.t + ((842 - pdfY) / 842) * r.h) };
  };
  const clickPdf = async (sel, pdfX, pdfY, modifiers) => {
    const a = await pt(sel, pdfX, pdfY);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: a.x, y: a.y, button: 'left', clickCount: 1, modifiers: modifiers || [] });
    await sleep(850);
    win.webContents.sendInputEvent({ type: 'mouseUp', x: a.x, y: a.y, button: 'left', clickCount: 1, modifiers: modifiers || [] });
    await sleep(650);
  };
  const dragPdf = async (sel, x1, y1, x2, y2, modifiers) => {
    const a = await pt(sel, x1, y1), b = await pt(sel, x2, y2);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: a.x, y: a.y, button: 'left', clickCount: 1, modifiers: modifiers || [] });
    await sleep(850);
    for (let i = 1; i <= 6; i++) {
      win.webContents.sendInputEvent({ type: 'mouseMove',
        x: Math.round(a.x + (b.x - a.x) * i / 6),
        y: Math.round(a.y + (b.y - a.y) * i / 6), modifiers: modifiers || [] });
      await sleep(90);
    }
    win.webContents.sendInputEvent({ type: 'mouseUp', x: b.x, y: b.y, button: 'left', clickCount: 1, modifiers: modifiers || [] });
    await sleep(800);
  };
  const selInfo = () => js(`(()=>{const B=window.AppBridge;return {
    vec:(B.selectedVectors||[]).length,
    texts:(B.selectedTexts||[]).length,
    anns:B.multiSel.size,
    annTypes:[...B.multiSel].map(id=>{for(const pg of B.pages){const a=(pg.anns||[]).find(x=>x.id===id);if(a)return a.type;}return '?';}),
    tool:B.tool,status:document.querySelector('#status-msg').textContent}})()`);
  const waitSel = async pred => {
    let cur = await selInfo();
    for (let i = 0; i < 40 && !pred(cur); i++) { await sleep(250); cur = await selInfo(); }
    return cur;
  };
  const handlesIn = sel => js(`(()=>{const h=document.querySelector(${JSON.stringify(sel)});
    if(!h)return {n:0,dirs:[]};
    const els=[...h.querySelectorAll('#ux-handles [data-handle-dir]')];
    return {n:els.length,dirs:els.map(e=>e.dataset.handleDir),
      visible:els.filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;}).length};})()`);

  /* ---- #500 單選文字：選取（不直接進編輯器）、拖移 ---- */
  await reopen();
  await clickPdf('#overlay', 150, 657);
  let s = await selInfo();
  ok(s.texts === 1 && !(await js(`!!document.querySelector('.te-editor')`)),
    '#500 單點文字＝選取文字物件（不直接編輯）' + JSON.stringify(s));
  await dragPdf('#overlay', 150, 657, 195, 622);
  const tb = await js(`(()=>{const a=(window.AppBridge.pages[0].anns||[]).find(a=>a.type==='textblock');
    return a?{x:Math.round(a.x),y:Math.round(a.y),text:a.text}:null})()`);
  ok(tb && tb.x > 130 && tb.text.includes('HELLO500'),
    '#500 拖移文字整塊移動 ' + JSON.stringify(tb));

  /* ---- #500 圈選線+文字+圖片，整組移動、刪除、存檔重開 ---- */
  await reopen();
  await dragPdf('#overlay', 80, 700, 520, 400);
  s = await waitSel(x => x.vec === 1 && x.texts === 1 && x.anns === 1);
  ok(s.vec === 1 && s.texts === 1 && s.anns === 1 && s.annTypes.includes('imageedit'),
    '#500 圈選同時選到線條+文字+圖片 ' + JSON.stringify(s));
  await dragPdf('#overlay', 200, 600, 245, 565);
  const moved = await js(`(()=>{const B=window.AppBridge,pg=B.pages[0];
    const im=(pg.anns||[]).find(a=>a.type==='imageedit');
    const tx=(pg.anns||[]).find(a=>a.type==='textblock');
    const ve=(pg.vectorEdits||[])[0]||{};
    return {imgX:im?Math.round(im.x):-1,txtX:tx?Math.round(tx.x):-1,vecDx:Math.round(ve.dx||0)};})()`);
  ok(moved.imgX > 130 && moved.txtX > 130 && moved.vecDx > 30,
    '#500 整組拖移三類同步移動（不線動字不動）' + JSON.stringify(moved));
  const reopenedText = await js(`(async()=>{const out=await window.AppBridge.buildOutput();
    await window.AppBridge.openDocument('out500.pdf',out,null,false);
    await new Promise(r=>setTimeout(r,900));
    const d=await window.AppBridge.pageText(window.AppBridge.pages[0]);
    return d.items.map(i=>i.str).join('|');})()`);
  ok((reopenedText.match(/HELLO500/g) || []).length === 1,
    '#500 整組移動存檔重開文字只剩一份：' + reopenedText);

  await reopen();
  await dragPdf('#overlay', 80, 700, 520, 400);
  await waitSel(x => x.vec === 1 && x.texts === 1 && x.anns === 1);
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Delete' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Delete' });
  await sleep(800);
  const afterDel = await js(`(()=>{const pg=window.AppBridge.pages[0];
    return {vecDel:(pg.vectorEdits||[]).some(e=>e.delete),
      imgLeft:(pg.anns||[]).some(a=>a.type==='imageedit'),
      txtErase:(pg.anns||[]).some(a=>a.type==='textblock'&&!a.text)};})()`);
  ok(afterDel.vecDel && !afterDel.imgLeft && afterDel.txtErase,
    '#500 整組 Delete 三類一起刪除 ' + JSON.stringify(afterDel));

  /* ---- #500 Shift/Ctrl 逐個加選三類 ---- */
  await reopen();
  await clickPdf('#overlay', 200, 600);
  await clickPdf('#overlay', 150, 657, ['shift']);
  await clickPdf('#overlay', 170, 475, ['control']);
  s = await selInfo();
  ok(s.vec === 1 && s.texts === 1 && s.anns === 1,
    '#500 Shift/Ctrl 加選線+文字+圖片 ' + JSON.stringify(s));

  /* ---- #501 主頁圖片把手：出現、縮放後仍在、拖曳縮放、Shift 等比 ---- */
  await reopen();
  await clickPdf('#overlay', 170, 475);
  let h = await handlesIn('#page-holder');
  ok(h.n === 9 && h.visible === 9, '#501 主頁選圖片 8 方點+旋轉點出現 ' + JSON.stringify(h));
  await js(`window.AppBridge.setScale(1.6)`);
  await sleep(900);
  h = await handlesIn('#page-holder');
  ok(h.n === 9 && h.visible === 9, '#501 縮放後把手仍出現 ' + JSON.stringify(h));
  await js(`window.AppBridge.fitPage()`);
  await sleep(700);
  // 連續選取/取消 5 次
  let stable = true;
  for (let i = 0; i < 5; i++) {
    await clickPdf('#overlay', 540, 200);
    await clickPdf('#overlay', 170, 475);
    h = await handlesIn('#page-holder');
    if (h.n !== 9) stable = false;
  }
  ok(stable, '#501 連續選取/取消 5 次把手每次出現');
  const img0 = await js(`(()=>{const a=window.AppBridge.pages[0].anns.find(a=>a.type==='imageedit');
    return {w:Math.round(a.w),h:Math.round(a.h)};})()`);
  const se = await js(`(()=>{const e=document.querySelector('#page-holder #ux-handles [data-handle-dir="se"]');
    const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()`);
  win.webContents.sendInputEvent({ type: 'mouseDown', x: se.x, y: se.y, button: 'left', clickCount: 1 });
  await sleep(200);
  for (let i = 1; i <= 5; i++) {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: se.x + i * 10, y: se.y + i * 6 });
    await sleep(80);
  }
  win.webContents.sendInputEvent({ type: 'mouseUp', x: se.x + 50, y: se.y + 30, button: 'left', clickCount: 1 });
  await sleep(600);
  const img1 = await js(`(()=>{const a=window.AppBridge.pages[0].anns.find(a=>a.type==='imageedit');
    return {w:Math.round(a.w),h:Math.round(a.h)};})()`);
  ok(img1.w > img0.w + 20 && img1.h > img0.h + 10,
    '#501 拖曳方形把手縮放圖片 ' + JSON.stringify({ img0, img1 }));
  h = await handlesIn('#page-holder');
  ok(h.n === 9, '#501 縮放拖曳後把手仍在 ' + JSON.stringify(h));
  // Shift+角點等比
  const ratio0 = img1.w / img1.h;
  const se2 = await js(`(()=>{const e=document.querySelector('#page-holder #ux-handles [data-handle-dir="se"]');
    const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()`);
  win.webContents.sendInputEvent({ type: 'mouseDown', x: se2.x, y: se2.y, button: 'left', clickCount: 1, modifiers: ['shift'] });
  await sleep(200);
  for (let i = 1; i <= 5; i++) {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: se2.x + i * 12, y: se2.y + i * 3, modifiers: ['shift'] });
    await sleep(80);
  }
  win.webContents.sendInputEvent({ type: 'mouseUp', x: se2.x + 60, y: se2.y + 15, button: 'left', clickCount: 1, modifiers: ['shift'] });
  await sleep(600);
  const img2 = await js(`(()=>{const a=window.AppBridge.pages[0].anns.find(a=>a.type==='imageedit');
    return {w:a.w,h:a.h};})()`);
  ok(Math.abs(img2.w / img2.h - ratio0) < 0.03 && img2.w > img1.w,
    '#501 Shift+角點等比縮放 ' + JSON.stringify({ ratio0, img2 }));

  /* ---- #501/#500 雙頁右頁 ---- */
  await reopen();
  await js(`document.getElementById('btn-twopage').click()`);
  await sleep(1200);
  await js(`document.querySelector('[data-tool="editobjects"]').click()`);
  await sleep(250);
  await clickPdf('#overlay2', 170, 475);
  h = await handlesIn('#page-holder2');
  ok(h.n === 9 && h.visible === 9, '#501 雙頁右頁選圖片把手出現 ' + JSON.stringify(h));
  await dragPdf('#overlay2', 80, 700, 430, 400);
  s = await waitSel(x => x.vec === 1 && x.texts === 1 && x.anns >= 1);
  ok(s.vec === 1 && s.texts === 1 && s.anns >= 1,
    '#500 雙頁右頁圈選三類 ' + JSON.stringify(s));

  /* ---- #501 分割區 ---- */
  await reopen();
  await js(`document.getElementById('btn-split').click()`);
  await sleep(1200);
  await js(`document.querySelector('[data-tool="editobjects"]').click()`);
  await sleep(250);
  await clickPdf('#overlay2', 170, 475);
  h = await handlesIn('#page-holder2');
  ok(h.n === 9 && h.visible === 9, '#501 分割區選圖片把手出現 ' + JSON.stringify(h));

  /* ---- #513 分割連續右區第 2 頁 ---- */
  await js(`document.getElementById('split-cont-btn').click()`);
  await sleep(1400);
  await js(`document.querySelector('[data-tool="editobjects"]').click()`);
  await js(`document.querySelector('#split-side-cont .split-cont-page[data-idx="1"]').scrollIntoView()`);
  await sleep(600);
  await clickPdf('#split-side-cont .split-cont-page[data-idx="1"] canvas.ann', 170, 475);
  h = await handlesIn('#split-side-cont .split-cont-page[data-idx="1"]');
  ok(h.n === 9 && h.visible === 9, '#513 分割連續右區第2頁圖片把手在右區 ' + JSON.stringify(h));
  h = await handlesIn('#split-main-cont .split-cont-page[data-idx="1"]');
  ok(h.n === 0, '#513 主區同頁無把手 ' + JSON.stringify(h));

  /* ---- #501/#500 連續捲動 ---- */
  await reopen();
  await js(`document.getElementById('btn-scroll').click()`);
  await sleep(1400);
  await js(`document.querySelector('[data-tool="editobjects"]').click()`);
  await sleep(250);
  await clickPdf('#scroll-view .scroll-page[data-idx="0"] canvas.ann', 170, 475);
  h = await handlesIn('#scroll-view .scroll-page[data-idx="0"]');
  ok(h.n === 9 && h.visible === 9, '#501 連續模式選圖片把手出現 ' + JSON.stringify(h));
  await dragPdf('#scroll-view .scroll-page[data-idx="0"] canvas.ann', 80, 700, 520, 400);
  s = await waitSel(x => x.vec === 1 && x.texts === 1 && x.anns >= 1);
  ok(s.vec === 1 && s.texts === 1 && s.anns >= 1,
    '#500 連續模式圈選三類 ' + JSON.stringify(s));

  ok(errors.length === 0, 'console error 0' + (errors.length ? ': ' + errors[0] : ''));
  console.log(pass + ' pass, ' + fail + ' fail');
  app.exit(fail ? 1 : 0);
});
