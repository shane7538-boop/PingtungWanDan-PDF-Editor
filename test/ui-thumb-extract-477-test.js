/* #477 縮圖右鍵「擷取選取頁面開成新文件（N 頁）」：Electron 真實
   滑鼠/鍵盤（sendInputEvent）單選、Ctrl 多選（亂序點）、Shift 連選、
   右鍵未選頁、手打範圍另存保留、Ctrl+S 另存不覆寫原檔。
   只用自產測試 PDF。非 wang Windows 實機。
   執行：xvfb-run -a npx electron --no-sandbox test/ui-thumb-extract-477-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox'); app.disableHardwareAcceleration();
let store = { prefs: { uiLanguage: 'zh-Hant' } };
let savePdfCalls = [];
ipcMain.handle('read-file-path', async (_e, p) => fs.existsSync(p)
  ? { name: path.basename(p), path: p, bytes: new Uint8Array(fs.readFileSync(p)) } : null);
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
ipcMain.handle('pending-open', async () => null);
ipcMain.handle('app-version', async () => 'test');
ipcMain.handle('save-pdf', async (_e, bytes, name) => {
  savePdfCalls.push({ name, len: bytes && bytes.length }); return null; /* 使用者取消另存 */ });
for (const ch of ['save-file', 'clipboard-read', 'clipboard-write-text',
  'clipboard-write-image', 'rust-engine', 'llm-chat', 'llm-test', 'print-pdf',
  'check-update', 'open-files', 'open-pdf'])
  ipcMain.handle(ch, async () => null);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };

app.whenReady().then(async () => {
  const L = require('@cantoo/pdf-lib');
  const file = '/tmp/thumb-extract-477-a.pdf';
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  for (let i = 0; i < 6; i++) {
    const pg = doc.addPage([400 + i * 10, 500]); /* 寬度辨認頁序 */
    pg.drawText('PAGE-' + (i + 1), { x: 40, y: 440, size: 24, font });
  }
  /* 原 PDF 內嵌附件：擷取不帶附件，狀態必須明說（複驗修正） */
  await doc.attach(new TextEncoder().encode('hello-attachment'), 'note.txt',
    { mimeType: 'text/plain', description: 'test' });
  fs.writeFileSync(file, await doc.save());
  const hashBefore = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

  const win = new BrowserWindow({ width: 1400, height: 900, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'), contextIsolation: true, nodeIntegration: false } });
  const errs = []; win.webContents.on('console-message', (_e, lv, m) => { if (lv >= 3) errs.push(m); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  const js = s => win.webContents.executeJavaScript(s);
  const clickAt = async (x, y, button, modifiers) => {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
    await sleep(60);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(x), y: Math.round(y),
      button: button || 'left', clickCount: 1, modifiers: modifiers || [] });
    await sleep(80);
    win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(x), y: Math.round(y),
      button: button || 'left', clickCount: 1, modifiers: modifiers || [] });
    await sleep(350);
  };
  const thumbCenter = i => js(`(()=>{const t=document.querySelectorAll('.thumb')[${i}];
    t.scrollIntoView({block:'center'}); const r=t.getBoundingClientRect();
    return {x:r.left+r.width/2, y:r.top+30};})()`);
  const clickThumb = async (i, modifiers) => {
    const c = await thumbCenter(i); await sleep(120);
    const c2 = await thumbCenter(i);
    await clickAt(c2.x, c2.y, 'left', modifiers);
  };
  const rightClickThumb = async i => {
    const c = await thumbCenter(i); await sleep(120);
    const c2 = await thumbCenter(i);
    await clickAt(c2.x, c2.y, 'right');
    await sleep(200);
    return js(`Array.from(document.querySelectorAll('.ux-menu-item'))
      .map(e=>e.childNodes[0].textContent)`);
  };
  const clickMenu = async label => {
    const c = await js(`(()=>{const el=Array.from(document.querySelectorAll('.ux-menu-item'))
      .find(e=>e.childNodes[0].textContent===${JSON.stringify(label)});
      if(!el) return null; const r=el.getBoundingClientRect();
      return {x:r.left+r.width/2, y:r.top+r.height/2};})()`);
    if (!c) return false;
    await clickAt(c.x, c.y, 'left');
    await sleep(500);
    return true;
  };
  const backToFirstDoc = async () => {
    const c = await js(`(()=>{const t=document.querySelectorAll('#doctabs .doctab')[0];
      const r=t.getBoundingClientRect(); return {x:r.left+30, y:r.top+r.height/2};})()`);
    await clickAt(c.x, c.y, 'left');
    await js(`document.querySelectorAll('.side-pane').forEach(e=>e.classList.toggle('active',e.id==='side-thumbs'));
      window.AppBridge.buildThumbs();`);
    await sleep(500);
  };
  const state = () => js(`({docs:window.AppBridge.docs.length,
    active:window.AppBridge.activeDoc,
    name:window.AppBridge.docs[window.AppBridge.activeDoc].name,
    pages:window.AppBridge.pages.length,
    src:window.AppBridge.pages.map(p=>p.srcIndex),
    dirty:window.AppBridge.docDirty,
    srcPath:window.AppBridge.sources[0]?window.AppBridge.sources[0].path:'none',
    status:document.getElementById('status-msg').textContent,
    thumbs:document.querySelectorAll('.thumb').length})`);

  await sleep(1500);
  await js(`(async()=>{const a=await window.api.readFilePath(${JSON.stringify(file)});
    await window.AppBridge.openDocument('A.pdf',a.bytes,a.path,false);
    document.querySelectorAll('.side-pane').forEach(e=>e.classList.toggle('active',e.id==='side-thumbs'));
    window.AppBridge.buildThumbs();})()`);
  await sleep(700);
  /* 第2頁加註解、書籤（第2頁與第6頁），驗證跟著擷取走/重映射 */
  await js(`window.AppBridge.pages[1].anns.push({id:window.AppBridge.newId(),type:'text',
    x:50,y:400,yTop:420,w:200,h:24,size:16,color:'#c62828',text:'EXTRACT-NOTE'});
    window.AppBridge.setExtrasBookmarks([
      {title:'BM-PAGE2',page:1,depth:0},{title:'BM-PAGE6',page:5,depth:0}]);
    window.AppBridge.buildThumbs();`);
  await sleep(400);
  check('開啟6頁、6張縮圖', (await state()).thumbs === 6);

  /* 1) 單選：第3頁單點→右鍵→擷取開新文件（1 頁） */
  await clickThumb(2);
  let menu = await rightClickThumb(2);
  check('單選右鍵有擷取開新文件（1 頁）＋原另存',
    menu.includes('擷取選取頁面開成新文件（1 頁）') && menu.includes('擷取頁面…'),
    menu.join('|'));
  check('點選單擷取', await clickMenu('擷取選取頁面開成新文件（1 頁）'));
  let s = await state();
  check('新分頁1頁（原第3頁）、切過去、未存、來源無路徑',
    s.docs === 2 && s.active === 1 && s.pages === 1 && s.src[0] === 2 &&
    s.name === 'A-擷取頁面.pdf' && s.dirty && s.srcPath === null, JSON.stringify(s));
  check('原文件保留6頁', await js(`window.AppBridge.docs[0].pages.length===6`));
  check('有附件時狀態明說附件未一併擷取',
    s.status.includes('附件未一併擷取'), s.status);

  /* 2) Ctrl 多選亂序點 5,2,4 頁→右鍵選取中頁→依原頁序 2,4,5 */
  await backToFirstDoc();
  await clickThumb(4, ['control']);
  await clickThumb(1, ['control']);
  await clickThumb(3, ['control']);
  check('Ctrl多選3頁', await js(`window.__thumbSel.size===3`),
    await js(`[...window.__thumbSel].join(',')`));
  menu = await rightClickThumb(3);
  check('多選右鍵標籤（3 頁）', menu.includes('擷取選取頁面開成新文件（3 頁）'),
    menu.filter(x => x.includes('擷取')).join('|'));
  check('點選單擷取3頁', await clickMenu('擷取選取頁面開成新文件（3 頁）'));
  s = await state();
  check('新文件3頁依原頁序[1,3,4]、同名自動編號',
    s.pages === 3 && JSON.stringify(s.src) === '[1,3,4]' &&
    s.name === 'A-擷取頁面 (2).pdf', JSON.stringify(s));
  const annState = await js(`({ann:window.AppBridge.pages[0].anns.map(a=>a.text),
    bm:window.AppBridge.extras.bookmarks.map(b=>b.title+'@'+b.page)})`);
  check('註解跟著過去、書籤只帶選取頁並重映射',
    annState.ann.includes('EXTRACT-NOTE') &&
    JSON.stringify(annState.bm) === '["BM-PAGE2@0"]', JSON.stringify(annState));
  /* 擷取註解是副本：改它不影響原文件 */
  await js(`window.AppBridge.pages[0].anns[0].text='CHANGED-IN-EXTRACT'`);
  check('擷取註解與原文件互不影響',
    await js(`window.AppBridge.docs[0].pages[1].anns[0].text==='EXTRACT-NOTE'`));

  /* 存檔輸出底層驗證：3頁、寬度依原頁序 410/430/440 */
  await js(`(async()=>{window.__out=await window.AppBridge.buildOutput();})()`);
  await sleep(300);
  const outDoc = await L.PDFDocument.load(Buffer.from(await js(`Array.from(window.__out)`)));
  const widths = outDoc.getPages().map(p => Math.round(p.getWidth()));
  check('存檔輸出3頁寬度[410,430,440]',
    outDoc.getPageCount() === 3 && JSON.stringify(widths) === '[410,430,440]',
    widths.join(','));

  /* Ctrl+S：走另存對話框（save-pdf），不覆寫原檔 */
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 's', modifiers: ['control'] });
  await sleep(80);
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 's', modifiers: ['control'] });
  await sleep(1200);
  const hashAfter = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  check('Ctrl+S走另存且原檔未被覆寫',
    savePdfCalls.length === 1 && hashAfter === hashBefore,
    JSON.stringify(savePdfCalls));

  /* 3) Shift 連選：第2頁單點錨點→Shift點第4頁＝2-4頁 */
  await backToFirstDoc();
  await clickThumb(1);
  await clickThumb(3, ['shift']);
  check('Shift連選3頁', await js(
    `window.__thumbSel.size===3 && [1,2,3].every(i=>window.__thumbSel.has(i))`),
    await js(`[...window.__thumbSel].join(',')`));
  menu = await rightClickThumb(2);
  check('Shift連選右鍵標籤（3 頁）', menu.includes('擷取選取頁面開成新文件（3 頁）'));
  await clickMenu('擷取選取頁面開成新文件（3 頁）');
  s = await state();
  check('Shift擷取新文件頁序[1,2,3]',
    s.pages === 3 && JSON.stringify(s.src) === '[1,2,3]', JSON.stringify(s));

  /* 4) 多選中右鍵未選頁＝只該頁（與複製/刪除一致） */
  await backToFirstDoc();
  await clickThumb(0, ['control']);
  await clickThumb(1, ['control']);
  menu = await rightClickThumb(5);
  check('右鍵未選頁標籤（1 頁）', menu.includes('擷取選取頁面開成新文件（1 頁）'),
    menu.filter(x => x.includes('擷取')).join('|'));
  await clickMenu('擷取選取頁面開成新文件（1 頁）');
  s = await state();
  check('只擷取右鍵那頁[5]', s.pages === 1 && s.src[0] === 5, JSON.stringify(s));

  /* 5) 原手打範圍另存保留：右鍵「擷取頁面…」跳範圍對話框，取消 */
  await backToFirstDoc();
  menu = await rightClickThumb(0);
  check('原擷取頁面…仍在選單', menu.includes('擷取頁面…'));
  await clickMenu('擷取頁面…');
  await sleep(400);
  const modal = await js(`({hidden:document.getElementById('modal-back').hidden,
    range:(document.getElementById('range-input')||{}).value})`);
  check('手打範圍對話框出現（預設1-6）', !modal.hidden && modal.range === '1-6',
    JSON.stringify(modal));
  const cancel = await js(`(()=>{const r=document.getElementById('modal-cancel')
    .getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  await clickAt(cancel.x, cancel.y, 'left');
  await sleep(300);
  check('取消後仍在原文件6頁', (await state()).pages === 6 &&
    (await state()).active === 0);

  /* 6) 英/俄介面實操作：選單、檔名後綴、附件提醒都跟著語言
     （複驗修正：分頁名不在 i18n 範圍，後綴須依語言產生） */
  await js(`window.AppBridge.store.prefs.uiLanguage='en';
    window.I18n.apply(window.AppBridge.store.prefs);`);
  await sleep(500);
  await clickThumb(1);
  menu = await rightClickThumb(1);
  check('en選單英文標籤',
    menu.includes('Extract selected pages into a new document (1 page(s))'),
    menu.filter(x => x.includes('xtract')).join('|'));
  await clickMenu('Extract selected pages into a new document (1 page(s))');
  s = await state();
  check('en檔名英文後綴、狀態明說附件未擷取',
    s.name === 'A-Extracted pages.pdf' && !/[一-鿿]/.test(s.status) &&
    /attachments were not extracted/.test(s.status),
    s.name + ' | ' + s.status);
  await backToFirstDoc();
  await js(`window.AppBridge.store.prefs.uiLanguage='ru';
    window.I18n.apply(window.AppBridge.store.prefs);`);
  await sleep(500);
  await clickThumb(2);
  menu = await rightClickThumb(2);
  check('ru選單俄文標籤',
    menu.includes('Извлечь выбранные страницы в новый документ (1 стр.)'),
    menu.filter(x => x.includes('звлеч')).join('|'));
  await clickMenu('Извлечь выбранные страницы в новый документ (1 стр.)');
  s = await state();
  check('ru檔名俄文後綴、狀態明說附件未擷取',
    s.name === 'A-Извлечённые страницы.pdf' && !/[一-鿿]/.test(s.status) &&
    /вложения не были извлечены/.test(s.status),
    s.name + ' | ' + s.status);

  check('原檔全程未被改寫',
    crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === hashBefore);
  check('無主控台錯誤', errs.length === 0, errs.join(' | ').slice(0, 300));

  const pass = results.filter(Boolean).length;
  console.log(pass + '/' + results.length + ' PASS');
  app.exit(pass === results.length ? 0 : 1);
}).catch(e => { console.error(e); app.exit(1); });
