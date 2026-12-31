/* 頁首頁尾與頁碼重新設計測試：
   核心邏輯（代碼/範圍/範本/標記移除）＋存檔重開驗證底層結果——
   加入後文字真的在 PDF、重新加入不疊加、全部移除真的移除、
   原有內容不被誤刪。只用測試 PDF，不覆寫原檔。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
const HF = require('../src/header-footer-core.js');
const ExportCore = require('../src/export-core.js');
const fontBytes = fs.readFileSync(
  path.join(__dirname, '..', 'assets', 'NotoSansTC-Regular.otf'));
let n = 0;
const ok = (c, m) => { assert(c, m); n++; console.log('  PASS', m); };

async function makeSample(pages) {
  const doc = await PDFLib.PDFDocument.create();
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([595, 842]);
    p.drawText('BODY-PAGE-' + (i + 1), { x: 50, y: 800, size: 16, font });
  }
  doc.setTitle('範例標題');
  return doc.save();
}
async function extractPages(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    out.push(tc.items.map(it => it.str).join(' '));
  }
  return out;
}
const build = (src, pages, extra) => ExportCore.buildPdf(Object.assign({
  PDFLib, fontkit, fontBytes, sources: [src],
  pages: Array.from({ length: pages }, (_, i) =>
    ({ src: 0, srcIndex: i, rot: 0, anns: [] })),
  formValues: {}, metadata: { title: '範例標題', author: '' }
}, extra || {}));

(async () => {
  console.log('== 核心：代碼展開 ==');
  ok(HF.expandTemplate('第 &P 頁 / 共 &N 頁', { page: 5, total: 12 }) ===
    '第 5 頁 / 共 12 頁', '&P &N 展開');
  ok(HF.expandTemplate('&D &T &F &A && &X',
    { date: '2026/12/31', time: '09:05', fileName: 'a.pdf', title: '標題' }) ===
    '2026/12/31 09:05 a.pdf 標題 & &X', '&D &T &F &A、&& 跳脫、未知代碼保留');
  ok(HF.expandTemplate('第 {page} 頁 {date}',
    { page: 2, date: '2026/01/01' }) === '第 2 頁 2026/01/01', '舊 {page} 格式相容');
  ok(HF.displayPage({ startPage: 10, pages: [3, 4, 5] }, 4) === 11,
    '起始頁碼：套用頁依序遞增');
  ok(HF.displayPage({}, 7) === 7, '無起始頁碼用實際頁碼');

  console.log('== 核心：頁面範圍 ==');
  ok(JSON.stringify(HF.resolvePages({ mode: 'all', subset: 'odd' }, 6, 1, [])) ===
    '[1,3,5]', '全部+奇數頁');
  ok(JSON.stringify(HF.resolvePages({ mode: 'custom', custom: '2-4,6', subset: 'even' }, 6, 1, [])) ===
    '[2,4,6]', '自訂+偶數頁');
  ok(JSON.stringify(HF.resolvePages({ mode: 'current' }, 6, 3, [])) === '[3]', '目前頁');
  ok(JSON.stringify(HF.resolvePages({ mode: 'selected' }, 6, 1, [2, 5])) === '[2,5]', '選取頁');
  ok(HF.parseCustomPages('2-4,7,9-', 10).join(',') === '2,3,4,7,9,10', '自訂字串解析');
  ok(HF.parseCustomPages('-3,2.5,abc', 10).length === 0, '非法自訂字串不亂猜');

  console.log('== 核心：範本 ==');
  const store = { v: null, getItem() { return this.v; },
    setItem(k, v) { this.v = v; } };
  let list = HF.upsertTemplate([], '公司頁首',
    { kind: 'headerFooter', headerRight: '博成科技' });
  list = HF.upsertTemplate(list, '工程圖頁碼',
    { kind: 'pageNumber', format: '&P / &N', startPage: 3 });
  HF.saveTemplates(store, list);
  const loaded = HF.loadTemplates(store);
  ok(loaded.length === 2 && loaded[0].settings.headerRight === '博成科技',
    '範本儲存/讀回（持久化）');
  ok(loaded[1].settings.kind === 'pageNumber' &&
    loaded[1].settings.footerCenter === '&P / &N', '頁碼範本位置/格式正規化');
  list = HF.upsertTemplate(loaded, '公司頁首',
    { kind: 'headerFooter', headerRight: '新公司' });
  ok(list.length === 2, '同名範本覆寫不重複');
  ok(HF.removeTemplate(list, '公司頁首').length === 1, '移除範本');

  console.log('== 核心：標記移除掃描 ==');
  const stream = 'BT /F1 12 Tf (BODY) Tj ET\n' +
    '/Artifact <</Type/Pagination /Subtype/Header /PWDHF (headerFooter)>> BDC\n' +
    'BT (HF-TEXT) Tj ET\nEMC\n' +
    '/Artifact <</Type/Pagination /Subtype/Footer /PWDHF (pageNumber)>> BDC\n' +
    'BT (PN-TEXT (EMC) inside) Tj ET\nEMC\n' +
    'BT (TAIL) Tj ET';
  ok(HF.hasMarked(stream, 'headerFooter') && HF.hasMarked(stream, 'pageNumber'),
    '辨識兩種標記');
  const stripped = HF.stripMarked(stream, 'headerFooter');
  ok(stripped.removed === 1 && !stripped.text.includes('HF-TEXT') &&
    stripped.text.includes('PN-TEXT') && stripped.text.includes('BODY'),
    '只移除指定 kind、字串內 EMC 不誤判');
  ok(HF.stripMarked(stream).removed === 2, '不指定 kind 兩種都移除');

  console.log('== 存檔重開：加入頁首頁尾 ==');
  const src = await makeSample(4);
  const hfSettings = HF.normalizeSettings({
    headerRight: '博成科技', footerCenter: '第 &P 頁 / 共 &N 頁',
    footerRight: '&D', marginsMm: { left: 25, right: 20, top: 6, bottom: 6 },
    range: { mode: 'custom', custom: '2-3', subset: 'all' }
  }, 'headerFooter');
  const hfExport = HF.toExport(hfSettings,
    { total: 4, current: 1, fileName: 'sample.pdf', title: '範例標題' });
  hfExport.date = '2026/12/31';
  const out1 = await build(src, 4, { headerFooter: hfExport });
  const texts1 = await extractPages(out1);
  ok(!texts1[0].includes('博成科技') && texts1[1].includes('博成科技') &&
    texts1[2].includes('博成科技') && !texts1[3].includes('博成科技'),
    '自訂範圍 2-3 頁才有頁首（存檔重開驗證）');
  ok(texts1[1].includes('第 2 頁 / 共 4 頁') && texts1[1].includes('2026/12/31'),
    '頁尾代碼展開寫入 PDF');
  ok(await ExportCore.hasHeaderFooterInBytes(
    { PDFLib, bytes: out1, kind: 'headerFooter' }), '寫入帶標記可辨識');

  console.log('== 存檔重開：頁碼（位置/格式/起始/子集） ==');
  const pnExport = HF.toExport(HF.normalizeSettings({
    position: 'footerCenter', format: '&P / &N', startPage: 10,
    range: { mode: 'all', subset: 'odd' }
  }, 'pageNumber'), { total: 4, current: 1 });
  const out2 = await build(src, 4, { pageNumber: pnExport });
  const texts2 = await extractPages(out2);
  ok(texts2[0].includes('10 / 4') && !texts2[1].includes('/ 4') &&
    texts2[2].includes('11 / 4'), '奇數頁頁碼、起始 10 依序遞增');

  console.log('== 重新加入取代舊的（不疊加） ==');
  const hf2 = HF.toExport(HF.normalizeSettings(
    { headerRight: '新頁首' }, 'headerFooter'), { total: 4, current: 1 });
  const out3 = await build(out1, 4, { headerFooter: hf2 });
  const texts3 = await extractPages(out3);
  ok(texts3.every(t => t.includes('新頁首')) &&
    texts3.every(t => !t.includes('博成科技')),
    '舊頁首被取代、沒有兩層疊加');

  console.log('== 全部移除真的移除（原有內容保留） ==');
  const both = await build(src, 4, { headerFooter: hfExport, pageNumber: pnExport });
  const rmHf = await ExportCore.removeHeaderFooterFromBytes(
    { PDFLib, bytes: both, kind: 'headerFooter' });
  ok(rmHf.removed > 0, '移除頁首頁尾段落數 > 0');
  const textsRm = await extractPages(rmHf.bytes);
  ok(textsRm.every(t => !t.includes('博成科技')) &&
    textsRm[0].includes('10 / 4') && textsRm[0].includes('BODY-PAGE-1'),
    '頁首頁尾消失、頁碼與原文保留');
  const rmAll = await ExportCore.removeHeaderFooterFromBytes(
    { PDFLib, bytes: rmHf.bytes });
  const textsAll = await extractPages(rmAll.bytes);
  ok(textsAll.every((t, i) => t.includes('BODY-PAGE-' + (i + 1))) &&
    !textsAll.join(' ').includes('/ 4'), '兩種都移除、原文完整');
  const rmNone = await ExportCore.removeHeaderFooterFromBytes(
    { PDFLib, bytes: src, kind: 'headerFooter' });
  ok(rmNone.removed === 0 && rmNone.bytes === src, '無標記時原樣回傳');

  console.log('== 存檔旗標移除 + 縮小內容 ==');
  const outFlag = await build(both, 4, { removeHeaderFooter: ['pageNumber'] });
  const textsFlag = await extractPages(outFlag);
  ok(!textsFlag.join(' ').includes('/ 4') && textsFlag[1].includes('博成科技'),
    'removeHeaderFooter 旗標存檔時移除頁碼、保留頁首頁尾');
  const shrinkExport = HF.toExport(HF.normalizeSettings({
    footerCenter: '第 &P 頁', shrink: true,
    marginsMm: { left: 25, right: 20, top: 20, bottom: 20 }
  }, 'headerFooter'), { total: 4, current: 1 });
  const outShrink = await build(src, 4, { headerFooter: shrinkExport });
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const docS = await pdfjs.getDocument({ data: outShrink.slice() }).promise;
  const tcS = await (await docS.getPage(1)).getTextContent();
  const body = tcS.items.find(it => it.str.includes('BODY'));
  ok(body && body.transform[5] < 790,
    '縮小內容：原文位置被縮進邊距內（y=' +
    (body ? Math.round(body.transform[5]) : '?') + ' < 790）');

  console.log('== 批次處理相容 ==');
  const batch = await ExportCore.batchTransform({
    PDFLib, fontkit, fontBytes, bytes: out1,
    headerFooter: { footerCenter: '第 {page} 頁', kind: 'headerFooter' }
  });
  const textsBatch = await extractPages(batch);
  ok(textsBatch[0].includes('第 1 頁') &&
    !textsBatch.join(' ').includes('博成科技'),
    '批次加入先移除舊標記（舊格式相容）');

  const bates = HF.toExport(HF.normalizeSettings(
    { footerCenter: '&P', batesPrefix: 'DOC-', pad: 6 }, 'headerFooter'),
    { total: 4, current: 1 });
  ok(bates.batesPrefix === 'DOC-' && bates.pad === 6, 'Bates 前綴保留不丟棄');

  console.log('header-footer-test: ' + n + ' passed, 0 failed');
})().catch(e => { console.error(e); process.exit(1); });
