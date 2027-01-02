/* #510 漫畫對話框 UI 真實輸入測試（sendInputEvent 真實滑鼠）：
   樣式庫選漫畫對話框 → 先點目標（尖尾尖端）→ 拖出對話框 → 原地打字 →
   選取拖尖尾換方向/拉長縮短 → 拖本體移動 → 控制點縮放 → 雙擊編輯 →
   存檔（buildOutput）重開註解還原。尖尾一體成形、無獨立箭頭。
   xvfb-run -a npx electron --no-sandbox test/ui-comic-speech-510-test.js */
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
const check = (n, ok, d) => { results.push(ok);
  console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };

app.whenReady().then(async () => {
  const L = require('@cantoo/pdf-lib');
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const pg = doc.addPage([595, 842]);
  pg.drawText('BASE TEXT', { x: 50, y: 780, size: 16, font });
  fs.writeFileSync('/tmp/comic-510-base.pdf', await doc.save());

  const win = new BrowserWindow({ width: 1900, height: 1100, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  const errs = [];
  win.webContents.on('console-message', (_e, lv, m) => { if (lv >= 3) errs.push(m); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  const js = s => win.webContents.executeJavaScript(s);
  const wc = win.webContents;
  const mouse = (type, x, y, clickCount) => wc.sendInputEvent(
    { type, x: Math.round(x), y: Math.round(y), button: 'left',
      clickCount: clickCount || 1 });
  const clickAt = async (x, y) => {
    mouse('mouseMove', x, y); mouse('mouseDown', x, y);
    await sleep(70); mouse('mouseUp', x, y); await sleep(450);
  };
  const dragAt = async (x1, y1, x2, y2) => {
    mouse('mouseMove', x1, y1); mouse('mouseDown', x1, y1);
    for (let i = 1; i <= 10; i++) {
      mouse('mouseMove', x1 + (x2 - x1) * i / 10, y1 + (y2 - y1) * i / 10);
      await sleep(45);
    }
    mouse('mouseUp', x2, y2); await sleep(550);
  };
  const key = async (keyCode, modifiers) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers: modifiers || [] });
    await sleep(50);
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers: modifiers || [] });
    await sleep(250);
  };
  /* PDF 座標 -> 螢幕座標 */
  const toScreen = (x, y) => js(`(()=>{const B=window.AppBridge;
    const ov=document.getElementById('overlay').getBoundingClientRect();
    const v=B.pdfToView(${x},${y});return{x:ov.left+v[0],y:ov.top+v[1]};})()`);
  const annState = () => js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.filter(x=>x.type==='callout').pop();
    return a?{shape:a.shape,style:a.styleName,text:a.text,x:a.x,y:a.y,w:a.w,h:a.h,
      tip:a.points&&a.points[0],sel:B.selectedId===a.id,scale:B.scale}:null;})()`);

  await sleep(1600);
  await js(`(async()=>{const a=await window.api.readFilePath('/tmp/comic-510-base.pdf');
    await window.AppBridge.openDocument('base.pdf',a.bytes,a.path,false);})()`);
  await sleep(900);
  await js(`window.AppBridge.setScale(1)`);
  await sleep(600);

  /* 樣式庫選漫畫對話框 */
  await js(`document.querySelector('[data-act="calloutStyles"]').click()`);
  await sleep(600);
  const btn = await js(`(()=>{const e=document.querySelector(
    '#modal-body .callout-style-btn[data-style="漫畫對話框"]');
    if(!e) return null; const r=e.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  check('樣式庫有漫畫對話框', !!btn, JSON.stringify(btn));
  await clickAt(btn.x, btn.y);
  let st = await js(`window.AppBridge.tool`);
  check('選樣式切到標註工具', st === 'callout', st);

  /* 先點目標（尖端左上）再拖出對話框本體 */
  const tip = await toScreen(150, 680);
  const b2 = await toScreen(500, 430);
  await dragAt(tip.x, tip.y, b2.x, b2.y);
  const editor = await js(`!!document.querySelector('.te-editor')`);
  check('拖框後原地文字輸入', editor);
  if (editor) {
    await js(`(()=>{const t=document.querySelector('.te-editor');
      t.focus();document.execCommand('selectAll',false,null);})()`);
    wc.insertText('這是漫畫對話，文字置中不超出框線');
    await sleep(300);
    await key('Escape');
    await sleep(600);
  }
  st = await annState();
  check('建立漫畫對話框 shape=speech', !!st && st.shape === 'speech' &&
    st.style === '漫畫對話框', JSON.stringify(st));
  check('尖端在先點的目標位置', !!st && Math.abs(st.tip[0] - 150) < 6 &&
    Math.abs(st.tip[1] - 680) < 6, JSON.stringify(st && st.tip));
  check('文字已寫入', !!st && st.text.includes('漫畫對話'), st && st.text);

  /* 屬性窗：漫畫框不顯示箭頭/引線設定 */
  await js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.filter(x=>x.type==='callout').pop();
    B.selectedId=a.id;B.updateProps();})()`);
  await sleep(500);
  st = await js(`(()=>({arrow:!!document.getElementById('prop-arrow-style'),
    leader:!!document.getElementById('prop-leader-style'),
    txt:document.getElementById('props-body').textContent}))()`);
  check('屬性窗無箭頭/引線設定、有尖尾提示', !st.arrow && !st.leader &&
    st.txt.includes('尖尾'), st.txt.slice(0, 160));

  /* 選取工具拖尖尾：左上 -> 右下（換方向） */
  await js(`window.AppBridge.setTool('select')`);
  await sleep(300);
  let a0 = await annState();
  let from = await toScreen(a0.tip[0], a0.tip[1]);
  let to = await toScreen(540, 330);
  await dragAt(from.x, from.y, to.x, to.y);
  st = await annState();
  check('拖尖尾換到右下方向', Math.abs(st.tip[0] - 540) < 8 &&
    Math.abs(st.tip[1] - 330) < 8, JSON.stringify(st.tip));
  check('換方向本體不動', Math.abs(st.x - a0.x) < 2 && Math.abs(st.y - a0.y) < 2,
    JSON.stringify({ x: st.x, y: st.y }));

  /* 拉長再縮短：拖到框內，尖尾不消失（夾在框外） */
  from = await toScreen(st.tip[0], st.tip[1]);
  to = await toScreen(st.x + st.w / 2, st.y + st.h / 2);
  await dragAt(from.x, from.y, to.x, to.y);
  st = await annState();
  const tipOutside = st.tip[0] < st.x || st.tip[0] > st.x + st.w ||
    st.tip[1] < st.y || st.tip[1] > st.y + st.h;
  check('縮短拖進框內尖尾仍在框外', tipOutside, JSON.stringify(st.tip));

  /* 拖本體移動：尖尾跟著一起移 */
  a0 = await annState();
  from = await toScreen(a0.x + a0.w / 2, a0.y + a0.h / 2);
  to = await toScreen(a0.x + a0.w / 2 - 60, a0.y + a0.h / 2 + 40);
  await dragAt(from.x, from.y, to.x, to.y);
  st = await annState();
  check('拖本體移動', Math.abs(st.x - (a0.x - 60)) < 8 &&
    Math.abs(st.y - (a0.y + 40)) < 8, JSON.stringify({ x: st.x, y: st.y }));
  check('移動時尖尾跟著移', Math.abs(st.tip[0] - (a0.tip[0] - 60)) < 8 &&
    Math.abs(st.tip[1] - (a0.tip[1] + 40)) < 8, JSON.stringify(st.tip));

  /* 控制點縮放（右下把手往外拉） */
  await sleep(600); /* 等 ux 把手重建 */
  const handle = await js(`(()=>{const els=[...document.querySelectorAll('#ux-handles > div')]
    .filter(e=>e.dataset.handleDir==='se');
    if(!els.length) return null; const r=els[0].getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  check('有縮放控制點', !!handle, JSON.stringify(handle));
  a0 = await annState();
  if (handle) await dragAt(handle.x, handle.y,
    handle.x + 50 * a0.scale, handle.y + 30 * a0.scale);
  st = await annState();
  check('控制點縮放本體變大', st.w > a0.w + 20 && st.h > a0.h + 10,
    JSON.stringify({ w: st.w, h: st.h, w0: a0.w, h0: a0.h }));

  /* 雙擊編輯文字 */
  const center = await toScreen(st.x + st.w / 2, st.y + st.h / 2);
  mouse('mouseMove', center.x, center.y);
  mouse('mouseDown', center.x, center.y, 1); await sleep(60);
  mouse('mouseUp', center.x, center.y, 1); await sleep(120);
  mouse('mouseDown', center.x, center.y, 2); await sleep(60);
  mouse('mouseUp', center.x, center.y, 2); await sleep(700);
  const editor2 = await js(`!!document.querySelector('.te-editor')`);
  check('雙擊開啟原地編輯', editor2);
  if (editor2) {
    await js(`(()=>{const t=document.querySelector('.te-editor');
      t.focus();document.execCommand('selectAll',false,null);})()`);
    wc.insertText('雙擊改好的對話');
    await sleep(300);
    await key('Escape');
    await sleep(600);
  }
  st = await annState();
  check('雙擊編輯文字生效', st.text.includes('雙擊改好'), st.text);

  /* 取消選取後截圖（真實程式畫面） */
  await js(`(()=>{const B=window.AppBridge;B.selectedId=null;
    if(B.multiSel) B.multiSel.clear();B.drawOverlay();})()`);
  await sleep(600);
  if (process.env.COMIC510_SHOT) {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(process.env.COMIC510_SHOT, img.toPNG());
    console.log('SHOT ' + process.env.COMIC510_SHOT);
  }

  /* 存檔重開：buildOutput 產 PDF，重新開啟註解還原 */
  const saved = await js(`(async()=>{const B=window.AppBridge;
    const bytes=await B.buildOutput();
    window.__saved=new Uint8Array(bytes);
    return bytes.length;})()`);
  check('存檔產出 PDF', saved > 1000, 'len=' + saved);
  await js(`window.AppBridge.openDocument('saved.pdf', window.__saved, null, false)`);
  await sleep(1200);
  st = await js(`(async()=>{const B=window.AppBridge;
    const t=await B.pageText(B.pages[0]);
    return {text:t.text,anns:B.pages[0].anns.length};})()`);
  check('重開後對話文字在存檔內容裡', st.text.includes('雙擊改好的對話'),
    JSON.stringify(st));

  check('無 console error', errs.length === 0, errs.join(' | ').slice(0, 300));
  const failed = results.filter(r => !r).length;
  console.log(`\n結果: ${results.length - failed} passed, ${failed} failed`);
  app.exit(failed ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
