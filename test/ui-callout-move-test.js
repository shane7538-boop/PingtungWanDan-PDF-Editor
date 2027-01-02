/* 標註文字框與箭頭各自移動＋一顆「翻譯」按鈕＋存檔重開（item1）UI 實測。
   真實滑鼠 sendInputEvent。執行：
   xvfb-run -a npx electron --no-sandbox test/ui-callout-move-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
let store = { prefs: { translateEngine: 'google', llmTargetLang: 'zh-TW', uiLanguage: 'zh-Hant' } };
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
ipcMain.handle('google-translate', async (_e, o) => ({
  text: '譯文：' + o.text, detectedLang: 'en' }));
for (const ch of ['open-pdf','open-files','open-external','save-pdf','save-file','choose-folder',
  'clipboard-read','clipboard-write-text','clipboard-write-image','encrypt-pdf','sign-pdf',
  'office-to-pdf','scanner-list','scanner-scan','verify-signatures','tsa-request','pending-open',
  'app-version','read-file-path','open-image','save-overwrite','save-to-folder','email-document',
  'url-to-pdf','html-to-pdf','ocr-start','ocr-recognize','ocr-cancel','check-update',
  'open-app-folder','watch-folder-start','watch-folder-stop','rust-engine','llm-chat','llm-test',
  'model-search','model-files','model-download','model-cancel','model-list','model-start',
  'model-stop','model-status','model-runtime-install','list-printers','print-html','print-pdf',
  'bing-translate'])
  ipcMain.handle(ch, async () => null);
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
setTimeout(() => { console.log(`ui-callout-move: ${pass} pass, ${fail + 1} fail (timeout)`); app.exit(2); }, 120000).unref();

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1600, height: 972, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'), contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg, line, src) => { if (level >= 3) errors.push(msg + ' @' + src + ':' + line); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await sleep(1500);
  const js = s => win.webContents.executeJavaScript(s);
  const { PDFDocument, StandardFonts } = require('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 2; i++) {
    const pg = doc.addPage([612, 792]);
    pg.drawText('Callout move page ' + (i + 1), { x: 50, y: 730, size: 18, font });
  }
  const bytes = await doc.save();
  await js(`window.__f = new Uint8Array(${JSON.stringify(Array.from(bytes))})`);
  await js(`window.AppBridge.openDocument('callout-move.pdf', window.__f, null, false)`);
  await sleep(1200);
  await js(`window.AppBridge.addAnnToPage(
    {type:'callout',text:'Check this part',x:320,y:430,w:180,h:60,size:12,
     color:'#f9a825',fill:'#f9a825',cloud:true,shape:'cloud',
     points:[[200,560]],styleName:'黃色雲',lineWidth:2}, 0)`);
  await sleep(400);
  await js(`document.querySelector('[data-tool="select"]').click()`);
  await sleep(300);

  const rectOf = sel => js(`(()=>{const h=document.querySelector('${sel}');
    if(!h) return null; const b=h.getBoundingClientRect();
    return {l:b.left,t:b.top,w:b.width,h:b.height}})()`);
  const pt = async (x, y, sel) => {
    const r = await rectOf(sel || '#page-holder');
    return [Math.round(r.l + x / 612 * r.w), Math.round(r.t + (792 - y) / 792 * r.h)];
  };
  const drag = async (x1, y1, x2, y2, sel) => {
    const [ax, ay] = await pt(x1, y1, sel);
    const [bx, by] = await pt(x2, y2, sel);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: ax, y: ay, button: 'left', clickCount: 1 });
    await sleep(200);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: (ax + bx) / 2, y: (ay + by) / 2 });
    await sleep(200);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: bx, y: by });
    await sleep(200);
    win.webContents.sendInputEvent({ type: 'mouseUp', x: bx, y: by, button: 'left', clickCount: 1 });
    await sleep(700);
  };
  const click = async (x, y, sel) => {
    const [ax, ay] = await pt(x, y, sel);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: ax, y: ay, button: 'left', clickCount: 1 });
    await sleep(180);
    win.webContents.sendInputEvent({ type: 'mouseUp', x: ax, y: ay, button: 'left', clickCount: 1 });
    await sleep(650);
  };
  const ann = () => js(`(()=>{const a=window.AppBridge.pages[0].anns.find(x=>x.type==='callout');
    return a?{x:a.x,y:a.y,w:a.w,h:a.h,pt:a.points[0],text:a.text}:null})()`);
  const near = (v, t, tol) => Math.abs(v - t) <= (tol || 3);

  /* 1. 拖文字框：框移 (+50,-40)，箭頭端點不動 */
  await drag(410, 460, 460, 420);
  let a = await ann();
  ok(near(a.x, 370) && near(a.y, 390), '拖文字框框移動 ' + JSON.stringify(a));
  ok(near(a.pt[0], 200) && near(a.pt[1], 560), '拖文字框箭頭端點不動');

  /* 2. 拖箭頭端點：端點移 (-40,+30)，文字框不動 */
  await drag(200, 560, 160, 590);
  a = await ann();
  ok(near(a.pt[0], 160) && near(a.pt[1], 590), '拖端點端點移動 ' + JSON.stringify(a.pt));
  ok(near(a.x, 370) && near(a.y, 390), '拖端點文字框不動');

  /* 3. 拖引線本身：端點跟著移，文字框不動 */
  const mid = await js(`(()=>{const a=window.AppBridge.pages[0].anns.find(x=>x.type==='callout');
    const lp=window.CalloutCore.leaderPoints(a.points[0],a,a.leaderShape);
    return [(lp[0][0]+lp[1][0])/2,(lp[0][1]+lp[1][1])/2]})()`);
  await drag(mid[0], mid[1], mid[0] + 30, mid[1] - 20);
  a = await ann();
  ok(near(a.pt[0], 190) && near(a.pt[1], 570), '拖引線端點跟著移動 ' + JSON.stringify(a.pt));
  ok(near(a.x, 370) && near(a.y, 390), '拖引線文字框不動');

  /* 4. 點包圍盒空白不誤選 */
  await click(100, 700);
  ok(await js(`window.AppBridge.selectedId`) == null, '點空白取消選取');
  await click(200, 420);
  ok(await js(`window.AppBridge.selectedId`) == null, '點標註包圍盒空白不誤選');

  /* 5. 選取後屬性面板一顆「翻譯」按鈕，翻譯框內文字寫回 */
  await click(460, 420);
  await sleep(400);
  const btn = await js(`(()=>{const b=document.getElementById('prop-callout-translate');
    return b?{text:b.textContent.trim(),
      count:document.querySelectorAll('#prop-callout-translate').length}:null})()`);
  ok(btn && btn.text === '翻譯' && btn.count === 1, '屬性面板一顆「翻譯」按鈕 ' + JSON.stringify(btn));
  await js(`document.getElementById('prop-callout-translate').click()`);
  await sleep(1200);
  a = await ann();
  ok(a.text === '譯文：Check this part', '按翻譯後譯文寫回文字框 ' + a.text);

  /* 6. 存檔重開：框/端點/譯文保持，仍可各自移動 */
  const outLen = await js(`window.AppBridge.buildOutput(null).then(b=>{
    window.__out=b; return b.length})`);
  ok(outLen > bytes.length, '另存 PDF 含標註 ' + outLen);
  await js(`window.AppBridge.openDocument('callout-move-reopen.pdf', window.__out, null, true)`);
  await sleep(1500);
  a = await ann();
  ok(a && near(a.x, 370) && near(a.y, 390) && near(a.pt[0], 190) && near(a.pt[1], 570),
    '存檔重開框與端點位置保持 ' + JSON.stringify(a));
  ok(a && a.text === '譯文：Check this part', '存檔重開譯文保持');
  await js(`window.AppBridge.setScale(0.85)`);
  await sleep(600);
  await js(`document.querySelector('[data-tool="select"]').click()`);
  await sleep(300);
  await drag(460, 420, 410, 460);
  a = await ann();
  ok(near(a.x, 320) && near(a.y, 430) && near(a.pt[0], 190) && near(a.pt[1], 570),
    '重開後拖文字框端點仍不動 ' + JSON.stringify(a));
  await drag(190, 570, 230, 540);
  a = await ann();
  ok(near(a.pt[0], 230) && near(a.pt[1], 540) && near(a.x, 320) && near(a.y, 430),
    '重開後拖端點文字框仍不動 ' + JSON.stringify(a));

  /* 7. 連續捲動：拖文字框端點不動、拖端點框不動 */
  await js(`document.querySelector('#btn-scroll').click()`);
  await sleep(1000);
  await js(`window.ScrollView && window.ScrollView.setScale && window.ScrollView.setScale(0.6)`);
  await sleep(600);
  await js(`document.querySelector('[data-tool="select"]').click()`);
  await sleep(300);
  const sel = '.scroll-page[data-idx="0"] canvas.ann';
  await drag(410, 460, 440, 440, sel);
  a = await ann();
  ok(near(a.x, 350, 5) && near(a.y, 410, 5) && near(a.pt[0], 230) && near(a.pt[1], 540),
    '連續捲動拖文字框端點不動 ' + JSON.stringify(a));
  await drag(230, 540, 200, 570, sel);
  a = await ann();
  ok(near(a.pt[0], 200, 5) && near(a.pt[1], 570, 5) && near(a.x, 350, 5),
    '連續捲動拖端點文字框不動 ' + JSON.stringify(a));

  ok(errors.length === 0, 'console error 0' + (errors[0] ? ' ' + errors[0] : ''));
  console.log(`ui-callout-move: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
