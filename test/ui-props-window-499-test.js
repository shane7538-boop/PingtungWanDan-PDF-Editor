/* #499 屬性視窗浮動／釘住（wang 確認設計圖）真實滑鼠測試：
   選文字物件浮動出現不擠頁面、拖標題列移動、右下角拉伸、
   釘選停靠右側頁面讓位、取消釘選回浮動記住位置、
   取消選取收合成右緣標籤、滑過標籤浮出、點標籤固定。
   執行：xvfb-run -a npx electron --no-sandbox test/ui-props-window-499-test.js
   PROPS499_SHOT=1 時另存真實程式截圖到 workspace/your_files（不上 GitHub）。 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration();
let store = {};
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
for (const ch of ['open-pdf','open-files','open-external','save-pdf','save-file','choose-folder',
  'clipboard-read','clipboard-write-text','clipboard-write-image','encrypt-pdf','sign-pdf',
  'office-to-pdf','scanner-list','scanner-scan','verify-signatures','tsa-request','pending-open',
  'app-version','read-file-path','open-image','save-overwrite','save-to-folder','email-document',
  'url-to-pdf','html-to-pdf','ocr-start','ocr-recognize','ocr-cancel','check-update',
  'open-app-folder','watch-folder-start','watch-folder-stop','rust-engine','llm-chat','llm-test',
  'model-search','model-files','model-download','model-cancel','model-list','model-start',
  'model-stop','model-status','model-runtime-install','list-printers','print-html','print-pdf',
  'hw-specs','gpu-list'])
  ipcMain.handle(ch, async () => (ch === 'list-printers' || ch === 'model-list' ? [] : null));
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
setTimeout(() => { console.log(`ui-props-window-499: ${pass} pass, ${fail + 1} fail (timeout)`); app.exit(2); }, 120000).unref();

app.whenReady().then(async () => { const errors = []; try {
  const win = new BrowserWindow({ width: 1600, height: 1000, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'), contextIsolation: true } });
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) errors.push(msg); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await sleep(1200);
  await win.webContents.executeJavaScript("localStorage.removeItem('propsWindow499')");
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  await sleep(1600);
  const js = s => win.webContents.executeJavaScript(s);
  const mouse = async (type, x, y) => {
    win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y),
      button: 'left', clickCount: 1, buttons: type === 'mouseUp' ? 0 : 1 });
    await sleep(80);
  };
  const clickAt = async (x, y) => { await mouse('mouseDown', x, y); await mouse('mouseUp', x, y); await sleep(300); };
  const drag = async (x1, y1, x2, y2) => {
    await mouse('mouseDown', x1, y1);
    for (let i = 1; i <= 6; i++) await mouse('mouseMove', x1 + (x2 - x1) * i / 6, y1 + (y2 - y1) * i / 6);
    await mouse('mouseUp', x2, y2); await sleep(300);
  };
  const st = () => js(`(()=>{const p=document.getElementById('props');
    const r=p.getBoundingClientRect(), m=document.getElementById('main').getBoundingClientRect();
    const head=document.getElementById('props-head').getBoundingClientRect();
    const pin=document.getElementById('props-pin').getBoundingClientRect();
    const tab=document.getElementById('props-tab'); const tr=tab.getBoundingClientRect();
    return {hidden:p.hidden, floating:p.classList.contains('props-floating'),
      pinned:p.classList.contains('props-pinned'), pos:getComputedStyle(p).position,
      x:Math.round(r.left-m.left), y:Math.round(r.top-m.top),
      w:Math.round(r.width), h:Math.round(r.height), right:Math.round(r.right),
      bottom:Math.round(r.bottom), headX:head.left+60, headY:head.top+head.height/2,
      pinX:pin.left+pin.width/2, pinY:pin.top+pin.height/2,
      tabHidden:tab.hidden, tabX:tr.left+tr.width/2, tabY:tr.top+tr.height/2,
      wrapW:document.getElementById('viewer-wrap').clientWidth,
      badge:document.querySelector('.props-badge').textContent,
      saved:localStorage.getItem('propsWindow499')}})()`);
  const shot = async (name) => {
    if (!process.env.PROPS499_SHOT) return;
    const img = await win.webContents.capturePage();
    const out = path.join(ROOT, '..', '..', 'your_files', name);
    fs.writeFileSync(out, img.toPNG()); console.log('  shot', out);
  };

  const { PDFDocument, StandardFonts } = require('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pg = doc.addPage([612, 792]);
  pg.drawText('Props window 499 demo', { x: 50, y: 740, size: 18, font });
  const bytes = await doc.save();
  await js(`window.__f = new Uint8Array(${JSON.stringify(Array.from(bytes))})`);
  await js(`window.AppBridge.openDocument('props499.pdf', window.__f, null, false)`);
  await sleep(1400);
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  await js(`(()=>{const B=window.AppBridge;const add=a=>B.addAnnToPage(a,0);
    add({type:'textblock',text:'編輯我',x:150,y:500,w:240,h:44,size:20,color:'#111111'});
    add({type:'image',dataUrl:${JSON.stringify(PNG)},x:200,y:250,w:160,h:110});
  })()`);
  await sleep(500);
  await js(`(()=>{const B=window.AppBridge;B.selectedId=null;B.multiSel.clear();B.updateProps();})()`);
  await sleep(300);
  const before = await st();
  ok(before.hidden, '取消選取後屬性視窗隱藏（收合標籤 ' + (before.tabHidden?'隱藏':'顯示') + '）');

  const pt = await js(`(()=>{const b=document.getElementById('page-holder').getBoundingClientRect();
    const s=window.AppBridge.scale;return {x:b.left+270*s,y:b.top+(792-522)*s}})()`);
  await clickAt(pt.x, pt.y);
  let s1 = await st();
  ok(!s1.hidden && s1.floating && s1.pos === 'absolute', '選文字屬性視窗浮動出現');
  ok(s1.wrapW === before.wrapW, '浮動不擠壓頁面 ' + before.wrapW + '→' + s1.wrapW);
  ok(/文字|text/i.test(s1.badge), '同一外框顯示文字類別（' + s1.badge + '）');
  await shot('PWD-Editor-499-實作截圖-1浮動未釘選.png');

  await drag(s1.headX, s1.headY, s1.headX - 760, s1.headY + 60);
  let s2 = await st();
  ok(Math.abs(s2.x - (s1.x - 760)) <= 3 && Math.abs(s2.y - (s1.y + 60)) <= 3,
    '拖標題列移動 ' + s1.x + ',' + s1.y + '→' + s2.x + ',' + s2.y);
  ok(s2.wrapW === before.wrapW, '移動後仍不擠壓頁面 ' + before.wrapW + '→' + s2.wrapW);

  await drag(s2.right - 4, s2.bottom - 4, s2.right + 70, s2.bottom + 60);
  let s3 = await st();
  ok(s3.w >= s2.w + 55 && s3.h >= s2.h + 40, '右下角拉伸 ' + s2.w + 'x' + s2.h + '→' + s3.w + 'x' + s3.h);
  ok(!!s3.saved && JSON.parse(s3.saved).w === s3.w, '位置大小已記住（localStorage）');

  /* 換選圖片／箭頭：同一外框換內容、位置不跳 */
  await js(`window.AppBridge.setScale(1)`); await sleep(600);
  const imgPt = await js(`(()=>{const b=document.getElementById('page-holder').getBoundingClientRect();
    const s=window.AppBridge.scale;return {x:b.left+280*s,y:b.top+(792-305)*s}})()`);
  await clickAt(imgPt.x, imgPt.y);
  let s4 = await st();
  ok(!s4.hidden && /圖片|image/i.test(s4.badge) && Math.abs(s4.x - s3.x) <= 2,
    '換選圖片同一外框換內容、位置一致（' + s4.badge + '）');

  await clickAt(s4.pinX, s4.pinY);
  let s5 = await st();
  ok(s5.pinned && s5.pos === 'relative', '點釘子釘選停靠右側');
  ok(s5.wrapW < before.wrapW - 200, '釘選頁面讓位 ' + before.wrapW + '→' + s5.wrapW);
  await shot('PWD-Editor-499-實作截圖-2釘選停靠.png');

  await clickAt(s5.pinX, s5.pinY);
  let s6 = await st();
  ok(s6.floating && Math.abs(s6.x - s3.x) <= 3, '取消釘選回浮動、回到記住位置 x=' + s6.x);
  ok(s6.wrapW === before.wrapW, '回浮動頁面寬度還原 ' + before.wrapW + '→' + s6.wrapW);

  /* 取消選取 → 收合成右緣標籤；滑過浮出、移開收合、點標籤固定 */
  await js(`(()=>{const B=window.AppBridge;B.selectedId=null;B.multiSel.clear();B.updateProps();})()`);
  await sleep(350);
  let s7 = await st();
  ok(s7.hidden && !s7.tabHidden, '取消選取收合成右緣「屬性」標籤');
  await shot('PWD-Editor-499-實作截圖-3收合標籤.png');
  await mouse('mouseMove', s7.tabX, s7.tabY); await sleep(400);
  let s8 = await st();
  ok(!s8.hidden && s8.floating, '滑過標籤浮出屬性視窗');
  await mouse('mouseMove', s8.x + 120, 420); await sleep(200); await mouse('mouseMove', 420, 500); await sleep(400);
  let s9 = await st();
  ok(s9.hidden && !s9.tabHidden, '滑鼠移開再收合');
  await clickAt(s9.tabX, s9.tabY);
  await mouse('mouseMove', 420, 500); await sleep(400);
  let s10 = await st();
  ok(!s10.hidden, '點標籤固定浮出（移開不收合）');

  await js("localStorage.removeItem('propsWindow499')");
  ok(errors.length === 0, 'console error 0' + (errors.length ? '：' + errors[0] : ''));
  console.log(`ui-props-window-499: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
  } catch (e) { console.log('TEST ERROR', e && e.message, JSON.stringify(errors)); app.exit(1); }
});
