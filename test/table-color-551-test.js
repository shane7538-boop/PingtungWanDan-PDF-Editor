/* #551 表格框線顏色/底色：套用範圍×顏色、底色透明/自訂、
   存檔重開與匯出向量顏色一致。選取層遮住的 UI 像素見
   test/ui-table-color-551-test.js。 */
'use strict';
const fs = require('fs'); const path = require('path');
const T = require('../src/table-core.js');
const ExportCore = require('../src/export-core.js');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
let n = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL ' + m); process.exit(1); } n++; console.log('PASS ' + m); };
const allKeys = t => { const k = []; t.cells.forEach((row, r) =>
  row.forEach((c, c2) => { if (!c.covered) k.push(T.key(r, c2)); })); return k; };
const RED = { style: 'solid', width: 1.5, color: '#ff0000' };

/* 套用範圍每一種 */
for (const scope of ['all', 'outer', 'inner', 'top', 'bottom', 'left', 'right']) {
  const t = T.create(80, 560, 400, 180, 3, 4, 'grid');
  T.applyBorders(t, allKeys(t), scope, RED);
  const topRed = t.cells[0][0].borders.top.color === '#ff0000';
  const innerRed = t.cells[1][1].borders.top.color === '#ff0000';
  const leftRed = t.cells[1][0].borders.left.color === '#ff0000';
  const rightRed = t.cells[1][3].borders.right.color === '#ff0000';
  const botRed = t.cells[2][1].borders.bottom.color === '#ff0000';
  const expect = { all: [1,1,1,1,1], outer: [1,0,1,1,1], inner: [0,1,0,0,0],
    top: [1,0,0,0,0], bottom: [0,0,0,0,1], left: [0,0,1,0,0],
    right: [0,0,0,1,0] }[scope].map(Boolean);
  ok(JSON.stringify([topRed, innerRed, leftRed, rightRed, botRed]) ===
    JSON.stringify(expect), '套用範圍 ' + scope + ' 框線顏色正確');
}
{ const t = T.create(80, 560, 400, 180, 3, 4, 'grid');
  T.applyBorders(t, allKeys(t), 'none', RED);
  ok(t.cells[1][1].borders.top.style === 'none', '無框線');
  T.applyBorders(t, allKeys(t), 'all', RED);
  ok(t.cells[1][1].borders.top.style === 'solid' &&
    t.cells[1][1].borders.top.color === '#ff0000', '無框線後全部恢復紅色'); }

/* 單格選取改色只影響該格（鄰格共用邊鏡像一致） */
{ const t = T.create(80, 560, 400, 180, 3, 4, 'grid');
  T.applyBorders(t, ['1,1'], 'all', RED);
  T.setCellProps(t, ['1,1'], { bg: '#fff59d' });
  ok(t.cells[1][1].bg === '#fff59d' && t.cells[0][0].bg !== '#fff59d',
    '單格底色只改該格');
  ok(t.cells[1][1].borders.right.color === '#ff0000' &&
    t.cells[1][2].borders.left.color === '#ff0000', '共用邊鏡像同色'); }

/* 底色自訂/透明 */
{ const t = T.create(80, 560, 400, 180, 2, 2, 'grid');
  T.setCellProps(t, allKeys(t), { bg: '#c8e6c9' });
  ok(t.cells[0][0].bg === '#c8e6c9', '底色自訂綠');
  T.setCellProps(t, allKeys(t), { bg: null });
  ok(t.cells[0][0].bg === null, '底色透明'); }

/* 存檔重開 + 匯出向量 */
(async () => {
  const fontBytes = fs.readFileSync(
    path.join(__dirname, '..', 'assets', 'NotoSansTC-Regular.otf'));
  const srcDoc = await PDFLib.PDFDocument.create();
  srcDoc.addPage([595, 842]);
  const srcBytes = await srcDoc.save();
  const ann = T.create(80, 560, 420, 180, 3, 4, 'grid');
  ann.cells[0][0].text = '項目';
  T.applyBorders(ann, allKeys(ann), 'all', RED);
  T.setCellProps(ann, allKeys(ann), { bg: '#c8e6c9' });
  const out = await ExportCore.buildPdf({
    PDFLib, fontkit, fontBytes, sources: [srcBytes],
    pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0,
      anns: [Object.assign({ id: 1 }, ann)] }],
    formValues: {}, metadata: {}, flattenForms: false });
  const restored = await ExportCore.readTables(PDFLib, out);
  ok(restored.length === 1, '存檔重開表格讀回');
  const ra = restored[0].ann;
  ok(ra.cells[0][0].borders.top.color === '#ff0000' &&
    ra.cells[2][3].borders.bottom.color === '#ff0000', '重開框線紅色保留');
  ok(ra.cells[1][1].bg === '#c8e6c9', '重開底色綠保留');
  /* 匯出內容串流含紅色描邊與綠色填色運算子 */
  const doc = await PDFLib.PDFDocument.load(out);
  const page = doc.getPages()[0];
  const contents = page.node.Contents();
  let stream = '';
  const refs = contents.asArray ? contents.asArray() : [contents];
  for (const ref of refs) {
    const s = doc.context.lookup(ref);
    try { stream += Buffer.from(PDFLib.decodePDFRawStream(s).decode()).toString('latin1'); }
    catch (e) { if (s && s.getContentsString) stream += s.getContentsString(); }
  }
  ok(/1 0 0 RG/.test(stream), '匯出向量含紅色框線');
  ok(/0\.7843|0\.784/.test(stream) && / rg/.test(stream), '匯出向量含綠色底色填色');
  console.log(`\ntable-color-551-test: ${n} passed, 0 failed`);
})().catch(e => { console.error(e); process.exit(1); });
