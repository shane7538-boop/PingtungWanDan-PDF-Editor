/* #498 箭頭殘影＋粗紅線無法選取回歸：
   箭頭/直線 PieceInfo 整顆往返（重開整支選取/移動/刪除，
   未改不疊畫、改/刪真擦舊線身與箭頭頭、同色才擦不誤刪
   鄰近線條）、箭頭壓在重疊圖片上刪除不傷圖片、
   命中距離與重疊圖片循環選取接線盤點。
   執行：node test/arrow-ghost-overlap-498-test.js */
const fs = require('fs'); const path = require('path');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
const ExportCore = require('../src/export-core.js');
const V8 = require('../src/v8-core.js');
const ROOT = path.join(__dirname, '..');
const fontBytes = fs.readFileSync(
  path.join(ROOT, 'assets/NotoSansTC-Regular.otf'));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

async function build(src, anns, extra) {
  const warnings = [];
  const out = await ExportCore.buildPdf({ PDFLib, fontkit, fontBytes,
    sources: [src], sourceFields: [[]],
    pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0, anns }],
    formValues: {}, metadata: {},
    onWarning: m => warnings.push(m), ...(extra || {}) });
  return { out, warnings };
}
async function contentOf(bytes) {
  const doc = await PDFLib.PDFDocument.load(bytes);
  const page = doc.getPage(0);
  const co = doc.context.lookup(
    page.node.get(PDFLib.PDFName.of('Contents')));
  const refs = co && co.asArray ? co.asArray() : [co];
  let text = '';
  for (const ref of refs) {
    try {
      text += new TextDecoder('latin1').decode(
        PDFLib.decodePDFRawStream(doc.context.lookup(ref)).decode()) +
        '\n';
    } catch (e) { /* ignore */ }
  }
  return text;
}
const shapesOf = async bytes =>
  V8.parseVectorPaths(await contentOf(bytes));
const redShapes = shapes => shapes.filter(sh => {
  const arr = sh.paint === 'fill' ? sh.fill : sh.stroke;
  return arr && Math.abs(arr[0] - 0.827) < 0.03 &&
    Math.abs(arr[1] - 0.184) < 0.03;
});

(async () => {
  const srcDoc = await PDFLib.PDFDocument.create();
  const helv = await srcDoc.embedFont(PDFLib.StandardFonts.Helvetica);
  const p0 = srcDoc.addPage([595, 842]);
  p0.drawText('Base text', { x: 60, y: 800, size: 14, font: helv });
  /* 藍線在箭頭包圍盒內：刪/移箭頭不可誤刪 */
  p0.drawLine({ start: { x: 120, y: 500 }, end: { x: 380, y: 500 },
    thickness: 2, color: PDFLib.rgb(0, 0, 1) });
  const src = await srcDoc.save();

  const arrow = { type: 'arrow', points: [[100, 600], [400, 600]],
    color: '#d32f2f', lineWidth: 12, opacity: 1, arrowStyle: 'solid' };
  const line = { type: 'line', points: [[100, 200], [300, 260]],
    color: '#1565c0', lineWidth: 3, opacity: 1 };
  let { out } = await build(src, [arrow, line]);
  let shapes = await shapesOf(out);
  check('存檔箭頭線身＋箭頭頭＋直線＋藍線共 4 形狀',
    shapes.length === 4, 'n=' + shapes.length);

  let restored = await ExportCore.readShapes(PDFLib, out);
  check('重開還原箭頭與直線整顆物件', restored.length === 2 &&
    restored[0].ann.type === 'arrow' &&
    restored[0].ann.lineWidth === 12 &&
    restored[1].ann.type === 'line',
    JSON.stringify(restored.map(r => r.ann.type)));
  check('還原箭頭帶舊範圍與舊資料',
    !!restored[0].ann._restoredRect &&
    !!restored[0].ann._restoredData &&
    ExportCore.shapeDataEquals(restored[0].ann,
      restored[0].ann._restoredData));

  /* 未修改再存：不重畫，形狀數不變 */
  ({ out } = await build(out, restored.map(r => r.ann)));
  shapes = await shapesOf(out);
  check('未修改再存不疊畫（仍 4 形狀）', shapes.length === 4,
    'n=' + shapes.length);
  restored = await ExportCore.readShapes(PDFLib, out);
  check('再存後仍可還原 2 物件', restored.length === 2);

  /* 移動箭頭：舊線身/箭頭頭真擦、新位置一支、藍線保留 */
  const moved = JSON.parse(JSON.stringify(restored[0].ann));
  moved.points = [[100, 300], [400, 300]];
  const keepLine = restored[1].ann;
  let res = await build(out, [moved, keepLine]);
  shapes = await shapesOf(res.out);
  const reds = redShapes(shapes);
  check('移動後紅形狀只剩新箭頭線身＋頭（2 個）',
    reds.length === 2 &&
    reds.every(sh => sh.bbox[1] < 340),
    JSON.stringify(reds.map(sh => sh.bbox.map(Math.round))));
  check('移動箭頭不誤刪包圍盒內藍線',
    shapes.some(sh => sh.stroke && sh.stroke[2] === 1 &&
      Math.round(sh.bbox[1]) === 500));
  check('移動無警告', res.warnings.length === 0,
    res.warnings.join(';'));

  /* 線寬 12 改 0.1（wang 路徑）：舊粗箭頭真擦、細箭頭寫入 */
  restored = await ExportCore.readShapes(PDFLib, out);
  const thin = JSON.parse(JSON.stringify(restored[0].ann));
  thin.lineWidth = 0.1;
  res = await build(out, [thin, restored[1].ann]);
  shapes = await shapesOf(res.out);
  reds.length = 0; reds.push(...redShapes(shapes));
  check('線寬改 0.1 後只剩細箭頭（線身 0.1）',
    reds.length === 2 &&
    reds.some(sh => Math.abs(sh.lineWidth - 0.1) < 1e-9),
    JSON.stringify(reds.map(sh => sh.lineWidth)));

  /* 刪除箭頭（cover 路徑）：線身與箭頭頭全真擦、無白塊、
     直線與藍線保留、物件資料不再還原箭頭 */
  restored = await ExportCore.readShapes(PDFLib, out);
  const r = restored[0].ann._restoredRect;
  const cover = { type: 'cover', text: '', size: 12,
    color: '#000000', bg: 'transparent', _eraseRestored: true,
    _eraseCover: true, _eraseShape: true,
    _eraseColor: restored[0].ann.color,
    _eraseShapeData: restored[0].ann._restoredData,
    x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 };
  res = await build(out, [cover, restored[1].ann]);
  shapes = await shapesOf(res.out);
  check('刪除箭頭後紅形狀 0 個（無殘影）',
    redShapes(shapes).length === 0,
    'n=' + shapes.length);
  check('刪除箭頭不誤刪直線與藍線', shapes.length === 2,
    'n=' + shapes.length);
  const afterDel = await ExportCore.readShapes(PDFLib, res.out);
  check('刪除後只還原直線', afterDel.length === 1 &&
    afterDel[0].ann.type === 'line');
  const delContent = await contentOf(res.out);
  check('刪除 cover 不寫入白塊矩形',
    !/1 1 1 rg/.test(delContent));

  /* 箭頭壓在兩張重疊圖片上（wang 測試檔情境）：刪箭頭後
     兩張圖片仍在（Do 兩次），紅向量全消失 */
  const img1 = { type: 'image', dataUrl: PNG_1PX,
    x: 0, y: 390, w: 595, h: 335, opacity: 1 };
  const img2 = { type: 'image', dataUrl: PNG_1PX,
    x: 0, y: 390, w: 595, h: 335, opacity: 1 };
  ({ out } = await build(src, [img1, img2, arrow]));
  let content = await contentOf(out);
  check('重疊圖片＋箭頭存檔（Do 兩次）',
    (content.match(/ Do/g) || []).length >= 2);
  restored = await ExportCore.readShapes(PDFLib, out);
  check('圖片上箭頭可還原', restored.length === 1);
  const rr = restored[0].ann._restoredRect;
  const cover2 = { ...cover, x: rr.x - 1, y: rr.y - 1,
    w: rr.w + 2, h: rr.h + 2 };
  res = await build(out, [cover2]);
  content = await contentOf(res.out);
  shapes = await shapesOf(res.out);
  check('刪圖片上箭頭後圖片仍在、紅形狀消失',
    (content.match(/ Do/g) || []).length >= 2 &&
    redShapes(shapes).length === 0);

  /* 刪除重疊圖片真移除放置：刪上層（occurrence 1）留下層、
     刪下層（occurrence 0）留上層，不靠背景貼片白蓋 */
  ({ out } = await build(src, [img1, img2]));
  const imgCover = occ => ({ type: 'image', dataUrl: PNG_1PX,
    _eraseCover: true, _eraseImageName: 'x',
    _eraseImageRect: { x: 0, y: 390, w: 595, h: 335 },
    _eraseImageOccurrence: occ,
    x: 0, y: 390, w: 595, h: 335, opacity: 1 });
  res = await build(out, [imgCover(1)]);
  content = await contentOf(res.out);
  check('刪上層重疊圖真移除一張放置',
    (content.match(/ Do/g) || []).length === 1,
    'Do=' + (content.match(/ Do/g) || []).length);
  res = await build(out, [imgCover(0)]);
  content = await contentOf(res.out);
  check('刪下層重疊圖真移除一張放置',
    (content.match(/ Do/g) || []).length === 1,
    'Do=' + (content.match(/ Do/g) || []).length);

  /* 壓平模式不嵌入物件資料，但箭頭內容仍在 */
  res = await build(src, [arrow], { flattenAll: true });
  check('壓平不還原箭頭物件、內容形狀仍在',
    (await ExportCore.readShapes(PDFLib, res.out)).length === 0 &&
    redShapes(await shapesOf(res.out)).length === 2);

  /* 接線盤點：命中距離、循環選取、預覽遮罩、載入還原 */
  const app = fs.readFileSync(
    path.join(ROOT, 'src/renderer/app.js'), 'utf8');
  const ux = fs.readFileSync(
    path.join(ROOT, 'src/renderer/ux.js'), 'utf8');
  check('箭頭命中以線段距離為準', app.includes('function annHitAt') &&
    app.includes('annHitAt(anns[i], px, py)'));
  check('重開載入還原箭頭（開檔＋合併）',
    (app.match(/src\.shapes/g) || []).length >= 2 &&
    app.includes('readShapes'));
  check('刪除/移動預覽只遮舊幾何', app.includes('drawShapeMask') &&
    app.includes('_eraseShapeData'));
  check('未改還原箭頭不重畫', app.includes('shapeUnchanged(a)'));
  check('圖片命中交循環選取', app.includes('圖片重疊') &&
    ux.includes('imagePickCycle') &&
    ux.includes('再點同位置切換下一張'));
  check('循環候選含來源圖片且排除已代表/已刪除',
    ux.includes('represented(im)') &&
    ux.includes('erasedImageRect(page, im)'));

  console.log(pass + ' pass, ' + fail + ' fail');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
