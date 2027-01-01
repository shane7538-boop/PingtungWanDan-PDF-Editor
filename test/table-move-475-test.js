/* #475 表格移動：壓平/物件遺失表格辨認（底色鋪排/框線格線/
   合併/表頭底色/移動後白底遮蓋）＋辨認後整表移動存檔往返，
   以及非表格不誤認。執行：node test/table-move-475-test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const T = require('../src/table-core.js');
const V8 = require('../src/v8-core.js');
const ExportCore = require('../src/export-core.js');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
let n = 0;
const ok = (c, m) => { assert(c, m); n++; console.log('  PASS', m); };

async function shapesAndText(bytes) {
  const doc = await PDFLib.PDFDocument.load(bytes);
  const contents = doc.getPages()[0].node.Contents();
  let content = '';
  const refs = contents.asArray ? contents.asArray() : [contents];
  for (const r of refs) {
    const stream = doc.context.lookup(r);
    content += Buffer.from(
      PDFLib.decodePDFRawStream(stream).decode()).toString('latin1') + '\n';
  }
  const shapes = V8.buildContentTree(content).shapes;
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const d = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const tc = await (await d.getPage(1)).getTextContent();
  const items = tc.items.map(it => ({
    str: it.str, x: it.transform[4], y: it.transform[5],
    w: it.width, h: it.height,
    size: it.height || Math.abs(it.transform[3]) || 12,
    bold: /bold/i.test(it.fontName || '')
  }));
  return { shapes, items };
}

(async () => {
  const fontBytes = fs.readFileSync(
    path.join(__dirname, '..', 'assets', 'NotoSansTC-Regular.otf'));
  const srcDoc = await PDFLib.PDFDocument.create();
  srcDoc.addPage([595, 842]);
  const srcBytes = await srcDoc.save();
  const build = (sources, anns, extra) => ExportCore.buildPdf(Object.assign({
    PDFLib, fontkit, fontBytes, sources,
    pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0, anns }],
    formValues: {}, metadata: {}, flattenForms: false
  }, extra || {}));
  const makeAnn = style => {
    const ann = T.create(100, 560, 420, 160, 3, 3, style);
    ann.cells[0][0].text = '項目'; ann.cells[0][1].text = '數量';
    ann.cells[0][2].text = '備註';
    ann.cells[1][0].text = '蘋果'; ann.cells[1][1].text = '12';
    ann.cells[2][0].text = '香蕉'; ann.cells[2][1].text = '7';
    return ann;
  };

  /* 三種樣式壓平後都能整張辨認（點表頭格/表身格/格線） */
  for (const style of ['blue-header', 'grid', 'striped']) {
    const flat = await build([srcBytes],
      [Object.assign({ id: 1 }, makeAnn(style))],
      { flattenForms: true, flattenAll: true });
    ok((await ExportCore.readTables(PDFLib, flat)).length === 0,
      style + ' 壓平後無表格物件（重現前提）');
    const { shapes, items } = await shapesAndText(flat);
    for (const [label, px, py] of [['表頭格', 170, 693],
        ['表身格', 170, 640], ['格線', 240, 640]]) {
      const det = T.detectFlattenedTable(shapes, items, px, py);
      ok(det && det.rows === 3 && det.cols === 3,
        style + ' 點' + label + '辨認整張 3x3');
      ok(det.table.cells[0][0].text === '項目' &&
        det.table.cells[1][0].text === '蘋果' &&
        det.table.cells[2][1].text === '7',
        style + ' 點' + label + '格內文字歸位');
    }
    const det = T.detectFlattenedTable(shapes, items, 170, 693);
    ok(Math.abs(det.rect.x - 100) < 1 && Math.abs(det.rect.y - 560) < 1 &&
      Math.abs(det.rect.w - 420) < 1 && Math.abs(det.rect.h - 160) < 1,
      style + ' 辨認範圍正確');
    ok(T.detectFlattenedTable(shapes, items, 60, 693) === null,
      style + ' 表外不辨認');
    if (style === 'blue-header') {
      ok(det.table.cells[0][0].bg === '#2f6fed' &&
        det.table.cells[0][0].color === '#ffffff' &&
        det.table.style === 'blue-header', '藍表頭底色/白字/樣式還原');
      ok(det.table.cells[0][0].borders.bottom.width === 1.5,
        '表頭下框線粗細還原');
    }
    if (style === 'grid')
      ok(det.table.cells[0][0].bg === null &&
        det.table.cells[0][0].borders.top.color === '#333333',
        '黑白格線無底色、框線還原');
  }

  /* 合併格壓平辨認 */
  const merged = makeAnn('blue-header');
  T.merge(merged, T.rangeSelection(merged, { r: 2, c: 0 }, { r: 2, c: 2 }));
  merged.cells[2][0].text = '合計備註';
  const flatMerged = await build([srcBytes],
    [Object.assign({ id: 1 }, merged)],
    { flattenForms: true, flattenAll: true });
  const mm = await shapesAndText(flatMerged);
  const detM = T.detectFlattenedTable(mm.shapes, mm.items, 170, 693);
  ok(detM && detM.table.cells[2][0].colSpan === 3 &&
    detM.table.cells[2][1].covered &&
    detM.table.cells[2][0].text === '合計備註', '合併格跨距與文字還原');

  /* 只有表頭有底色、表身只有框線：辨認整張不是只有表頭列 */
  const headOnly = makeAnn('grid');
  headOnly.cells[0].forEach(c => { c.bg = '#2f6fed'; c.color = '#ffffff'; });
  const flatHead = await build([srcBytes],
    [Object.assign({ id: 1 }, headOnly)],
    { flattenForms: true, flattenAll: true });
  const hh = await shapesAndText(flatHead);
  const detH = T.detectFlattenedTable(hh.shapes, hh.items, 170, 693);
  ok(detH && detH.rows === 3 && detH.cols === 3 &&
    detH.table.cells[1][0].text === '蘋果',
    '表頭底色＋表身框線辨認整張（不只表頭列）');

  /* 移動過的還原表格再壓平：白底遮蓋＋舊表格在底下，
     辨認到的是新位置整張，不是新舊黏在一起的假格線 */
  const saved = await build([srcBytes],
    [Object.assign({ id: 1 }, makeAnn('blue-header'))]);
  const restored = (await ExportCore.readTables(PDFLib, saved))[0].ann;
  restored.x += 35; restored.y -= 25;
  const flatMoved = await build([saved],
    [Object.assign({ id: 2 }, restored)],
    { flattenForms: true, flattenAll: true });
  const mv = await shapesAndText(flatMoved);
  const detV = T.detectFlattenedTable(mv.shapes, mv.items, 205, 668);
  ok(detV && detV.rows === 3 && detV.cols === 3 &&
    Math.abs(detV.rect.x - 135) < 1 && Math.abs(detV.rect.y - 535) < 1,
    '移動後壓平辨認新位置整張（白底遮蓋不黏入）');
  ok(detV.table.cells[0][0].text === '項目' &&
    detV.table.cells[1][0].text === '蘋果', '移動後壓平文字歸位');
  ok(T.detectFlattenedTable(mv.shapes, mv.items, 115, 685) === null,
    '點白底遮蓋區（舊表格位置）不誤認');
  ok(T.detectFlattenedTable(mv.shapes, mv.items, 120, 600) === null,
    '點遮蓋區左側不誤認新舊黏合假格線');

  /* 辨認後整表移動再存檔：文字只出現一份、位置更新、
     物件資料嵌入（下次重開是真表格物件） */
  const ann = Object.assign({}, detV.table, { id: 3 });
  ann._restoredRect = Object.assign({}, detV.rect);
  ann._restoredData = T.serialize(ann);
  ann.x += 60; ann.y -= 80;
  const out = await build([flatMoved], [ann]);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc2 = await pdfjs.getDocument({ data: out.slice() }).promise;
  const tc2 = await (await doc2.getPage(1)).getTextContent();
  const text2 = tc2.items.map(i => i.str).join(' ');
  ok((text2.match(/項目/g) || []).length === 1 &&
    (text2.match(/蘋果/g) || []).length === 1,
    '辨認移動存檔文字不重複: ' + text2);
  const back = await ExportCore.readTables(PDFLib, out);
  ok(back.length === 1 && Math.abs(back[0].ann.x - 195) < 1 &&
    Math.abs(back[0].ann.y - 455) < 1 &&
    back[0].ann.cells[0][0].text === '項目',
    '辨認移動存檔嵌入表格物件、位置正確');

  /* 辨認後未移動直接存檔：內容不重畫、物件資料嵌入 */
  const ann2 = Object.assign({}, detV.table, { id: 4 });
  ann2._restoredRect = Object.assign({}, detV.rect);
  ann2._restoredData = T.serialize(ann2);
  const out2 = await build([flatMoved], [ann2]);
  const doc3 = await pdfjs.getDocument({ data: out2.slice() }).promise;
  const tc3 = await (await doc3.getPage(1)).getTextContent();
  const text3 = tc3.items.map(i => i.str).join(' ');
  ok((text3.match(/項目/g) || []).length === 1,
    '辨認未移動存檔不疊字');
  ok((await ExportCore.readTables(PDFLib, out2)).length === 1,
    '辨認未移動存檔嵌入表格物件');

  /* 非表格不誤認：單一矩形、兩條交叉線、無文字格線 */
  const rectShape = [{ index: 0, kind: 'polygon', paint: 'fill',
    closed: true, bbox: [100, 600, 200, 60],
    segments: [{ op: 'm', pts: [[100, 600]] }, { op: 'l', pts: [[300, 600]] },
      { op: 'l', pts: [[300, 660]] }, { op: 'l', pts: [[100, 660]] },
      { op: 'h', pts: [] }],
    fill: [0.2, 0.4, 0.9], stroke: [0, 0, 0], lineWidth: 1 }];
  ok(T.detectFlattenedTable(rectShape,
    [{ str: 'hi', x: 120, y: 620, w: 30, h: 12, size: 12 }], 150, 630) === null,
    '單一矩形不誤認表格');
  const crossShapes = [
    { index: 0, kind: 'line', paint: 'stroke', closed: false,
      bbox: [100, 650, 300, 0], segments: [{ op: 'm', pts: [[100, 650]] },
        { op: 'l', pts: [[400, 650]] }],
      fill: [0, 0, 0], stroke: [0, 0, 0], lineWidth: 1 },
    { index: 1, kind: 'line', paint: 'stroke', closed: false,
      bbox: [250, 550, 0, 200], segments: [{ op: 'm', pts: [[250, 550]] },
        { op: 'l', pts: [[250, 750]] }],
      fill: [0, 0, 0], stroke: [0, 0, 0], lineWidth: 1 }];
  ok(T.detectFlattenedTable(crossShapes,
    [{ str: 'x', x: 260, y: 660, w: 10, h: 12, size: 12 }], 260, 660) === null,
    '交叉線不誤認表格');

  console.log(`\ntable-move-475-test: ${n} passed, 0 failed`);
})().catch(e => { console.error(e); process.exit(1); });
