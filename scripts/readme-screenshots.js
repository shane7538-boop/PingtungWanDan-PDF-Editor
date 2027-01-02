/* README 公開介面截圖（自製範例 PDF，無私人資料）：
   xvfb-run -a npx electron --no-sandbox scripts/readme-screenshots.js
   輸出 docs/screenshots/ 共 10 張，逐張目視檢查後才提交。 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const L = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
const FIXTURE = '/tmp/pwd-readme-demo.pdf';
async function makeFixture() {
  const doc = await L.PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf')), { subset: true });
  const chapters = [
    ['範例文件', '這是一份自製的範例 PDF，用來展示編輯、註解與頁面組織功能。'],
    ['文字編輯', '點選文字即可原地編輯，背景與邊框可在工具列直接調整。'],
    ['註解標記', '螢光、便箋、圖章、標註與測量工具都在註解分頁。'],
    ['頁面組織', '合併、分割、擷取、旋轉與裁切頁面，縮圖可拖曳排序。'],
    ['轉換與保護', '匯出 Office 文件、OCR 辨識、加密與數位簽章。'],
    ['本機 AI', '離線模型可總結、翻譯與對話，文件不需離開這台電腦。'],
  ];
  chapters.forEach(([title, intro], p) => {
    const page = doc.addPage([595, 842]);
    page.drawRectangle({ x: 0, y: 742, width: 595, height: 100, color: L.rgb(0.08, 0.35, 0.65) });
    page.drawText(title, { x: 48, y: 782, size: 27, font, color: L.rgb(1, 1, 1) });
    page.drawText('第 ' + (p + 1) + ' 章 · PWD-Editor 範例', { x: 48, y: 754, size: 13, font, color: L.rgb(0.85, 0.92, 1) });
    page.drawText(intro, { x: 48, y: 700, size: 15, font, color: L.rgb(0.15, 0.15, 0.15) });
    const lines = [
      '操作方式對齊常見商業 PDF 編輯器的使用習慣，',
      '所有屬性隨選即時生效，不用再按套用。',
      '',
      '1. 開啟文件後，可在左側縮圖與書籤之間切換。',
      '2. 選取文字可以複製、翻譯或加上螢光標記。',
      '3. 編輯完成後存檔，舊文字會真正移除。',
      '',
      '提示：右鍵選單可以開啟每個物件的屬性，',
      'AI 面板可以總結本頁重點或翻譯選取文字。',
    ];
    lines.forEach((t, i) => { if (t) page.drawText(t, { x: 48, y: 655 - i * 30, size: 14, font, color: L.rgb(0.2, 0.2, 0.2) }); });
    // 簡單表格示意
    const ty = 300;
    page.drawRectangle({ x: 48, y: ty, width: 499, height: 96, color: L.rgb(0.93, 0.96, 1), borderColor: L.rgb(0.08, 0.35, 0.65), borderWidth: 1.2 });
    page.drawLine({ start: { x: 48, y: ty + 64 }, end: { x: 547, y: ty + 64 }, thickness: 1, color: L.rgb(0.08, 0.35, 0.65) });
    page.drawLine({ start: { x: 48, y: ty + 32 }, end: { x: 547, y: ty + 32 }, thickness: 1, color: L.rgb(0.08, 0.35, 0.65) });
    page.drawLine({ start: { x: 297, y: ty }, end: { x: 297, y: ty + 96 }, thickness: 1, color: L.rgb(0.08, 0.35, 0.65) });
    [['項目', '說明'], ['介面語言', '繁體中文／英文／俄文'], ['運行方式', '離線、免登入、免安裝']].forEach((row, r) => {
      page.drawText(row[0], { x: 64, y: ty + 72 - r * 32, size: 13, font, color: L.rgb(0.1, 0.25, 0.45) });
      page.drawText(row[1], { x: 313, y: ty + 72 - r * 32, size: 13, font, color: L.rgb(0.15, 0.15, 0.15) });
    });
    page.drawText('— ' + (p + 1) + ' —', { x: 282, y: 36, size: 11, font, color: L.rgb(0.5, 0.5, 0.5) });
  });
  fs.writeFileSync(FIXTURE, await doc.save());
}
let store = { prefs: { uiLanguage: 'zh-Hant' } };
ipcMain.handle('read-file-path', async (_e, p) => fs.existsSync(p)
  ? { name: '範例文件.pdf', path: p, bytes: new Uint8Array(fs.readFileSync(p)) } : null);
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
ipcMain.handle('clipboard-write-text', async () => true);
ipcMain.handle('clipboard-write-image', async () => true);
ipcMain.handle('clipboard-read', async () => ({ hasImage: false, imageDataUrl: null, text: '' }));
ipcMain.handle('pending-open', async () => null);
ipcMain.handle('app-version', async () => '12.10.49');
ipcMain.handle('save-file', async (_e, b, n) => '/tmp/' + n);
ipcMain.handle('save-pdf', async (_e, b, n) => '/tmp/' + n);
ipcMain.handle('list-printers', async () => [
  { name: '範例印表機', displayName: '範例印表機', isDefault: true, status: 0 }]);
ipcMain.handle('print-html', async () => true);
ipcMain.handle('print-pdf', async () => true);
ipcMain.handle('rust-engine', async () => null);
ipcMain.handle('llm-chat', async () => ({ text: '本頁重點：這是自製範例文件，展示編輯、註解、頁面組織與本機 AI 功能。', backend: 'llama' }));
ipcMain.handle('model-list', async () => ({ dir: 'models', recommended: [], models: [] }));
ipcMain.handle('model-status', async () => ({ running: false, model: '', backend: 'llama-server', dir: 'models' }));
ipcMain.handle('llm-test', async () => ({ ok: true }));
for (const ch of ['open-pdf', 'open-files', 'open-external', 'encrypt-pdf', 'sign-pdf', 'office-to-pdf',
  'scanner-list', 'scanner-scan', 'verify-signatures', 'tsa-request', 'open-app-folder',
  'watch-folder-start', 'watch-folder-stop', 'check-update', 'choose-folder',
  'save-to-folder', 'save-overwrite', 'ocr-start', 'ocr-cancel', 'ocr-recognize', 'url-to-pdf',
  'html-to-pdf', 'decrypt-pdf', 'open-image', 'email-document', 'web-search',
  'model-search', 'model-files', 'model-download', 'model-cancel', 'model-start',
  'model-stop', 'model-delete', 'model-runtime-install', 'translate-online'])
  ipcMain.handle(ch, async () => null);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await makeFixture();
  const win = new BrowserWindow({ width: 1600, height: 1000, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'), contextIsolation: true, nodeIntegration: false } });
  const wc = win.webContents;
  const js = s => wc.executeJavaScript(s, true);
  async function waitFor(expr, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 15000)) {
      try { if (await js(expr)) return true; } catch (e) {}
      await sleep(100);
    }
    return false;
  }
  async function shot(name) {
    await sleep(800);
    const img = await wc.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    console.log('saved', name, JSON.stringify(img.getSize()));
  }
  const tab = t => js(`document.querySelector('.tab[data-tab="${t}"]').click()`);
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  if (!await waitFor('!!window.AppBridge')) throw new Error('app not loaded');
  await sleep(800);
  await js(`window.__o=(async()=>{const f=await window.api.readFilePath(${JSON.stringify(FIXTURE)});
    await window.AppBridge.openDocument(f.name,f.bytes,f.path,false);})()`);
  if (!await waitFor('window.AppBridge.pages.length===6', 20000)) throw new Error('open failed');
  await sleep(1500);
  // 範例書籤與註解（自產內容）
  await js(`window.AppBridge.setExtrasBookmarks([
    {title:'範例文件',page:0,depth:0},{title:'文字編輯',page:1,depth:0},
    {title:'註解標記',page:2,depth:0},{title:'頁面組織',page:3,depth:0},
    {title:'轉換與保護',page:4,depth:0},{title:'本機 AI',page:5,depth:0}]);
    window.AppBridge.addAnnNoHistory({type:'text',x:340,y:560,yTop:592,w:190,h:30,size:15,color:'#c62828',text:'範例註解'},0);
    window.AppBridge.renderOutline && window.AppBridge.renderOutline();
    window.AppBridge.fitP && window.AppBridge.fitP(); window.AppBridge.selectedId=null; document.querySelector('#props-close')?.click();`);
  await sleep(600);
  // 1 主介面
  await tab('home'); await js(`window.AppBridge.showSide('thumbs')`);
  await shot('main.png');
  // 2 註解
  await tab('comment');
  await shot('annotate.png');
  // 3 書籤
  await tab('bookmarks'); await js(`window.AppBridge.showSide('outline')`);
  await shot('bookmarks.png');
  // 4 AI
  await tab('ai');
  await shot('ai.png');
  // 5 頁面組織
  await tab('organize'); await js(`window.AppBridge.showSide('thumbs')`);
  await shot('organize.png');
  // 6 轉換
  await tab('convert');
  await shot('convert.png');
  // 7 保護
  await tab('protect');
  await shot('protect.png');
  // 8 偏好設定
  await js(`void window.AppBridge.actions.prefs()`);
  await waitFor(`!document.querySelector('#modal-back').hidden`);
  await shot('preferences.png');
  await js(`document.querySelector('#modal-back .modal-close, #modal-back [data-close]')?.click();
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));`);
  await sleep(500);
  // 9 列印
  await js(`void window.AppBridge.actions.print()`);
  await waitFor(`!document.querySelector('#modal-back').hidden`, 8000);
  await shot('print.png');
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));`);
  await sleep(500);
  // 10 英文介面
  await js(`window.I18n.apply({uiLanguage:'en'})`);
  await sleep(800);
  await tab('home');
  await shot('english.png');
  console.log('done');
  app.quit();
}).catch(e => { console.error(e); app.exit(1); });
