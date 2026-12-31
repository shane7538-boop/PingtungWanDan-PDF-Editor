/* #474 檔名與狀態同步守門（靜態；真實滑鼠/鍵盤路徑見
   test/ui-doc-name-state-474-test.js）：
   1) 預設檔名以目前文件檔名為準、不用內嵌標題，空後綴不加「-編輯後」；
   2) 標題列唯一同步點 updateDocTitle（檔名+頁數+星號）；
   3) snapshot 無 markDirty 副作用，復原依已存簽名重算星號；
   4) 另存成功 adoptSavedFile 同步頁籤/標題/路徑（含無來源文件）。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
const v6 = fs.readFileSync(path.join(ROOT, 'src/renderer/v6.js'), 'utf8');
const v8 = fs.readFileSync(path.join(ROOT, 'src/renderer/v8.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n); } };

/* 1) 預設檔名 */
ok(app.includes('function currentDocBaseName()') &&
   app.includes("(d && d.name) || (sources[0] && sources[0].name)"),
  '預設檔名先用目前文件檔名');
ok(!app.includes("const base = metadata.title ||"),
  '不再以內嵌標題為預設檔名（舊標題串名真因）');
ok(app.includes("suffix == null ? '-編輯後' : suffix"),
  "空後綴 '' 不加「-編輯後」（轉 Word/Excel 同名）");
for (const ext of ['docx', 'xlsx', 'csv', 'pptx', 'html', 'txt'])
  ok(app.includes("defaultSaveName('').replace(/\\.pdf$/, '." + ext + "')"),
    '轉 ' + ext + ' 走同名預設檔名');

/* 2) 標題同步 */
ok(app.includes('function updateDocTitle()') &&
   app.includes("d.name + '（' + pages.length + ' 頁）'"),
  '標題=檔名+目前頁數+星號唯一同步點');
ok((app.match(/updateDocTitle\(\)/g) || []).length >= 5,
  'refreshAll/buildThumbs/切分頁/存檔改名都同步標題');
ok(!app.includes("$('#docname').textContent = d.name"),
  '不再只在切分頁時寫一次標題（插頁頁數停舊值真因）');

/* 3) dirty / 復原 */
const snapBody = app.slice(app.indexOf('function snapshot()'),
  app.indexOf('/* #413'));
ok(!snapBody.includes('markDirty()'),
  'snapshot 無 markDirty 副作用（復原星號清不掉真因）');
ok(app.includes('function recomputeDirty()') &&
   app.includes('currentStateKey() !== d._savedKey'),
  '復原/重做依已存簽名重算星號');
ok(app.includes('docs[activeDoc]._savedKey = currentStateKey()'),
  '存檔成功記已存簽名');
ok(app.includes('d._savedKey = stateKeyFor(d.pages'),
  '開啟文件記已存簽名');
ok(app.includes('markDirty(); // #474 編輯前先記歷史'),
  'pushHistory 標未存');

/* 4) 另存改名同步 */
ok(app.includes('function adoptSavedFile(saved)') &&
   app.includes('d.name = name; d.path = filePath;'),
  '另存同步文件名稱與路徑（含無來源文件）');
ok((app.match(/adoptSavedFile\(saved\)/g) || []).length >= 3,
  '一般另存/最佳化/增量另存都同步改名');
ok(v8.includes('B.docs[B.activeDoc].path'),
  '無來源文件另存後 Ctrl+S 原地存');
ok(v6.includes('|| d.path || null'),
  '工作階段保存無來源已存文件路徑');

console.log(`doc-name-state-474: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
