/* #475 表格移動 UI 真實輸入測試（sendInputEvent 真實滑鼠/鍵盤）：
   新畫表格選取工具拖格內整表移動、雙擊改格、編輯註解工具框選
   儲存格、存檔重開整表移動、壓平表格點選整張辨認＋拖曳不拆散、
   編輯所有內容拖壓平表格、圈選整張壓平表格。
   xvfb-run -a npx electron --no-sandbox test/ui-table-move-475-test.js */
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
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const pg = doc.addPage([595, 842]);
  pg.drawText('BASE TEXT', { x: 50, y: 780, size: 16, font });
  fs.writeFileSync('/tmp/table-move-475-base.pdf', await doc.save());

  const win = new BrowserWindow({ width: 1500, height: 1000, show: true,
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
    await sleep(70); mouse('mouseUp', x, y); await sleep(450);
  };
  const dragAt = async (x1, y1, x2, y2) => {
    mouse('mouseMove', x1, y1); mouse('mouseDown', x1, y1);
    for (let i = 1; i <= 8; i++) {
      mouse('mouseMove', x1 + (x2 - x1) * i / 8, y1 + (y2 - y1) * i / 8);
      await sleep(45);
    }
    mouse('mouseUp', x2, y2); await sleep(450);
  };
  const key = async (keyCode, modifiers) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers: modifiers || [] });
    await sleep(50);
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers: modifiers || [] });
    await sleep(200);
  };
  const cellCenter = (r, c) => js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.find(x=>x.type==='table');
    const rect=a?window.TableCore.cellRect(a,${r},${c})
      :{x:100+${c}*140,y:560+(2-${r})*53.33,w:140,h:53.33};
    const ov=document.getElementById('overlay').getBoundingClientRect();
    const v=B.pdfToView(rect.x+rect.w/2,rect.y+rect.h/2);
    return {x:ov.left+v[0],y:ov.top+v[1]};})()`);
  const tableState = () => js(`(()=>{const B=window.AppBridge;const pg=B.pages[0];
    const a=(pg.anns||[]).find(x=>x.type==='table');
    return {ann:a?{x:a.x,y:a.y,restored:!!a._restoredRect,
      text:a.cells[0][0].text+'/'+a.cells[1][0].text}:null,
      selVec:B.selectedVectors.length,
      vectorEdits:(pg.vectorEdits||[]).length,
      selKeys:window.TableUI._state().sel.keys.length,
      editor:!!document.querySelector('.table-cell-editor'),
      status:document.getElementById('status-msg').textContent};})()`);

  await sleep(1600);
  await js(`(async()=>{const a=await window.api.readFilePath('/tmp/table-move-475-base.pdf');
    await window.AppBridge.openDocument('base.pdf',a.bytes,a.path,false);})()`);
  await sleep(900);
  await js(`(()=>{const B=window.AppBridge;
    const t=window.TableCore.create(100,560,420,160,3,3,'blue-header');
    t.cells[0][0].text='項目';t.cells[0][1].text='數量';t.cells[0][2].text='備註';
    t.cells[1][0].text='蘋果';t.cells[1][1].text='12';
    t.cells[2][0].text='香蕉';t.cells[2][1].text='7';
    B.addAnn(t,0);B.setTool('select');B.drawOverlay();})()`);
  await sleep(300);

  /* 新畫表格：選取工具拖表頭格內＝整表移動（不框選儲存格） */
  let p = await cellCenter(0, 0);
  await dragAt(p.x, p.y, p.x + 70, p.y + 50);
  let st = await tableState();
  check('新畫表格選取拖格內整表移動', st.ann && st.ann.x > 125 && st.ann.y < 550,
    JSON.stringify(st));
  check('整表選取（9 格）', st.selKeys === 9, 'selKeys=' + st.selKeys);

  /* 雙擊進儲存格編輯打字（真實雙擊序列 clickCount=2） */
  p = await cellCenter(1, 0);
  mouse('mouseMove', p.x, p.y);
  wc.sendInputEvent({ type: 'mouseDown', x: Math.round(p.x), y: Math.round(p.y), button: 'left', clickCount: 1 });
  await sleep(60);
  wc.sendInputEvent({ type: 'mouseUp', x: Math.round(p.x), y: Math.round(p.y), button: 'left', clickCount: 1 });
  await sleep(90);
  wc.sendInputEvent({ type: 'mouseDown', x: Math.round(p.x), y: Math.round(p.y), button: 'left', clickCount: 2 });
  await sleep(60);
  wc.sendInputEvent({ type: 'mouseUp', x: Math.round(p.x), y: Math.round(p.y), button: 'left', clickCount: 2 });
  await sleep(450);
  st = await tableState();
  check('雙擊開儲存格編輯器', st.editor, JSON.stringify(st));
  await key('Escape');
  await js(`window.TableUI.closeEditor()`);

  /* 編輯註解工具拖曳仍框選儲存格 */
  await js(`window.AppBridge.setTool('editannot')`);
  const a = await cellCenter(1, 0), b = await cellCenter(1, 1);
  await dragAt(a.x, a.y, b.x, b.y);
  st = await tableState();
  check('編輯註解工具框選 2 格', st.selKeys === 2, 'selKeys=' + st.selKeys);

  /* 存檔重開：還原表格選取拖格內整表移動 */
  await js(`(async()=>{const B=window.AppBridge;
    window.__saved=await B.buildOutput(null);
    await B.openDocument('saved.pdf',window.__saved,null,false);
    B.setTool('select');})()`);
  await sleep(900);
  st = await tableState();
  check('存檔重開表格物件還原', !!st.ann && st.ann.restored, JSON.stringify(st));
  const beforeX = st.ann.x;
  p = await cellCenter(0, 0);
  await dragAt(p.x, p.y, p.x + 60, p.y + 40);
  st = await tableState();
  check('重開表格選取拖格內整表移動', st.ann && st.ann.x > beforeX + 15,
    JSON.stringify(st));

  /* 壓平存檔重開：無表格物件，點表頭整張辨認（不選單一矩形） */
  await js(`(async()=>{const B=window.AppBridge;
    window.__flat=await B.buildOutput(null,{flattenAll:true,flattenForms:true});
    await B.openDocument('flat.pdf',window.__flat,null,false);
    B.setTool('select');})()`);
  await sleep(900);
  st = await tableState();
  check('壓平後無表格物件（前提）', !st.ann, JSON.stringify(st));
  p = await js(`(()=>{const B=window.AppBridge;
    const ov=document.getElementById('overlay').getBoundingClientRect();
    const v=B.pdfToView(240,643);return {x:ov.left+v[0],y:ov.top+v[1]};})()`);
  /* 表格目前位置由上一段移動決定；點不到就用 ann 位置重算 */
  const flatPt = await js(`(()=>{const B=window.AppBridge;
    return B.pages[0].anns.length;})()`);
  void flatPt;
  await clickAt(p.x, p.y);
  st = await tableState();
  check('壓平表格點表頭整張辨認', !!st.ann && st.selVec === 0 &&
    st.ann.text === '項目/蘋果', JSON.stringify(st));
  const flatX = st.ann ? st.ann.x : 0;
  p = await cellCenter(0, 0);
  await dragAt(p.x, p.y, p.x + 80, p.y + 60);
  st = await tableState();
  check('辨認後拖曳整表移動不拆散', !!st.ann && st.ann.x > flatX + 20 &&
    st.vectorEdits === 0 && st.ann.text === '項目/蘋果',
    JSON.stringify(st));

  /* 壓平檔重開，編輯所有內容直接拖表頭：同一次拖曳整表移動 */
  await js(`(async()=>{const B=window.AppBridge;
    await B.openDocument('flat2.pdf',window.__flat,null,false);
    B.setTool('editobjects');})()`);
  await sleep(900);
  p = await js(`(()=>{const B=window.AppBridge;
    const ov=document.getElementById('overlay').getBoundingClientRect();
    const v=B.pdfToView(240,643);return {x:ov.left+v[0],y:ov.top+v[1]};})()`);
  await dragAt(p.x, p.y, p.x + 70, p.y + 50);
  st = await tableState();
  check('編輯所有內容拖壓平表格整表移動', !!st.ann && st.vectorEdits === 0 &&
    st.ann.text === '項目/蘋果', JSON.stringify(st));

  /* 壓平檔重開，圈選完整包住表格：整張辨認選取，不選散矩形 */
  await js(`(async()=>{const B=window.AppBridge;
    await B.openDocument('flat3.pdf',window.__flat,null,false);
    B.setTool('select');B.setScale(1);})()`);
  await sleep(900);
  const corners = await js(`(()=>{const B=window.AppBridge;
    const ov=document.getElementById('overlay').getBoundingClientRect();
    const v1=B.pdfToView(145,690),v2=B.pdfToView(590,500);
    return {x1:ov.left+v1[0],y1:ov.top+v1[1],x2:ov.left+v2[0],y2:ov.top+v2[1]};})()`);
  await dragAt(corners.x1, corners.y1, corners.x2, corners.y2);
  await sleep(1500);
  st = await tableState();
  check('圈選整張壓平表格辨認選取', !!st.ann && st.selVec === 0 &&
    Math.abs(st.ann.x - 165) < 3 && st.ann.text === '項目/蘋果',
    JSON.stringify(st));

  /* Ctrl+Z 可復原辨認後移動（歷史完整性） */
  await js(`(async()=>{const B=window.AppBridge;
    await B.openDocument('flat4.pdf',window.__flat,null,false);
    B.setTool('select');})()`);
  await sleep(900);
  p = await js(`(()=>{const B=window.AppBridge;
    const ov=document.getElementById('overlay').getBoundingClientRect();
    const v=B.pdfToView(240,643);return {x:ov.left+v[0],y:ov.top+v[1]};})()`);
  await clickAt(p.x, p.y);
  st = await tableState();
  const undoX = st.ann ? st.ann.x : 0;
  p = await cellCenter(0, 0);
  await dragAt(p.x, p.y, p.x + 80, p.y);
  st = await tableState();
  check('辨認後移動生效（復原前）', !!st.ann && st.ann.x > undoX + 20,
    JSON.stringify(st));
  await key('z', ['control']);
  await sleep(400);
  st = await tableState();
  check('Ctrl+Z 復原到辨認位置', !!st.ann && Math.abs(st.ann.x - undoX) < 2,
    JSON.stringify(st));

  const realErrs = errs.filter(e => !/GPU|gpu|dbus|DBus/.test(e));
  check('無主控台錯誤', realErrs.length === 0, realErrs.slice(0, 3).join(' | '));
  const passed = results.filter(Boolean).length;
  console.log(`\nui-table-move-475: ${passed}/${results.length} passed`);
  app.exit(passed === results.length ? 0 : 1);
}).catch(e => { console.error(e); app.exit(1); });
