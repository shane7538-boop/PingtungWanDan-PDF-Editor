/* #477 縮圖右鍵擷取選取頁面開成新文件：接線守護（行為驗證見
   ui-thumb-extract-477-test.js 真實滑鼠/鍵盤） */
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
const ux = fs.readFileSync(path.join(ROOT, 'src/renderer/ux.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, ok) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n); };

check('右鍵選單有擷取選取頁面開成新文件（N 頁）',
  ux.includes("'擷取選取頁面開成新文件（' + selIdx.length + ' 頁）'") &&
  ux.includes('B.actions.extractToNewDoc(selIdx)'));
check('右鍵未選頁只該頁、多選中整批（沿用 selIdx）',
  ux.includes('const selIdx = thumbSel.has(idx)'));
check('原手打範圍另存保留', ux.includes("'擷取頁面…'") &&
  app.includes("rangeModal('擷取頁面範圍'") && app.includes("saveAs(idx, '擷取頁面.pdf')"));
check('依原頁序去重排序', app.includes(
  '.filter(i => src.pages[i]).sort((a, b) => a - b)'));
check('完整頁面深複製含註解', app.includes(
  'd.pages = clonePageItemsInto(pageItemsFromDoc(src, sorted), d)'));
check('來源換無路徑副本不覆寫原檔',
  app.includes('d.sources = d.sources.map(s => Object.assign({}, s, { path: null }))'));
check('新文件標未存（關閉會警示）', app.includes('current: 0, _dirty: true'));
check('書籤只帶選取頁並重映射', app.includes('pageMap.has(b.page)') &&
  app.includes('page: pageMap.get(b.page)'));
check('同名擷取文件自動編號', app.includes("'-擷取頁面 (' + n + ').pdf'"));
check('開成新分頁並切過去', app.includes('docs.push(d)') &&
  app.includes('await switchDoc(docs.length - 1)'));

const I = require('../src/i18n-core.js');
for (const loc of ['en', 'ru']) {
  check(loc + ' 選單標籤有翻譯',
    I.t(loc, '擷取選取頁面開成新文件') !== '擷取選取頁面開成新文件');
  check(loc + ' 狀態訊息無中文殘留',
    !/[一-鿿]/.test(I.t(loc,
      '已擷取 3 頁開成新文件（含註解，原文件保留；存檔時另存新檔，不會覆寫原檔）')));
  check(loc + ' 未選取提示有翻譯',
    I.t(loc, '請先在縮圖選取要擷取的頁面') !== '請先在縮圖選取要擷取的頁面');
}
console.log(pass + '/' + (pass + fail) + ' PASS');
process.exit(fail ? 1 : 0);
