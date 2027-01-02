/* #509 橢圓/圓形標註文字超出框線守門：內接矩形幾何、換行置中、
   文字太多/框太小自動縮字、匯出存檔重開後文字座標在橢圓內。
   執行：node test/ellipse-text-509-test.js */
const fs = require('fs'); const path = require('path');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
const ExportCore = require('../src/export-core.js');
const CC = require('../src/callout-core.js');
const ROOT = path.join(__dirname, '..');
const fontBytes = fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
/* CJK 約等寬量測（守門用，匯出另以真字型驗） */
const measure = (t, s) => [...String(t)].reduce((w, ch) =>
  w + (/[\u3400-\u9fff\uf900-\ufaff]/.test(ch) ? s : s * 0.55), 0);
const inEllipse = (box, px, py) =>
  ((px - (box.x + box.w / 2)) / (box.w / 2)) ** 2 +
  ((py - (box.y + box.h / 2)) / (box.h / 2)) ** 2 <= 1.0001;

const box = { x: 200, y: 300, w: 300, h: 180 };
const rect = CC.shapeTextRect('oval', box.x, box.y, box.w, box.h);
check('內接矩形存在且置中', !!rect &&
  Math.abs(rect.x + rect.w / 2 - (box.x + box.w / 2)) < 0.01 &&
  Math.abs(rect.y + rect.h / 2 - (box.y + box.h / 2)) < 0.01,
  JSON.stringify(rect));
check('內接矩形四角在橢圓上/內', !!rect &&
  [[rect.x, rect.y], [rect.x + rect.w, rect.y],
   [rect.x, rect.y + rect.h], [rect.x + rect.w, rect.y + rect.h]]
    .every(([px, py]) => inEllipse(box, px, py)));
check('非橢圓不套用（矩形/雲朵維持原排版）',
  CC.shapeTextRect('rect', 0, 0, 100, 50) === null &&
  CC.shapeTextLayout('cloud', box, '字', 12, 1.35, measure) === null);

const lay = CC.shapeTextLayout('oval', box, '標註文字', 14, 1.35, measure);
check('短文字置中（yTop 在框中央附近）', !!lay &&
  Math.abs(lay.yTop - (box.y + box.h / 2 + lay.totalH / 2)) < 0.01 &&
  lay.align === 'center' && lay.size === 14,
  lay && ('yTop=' + lay.yTop.toFixed(1) + ' lines=' + lay.lines.length));
check('文字區塊四角在橢圓內', !!lay &&
  [[lay.x, lay.yTop], [lay.x + lay.w, lay.yTop],
   [lay.x, lay.yTop - lay.totalH], [lay.x + lay.w, lay.yTop - lay.totalH]]
    .every(([px, py]) => inEllipse(box, px, py)));

const long = '這是一段很長的標註文字需要換行排進橢圓裡面不可以超出框線範圍喔';
const lay2 = CC.shapeTextLayout('oval', box, long, 16, 1.35, measure);
check('長文字依內接寬換行', !!lay2 && lay2.lines.length >= 3 &&
  lay2.lines.every(ln => measure(ln, lay2.size) <= lay2.w + 0.01),
  lay2 && ('lines=' + lay2.lines.length + ' size=' + lay2.size.toFixed(1)));
check('換行後總高不超出內接高', !!lay2 && lay2.totalH <= lay2.h + 0.01);

const small = { x: 100, y: 100, w: 120, h: 70 };
const lay3 = CC.shapeTextLayout('circle', small, long, 16, 1.35, measure);
check('小框長文字自動縮字且放得下', !!lay3 && lay3.size < 16 &&
  lay3.totalH <= lay3.h + 0.01 &&
  lay3.lines.every(ln => measure(ln, lay3.size) <= lay3.w + 0.01),
  lay3 && ('size=' + lay3.size.toFixed(1) + ' lines=' + lay3.lines.length));

/* Egg W 複驗：前方有短字（「備註：」/「ok 」）＋長中文串時，
   舊換行器整串塞新行、layout 把字縮到 6.4pt；須逐字斷行、
   字級維持、匯出換行同規則不溢寬 */
for (const t of ['備註：' + long, 'ok ' + long]) {
  const layP = CC.shapeTextLayout('oval', box, t, 16, 1.35, measure);
  check('前綴+長中文逐字換行不縮小字 ' + t.slice(0, 3),
    !!layP && layP.size >= 12 && layP.lines.length >= 3 &&
    layP.lines.every(ln => measure(ln, layP.size) <= layP.w + 0.01) &&
    layP.totalH <= layP.h + 0.01,
    layP && ('size=' + layP.size.toFixed(1) + ' lines=' + layP.lines.length));
}
const fakeFont = { widthOfTextAtSize: (t, s) => measure(t, s) };
const expLines = ExportCore.wrapLines(fakeFont, '備註：' + long, 16, 200);
check('匯出換行前綴+長中文不溢寬',
  expLines.every(ln => measure(ln, 16) <= 200.01),
  expLines.map(ln => measure(ln, 16).toFixed(0)).join(','));
const appSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
check('畫面 wrapCanvas 同步 CJK 逐字斷行',
  appSrc.includes('\\u2e80-\\u9fff'));

async function buildWith(anns) {
  const doc = await PDFLib.PDFDocument.create();
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const p = doc.addPage([595, 842]);
  p.drawText('Base', { x: 60, y: 800, size: 14, font });
  const src = await doc.save();
  return ExportCore.buildPdf({ PDFLib, fontkit, fontBytes,
    sources: [src], sourceFields: [[]],
    pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0, anns }],
    formValues: {}, metadata: {} });
}
async function textItems(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const page = await doc.getPage(1);
  const tc = await page.getTextContent();
  return tc.items.filter(i => i.str && i.str.trim() && i.str !== 'Base');
}
(async () => {
  const ann = { type: 'callout', shape: 'oval', styleName: '紅色橢圓',
    text: long, x: box.x, y: box.y, w: box.w, h: box.h, size: 16,
    color: '#d32f2f', textColor: '#6a1b9a', fill: '#f3e5f5',
    lineWidth: 2, points: [[80, 620]] };
  const items = await textItems(await buildWith([ann]));
  check('匯出重開有標註文字', items.length >= 2,
    'items=' + items.map(i => i.str).join('|'));
  const allIn = items.every(i => {
    const x0 = i.transform[4], y0 = i.transform[5];
    const wdt = i.width, hgt = i.height || 16;
    return [[x0, y0], [x0 + wdt, y0], [x0, y0 + hgt], [x0 + wdt, y0 + hgt]]
      .every(([px, py]) => inEllipse(box, px, py));
  });
  check('匯出重開每行文字四角都在橢圓內', allIn,
    items.map(i => i.str + '@' + i.transform[4].toFixed(0) + ',' +
      i.transform[5].toFixed(0)).join(' '));
  const cx = items.reduce((s, i) => s + i.transform[4] + i.width / 2, 0) /
    Math.max(1, items.length);
  check('匯出文字水平置中（行中心近框中心）',
    Math.abs(cx - (box.x + box.w / 2)) < 25, 'cx=' + cx.toFixed(1));

  const annP = { type: 'callout', shape: 'oval', styleName: '紅色橢圓',
    text: '備註：' + long, x: box.x, y: box.y, w: box.w, h: box.h,
    size: 16, color: '#d32f2f', textColor: '#6a1b9a', fill: '#f3e5f5',
    lineWidth: 2, points: [[80, 620]] };
  const pItems = await textItems(await buildWith([annP]));
  check('匯出前綴+長中文在橢圓內且字級未縮小',
    pItems.length >= 3 && pItems.every(i => {
      const x0 = i.transform[4], y0 = i.transform[5];
      return (i.height || 0) >= 12 &&
        [[x0, y0], [x0 + i.width, y0], [x0, y0 + i.height],
         [x0 + i.width, y0 + i.height]]
          .every(([px, py]) => inEllipse(box, px, py));
    }),
    pItems.map(i => i.str + '@h' + (i.height || 0).toFixed(1)).join(' '));

  const stamp = { type: 'stamp', shape: 'oval', text: '橢圓圖章文字測試',
    x: 150, y: 120, w: 220, h: 110, size: 20, color: '#c62828',
    borderColor: '#c62828', lineWidth: 2 };
  const sItems = await textItems(await buildWith([stamp]));
  const sBox = { x: stamp.x, y: stamp.y, w: stamp.w, h: stamp.h };
  check('橢圓圖章匯出文字在橢圓內', sItems.length >= 1 && sItems.every(i => {
    const x0 = i.transform[4], y0 = i.transform[5];
    return [[x0, y0], [x0 + i.width, y0],
      [x0, y0 + (i.height || 20)], [x0 + i.width, y0 + (i.height || 20)]]
      .every(([px, py]) => inEllipse(sBox, px, py));
  }), sItems.map(i => i.str).join('|'));

  console.log(`\n結果: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
