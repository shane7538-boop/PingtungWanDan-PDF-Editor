/* 轉換遺失清單 UI 實測：真實滑鼠切轉換頁籤、點 DWG/DXF 轉 PDF，
   完成視窗逐項列出跳過/近似/正規化，可複製清單。
   執行：xvfb-run -a npx electron --no-sandbox test/ui-cad-conversion-loss-test.js
   截圖：CAD_LOSS_SCREENSHOT=/path/out.png 時擷取完成視窗。 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
let store = { prefs: { uiLanguage: 'zh-Hant' } }, saved = null;
const DXF = ['0','SECTION','2','HEADER','9','$INSUNITS','70','0','0','ENDSEC',
  '0','SECTION','2','BLOCKS',
  '0','BLOCK','8','0','2','CHAIR','70','0','10','0','20','0',
  '0','LINE','8','0','10','0','20','0','11','5','21','5','0','ENDBLK','0','ENDSEC',
  '0','SECTION','2','ENTITIES',
  '0','INSERT','8','A-FURN','2','CHAIR','10','10','20','10',
  '0','INSERT','8','A-FURN','2','CHAIR','10','20','20','10',
  '0','HATCH','8','A-HATCH','10','0','20','0',
  '0','SPLINE','8','A-CURVE','70','8',
  '0','LINE','8','A-WALL','6','DASHED','62','1','370','50','10','0','20','0','11','100','21','0',
  '0','LINE','8','A-WALL','10','0','20','60','11','100','21','60',
  '0','ARC','8','MECH','10','50','20','30','40','20','50','0','51','180',
  '0','CIRCLE','8','MECH','10','50','20','30','40','10',
  '0','MTEXT','8','ANNO','10','5','20','55','40','4','1','{\\fSimSun;客廳}',
  '0','POINT','8','SURVEY','10','1','20','1',
  '0','ENDSEC','0','EOF',''].join('\n');
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
ipcMain.handle('open-files', async () => [{ name: 'floorplan.dxf',
  bytes: new Uint8Array(Buffer.from(DXF, 'utf8')), path: '/tmp/floorplan.dxf' }]);
ipcMain.handle('cad-status', async () => ({ hasAutoCad: false, hasOda: false, engine: 'builtin' }));
ipcMain.handle('cad-dwg-to-pdf', async () => ({ engine: 'builtin', dxfText: DXF,
  title: 'floorplan', note: '內建 DXF 渲染。' }));
ipcMain.handle('cad-dxf-to-dwg', async () => ({ engine: 'builtin', ext: 'dxf', note: '' }));
ipcMain.handle('save-file', async (_e, bytes, name) => {
  saved = { name, size: bytes.length };
  return '/tmp/' + name;
});
for (const ch of ['open-pdf','open-external','save-pdf','choose-folder','open-folder',
  'encrypt-pdf','sign-pdf','office-to-pdf','scanner-list','scanner-scan','verify-signatures',
  'tsa-request','pending-open','app-version','read-file-path','open-image','save-overwrite',
  'save-to-folder','email-document','url-to-pdf','html-to-pdf','ocr-start','ocr-recognize',
  'ocr-cancel','check-update','open-app-folder','watch-folder-start','watch-folder-stop',
  'rust-engine','llm-chat','llm-test','model-search','model-files','model-download',
  'model-cancel','model-list','model-start','model-stop','model-status',
  'model-runtime-install','list-printers','print-html','print-pdf','decrypt-pdf'])
  ipcMain.handle(ch, async () => null);
ipcMain.handle('clipboard-read', async () => ({ hasImage: false, imageDataUrl: null, text: '' }));
ipcMain.handle('clipboard-write-text', async () => true);
ipcMain.handle('clipboard-write-image', async () => true);
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1600, height: 972, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'), contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) errors.push(msg); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await sleep(3000);
  const js = s => win.webContents.executeJavaScript(s);
  const clickAt = async (sel) => {
    const r = await js(`(()=>{const b=document.querySelector(${JSON.stringify(sel)});
      if(!b) return null; b.scrollIntoView({block:'nearest',inline:'center'});
      const q=b.getBoundingClientRect();
      return {x:q.left+q.width/2,y:q.top+q.height/2,w:q.width,h:q.height}})()`);
    if (!r || !r.w) return false;
    win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(r.x), y: Math.round(r.y), button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(r.x), y: Math.round(r.y), button: 'left', clickCount: 1 });
    await sleep(900);
    return true;
  };
  await js(`window.I18n && window.I18n.apply({ uiLanguage: 'zh-Hant' })`);
  await sleep(600);
  ok(await clickAt('.tab[data-tab="convert"]'), '真實滑鼠切轉換頁籤');
  const panelActive = await js(`!!document.querySelector('[data-panel="convert"].active')`);
  if (!panelActive) await clickAt('.tab[data-tab="convert"]');
  ok(await clickAt('[data-panel="convert"] [data-act="cadToPdf"]'), '真實滑鼠點 DWG/DXF 轉 PDF');
  await sleep(3000);
  ok(saved && saved.name === 'floorplan.pdf' && saved.size > 1000,
    'PDF 已存出：' + JSON.stringify(saved));
  const modal = await js(`(()=>{const m=document.querySelector('#modal-back:not([hidden])');
    return m?m.innerText.replace(/\\s+/g,' '):''})()`);
  ok(modal.includes('轉換遺失清單'), '完成視窗有遺失清單：' + modal.slice(0, 200));
  ok(modal.includes('已跳過') && modal.includes('INSERT') && modal.includes('×2'),
    'INSERT 跳過逐項列出含計數');
  ok(modal.includes('HATCH') && modal.includes('SPLINE'), 'HATCH/SPLINE 跳過列出');
  ok(modal.includes('已近似') && modal.includes('線型、顏色或線寬未保留'),
    '近似項目列出');
  ok(modal.includes('已正規化') && modal.includes('圖面已等比縮放置中'),
    '正規化項目列出');
  ok(modal.includes('複製清單'), '有複製清單按鈕');
  const rows = await js(`document.querySelectorAll('.conversion-loss-row').length`);
  ok(rows >= 6, '清單列數 ' + rows);
  if (process.env.CAD_LOSS_SCREENSHOT) {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(process.env.CAD_LOSS_SCREENSHOT, img.toPNG());
    console.log('  screenshot', process.env.CAD_LOSS_SCREENSHOT);
  }
  ok(errors.length === 0, 'console error 0' + (errors[0] ? ' ' + errors[0] : ''));
  console.log(`ui-cad-conversion-loss-test: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
});
