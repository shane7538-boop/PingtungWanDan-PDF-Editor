/* #490 右側 AI 面板與屬性面板重疊截斷（真實滑鼠量測）：
   寬視窗兩面板同時開→屬性左移並排 AI 左側、不重疊、不擠壓 PDF、
   AI 不被截斷；關任一面板還原；開關順序互換同樣並排；屬性拉寬
   後仍並排；AI 未釘選/最大化；窄視窗改切換（後開/後操作顯示、
   先開暫藏、點圖示切回、關閉顯示中面板後暫藏自動還原）；
   回寬視窗恢復並排。只用自產測試 PDF。
   執行：xvfb-run -a npx electron --no-sandbox test/ui-right-panels-490-test.js */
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
  'office-to-pdf','scanner-list','scanner-scan','verify-signatures',
  'tsa-request','open-app-folder','watch-folder-start',
  'watch-folder-stop','check-update','rust-engine','llm-chat','llm-test',
  'model-search','model-files','model-download','model-cancel','model-list','model-start',
  'model-stop','model-status','model-runtime-install','list-printers','print-html','print-pdf',
  'print-images','model-delete','window-control','pending-open','app-version','read-file-path',
  'open-image','save-overwrite','save-to-folder','email-document',
  'url-to-pdf','html-to-pdf','ocr-start','ocr-recognize','ocr-cancel',
  'hw-specs','gpu-list','web-search'])
  ipcMain.handle(ch, async () => (ch === 'list-printers' || ch === 'model-list' ? [] : null));
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
setTimeout(() => { console.log(`ui-right-panels-490: ${pass} pass, ${fail + 1} fail (timeout)`); app.exit(2); }, 120000).unref();

app.whenReady().then(async () => { const errors = []; try {
  const win = new BrowserWindow({ width: 1600, height: 1000, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'), contextIsolation: true } });
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) errors.push(msg); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await sleep(1600);
  const js = s => win.webContents.executeJavaScript(s);
  /* 清掉先前測試留在 localStorage 的面板釘選/視窗位置，回到預設狀態 */
  await js(`localStorage.removeItem('aiDockPinned');
    localStorage.removeItem('aiDockWindow');
    localStorage.removeItem('panePinned');
    localStorage.removeItem('propsWindow499'); location.reload()`);
  await sleep(1800);
  const mouse = async (type, x, y, button) => {
    win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y),
      button: button || 'left', clickCount: 1,
      buttons: type === 'mouseUp' ? 0 : (button === 'right' ? 2 : 1) });
    await sleep(90);
  };
  const clickAt = async (x, y) => {
    await mouse('mouseDown', x, y); await mouse('mouseUp', x, y); await sleep(350);
  };
  const clickSel = async (sel) => {
    const pt = await js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});
      if(!e) return null; const b=e.getBoundingClientRect();
      return {x:b.left+b.width/2, y:b.top+b.height/2, w:b.width, h:b.height}})()`);
    if (!pt || !pt.w) { ok(false, '找得到可點元素 ' + sel); return false; }
    await clickAt(pt.x, pt.y); return true;
  };
  const state = () => js(`(()=>{const r=id=>{const e=document.getElementById(id);
      const b=e.getBoundingClientRect();
      return {hidden:e.hidden, yielded:e.classList.contains('panel-yielded'),
        display:getComputedStyle(e).display,
        left:Math.round(b.left), right:Math.round(b.right),
        top:Math.round(b.top), bottom:Math.round(b.bottom),
        w:Math.round(b.width), h:Math.round(b.height)}};
    const p=r('props'), a=r('ai-dock'), m=r('main');
    const overlapW=Math.max(0, Math.min(p.right,a.right)-Math.max(p.left,a.left));
    const overlapH=Math.max(0, Math.min(p.bottom,a.bottom)-Math.max(p.top,a.top));
    return {props:p, ai:a, main:m, overlap:overlapW*overlapH,
      viewerW:document.getElementById('viewer-wrap').clientWidth,
      innerW:innerWidth}})()`);
  const bothBeside = (st, label) => {
    ok(!st.props.hidden && !st.ai.hidden && !st.props.yielded && !st.ai.yielded &&
      st.props.display !== 'none' && st.ai.display !== 'none',
      label + '：兩面板同時顯示');
    ok(st.overlap === 0, label + '：不重疊 overlap=' + st.overlap +
      ' props=[' + st.props.left + ',' + st.props.right + '] ai=[' +
      st.ai.left + ',' + st.ai.right + ']');
    ok(Math.abs(st.props.right - st.ai.left) <= 1,
      label + '：屬性右緣貼 AI 左緣 props.right=' + st.props.right +
      ' ai.left=' + st.ai.left);
    ok(st.ai.right <= st.main.right + 1 && st.props.left >= st.main.left,
      label + '：兩面板完整在視窗內不截斷');
  };

  const { PDFDocument, StandardFonts } = require('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pg = doc.addPage([612, 792]);
  pg.drawText('Right panels demo', { x: 50, y: 740, size: 18, font });
  const bytes = await doc.save();
  await js(`window.__f = new Uint8Array(${JSON.stringify(Array.from(bytes))})`);
  await js(`window.AppBridge.openDocument('right-panels.pdf', window.__f, null, false)`);
  await sleep(1400);
  await js(`(()=>{const B=window.AppBridge;
    B.addAnnToPage({type:'textblock',text:'點我看屬性',x:120,y:400,w:220,h:40,size:20,color:'#111111'},0);
    B.selectedId=null; B.multiSel.clear(); B.updateProps();})()`);
  await js(`window.AppBridge.setScale(0.8)`);
  await sleep(500);
  const objectPt = () => js(`(()=>{const b=document.getElementById('page-holder').getBoundingClientRect();
    const s=window.AppBridge.scale;return {x:b.left+230*s,y:b.top+(792-420)*s}})()`);

  let st = await state();
  ok(st.props.hidden && st.ai.hidden, '初始兩面板都關閉 innerW=' + st.innerW);

  /* 順序一：先開 AI，再點物件開屬性 */
  await clickSel('button[data-side="ai"]');
  st = await state();
  ok(!st.ai.hidden && st.props.hidden, '先開 AI 面板 ai.w=' + st.ai.w);
  const viewerWithAi = st.viewerW, aiW = st.ai.w;
  let pt = await objectPt(); await clickAt(pt.x, pt.y);
  st = await state();
  bothBeside(st, '寬視窗先 AI 後屬性');
  ok(st.viewerW === viewerWithAi, '屬性浮動不擠壓 PDF viewerW ' + viewerWithAi + '→' + st.viewerW);
  ok(st.ai.w === aiW, 'AI 寬度不被截斷 ' + aiW + '→' + st.ai.w);

  /* 屬性拉寬後仍並排、右緣仍貼 AI */
  const dragFrom = { x: st.props.left + 3, y: st.props.top + 300 };
  await mouse('mouseDown', dragFrom.x, dragFrom.y);
  await mouse('mouseMove', dragFrom.x - 80, dragFrom.y);
  await mouse('mouseMove', dragFrom.x - 90, dragFrom.y);
  await mouse('mouseUp', dragFrom.x - 90, dragFrom.y);
  await sleep(350);
  st = await state();
  ok(st.props.w >= 300, '屬性面板拉寬生效 w=' + st.props.w);
  bothBeside(st, '屬性拉寬後');

  /* 關屬性→AI 不變；再開屬性→並排；關 AI→屬性還原貼右緣 */
  await clickSel('#props-close');
  st = await state();
  ok(st.props.hidden && !st.ai.hidden && st.ai.w === aiW, '關屬性後 AI 維持原寬');
  pt = await objectPt(); await clickAt(pt.x, pt.y);
  st = await state(); bothBeside(st, '重開屬性');
  await clickSel('#ai-dock-close');
  st = await state();
  ok(st.ai.hidden && !st.props.hidden && Math.abs(st.props.right - (st.main.right - 18)) <= 1,
    '關 AI 後屬性還原靠右緣（浮動間距 18） right=' + st.props.right + ' main.right=' + st.main.right);

  /* 順序二：屬性開著，再開 AI */
  await clickSel('button[data-side="ai"]');
  st = await state(); bothBeside(st, '寬視窗先屬性後 AI');

  /* AI 未釘選浮動：仍並排不重疊；重新釘選同樣並排 */
  await clickSel('#ai-dock-pin');
  st = await state(); bothBeside(st, 'AI 未釘選浮動');
  await clickSel('#ai-dock-pin');
  st = await state(); bothBeside(st, 'AI 重新釘選');

  /* AI 最大化：切換顯示 AI、屬性暫藏；還原後恢復並排 */
  await clickSel('#ai-dock-max');
  st = await state();
  ok(!st.ai.hidden && st.ai.display !== 'none' && st.props.yielded &&
    st.props.display === 'none' && !st.props.hidden,
    'AI 最大化時屬性暫藏（狀態保留）ai.w=' + st.ai.w);
  await clickSel('#ai-dock-max');
  st = await state(); bothBeside(st, 'AI 還原後');

  /* 窄視窗：改切換。最後操作是 AI（還原鈕在 AI 面板內）→ AI 顯示、屬性暫藏 */
  win.setSize(900, 800); await sleep(700);
  st = await state();
  ok(st.innerW <= 920, '已縮到窄視窗 innerW=' + st.innerW);
  ok(!st.ai.hidden && st.ai.display !== 'none' && st.props.yielded &&
    st.props.display === 'none' && !st.props.hidden && st.overlap === 0,
    '窄視窗切換：AI 顯示、屬性暫藏不重疊');
  ok(st.ai.right <= st.main.right + 1 && st.ai.left >= st.main.left,
    '窄視窗 AI 完整不截斷 ai=[' + st.ai.left + ',' + st.ai.right + ']');

  /* 窄視窗點物件→切回屬性、AI 暫藏 */
  pt = await objectPt(); await clickAt(pt.x, pt.y);
  st = await state();
  ok(!st.props.hidden && st.props.display !== 'none' && st.ai.yielded &&
    st.ai.display === 'none' && !st.ai.hidden && st.overlap === 0,
    '窄視窗點物件切回屬性、AI 暫藏');
  ok(Math.abs(st.props.right - (st.main.right - 18)) <= 1, '窄視窗屬性靠右緣完整顯示（浮動間距 18）');

  /* 窄視窗點 AI 圖示→切回 AI（不是關閉）；點屬性圖示→切回屬性 */
  await clickSel('button[data-side="ai"]');
  st = await state();
  ok(!st.ai.hidden && st.ai.display !== 'none' && st.props.yielded,
    '窄視窗點 AI 圖示切回 AI');
  await clickSel('#rail-props');
  st = await state();
  ok(!st.props.hidden && st.props.display !== 'none' && st.ai.yielded && !st.ai.hidden,
    '窄視窗點屬性圖示切回屬性');

  /* 關閉顯示中的屬性→暫藏的 AI 自動還原 */
  await clickSel('#props-close');
  st = await state();
  ok(st.props.hidden && !st.ai.hidden && !st.ai.yielded && st.ai.display !== 'none',
    '關屬性後暫藏的 AI 自動還原');

  /* 窄視窗先開屬性（點物件）→切換屬性；關屬性→AI 還原（開關順序互換） */
  pt = await objectPt(); await clickAt(pt.x, pt.y);
  st = await state();
  ok(st.props.display !== 'none' && st.ai.yielded, '窄視窗再點物件切換屬性');
  await clickSel('#props-close');
  st = await state();
  ok(st.props.hidden && st.ai.display !== 'none' && !st.ai.yielded,
    '窄視窗關屬性後 AI 還原');

  /* 回寬視窗：重開屬性恢復並排 */
  win.setSize(1600, 1000); await sleep(700);
  pt = await objectPt(); await clickAt(pt.x, pt.y);
  st = await state(); bothBeside(st, '回寬視窗');

  /* 不同寬度掃描：任何寬度都不重疊，顯示中的面板都完整在視窗內 */
  for (const w of [1280, 1100, 1024, 800, 1600]) {
    win.setSize(w, 900); await sleep(600);
    st = await state();
    const vis = [st.props, st.ai].filter(x => !x.hidden && x.display !== 'none');
    ok(st.overlap === 0 && vis.length >= 1 &&
      vis.every(x => x.left >= st.main.left - 1 && x.right <= st.main.right + 1),
      '寬度 ' + w + ' 不重疊不截斷 props=[' + st.props.left + ',' + st.props.right +
      '] ai=[' + st.ai.left + ',' + st.ai.right + '] yielded=' +
      (st.props.yielded ? 'props' : st.ai.yielded ? 'ai' : 'none'));
  }

  ok(errors.length === 0, 'console error 0' + (errors.length ? '：' + errors[0] : ''));
  console.log(`ui-right-panels-490: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
  } catch (e) { console.log('TEST ERROR', e && e.message, JSON.stringify(errors)); app.exit(1); }
});
