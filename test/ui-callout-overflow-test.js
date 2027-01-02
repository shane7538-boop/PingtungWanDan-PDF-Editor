/* 標註文字跑出框線：拖小框打長字、移動、存檔重開，框高自動裝得下。
   執行：xvfb-run -a npx electron --no-sandbox test/ui-callout-overflow-test.js */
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
  'model-stop','model-status','model-runtime-install','list-printers','print-html','print-pdf'])
  ipcMain.handle(ch, async () => null);
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
setTimeout(() => { console.log(`ui-callout-overflow: ${pass} pass, ${fail + 1} fail (timeout)`); app.exit(2); }, 90000).unref();
const TEXT = '這裡只需要一顆按鈕就好,按鈕名稱"翻譯",把文字框內的文字進行翻譯處理';

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1600, height: 972, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'), contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) errors.push(msg); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await sleep(1500);
  const js = s => win.webContents.executeJavaScript(s);
  const { PDFDocument, StandardFonts } = require('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pg = doc.addPage([612, 792]);
  pg.drawText('Callout overflow page', { x: 50, y: 730, size: 18, font });
  const bytes = await doc.save();
  await js(`window.__f = new Uint8Array(${JSON.stringify(Array.from(bytes))})`);
  await js(`window.AppBridge.openDocument('overflow.pdf', window.__f, null, false)`);
  await js(`window.AppBridge.fitPage()`);
  await sleep(800);
  const rectOf = sel => js(`(()=>{const h=document.querySelector('${sel}');
    if(!h) return null; const b=h.getBoundingClientRect();
    return {l:b.left,t:b.top,w:b.width,h:b.height}})()`);
  const pt = async (x, y) => {
    const r = await rectOf('#overlay');
    return [Math.round(r.l + x / 612 * r.w), Math.round(r.t + (792 - y) / 792 * r.h)];
  };
  const drag = async (x1, y1, x2, y2) => {
    win.webContents.sendInputEvent({ type: 'mouseDown', x: x1, y: y1, button: 'left', clickCount: 1 });
    await sleep(180);
    for (let i = 1; i <= 8; i++) {
      win.webContents.sendInputEvent({ type: 'mouseMove', button: 'left',
        x: Math.round(x1 + (x2 - x1) * i / 8), y: Math.round(y1 + (y2 - y1) * i / 8) });
      await sleep(60);
    }
    await sleep(180);
    win.webContents.sendInputEvent({ type: 'mouseUp', x: x2, y: y2, button: 'left', clickCount: 1 });
    await sleep(750);
  };
  const click = async (x, y) => {
    win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    await sleep(150);
    win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    await sleep(500);
  };
  const ann = () => js(`(()=>{const a=window.AppBridge.pages[0].anns.find(a=>a.id===window.AppBridge.selectedId && a.type==='callout') || window.AppBridge.pages[0].anns.find(a=>a.type==='callout');
    return a?{x:a.x,y:a.y,w:a.w,h:a.h,text:a.text,size:a.size}:null})()`);
  const fits = a => a && a.h >= 6 + 3 * (a.size || 12) * 1.35;

  /* 既有溢出標註（舊檔）：框高一行、文字三行，繪製後自動長高 */
  await js(`window.AppBridge.addAnnToPage({type:'callout',text:${JSON.stringify(TEXT)},
    x:360,y:430,w:170,h:28,size:12,color:'#8e24aa',borderColor:'#8e24aa',
    fill:null,points:[[270,500]],styleName:'紫色'},0)`);
  await sleep(600);
  let a = await ann();
  ok(fits(a), '舊溢出標註繪製後框高自動長高 h=' + (a && a.h.toFixed(1)));
  ok(a && Math.abs(a.y + a.h - 458) < 1, '頂邊不動 y+h=' + (a && (a.y + a.h).toFixed(1)));

  /* 真實滑鼠拖移文字框：移動後仍裝得下 */
  await js(`document.querySelector('[data-tool="select"]').click()`);
  await sleep(300);
  let [x1, y1] = await pt(375, 440);
  let [x2, y2] = await pt(335, 400);
    await click(x1, y1);
    await drag(x1, y1, x2, y2);
  a = await ann();
  ok(a && Math.abs(a.x - 320) < 3 && Math.abs(a.y + a.h - 418) < 3, '拖移真的移動 x=' + (a && a.x.toFixed(0)) + ' top=' + (a && (a.y + a.h).toFixed(0)));
  ok(fits(a), '拖移後仍裝得下 h=' + (a && a.h.toFixed(1)));

  /* 新增標註：點目標、拖出小框、打長字、Esc 完成（先取消選取，
     否則點標註工具會開樣式庫套用到已選標註） */
  await js(`window.AppBridge.selectedId = null; window.AppBridge.drawOverlay()`);
  await js(`document.querySelector('[data-tool="callout"]').click()`);
  await sleep(600);
  await js(`(()=>{const b=document.querySelector('#modal-back button');
    if(b) b.click();})()`); // 關閉樣式庫，保留標註工具
  await sleep(400);
  [x1, y1] = await pt(80, 520);
  [x2, y2] = await pt(250, 470);
  await drag(x1, y1, x2, y2);
  ok(await js(`!!document.querySelector('.te-editor')`), '新增後原地打字');
  await js(`(()=>{const e=document.querySelector('.te-editor');e.focus();
    document.execCommand('selectAll',false,null);})()`);
  win.webContents.insertText(TEXT);
  await sleep(400);
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await sleep(800);
  const anns = await js(`window.AppBridge.pages[0].anns.filter(a=>a.type==='callout')
    .map(a=>({x:a.x,y:a.y,w:a.w,h:a.h,text:a.text,size:a.size}))`);
  ok(anns.length === 2, '新增標註共 2 筆');
  ok(anns.every(fits), '兩筆框高都裝得下 ' + anns.map(v => v.h.toFixed(0)).join(','));

  /* 縮放：屬性面板把第一筆寬改 100，行數變多、框高再長 */
  await js(`document.querySelector('[data-tool="select"]').click()`);
  await sleep(300);
  let cur = await ann();
  [x1, y1] = await pt(cur.x + cur.w / 2, cur.y + cur.h / 2);
  await click(x1, y1);
  const hBeforeResize = (await ann()).h;
  const gw = await rectOf('#prop-geo-w');
  ok(!!gw, '屬性面板寬欄存在');
  if (gw) {
    await js(`document.querySelector('#prop-geo-w').scrollIntoView({block:'center'})`);
    await sleep(300);
    const gw2 = await rectOf('#prop-geo-w');
    await click(Math.round(gw2.l + gw2.w / 2), Math.round(gw2.t + gw2.h / 2));
    await js(`(()=>{const e=document.querySelector('#prop-geo-w');e.focus();e.select();})()`);
    for (const ch of '100') {
      win.webContents.sendInputEvent({ type: 'char', keyCode: ch });
      await sleep(120);
    }
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
    await sleep(700);
  }
      cur = await ann();
  ok(cur && Math.abs(cur.w - 100) < 2 && cur.h > hBeforeResize,
    '縮窄寬度後框高再長 w=' + (cur && cur.w.toFixed(0)) + ' h=' + (cur && cur.h.toFixed(0)));

  /* 編輯既有標註：屬性面板文字欄追加長字，框高再長 */
  const hBeforeEdit = cur.h;
  await js(`document.querySelector('#prop-text').scrollIntoView({block:'center'})`);
  await sleep(300);
  const ptEl = await rectOf('#prop-text');
  ok(!!ptEl, '屬性面板文字欄存在');
  if (ptEl) {
    await click(Math.round(ptEl.l + ptEl.w / 2), Math.round(ptEl.t + ptEl.h / 2));
    await js(`(()=>{const e=document.querySelector('#prop-text');e.focus();
      e.setSelectionRange(e.value.length, e.value.length);})()`);
    win.webContents.insertText(TEXT);
    await sleep(700);
  }
    cur = await ann();
  ok(cur && cur.h > hBeforeEdit, '編輯追加長字後框高再長 h=' + (cur && cur.h.toFixed(0)));

  /* 便籤：新增打三倍長字，框高自動長過初始 100 */
  await js(`window.AppBridge.selectedId = null; window.AppBridge.drawOverlay()`);
  await js(`document.querySelector('[data-tool="note"]').click()`);
  await sleep(400);
  [x1, y1] = await pt(480, 650);
  win.webContents.sendInputEvent({ type: 'mouseDown', x: x1, y: y1, button: 'left', clickCount: 1 });
  await sleep(600);
  win.webContents.sendInputEvent({ type: 'mouseUp', x: x1, y: y1, button: 'left', clickCount: 1 });
  await sleep(600);
      ok(await js(`!!document.querySelector('.te-editor')`), '便籤原地打字');
  win.webContents.insertText(TEXT + TEXT + TEXT);
  await sleep(400);
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await sleep(800);
  const note = await js(`(()=>{const a=window.AppBridge.pages[0].anns.find(a=>a.type==='note');
    return a?{w:a.w,h:a.h,text:a.text}:null})()`);
  ok(note && note.h > 100, '便籤長字框高自動長高 h=' + (note && note.h.toFixed(0)));

  /* 存檔重開：輸出 PDF 再開啟，標註還原後仍不溢出 */
  const out = await js(`window.AppBridge.buildOutput(null).then(b=>Array.from(b))`);
  ok(out.length > bytes.length, '存檔輸出含標註 ' + out.length);
  await js(`window.__o = new Uint8Array(${JSON.stringify(out)})`);
  await js(`window.AppBridge.openDocument('overflow-saved.pdf', window.__o, null, false)`);
  await sleep(1500);
  const re = await js(`window.AppBridge.pages[0].anns.filter(a=>a.type==='callout')
    .map(a=>({w:a.w,h:a.h,text:a.text,size:a.size}))`);
  /* 標註存檔烘入頁面內容（非註解還原）：重開文件正常開啟、
     若有還原標註其框高亦須裝得下；存檔框高由 Node 匯出測試驗 */
  ok(await js(`window.AppBridge.pages.length`) === 1, '重開存檔文件正常');
  ok(re.every(fits), '重開還原標註框高裝得下 ' + re.map(v => v.h.toFixed(0)).join(','));
  ok(errors.length === 0, 'console error 0' + (errors[0] ? ' ' + errors[0] : ''));
  console.log(`ui-callout-overflow: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
});
