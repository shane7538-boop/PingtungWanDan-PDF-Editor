/* #500/#501 守門：圈選收線條+文字+圖片、文字選取模型、
   圖片把手以物件所在畫面繪製。行為驗證見
   test/ui-edit-all-content-500-501-test.js（真實滑鼠）。
   執行：node test/edit-all-content-500-501-test.js */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
const ux = fs.readFileSync(path.join(ROOT, 'src/renderer/ux.js'), 'utf8');
const app3 = fs.readFileSync(path.join(ROOT, 'src/renderer/app3.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n); } };

ok(/let selectedTexts = \[\]/.test(app), '#500 文字選取狀態存在');
ok(/function materializeSelectedTexts/.test(app) &&
   /eraseRect:/.test(app), '#500 文字移動/刪除轉 textblock 並擦原文');
ok(/pageTextObjectBlocks\(idx\)/.test(app) &&
   /selectImagesInRect\(idx, rect\)/.test(app),
  '#500 圈選同時收原文文字與原文件圖片');
ok(/moveSelectedTexts\(pageIdx, dx, dy\)/.test(app),
  '#500 整組移動含文字');
ok(/selectTextObject\(idx, blocks\[0\]/.test(app) &&
   !/偵測到「文字區塊」，進入原地編輯/.test(app),
  '#500 單點文字選取而非直接編輯');
ok(/additive: !!ctx\.additive, keepTool: true/.test(app),
  '#500 圖片加選保留整組與工具');
ok(/async function selectImagesInRect/.test(ux) &&
   /selectImagesInRect \}/.test(ux), '#500 UxLayer 圈選圖片入口');
ok(/function handleSurface\(pageIdx\)/.test(ux) &&
   /scroll-page\[data-idx=/.test(ux) &&
   /split-cont-page\[data-idx=/.test(ux) &&
   /page-holder2/.test(ux),
  '#501 把手以物件所在畫面（主頁/右頁/分割/連續）繪製');
ok(/function selectedAnnWithPage\(\)/.test(ux) &&
   !/const p = B\.pages && B\.pages\[B\.current\];\s*\n\s*if \(!p \|\| B\.selectedId/.test(ux),
  '#501 選取物件不限目前頁');
ok(/surface\.overlay\.getBoundingClientRect/.test(ux) &&
   /viewToPdfAlt\(ev\.clientX/.test(ux),
  '#501 把手拖曳以所在畫面座標換算');
ok(/res\.kind === 'text'/.test(app) && /res\.kind === 'text'/.test(app3),
  '#500 右頁/分割/連續拖文字整組移動');
ok(/textObjectHit\(pageIdx, pv\[0\], pv\[1\]\)/.test(ux),
  '#500 雙擊文字原地編輯');
console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
