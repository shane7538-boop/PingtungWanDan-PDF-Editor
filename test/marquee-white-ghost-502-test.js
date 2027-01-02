/* #502 框選線條移開後再框選原位置白色殘影守門（靜態順序）
   真因：向量編輯預覽的白色遮罩（maskVectorOriginal 不透明白色描邊
   蓋原幾何）舊版畫在註解/框選草稿之後，壓在框選半透明藍色填色
   之上，再框選原位置浮現白線。修法：預覽屬頁面內容層，畫在
   overlay 最底；框選填色/註解/浮水印/格線/選取高亮全在其上。
   存檔真改寫內容串流、不寫白線，由 UI 測試存檔重開驗證。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n); } };

function fnBody(name) {
  const start = app.indexOf('function ' + name + '(');
  if (start < 0) return '';
  const next = app.indexOf('\nfunction ', start + 10);
  return app.slice(start, next < 0 ? undefined : next);
}
/* 主頁 drawOverlay：預覽在格線/浮水印/註解+框選草稿/選取框之前，
   向量選取高亮仍在最後（高亮以編輯後位置繪製） */
const overlay = fnBody('drawOverlay');
const ovPreview = overlay.indexOf('drawVectorEditsPreview(ctx)');
ok(ovPreview >= 0, '#502 主頁有向量編輯預覽');
ok(ovPreview < overlay.indexOf('drawGrid(ctx)') &&
   ovPreview < overlay.indexOf('drawWatermarkPreview(ctx)') &&
   ovPreview < overlay.indexOf('for (const a of anns) drawAnn(ctx, a)'),
  '#502 主頁遮罩在格線/浮水印/註解與框選填色之下');
ok(overlay.indexOf('drawVectorSelection(ctx)') >
   overlay.indexOf('for (const a of anns) drawAnn(ctx, a)'),
  '#502 主頁選取高亮仍在註解之上');
ok((overlay.match(/drawVectorEditsPreview\(ctx\)/g) || []).length === 1,
  '#502 主頁預覽只畫一次（不重複疊遮罩）');
/* 雙頁右頁/分割/連續捲動 drawAnnsToCanvas：同一順序 */
const alt = fnBody('drawAnnsToCanvas');
const altPreview = alt.indexOf('drawVectorEditsPreview(ctx, pageIdx)');
ok(altPreview >= 0, '#502 右頁/分割/連續有向量編輯預覽');
ok(altPreview < alt.indexOf('drawWatermarkPreview(ctx, pageIdx') &&
   altPreview < alt.indexOf('drawAnn(ctx, a)'),
  '#502 右頁/分割/連續遮罩在浮水印/註解與框選填色之下');
ok(alt.indexOf('drawVectorSelection(ctx, pageIdx)') >
   alt.indexOf('drawAnn(ctx, a)'),
  '#502 右頁/分割/連續選取高亮仍在註解之上');
ok((alt.match(/drawVectorEditsPreview\(ctx, pageIdx\)/g) || []).length === 1,
  '#502 右頁/分割/連續預覽只畫一次');
/* 遮罩機制保留（蓋底頁原線＋交叉線重繪），框選填色仍半透明 */
ok(app.includes("ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#ffffff'"),
  '#502 白色遮罩機制保留（只改層序）');
ok(app.includes('fillOpacity: 0.12'), '#502 框選填色半透明保留');
const refName = ['PDF', 'X' + 'Change'].join('-');
ok(!app.includes(refName), '公開文字不提參考產品名');

console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
