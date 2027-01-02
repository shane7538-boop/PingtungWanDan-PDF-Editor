/* #545 所有形狀文字置中、爆炸形/雲形泡泡無引線箭頭。
   舊路徑證據：shapeTextLayout 只認橢圓，其餘回 null 落回左上排版；
   fitTextBox 只長高不置中，爆炸框實機文字跑出框外。 */
const fs = require('fs'); const path = require('path');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
const ExportCore = require('../src/export-core.js');
const CC = require('../src/callout-core.js');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
const measure = (t, s) => [...String(t)].reduce((w, ch) =>
  w + (/[\u3400-\u9fff\uf900-\ufaff]/.test(ch) ? s : s * 0.55), 0);
const box = { x: 150, y: 300, w: 280, h: 160 };
const long = '這是一段很長的標註文字必須置中排進形狀裡面不可以跑出框線外面喔';
for (const shape of ['rect','rounded','pill','oval','cloud','thought','shout','speech','caption']) {
  const lay = CC.shapeTextLayout(shape, box, long, 16, 1.35, measure);
  check(shape + ' 置中排版不溢出', !!lay && lay.align === 'center' &&
    Math.abs(lay.x + lay.w / 2 - (box.x + box.w / 2)) < 0.01 &&
    lay.totalH <= lay.h + 0.01 &&
    lay.lines.every(ln => measure(ln, lay.size) <= lay.w + 0.01) &&
    lay.x >= box.x && lay.x + lay.w <= box.x + box.w &&
    lay.yTop <= box.y + box.h && lay.yTop - lay.totalH >= box.y,
    lay && ('lines=' + lay.lines.length + ' size=' + lay.size.toFixed(1)));
}
const shout = { type:'callout', shape:'shout', styleName:'吶喊爆炸框',
  text: long, x: box.x, y: box.y, w: box.w, h: box.h, size: 16,
  points: [[60, 620]] };
check('爆炸形無引線（hasLeader false）', CC.hasLeader(shout) === false &&
  CC.hasLeader('shout') === false && CC.hasLeader('rect') === true);
check('舊資料只有 styleName 也認爆炸形無引線',
  CC.hasLeader({ type:'callout', styleName:'黃色爆炸框' }) === false);
check('雲形/思考泡泡也無引線（wang 追加），矩形維持',
  CC.hasLeader('cloud') === false && CC.hasLeader('thought') === false &&
  CC.hasLeader({ type:'callout', styleName:'雲朵白底' }) === false &&
  CC.hasLeader({ type:'callout', styleName:'思考泡泡' }) === false &&
  CC.hasLeader('rect') === true && CC.hasLeader('oval') === true);
const bb = CC.bbox(shout);
check('爆炸形包圍盒不含箭頭端點', bb.x === box.x && bb.w === box.w);
check('爆炸形箭頭端點不命中、框內命中',
  CC.hitPart(shout, 60, 620, 6) === null &&
  CC.hitPart(shout, box.x + 10, box.y + 10, 6) === 'box');
const app = fs.readFileSync(path.join(ROOT,'src/renderer/app.js'),'utf8');
const exp = fs.readFileSync(path.join(ROOT,'src/export-core.js'),'utf8');
const ie = fs.readFileSync(path.join(ROOT,'src/renderer/image-editor.js'),'utf8');
check('主畫面/匯出/圖片編輯器都擋無引線形狀',
  app.includes('hasLeader(a)') &&
  exp.includes('isNoLeaderShape(annShape0)') &&
  ie.includes('isNoLeaderShape(st.shape)'));
async function buildWith(anns) {
  const doc = await PDFLib.PDFDocument.create();
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const p = doc.addPage([595, 842]);
  p.drawText('Base', { x: 60, y: 800, size: 14, font });
  const src = await doc.save();
  const fontBytes = fs.readFileSync(path.join(ROOT,'assets/NotoSansTC-Regular.otf'));
  return ExportCore.buildPdf({ PDFLib, fontkit, fontBytes,
    sources: [src], sourceFields: [[]],
    pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0, anns }],
    formValues: {}, metadata: {} });
}
async function items(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const tc = await (await doc.getPage(1)).getTextContent();
  return tc.items.filter(i => i.str && i.str.trim() && i.str !== 'Base');
}
(async () => {
  for (const shape of ['shout','cloud','rect']) {
    const ann = { type:'callout', shape, text: long, x: box.x, y: box.y,
      w: box.w, h: box.h, size: 16, color:'#d32f2f', textColor:'#b71c1c',
      fill:'#fff3e0', lineWidth: 2, points: [[60,620]] };
    const it = await items(await buildWith([ann]));
    const cx = it.reduce((s,i)=>s+i.transform[4]+i.width/2,0)/Math.max(1,it.length);
    const inside = it.every(i => i.transform[4] >= box.x &&
      i.transform[4] + i.width <= box.x + box.w &&
      i.transform[5] >= box.y && i.transform[5] + (i.height||16) <= box.y + box.h);
    check('匯出重開 ' + shape + ' 文字置中在框內',
      it.length >= 2 && inside && Math.abs(cx-(box.x+box.w/2)) < 30,
      it.map(i=>i.str).join('|') + ' cx=' + cx.toFixed(0));
  }
  console.log(`\n結果: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
