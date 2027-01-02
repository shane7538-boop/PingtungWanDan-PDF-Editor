/* #545 爆炸形標註無箭頭文字置中 UI 真實輸入測試（sendInputEvent）：
   樣式庫選吶喊爆炸框 → 點目標 → 拖出爆炸框 → 原地打長字（編輯器
   內縮置中）→ 像素斷言舊目標/左上無引線箭頭文字、中心有文字 →
   拉角縮小 → 拖移 → 再編輯改字 → Ctrl+S 存檔 → 重開讀文字
   座標仍在爆炸框內。
   執行：xvfb-run -a npx electron --no-sandbox test/ui-shout-callout-545-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
app.commandLine.appendSwitch('no-sandbox'); app.disableHardwareAcceleration();
let store = { prefs: { uiLanguage: 'zh-Hant' } };
let savedBytes = null;
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
const captureSave = async (_e, bytes) => {
  savedBytes = new Uint8Array(bytes);
  fs.writeFileSync('/tmp/shout-545-saved.pdf', savedBytes);
  return '/tmp/shout-545-saved.pdf';
};
ipcMain.handle('save-pdf', captureSave);
ipcMain.handle('save-overwrite', async (_e, _path, bytes) => captureSave(_e, bytes));
ipcMain.handle('read-file-path', async (_e, p) => fs.existsSync(p)
  ? { name: path.basename(p), path: p, bytes: new Uint8Array(fs.readFileSync(p)) } : null);
for (const ch of ['open-pdf', 'open-files', 'save-file', 'clipboard-read',
  'clipboard-write-text', 'rust-engine', 'llm-chat', 'llm-test', 'print-pdf',
  'check-update', 'window-control', 'model-status', 'pending-open', 'app-version'])
  ipcMain.handle(ch, async () => null);
let pass = 0, fail = 0;
const ok = (c, n, d) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
setTimeout(() => { console.log(`ui-shout-545: ${pass} pass, ${fail + 1} fail (timeout)`); app.exit(2); }, 120000).unref();

app.whenReady().then(async () => {
  const L = require('@cantoo/pdf-lib');
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const pg = doc.addPage([612, 792]);
  pg.drawText('BASE TEXT', { x: 50, y: 740, size: 16, font });
  fs.writeFileSync('/tmp/shout-545-base.pdf', await doc.save());

  const win = new BrowserWindow({ width: 1900, height: 1100, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  const errs = [];
  win.webContents.on('console-message', (_e, lv, m) => { if (lv >= 3) errs.push(m); });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  const js = s => win.webContents.executeJavaScript(s);
  const wc = win.webContents;
  const mouse = (type, x, y) => wc.sendInputEvent(
    { type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  const clickAt = async (x, y) => {
    mouse('mouseMove', x, y); mouse('mouseDown', x, y);
    await sleep(90); mouse('mouseUp', x, y); await sleep(550);
  };
  const dragAt = async (x1, y1, x2, y2) => {
    mouse('mouseMove', x1, y1); mouse('mouseDown', x1, y1);
    for (let i = 1; i <= 10; i++) {
      mouse('mouseMove', x1 + (x2 - x1) * i / 10, y1 + (y2 - y1) * i / 10);
      await sleep(45);
    }
    mouse('mouseUp', x2, y2); await sleep(650);
  };
  const key = async (keyCode, modifiers) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers: modifiers || [] });
    await sleep(60);
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers: modifiers || [] });
    await sleep(300);
  };
  const centerOf = sel => js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});
    if(!e) return null; const r=e.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height};})()`);
  const visibleCenterOf = sel => js(`(()=>{const els=[...document.querySelectorAll(${JSON.stringify(sel)})];
    const e=els.find(el=>{const r=el.getBoundingClientRect();
      return r.width>0&&r.height>0&&r.left>=0&&r.top>=0;});
    if(!e) return null; const r=e.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  const pt = async (x, y) => {
    const r = await js(`(()=>{const h=document.getElementById('page-holder');
      const b=h.getBoundingClientRect();
      return {l:b.left,t:b.top,w:b.width,h:b.height};})()`);
    return [r.l + x / 612 * r.w, r.t + (792 - y) / 792 * r.h];
  };
  const ann = () => js(`(()=>{const a=window.AppBridge.pages[0].anns
    .filter(x=>x.type==='callout').pop();
    return a?{x:a.x,y:a.y,w:a.w,h:a.h,text:a.text,shape:a.shape,
      styleName:a.styleName,size:a.size,arrowStyle:a.arrowStyle,points:a.points}:null;})()`);

  await sleep(1600);
  await js(`(async()=>{const a=await window.api.readFilePath('/tmp/shout-545-base.pdf');
    await window.AppBridge.openDocument('base.pdf',a.bytes,a.path,false);})()`);
  await sleep(1000);
  const fitBtn = await centerOf('[data-act="fitP"]');
  if (fitBtn) await clickAt(fitBtn.x, fitBtn.y);
  await sleep(700);

  /* 註解分頁 → 標註按鈕開樣式庫 → 點吶喊爆炸框（真實滑鼠） */
  const tab = await centerOf('.tab[data-tab="comment"]');
  if (tab) await clickAt(tab.x, tab.y);
  const btn = await centerOf('#btn-callout');
  ok(!!btn, '標註按鈕存在');
  await clickAt(btn.x, btn.y);
  await sleep(700);
  const styleBtn = await centerOf('#modal-body .callout-style-btn[data-style="吶喊爆炸框"]');
  ok(!!styleBtn, '樣式庫有吶喊爆炸框');
  await clickAt(styleBtn.x, styleBtn.y);
  await sleep(600);
  ok(await js(`window.AppBridge.tool`) === 'callout', '選爆炸樣式後標註工具啟用');
  ok(await js(`window.AppBridge.calloutStyleName`) === '吶喊爆炸框', '目前樣式吶喊爆炸框');

  /* 按下目標 (220,560) 拖到 (520,380) 拉出爆炸框框 300x180
     （callout 流程：按下點=引線目標，拖曳範圍=文字框） */
  let [x1, y1] = await pt(220, 560);
  let [x2, y2] = await pt(520, 380);
  await dragAt(x1, y1, x2, y2);
  let a = await ann();
  ok(!!a && a.shape === 'shout' && a.arrowStyle === 'none', '拖出爆炸標註且無箭頭樣式', JSON.stringify(a));
  ok(!!a && Math.abs(a.w - 300) < 6 && Math.abs(a.h - 180) < 6,
    '框尺寸約 300x180', a && (a.w.toFixed(0) + 'x' + a.h.toFixed(0)));

  /* 原地編輯器：內縮 padding＋置中 */
  const ed = await js(`(()=>{const e=document.querySelector('.te-editor');
    if(!e) return null; const cs=getComputedStyle(e);
    return {text:e.innerText,align:cs.textAlign,
      padL:parseFloat(cs.paddingLeft),padT:parseFloat(cs.paddingTop)};})()`);
  ok(!!ed && ed.align === 'center' && ed.padL > 15,
    '編輯器文字置中且左右內縮', JSON.stringify(ed));

  /* 全選打長字 → Esc 完成 */
  await key('A', ['control']);
  wc.insertText('這是一段很長的爆炸框文字需要換行置中不可以跑出框外');
  await sleep(500);
  const ed2 = await js(`(()=>{const e=document.querySelector('.te-editor');
    return e?{text:e.innerText,padL:parseFloat(getComputedStyle(e).paddingLeft)}:null;})()`);
  ok(!!ed2 && ed2.text.includes('不可以跑出框外') && ed2.padL > 15,
    '打長字後編輯器仍內縮', JSON.stringify(ed2));
  await key('Escape');
  await sleep(600);
  a = await ann();
  ok(!!a && a.text.includes('不可以跑出框外'), '改字寫回標註', a && a.text);
  ok(!!a && Math.abs(a.w - 300) < 6 && Math.abs(a.h - 180) < 6,
    '編輯完成框不被縮小', a && (a.w.toFixed(0) + 'x' + a.h.toFixed(0)));

  /* 像素斷言：左上角曲線外區域無紅字、中心有紅字 */
  await js(`(()=>{const B=window.AppBridge;B.selectedId=null;
    if(B.multiSel) B.multiSel.clear();B.drawOverlay();})()`);
  await sleep(450);
  const px = await js(`(()=>{const B=window.AppBridge;
    const a=B.pages[0].anns.filter(x=>x.type==='callout').pop();
    const c=document.getElementById('overlay');
    const ratio=c.width/c.getBoundingClientRect().width;
    const ctx=c.getContext('2d');
    const countRed=(x0,y0,x1,y1)=>{
      const v0=B.pdfToView(x0,y1), v1=B.pdfToView(x1,y0);
      const img=ctx.getImageData(Math.min(v0[0],v1[0])*ratio,
        Math.min(v0[1],v1[1])*ratio,
        Math.abs(v1[0]-v0[0])*ratio, Math.abs(v1[1]-v0[1])*ratio);
      let n=0; const d=img.data;
      for(let i=0;i<d.length;i+=4)
        if(d[i]>150&&d[i+1]<110&&d[i+2]<110&&d[i+3]>80) n++;
      return n;};
    return {
      corner: countRed(170, 500, 218, 575),
      center: countRed(a.x+a.w/2-70, a.y+a.h/2-45, a.x+a.w/2+70, a.y+a.h/2+45),
      layout: (()=>{const lay=window.CalloutCore.shapeTextLayout('shout',a,a.text,
        a.size||12,1.35,(t,s)=>{ctx.save();ctx.font=s+'px "Noto Sans TC",sans-serif';
          const w=ctx.measureText(t).width;ctx.restore();return w;});
        return lay?{lines:lay.lines.length,size:lay.size,
          x:lay.x,yTop:lay.yTop,w:lay.w,totalH:lay.totalH}:null;})()
    };})()`);
  ok(px.corner === 0, '舊目標方向無引線箭頭紅像素', 'corner=' + px.corner);
  ok(px.center > 50, '爆炸框中心有紅色文字像素', 'center=' + px.center);
  ok(!!px.layout && px.layout.lines >= 2, '長文字換行排版',
    JSON.stringify(px.layout));

  /* 縮放：選取工具點中心選取 → 拉右下角往內縮 */
  const homeTab = await visibleCenterOf('.tab[data-tab="home"]');
  if (homeTab) await clickAt(homeTab.x, homeTab.y);
  const selBtn = await visibleCenterOf('[data-tool="select"]');
  if (selBtn) await clickAt(selBtn.x, selBtn.y);
  ok(await js(`window.AppBridge.tool`) === 'select', '切換選取工具');
  let [cx, cy] = await pt(a.x + a.w / 2, a.y + a.h / 2);
  await clickAt(cx, cy);
  const before = await ann();
  let [hx, hy] = await pt(before.x + before.w, before.y);
  let [hx2, hy2] = await pt(before.x + before.w - 90, before.y + 55);
  await dragAt(hx, hy, hx2, hy2);
  a = await ann();
  ok(!!a && a.w < before.w - 40 && a.h < before.h - 20,
    '拉角縮小爆炸框', before.w.toFixed(0) + 'x' + before.h.toFixed(0) +
    ' -> ' + (a && a.w.toFixed(0) + 'x' + a.h.toFixed(0)));

  /* 移動：拖中心往右下 */
  [cx, cy] = await pt(a.x + a.w / 2, a.y + a.h / 2);
  const [mx, my] = await pt(a.x + a.w / 2 + 35, a.y + a.h / 2 - 25);
  await dragAt(cx, cy, mx, my);
  const moved = await ann();
  ok(!!moved && moved.x > a.x + 15 && moved.y < a.y - 8,
    '拖移爆炸框', a.x.toFixed(0) + ',' + a.y.toFixed(0) + ' -> ' +
    (moved && moved.x.toFixed(0) + ',' + moved.y.toFixed(0)));
  a = moved;

  /* 再編輯：標註工具點框中心開編輯器，改短字 */
  const coBtn = await centerOf('#btn-callout');
  await js(`window.AppBridge.setTool('callout')`);
  await sleep(300);
  void coBtn;
  [cx, cy] = await pt(a.x + a.w / 2, a.y + a.h / 2);
  await clickAt(cx, cy);
  const ed3 = await js(`(()=>{const e=document.querySelector('.te-editor');
    return e?{text:e.innerText,align:getComputedStyle(e).textAlign,
      padL:parseFloat(getComputedStyle(e).paddingLeft)}:null;})()`);
  ok(!!ed3 && ed3.align === 'center' && ed3.padL > 8,
    '縮放移動後再編輯仍內縮置中', JSON.stringify(ed3));
  await key('A', ['control']);
  wc.insertText('爆炸框文字');
  await sleep(400);
  await key('Escape');
  await sleep(600);
  a = await ann();
  ok(!!a && a.text === '爆炸框文字', '再編輯改字寫回', a && a.text);

  /* 存檔（Ctrl+S）→ 重開讀文字座標在爆炸框內 */
  const finalBox = { x: a.x, y: a.y, w: a.w, h: a.h };
  await key('S', ['control']);
  for (let i = 0; i < 30 && !savedBytes; i++) await sleep(500);
  ok(!!savedBytes && savedBytes.length > 1000, 'Ctrl+S 存檔完成',
    savedBytes && ('bytes=' + savedBytes.length));
  if (savedBytes) {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const rdoc = await pdfjs.getDocument({ data: savedBytes.slice() }).promise;
    const rpage = await rdoc.getPage(1);
    const tc = await rpage.getTextContent();
    const items = tc.items.filter(i => i.str && i.str.includes('爆炸'));
    const inE = (pxx, pyy) => pxx >= finalBox.x && pxx <= finalBox.x + finalBox.w &&
      pyy >= finalBox.y && pyy <= finalBox.y + finalBox.h;
    ok(items.length >= 1 && items.every(i => {
      const x0 = i.transform[4], y0 = i.transform[5];
      return [[x0, y0], [x0 + i.width, y0],
        [x0, y0 + (i.height || 12)], [x0 + i.width, y0 + (i.height || 12)]]
        .every(([pxx, pyy]) => inE(pxx, pyy));
    }), '存檔重開文字在爆炸框內',
      items.map(i => i.str + '@' + i.transform[4].toFixed(0) + ',' +
        i.transform[5].toFixed(0)).join(' ') +
      ' box=' + JSON.stringify(finalBox));
    /* 真重開文件確認不報錯 */
    await js(`(async()=>{const a2=await window.api.readFilePath('/tmp/shout-545-saved.pdf');
      await window.AppBridge.openDocument('saved.pdf',a2.bytes,a2.path,false);})()`);
    await sleep(900);
    ok(await js(`window.AppBridge.pages.length`) === 1, '重開存檔文件正常');
  }
  ok(errs.length === 0, '無 console error', errs.slice(0, 3).join(' | '));
  console.log(`\nui-shout-545: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
