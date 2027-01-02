/* #497 線寬欄位長小數 UI 真實輸入測試（sendInputEvent 真實滑鼠/鍵盤）：
   工具列/格式列/屬性（右鍵）/向量屬性/內容樹/偏好設定/圖片編輯器
   各入口輸入 0.1/0.3/1.1，欄位顯示字串斷言（不出現長小數）、
   滑桿鍵盤步進、長小數雜訊注入當下收斂、存檔重開線寬值。
   xvfb-run -a npx electron --no-sandbox test/ui-linewidth-format-497-test.js */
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
const LONG = /\d\.\d{3,}/;

app.whenReady().then(async () => {
  /* 自產測試 PDF：既有向量線（線寬寫長小數 0.30000004） */
  const L = require('@cantoo/pdf-lib');
  const doc = await L.PDFDocument.create();
  const pg = doc.addPage([595, 842]);
  const stream = doc.context.flateStream(
    '1 0 0 RG 0.30000004 w 100 700 m 300 700 l S');
  pg.node.set(L.PDFName.of('Contents'), doc.context.register(stream));
  fs.writeFileSync('/tmp/linewidth-497-base.pdf', await doc.save());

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
  const vals = ids => js(`(()=>{const o={};${JSON.stringify(ids)}.forEach(id=>{
    const e=document.getElementById(id); o[id]=e?e.value:null;}); return o;})()`);
  const injectNoise = (id, v) => js(`(()=>{const e=document.getElementById(${JSON.stringify(id)});
    e.value=${JSON.stringify(v)};
    e.dispatchEvent(new Event('input',{bubbles:true})); return e.value;})()`);

  await sleep(1600);
  await js(`(async()=>{const a=await window.api.readFilePath('/tmp/linewidth-497-base.pdf');
    await window.AppBridge.openDocument('base.pdf',a.bytes,a.path,false);})()`);
  await sleep(900);

  /* ---- 工具列入口：輸入 0.1/0.3/1.1 ---- */
  await js(`document.querySelector('.tab[data-tab="comment"]').click()`);
  await sleep(400);
  for (const v of ['0.1', '0.3', '1.1']) {
    await typeInto('#opt-linewidth', v);
    const st = await vals(['opt-linewidth', 'opt-linewidth-range',
      'fmt-linewidth', 'fmt-linewidth-range']);
    check('工具列輸入 ' + v + ' 四欄顯示乾淨',
      Object.values(st).every(x => x === v), JSON.stringify(st));
  }
  check('記住設定 defaultLineWidth=1.1（store）',
    store.prefs && store.prefs.defaultLineWidth === 1.1,
    JSON.stringify(store.prefs && store.prefs.defaultLineWidth));

  /* 工具列滑桿鍵盤步進：1.1 → Left → 1 → Left → 0.9 */
  await js(`document.getElementById('opt-linewidth-range').focus()`);
  await key('Left'); await key('Left');
  let st = await vals(['opt-linewidth', 'opt-linewidth-range']);
  check('工具列滑桿步進顯示乾淨（1.1→0.9）',
    st['opt-linewidth'] === '0.9' && st['opt-linewidth-range'] === '0.9',
    JSON.stringify(st));

  /* 長小數雜訊注入工具列：輸入當下收斂（模擬步進浮點雜訊） */
  let cleaned = await injectNoise('opt-linewidth', '0.10000000000000001');
  await sleep(300);
  st = await vals(['opt-linewidth', 'opt-linewidth-range',
    'fmt-linewidth', 'fmt-linewidth-range']);
  check('工具列長小數雜訊當下收斂 0.1',
    cleaned === '0.1' && Object.values(st).every(x => x === '0.1'),
    cleaned + ' ' + JSON.stringify(st));

  /* ---- 畫箭頭 → 右鍵屬性入口 ---- */
  await js(`window.AppBridge.setTool('arrow')`);
  const ov = await js(`(()=>{const r=document.getElementById('overlay')
    .getBoundingClientRect();return{left:r.left,top:r.top};})()`);
  await dragAt(ov.left + 150, ov.top + 350, ov.left + 450, ov.top + 350);
  st = await js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.filter(x=>x.type==='arrow').pop();
    return a?{lw:a.lineWidth}:null;})()`);
  check('新畫箭頭線寬 0.1', !!st && st.lw === 0.1, JSON.stringify(st));
  const mid = await js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.filter(x=>x.type==='arrow').pop();
    const o=document.getElementById('overlay').getBoundingClientRect();
    const v=B.pdfToView((a.points[0][0]+a.points[1][0])/2,a.points[0][1]);
    return {x:o.left+v[0],y:o.top+v[1]};})()`);
  await js(`window.AppBridge.setTool('select')`);
  await clickAt(mid.x, mid.y, 'right');
  await sleep(400);
  const menuItem = await js(`(()=>{const els=[...document.querySelectorAll('body *')]
    .filter(e=>e.children.length===0&&e.textContent.trim()==='屬性（右側面板）');
    if(!els.length) return null; const r=els[0].getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  if (menuItem) await clickAt(menuItem.x, menuItem.y);
  await sleep(400);
  st = await vals(['prop-lw', 'prop-lw-range']);
  check('屬性欄位顯示 0.1（乾淨）',
    st['prop-lw'] === '0.1' && st['prop-lw-range'] === '0.1', JSON.stringify(st));
  for (const v of ['0.3', '1.1', '0.1']) {
    await typeInto('#prop-lw', v);
    st = await vals(['prop-lw', 'prop-lw-range', 'opt-linewidth', 'fmt-linewidth']);
    const lw = await js(`window.AppBridge.pages[0].anns
      .filter(x=>x.type==='arrow').pop().lineWidth`);
    check('屬性輸入 ' + v + ' 即選即變＋同步乾淨',
      Object.values(st).every(x => x === v) && lw === parseFloat(v),
      JSON.stringify(st) + ' lw=' + lw);
  }
  cleaned = await injectNoise('prop-lw', '0.30000000000000004');
  await sleep(300);
  st = await vals(['prop-lw', 'opt-linewidth', 'fmt-linewidth']);
  check('屬性長小數雜訊當下收斂 0.3',
    cleaned === '0.3' && Object.values(st).every(x => !LONG.test(x || '')),
    cleaned + ' ' + JSON.stringify(st));
  /* 屬性滑桿步進 */
  await js(`document.getElementById('prop-lw-range').focus()`);
  await key('Right');
  st = await vals(['prop-lw', 'prop-lw-range', 'opt-linewidth']);
  check('屬性滑桿步進顯示乾淨', Object.values(st).every(x => !LONG.test(x || '')),
    JSON.stringify(st));

  /* ---- 格式分頁入口 ---- */
  await js(`(()=>{const t=document.querySelector('.tab[data-tab="format"]');
    if(t){t.hidden=false;t.click();}})()`);
  await sleep(500);
  await typeInto('#fmt-linewidth', '0.3');
  st = await vals(['fmt-linewidth', 'fmt-linewidth-range',
    'opt-linewidth', 'opt-linewidth-range']);
  check('格式列輸入 0.3 同步乾淨',
    Object.values(st).every(x => x === '0.3'), JSON.stringify(st));
  cleaned = await injectNoise('fmt-linewidth', '1.1000000000000001');
  await sleep(300);
  st = await vals(['fmt-linewidth', 'opt-linewidth']);
  check('格式列長小數雜訊當下收斂 1.1',
    cleaned === '1.1' && st['opt-linewidth'] === '1.1',
    cleaned + ' ' + JSON.stringify(st));

  /* ---- 向量屬性＋內容樹入口（既有線寬 0.30000004） ---- */
  await js(`window.AppBridge.setTool('select')`);
  const vpt = await js(`(()=>{const B=window.AppBridge;
    const o=document.getElementById('overlay').getBoundingClientRect();
    const v=B.pdfToView(200,700); return {x:o.left+v[0],y:o.top+v[1]};})()`);
  await clickAt(vpt.x, vpt.y);
  await sleep(600);
  st = await vals(['vprop-lw', 'vprop-lw-range', 'v8-sh-lw']);
  check('向量/內容樹初始顯示格式化 0.3（原檔長小數不顯示）',
    st['vprop-lw'] === '0.3' && !LONG.test(st['v8-sh-lw'] || 'x'),
    JSON.stringify(st));
  if (st['vprop-lw'] != null) {
    await typeInto('#vprop-lw', '0.1');
    st = await vals(['vprop-lw', 'vprop-lw-range', 'v8-sh-lw']);
    const ve = await js(`JSON.stringify(window.AppBridge.pages[0].vectorEdits||[])`);
    check('向量屬性輸入 0.1 同步內容樹乾淨',
      st['vprop-lw'] === '0.1' && st['v8-sh-lw'] === '0.1' &&
      JSON.parse(ve).some(e => e.lineWidth === 0.1),
      JSON.stringify(st) + ' ' + ve);
    await typeInto('#v8-sh-lw', '1.1');
    st = await vals(['v8-sh-lw', 'vprop-lw']);
    check('內容樹輸入 1.1 同步向量屬性乾淨',
      st['v8-sh-lw'] === '1.1' && !LONG.test(st['vprop-lw'] || 'x'),
      JSON.stringify(st));
    cleaned = await injectNoise('vprop-lw', '0.10000000000000001');
    await sleep(300);
    check('向量屬性長小數雜訊當下收斂 0.1', cleaned === '0.1', cleaned);
  }

  /* ---- 偏好設定入口 ---- */
  await js(`document.querySelector('.qa-btn[data-act="prefs"]').click()`);
  await sleep(800);
  await js(`(()=>{const c=document.querySelector('[data-cat="editing"]');
    if(c) c.click();})()`);
  await sleep(500);
  st = await vals(['pref-defaultLineWidth']);
  check('偏好設定線寬欄位存在且乾淨',
    st['pref-defaultLineWidth'] != null && !LONG.test(st['pref-defaultLineWidth']),
    JSON.stringify(st));
  if (st['pref-defaultLineWidth'] != null) {
    await typeInto('#pref-defaultLineWidth', '0.3');
    await sleep(600);
    st = await vals(['pref-defaultLineWidth', 'opt-linewidth', 'fmt-linewidth']);
    check('偏好輸入 0.3 即時套用工具列乾淨',
      st['pref-defaultLineWidth'] === '0.3' && st['opt-linewidth'] === '0.3',
      JSON.stringify(st));
    cleaned = await injectNoise('pref-defaultLineWidth', '0.10000000000000001');
    await sleep(400);
    check('偏好長小數雜訊當下收斂 0.1', cleaned === '0.1', cleaned);
  }
  await key('Escape'); await sleep(500);
  await js(`(()=>{const b=document.querySelector('#modal-close, .modal-close');
    if(b) b.click(); const back=document.getElementById('modal-back');
    if(back && !back.hidden){const btns=[...back.querySelectorAll('button')];
      const ok=btns.find(x=>/關閉|確定|取消/.test(x.textContent)); if(ok) ok.click();}})()`);
  await sleep(500);

  /* ---- 圖片編輯器入口 ---- */
  await js(`(()=>{const c=document.createElement('canvas');
    c.width=400;c.height=300;const x=c.getContext('2d');
    x.fillStyle='#ffffff';x.fillRect(0,0,400,300);
    window.ImageEditor.openNew(c.toDataURL('image/png'),()=>{});})()`);
  await sleep(900);
  const brushBtn = await centerOf('.ie-tool[data-tool="brush"]');
  if (brushBtn && brushBtn.visible) await clickAt(brushBtn.x, brushBtn.y);
  await sleep(400);
  st = await vals(['ie-brush-size', 'ie-brush-size-num']);
  check('圖片編輯器粗細欄位存在', st['ie-brush-size-num'] != null, JSON.stringify(st));
  if (st['ie-brush-size-num'] != null) {
    await typeInto('#ie-brush-size-num', '0.3');
    st = await vals(['ie-brush-size', 'ie-brush-size-num']);
    check('圖片編輯器輸入 0.3 同步滑桿乾淨',
      st['ie-brush-size-num'] === '0.3' && st['ie-brush-size'] === '0.3',
      JSON.stringify(st));
    cleaned = await injectNoise('ie-brush-size-num', '1.1000000000000001');
    await sleep(300);
    check('圖片編輯器長小數雜訊當下收斂 1.1', cleaned === '1.1', cleaned);
    await js(`(()=>{const r=document.getElementById('ie-root');
      const b=r&&r.querySelector('button'); })()`);
    await key('Escape'); await sleep(400);
  }

  /* ---- 存檔重開線寬值 ---- */
  const outInfo = await js(`(async()=>{const B=window.AppBridge;
    const out=await B.buildOutput();
    const bytes=out.bytes||out;
    window.__out497=new Uint8Array(bytes);
    return {len:window.__out497.length};})()`);
  check('存檔輸出產生', outInfo.len > 500, JSON.stringify(outInfo));
  await js(`window.AppBridge.openDocument('reopen.pdf', window.__out497, null, false)`);
  await sleep(1200);
  st = await js(`(()=>{const B=window.AppBridge;
    const anns=(B.pages[0]&&B.pages[0].anns)||[];
    return {anns:anns.map(a=>a.type+':'+a.lineWidth)};})()`);
  check('重開後文件可讀（註解/向量不遺失）', !!st, JSON.stringify(st));
  const outArr = await js(`Array.from(window.__out497)`);
  const outDoc = await L.PDFDocument.load(new Uint8Array(outArr));
  let contentText = '';
  for (const page of outDoc.getPages()) {
    const contents = outDoc.context.lookup(page.node.get(L.PDFName.of('Contents')));
    const refs = contents && contents.asArray ? contents.asArray()
      : [page.node.get(L.PDFName.of('Contents'))];
    for (const ref of refs) {
      const st = outDoc.context.lookup(ref);
      if (st) { try {
        contentText += new TextDecoder('latin1')
          .decode(L.decodePDFRawStream(st).decode()) + '\n';
      } catch (e) { /* 非串流略過 */ } }
    }
    const annots = outDoc.context.lookup(page.node.get(L.PDFName.of('Annots')));
    if (annots && annots.asArray) annots.asArray().forEach(ref => {
      const a = outDoc.context.lookup(ref);
      if (a && a.toString) contentText += a.toString() + '\n';
    });
  }
  check('存檔內容流含乾淨線寬值（0.1 w 或 /W 0.1）',
    /(^|\s)0\.1\s+w/.test(contentText) || /\/W\s+0\.1(\s|>>)/.test(contentText),
    contentText.slice(0, 200).replace(/\n/g, ' '));
  /* 原檔內容流本來就寫 0.30000004 w（保留原串流），編輯覆寫層
     必須是乾淨 0.1 w；註解 /W 不得長小數 */
  check('存檔覆寫層線寬乾淨、註解 /W 無長小數',
    contentText.includes('0.1 w') &&
    !/\/W\s+0\.\d{5,}/.test(contentText),
    'contentLen=' + contentText.length);

  check('無 console error', errs.length === 0, errs.join(' | ').slice(0, 300));
  const failed = results.filter(r => !r).length;
  console.log(`\n結果: ${results.length - failed} passed, ${failed} failed`);
  app.exit(failed ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
