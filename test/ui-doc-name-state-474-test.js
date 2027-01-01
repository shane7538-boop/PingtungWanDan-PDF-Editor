/* #474 檔名與狀態同步（真實滑鼠/鍵盤）：
   1) 目前文件 PWD-test-save.pdf（內嵌標題「空白文件」）轉 Word/Excel
      預設檔名須跟目前檔名，不得用舊標題或多加「-編輯後」；
      空白文件另存為 PWD-test-save.pdf 後，頁籤/標題/轉檔名一起更新。
   2) 插入空白頁 4→5、刪除頁、拖頁重排後標題頁數同步。
   3) 貼上後 Ctrl+Z 復原回已存狀態，dirty 星號清除；Ctrl+Y 重做星號回來；
      存檔後再編輯、復原回存檔點星號清除。
   4) 多文件分頁切換不串名/頁數/星號。
   執行：xvfb-run -a npx electron --no-sandbox test/ui-doc-name-state-474-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
let store = { prefs: { uiLanguage: 'zh-Hant' } };
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => {
  store = Object.assign({}, store, d); return store;
});
ipcMain.handle('read-font', async () =>
  new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => {
  const f = path.join(ROOT, 'assets/sRGB.icc');
  return fs.existsSync(f) ? new Uint8Array(fs.readFileSync(f)) : new Uint8Array(0);
});
const savedNames = [];
let nextSavePath = null;
for (const ch of ['open-pdf', 'open-files', 'open-external', 'choose-folder',
  'clipboard-read', 'clipboard-write-text', 'clipboard-write-image',
  'encrypt-pdf', 'sign-pdf', 'office-to-pdf', 'scanner-list', 'scanner-scan',
  'verify-signatures', 'tsa-request', 'pending-open', 'app-version', 'read-file-path',
  'open-image', 'save-to-folder', 'email-document', 'url-to-pdf',
  'html-to-pdf', 'ocr-start', 'ocr-recognize', 'ocr-cancel', 'check-update',
  'open-app-folder', 'watch-folder-start', 'watch-folder-stop', 'rust-engine',
  'llm-chat', 'llm-test', 'model-search', 'model-files', 'model-download',
  'model-cancel', 'model-list', 'model-start', 'model-stop', 'model-status',
  'model-runtime-install', 'list-printers', 'print-html', 'print-pdf',
  'model-delete', 'hw-specs', 'gpu-list', 'window-control'])
  ipcMain.handle(ch, async () =>
    (ch === 'list-printers' || ch === 'model-list' ? [] : null));
ipcMain.handle('save-pdf', async (_e, _bytes, defaultName) => {
  savedNames.push({ ch: 'save-pdf', defaultName });
  const p = nextSavePath; nextSavePath = null;
  return p || ('/tmp/' + defaultName);
});
ipcMain.handle('save-file', async (_e, _bytes, defaultName) => {
  savedNames.push({ ch: 'save-file', defaultName });
  return '/tmp/' + defaultName;
});
const overwritePaths = [];
ipcMain.handle('save-overwrite', async (_e, filePath) => {
  overwritePaths.push(filePath);
  return { path: filePath, backup: null };
});
let pass = 0, fail = 0;
const ok = (c, n, d) => {
  if (c) { pass++; console.log('  ok', n, d || ''); }
  else { fail++; console.log('  FAIL', n, d || ''); }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
setTimeout(() => {
  console.log(`doc-name-state-474: ${pass} pass, ${fail + 1} fail (timeout)`);
  app.exit(2);
}, 150000).unref();

app.whenReady().then(async () => {
  const errors = [];
  try {
    const win = new BrowserWindow({ width: 1600, height: 1000, show: true,
      webPreferences: { preload: path.join(ROOT, 'src/preload.js'),
        contextIsolation: true } });
    win.webContents.on('console-message', (_e, level, msg) => {
      if (level >= 3) errors.push(msg);
    });
    await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
    await sleep(1500);
    const js = s => win.webContents.executeJavaScript(s, true);
    const clickPt = async (pt) => {
      win.webContents.sendInputEvent({ type: 'mouseMove', x: pt.x, y: pt.y });
      win.webContents.sendInputEvent({ type: 'mouseDown', x: pt.x, y: pt.y,
        button: 'left', clickCount: 1 });
      await sleep(160);
      win.webContents.sendInputEvent({ type: 'mouseUp', x: pt.x, y: pt.y,
        button: 'left', clickCount: 1 });
      await sleep(650);
    };
    const clickSel = async (sel) => {
      const pt = await js(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});
        if(!el)return null;const r=el.getBoundingClientRect();
        return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),
          w:r.width,h:r.height}})()`);
      if (!pt || !pt.w) return false;
      await clickPt(pt);
      return true;
    };
    /* 點 ribbon 按鈕：先點它所在面板的頁籤讓按鈕真的可見，再真實滑鼠點 */
    const clickAct = async (act) => {
      const panel = await js(`(()=>{const el=document.querySelector(
        '[data-act="${act}"]');const p=el&&el.closest('.panel');
        return p?p.dataset.panel:null})()`);
      if (panel) { await clickSel(`.tab[data-tab="${panel}"]`); await sleep(350); }
      return clickSel(`[data-act="${act}"]`);
    };
    const key = async (keyCode, modifiers) => {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode,
        modifiers: modifiers || [] });
      await sleep(120);
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode,
        modifiers: modifiers || [] });
      await sleep(650);
    };
    const state = () => js(`(()=>({docname:document.getElementById('docname').textContent,
      total:document.getElementById('page-total').textContent,
      pages:window.AppBridge.pages.length, dirty:window.AppBridge.docDirty,
      name:window.AppBridge.activeDocName,
      tabs:[...document.querySelectorAll('#doctabs .doctab span')].map(s=>s.textContent),
      def:window.AppBridge.defaultSaveName(),
      def0:window.AppBridge.defaultSaveName(''),
      defX:window.AppBridge.defaultSaveName('-加密')}))()`);

    const { PDFDocument, StandardFonts } = require('pdf-lib');
    async function fixture(title, label, n) {
      const doc = await PDFDocument.create();
      doc.setTitle(title);
      const font = await doc.embedFont(StandardFonts.Helvetica);
      for (let i = 0; i < n; i++) {
        const pg = doc.addPage([595, 842]);
        pg.drawText(label + ' page ' + (i + 1), { x: 50, y: 750, size: 20, font });
      }
      return doc.save();
    }
    const b1 = await fixture('空白文件', 'Alpha', 4);
    await js(`window.AppBridge.openDocument('PWD-test-save.pdf', ` +
      `new Uint8Array(${JSON.stringify([...b1])}), null, false)`);
    await sleep(1200);
    let st = await state();
    ok(st.docname === 'PWD-test-save.pdf（4 頁）' && st.total === '4' && !st.dirty,
      '開啟標題/頁數/乾淨', JSON.stringify(st));
    ok(st.def0 === 'PWD-test-save.pdf' && st.def === 'PWD-test-save-編輯後.pdf' &&
      st.defX === 'PWD-test-save-加密.pdf',
      '預設檔名跟目前檔名（不用舊內嵌標題、空後綴不多加）', JSON.stringify(st));

    /* 真實滑鼠：轉 Word（取消 AI）→ save-file 預設名 */
    ok(await clickAct('exportDocx'), '點轉 Word 按鈕');
    await sleep(500);
    ok(await js(`!document.getElementById('modal-back').hidden`), '轉 Word 對話框開啟');
    await clickSel('#ai-convert-use');
    await clickSel('#modal-ok');
    await sleep(1800);
    let last = savedNames[savedNames.length - 1];
    ok(last && last.defaultName === 'PWD-test-save.docx',
      '轉 Word 預設檔名', JSON.stringify(last));
    /* 真實滑鼠：轉 Excel */
    ok(await clickAct('exportXlsx'), '點轉 Excel 按鈕');
    await sleep(500);
    await clickSel('#ai-convert-use');
    await clickSel('#modal-ok');
    await sleep(1800);
    last = savedNames[savedNames.length - 1];
    ok(last && last.defaultName === 'PWD-test-save.xlsx',
      '轉 Excel 預設檔名', JSON.stringify(last));

    /* 真實滑鼠：轉 CSV（其他轉檔同走 defaultSaveName('')） */
    const arrowPt = await js(`(()=>{const m=document.querySelector(
      '[data-act="exportCsv"]').closest('.split-menu');
      const a=m&&m.previousElementSibling;if(!a)return null;
      const r=a.getBoundingClientRect();
      return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
    if (arrowPt) await clickPt(arrowPt);
    await sleep(400);
    ok(await clickSel('[data-act="exportCsv"]'), '點轉 CSV 按鈕');
    await sleep(500);
    await clickSel('#modal-ok');
    await sleep(1500);
    last = savedNames[savedNames.length - 1];
    ok(last && last.defaultName === 'PWD-test-save.csv',
      '轉 CSV 預設檔名', JSON.stringify(last));

    /* 插入空白頁 4→5：標題頁數+星號同步 */
    ok(await clickAct('blank'), '點插入空白頁');
    await sleep(700);
    st = await state();
    ok(st.pages === 5 && st.docname === 'PWD-test-save.pdf（5 頁） *' &&
      st.total === '5' && st.dirty, '插頁後標題 5 頁+星號', JSON.stringify(st));
    /* Ctrl+Z 復原插頁：回已存狀態，星號清除、頁數回 4 */
    await key('Z', ['control']);
    st = await state();
    ok(st.pages === 4 && st.docname === 'PWD-test-save.pdf（4 頁）' && !st.dirty,
      'Ctrl+Z 復原回已存狀態星號清除', JSON.stringify(st));
    /* Ctrl+Y 重做：星號回來 */
    await key('Y', ['control']);
    st = await state();
    ok(st.pages === 5 && st.dirty && st.docname.endsWith(' *'),
      'Ctrl+Y 重做星號回來', JSON.stringify(st));
    await key('Z', ['control']);
    st = await state();
    ok(st.pages === 4 && !st.dirty, '再復原回乾淨', JSON.stringify(st));

    /* 貼上註解（Ctrl+V 路徑的 pasteAnn）→ 星號；Ctrl+Z → 清除（症狀3） */
    await js(`(()=>{const B=window.AppBridge;
      B.addAnn({type:'text',text:'paste-me',x:80,yTop:700,w:160,size:14,color:'#000000'});
      return B.pages[B.current].anns.length})()`);
    await sleep(400);
    st = await state();
    ok(st.dirty && st.docname.endsWith(' *'), '貼上/新增註解後星號', JSON.stringify(st));
    await key('Z', ['control']);
    st = await state();
    const anns = await js(`window.AppBridge.pages[window.AppBridge.current].anns.length`);
    ok(anns === 0 && !st.dirty && !st.docname.endsWith(' *'),
      'Ctrl+Z 復原貼上後星號清除', JSON.stringify(st) + ' anns=' + anns);

    /* 刪除頁：真實點 delpage（組織面板）→ 3 頁+星號；復原回 4 頁乾淨 */
    ok(await clickAct('delpage'), '點刪除本頁');
    await sleep(600);
    st = await state();
    ok(st.pages === 3 && st.docname === 'PWD-test-save.pdf（3 頁） *',
      '刪頁後標題 3 頁', JSON.stringify(st));
    await key('Z', ['control']);
    st = await state();
    ok(st.pages === 4 && !st.dirty, '復原刪頁回乾淨', JSON.stringify(st));

    /* 拖縮圖重排（真實指標拖曳）：頁數不變、標題仍 4 頁+星號；復原清星號 */
    const orderBefore = await js(
      `window.AppBridge.pages.map(p=>p.srcIndex).join(',')`);
    const thumbPt = async (i, frac) => js(`(()=>{const t=document.querySelectorAll(
      '#side-thumbs .thumb')[${i}];if(!t)return null;
      const r=t.getBoundingClientRect();
      return {x:Math.round(r.left+r.width/2),
        y:Math.round(r.top+r.height*${frac})}})()`);
    const from = await thumbPt(0, 0.5), to = await thumbPt(2, 0.85);
    if (from && to) {
      win.webContents.sendInputEvent({ type: 'mouseMove', x: from.x, y: from.y });
      win.webContents.sendInputEvent({ type: 'mouseDown', x: from.x, y: from.y,
        button: 'left', clickCount: 1 });
      await sleep(300);
      for (let i = 1; i <= 8; i++) {
        win.webContents.sendInputEvent({ type: 'mouseMove',
          x: Math.round(from.x + (to.x - from.x) * i / 8),
          y: Math.round(from.y + (to.y - from.y) * i / 8) });
        await sleep(120);
      }
      win.webContents.sendInputEvent({ type: 'mouseUp', x: to.x, y: to.y,
        button: 'left', clickCount: 1 });
      await sleep(900);
    }
    const orderAfter = await js(
      `window.AppBridge.pages.map(p=>p.srcIndex).join(',')`);
    st = await state();
    ok(orderAfter !== orderBefore && st.pages === 4 &&
      st.docname === 'PWD-test-save.pdf（4 頁） *',
      '拖頁重排標題頁數/星號', orderBefore + '->' + orderAfter + ' ' + JSON.stringify(st));
    await key('Z', ['control']);
    st = await state();
    ok(!st.dirty && st.docname === 'PWD-test-save.pdf（4 頁）',
      '復原拖頁回乾淨', JSON.stringify(st));

    /* 存檔點：編輯→另存（真實 Ctrl+Shift+S，save-pdf 回新路徑）→
       頁籤/標題改新名、星號清；再編輯→復原回存檔點星號清 */
    await js(`window.AppBridge.addAnn({type:'text',text:'v2',x:80,yTop:700,w:120,size:14,color:'#000000'})`);
    await sleep(300);
    nextSavePath = '/tmp/renamed-doc.pdf';
    await key('S', ['control', 'shift']);
    await sleep(1500);
    st = await state();
    last = savedNames[savedNames.length - 1];
    ok(last && last.defaultName === 'PWD-test-save-編輯後.pdf',
      '另存預設名', JSON.stringify(last));
    ok(st.name === 'renamed-doc.pdf' && st.tabs[0] === 'renamed-doc.pdf' &&
      st.docname === 'renamed-doc.pdf（4 頁）' && !st.dirty &&
      st.def0 === 'renamed-doc.pdf',
      '另存後頁籤/標題/預設名同步新檔名', JSON.stringify(st));
    await js(`window.AppBridge.addAnn({type:'text',text:'v3',x:80,yTop:660,w:120,size:14,color:'#000000'})`);
    await sleep(300);
    st = await state();
    ok(st.dirty, '存檔後再編輯星號出現', JSON.stringify(st));
    await key('Z', ['control']);
    st = await state();
    ok(!st.dirty && st.docname === 'renamed-doc.pdf（4 頁）',
      '復原回存檔點星號清除', JSON.stringify(st));
    /* Ctrl+S 原地存到 renamed-doc.pdf（不跳另存） */
    const beforeSaves = savedNames.length;
    await key('S', ['control']);
    await sleep(1200);
    ok(overwritePaths.includes('/tmp/renamed-doc.pdf') &&
      savedNames.length === beforeSaves,
      'Ctrl+S 原地儲存新路徑', JSON.stringify(overwritePaths));

    /* 多文件：開第二份（2 頁、乾淨），切換不串名/頁數/星號 */
    const b2 = await fixture('Other Title', 'Beta', 2);
    await js(`window.AppBridge.openDocument('second.pdf', ` +
      `new Uint8Array(${JSON.stringify([...b2])}), null, true)`);
    await sleep(1200);
    st = await state();
    ok(st.docname === 'second.pdf（2 頁）' && st.def0 === 'second.pdf' &&
      st.tabs.join(',') === 'renamed-doc.pdf,second.pdf',
      '第二份文件標題/頁籤', JSON.stringify(st));
    await clickSel('#doctabs .doctab:first-child span');
    await sleep(800);
    st = await state();
    ok(st.docname === 'renamed-doc.pdf（4 頁）' && st.def0 === 'renamed-doc.pdf',
      '切回第一份不串名', JSON.stringify(st));
    /* 在第一份插頁弄髒，切到第二份仍乾淨、頁數各自正確 */
    ok(await clickAct('blank'), '第一份再插空白頁');
    await sleep(600);
    st = await state();
    ok(st.pages === 5 && st.dirty, '第一份 5 頁未存', JSON.stringify(st));
    const tab2 = await js(`(()=>{const t=document.querySelectorAll('#doctabs .doctab')[1];
      const r=t.getBoundingClientRect();
      return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
    await clickPt(tab2);
    await sleep(800);
    st = await state();
    ok(st.docname === 'second.pdf（2 頁）' && !st.dirty && st.def0 === 'second.pdf',
      '切到第二份星號/頁數不串', JSON.stringify(st));

    /* 空白文件另存為 PWD-test-save.pdf：頁籤/標題/轉檔名全更新（症狀1全路徑） */
    ok(await clickSel('#doctab-new'), '點分頁列 +');
    await sleep(400);
    ok(await clickSel('[data-doctab-new="blank"]'), '點建立空白檔');
    await sleep(600);
    ok(await js(`!document.getElementById('modal-back').hidden`), '空白檔尺寸對話框');
    await clickSel('#modal-ok');
    await sleep(900);
    st = await state();
    ok(st.name === '空白文件.pdf' && st.dirty && st.def0 === '空白文件.pdf',
      '新建空白文件未存', JSON.stringify(st));
    nextSavePath = '/tmp/PWD-test-save.pdf';
    await key('S', ['control', 'shift']);
    await sleep(1800);
    st = await state();
    ok(st.name === 'PWD-test-save.pdf' &&
      st.tabs[st.tabs.length - 1] === 'PWD-test-save.pdf' &&
      st.docname.startsWith('PWD-test-save.pdf（') && !st.dirty &&
      st.def0 === 'PWD-test-save.pdf',
      '空白文件另存後名稱全同步', JSON.stringify(st));
    /* 空白文件 Ctrl+S 原地存（已有路徑） */
    const owBefore = overwritePaths.length;
    await js(`window.AppBridge.addAnn({type:'text',text:'x',x:80,yTop:700,w:80,size:14,color:'#000000'})`);
    await sleep(300);
    await key('S', ['control']);
    await sleep(1200);
    st = await state();
    ok(overwritePaths.length === owBefore + 1 &&
      overwritePaths[overwritePaths.length - 1] === '/tmp/PWD-test-save.pdf' &&
      !st.dirty, '空白文件另存後 Ctrl+S 原地存+清星號',
      JSON.stringify(overwritePaths) + ' ' + JSON.stringify(st));

    ok(errors.length === 0, 'console error 0', errors[0] || '');
  } catch (e) {
    fail++;
    console.log('  FAIL 例外', e && e.stack || e);
  }
  console.log(`doc-name-state-474: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
});
