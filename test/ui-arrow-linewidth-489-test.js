/* #489 箭頭凸出＋線寬 0.1 UI 真實輸入測試（sendInputEvent 真實滑鼠/鍵盤）：
   鍵盤輸入線寬 14.5 → 真實拖曳畫箭頭 → 像素斷言尖端外無線身凸出；
   右鍵選單開屬性 → 鍵盤改 0.1 即選即變＋同步工具列＋記住設定；
   滑桿鍵盤步進 0.1；格式分頁輸入 0.3；英/俄屬性標籤。
   xvfb-run -a npx electron --no-sandbox test/ui-arrow-linewidth-489-test.js */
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
  fs.writeFileSync('/tmp/arrow-489-base.pdf', await doc.save());

  const win = new BrowserWindow({ width: 1900, height: 1100, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  const errs = [];
  win.webContents.on('console-message', (_e, lv, m) => { if (lv >= 3) errs.push(m); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  const js = s => win.webContents.executeJavaScript(s);
  const wc = win.webContents;
  const mouse = (type, x, y, button) => wc.sendInputEvent(
    { type, x: Math.round(x), y: Math.round(y), button: button || 'left', clickCount: 1 });
  const clickAt = async (x, y, button) => {
    mouse('mouseMove', x, y, button); mouse('mouseDown', x, y, button);
    await sleep(70); mouse('mouseUp', x, y, button); await sleep(450);
  };
  const dragAt = async (x1, y1, x2, y2) => {
    mouse('mouseMove', x1, y1); mouse('mouseDown', x1, y1);
    for (let i = 1; i <= 8; i++) {
      mouse('mouseMove', x1 + (x2 - x1) * i / 8, y1 + (y2 - y1) * i / 8);
      await sleep(45);
    }
    mouse('mouseUp', x2, y2); await sleep(500);
  };
  const key = async (keyCode, modifiers) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers: modifiers || [] });
    await sleep(50);
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers: modifiers || [] });
    await sleep(220);
  };
  const centerOf = sel => js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});
    if(!e) return null; const r=e.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height,
      visible:r.width>0&&r.height>0};})()`);
  const typeInto = async (sel, text) => {
    const c = await centerOf(sel);
    await clickAt(c.x, c.y);
    await key('A', ['control']);
    wc.insertText(text); await sleep(250);
    await key('Tab'); await sleep(350);
  };

  await sleep(1600);
  await js(`(async()=>{const a=await window.api.readFilePath('/tmp/arrow-489-base.pdf');
    await window.AppBridge.openDocument('base.pdf',a.bytes,a.path,false);})()`);
  await sleep(900);

  /* 線寬入口屬性（滑桿/輸入 min/step） */
  const attrs = await js(`(()=>{const g=id=>{const e=document.getElementById(id);
    return e?{min:e.min,step:e.step,value:e.value}:null};
    return {optR:g('opt-linewidth-range'),opt:g('opt-linewidth'),
      fmtR:g('fmt-linewidth-range'),fmt:g('fmt-linewidth')};})()`);
  check('工具列/格式列滑桿與輸入 min/step=0.1',
    ['optR', 'opt', 'fmtR', 'fmt'].every(k =>
      attrs[k] && attrs[k].min === '0.1' && attrs[k].step === '0.1'),
    JSON.stringify(attrs));

  /* 註解分頁線寬輸入 14.5（真實鍵盤） */
  await js(`document.querySelector('.tab[data-tab="comment"]').click()`);
  await sleep(400);
  await typeInto('#opt-linewidth', '14.5');
  let st = await js(`(()=>({num:document.getElementById('opt-linewidth').value,
    range:document.getElementById('opt-linewidth-range').value}))()`);
  check('輸入 14.5 滑桿同步', st.num === '14.5' && st.range === '14.5', JSON.stringify(st));

  /* 真實拖曳畫水平箭頭 */
  await js(`window.AppBridge.setTool('arrow')`);
  const ov = await js(`(()=>{const r=document.getElementById('overlay')
    .getBoundingClientRect();return{left:r.left,top:r.top};})()`);
  await dragAt(ov.left + 150, ov.top + 250, ov.left + 450, ov.top + 250);
  st = await js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.filter(x=>x.type==='arrow').pop();
    return a?{lw:a.lineWidth,style:a.arrowStyle,points:a.points,
      scale:B.scale,sel:B.selectedId===a.id}:null;})()`);
  check('新畫箭頭線寬 14.5', !!st && st.lw === 14.5, JSON.stringify(st));

  /* 取消選取，避免選取框/控制點蓋住像素取樣 */
  await js(`(()=>{const B=window.AppBridge;B.selectedId=null;
    if(B.multiSel) B.multiSel.clear();B.drawOverlay();})()`);
  await sleep(400);
  /* 像素斷言：尖端前 3pt、軸外 ±6.25pt 處（舊版線身端角凸出區）
     必須無紅色；箭頭頭中心與線身中心必須有紅色 */
  const px = await js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.filter(x=>x.type==='arrow').pop();
    const c=document.getElementById('overlay');
    const ratio=c.width/c.getBoundingClientRect().width;
    const ctx=c.getContext('2d');
    const tip=B.pdfToView(a.points[1][0],a.points[1][1]);
    const start=B.pdfToView(a.points[0][0],a.points[0][1]);
    const ang=Math.atan2(tip[1]-start[1],tip[0]-start[0]);
    const ux=Math.cos(ang),uy=Math.sin(ang),nx=-uy,ny=ux;
    const s=B.scale;
    const sample=(back,side)=>{const x=tip[0]-ux*back*s+nx*side*s;
      const y=tip[1]-uy*back*s+ny*side*s;
      const d=ctx.getImageData(Math.round(x*ratio),Math.round(y*ratio),1,1).data;
      return [d[0],d[1],d[2],d[3]];};
    const isRed=d=>d[3]>0&&d[0]>150&&d[1]<110;
    return {scale:s,
      protrudeA:sample(3,6.25),protrudeB:sample(3,-6.25),
      protrudeC:sample(6,6.25),protrudeD:sample(6,-6.25),
      headCenter:sample(10,0),shaftCenter:sample(80,0),
      redProtrude:[sample(3,6.25),sample(3,-6.25),sample(6,6.25),sample(6,-6.25)]
        .some(isRed),
      redHead:isRed(sample(10,0)),redShaft:isRed(sample(80,0))};})()`);
  check('像素：尖端外無線身凸出', !px.redProtrude, JSON.stringify(px));
  check('像素：箭頭頭與線身有畫出來', px.redHead && px.redShaft, JSON.stringify(px));

  /* 右鍵箭頭 → 屬性（右側面板） */
  const mid = await js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.filter(x=>x.type==='arrow').pop();
    const ov=document.getElementById('overlay').getBoundingClientRect();
    const v=B.pdfToView((a.points[0][0]+a.points[1][0])/2,a.points[0][1]);
    return {x:ov.left+v[0],y:ov.top+v[1]};})()`);
  await js(`window.AppBridge.setTool('select')`);
  await clickAt(mid.x, mid.y, 'right');
  await sleep(400);
  const menuItem = await js(`(()=>{const els=[...document.querySelectorAll('body *')]
    .filter(e=>e.children.length===0&&e.textContent.trim()==='屬性（右側面板）');
    if(!els.length) return null; const r=els[0].getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  check('右鍵選單有屬性項目', !!menuItem, JSON.stringify(menuItem));
  if (menuItem) await clickAt(menuItem.x, menuItem.y);
  await sleep(400);
  st = await js(`(()=>{const e=document.getElementById('prop-lw');
    const r=document.getElementById('prop-lw-range');
    return {has:!!e,min:e&&e.min,step:e&&e.step,value:e&&e.value,
      rmin:r&&r.min,rstep:r&&r.step};})()`);
  check('屬性窗格線寬 min/step=0.1 且顯示 14.5',
    st.has && st.min === '0.1' && st.step === '0.1' &&
    st.rmin === '0.1' && st.rstep === '0.1' && st.value === '14.5',
    JSON.stringify(st));

  /* 屬性輸入 0.1：即選即變＋同步工具列＋記住設定 */
  await typeInto('#prop-lw', '0.1');
  await sleep(600);
  st = await js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.filter(x=>x.type==='arrow').pop();
    return {lw:a.lineWidth,opt:document.getElementById('opt-linewidth').value,
      optR:document.getElementById('opt-linewidth-range').value,
      fmt:document.getElementById('fmt-linewidth').value,
      pref:B.store.prefs.defaultLineWidth};})()`);
  check('屬性改 0.1 即時套用箭頭', st.lw === 0.1, JSON.stringify(st));
  check('屬性改 0.1 同步工具列/格式列', st.opt === '0.1' && st.optR === '0.1' &&
    st.fmt === '0.1', JSON.stringify(st));
  check('記住設定 defaultLineWidth=0.1（store）',
    store.prefs && store.prefs.defaultLineWidth === 0.1,
    JSON.stringify(store.prefs && store.prefs.defaultLineWidth));

  /* 滑桿鍵盤步進 0.1：0.1 → ArrowRight → 0.2，箭頭即時變 */
  const slider = await centerOf('#opt-linewidth-range');
  await clickAt(slider.x, slider.y);
  await js(`document.getElementById('opt-linewidth-range').focus();
    document.getElementById('opt-linewidth-range').value='0.1';
    document.getElementById('opt-linewidth-range')
      .dispatchEvent(new Event('input',{bubbles:true}));`);
  await sleep(300);
  await key('Right');
  st = await js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.filter(x=>x.type==='arrow').pop();
    return {lw:a.lineWidth,range:document.getElementById('opt-linewidth-range').value,
      num:document.getElementById('opt-linewidth').value};})()`);
  check('滑桿 ArrowRight 步進 0.1（0.1→0.2）即時套用',
    st.range === '0.2' && st.num === '0.2' && st.lw === 0.2, JSON.stringify(st));

  /* 格式分頁輸入 0.3 */
  await js(`(()=>{const t=document.querySelector('.tab[data-tab="format"]');
    if(t){t.hidden=false;t.click();}})()`);
  await sleep(500);
  const fmtC = await centerOf('#fmt-linewidth');
  check('格式分頁線寬輸入可見', !!fmtC && fmtC.visible, JSON.stringify(fmtC));
  if (fmtC && fmtC.visible) {
    await typeInto('#fmt-linewidth', '0.3');
    st = await js(`(()=>{const B=window.AppBridge;
      const a=B.pages[0].anns.filter(x=>x.type==='arrow').pop();
      return {lw:a.lineWidth,opt:document.getElementById('opt-linewidth').value,
        fmtR:document.getElementById('fmt-linewidth-range').value};})()`);
    check('格式分頁輸入 0.3 即時套用並同步',
      st.lw === 0.3 && st.opt === '0.3' && st.fmtR === '0.3', JSON.stringify(st));
  }

  /* 英/俄屬性標籤 */
  for (const [lang, label] of [['en', 'Line Width'], ['ru', 'Толщина линии']]) {
    await js(`(()=>{const B=window.AppBridge;
      B.store.prefs.uiLanguage=${JSON.stringify(lang)};
      if(window.I18n) window.I18n.apply(B.store.prefs);
      B.updateProps();})()`);
    await sleep(500);
    const txt = await js(`document.getElementById('props-body').textContent`);
    check('屬性標籤 ' + lang + ' = ' + label, txt.includes(label),
      txt.slice(0, 120));
  }
  await js(`(()=>{const B=window.AppBridge;
    B.store.prefs.uiLanguage='zh-Hant';
    if(window.I18n) window.I18n.apply(B.store.prefs); B.updateProps();})()`);

  check('無 console error', errs.length === 0, errs.join(' | ').slice(0, 300));
  const failed = results.filter(r => !r).length;
  console.log(`\n結果: ${results.length - failed} passed, ${failed} failed`);
  app.exit(failed ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
