/* 標註/便籤文字跑出框線：框高須隨換行自動長高（頂邊不動）。
   執行：node test/callout-text-overflow-test.js */
const CC = require('../src/callout-core.js');
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n); } };
// 量測：CJK 每字 1em、ASCII 0.5em（與字級成正比）
const measure = (text, size) => [...String(text)].reduce((s, ch) =>
  s + (ch.charCodeAt(0) > 255 ? size : size * 0.5), 0);
const text = '這裡只需要一顆按鈕就好,按鈕名稱"翻譯",把文字框內的文字進行翻譯處理';

// wang 截圖情境：框寬約 170pt、框高只有一行，文字換成三行溢出框外
const a = { type: 'callout', x: 360, y: 200, w: 170, h: 28, size: 12, text };
const topBefore = a.y + a.h;
ok(typeof CC.fitTextBox === 'function', 'callout-core 提供 fitTextBox');
if (CC.fitTextBox) {
  const grew = CC.fitTextBox(a, measure);
  const lines = CC.wrapTextLines(text, 12, a.w - 16, measure);
  ok(lines.length >= 3, '文字換行 >=3 行（實際 ' + lines.length + '）');
  ok(grew === true && a.h >= 6 + lines.length * 12 * 1.35 + 6,
    '框高自動長到裝得下全部文字 h=' + a.h.toFixed(1));
  ok(Math.abs(a.y + a.h - topBefore) < 0.01, '頂邊不動、往下長（箭頭連接不跳）');
  ok(CC.fitTextBox(a, measure) === false, '已裝得下再呼叫不重複長高');

  // 縮窄寬度 -> 行數變多 -> 再長高
  const h1 = a.h; a.w = 100;
  ok(CC.fitTextBox(a, measure) === true && a.h > h1, '縮窄後框高再長');
  // 放大字級 -> 再長高
  const h2 = a.h; a.size = 18;
  ok(CC.fitTextBox(a, measure) === true && a.h > h2, '字級放大後框高再長');
  // 手動換行
  const b = { type: 'callout', x: 0, y: 100, w: 300, h: 24, size: 12, text: '第一行\n第二行\n第三行' };
  CC.fitTextBox(b, measure);
  ok(b.h >= 6 + 3 * 12 * 1.35 + 6, '手動換行三行裝得下 h=' + b.h.toFixed(1));
  // 便籤同路徑（padding 較小）
  const n = { type: 'note', x: 0, y: 100, w: 120, h: 30, size: 12, text };
  ok(CC.fitTextBox(n, measure) === true && n.h > 60, '便籤文字溢出同樣長高 h=' + n.h.toFixed(1));
  // 空文字/已足夠高不縮小使用者框
  const e = { type: 'callout', x: 0, y: 0, w: 200, h: 120, size: 12, text: '短' };
  ok(CC.fitTextBox(e, measure) === false && e.h === 120, '框夠高不縮小');
  // 長英文單字不斷出框外（逐字斷）
  const w = { type: 'callout', x: 0, y: 100, w: 80, h: 24, size: 12, text: 'supercalifragilisticexpialidocious' };
  CC.fitTextBox(w, measure);
  ok(CC.wrapTextLines(w.text, 12, w.w - 16, measure)
    .every(ln => measure(ln, 12) <= w.w - 16 + 0.01), '長英文單字逐字斷不溢寬');
  // 長中文串逐字斷行：整串不得被當成一個詞橫向溢出（含前方已有短字）
  const cjk = CC.wrapTextLines('ok ' + text, 12, 154, measure);
  ok(cjk.length >= 3 && cjk.every(ln => measure(ln, 12) <= 154 + 0.01),
    '長中文串逐字斷行不溢寬 ' + JSON.stringify(cjk));
  ok(CC.wrapTextLines(text, 12, 154, measure)
    .every(ln => measure(ln, 12) <= 154 + 0.01), '截圖文字每行寬度都在框內');
  // Egg W 複驗：框貼頁底（頂邊 48、需高約 61）往下長不得跑出頁面，
  // 整框上移貼齊頁底，框高不變
  const bot = { type: 'callout', x: 360, y: 20, w: 170, h: 28, size: 12, text };
  ok(CC.fitTextBox(bot, measure) === true && bot.y >= 0 && bot.h >= 60,
    '頁底框長高不上溢頁面 y=' + bot.y.toFixed(1) + ' h=' + bot.h.toFixed(1));
}
/* 存檔匯出：溢出標註 buildPdf 後框高已長高（內容流畫的是長高後框） */
(async () => {
  const fs = require('fs'); const path = require('path');
  const PDFLib = require('@cantoo/pdf-lib');
  const fontkit = require('@cantoo/fontkit');
  const ExportCore = require('../src/export-core.js');
  const fakeFont = { widthOfTextAtSize: (t, size) => measure(t, size) };
  const expLines = ExportCore.wrapLines(fakeFont, 'ok ' + text, 12, 154);
  ok(expLines.every(ln => measure(ln, 12) <= 154 + 0.01),
    '匯出換行長中文串不溢寬 ' + JSON.stringify(expLines));
  const fontBytes = fs.readFileSync(path.join(__dirname, '..', 'assets/NotoSansTC-Regular.otf'));
  const doc = await PDFLib.PDFDocument.create();
  doc.addPage([595, 842]);
  const src = await doc.save();
  const ann = { type: 'callout', text, x: 360, y: 430, w: 170, h: 28, size: 12,
    color: '#8e24aa', borderColor: '#8e24aa', lineWidth: 2, points: [[270, 500]] };
  const out = await ExportCore.buildPdf({ PDFLib, fontkit, fontBytes,
    sources: [src], sourceFields: [[]],
    pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0, anns: [ann] }],
    formValues: {}, metadata: {} });
  ok(out.length > 1000, '匯出 PDF 產生 ' + out.length);
  ok(ann.h >= 6 + 3 * 12 * 1.35, '存檔時框高自動長高 h=' + ann.h.toFixed(1));
  ok(Math.abs(ann.y + ann.h - 458) < 0.01, '存檔頂邊不動');
  /* Egg W 複驗：頁底標註存檔文字完整不截斷、不溢框寬、留在頁內 */
  const annB = { type: 'callout', text, x: 360, y: 20, w: 170, h: 28,
    size: 12, color: '#8e24aa', borderColor: '#8e24aa', lineWidth: 2,
    points: [[270, 120]] };
  const outB = await ExportCore.buildPdf({ PDFLib, fontkit, fontBytes,
    sources: [src], sourceFields: [[]],
    pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0, anns: [annB] }],
    formValues: {}, metadata: {} });
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const rdoc = await pdfjs.getDocument({ data: outB.slice() }).promise;
  const tc = await (await rdoc.getPage(1)).getTextContent();
  const items = tc.items.filter(i => i.str && i.str.trim());
  ok(annB.y >= 0 && items.length >= 3 &&
    items.every(i => !i.str.includes('截斷') && i.width <= annB.w &&
      i.transform[5] >= 0 && i.transform[5] + i.height <= annB.y + annB.h + 1),
    '頁底存檔文字完整在框內 ' +
    items.map(i => i.str.slice(0, 6) + '@' + i.transform[5].toFixed(0)).join(' '));
  console.log(`callout-text-overflow: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
