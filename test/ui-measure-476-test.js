/* #476 測量單位/校準/Shift 吸附與鎖方向真實滑鼠 UI 測試：
   1. 結果視窗預設 mm、圖面 pt 數與目前比例、單位下拉即時重算並記住
   2. 結果視窗內校準入口：已知長度校準（本文件）→ 回結果視窗即時重算
   3. 只限本頁校準蓋過本文件、別頁不受影響；回復實際尺寸；舊填法直接填比例
   4. 切換/新開文件不串用別份文件的校準
   5. Shift 測量落點吸附水平、Shift 拉線吸附、Shift 拖移物件鎖水平、
      同一次 Shift 拖曳先右移再上移切換鎖垂直
   只用自產測試 PDF。執行：xvfb-run -a npx electron --no-sandbox test/ui-measure-476-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const PDFLib = require('@cantoo/pdf-lib');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();

let store = { prefs: { uiLanguage: 'zh-Hant' } }; // 未設測量單位 → 預設 mm
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => {
  const f = path.join(ROOT, 'assets/sRGB.icc');
  return fs.existsSync(f) ? new Uint8Array(fs.readFileSync(f)) : new Uint8Array(0);
});
for (const ch of ['open-pdf', 'open-files', 'open-external', 'save-pdf', 'save-file', 'choose-folder',
  'clipboard-read', 'clipboard-write-text', 'clipboard-write-image', 'encrypt-pdf', 'sign-pdf',
  'office-to-pdf', 'scanner-list', 'scanner-scan', 'verify-signatures', 'tsa-request', 'pending-open',
  'app-version', 'read-file-path', 'open-image', 'save-overwrite', 'save-to-folder', 'email-document',
  'url-to-pdf', 'html-to-pdf', 'ocr-start', 'ocr-recognize', 'ocr-cancel', 'check-update',
  'open-app-folder', 'watch-folder-start', 'watch-folder-stop', 'rust-engine', 'llm-chat', 'llm-test',
  'model-search', 'model-files', 'model-download', 'model-cancel', 'model-list', 'model-start',
  'model-stop', 'model-status', 'model-runtime-install', 'list-printers', 'print-html', 'print-pdf',
  'hw-specs', 'gpu-list', 'window-control'])
  ipcMain.handle(ch, async () => (ch === 'list-printers' || ch === 'model-list' ? [] : null));

let pass = 0, fail = 0;
const ok = (c, n, d) => { if (c) { pass++; console.log('  ok', n, d || ''); } else { fail++; console.log('  FAIL', n, d || ''); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
setTimeout(() => { console.log(`ui-measure-476: ${pass} pass, ${fail + 1} fail (timeout)`); app.exit(2); }, 150000).unref();

app.whenReady().then(async () => {
  const errors = [];
  try {
    const win = new BrowserWindow({ width: 1440, height: 960, show: true,
      webPreferences: { preload: path.join(ROOT, 'src/preload.js'), contextIsolation: true } });
    win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) errors.push(msg); });
    await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
    await sleep(1500);
    const js = s => win.webContents.executeJavaScript(s, true);
    const mouse = (type, x, y, extra) => win.webContents.sendInputEvent(
      Object.assign({ type, x, y }, extra || {}));
    const clickXY = async (x, y, shift) => {
      const mod = shift ? { modifiers: ['shift'] } : {};
      mouse('mouseMove', x, y, mod);
      mouse('mouseDown', x, y, Object.assign({ button: 'left', clickCount: 1, buttons: 1 }, mod));
      await sleep(70);
      mouse('mouseUp', x, y, Object.assign({ button: 'left', clickCount: 1, buttons: 0 }, mod));
      await sleep(260);
    };
    const clickEl = async (sel) => {
      const r = await js(`(()=>{ const e=document.querySelector(${JSON.stringify(sel)}); if(!e)return null; const b=e.getBoundingClientRect(); return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)}; })()`);
      if (!r) throw new Error('missing element: ' + sel);
      await clickXY(r.x, r.y);
    };
    const pdfPt = (px, py) => js(`(()=>{
      const ov=document.getElementById('overlay').getBoundingClientRect();
      const [vx,vy]=window.AppBridge.pdfToView(${px},${py});
      return {x:Math.round(ov.left+vx),y:Math.round(ov.top+vy)}; })()`);
    const clickPdf = async (px, py, shift) => {
      const p = await pdfPt(px, py); await clickXY(p.x, p.y, shift);
    };
    const enter = async () => {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
      await sleep(350);
    };
    const setField = (sel, val) => js(`(()=>{
      const e=document.querySelector(${JSON.stringify(sel)});
      e.value=${JSON.stringify(String(val))};
      e.dispatchEvent(new Event('input',{bubbles:true}));
      e.dispatchEvent(new Event('change',{bubbles:true}));
      return e.value; })()`);
    const mrText = () => js(`document.getElementById('mr-result')?.textContent || ''`);
    const mrDetail = () => js(`document.getElementById('mr-detail')?.textContent || ''`);
    const measureDist100 = async (y) => {
      await clickEl('button[data-tool="measureDist"]');
      await sleep(150);
      await clickPdf(100, y || 600);
      await clickPdf(200, y || 600);
      await enter();
    };

    const doc = await PDFLib.PDFDocument.create();
    doc.addPage([600, 800]); doc.addPage([600, 800]);
    const bytes = await doc.save();
    await js(`window.AppBridge.openDocument('measure476.pdf', new Uint8Array(${JSON.stringify([...bytes])}), null)`);
    await sleep(800);
    await js(`window.AppBridge.setScale(1)`);
    await sleep(500);
    await clickEl('#tabs .tab[data-tab="comment"]');
    await sleep(250);

    /* ---- A. 預設 mm、結果視窗資訊、單位切換即時重算並記住 ---- */
    await measureDist100();
    let t = await mrText();
    ok(/距離\s+35\.3\s*mm/.test(t), 'default unit mm, 100pt=35.3mm', t);
    let d = await mrDetail();
    ok(/圖面：100 pt/.test(d) && /1 pt = 0\.3528 mm/.test(d) && /實際尺寸，未校準/.test(d),
      'detail shows pt and actual scale', d);
    await setField('#mr-unit', 'in');
    await sleep(200);
    t = await mrText();
    ok(/距離\s+1\.4\s*inch/.test(t), 'unit switch recalculates to inch', t);
    ok(store.prefs && store.prefs.measureUnit === 'in', 'unit remembered in prefs',
      JSON.stringify(store.prefs));
    await clickEl('#modal-ok');
    await sleep(300);
    let anns = await js(`window.AppBridge.pages[0].anns.filter(a=>a.type==='measure').map(a=>a.text)`);
    ok(anns.length === 1 && /inch/.test(anns[0]), 'page mark follows chosen unit', JSON.stringify(anns));

    /* ---- B. 結果視窗校準入口：已知長度 100pt=1000mm（本文件） ---- */
    await measureDist100(550);
    t = await mrText();
    ok(/inch/.test(t), 'remembered unit used next measurement', t);
    await clickEl('#mr-calibrate');
    await sleep(400);
    const calPt = await js(`document.getElementById('cal-pt')?.value || ''`);
    ok(Math.abs(parseFloat(calPt) - 100) < 1, 'calibration pt auto-filled from measurement', calPt);
    await setField('#cal-unit', 'mm');
    await setField('#cal-known', '1000');
    await sleep(200);
    const readout = await js(`document.getElementById('cal-readout')?.textContent || ''`);
    ok(/1 pt = 10 mm/.test(readout), 'known-length readout 1pt=10mm', readout);
    await clickEl('#modal-ok'); // 套用
    await sleep(450);
    d = await mrDetail();
    ok(/本文件校準/.test(d), 'back to result with document calibration', d);
    await setField('#mr-unit', 'mm');
    await sleep(200);
    t = await mrText();
    ok(/距離\s+1000\.0\s*mm/.test(t), 'calibrated result 1000mm', t);
    await clickEl('#modal-ok');
    await sleep(300);

    /* ---- C. 只限本頁校準：第 2 頁 100pt=500mm，第 1 頁仍 1000mm ---- */
    await js(`window.AppBridge.goPage(1)`);
    await sleep(600);
    await measureDist100();
    t = await mrText();
    ok(/1000\.0\s*mm/.test(t), 'page2 uses document calibration first', t);
    await clickEl('#mr-calibrate');
    await sleep(400);
    await clickEl('input[name="cal-scope"][value="page"]');
    await setField('#cal-unit', 'mm');
    await setField('#cal-known', '500');
    await sleep(200);
    await clickEl('#modal-ok');
    await sleep(450);
    t = await mrText(); d = await mrDetail();
    ok(/500\.0\s*mm/.test(t) && /只限本頁校準/.test(d), 'page-only calibration applies', t + ' | ' + d);
    await clickEl('#modal-cancel');
    await sleep(300);
    await js(`window.AppBridge.goPage(0)`);
    await sleep(600);
    await measureDist100(500);
    t = await mrText();
    ok(/1000\.0\s*mm/.test(t), 'page1 unaffected by page2 calibration', t);
    await clickEl('#modal-cancel');
    await sleep(300);

    /* ---- D. 舊填法直接填比例 + 回復實際尺寸 ---- */
    await clickEl('button[data-act="calibrate"]');
    await sleep(400);
    await clickEl('input[name="cal-mode"][value="direct"]');
    await setField('#cal-unit2', 'mm');
    await setField('#cal-direct', '17.65');
    await sleep(200);
    const readout2 = await js(`document.getElementById('cal-readout')?.textContent || ''`);
    ok(/1 pt = 17\.65 mm/.test(readout2), 'direct old-method readout', readout2);
    await clickEl('#modal-ok');
    await sleep(350);
    await measureDist100(450);
    t = await mrText();
    ok(/1765\.0\s*mm/.test(t), 'direct calibration applied', t);
    await clickEl('#mr-calibrate');
    await sleep(400);
    await clickEl('#cal-restore');
    await sleep(200);
    await clickEl('#modal-ok');
    await sleep(450);
    t = await mrText(); d = await mrDetail();
    ok(/35\.3\s*mm/.test(t) && /實際尺寸，未校準/.test(d), 'restore actual size', t + ' | ' + d);
    await clickEl('#modal-cancel');
    await sleep(300);

    /* ---- E. 新文件不串用校準（先在舊文件校準，再開新分頁量） ---- */
    await clickEl('button[data-act="calibrate"]');
    await sleep(400);
    await clickEl('input[name="cal-mode"][value="direct"]');
    await setField('#cal-unit2', 'mm');
    await setField('#cal-direct', '10');
    await clickEl('#modal-ok');
    await sleep(350);
    const doc2 = await PDFLib.PDFDocument.create();
    doc2.addPage([600, 800]);
    const bytes2 = await doc2.save();
    await js(`window.AppBridge.openDocument('other.pdf', new Uint8Array(${JSON.stringify([...bytes2])}), null, true)`);
    await sleep(800);
    await js(`window.AppBridge.setScale(1)`);
    await sleep(500);
    await measureDist100();
    t = await mrText(); d = await mrDetail();
    ok(/35\.3\s*mm/.test(t) && /實際尺寸，未校準/.test(d),
      'new document does not inherit calibration', t + ' | ' + d);
    await clickEl('#modal-cancel');
    await sleep(300);

    /* ---- F. Shift 測量落點吸附水平 ---- */
    await clickEl('button[data-tool="measureDist"]');
    await sleep(150);
    await clickPdf(100, 400);
    await clickPdf(200, 430, true); // Shift 點擊：吸附水平，y 回 400
    await enter();
    t = await mrText();
    ok(/距離/.test(t), 'shift measure result shown', t);
    await clickEl('#modal-ok');
    await sleep(300);
    const mAnn = await js(`(()=>{ const a=window.AppBridge.pages[0].anns.filter(x=>x.type==='measure').pop();
      return a ? a.points : null; })()`);
    ok(mAnn && Math.abs(mAnn[1][1] - 400) < 1.5 && mAnn[1][0] > 195,
      'shift click snapped to horizontal', JSON.stringify(mAnn));

    /* ---- G. Shift 拉線吸附（線條） ---- */
    await js(`window.AppBridge.setTool('line')`);
    await sleep(150);
    let p0 = await pdfPt(100, 300), p1 = await pdfPt(200, 340);
    mouse('mouseMove', p0.x, p0.y);
    mouse('mouseDown', p0.x, p0.y, { button: 'left', clickCount: 1, buttons: 1 });
    await sleep(80);
    mouse('mouseMove', p1.x, p1.y, { modifiers: ['shift'], buttons: 1 });
    await sleep(120);
    mouse('mouseUp', p1.x, p1.y, { button: 'left', clickCount: 1, buttons: 0, modifiers: ['shift'] });
    await sleep(350);
    const lineAnn = await js(`(()=>{ const a=window.AppBridge.pages[0].anns.filter(x=>x.type==='line').pop();
      return a ? {points:a.points, snapLabel:a.snapLabel||null} : null; })()`);
    ok(lineAnn && Math.abs(lineAnn.points[1][1] - lineAnn.points[0][1]) < 1.5,
      'shift line snapped horizontal', JSON.stringify(lineAnn));
    ok(lineAnn && !lineAnn.snapLabel, 'snap label not saved into annotation');

    /* ---- H. Shift 拖移物件鎖水平（圖章） ---- */
    await js(`window.AppBridge.setTool('stamp')`);
    await sleep(150);
    await clickPdf(150, 200);
    await sleep(350);
    const stamp0 = await js(`(()=>{ const a=window.AppBridge.pages[0].anns.filter(x=>x.type==='stamp').pop();
      return a ? {x:a.x,y:a.y,w:a.w,h:a.h} : null; })()`);
    ok(!!stamp0, 'stamp placed', JSON.stringify(stamp0));
await js(`window.AppBridge.setTool('select')`);
    await sleep(200);
    const c0 = await pdfPt(stamp0.x + stamp0.w / 2, stamp0.y + stamp0.h / 2);
    const c1 = await pdfPt(stamp0.x + stamp0.w / 2 + 60, stamp0.y + stamp0.h / 2 + 25);
    mouse('mouseMove', c0.x, c0.y);
    mouse('mouseDown', c0.x, c0.y, { button: 'left', clickCount: 1, buttons: 1 });
    await sleep(100);
    mouse('mouseMove', Math.round((c0.x + c1.x) / 2), Math.round((c0.y + c1.y) / 2),
      { modifiers: ['shift'], buttons: 1 });
    await sleep(120);
    mouse('mouseMove', c1.x, c1.y, { modifiers: ['shift'], buttons: 1 });
    await sleep(120);
    mouse('mouseUp', c1.x, c1.y, { button: 'left', clickCount: 1, buttons: 0, modifiers: ['shift'] });
    await sleep(350);
    const stamp1 = await js(`(()=>{ const a=window.AppBridge.pages[0].anns.filter(x=>x.type==='stamp').pop();
      return a ? {x:a.x,y:a.y} : null; })()`);
    ok(stamp1 && stamp1.x - stamp0.x > 40, 'shift drag moved horizontally',
      JSON.stringify({ stamp0, stamp1 }));
    ok(stamp1 && Math.abs(stamp1.y - stamp0.y) < 1.5, 'shift drag locked vertical movement',
      JSON.stringify({ stamp0, stamp1 }));

    /* ---- I. 同一次 Shift 拖曳切換軸向（#476 wang 補充）：
       先向右移鎖水平、接著向上移改鎖垂直，不放開滑鼠也不放開 Shift ---- */
    const sc = { x: stamp1.x + stamp0.w / 2, y: stamp1.y + stamp0.h / 2 };
    const dragPts = [[0, 0], [20, 5], [40, 10], [60, 15], [60, 25], [60, 35], [60, 55], [60, 75]];
    const screenPts = [];
    for (const [ox, oy] of dragPts) screenPts.push(await pdfPt(sc.x + ox, sc.y + oy));
    mouse('mouseMove', screenPts[0].x, screenPts[0].y);
    mouse('mouseDown', screenPts[0].x, screenPts[0].y, { button: 'left', clickCount: 1, buttons: 1 });
    await sleep(100);
    for (let i = 1; i < screenPts.length; i++) {
      mouse('mouseMove', screenPts[i].x, screenPts[i].y, { modifiers: ['shift'], buttons: 1 });
      await sleep(90);
    }
    const lastPt = screenPts[screenPts.length - 1];
    mouse('mouseUp', lastPt.x, lastPt.y, { button: 'left', clickCount: 1, buttons: 0, modifiers: ['shift'] });
    await sleep(350);
    const stamp2 = await js(`(()=>{ const a=window.AppBridge.pages[0].anns.filter(x=>x.type==='stamp').pop();
      return a ? {x:a.x,y:a.y} : null; })()`);
    ok(stamp2 && stamp2.x - stamp1.x > 40, 'shift drag switch: horizontal phase moved right',
      JSON.stringify({ stamp1, stamp2 }));
    ok(stamp2 && stamp2.y - stamp1.y > 20, 'shift drag switch: same drag then moved vertical',
      JSON.stringify({ stamp1, stamp2 }));

    ok(errors.length === 0, 'zero console errors', errors.join(' | '));
  } catch (e) {
    fail++; console.error('TEST ERROR:', e);
  } finally {
    console.log(`ui-measure-476: ${pass} pass, ${fail} fail`);
    app.exit(fail ? 1 : 0);
  }
});
