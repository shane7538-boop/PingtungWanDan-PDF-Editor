/* #499 屬性視窗浮動／釘住獨立複驗回歸（真實滑鼠）：AI 開著非頁面指標選取不蓋 AI、預設位置點收合標籤固定、只點標題列沒拖不算手動擺放，及拖移／拉伸／釘選撕下／位置記憶／窄視窗／各檢視模式。只用自產測試 PDF。執行：xvfb-run -a npx electron --no-sandbox test/ui-props-window-499-reverify-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox'); app.disableHardwareAcceleration();
let store = {};
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
for (const ch of ['open-pdf','open-files','open-external','save-pdf','save-file','choose-folder','clipboard-read','clipboard-write-text','clipboard-write-image','encrypt-pdf','sign-pdf','office-to-pdf','scanner-list','scanner-scan','verify-signatures','tsa-request','pending-open','app-version','read-file-path','open-image','save-overwrite','save-to-folder','email-document','url-to-pdf','html-to-pdf','ocr-start','ocr-recognize','ocr-cancel','check-update','open-app-folder','watch-folder-start','watch-folder-stop','rust-engine','llm-chat','llm-test','model-search','model-files','model-download','model-cancel','model-list','model-start','model-stop','model-status','model-runtime-install','list-printers','print-html','print-pdf','hw-specs','gpu-list','window-control','web-search','print-images','model-delete'])
  ipcMain.handle(ch, async () => (ch === 'list-printers' || ch === 'model-list' ? [] : null));
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
setTimeout(() => { console.log(`ui-props-window-499-reverify: ${pass} pass, ${fail + 1} fail (timeout)`); app.exit(2); }, 180000).unref();

app.whenReady().then(async () => { const errors = []; try {
  const win = new BrowserWindow({ width: 1600, height: 1000, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'), contextIsolation: true } });
  win.webContents.on('console-message', (_e, l, m) => { if (l >= 3) errors.push(m); });
  const js = s => win.webContents.executeJavaScript(s);
  const mouse = async (type, x, y) => { win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, buttons: type === 'mouseUp' ? 0 : 1 }); await sleep(90); };
  const clickAt = async (x, y) => { await mouse('mouseMove', x, y); await mouse('mouseDown', x, y); await mouse('mouseUp', x, y); await sleep(350); };
  const drag = async (x1, y1, x2, y2) => { await mouse('mouseMove', x1, y1); await mouse('mouseDown', x1, y1);
    for (let i = 1; i <= 8; i++) await mouse('mouseMove', x1 + (x2 - x1) * i / 8, y1 + (y2 - y1) * i / 8);
    await mouse('mouseUp', x2, y2); await sleep(350); };
  const { PDFDocument, StandardFonts } = require('pdf-lib');
  const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 3; i++) { const pg = doc.addPage([612, 792]); pg.drawText('Probe page ' + (i + 1), { x: 50, y: 740, size: 18, font }); }
  const bytes = await doc.save();
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

  let loadedOnce = false;
  async function fresh() {
    if (!loadedOnce) { await win.loadFile(path.join(ROOT, 'src/renderer/index.html')); loadedOnce = true; await sleep(900); }
    await js(`localStorage.removeItem('propsWindow499');localStorage.removeItem('aiDockPinned');localStorage.removeItem('aiDockWindow');localStorage.removeItem('panePinned');
      if(window.AppBridge&&window.AppBridge.markClean)window.AppBridge.markClean();location.reload()`);
    await sleep(1800);
    await js(`window.__f = new Uint8Array(${JSON.stringify(Array.from(bytes))})`);
    await js(`window.AppBridge.openDocument('props499-reverify.pdf', window.__f, null, false)`); await sleep(1300);
    await js(`(()=>{const B=window.AppBridge;
      B.addAnnToPage({type:'textblock',text:'編輯我',x:150,y:500,w:240,h:44,size:20,color:'#111111'},0);
      B.addAnnToPage({type:'image',dataUrl:${JSON.stringify(PNG)},x:200,y:250,w:160,h:110},0);
      B.selectedId=null;B.multiSel.clear();B.updateProps();})()`);
    await sleep(400);
    /* AI panel open-state persists in store prefs across reload: close it for a clean phase */
    const aiOpen = await js(`!document.getElementById('ai-dock').hidden`);
    if (aiOpen) { const pt = await js(`(()=>{const e=document.getElementById('ai-dock-close');const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()`);
      await clickAt(pt.x, pt.y); }
    const diag = await js(`({aiHidden:document.getElementById('ai-dock').hidden, ls:localStorage.getItem('propsWindow499'), innerW:window.innerWidth, win:window.__propsWin.state()})`);
    console.log('  fresh diag', JSON.stringify(diag));
  }
  const st = () => js(`(()=>{const r=id=>{const e=document.getElementById(id);const b=e.getBoundingClientRect();
      return {hidden:e.hidden,yielded:e.classList.contains('panel-yielded'),display:getComputedStyle(e).display,
        left:Math.round(b.left),right:Math.round(b.right),top:Math.round(b.top),bottom:Math.round(b.bottom),w:Math.round(b.width),h:Math.round(b.height)}};
    const p=r('props'),a=r('ai-dock'),t=r('props-tab'),head=document.getElementById('props-head').getBoundingClientRect();
    const pin=document.getElementById('props-pin').getBoundingClientRect();
    const ow=Math.max(0,Math.min(p.right,a.right)-Math.max(p.left,a.left));
    const oh=Math.max(0,Math.min(p.bottom,a.bottom)-Math.max(p.top,a.top));
    return {props:p,ai:a,tab:t,overlap:(!p.hidden&&!a.hidden&&!p.yielded&&!a.yielded)?ow*oh:0,
      headX:head.left+70,headY:head.top+head.height/2,pinX:pin.left+pin.width/2,pinY:pin.top+pin.height/2,
      tabX:t.left+t.w/2,tabY:t.top+t.h/2,
      win:window.__propsWin?window.__propsWin.state():null,
      saved:localStorage.getItem('propsWindow499'),
      badge:document.querySelector('.props-badge').textContent,
      wrapW:document.getElementById('viewer-wrap').clientWidth,
      applyBtns:[...document.querySelectorAll('#props-body button')].map(b=>b.textContent.trim()).filter(x=>/套用|Apply/.test(x))}})()`);
  const objPt = () => js(`(()=>{const b=document.getElementById('page-holder').getBoundingClientRect();
    const s=window.AppBridge.scale;return {x:b.left+270*s,y:b.top+(792-522)*s}})()`);
  const imgPt = () => js(`(()=>{const b=document.getElementById('page-holder').getBoundingClientRect();
    const s=window.AppBridge.scale;return {x:b.left+280*s,y:b.top+(792-305)*s}})()`);
  const clickSel = async sel => { const pt = await js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()`); await clickAt(pt.x, pt.y); };

  /* ===== A: AI first, then select object (real mouse + non-pointer) ===== */
  await fresh();
  await clickSel('button[data-side="ai"]');
  let s = await st(); ok(!s.ai.hidden && s.props.hidden, 'A1 AI 先開');
  let pt = await objPt(); await clickAt(pt.x, pt.y); s = await st();
  ok(!s.props.hidden && s.overlap === 0, `A2 AI 開著真實滑鼠選文字不蓋 AI overlap=${s.overlap} props=[${s.props.left},${s.props.right}] ai=[${s.ai.left},${s.ai.right}] yielded p=${s.props.yielded} a=${s.ai.yielded}`);
  /* deselect via blank page click, then select via annot-list-like programmatic path (no viewer pointerdown) */
  await js(`(()=>{const B=window.AppBridge;B.selectedId=null;B.multiSel.clear();B.updateProps();})()`); await sleep(350);
  s = await st(); ok(s.props.hidden && !s.ai.hidden, 'A3 取消選取屬性收合、AI 還在');
  await js(`(()=>{const B=window.AppBridge;const anns=B.pages?null:null;
    /* find first ann id through bridge state if exposed, else click annot list item */
    return !!document.querySelector('#annot-list [data-id], #annot-list li, .annot-item')})()`);
  const annInfo = await js(`(()=>{const B=window.AppBridge;return Object.keys(B).filter(k=>/ann|page|selected/i.test(k))})()`);
  console.log('  bridge keys', JSON.stringify(annInfo));
  await js(`(()=>{const B=window.AppBridge;
    if (B.anns && B.anns.length) { B.selectedId=B.anns[0].id; }
    else if (B.pages && B.pages[0] && B.pages[0].anns && B.pages[0].anns.length) { B.selectedId=B.pages[0].anns[0].id; }
    B.updateProps();})()`); await sleep(400);
  s = await st();
  ok(!s.props.hidden && s.overlap === 0, `A4 非頁面指標路徑選取（註解清單/鍵盤同類）不蓋 AI overlap=${s.overlap} props=[${s.props.left},${s.props.right}] ai=[${s.ai.left},${s.ai.right}] hidden=${s.props.hidden}`);

  /* ===== B: tab click at DEFAULT (right) position ===== */
  await fresh();
  pt = await objPt(); await clickAt(pt.x, pt.y); s = await st();
  ok(!s.props.hidden && s.win && !s.win.placed, `B1 預設位置顯示、未手動擺放 placed=${s.win && s.win.placed} props=[${s.props.left},${s.props.right}]`);
  await js(`(()=>{const B=window.AppBridge;B.selectedId=null;B.multiSel.clear();B.updateProps();})()`); await sleep(350);
  s = await st(); ok(s.props.hidden && !s.tab.hidden, `B2 取消選取收合標籤 tab=[${s.tab.left},${s.tab.right}]x[${s.tab.top},${s.tab.bottom}]`);
  const tabX = s.tabX, tabY = s.tabY;
  const elAtTab = await js(`(()=>{const e=document.elementFromPoint(${tabX},${tabY});return e?(e.id||e.className||e.tagName):'none'})()`);
  console.log('  elementFromPoint(tab)=', elAtTab);
  await mouse('mouseMove', tabX, tabY); await sleep(450); s = await st();
  ok(!s.props.hidden, 'B3 滑過標籤浮出');
  const elAfterHover = await js(`(()=>{const e=document.elementFromPoint(${tabX},${tabY});return e?(e.id||e.className||e.tagName):'none'})()`);
  console.log('  elementFromPoint(tab after hover)=', elAfterHover, 'props=', JSON.stringify(s.props));
  await mouse('mouseDown', tabX, tabY); await mouse('mouseUp', tabX, tabY); await sleep(350);
  await mouse('mouseMove', 420, 500); await sleep(500); s = await st();
  ok(!s.props.hidden, `B4 在預設位置點標籤固定浮出（移開不收合）hidden=${s.props.hidden} tabHidden=${s.tab.hidden}`);
  /* user then moves into the window and out again: a fixed-open window must stay */
  await mouse('mouseMove', s.props.left + 150, s.props.top + 200); await sleep(300);
  await mouse('mouseMove', 420, 500); await sleep(500); s = await st();
  ok(!s.props.hidden, `B5 點標籤固定後滑鼠進出屬性視窗仍不收合 hidden=${s.props.hidden}`);

  /* ===== C: title click without drag ===== */
  await fresh();
  pt = await objPt(); await clickAt(pt.x, pt.y); s = await st();
  ok(s.win && !s.win.placed, `C1 點標題前 placed=false (${s.win && s.win.placed})`);
  await clickAt(s.headX, s.headY); s = await st();
  ok(s.win && !s.win.placed, `C2 只點標題列沒拖不標記手動擺放 placed=${s.win && s.win.placed} saved=${s.saved}`);
  /* consequence: open AI after that click */
  await clickSel('button[data-side="ai"]'); s = await st();
  ok(s.overlap === 0, `C3 點過標題後開 AI 仍不重疊 overlap=${s.overlap} props=[${s.props.left},${s.props.right}] ai=[${s.ai.left},${s.ai.right}] yielded p=${s.props.yielded} a=${s.ai.yielded}`);

  /* ===== D: core behaviours ===== */
  await fresh();
  pt = await objPt(); await clickAt(pt.x, pt.y); s = await st();
  const x0 = s.props.left, y0 = s.props.top, wrap0 = s.wrapW;
  ok(s.applyBtns.length === 0, 'D1 無套用鈕 ' + JSON.stringify(s.applyBtns));
  /* immediate change: change font size input if present */
  const imm = await js(`(()=>{const inp=document.querySelector('#props-body input[type=number]');
    if(!inp) return 'no-number-input';
    const before=inp.value; inp.focus(); inp.value=String(Number(before||20)+6);
    inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true}));
    return before+'->'+inp.value})()`);
  await sleep(300); console.log('  immediate input', imm);
  await drag(s.headX, s.headY, s.headX - 300, s.headY + 80); s = await st();
  ok(Math.abs(s.props.left - (x0 - 300)) <= 3 && s.win.placed, `D2 拖移移動且標記擺放 ${x0}->${s.props.left} placed=${s.win.placed}`);
  ok(s.wrapW === wrap0, 'D3 浮動不擠頁面');
  const wBefore = s.props.w;
  await drag(s.props.left + 2, s.props.top + 200, s.props.left - 60, s.props.top + 200); s = await st();
  ok(s.props.w >= wBefore + 40, `D4 左邊拉伸變寬 ${wBefore}->${s.props.w}`);
  /* switch object updates content, position stays */
  await drag(s.headX, s.headY, s.headX - 500, s.headY); s = await st();
  const leftBeforeImg = s.props.left;
  await js(`window.AppBridge.setScale(0.8)`); await sleep(600);
  pt = await imgPt(); console.log('  imgPt', JSON.stringify(pt), 'props', JSON.stringify(s.props));
  await clickAt(pt.x, pt.y); s = await st();
  ok(/圖片|image/i.test(s.badge) && Math.abs(s.props.left - leftBeforeImg) <= 2, `D5 換選圖片即時換內容 badge=${s.badge} left ${leftBeforeImg}->${s.props.left}`);
  /* pin / unpin */
  await clickAt(s.pinX, s.pinY); s = await st();
  ok(s.win.pinned && s.wrapW < wrap0 - 200, `D6 釘選讓位 wrap ${wrap0}->${s.wrapW}`);
  /* tear off pinned by dragging head */
  await drag(s.headX, s.headY, s.headX - 350, s.headY + 40); s = await st();
  ok(!s.win.pinned && !s.props.hidden, `D7 釘選拖標題撕下成浮動 pinned=${s.win.pinned} left=${s.props.left}`);
  /* close X: no tab */
  await clickSel('#props-close'); s = await st();
  ok(s.props.hidden && s.tab.hidden, 'D8 按✕關閉不留標籤');
  /* reselect shows again at remembered pos */
  const savedPos = s.saved ? JSON.parse(s.saved) : null;
  pt = await objPt(); await clickAt(pt.x, pt.y); s = await st();
  ok(!s.props.hidden, 'D9 關閉後再選取重新顯示');
  /* reload persistence: keep localStorage, reload, reopen doc, select */
  const posBeforeReload = { x: s.win.x, y: s.win.y, w: s.win.w, pinned: s.win.pinned, placed: s.win.placed };
  await js(`if(window.AppBridge.markClean)window.AppBridge.markClean();location.reload()`); await sleep(1800);
  await js(`window.__f = new Uint8Array(${JSON.stringify(Array.from(bytes))})`);
  await js(`window.AppBridge.openDocument('props499-reverify.pdf', window.__f, null, false)`); await sleep(1300);
  await js(`(()=>{const B=window.AppBridge;B.addAnnToPage({type:'textblock',text:'編輯我',x:150,y:500,w:240,h:44,size:20,color:'#111111'},0);B.selectedId=null;B.multiSel.clear();B.updateProps();})()`); await sleep(400);
  pt = await objPt(); await clickAt(pt.x, pt.y); s = await st();
  ok(s.win && Math.abs(s.win.x - posBeforeReload.x) <= 2 && Math.abs(s.win.w - posBeforeReload.w) <= 2 && s.win.pinned === posBeforeReload.pinned,
    `D10 重開記住位置/大小/釘住 before=${JSON.stringify(posBeforeReload)} after=${JSON.stringify(s.win)}`);

  /* narrow window with AI */
  await fresh();
  win.setSize(900, 800); await sleep(700);
  console.log('  D11 innerW after setSize', await js(`window.innerWidth`));
  await clickSel('button[data-side="ai"]'); s = await st();
  console.log('  D11 after AI click', JSON.stringify({ ai: s.ai, props: s.props, win: s.win, saved: s.saved }));
  pt = await objPt(); console.log('  D11 objPt', JSON.stringify(pt));
  await clickAt(pt.x, pt.y); s = await st();
  console.log('  D11 after obj click', JSON.stringify({ ai: s.ai, props: s.props, win: s.win, saved: s.saved }));
  ok(s.overlap === 0 && (!s.props.hidden), `D11 窄視窗900 AI+屬性不重疊 overlap=${s.overlap} props=[${s.props.left},${s.props.right}] ai=[${s.ai.left},${s.ai.right}] yielded p=${s.props.yielded} a=${s.ai.yielded}`);
  win.setSize(1600, 1000); await sleep(700);

  /* view modes: switch via bridge/UI if available */
  const vm = await js(`(()=>{const B=window.AppBridge;return Object.keys(B).filter(k=>/view|mode|scroll|split|two/i.test(k))})()`);
  console.log('  view keys', JSON.stringify(vm));
  for (const mode of ['scroll', 'two', 'split', 'single']) {
    const r = await js(`(()=>{const B=window.AppBridge;
      if (typeof B.setViewMode==='function'){B.setViewMode(${JSON.stringify(mode)});return 'bridge';}
      const b=document.querySelector('[data-view="${mode}"],[data-act="view-${mode}"]');
      if(b){b.click();return 'button';} return 'none'})()`);
    await sleep(700); s = await st();
    console.log(`  view ${mode} via ${r} propsHidden=${s.props.hidden} tabHidden=${s.tab.hidden}`);
    ok(r !== 'none', `D12 檢視模式 ${mode} 可切換（${r}）`);
    await js(`(()=>{const B=window.AppBridge;B.selectedId=B.pages[0].anns[0].id;B.updateProps();})()`);
    await sleep(400); s = await st();
    ok(!s.props.hidden && s.overlap === 0, `D12 ${mode} 模式選取顯示屬性且不重疊 hidden=${s.props.hidden} overlap=${s.overlap}`);
  }
  ok(errors.length === 0, 'console error 0' + (errors.length ? '：' + errors[0] : ''));
  console.log(`ui-props-window-499-reverify: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
  } catch (e) { console.log('TEST ERROR', e && e.stack, JSON.stringify(errors)); app.exit(1); }
});