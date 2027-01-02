/* #551 表格框線顏色/底色不生效 UI 真實滑鼠測試：
   建表 -> 選取工具整表選取 -> 點框線色票/底色色票/套用範圍 ->
   資料與畫面像素（選取中不被選取層蓋住）-> 取消選取仍一致。
   xvfb-run -a npx electron --no-sandbox test/ui-table-color-551-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox'); app.disableHardwareAcceleration();
let store = { prefs: { uiLanguage: 'zh-Hant' } };
ipcMain.handle('read-file-path', async (_e, p) => fs.existsSync(p)
  ? { name: path.basename(p), path: p, bytes: new Uint8Array(fs.readFileSync(p)) } : null);
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
ipcMain.handle('pending-open', async () => null);
ipcMain.handle('app-version', async () => 'test');
for (const ch of ['save-file', 'save-pdf', 'clipboard-read', 'clipboard-write-text',
  'clipboard-write-image', 'rust-engine', 'llm-chat', 'llm-test', 'print-pdf', 'check-update',
  'open-files', 'open-pdf', 'window-control', 'model-status'])
  ipcMain.handle(ch, async () => null);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (n, ok, d) => { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };

app.whenReady().then(async () => {
  const L = require('@cantoo/pdf-lib');
  const doc = await L.PDFDocument.create();
  doc.addPage([595, 842]);
  fs.writeFileSync('/tmp/table-551.pdf', await doc.save());
  const win = new BrowserWindow({ width: 1600, height: 1100, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  const errs = [];
  win.webContents.on('console-message', (_e, lv, m) => { if (lv >= 3) errs.push(m); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  const js = s => win.webContents.executeJavaScript(s);
  const wc = win.webContents;
  const mouse = (type, x, y, button) => wc.sendInputEvent(
    { type, x: Math.round(x), y: Math.round(y), button: button || 'left', clickCount: 1 });
  const clickAt = async (x, y) => {
    mouse('mouseMove', x, y); mouse('mouseDown', x, y);
    await sleep(60); mouse('mouseUp', x, y); await sleep(180);
  };
  const dragAt = async (x1, y1, x2, y2) => {
    mouse('mouseMove', x1, y1); mouse('mouseDown', x1, y1);
    for (let i = 1; i <= 6; i++) {
      mouse('mouseMove', x1 + (x2 - x1) * i / 6, y1 + (y2 - y1) * i / 6);
      await sleep(40);
    }
    mouse('mouseUp', x2, y2); await sleep(250);
  };
  const centerOf = sel => js(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});
    if(!el)return null;if(el.closest('#props'))el.scrollIntoView({block:'center'});
    const r=el.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2,left:r.left,top:r.top,w:r.width,h:r.height};})()`);
  const key = async (keyCode) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode }); await sleep(50);
    wc.sendInputEvent({ type: 'keyUp', keyCode }); await sleep(150);
  };
  /* 取 overlay 像素（PDF 座標 -> canvas 像素，含裝置倍率） */
  const pixelAtPdf = (x, y) => js(`(()=>{const B=window.AppBridge;
    const ov=document.getElementById('overlay');
    const v=B.pdfToView(${x},${y});
    const r=ov.getBoundingClientRect();
    const px=Math.round(v[0]*ov.width/r.width), py=Math.round(v[1]*ov.height/r.height);
    const d=ov.getContext('2d').getImageData(px,py,1,1).data;
    return [d[0],d[1],d[2],d[3]];})()`);
  const near = (p, rgb, tol) => p && Math.abs(p[0]-rgb[0])<=tol &&
    Math.abs(p[1]-rgb[1])<=tol && Math.abs(p[2]-rgb[2])<=tol && p[3]>200;

  await sleep(1600);
  await js(`(async()=>{const a=await window.api.readFilePath('/tmp/table-551.pdf');
    await window.AppBridge.openDocument('T.pdf',a.bytes,a.path,false);})()`);
  await sleep(900);

  /* 建 3x4 表格（下拉選列欄 + 拖曳） */
  const splitArrow = await js(`(()=>{const b=document.querySelector('[data-panel="home"] [data-tool="table"]');
    const a=b.closest('.split').querySelector('.split-arrow');
    const r=a.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  await clickAt(splitArrow.x, splitArrow.y); await sleep(300);
  const gridCell = await centerOf('.tbl-grid-cell[data-r="3"][data-c="4"]');
  await clickAt(gridCell.x, gridCell.y);
  const ov = await centerOf('#overlay');
  await dragAt(ov.left + 90, ov.top + 110, ov.left + 490, ov.top + 310);
  check('建立表格', await js(
    `window.AppBridge.pages[0].anns.some(a=>a.type==='table')`));
  await key('Escape');

  const geo = await js(`(()=>{const a=window.AppBridge.pages[0].anns.find(x=>x.type==='table');
    const r=window.TableCore.cellRect(a,1,1);
    return {x:a.x,y:a.y,w:a.w,h:a.h,cx:r.x+r.w/2,cy:r.y+r.h/2,
      topY:a.y+a.h,leftX:a.x};})()`);

  /* 選取工具點格內 = 整表選取（wang 路徑） */
  await js(`window.AppBridge.setTool('select')`);
  const cellPt = await js(`(()=>{const B=window.AppBridge;
    const ov=document.getElementById('overlay').getBoundingClientRect();
    const v=B.pdfToView(${geo.cx},${geo.cy});
    return {x:ov.left+v[0],y:ov.top+v[1]};})()`);
  await clickAt(cellPt.x, cellPt.y);
  check('整表選取 12 格', await js(
    `window.TableUI._state().sel.keys.length===12`),
    await js(`JSON.stringify(window.TableUI._state().sel.keys)`));

  /* 框線色票：紅 #ffcdd2 太淡，改用色票中的藍 #2f6fed 與選取藍相近，
     改點黑 #000000 後再點自訂色輸入設紅（input 事件為色票同路徑） */
  const borderSw = await centerOf('[data-border="#000000"]');
  await clickAt(borderSw.x, borderSw.y);
  check('框線色票寫入資料', await js(
    `(()=>{const a=window.AppBridge.pages[0].anns.find(x=>x.type==='table');
      return a.cells.every(row=>row.every(c=>Object.values(c.borders)
        .every(b=>b.color==='#000000')));})()`));

  /* 自訂框線色：設紅色並觸發 input（原生色票選完即發 input） */
  await js(`(()=>{const el=document.getElementById('tbl-border-color');
    el.value='#ff0000';el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await sleep(250);
  check('自訂框線色寫入資料', await js(
    `(()=>{const a=window.AppBridge.pages[0].anns.find(x=>x.type==='table');
      return a.cells[0][0].borders.top.color==='#ff0000' &&
        a.cells[2][3].borders.bottom.color==='#ff0000';})()`));
  const borderPxSel = await pixelAtPdf(geo.cx, geo.topY);
  check('選取中上框線像素是紅色（不被選取層蓋住）',
    near(borderPxSel, [255,0,0], 60), JSON.stringify(borderPxSel));

  /* 底色色票黃 */
  const bgSw = await centerOf('[data-bg="#fff59d"]');
  await clickAt(bgSw.x, bgSw.y);
  check('底色色票寫入資料', await js(
    `(()=>{const a=window.AppBridge.pages[0].anns.find(x=>x.type==='table');
      return a.cells.every(row=>row.every(c=>c.bg==='#fff59d'));})()`));
  const bgPxSel = await pixelAtPdf(geo.cx, geo.cy);
  check('選取中格底色像素是黃色（不被選取層染色）',
    near(bgPxSel, [255,245,157], 40), JSON.stringify(bgPxSel));

  /* 套用範圍：無框線 -> 全部（用目前紅色） */
  const noneBtn = await centerOf('#tbl-scope-none');
  await clickAt(noneBtn.x, noneBtn.y);
  check('無框線套用', await js(
    `(()=>{const a=window.AppBridge.pages[0].anns.find(x=>x.type==='table');
      return a.cells[1][1].borders.top.style==='none';})()`));
  const allBtn = await centerOf('#tbl-scope-all');
  await clickAt(allBtn.x, allBtn.y);
  check('全部框線恢復紅色', await js(
    `(()=>{const a=window.AppBridge.pages[0].anns.find(x=>x.type==='table');
      return a.cells[1][1].borders.top.style==='solid' &&
        a.cells[1][1].borders.top.color==='#ff0000';})()`));

  /* 底色透明 */
  const bgNone = await centerOf('#tbl-bg-none');
  await clickAt(bgNone.x, bgNone.y);
  check('底色透明寫入', await js(
    `(()=>{const a=window.AppBridge.pages[0].anns.find(x=>x.type==='table');
      return a.cells.every(row=>row.every(c=>!c.bg));})()`));
  const bgSw2 = await centerOf('[data-bg="#c8e6c9"]');
  await clickAt(bgSw2.x, bgSw2.y);
  check('底色再改綠', await js(
    `window.AppBridge.pages[0].anns.find(x=>x.type==='table').cells[0][0].bg==='#c8e6c9'`));

  /* 取消選取：點表格外空白，像素仍是紅框綠底 */
  const outPt = await js(`(()=>{const B=window.AppBridge;
    const ov=document.getElementById('overlay').getBoundingClientRect();
    const v=B.pdfToView(60,120);return {x:ov.left+v[0],y:ov.top+v[1]};})()`);
  await clickAt(outPt.x, outPt.y); await sleep(300);
  await key('Escape'); await sleep(300);
  const borderPx = await pixelAtPdf(geo.cx, geo.topY);
  const bgPx = await pixelAtPdf(geo.cx, geo.cy);
  check('取消選取後框線紅底色綠', near(borderPx,[255,0,0],60) &&
    near(bgPx,[200,230,201],40),
    JSON.stringify({borderPx,bgPx}));
  check('無主控台錯誤', errs.length===0, errs.slice(0,3).join(' | '));

  const passed = results.filter(Boolean).length;
  console.log(`\nui-table-color-551: ${passed}/${results.length} passed`);
  app.exit(passed===results.length?0:1);
});
