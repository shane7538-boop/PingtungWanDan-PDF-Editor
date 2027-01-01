/* #473 浮水印即時預覽 UI 真實輸入測試（sendInputEvent 真實滑鼠/鍵盤）：
   組織→浮水印，對話框內即時預覽、調整角度預覽跟著變、取消不留不標未存、
   確定後單頁/雙頁/連續捲動即時預覽且只畫套用範圍頁（1,3,5）、
   清空文字移除、存檔重開逐頁驗證。
   xvfb-run -a npx electron --no-sandbox test/ui-watermark-preview-473-test.js */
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
  'open-files', 'open-pdf'])
  ipcMain.handle(ch, async () => null);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (n, ok, d) => { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };

app.whenReady().then(async () => {
  const L = require('@cantoo/pdf-lib');
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  for (let i = 0; i < 5; i++) {
    const pg = doc.addPage([595, 842]);
    pg.drawText('PAGE ' + (i + 1), { x: 50, y: 780, size: 20, font });
  }
  fs.writeFileSync('/tmp/watermark-473-ui.pdf', await doc.save());

  const win = new BrowserWindow({ width: 1500, height: 1000, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  const js = s => win.webContents.executeJavaScript(s);
  const wc = win.webContents;
  const mouse = (type, x, y) => wc.sendInputEvent(
    { type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  const clickAt = async (x, y) => {
    mouse('mouseMove', x, y); mouse('mouseDown', x, y);
    await sleep(60); mouse('mouseUp', x, y); await sleep(220);
  };
  const centerOf = sel => js(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});
    if(!el)return null;const r=el.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  const clickSel = async sel => {
    const c = await centerOf(sel);
    if (!c) { check('找到元素 ' + sel, false); return; }
    await clickAt(c.x, c.y);
  };
  const key = async (keyCode, modifiers) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers: modifiers || [] });
    await sleep(50);
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers: modifiers || [] });
    await sleep(150);
  };
  /* 真實滑鼠點欄位＋Ctrl+A＋insertText（真實輸入路徑，觸發 input 事件） */
  const setField = async (sel, text) => {
    await clickSel(sel);
    await key('a', ['control']);
    await js(`document.execCommand('insertText',false,${JSON.stringify(text)})`);
    await sleep(200);
  };
  /* canvas 上非透明像素數（預覽真的畫出來） */
  const inkOf = sel => js(`(()=>{const cv=document.querySelector(${JSON.stringify(sel)});
    if(!cv||!cv.width)return -1;const d=cv.getContext('2d')
      .getImageData(0,0,cv.width,cv.height).data;let n=0;
    for(let i=3;i<d.length;i+=16)if(d[i]>0)n++;return n;})()`);
  const inkDialog = () => js(`(()=>{const cv=document.querySelector('#wm-preview');
    if(!cv)return -1;const d=cv.getContext('2d')
      .getImageData(0,0,cv.width,cv.height).data;let n=0;
    for(let i=0;i<d.length;i+=16)if(d[i]<200||d[i+1]<200||d[i+2]<200)n++;return n;})()`);

  await sleep(1600);
  await js(`(async()=>{const a=await window.api.readFilePath('/tmp/watermark-473-ui.pdf');
    await window.AppBridge.openDocument('WM.pdf',a.bytes,a.path,false);})()`);
  await sleep(900);
  check('文件開啟 5 頁', await js(`window.AppBridge.pages.length===5`));
  check('開啟時無未存星號', await js(`!document.querySelector('#docname').textContent.endsWith(' *')`));

  await clickSel('.tab[data-tab="organize"]');
  await sleep(300);
  await clickSel('[data-panel="organize"] [data-act="watermark"]');
  await sleep(400);
  check('對話框開啟且有預覽 canvas', await js(
    `!document.querySelector('#modal-back').hidden && !!document.querySelector('#wm-preview')`));
  const ink1 = await inkDialog();
  const hashDialog = () => js(`(()=>{const cv=document.querySelector('#wm-preview');
    const d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;
    let h=0;for(let i=0;i<d.length;i+=16)h=(h*31+d[i]+d[i+1]*3+d[i+2]*7)>>>0;return h;})()`);
  const hash1 = await hashDialog();
  check('對話框預覽已畫出浮水印', ink1 > 50, 'ink=' + ink1);
  check('對話框期間主畫面同步預覽', (await inkOf('#overlay')) > 50);
  check('預覽說明目前頁在範圍內', await js(
    `document.querySelector('#wm-preview-note').textContent.includes('即時預覽')`));

  await setField('#wm-rot', '0');
  const ink2 = await inkDialog();
  check('改角度預覽跟著變', ink2 > 50 && (await hashDialog()) !== hash1,
    ink1 + '->' + ink2);
  await setField('#wm-range', '2-3');
  check('範圍改到不含目前頁時說明提醒', await js(
    `document.querySelector('#wm-preview-note').textContent.includes('不在套用範圍')`));
  check('目前頁不在範圍時主畫面不畫預覽', (await inkOf('#overlay')) === 0);

  await clickSel('#modal-cancel');
  await sleep(300);
  check('取消後未設定浮水印', await js(`window.AppBridge.extras.watermark===null`));
  check('取消後主畫面無殘留預覽', (await inkOf('#overlay')) === 0);
  check('取消不標未存星號', await js(
    `!document.querySelector('#docname').textContent.endsWith(' *')`));

  /* 確定路徑：wang 參數（機密文件/54/45度）＋非連續範圍 1,3,5 */
  await clickSel('[data-panel="organize"] [data-act="watermark"]');
  await sleep(400);
  await setField('#wm-text', '機密文件');
  await setField('#wm-size', '54');
  await setField('#wm-rot', '45');
  await setField('#wm-range', '1,3,5');
  await clickSel('#modal-ok');
  await sleep(400);
  check('確定後設定寫入（頁清單 1,3,5）', await js(
    `JSON.stringify(window.AppBridge.extras.watermark.pages)==='[1,3,5]' &&
     window.AppBridge.extras.watermark.text==='機密文件'`));
  check('確定標未存星號（存檔內容會變）', await js(
    `document.querySelector('#docname').textContent.endsWith(' *')`));
  check('確定後第 1 頁即時預覽', (await inkOf('#overlay')) > 50);
  await js(`window.AppBridge.goPage(1)`); await sleep(600);
  check('第 2 頁不在範圍不畫預覽', (await inkOf('#overlay')) === 0);
  await js(`window.AppBridge.goPage(2)`); await sleep(600);
  check('第 3 頁在範圍畫預覽', (await inkOf('#overlay')) > 50);

  /* 雙頁模式：左頁第 2 頁不畫、右頁第 3 頁畫 */
  await js(`window.AppBridge.goPage(1)`); await sleep(500);
  await js(`window.AppBridge.setViewMode('two')`); await sleep(900);
  check('雙頁左頁（範圍外）不畫', (await inkOf('#overlay')) === 0);
  check('雙頁右頁（範圍內）即時預覽', (await inkOf('#overlay2')) > 50,
    'ink2=' + (await inkOf('#overlay2')));

  /* 連續捲動模式：逐頁 holder 預覽 */
  await js(`window.AppBridge.setViewMode('scroll')`); await sleep(1200);
  const scrollInk = idx => inkOf(`.scroll-page[data-idx="${idx}"] canvas.ann`);
  check('連續捲動第 1 頁預覽', (await scrollInk(0)) > 50, 'ink=' + (await scrollInk(0)));
  check('連續捲動第 2 頁不畫', (await scrollInk(1)) === 0, 'ink=' + (await scrollInk(1)));
  await js(`window.AppBridge.setViewMode('single')`); await sleep(800);

  /* 存檔重開底層驗證（buildOutput＝另存路徑） */
  const outB64 = await js(`(async()=>{const b=await window.AppBridge.buildOutput();
    let s='';const u=new Uint8Array(b);
    for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));
    return btoa(s);})()`);
  fs.writeFileSync('/tmp/watermark-473-out.pdf', Buffer.from(outB64, 'base64'));
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const rdoc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync('/tmp/watermark-473-out.pdf')),
    cMapUrl: path.join(ROOT, 'node_modules/pdfjs-dist/cmaps') + '/', cMapPacked: true }).promise;
  const texts = [];
  for (let i = 1; i <= rdoc.numPages; i++) {
    const tc = await (await rdoc.getPage(i)).getTextContent();
    texts.push(tc.items.map(it => it.str).join(' '));
  }
  check('存檔重開：第 1,3,5 頁有浮水印且各一份',
    [0, 2, 4].every(i => texts[i].split('機密文件').length - 1 === 1));
  check('存檔重開：第 2,4 頁無浮水印',
    [1, 3].every(i => !texts[i].includes('機密文件')));

  /* 清空文字移除 */
  await clickSel('[data-panel="organize"] [data-act="watermark"]');
  await sleep(400);
  check('重開對話框帶回範圍 1,3,5', await js(
    `document.querySelector('#wm-range').value==='1,3,5'`));
  /* 範圍無效不可靜默套用全部頁（Egg W 複驗阻擋項） */
  await setField('#wm-range', 'abc');
  check('範圍無效時明說沒有任何頁會套用', await js(
    `document.querySelector('#wm-preview-note').textContent.includes('套用範圍無效')`));
  check('範圍無效時主畫面不畫預覽', (await inkOf('#overlay')) === 0);
  await setField('#wm-range', '1,3,5');
  await clickSel('#wm-text');
  await key('a', ['control']);
  await key('Backspace');
  await sleep(200);
  check('清空文字預覽說明移除', await js(
    `document.querySelector('#wm-preview-note').textContent.includes('移除浮水印')`));
  await clickSel('#modal-ok');
  await sleep(400);
  check('移除後設定清空且畫面無預覽', await js(
    `window.AppBridge.extras.watermark===null`) && (await inkOf('#overlay')) === 0);

  const pass = results.filter(Boolean).length;
  console.log(`\nui-watermark-preview-473: ${pass}/${results.length} pass`);
  app.exit(pass === results.length ? 0 : 1);
}).catch(e => { console.error(e); app.exit(1); });
