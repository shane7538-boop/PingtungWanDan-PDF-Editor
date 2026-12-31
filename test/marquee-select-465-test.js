/* #465 圈選多選＋多選移動殘影守門（靜態） */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
const app3 = fs.readFileSync(path.join(ROOT, 'src/renderer/app3.js'), 'utf8');
const ux = fs.readFileSync(path.join(ROOT, 'src/renderer/ux.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('  ok', n); } else { fail++; console.log('  FAIL', n); } };

ok(app.includes('async function marqueeSelectObjects'), '圈選核心存在');
ok(app.includes('segmentIntersectsRect'), '線段相交判定（長線穿框也選）');
ok(app.includes('marqueeDrag'), '主頁選取工具圈選');
ok(app.includes("kind: 'marquee'"), '右頁/分割圈選');
ok(app3.includes('marqueeSelectObjects'), '連續捲動圈選');
ok(ux.includes('marqueeSelectObjects'), '編輯物件圈選');
ok(app.includes('additive: m.additive') && app3.includes('additive: d.additive'),
  'Shift 圈選加選');
ok(app.includes('drawVectorEditsPreview(ctx, pageIdx)'),
  '右頁/分割/連續畫向量編輯預覽（殘影真因）');
ok(app.includes('drawVectorSelection(ctx, pageIdx)'),
  '右頁/分割/連續畫圈選高亮');
ok(app.includes('function moveSelectionGroup'), '整組移動統一路徑');
ok(app.includes('moveSelectionGroup(current') &&
   app.includes('moveSelectionGroup(drag.idx') &&
   app3.includes('B.moveSelectionGroup'),
  '主頁/右頁/連續拖註解線條一起移動');
ok(app.includes('keepGroup'), '拖已多選註解保留整組');
ok(app.includes('(sh.lineWidth || 1) * scale + 2'), '遮罩蓋抗鋸齒殘影');
ok(app.includes('vector-shapes-loaded') && app3.includes('vector-shapes-loaded'),
  '形狀載入後重繪不留殘影');
ok(!app.includes('PDF-XChange') && !app3.includes('PDF-XChange') &&
   !ux.includes('PDF-XChange'), '公開文字不提參考產品名');

console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
