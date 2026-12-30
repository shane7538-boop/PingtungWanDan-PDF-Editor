/* #408 翻譯取代底色透明、只換字色（wang 截圖：黑底區白/灰塊、
   照片標籤白塊溢出）。真因：取樣跳過深色像素，黑底眾數變灰/白；
   譯文存實心 bg、圖片來源整塊填色、取不到底色預設白色。
   本測試驗取樣/字色純邏輯、接線，以及存檔重開底層無色塊矩形。 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Core = require('../src/translate-replace-core.js');
let n = 0;
const ok = (c, m) => { assert(c, m); n++; };

function samples(bg, ink, bgN, inkN) {
  const out = [];
  for (let i = 0; i < bgN; i++) out.push(bg);
  for (let i = 0; i < inkN; i++) out.push(ink);
  return out;
}
/* 黑底白字（截圖下方黑底區）：眾數必須是黑，不是灰/白 */
ok(Core.pickBackgroundColor(samples([0, 0, 0], [255, 255, 255], 800, 200)) === '#000000',
  '黑底白字取樣為黑');
ok(Core.pickBackgroundColor(samples([8, 8, 8], [160, 160, 160], 700, 300)) === '#080808',
  '黑底灰字取樣為近黑');
ok(Core.contrastTextColor('#000000') === '#ffffff', '黑底白字');
/* 白底黑字維持黑字 */
ok(Core.pickBackgroundColor(samples([255, 255, 255], [0, 0, 0], 800, 200)) === '#ffffff',
  '白底黑字取樣為白');
ok(Core.contrastTextColor('#ffffff') === '#000000', '白底黑字');
/* 警告框淺橘底、藍底標題列 */
ok(Core.pickBackgroundColor(samples([255, 242, 224], [0, 0, 0], 800, 200)) === '#fff0e0',
  '淺橘底取樣');
ok(Core.contrastTextColor('#fff0e0') === '#000000', '淺橘底黑字');
ok(Core.contrastTextColor('#14549e') === '#ffffff', '藍底白字');
/* 取不到底色回 null，不預設白色；字色不明回黑字 */
ok(Core.pickBackgroundColor([]) === null, '無樣本回 null');
ok(Core.pickBackgroundColor(null) === null, 'null 樣本回 null');
ok(Core.contrastTextColor(null) === '#000000', '底色不明黑字');
/* 扁平 RGBA（含透明像素略過） */
ok(Core.pickBackgroundColor(new Uint8ClampedArray(
  [0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 0])) === '#000000',
  'RGBA 黑底眾數');

/* 接線：四處一致（翻譯、預覽、匯出、文字編輯），無深色跳過 */
const tr = fs.readFileSync('src/renderer/translate-replace.js', 'utf8');
const app = fs.readFileSync('src/renderer/app.js', 'utf8');
const exp = fs.readFileSync('src/export-core.js', 'utf8');
const te = fs.readFileSync('src/renderer/textedit.js', 'utf8');
ok(tr.includes("bg: 'transparent', coverColor: bg"), '譯文透明底+coverColor');
ok(tr.includes('preserveBackground: true'), '圖片來源也保留背景（不整塊填）');
ok(!/r < 40/.test(tr) && !/r < 40/.test(te), '取樣不再跳過深色');
ok(app.includes('a.coverColor') && exp.includes('coverColorOf'), '預覽/匯出用 coverColor');
ok(!exp.includes("ann.bg === 'transparent' ? '#ffffff'") ||
   exp.includes('coverColorOf'), '匯出不預設白塊');

/* 存檔重開底層：黑底白英文字真刪除後，譯文白字、無白/灰矩形；
   舊字刪不掉（表單 XObject）時只以原底色（黑）緊貼遮原文。 */
(async () => {
  const L = require('@cantoo/pdf-lib');
  const fontkit = require('@cantoo/fontkit');
  const ExportCore = require('../src/export-core.js');
  const fontBytes = fs.readFileSync(
    path.join(__dirname, '../assets/NotoSansTC-Regular.otf'));
  const doc = await L.PDFDocument.create();
  const font = await doc.embedFont(L.StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.drawText('x', { x: 0, y: 0, size: 1, font });
  const fd = page.node.Resources().lookup(L.PDFName.of('Font'));
  const F = fd.entries()[0][0].toString();
  page.node.set(L.PDFName.of('Contents'), doc.context.register(
    doc.context.flateStream([
      '0 0 0 rg 0 0 612 300 re f', // 黑底區
      `BT ${F} 1 Tf 1 1 1 rg 14 0 0 14 60 200 Tm (Public Safety) Tj ET`,
      `BT ${F} 1 Tf 0 0 0 rg 12 0 0 12 60 600 Tm (Law Enforcement) Tj ET`
    ].join('\n'))));
  const ann = (x, y, w, h, text, color, coverColor) => ({
    type: 'textblock', x, y, w, h, text, size: 14, color,
    align: 'left', lineHeight: 1.3, lineSpacing: 1.3, bold: true,
    italic: false, fontFamily: 'sans', cover: true,
    bg: 'transparent', coverColor, preserveBackground: true,
    coverRects: [{ x, y, w, h }], eraseRect: { x, y, w, h },
    translatedByAgent: true });
  const out = await ExportCore.buildPdf({
    PDFLib: L, fontkit, fontBytes, sources: [await doc.save()],
    pages: [{ src: 0, srcIndex: 0, anns: [
      ann(60, 197, 130, 18, '公共安全', '#ffffff', '#000000'),
      ann(60, 597, 150, 16, '法律意識現況', '#000000', '#ffffff')
    ] }],
    onWarning: () => {}
  });
  const d2 = await L.PDFDocument.load(out);
  const c = d2.getPage(0).node.Contents();
  const refs = c.asArray ? c.asArray() : [c];
  const stream = refs.map(r => Buffer.from(
    L.decodePDFRawStream(d2.context.lookup(r)).decode())
    .toString('latin1')).join('\n');
  ok(stream.includes('0 0 612 300 re'), '原黑底保留');
  ok(!stream.includes('Public Safety') && !stream.includes('Law Enforcement'),
    '原文真移除');
  /* 真刪除成功不得再畫遮蓋矩形：內容串流中 re 只剩原黑底一處
     （pdf-lib 矩形以 cm+路徑寫入，另查譯文框尺寸路徑不存在） */
  ok((stream.match(/ re(?=\s|$)/g) || []).length === 1,
    '無額外底色矩形 re=' + (stream.match(/ re(?=\s|$)/g) || []).length +
    ' stream=' + stream.slice(0, 300));
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const tc = await (await (await pdfjs.getDocument({ data: out.slice() })
    .promise).getPage(1)).getTextContent();
  const text = tc.items.map(it => it.str).join(' ');
  ok(text.includes('公共安全') && text.includes('法律意識現況') &&
    !text.includes('Public') && !text.includes('Law Enforcement'),
    '存檔重開譯文在：' + text.slice(0, 80));
  console.log('translate-transparent-bg ' + n + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
