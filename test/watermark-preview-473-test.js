/* #473 浮水印即時預覽迴歸：預覽與存檔寫入共用適用頁/中心點邏輯，
   存檔重開逐頁驗證（非連續範圍 1,3,5、舊 range 相容、平鋪、
   重新設定取代不疊加、移除後無浮水印）。 */
const fs = require('fs');
const path = require('path');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
const ExportCore = require('../src/export-core.js');
const I18n = require('../src/i18n-core.js');

const ROOT = path.join(__dirname, '..');
const fontBytes = fs.readFileSync(path.join(ROOT, 'assets', 'NotoSansTC-Regular.otf'));
let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name); }
}
async function makeDoc(pages) {
  const doc = await PDFLib.PDFDocument.create();
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([595, 842]);
    p.drawText('PAGE ' + (i + 1), { x: 60, y: 780, size: 16, font });
  }
  return doc.save();
}
async function extract(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(),
    cMapUrl: path.join(ROOT, 'node_modules/pdfjs-dist/cmaps') + '/', cMapPacked: true }).promise;
  const pageTexts = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    pageTexts.push(tc.items.map(it => it.str).join(' '));
  }
  return pageTexts;
}
const pagesOf = n => Array.from({ length: n }, (_, i) =>
  ({ src: 0, srcIndex: i, blank: false, rot: 0, anns: [] }));
const build = (src, watermark) => ExportCore.buildPdf({
  PDFLib, fontkit, fontBytes, sources: [src], sourceFields: [[]],
  pages: pagesOf(5), formValues: {}, metadata: {}, watermark
});
const count = (t, sub) => t.split(sub).length - 1;

(async () => {
  console.log('== 適用頁判斷（預覽與寫入共用） ==');
  const wmPages = { text: '機密文件', pages: [1, 3, 5], range: [1, 5] };
  check('pages 清單優先：1,3,5 適用、2,4 不適用',
    [1, 2, 3, 4, 5].map(p => ExportCore.watermarkApplies(wmPages, p))
      .join() === 'true,false,true,false,true');
  check('舊 range 連續範圍相容',
    ExportCore.watermarkApplies({ text: 'x', range: [2, 3] }, 2) &&
    !ExportCore.watermarkApplies({ text: 'x', range: [2, 3] }, 4));
  check('無範圍＝全部頁、無文字＝不適用',
    ExportCore.watermarkApplies({ text: 'x' }, 9) &&
    !ExportCore.watermarkApplies({ text: '' }, 1) &&
    !ExportCore.watermarkApplies(null, 1));
  check('pages 空清單（範圍清空/無效）＝沒有任何頁適用，不落回全部頁',
    [1, 2, 3, 4, 5].every(p => !ExportCore.watermarkApplies(
      { text: 'x', pages: [], range: null }, p)));

  console.log('== 中心點（預覽與寫入共用） ==');
  check('非平鋪＝頁面中心',
    JSON.stringify(ExportCore.watermarkCenters({ text: 'x' }, 595, 842)) === '[[297.5,421]]');
  const tile = ExportCore.watermarkCenters({ text: 'x', tile: true }, 595, 842);
  check('平鋪格點在頁內且多於一點',
    tile.length > 1 && tile.every(c => c[0] < 595 && c[1] < 842));

  const src = await makeDoc(5);
  console.log('== 存檔重開：wang 路徑（機密文件/54/45度）非連續範圍 ==');
  const out1 = await build(src, { text: '機密文件', size: 54, color: '#888888',
    opacity: 0.18, rotation: 45, tile: false, pages: [1, 3, 5], range: [1, 5] });
  const t1 = await extract(out1);
  check('第 1,3,5 頁有浮水印', [0, 2, 4].every(i => t1[i].includes('機密文件')));
  check('第 2,4 頁沒有浮水印（不被壓成連續範圍）',
    [1, 3].every(i => !t1[i].includes('機密文件')));
  check('每頁只寫一份（不疊加）', [0, 2, 4].every(i => count(t1[i], '機密文件') === 1));

  console.log('== 重新設定取代 / 移除 ==');
  const out2 = await build(src, { text: '內部文件', size: 40, opacity: 0.3,
    rotation: 0, pages: [1, 2, 3, 4, 5], range: [1, 5] });
  const t2 = await extract(out2);
  check('改設定後只有新文字、舊文字不殘留',
    t2.every(t => t.includes('內部文件')) && t2.every(t => !t.includes('機密文件')));
  const out3 = await build(src, null);
  const t3 = await extract(out3);
  check('移除後存檔無浮水印', t3.every(t => !t.includes('機密文件') && !t.includes('內部文件')));

  console.log('== 平鋪與舊 range 存檔 ==');
  const out4 = await build(src, { text: '機密', size: 36, opacity: 0.2,
    rotation: 45, tile: true, range: [2, 2] });
  const t4 = await extract(out4);
  check('平鋪頁多份、範圍外頁無',
    count(t4[1], '機密') > 1 && !t4[0].includes('機密') && !t4[2].includes('機密'));

  const outBad = await build(src, { text: '機密文件', size: 54, opacity: 0.18,
    rotation: 45, pages: [], range: null });
  const tBad = await extract(outBad);
  check('範圍無效存檔：全部頁都沒有浮水印（不靜默套用全部頁）',
    tBad.every(t => !t.includes('機密文件')));

  console.log('== i18n ==');
  for (const z of ['浮水印已設定，畫面即時預覽，另存時寫入',
    '文字清空：按確定將移除浮水印', '即時預覽（目前頁在套用範圍內）',
    '目前頁不在套用範圍，預覽以套用頁效果顯示', '預覽', '不透明度 %',
    '套用範圍無效：沒有任何頁面會套用浮水印']) {
    check('en/ru 有譯：' + z, z in I18n.DICT.en && z in I18n.DICT.ru);
  }

  console.log(`\nwatermark-preview-473: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
