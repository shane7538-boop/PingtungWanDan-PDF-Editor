/* #543 PDF→DXF：CS/SCN 顏色、W 裁切夾取、頁面範圍、文字顏色、Form 展開接線 */
'use strict';
const fs = require('fs'); const path = require('path');
const V8 = require('../src/v8-core.js'); const Cad = require('../src/cad-core.js');
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

/* 顏色：DeviceRGB CS/SCN、命名空間 scn、CMYK、Gray */
const content = [
  '/DeviceRGB CS 1 0 0 SCN 0 0 m 100 0 l S',
  '/Cs1 cs 0 0 1 scn 0 10 m 100 10 l 100 20 l h f',
  '0 1 0 0 K 0 30 m 100 30 l S',
  '0.5 G 0 40 m 100 40 l S',
  'BT /DeviceRGB cs 0 1 0 scn (HELLO) Tj ET'
].join('\n');
const shapes = V8.parseVectorPaths(content);
check('CS/SCN 紅色描邊', shapes[0] && shapes[0].stroke.join() === '1,0,0', JSON.stringify(shapes[0] && shapes[0].stroke));
check('命名 cs/scn 藍色填色', shapes[1] && shapes[1].fill.join() === '0,0,1');
check('CMYK 轉 RGB', shapes[2] && shapes[2].stroke.join() === '1,0,1');
check('Gray 描邊', shapes[3] && shapes[3].stroke[0] === 0.5);
const tc = V8.extractTextColors(content);
check('文字填色擷取', tc.length === 1 && tc[0].text === 'HELLO' && tc[0].color.join() === '0,1,0', JSON.stringify(tc));
const dxf1 = Cad.pdfVectorToDxf(shapes, [{ text: 'HELLO', x: 0, y: 50, height: 12, color: tc[0].color }], { unit: 'mm' });
check('DXF 420 紅/藍/綠真色', dxf1.dxf.includes('\n420\n16711680') && dxf1.dxf.includes('\n420\n255') && dxf1.dxf.includes('\n420\n65280'));
check('DXF 無全黑 420', !dxf1.dxf.includes('\n420\n0\n'));

/* 裁切：W 矩形夾取，圖元不外溢 */
const clipContent = 'q 0 0 100 100 re W n 1 0 0 RG -500 -500 m 500 500 l S Q 0 0 m 50 50 l S';
const cs2 = V8.parseVectorPaths(clipContent);
check('W 裁切矩形保留', cs2[0] && cs2[0].clipRect && cs2[0].clipRect.join() === '0,0,100,100', JSON.stringify(cs2[0] && cs2[0].clipRect));
check('Q 後裁切解除', cs2[1] && !cs2[1].clipRect);
const dxf2 = Cad.pdfVectorToDxf(cs2, [], { unit: 'mm', pageRectPt: [0, 0, 420, 297] });
const pts = dxf2.entities.flatMap(e => e.points || []);
check('裁切後座標在頁面內', pts.every(p => p[0] >= -0.001 && p[1] >= -0.001 && p[0] <= 100 * 25.4 / 72 + 0.01 && p[1] <= 100 * 25.4 / 72 + 0.01), JSON.stringify(pts));

/* 頁面範圍：無 W 也夾取（p2 外溢回歸） */
const far = [{ points: [[-4000, -2000], [2000, 1000]], closed: false, paint: 'stroke', stroke: [1, 0, 0],
  bbox: [-4000, -2000, 6000, 3000], segments: [{ op: 'm', pts: [[-4000, -2000]] }, { op: 'l', pts: [[2000, 1000]] }] }];
const dxf3 = Cad.pdfVectorToDxf(far, [], { unit: 'mm', pageRectPt: [0, 0, 1191, 842] });
const pts3 = dxf3.entities.flatMap(e => e.points || []);
check('頁面範圍夾取不外溢', pts3.length >= 2 && pts3.every(p => p[0] >= 0 && p[1] >= 0 && p[0] <= 420.2 && p[1] <= 297.1), JSON.stringify(pts3));

/* 接線：Form 展開、不截斷、pageRectPt */
const app = read('src/renderer/app.js'), v6 = read('src/renderer/v6.js');
check('Form XObject 展開接線', v6.includes('pageCadContentString') && v6.includes("'/Form'") && app.includes('pageCadContentString'));
check('CAD 不以 4MB 截斷', app.includes('Math.max(prefs.contentStreamLimitMB || 0, 64)'));
check('pageRectPt 傳入', app.includes('pageRectPt: pg.w && pg.h'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
