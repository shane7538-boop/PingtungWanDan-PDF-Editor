/* #510 漫畫對話框：尖尾一體成形指示（無獨立箭頭/引線），
   可拉伸縮短、任意換方向方位，文字置中不超出，匯出存檔一致。 */
const fs = require('fs'); const path = require('path');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
const ExportCore = require('../src/export-core.js');
const CC = require('../src/callout-core.js');
const ROOT = path.join(__dirname, '..');
const fontBytes = fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };

const box = { x: 300, y: 400, w: 220, h: 110 };
const dirs = {
  上: [410, 620], 下: [410, 280], 左: [150, 455], 右: [650, 455],
  左上: [150, 620], 右上: [650, 620], 左下: [150, 280], 右下: [650, 280]
};
for (const [name, tip] of Object.entries(dirs)) {
  const pts = CC.speechPoints(box.x, box.y, box.w, box.h, tip);
  check('尖尾朝' + name + '：路徑含尖端', pts.some(p =>
    Math.abs(p[0] - tip[0]) < 0.01 && Math.abs(p[1] - tip[1]) < 0.01),
    JSON.stringify(pts));
  check('尖尾朝' + name + '：單一封閉路徑點數', pts.length >= 10,
    'n=' + pts.length);
}
/* 拉長/縮短：尖端距離照使用者拖的位置；太短夾到最短尾巴 */
const long = CC.speechPoints(box.x, box.y, box.w, box.h, [410, 760]);
check('拉長尖尾到遠處', long.some(p => p[1] === 760));
const shortTip = CC.clampSpeechTip(box.x, box.y, box.w, box.h, [410, 512]);
check('縮短不消失（最短尾巴）', shortTip[1] >= box.y + box.h + 15,
  JSON.stringify(shortTip));
const insideTip = CC.clampSpeechTip(box.x, box.y, box.w, box.h, [410, 455]);
check('尖端拖進框內推回框外', insideTip[1] > box.y + box.h,
  JSON.stringify(insideTip));
const insidePts = CC.speechPoints(box.x, box.y, box.w, box.h, [350, 430]);
check('拖進框內路徑仍含框外尖端', insidePts.some(p =>
  p[0] < box.x || p[0] > box.x + box.w || p[1] < box.y || p[1] > box.y + box.h));
/* 文字區在本體內 */
const tb = CC.speechTextBox(box.x, box.y, box.w, box.h);
check('文字區內縮在本體內', tb.x > box.x && tb.y > box.y &&
  tb.x + tb.w < box.x + box.w && tb.y + tb.h < box.y + box.h,
  JSON.stringify(tb));
check('三種漫畫樣式都是 speech', ['漫畫對話框', '漫畫黃對話框', '黑白漫畫框']
  .every(n => CC.styleByName(n).shape === 'speech'));

async function contentOf(ann) {
  const doc = await PDFLib.PDFDocument.create();
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const p = doc.addPage([595, 842]);
  p.drawText('Base', { x: 60, y: 800, size: 14, font });
  const src = await doc.save();
  const out = await ExportCore.buildPdf({ PDFLib, fontkit, fontBytes,
    sources: [src], sourceFields: [[]],
    pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0, anns: [ann] }],
    formValues: {}, metadata: {} });
  const loaded = await PDFLib.PDFDocument.load(out);
  const page = loaded.getPage(0);
  const contentsObj = loaded.context.lookup(page.node.get(PDFLib.PDFName.of('Contents')));
  const refs = contentsObj && contentsObj.asArray ? contentsObj.asArray() : [contentsObj];
  let content = '';
  for (const ref of refs) {
    const stream = loaded.context.lookup(ref);
    try { content += new TextDecoder('latin1').decode(PDFLib.decodePDFRawStream(stream).decode()); }
    catch (e) { try { content += new TextDecoder('latin1').decode(stream.getContents()); } catch (e2) {} }
  }
  return { content, out };
}
const speechAnn = { type: 'callout', text: '你好漫畫', ...box, size: 14,
  color: '#212121', borderColor: '#212121', fill: '#ffffff',
  shape: 'speech', styleName: '漫畫對話框', lineWidth: 2, lineWidthMul: 1.5,
  textColor: '#212121', points: [[180, 640]], arrowStyle: 'solid' };
(async () => {
  const { content, out } = await contentOf(speechAnn);
  check('匯出有內容', out.length > 1000 && content.length > 500);
  /* 尖端座標進同一條 SVG 路徑（y 取負），且無獨立引線線段到尖端：
     引線會以 m/l 畫線段；一體路徑只有一條含尖端的封閉路徑 */
  check('匯出路徑含尖端座標', content.includes('180 -640 l'),
    content.slice(0, 200));
  const legacy = await contentOf({ ...speechAnn, shape: undefined,
    fill: undefined, lineWidthMul: undefined, textColor: undefined });
  check('舊資料只有 styleName 也匯出尖尾', legacy.content.includes('180 -640 l'));
  const rectAnn = await contentOf({ ...speechAnn, shape: 'rect',
    styleName: '紅色', fill: null, textColor: null });
  check('一般標註仍畫引線箭頭（內容不同）', rectAnn.content !== content &&
    !rectAnn.content.includes('180 -640 l'));
  const moved = await contentOf({ ...speechAnn, points: [[650, 300]] });
  check('尖尾換方向匯出跟著變', moved.content.includes('650 -300 l') &&
    moved.content !== content);
  console.log(`\n結果: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
