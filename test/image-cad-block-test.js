/* 圖片轉 CAD 圖塊：描形狀＋細節、DXF 圖塊定義/插入、UI 入口。
   執行：node test/image-cad-block-test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('../src/image-cad-core.js');
const D = require('../src/dxf-core.js');
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };

function canvas(w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([255, 255, 255, 255], i * 4);
  return { width: w, height: h, data,
    set(x, y, rgb) { if (x >= 0 && y >= 0 && x < w && y < h) data.set([...rgb, 255], (y * w + x) * 4); } };
}
// 花瓶：外形 + 橫條紋細節
function vase() {
  const img = canvas(200, 240);
  for (let y = 20; y < 220; y++) {
    const t = (y - 20) / 200, half = 18 + 55 * Math.sin(Math.PI * Math.min(1, t * 1.15));
    for (let x = 0; x < 200; x++)
      if (Math.abs(x - 100) < half) img.set(x, y, y % 36 < 7 ? [30, 30, 160] : [70, 120, 200]);
  }
  return img;
}
// 腳踏車：兩輪圈 + 車架粗線 + 座椅/把手
function bicycle() {
  const img = canvas(320, 200);
  const thick = (x, y, r, rgb) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) img.set(x + dx, y + dy, rgb); };
  const line = (x1, y1, x2, y2, rgb) => {
    const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1));
    for (let i = 0; i <= n; i++) thick(Math.round(x1 + (x2 - x1) * i / n), Math.round(y1 + (y2 - y1) * i / n), 2, rgb);
  };
  for (const cx of [70, 250]) for (let a = 0; a < Math.PI * 2; a += 0.01)
    thick(Math.round(cx + 48 * Math.cos(a)), Math.round(140 + 48 * Math.sin(a)), 2, [20, 20, 20]);
  line(70, 140, 150, 70, [180, 30, 30]); line(150, 70, 235, 75, [180, 30, 30]);
  line(235, 75, 250, 140, [180, 30, 30]); line(150, 70, 165, 140, [180, 30, 30]);
  line(165, 140, 70, 140, [180, 30, 30]); line(165, 140, 235, 75, [180, 30, 30]);
  line(135, 62, 168, 62, [20, 20, 20]); line(228, 58, 248, 66, [20, 20, 20]);
  return img;
}

const v = C.imageToBlockDxf(D, vase(), { detail: 65, targetWidthMm: 120, name: 'vase-1' });
check('花瓶描出外形', v.stats.outline === 1, JSON.stringify(v.stats));
check('花瓶有細節線', v.stats.detail >= 5, 'detail=' + v.stats.detail);
check('圖塊寬度照指定 mm', Math.abs(v.stats.widthMm - 120) < 0.01);
check('圖塊名正規化', v.block.name === 'VASE_1');
check('DXF 含 BLOCK 定義與 INSERT', v.dxf.includes('\nBLOCK\n') && v.dxf.includes('\nINSERT\n') && v.dxf.includes('VASE_1'));
check('DXF 圖層分外形/細節', v.dxf.includes('BLOCK-OUTLINE') && v.dxf.includes('BLOCK-DETAIL'));
check('DXF 單位 mm', v.dxf.includes('$INSUNITS'));
const parsed = D.parseDxf(v.dxf);
const b = D.bounds(parsed.entities);
check('DXF 讀回圖元數一致', parsed.entities.length === v.stats.entities, parsed.entities.length + '/' + v.stats.entities);
check('DXF 讀回寬度約 120mm', b && Math.abs((b.maxX - b.minX) - 120) < 2, b && (b.maxX - b.minX).toFixed(2));
check('圖塊原點在左下附近', b && Math.abs(b.minX) < 2 && Math.abs(b.minY) < 2);

const bike = C.traceImageToBlock(bicycle(), { detail: 65, targetWidthMm: 1800, name: 'BICYCLE' });
check('腳踏車描出多部件', bike.stats.entities >= 3, JSON.stringify(bike.stats));
check('腳踏車寬高比例合理', bike.stats.widthMm === 1800 && bike.stats.heightMm > 700 && bike.stats.heightMm < 1200,
  bike.stats.widthMm + 'x' + bike.stats.heightMm);

const low = C.traceImageToBlock(vase(), { detail: 10, targetWidthMm: 100 });
const high = C.traceImageToBlock(vase(), { detail: 95, targetWidthMm: 100 });
check('細節量越高保留越多', high.stats.points > low.stats.points && high.stats.detail >= low.stats.detail,
  `low ${low.stats.detail}/${low.stats.points} high ${high.stats.detail}/${high.stats.points}`);

let threw = false;
try { C.traceImageToBlock(canvas(50, 50), {}); } catch (e) { threw = /找不到|描不出/.test(e.message); }
check('空白圖誠實失敗不產空圖塊', threw);

// UI 入口與打包
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
const prepare = fs.readFileSync(path.join(root, 'scripts/prepare-tauri-frontend.js'), 'utf8');
const convert = html.slice(html.indexOf('data-panel="convert"'), html.indexOf('data-panel="share"'));
check('轉換頁籤 CAD 群組有圖片轉圖塊入口', convert.includes('data-act="imageToCadBlock"') && convert.includes('圖片轉圖塊'));
check('入口在 PDF 轉 CAD 之後', convert.indexOf('data-act="imageToCadBlock"') > convert.indexOf('data-act="pdfToCad"'));
check('renderer 載入 image-cad-core', html.includes('../image-cad-core.js'));
check('Tauri 打包清單含 image-cad-core', prepare.includes("'image-cad-core.js'"));
check('action 實作描圖存檔', app.includes('imageToCadBlock: async') && app.includes('ImageCadCore.imageToBlockDxf'));
const i18n = require('../src/i18n-core.js');
for (const k of ['圖片轉圖塊', '圖片轉 CAD 圖塊', '細節量', '圖塊寬度 mm', '圖塊名稱'])
  check('英俄同步 ' + k, !!i18n.DICT.en[k] && !!i18n.DICT.ru[k]);

console.log(`\nimage-cad-block: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
