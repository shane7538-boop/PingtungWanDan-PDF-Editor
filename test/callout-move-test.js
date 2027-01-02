/* 標註文字框與箭頭各自移動＋存檔重開保持（item1）。
   執行：node test/callout-move-test.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
const ExportCore = require('../src/export-core.js');
const CalloutCore = require('../src/callout-core.js');
let n = 0;
const ok = (c, m) => { assert(c, m); n++; console.log('  PASS', m); };

async function textOf(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const page = await doc.getPage(1);
  const tc = await page.getTextContent();
  return tc.items.map(i => i.str).join(' ');
}
const count = (s, sub) => s.split(sub).length - 1;

(async () => {
  /* ---- 幾何：命中部位與各自移動 ---- */
  const a = { type: 'callout', text: '標註文字', x: 320, y: 430, w: 180, h: 60,
    size: 12, color: '#d32f2f', fill: null, cloud: false, shape: 'rect',
    points: [[200, 560]], styleName: '紅色', lineWidth: 2 };
  /* #545 雲形泡泡不要箭頭：舊端點不命中 */
  ok(CalloutCore.hitPart({ ...a, shape: 'cloud', cloud: true,
    styleName: '黃色雲' }, 200, 560, 6) === null,
    '雲形泡泡舊箭頭端點不命中');
  ok(CalloutCore.hitPart(a, 410, 460, 6) === 'box', '點文字框命中 box');
  ok(CalloutCore.hitPart(a, 200, 560, 6) === 'tip', '點箭頭端點命中 tip');
  const lp = CalloutCore.leaderPoints(a.points[0], a, a.leaderShape);
  const mid = [(lp[0][0] + lp[1][0]) / 2, (lp[0][1] + lp[1][1]) / 2];
  ok(CalloutCore.hitPart(a, mid[0], mid[1], 6) === 'leader', '點引線命中 leader');
  ok(CalloutCore.hitPart(a, 210, 440, 6) === null, '包圍盒空白不命中（不誤選）');
  const b = JSON.parse(JSON.stringify(a));
  CalloutCore.moveBox(b, 50, -40);
  ok(b.x === 370 && b.y === 390 && b.points[0][0] === 200 && b.points[0][1] === 560,
    '移動文字框：框動、箭頭端點不動');
  const lp2 = CalloutCore.leaderPoints(b.points[0], b, b.leaderShape);
  ok(lp2[lp2.length - 1][0] === b.x && lp2[lp2.length - 1][1] === b.y + b.h / 2,
    '移動文字框後引線跟隨接到框邊（連線不斷）');
  CalloutCore.moveTip(b, -30, 25);
  ok(b.points[0][0] === 170 && b.points[0][1] === 585 && b.x === 370 && b.y === 390,
    '移動箭頭端點：端點動、文字框不動');
  const lp3 = CalloutCore.leaderPoints(b.points[0], b, b.leaderShape);
  ok(lp3[0][0] === 170 && lp3[lp3.length - 1][0] === b.x,
    '移動端點後引線仍連到文字框');

  /* ---- 存檔重開：物件往返 ---- */
  const fontBytes = fs.readFileSync(
    path.join(__dirname, '..', 'assets/NotoSansTC-Regular.otf'));
  const srcDoc = await PDFLib.PDFDocument.create();
  const helv = await srcDoc.embedFont(PDFLib.StandardFonts.Helvetica);
  const p0 = srcDoc.addPage([595, 842]);
  p0.drawText('Hello original text', { x: 60, y: 760, size: 16, font: helv });
  const src = await srcDoc.save();
  const ann = Object.assign({ id: 1 }, b, { text: 'Check this part' });
  const build = (sources, anns, extra) => ExportCore.buildPdf(
    Object.assign({ PDFLib, fontkit, fontBytes, sources,
      pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0, anns }],
      formValues: {}, metadata: {}, flattenForms: false }, extra || {}));

  const out1 = await build([src], [ann]);
  ok(typeof ExportCore.readCallouts === 'function', 'ExportCore 提供 readCallouts');
  const restored = await ExportCore.readCallouts(PDFLib, out1);
  ok(restored.length === 1 && restored[0].ann.x === 370 && restored[0].ann.y === 390 &&
    restored[0].ann.points[0][0] === 170 && restored[0].ann.points[0][1] === 585 &&
    restored[0].ann.text === 'Check this part',
    '存檔重開：文字框與箭頭端點位置、文字保持');
  ok(count(await textOf(out1), 'Check this part') === 1, '存檔後標註文字一顆');

  /* 未修改再存：不疊字、物件保留 */
  const ra = Object.assign({ id: 2 }, restored[0].ann);
  const out2 = await build([out1], [ra]);
  ok(count(await textOf(out2), 'Check this part') === 1, '未修改再存不疊字');
  ok((await ExportCore.readCallouts(PDFLib, out2)).length === 1, '二次往返物件保留');

  /* 重開後只移文字框再存：端點保持、舊文字真消失、新處一顆 */
  const movedBox = Object.assign({ id: 3 }, JSON.parse(JSON.stringify(restored[0].ann)));
  CalloutCore.moveBox(movedBox, -120, 90);
  const out3 = await build([out1], [movedBox]);
  ok(count(await textOf(out3), 'Check this part') === 1, '重開移框再存文字只有一顆');
  const back3 = await ExportCore.readCallouts(PDFLib, out3);
  ok(back3.length === 1 && back3[0].ann.x === 250 && back3[0].ann.y === 480 &&
    back3[0].ann.points[0][0] === 170 && back3[0].ann.points[0][1] === 585,
    '重開移框再存：框新位置、端點原位置保持');

  /* 重開後只移端點再存：框保持 */
  const movedTip = Object.assign({ id: 4 }, JSON.parse(JSON.stringify(restored[0].ann)));
  CalloutCore.moveTip(movedTip, 60, -70);
  const out4 = await build([out1], [movedTip]);
  const back4 = await ExportCore.readCallouts(PDFLib, out4);
  ok(back4.length === 1 && back4[0].ann.x === 370 &&
    back4[0].ann.points[0][0] === 230 && back4[0].ann.points[0][1] === 515,
    '重開移端點再存：端點新位置、框原位置保持');
  ok(count(await textOf(out4), 'Check this part') === 1, '移端點再存文字不疊');

  /* 刪除還原標註（擦除 cover）：文字消失、物件不讀回、原文保留 */
  const rr = restored[0].ann._restoredRect;
  const cover = { id: 5, type: 'cover', text: '', size: 12, color: '#000000',
    bg: '#ffffff', _eraseRestored: true, _eraseCover: true,
    _eraseColors: restored[0].ann._eraseColors,
    x: rr.x - 1, y: rr.y - 1, w: rr.w + 2, h: rr.h + 2 };
  const outDel = await build([out1], [cover]);
  const tDel = await textOf(outDel);
  ok(!tDel.includes('Check this part') && tDel.includes('Hello original text'),
    '刪除還原標註：標註文字消失、原文保留');
  ok((await ExportCore.readCallouts(PDFLib, outDel)).length === 0,
    '刪除後標註物件不再讀回');

  /* 壓平不嵌入 */
  const outFlat = await build([src], [ann], { flattenAll: true, flattenForms: true });
  ok((await ExportCore.readCallouts(PDFLib, outFlat)).length === 0,
    '壓平不嵌入標註物件（定版）');

  console.log(`\ncallout-move-test: ${n} pass, 0 fail`);
})().catch(e => { console.error(e); process.exit(1); });
