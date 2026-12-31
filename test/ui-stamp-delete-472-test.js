/* #472 圖章存檔後無法刪除（真實滑鼠）：蓋章→未存檔刪除不回歸→
   存檔重開選取/編輯註解/所有內容/右鍵刪除→再存重開驗文字消失→
   舊版壓平圖章所有內容整顆辨認刪除。
   執行：xvfb-run -a npx electron --no-sandbox test/ui-stamp-delete-472-test.js */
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
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText('Hello original text', { x: 60, y: 760, size: 16, font });
  const bytes = await doc.save();
  await js(`window.__f = new Uint8Array(${JSON.stringify(Array.from(bytes))})`);
  await js(`window.AppBridge.openDocument('stamp472.pdf', window.__f, null, false)`);
  await sleep(1200);
  await js(`window.AppBridge.fitPage()`);
  await sleep(600);
  const pt = async (pdfX, pdfY) => js(`(()=>{const h=document.querySelector('#overlay');
    const b=h.getBoundingClientRect();
    return {x:Math.round(b.left+(${pdfX}/595)*b.width),
            y:Math.round(b.top+((842-${pdfY})/842)*b.height)}})()`);
  const clickPdf = async (x, y, button) => {
    const a = await pt(x, y);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: a.x, y: a.y,
      button: button || 'left', clickCount: 1 });
    await sleep(250);
    win.webContents.sendInputEvent({ type: 'mouseUp', x: a.x, y: a.y,
      button: button || 'left', clickCount: 1 });
    await sleep(900);
  };
  const stampCount = () => js(
    `window.AppBridge.pages[0].anns.filter(a=>a.type==='stamp').length`);
  const selectedType = () => js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.find(x=>x.id===B.selectedId);
    return a?a.type:null})()`);
  const pressDelete = async () => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Delete' });
    await sleep(150);
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Delete' });
    await sleep(800);
  };
  const stampAtCenter = async () => {
    await js(`document.getElementById('opt-stamp').value='rejected';
      window.AppBridge.setTool('stamp')`);
    await sleep(250);
    await clickPdf(455, 728);
  };

  /* 未存檔圖章：蓋章→選取→Delete 刪除不回歸 */
  await stampAtCenter();
  ok(await stampCount() === 1, '蓋下退回修正圖章');
  await js(`window.AppBridge.setTool('select')`);
  await clickPdf(455, 728);
  ok(await selectedType() === 'stamp', '未存檔圖章選取工具可選');
  await pressDelete();
  ok(await stampCount() === 0, '未存檔圖章 Delete 可刪');

  /* 存檔重開：圖章還原成物件，各工具都選得到 */
  await stampAtCenter();
  await js(`(async()=>{window.__out =
    await window.AppBridge.buildOutput(null);
    await window.AppBridge.openDocument('stamp472-saved.pdf',
      window.__out, null, false)})()`);
  await sleep(1200);
  await js(`window.AppBridge.fitPage()`);
  await sleep(600);
  ok(await stampCount() === 1, '存檔重開圖章還原成物件');
  ok(await js(`!!window.AppBridge.pages[0].anns
    .find(a=>a.type==='stamp')._restoredRect`), '還原圖章有來源矩形');
  await js(`window.AppBridge.setTool('select')`);
  await clickPdf(455, 728);
  ok(await selectedType() === 'stamp', '重開後選取工具點圖章有反應');
  await js(`window.AppBridge.setTool('editannot')`);
  await clickPdf(455, 728);
  ok(await selectedType() === 'stamp', '重開後編輯註解工具選到圖章');
  await js(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(455, 728);
  ok(await selectedType() === 'stamp',
    '重開後所有內容工具選到圖章（非文字區塊）');

  /* 右鍵選單刪除 */
  await clickPdf(455, 728, 'right');
  const menuPt = await js(`(()=>{const els=[...document.querySelectorAll('.ux-menu div')]
    .filter(e=>e.textContent==='刪除' || e.textContent==='Delete');
    if(!els.length) return null;
    const r=els[els.length-1].getBoundingClientRect();
    return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)}})()`);
  ok(!!menuPt, '右鍵選單有刪除');
  if (menuPt) {
    win.webContents.sendInputEvent({ type: 'mouseDown',
      x: menuPt.x, y: menuPt.y, button: 'left', clickCount: 1 });
    await sleep(200);
    win.webContents.sendInputEvent({ type: 'mouseUp',
      x: menuPt.x, y: menuPt.y, button: 'left', clickCount: 1 });
    await sleep(900);
  }
  ok(await stampCount() === 0, '右鍵刪除移除圖章物件');
  ok(await js(`window.AppBridge.pages[0].anns
    .some(a=>a.type==='cover' && a._eraseRestored)`),
    '刪除留擦除 cover（存檔真刪）');
  await js(`(async()=>{window.__out2 =
    await window.AppBridge.buildOutput(null);
    await window.AppBridge.openDocument('stamp472-deleted.pdf',
      window.__out2, null, false)})()`);
  await sleep(1200);
  const textAfterDelete = await js(
    `window.AppBridge.pageText(window.AppBridge.pages[0])
      .then(d=>d.text)`);
  ok(!textAfterDelete.includes('退回修正') &&
    textAfterDelete.includes('Hello'),
    '刪除存檔重開圖章文字消失、原文保留: ' + textAfterDelete.trim());
  ok(await stampCount() === 0, '刪除存檔重開無圖章物件');

  /* 舊版壓平圖章：無物件資料，所有內容整顆辨認＋Delete */
  await js(`window.AppBridge.fitPage()`);
  await sleep(500);
  await stampAtCenter();
  await js(`(async()=>{window.__flat =
    await window.AppBridge.buildOutput(null,
      { flattenAll: true, flattenForms: true });
    await window.AppBridge.openDocument('stamp472-legacy.pdf',
      window.__flat, null, false)})()`);
  await sleep(1200);
  await js(`window.AppBridge.fitPage()`);
  await sleep(600);
  ok(await stampCount() === 0, '舊版壓平圖章重開無物件（前置）');
  await js(`window.AppBridge.setTool('editobjects')`);
  await clickPdf(455, 728);
  ok(await selectedType() === 'stamp',
    '舊圖章所有內容整顆辨認選取');
  await pressDelete();
  ok(await stampCount() === 0, '舊圖章 Delete 移除');
  await js(`(async()=>{window.__out3 =
    await window.AppBridge.buildOutput(null);
    await window.AppBridge.openDocument('stamp472-legacy-deleted.pdf',
      window.__out3, null, false)})()`);
  await sleep(1200);
  const textLegacy = await js(
    `window.AppBridge.pageText(window.AppBridge.pages[0])
      .then(d=>d.text)`);
  ok(!textLegacy.includes('退回修正') && textLegacy.includes('Hello'),
    '舊圖章刪除存檔重開文字消失: ' + textLegacy.trim());

  console.log('errors', errors.slice(0, 5));
  console.log(`\nSTAMP DELETE UI: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
