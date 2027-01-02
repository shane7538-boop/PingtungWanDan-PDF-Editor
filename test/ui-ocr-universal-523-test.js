/* #523 萬用 OCR UI 真實輸入測試：模式卡片/語言切換/開始辨識/
   Rich TextBox 低信心黃底/點字定位/編輯寫回/字級。
   OCR IPC 以固定詞座標回應（引擎正確率由 ocr-universal-523-test 與
   自產圖集實測覆蓋）。OCR523_SCREENSHOT=1 另存截圖到 /tmp。
   xvfb-run -a npx electron --no-sandbox test/ui-ocr-universal-523-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox'); app.disableHardwareAcceleration();
let store = { prefs: { uiLanguage: 'zh-Hant' } };
let lastParams = null, lastLang = null, clipboard = '';
ipcMain.handle('read-file-path', async (_e, p) => fs.existsSync(p)
  ? { name: path.basename(p), path: p, bytes: new Uint8Array(fs.readFileSync(p)) } : null);
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
ipcMain.handle('pending-open', async () => null);
ipcMain.handle('app-version', async () => 'test');
ipcMain.handle('clipboard-write-text', async (_e, t) => { clipboard = t; return true; });
ipcMain.handle('ocr-start', async (_e, lang) => { lastLang = lang; return true; });
ipcMain.handle('ocr-cancel', async () => true);
ipcMain.handle('ocr-recognize', async (_e, _img, params) => {
  lastParams = params;
  return { text: '(4) 3.6 : 5.2\n(5) 18.2 : 0.91', engine: 'mock', words: [
    { text: '(4)', confidence: 96, bbox: { x0: 200, y0: 200, x1: 320, y1: 280 } },
    { text: '3.6', confidence: 95, bbox: { x0: 340, y0: 200, x1: 470, y1: 280 } },
    { text: ':', confidence: 90, bbox: { x0: 490, y0: 200, x1: 530, y1: 280 } },
    { text: '5.2', confidence: 31, bbox: { x0: 550, y0: 200, x1: 680, y1: 280 } },
    { text: '(5)', confidence: 96, bbox: { x0: 200, y0: 360, x1: 320, y1: 440 } },
    { text: '18.2', confidence: 94, bbox: { x0: 340, y0: 360, x1: 520, y1: 440 } },
    { text: ':', confidence: 90, bbox: { x0: 540, y0: 360, x1: 580, y1: 440 } },
    { text: '0.91', confidence: 93, bbox: { x0: 600, y0: 360, x1: 780, y1: 440 } }
  ] };
});
for (const ch of ['save-file', 'save-pdf', 'clipboard-read', 'clipboard-write-image',
  'rust-engine', 'llm-chat', 'llm-test', 'print-pdf', 'check-update', 'open-files', 'open-pdf'])
  ipcMain.handle(ch, async () => null);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (n, ok, d) => { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };

app.whenReady().then(async () => {
  const L = require('@cantoo/pdf-lib');
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const pg = doc.addPage([595, 842]);
  pg.drawText('(4) 3.6 : 5.2', { x: 50, y: 780, size: 20, font });
  fs.writeFileSync('/tmp/ocr-523-ui.pdf', await doc.save());

  const shot = process.env.OCR523_SCREENSHOT === '1';
  const win = new BrowserWindow({ width: shot ? 1920 : 1500, height: shot ? 1080 : 1000,
    show: true, webPreferences: { preload: path.join(ROOT, 'src/preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) errors.push(msg); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  const js = s => win.webContents.executeJavaScript(s);
  const wc = win.webContents;
  const mouse = (type, x, y) => wc.sendInputEvent(
    { type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  const clickAt = async (x, y) => {
    mouse('mouseMove', x, y); mouse('mouseDown', x, y);
    await sleep(60); mouse('mouseUp', x, y); await sleep(260);
  };
  const centerOf = sel => js(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});
    if(!el)return null;const r=el.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  const clickSel = async sel => {
    const c = await centerOf(sel);
    if (!c) { check('找到元素 ' + sel, false); return; }
    await clickAt(c.x, c.y);
  };
  const snap = async name => {
    if (!shot) return;
    const img = await wc.capturePage();
    fs.writeFileSync('/tmp/' + name, img.toPNG());
  };

  await sleep(1600);
  await js(`(async()=>{const a=await window.api.readFilePath('/tmp/ocr-523-ui.pdf');
    await window.AppBridge.openDocument('OCR523.pdf',a.bytes,a.path,false);})()`);
  await sleep(900);
  check('文件開啟', await js(`window.AppBridge.pages.length===1`));

  /* 真實滑鼠：轉換分頁 -> OCR */
  await clickSel('.tab[data-tab="convert"]');
  await sleep(300);
  await clickSel('[data-act="ocr"]');
  await sleep(500);
  check('模式選擇對話框開啟', await js(
    `!document.querySelector('#modal-back').hidden &&
     document.querySelectorAll('[data-ocr-mode]').length===6`));
  check('語言切換列存在', await js(
    `document.querySelectorAll('[data-ocr-lang]').length===7`));
  await snap('ocr523-1-mode.png');

  await clickSel('[data-ocr-mode="math"]');
  check('數學模式卡片選取', await js(
    `document.querySelector('[data-ocr-mode="math"]').classList.contains('active')`));
  check('數學模式自動勾格線移除', await js(`document.querySelector('#ocr-grid').checked`));
  await clickSel('[data-ocr-lang="digits"]');
  check('純數字語言選取', await js(
    `document.querySelector('[data-ocr-lang="digits"]').classList.contains('active')`));

  await clickSel('#modal-ok');
  for (let i = 0; i < 40; i++) {
    if (await js(`document.querySelector('#ocr-rich').textContent.includes('3.6')`)) break;
    await sleep(300);
  }
  check('辨識完成 Rich TextBox 有字', await js(
    `document.querySelector('#ocr-rich').textContent.includes('3.6')`));
  check('數字白名單傳到引擎', !!(lastParams && lastParams.whitelist &&
    lastParams.whitelist.includes('0123456789')), JSON.stringify(lastParams));
  check('引擎語言 eng', lastLang === 'eng', String(lastLang));
  check('低信心字黃底標示', await js(
    `document.querySelectorAll('#ocr-rich .ocr-word.low').length===1`));
  await snap('ocr523-2-rich.png');

  /* 點低信心字定位原圖 */
  await clickSel('#ocr-rich .ocr-word.low');
  await sleep(400);
  check('點字定位框出現', await js(
    `document.querySelectorAll('#search-layer .search-box').length>=1`));

  /* 字級放大 */
  const sizeBefore = await js(`parseFloat(getComputedStyle(document.querySelector('#ocr-rich')).fontSize)`);
  await clickSel('#btn-ocr-font-up');
  const sizeAfter = await js(`parseFloat(getComputedStyle(document.querySelector('#ocr-rich')).fontSize)`);
  check('字級可調', sizeAfter > sizeBefore, sizeBefore + '->' + sizeAfter);

  /* 編輯校正寫回 */
  await clickSel('#ocr-rich');
  await js(`(()=>{const r=document.querySelector('#ocr-rich');
    r.innerText=(r.innerText||r.textContent).replace('5.2','5.25');})()`);
  await clickSel('#btn-ocr-apply');
  await sleep(300);
  check('校正寫回文字層資料', await js(
    `window.AppBridge.extras.ocrText[0].includes('5.25') &&
     window.AppBridge.pages[0].ocrWords.some(w=>w.text==='5.25')`));

  await clickSel('#btn-ocr-copy');
  await sleep(200);
  check('複製全部', clipboard.includes('5.25'), clipboard.slice(0, 40));
  check('無 console error', errors.length === 0, errors.join(' | ').slice(0, 200));

  const passed = results.filter(Boolean).length;
  console.log(`ui-ocr-universal-523-test: ${passed}/${results.length} passed`);
  app.exit(passed === results.length ? 0 : 1);
});
