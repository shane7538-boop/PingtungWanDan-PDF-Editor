/* #124 遮蔽外洩 UI 真實輸入測試（sendInputEvent 真實滑鼠/鍵盤）：
   自產 PDF（來源文字＋文字區塊註解同為假機密）→ 真實拖曳標記遮蔽
   → 未套用 buildOutput 存檔擷取不到原文 → 真實點「套用遮蔽」對話框
   → 文字區塊註解被移除、註解清單/屬性無原文 → 黑框上拖選＋Ctrl+C
   複製不到原文 → 存檔重開擷取不到原文、框外註解保留。
   xvfb-run -a npx electron --no-sandbox test/ui-redact-124-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const SECRET = 'SECRETTEST12345';
app.commandLine.appendSwitch('no-sandbox'); app.disableHardwareAcceleration();
let store = { prefs: { uiLanguage: 'zh-Hant' } };
let clipboardText = null;
ipcMain.handle('read-file-path', async (_e, p) => fs.existsSync(p)
  ? { name: path.basename(p), path: p, bytes: new Uint8Array(fs.readFileSync(p)) } : null);
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
ipcMain.handle('pending-open', async () => null);
ipcMain.handle('app-version', async () => 'test');
ipcMain.handle('clipboard-write-text', async (_e, t) => { clipboardText = t; return true; });
for (const ch of ['save-file', 'save-pdf', 'clipboard-read',
  'clipboard-write-image', 'rust-engine', 'llm-chat', 'llm-test', 'print-pdf', 'check-update',
  'open-files', 'open-pdf', 'window-control', 'model-status'])
  ipcMain.handle(ch, async () => null);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (n, ok, d) => { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };

async function extract(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const pageTexts = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    pageTexts.push(tc.items.map(it => it.str).join(' '));
  }
  return pageTexts;
}

(async () => {
  await app.whenReady();
  const L = require('@cantoo/pdf-lib');
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const pg = doc.addPage([595, 842]);
  pg.drawText(SECRET, { x: 60, y: 760, size: 16, font });
  pg.drawText('PUBLIC KEEP THIS LINE', { x: 60, y: 720, size: 16, font });
  fs.writeFileSync('/tmp/redact-124-base.pdf', await doc.save());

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
    await sleep(60);
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers: modifiers || [] });
    await sleep(300);
  };
  const buildB64 = () => js(`(async()=>{const b=await window.AppBridge.buildOutput(null);
    let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));
    return btoa(s);})()`);

  await sleep(1600);
  await js(`(async()=>{const a=await window.api.readFilePath('/tmp/redact-124-base.pdf');
    await window.AppBridge.openDocument('base.pdf',a.bytes,a.path,false);})()`);
  await sleep(1000);

  /* 文字區塊註解（假機密）＋框外文字註解 */
  await js(`(()=>{const B=window.AppBridge;
    B.addAnnNoHistory({type:'textblock',text:'${SECRET}',x:60,y:752,w:200,h:24,
      size:16,color:'#000000',bg:'transparent',cover:false},0);
    B.addAnnNoHistory({type:'text',text:'PUBLIC ANN KEEP',x:60,yTop:420,w:200,
      size:14,color:'#000000'},0);
    B.buildAnnotList();})()`);
  await sleep(400);
  let st = await js(`(()=>({anns:window.AppBridge.pages[0].anns.map(a=>a.type),
    list:document.getElementById('annot-list').textContent}))()`);
  check('套用前註解清單含文字區塊（重現條件）',
    st.anns.includes('textblock') && st.list.includes(SECRET), JSON.stringify(st.anns));

  /* 真實拖曳標記遮蔽（蓋住機密行） */
  await js(`window.AppBridge.setTool('redact')`);
  await sleep(300);
  const pts = await js(`(()=>{const B=window.AppBridge;
    const r=document.getElementById('overlay').getBoundingClientRect();
    const a=B.pdfToView(50,785), b=B.pdfToView(300,745);
    return {x1:r.left+a[0],y1:r.top+a[1],x2:r.left+b[0],y2:r.top+b[1]};})()`);
  await dragAt(pts.x1, pts.y1, pts.x2, pts.y2);
  st = await js(`(()=>{const B=window.AppBridge;
    const r=B.pages[0].anns.find(a=>a.type==='redact');
    return r?{x:r.x,y:r.y,w:r.w,h:r.h}:null;})()`);
  check('真實拖曳建立遮蔽框且蓋住機密行',
    !!st && st.x < 60 && st.y < 760 && st.x + st.w > 200 && st.y + st.h > 776,
    JSON.stringify(st));

  /* 未套用直接存檔：匯出端真移除 */
  let bytes = Buffer.from(await buildB64(), 'base64');
  let texts = await extract(new Uint8Array(bytes));
  check('未套用存檔重開擷取不到原文', !texts[0].includes(SECRET), texts[0]);
  check('未套用存檔框外文字保留',
    texts[0].includes('PUBLIC KEEP THIS LINE') &&
    texts[0].includes('PUBLIC ANN KEEP'), texts[0]);

  /* 套用遮蔽（真實點對話框確定） */
  await js(`(()=>{window.AppBridge.actions.applyRedact();return true;})()`);
  await sleep(700);
  const modal = await js(`(()=>{const e=document.getElementById('modal-ok');
    const r=e.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2,
      body:document.getElementById('modal-body').textContent};})()`);
  check('套用對話框明說框內註解一併移除',
    modal.body.includes('重疊的註解'), modal.body.slice(0, 80));
  await clickAt(modal.x, modal.y);
  await sleep(1800);
  st = await js(`(()=>{const B=window.AppBridge;const p=B.pages[0];
    return {image:!!p.imageDataUrl,anns:p.anns.map(a=>a.type+':'+(a.text||'')),
      applied:(p.appliedRedactRects||[]).length,
      list:document.getElementById('annot-list').textContent};})()`);
  check('套用後頁面轉圖片且記錄遮蔽範圍', st.image && st.applied === 1,
    JSON.stringify(st));
  check('套用後文字區塊註解已移除、框外註解保留',
    !st.anns.some(a => a.includes(SECRET)) &&
    st.anns.some(a => a.includes('PUBLIC ANN KEEP')), JSON.stringify(st.anns));
  check('套用後註解清單不顯示原文', !st.list.includes(SECRET));

  /* 屬性面板不顯示原文（選框外註解看屬性） */
  st = await js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.find(x=>x.type==='text');
    B.selectedId=a?a.id:null;B.updateProps();
    const panel=document.getElementById('props-panel')||document.body;
    return {props:panel.textContent.includes('${SECRET}')};})()`);
  check('屬性面板不顯示原文', !st.props);
  await js(`(()=>{const B=window.AppBridge;B.selectedId=null;B.updateProps();})()`);

  /* 黑框上拖選＋Ctrl+C：複製不到原文 */
  clipboardText = null;
  await js(`window.AppBridge.setTool('textsel')`);
  await sleep(300);
  const pts2 = await js(`(()=>{const B=window.AppBridge;
    const r=document.getElementById('overlay').getBoundingClientRect();
    const a=B.pdfToView(55,782), b=B.pdfToView(290,748);
    return {x1:r.left+a[0],y1:r.top+a[1],x2:r.left+b[0],y2:r.top+b[1]};})()`);
  await dragAt(pts2.x1, pts2.y1, pts2.x2, pts2.y2);
  await key('C', ['control']);
  st = await js(`(()=>{const B=window.AppBridge;
    return {sel:B.selection?JSON.stringify(B.selection).slice(0,120):null};})()`);
  check('黑框拖選＋Ctrl+C 複製不到原文',
    !(clipboardText || '').includes(SECRET) &&
    !(st.sel || '').includes(SECRET),
    'clip=' + JSON.stringify(clipboardText) + ' sel=' + st.sel);

  /* 套用後存檔重開擷取 */
  bytes = Buffer.from(await buildB64(), 'base64');
  fs.writeFileSync('/tmp/redact-124-out.pdf', bytes);
  texts = await extract(new Uint8Array(bytes));
  check('套用存檔重開擷取不到原文', !texts[0].includes(SECRET), texts[0]);
  check('套用存檔框外註解保留', texts[0].includes('PUBLIC ANN KEEP'), texts[0]);

  /* 重開輸出檔：註解清單無原文 */
  await js(`(async()=>{const a=await window.api.readFilePath('/tmp/redact-124-out.pdf');
    await window.AppBridge.openDocument('out.pdf',a.bytes,a.path,false);})()`);
  await sleep(1200);
  st = await js(`(()=>({list:document.getElementById('annot-list').textContent,
    anns:window.AppBridge.pages[0].anns.map(a=>a.type)}))()`);
  check('重開後註解清單不顯示原文', !st.list.includes(SECRET),
    JSON.stringify(st.anns));

  check('無 renderer 錯誤', errs.length === 0, errs.join(' | ').slice(0, 300));
  const pass = results.filter(Boolean).length;
  console.log('\nui-redact-124: ' + pass + ' pass, ' +
    (results.length - pass) + ' fail');
  app.exit(results.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); app.exit(1); });
