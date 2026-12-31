/* #472 圖章存檔後無法刪除：圖章物件往返（PieceInfo）＋
   重開刪除/移動真擦舊文字與邊框＋舊版壓平圖章刪除路徑。
   執行：node test/stamp-delete-472-test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
const ExportCore = require('../src/export-core.js');
const V8Core = require('../src/v8-core.js');
const TableCore = require('../src/table-core.js');
let n = 0;
const ok = (c, m) => { assert(c, m); n++; console.log('  PASS', m); };

async function textOf(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const page = await doc.getPage(1);
  const tc = await page.getTextContent();
  return tc.items.map(i => i.str).join(' ');
}
async function shapesIn(bytes, rect) {
  const doc = await PDFLib.PDFDocument.load(bytes);
  const page = doc.getPage(0);
  const contents = doc.context.lookup(
    page.node.get(PDFLib.PDFName.of('Contents')));
  const refs = contents && contents.asArray
    ? contents.asArray() : [page.node.get(PDFLib.PDFName.of('Contents'))];
  let shapes = [];
  for (const ref of refs) {
    const stream = doc.context.lookup(ref);
    if (!stream || !PDFLib.decodePDFRawStream) continue;
    const decoded = PDFLib.decodePDFRawStream(stream).decode();
    let text = '';
    for (let i = 0; i < decoded.length; i += 8192)
      text += String.fromCharCode.apply(null, decoded.subarray(i, i + 8192));
    shapes = shapes.concat(V8Core.parseVectorPaths(text));
  }
  return shapes.filter(sh => sh.bbox &&
    sh.bbox[0] >= rect.x - 2 && sh.bbox[1] >= rect.y - 2 &&
    sh.bbox[0] + sh.bbox[2] <= rect.x + rect.w + 2 &&
    sh.bbox[1] + sh.bbox[3] <= rect.y + rect.h + 2);
}
const count = (s, sub) => s.split(sub).length - 1;

(async () => {
  const fontBytes = fs.readFileSync(
    path.join(__dirname, '..', 'assets', 'NotoSansTC-Regular.otf'));
  const srcDoc = await PDFLib.PDFDocument.create();
  const helv = await srcDoc.embedFont(PDFLib.StandardFonts.Helvetica);
  const p0 = srcDoc.addPage([595, 842]);
  p0.drawText('Hello original text', { x: 60, y: 760, size: 16, font: helv });
  const src = await srcDoc.save();
  const stamp = { id: 1, type: 'stamp', text: '退回修正',
    x: 380, y: 700, w: 150, h: 56, size: 20, color: '#c62828',
    borderColor: '#c62828', shape: 'rect', borderStyle: 'double',
    lineWidth: 2.5, stampId: 'rejected', opacity: 1 };
  const table = TableCore.create(60, 420, 300, 90, 2, 2, 'grid');
  table.id = 2; table.cells[0][0].text = '項目';
  const build = (sources, anns, extra) => ExportCore.buildPdf(
    Object.assign({ PDFLib, fontkit, fontBytes, sources,
      pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0, anns }],
      formValues: {}, metadata: {}, flattenForms: false }, extra || {}));

  /* 蓋章存檔：內容文字＋圖章物件資料都在，表格物件不被覆蓋 */
  const out1 = await build([src], [stamp, table]);
  const t1 = await textOf(out1);
  ok(t1.includes('退回修正') && t1.includes('Hello original text'),
    '存檔後圖章文字與原文可擷取');
  const restored = await ExportCore.readStamps(PDFLib, out1);
  ok(restored.length === 1 && restored[0].ann.text === '退回修正' &&
    restored[0].ann._restoredRect.x === 380,
    '重開讀回圖章物件（整顆可選取/刪除）');
  ok((await ExportCore.readTables(PDFLib, out1)).length === 1,
    '圖章與表格 PieceInfo 共存不互蓋');
  ok((await shapesIn(out1, stamp)).length >= 2,
    '存檔後邊框向量存在（雙框）');

  /* 重開未修改再存：不疊字、不疊框、物件仍在 */
  const ra = Object.assign({ id: 3 }, restored[0].ann);
  const out2 = await build([out1], [ra]);
  const t2 = await textOf(out2);
  ok(count(t2, '退回修正') === 1, '未修改再存圖章文字不疊字');
  ok((await shapesIn(out2, stamp)).length ===
     (await shapesIn(out1, stamp)).length, '未修改再存邊框不疊框');
  ok((await ExportCore.readStamps(PDFLib, out2)).length === 1,
    '二次往返圖章物件保留');

  /* 重開刪除（deleteSelected 留的擦除 cover）：文字與邊框真消失 */
  const cover = { id: 4, type: 'cover', text: '', size: 12,
    color: '#000000', bg: '#ffffff', _eraseRestored: true,
    x: stamp.x - 1, y: stamp.y - 1, w: stamp.w + 2, h: stamp.h + 2 };
  const outDel = await build([out1], [cover]);
  const tDel = await textOf(outDel);
  ok(!tDel.includes('退回修正'), '刪除後存檔圖章文字擷取不到');
  ok(tDel.includes('Hello original text'), '刪除圖章不傷原文');
  ok((await shapesIn(outDel, stamp)).length === 0,
    '刪除後存檔邊框向量真移除（非白底遮蓋）');
  ok((await ExportCore.readStamps(PDFLib, outDel)).length === 0,
    '刪除後圖章物件不再讀回');

  /* 重開移動：舊處文字/邊框消失、新處一顆、物件位置更新 */
  const moved = Object.assign({ id: 5 }, restored[0].ann, { x: 80, y: 560 });
  const outMove = await build([out1], [moved]);
  const tMove = await textOf(outMove);
  ok(count(tMove, '退回修正') === 1, '移動後圖章文字只有一顆');
  ok((await shapesIn(outMove, stamp)).length === 0,
    '移動後舊處邊框真移除');
  const movedBack = await ExportCore.readStamps(PDFLib, outMove);
  ok(movedBack.length === 1 && movedBack[0].ann.x === 80,
    '移動後圖章物件位置更新');

  /* 舊版壓平存檔（無物件資料）：文字區塊擦除＋邊框向量刪除
     （UI 舊圖章辨認/刪除走的底層路徑）整顆消失 */
  const outFlat = await build([src], [stamp],
    { flattenAll: true, flattenForms: true });
  ok((await ExportCore.readStamps(PDFLib, outFlat)).length === 0,
    '壓平不嵌入圖章物件（定版）');
  const flatShapes = await shapesIn(outFlat, stamp);
  ok(flatShapes.length >= 2, '舊版壓平圖章邊框為向量形狀');
  const eraseBlock = { id: 6, type: 'textblock', text: '', cover: true,
    x: 415, y: 718, w: 80, h: 25, size: 20, color: '#c62828',
    bg: 'transparent', preserveBackground: true,
    eraseRect: { x: 413, y: 716, w: 84, h: 29 } };
  const outLegacyDel = await ExportCore.buildPdf({
    PDFLib, fontkit, fontBytes, sources: [outFlat],
    pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0,
      anns: [eraseBlock],
      vectorEdits: flatShapes.map(sh => ({ index: sh.index, delete: true })) }],
    formValues: {}, metadata: {}, flattenForms: false });
  const tLegacy = await textOf(outLegacyDel);
  ok(!tLegacy.includes('退回修正') &&
    tLegacy.includes('Hello original text'),
    '舊圖章刪除後文字消失、原文保留');
  ok((await shapesIn(outLegacyDel, stamp)).length === 0,
    '舊圖章刪除後邊框消失');

  /* 未存檔圖章（一般註解）刪除不回歸：不放 ann 就沒有圖章 */
  const outNone = await build([src], []);
  ok(!(await textOf(outNone)).includes('退回修正'),
    '未存檔圖章刪除後存檔無圖章');

  console.log(`\nstamp-delete-472-test: ${n} passed, 0 failed`);
})().catch(e => { console.error(e); process.exit(1); });
