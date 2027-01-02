/* #124 遮蔽外洩回歸測試（自產測試 PDF）：
   標記未套用直接存檔、套用後保留註解、來源註解/表單/OCR、
   部分遮蔽、旋轉/裁切頁、多頁共享內容串流，逐一驗證
   存檔重開後擷取不到原文、框外文字保留；
   圖片/表單物件重疊時 fail-closed 拒絕匯出。 */
const fs = require('fs');
const path = require('path');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
const ExportCore = require('../src/export-core.js');
const RedactCore = require('../src/redact-core.js');
const ContentRewrite = require('../src/content-rewrite.js');

const ROOT = path.join(__dirname, '..');
const fontBytes = fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'));
const SECRET = 'SECRETTEST12345';
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, detail || ''); }
}

async function extract(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(),
    cMapUrl: path.join(ROOT, 'node_modules/pdfjs-dist/cmaps') + '/',
    cMapPacked: true }).promise;
  const pageTexts = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    pageTexts.push(tc.items.map(it => it.str).join(' '));
  }
  return pageTexts;
}
/* 列舉輸出全部物件（字典字串＋解壓串流），查孤兒物件殘留 */
async function allObjectText(bytes) {
  const doc = await PDFLib.PDFDocument.load(bytes);
  let out = '';
  doc.context.enumerateIndirectObjects().forEach(([ref, obj]) => {
    try { out += String(obj.toString()) + '\n'; } catch (e) { /* */ }
    if (obj.getContents) {
      try {
        out += Buffer.from(PDFLib.decodePDFRawStream(obj).decode())
          .toString('latin1') + '\n';
      } catch (e) { /* */ }
    }
  });
  return out;
}
async function makeSrc(opts) {
  opts = opts || {};
  const doc = await PDFLib.PDFDocument.create();
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const p = doc.addPage([595, 842]);
  p.drawText(SECRET, { x: 60, y: 760, size: 16, font });
  p.drawText('PUBLIC KEEP THIS LINE', { x: 60, y: 720, size: 16, font });
  if (opts.rotation) p.setRotation(PDFLib.degrees(opts.rotation));
  if (opts.crop) p.setCropBox(40, 40, 500, 760);
  if (opts.annot) {
    const dict = doc.context.obj({
      Type: 'Annot', Subtype: 'Text', Rect: [60, 752, 84, 776],
      Contents: PDFLib.PDFString.of(SECRET + ' ANNOT'),
      T: PDFLib.PDFString.of('tester')
    });
    const ref = doc.context.register(dict);
    const dict2 = doc.context.obj({
      Type: 'Annot', Subtype: 'Text', Rect: [60, 400, 84, 424],
      Contents: PDFLib.PDFString.of('PUBLIC ANNOT KEEP'),
      T: PDFLib.PDFString.of('tester')
    });
    const ref2 = doc.context.register(dict2);
    p.node.set(PDFLib.PDFName.of('Annots'), doc.context.obj([ref, ref2]));
  }
  const p2 = doc.addPage([595, 842]);
  p2.drawText(SECRET, { x: 60, y: 760, size: 16, font });
  p2.drawText('PAGE2 PUBLIC', { x: 60, y: 720, size: 16, font });
  return doc.save();
}
const RECT = { x: 55, y: 750, w: 230, h: 30 };
function build(src, pages, extra) {
  return ExportCore.buildPdf(Object.assign({
    PDFLib, fontkit, fontBytes, sources: [src], sourceFields: [[]],
    pages, formValues: {}, metadata: {}
  }, extra || {}));
}
const pg = (anns, extra) => Object.assign(
  { src: 0, srcIndex: 0, blank: false, rot: 0, anns }, extra || {});

(async () => {
  console.log('== redact-core 幾何/清除 ==');
  check('annRect text yTop', (() => {
    const r = RedactCore.annRect({ type: 'text', text: 'a\nb', x: 10, yTop: 100, w: 50, size: 10 });
    return r.x === 10 && r.w === 50 && Math.abs(r.y - 73) < 1;
  })());
  check('annRect rects/points/callout', (() => {
    const a = RedactCore.annRect({ type: 'highlight', rects: [{ x: 0, y: 0, w: 10, h: 5 }, { x: 20, y: 8, w: 10, h: 5 }] });
    const b = RedactCore.annRect({ type: 'callout', x: 100, y: 100, w: 80, h: 40, points: [[10, 10], [100, 120]] });
    return a.w === 30 && a.h === 13 && b.x === 10 && b.y === 10;
  })());
  const scrub = RedactCore.scrubAnns([
    { type: 'textblock', text: SECRET, x: 60, y: 752, w: 200, h: 24 },
    { type: 'table', x: 200, y: 700, w: 300, h: 100 },
    { type: 'text', text: 'KEEP', x: 60, yTop: 420, w: 100, size: 14 },
    { type: 'redact', ...RECT }
  ], [RECT]);
  check('scrub 移除重疊文字區塊與部分重疊表格、保留框外與遮蔽框',
    scrub.removed.length === 2 && scrub.kept.length === 2);
  check('pdfRectToViewRect 旋轉 0/90/180/270', (() => {
    const vs = rot => ({ baseW: 595, baseH: 842, ox: 0, oy: 0, rot });
    const r0 = RedactCore.pdfRectToViewRect(RECT, vs(0));
    const r90 = RedactCore.pdfRectToViewRect(RECT, vs(90));
    const r180 = RedactCore.pdfRectToViewRect(RECT, vs(180));
    const r270 = RedactCore.pdfRectToViewRect(RECT, vs(270));
    return r0.x === 55 && r0.y === 842 - 780 && r90.x === 750 && r90.y === 55 &&
      r180.x === 595 - 285 && r180.y === 750 && r270.x === 842 - 780 && r270.y === 595 - 285;
  })());
  check('pdfRectToViewRect 裁切偏移', (() => {
    const r = RedactCore.pdfRectToViewRect(RECT,
      { baseW: 500, baseH: 760, ox: 40, oy: 40, rot: 0 });
    return r.x === 15 && r.y === 760 - (780 - 40);
  })());

  console.log('== content-rewrite 嚴格模式 ==');
  const content = 'BT /F1 16 Tf 60 760 Td (PUBLIC ) Tj (SECRETTEST12345) Tj ET';
  const rw = ContentRewrite.rewriteContent(content,
    { strictEraseRects: [{ x: 130, y: 750, w: 200, h: 30 }] });
  check('嚴格移除重疊運算子、保留同行框外運算子',
    !rw.content.includes(SECRET) && rw.content.includes('PUBLIC') &&
    rw.erasedPerStrictRect[0] === 1, rw.content);
  const rw2 = ContentRewrite.rewriteContent(
    'q 100 0 0 50 60 740 cm /Im1 Do Q',
    { strictEraseRects: [RECT] });
  check('圖片物件重疊回報 strictPlacements',
    rw2.strictPlacements.length === 1);

  console.log('== 未套用直接存檔（來源文字真移除）==');
  const src = await makeSrc();
  let out = await build(src, [
    pg([{ type: 'redact', ...RECT }]),
    { src: 0, srcIndex: 1, blank: false, rot: 0, anns: [] }
  ]);
  let texts = await extract(out);
  check('重開擷取不到原文', !texts[0].includes(SECRET), texts[0]);
  check('框外文字保留可擷取', texts[0].includes('PUBLIC KEEP THIS LINE'));
  check('未遮蔽頁原文保留（不誤刪共享資源）', texts[1].includes(SECRET));
  check('全部物件無原文殘留', !(await allObjectText(out)).includes(SECRET + ' ANNOT'));

  console.log('== 同頁重疊註解清除（#124 實機路徑）==');
  out = await build(src, [pg([
    { type: 'redact', ...RECT },
    { type: 'textblock', text: SECRET, x: 60, y: 752, w: 200, h: 24, size: 16, color: '#000000', bg: 'transparent', cover: false },
    { type: 'note', text: SECRET + ' note', x: 60, y: 752, w: 24, h: 24 },
    { type: 'text', text: 'PUBLIC ANN KEEP', x: 60, yTop: 420, w: 200, size: 14, color: '#000000' }
  ])]);
  texts = await extract(out);
  check('文字區塊/便利貼原文不進輸出', !texts[0].includes(SECRET), texts[0]);
  check('框外註解保留', texts[0].includes('PUBLIC ANN KEEP'));

  console.log('== 已套用圖片頁 + appliedRedactRects 防線 ==');
  const png1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
  out = await build(src, [{
    src: -1, srcIndex: -1, blank: false, imageDataUrl: png1x1,
    w: 595, h: 842, rot: 0, appliedRedactRects: [RECT],
    anns: [
      { type: 'textblock', text: SECRET, x: 60, y: 752, w: 200, h: 24, size: 16, color: '#000000', bg: 'transparent', cover: false },
      { type: 'text', text: 'PUBLIC ANN KEEP', x: 60, yTop: 420, w: 200, size: 14, color: '#000000' }
    ],
    ocrWords: [
      { text: SECRET, x: 60, y: 752, w: 150, h: 20 },
      { text: 'OCRKEEP', x: 60, y: 400, w: 80, h: 20 }
    ]
  }]);
  texts = await extract(out);
  check('圖片頁框內註解/OCR 不進輸出', !texts[0].includes(SECRET), texts[0]);
  check('圖片頁框外註解/OCR 保留',
    texts[0].includes('PUBLIC ANN KEEP') && texts[0].includes('OCRKEEP'));

  console.log('== 來源註解清除（含孤兒物件）==');
  const srcAnnot = await makeSrc({ annot: true });
  out = await build(srcAnnot, [pg([{ type: 'redact', ...RECT }])]);
  const objText = await allObjectText(out);
  check('來源註解 Contents 不殘留於任何物件',
    !objText.includes(SECRET + ' ANNOT'));
  check('框外來源註解保留', objText.includes('PUBLIC ANNOT KEEP'));

  console.log('== 表單欄位清除 ==');
  const fields = [{
    name: 'secretField', type: 'textfield', value: SECRET, options: [],
    widgets: [{ pageIndex: 0, x: 60, y: 752, w: 200, h: 24 }]
  }, {
    name: 'publicField', type: 'textfield', value: 'PUBLICVAL', options: [],
    widgets: [{ pageIndex: 0, x: 60, y: 400, w: 200, h: 24 }]
  }];
  out = await build(src, [pg([{ type: 'redact', ...RECT }])], {
    sourceFields: [fields], flattenForms: false,
    formValues: { 0: { secretField: SECRET, publicField: 'PUBLICVAL' } }
  });
  let reFields = await ExportCore.getFormFields(PDFLib, out);
  check('框內欄位不重建、值不殘留',
    !reFields.some(f => f.name === 'secretField') &&
    !(await allObjectText(out)).includes(SECRET));
  check('框外欄位與值保留',
    reFields.some(f => f.name === 'publicField' && f.value === 'PUBLICVAL'),
    JSON.stringify(reFields));
  out = await build(src, [pg([{ type: 'redact', ...RECT }])], {
    sourceFields: [fields], flattenForms: true,
    formValues: { 0: { secretField: SECRET, publicField: 'PUBLICVAL' } }
  });
  texts = await extract(out);
  check('壓平表單值不畫回框內', !texts[0].includes(SECRET), texts[0]);

  console.log('== 圖片/表單物件重疊 fail-closed ==');
  const docImg = await PDFLib.PDFDocument.create();
  const pImg = docImg.addPage([595, 842]);
  const pngBytes = Buffer.from(png1x1.split(',')[1], 'base64');
  const img = await docImg.embedPng(pngBytes);
  pImg.drawImage(img, { x: 60, y: 740, width: 200, height: 50 });
  const srcImg = await docImg.save();
  let threw = false;
  try {
    await build(srcImg, [pg([{ type: 'redact', ...RECT }])]);
  } catch (e) { threw = /套用遮蔽/.test(e.message); }
  check('圖片重疊拒絕匯出並引導套用遮蔽', threw);
  threw = false;
  try {
    await build(src, [{
      src: -1, srcIndex: -1, blank: false, imageDataUrl: png1x1,
      w: 595, h: 842, rot: 0, anns: [{ type: 'redact', ...RECT }]
    }]);
  } catch (e) { threw = /套用遮蔽/.test(e.message); }
  check('圖片頁未套用標記拒絕匯出', threw);

  console.log('== 旋轉/裁切頁 ==');
  for (const rotation of [90, 180, 270]) {
    const s = await makeSrc({ rotation });
    out = await build(s, [pg([{ type: 'redact', ...RECT }])]);
    texts = await extract(out);
    check('旋轉 ' + rotation + ' 度原文移除、框外保留',
      !texts[0].includes(SECRET) && texts[0].includes('PUBLIC KEEP'),
      texts[0]);
  }
  const srcCrop = await makeSrc({ crop: true });
  out = await build(srcCrop, [pg([{ type: 'redact', ...RECT }])]);
  texts = await extract(out);
  check('裁切頁原文移除、框外保留',
    !texts[0].includes(SECRET) && texts[0].includes('PUBLIC KEEP'), texts[0]);

  console.log('== 部分遮蔽/跨行 ==');
  out = await build(src, [pg([{ type: 'redact', x: 55, y: 700, w: 230, h: 90 }])]);
  texts = await extract(out);
  check('跨兩行遮蔽兩行都移除',
    !texts[0].includes(SECRET) && !texts[0].includes('PUBLIC KEEP'), texts[0]);

  console.log('== 同來源頁複製兩份、一份遮蔽 ==');
  out = await build(src, [
    pg([{ type: 'redact', ...RECT }]),
    pg([])
  ]);
  texts = await extract(out);
  check('遮蔽份無原文、未遮蔽份保留',
    !texts[0].includes(SECRET) && texts[1].includes(SECRET),
    JSON.stringify(texts));

  console.log('== 向量形狀 ==');
  const docVec = await PDFLib.PDFDocument.create();
  const pVec = docVec.addPage([595, 842]);
  pVec.drawRectangle({ x: 70, y: 755, width: 30, height: 15,
    color: PDFLib.rgb(1, 0, 0) });
  pVec.drawLine({ start: { x: 40, y: 765 }, end: { x: 550, y: 765 },
    thickness: 2, color: PDFLib.rgb(0, 0, 1) });
  const srcVec = await docVec.save();
  out = await build(srcVec, [pg([{ type: 'redact', ...RECT }])]);
  const vecText = await allObjectText(out);
  check('框內向量形狀真刪（路徑運算子消失）',
    !vecText.includes('30 15 l'));
  check('穿出框外長線保留（藍色描邊運算子存在）',
    /0 0 1 RG/.test(vecText));

  console.log('== 遮蔽＋覆蓋改字＋表單壓平組合 ==');
  out = await build(src, [pg([
    { type: 'redact', ...RECT },
    { type: 'cover', x: 58, y: 556, w: 240, h: 30, text: 'NEWCOVER', size: 16, color: '#000000' },
    { type: 'text', text: 'ANNKEEP', x: 60, yTop: 720, w: 200, size: 14, color: '#000000' }
  ])], {
    sourceFields: [[{ name: 'f1', type: 'textfield', value: 'VAL', options: [],
      widgets: [{ pageIndex: 0, x: 60, y: 400, w: 200, h: 24 }] }]],
    flattenForms: true, formValues: { 0: { f1: 'VAL' } }
  });
  texts = await extract(out);
  check('組合匯出原文移除、框外保留',
    !texts[0].includes(SECRET) && texts[0].includes('ANNKEEP'), texts[0]);

  console.log('\nredact-124: ' + pass + ' pass, ' + fail + ' fail');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
