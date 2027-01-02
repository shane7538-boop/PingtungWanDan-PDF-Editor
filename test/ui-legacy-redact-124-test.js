/* #124 舊遮蔽檔檢查 UI 真實輸入測試（sendInputEvent 真實滑鼠）：
   自產舊遮蔽檔（黑框下藏字＋註解＋metadata＋附件）→ 開檔自動提示
   「N 個舊黑框、M 處殘留」→ 真實點「重新清乾淨」→ 另存新檔
   （noOverwrite＋保護原檔，原檔不覆寫）→ 驗證通過對話框 →
   重開清乾淨檔不再跳提示、擷取不到秘密、框外公開保留；
   再真實點「保護 → 檢查舊遮蔽檔」手動檢查顯示無殘留。
   xvfb-run -a npx electron --no-sandbox test/ui-legacy-redact-124-test.js */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const SECRET = 'SECRETTEST12345';
const OLD = '/tmp/legacy-redact-old.pdf';
const CLEANED = '/tmp/legacy-redact-cleaned.pdf';
app.commandLine.appendSwitch('no-sandbox'); app.disableHardwareAcceleration();
let store = { prefs: { uiLanguage: 'zh-Hant' } };
let savedOpts = null, savedName = null;
ipcMain.handle('read-file-path', async (_e, p) => fs.existsSync(p)
  ? { name: path.basename(p), path: p, bytes: new Uint8Array(fs.readFileSync(p)) } : null);
ipcMain.handle('store-get', async () => store);
ipcMain.handle('store-set', async (_e, d) => { store = Object.assign({}, store, d); return store; });
ipcMain.handle('read-font', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'))));
ipcMain.handle('read-icc', async () => new Uint8Array(fs.readFileSync(path.join(ROOT, 'assets/sRGB.icc'))));
ipcMain.handle('pending-open', async () => null);
ipcMain.handle('app-version', async () => 'test');
ipcMain.handle('save-file', async (_e, bytes, defaultName, opts) => {
  savedName = defaultName; savedOpts = opts || {};
  fs.writeFileSync(CLEANED, Buffer.from(bytes));
  return CLEANED;
});
for (const ch of ['save-pdf', 'clipboard-read', 'clipboard-write-text',
  'clipboard-write-image', 'rust-engine', 'llm-chat', 'llm-test', 'print-pdf',
  'check-update', 'open-files', 'open-pdf', 'window-control', 'model-status'])
  ipcMain.handle(ch, async () => null);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (n, ok, d) => { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };

async function extract(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const tc = await (await doc.getPage(1)).getTextContent();
  return tc.items.map(it => it.str).join(' ');
}
function rawHasSecret(bytes) {
  return Buffer.from(bytes).toString('latin1').includes(SECRET);
}

(async () => {
  await app.whenReady();
  const L = require('@cantoo/pdf-lib');
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const pg = doc.addPage([595, 842]);
  pg.drawText(SECRET, { x: 60, y: 760, size: 16, font });
  pg.drawText('PUBLIC KEEP THIS LINE', { x: 60, y: 720, size: 16, font });
  pg.drawRectangle({ x: 55, y: 750, width: 230, height: 30, color: L.rgb(0, 0, 0) });
  const ctx = doc.context;
  pg.node.set(L.PDFName.of('Annots'), ctx.obj([
    ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text',
      Rect: [60, 752, 84, 776], Contents: L.PDFString.of(SECRET + ' ANNOT') }))
  ]));
  doc.setTitle(SECRET + ' old title');
  await doc.attach(Buffer.from(SECRET), SECRET + '.txt');
  fs.writeFileSync(OLD, await doc.save());
  const oldBefore = fs.readFileSync(OLD);

  const win = new BrowserWindow({ width: 1900, height: 1100, show: true,
    webPreferences: { preload: path.join(ROOT, 'src/preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  await win.loadFile(path.join(ROOT, 'src/renderer/index.html'));
  const js = s => win.webContents.executeJavaScript(s);
  const wc = win.webContents;
  const mouse = (type, x, y) => wc.sendInputEvent(
    { type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  const clickAt = async (x, y) => {
    mouse('mouseMove', x, y); mouse('mouseDown', x, y);
    await sleep(70); mouse('mouseUp', x, y); await sleep(500);
  };
  const modalState = () => js(`(()=>{const back=document.getElementById('modal-back');
    const ok=document.getElementById('modal-ok');const r=ok.getBoundingClientRect();
    return {open:!back.hidden,title:document.getElementById('modal-title').textContent,
      body:document.getElementById('modal-body').textContent,
      okText:ok.textContent,x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  const waitModal = async (needle) => {
    for (let i = 0; i < 40; i++) {
      const m = await modalState();
      if (m.open && m.body.includes(needle)) return m;
      await sleep(250);
    }
    return modalState();
  };

  await sleep(1600);
  await js(`(async()=>{const a=await window.api.readFilePath('${OLD}');
    await window.AppBridge.openDocument('legacy-redact-old.pdf',a.bytes,a.path,false);})()`);

  /* 開檔自動提示 */
  let m = await waitModal('舊黑框');
  check('開檔自動跳提示舊黑框與殘留數',
    m.open && /偵測到 1 個舊黑框、框下還有 \d+ 處殘留文字/.test(m.body),
    m.body.slice(0, 90));
  check('提示按鈕是「重新清乾淨」', m.okText === '重新清乾淨', m.okText);
  check('提示明說另存不覆寫原檔', m.body.includes('不覆寫原檔'));

  /* 真實點重新清乾淨 */
  await clickAt(m.x, m.y);
  m = await waitModal('驗證通過');
  check('清完顯示驗證通過', m.open && m.body.includes('驗證通過：框下殘留已清除'),
    m.body.slice(0, 90));
  check('另存走 noOverwrite 且保護原檔路徑',
    savedOpts && savedOpts.noOverwrite === true &&
    (savedOpts.protectPaths || []).includes(OLD), JSON.stringify(savedOpts));
  check('預設檔名帶遮蔽清乾淨', /遮蔽清乾淨\.pdf$/.test(savedName || ''), savedName);
  check('原檔未被覆寫', fs.readFileSync(OLD).equals(oldBefore));
  await clickAt(m.x, m.y); // 確定關閉結果框
  await sleep(400);

  /* 清乾淨檔內容驗證 */
  const cleanedBytes = new Uint8Array(fs.readFileSync(CLEANED));
  const text = await extract(cleanedBytes);
  check('重開擷取不到秘密', !text.includes(SECRET), text);
  check('框外公開文字保留', text.includes('PUBLIC KEEP THIS LINE'), text);
  check('全檔原始 bytes 無秘密（註解/metadata/附件已清）',
    !rawHasSecret(cleanedBytes));

  /* 重開清乾淨檔：不再跳提示 */
  await js(`(async()=>{const a=await window.api.readFilePath('${CLEANED}');
    await window.AppBridge.openDocument('legacy-redact-cleaned.pdf',a.bytes,a.path,false);})()`);
  await sleep(1800);
  m = await modalState();
  check('重開清乾淨檔不跳提示', !m.open, m.body.slice(0, 60));

  /* 手動：真實點保護分頁 → 檢查舊遮蔽檔 */
  const tab = await js(`(()=>{const e=document.querySelector('.tab[data-tab="protect"]');
    const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  await clickAt(tab.x, tab.y);
  const btn = await js(`(()=>{const e=document.querySelector('[data-act="checkLegacyRedact"]');
    if(!e) return null;const r=e.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2,label:e.textContent.trim(),
      visible:r.width>0&&r.height>0};})()`);
  check('保護區有「檢查舊遮蔽檔」按鈕且可見',
    !!btn && btn.visible && btn.label.includes('檢查舊遮蔽檔'),
    JSON.stringify(btn));
  await clickAt(btn.x, btn.y);
  m = await waitModal('框下沒有殘留文字');
  check('手動檢查顯示黑框下無殘留',
    m.open && m.body.includes('框下沒有殘留文字'), m.body.slice(0, 90));
  await clickAt(m.x, m.y);

  const pass = results.filter(Boolean).length;
  console.log(`\nui-legacy-redact-124: ${pass} pass, ${results.length - pass} fail`);
  app.exit(results.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); app.exit(1); });
