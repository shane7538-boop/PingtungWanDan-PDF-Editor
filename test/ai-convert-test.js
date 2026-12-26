/* #238 第一期：AI 轉換核心測試 */
const assert = require('assert');
const C = require('../src/ai-convert-core.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

// 型別辨識
ok(C.classifyCellValue('1,234.50').value === 1234.5, 'number');
ok(C.classifyCellValue('12.5%').type === 'percent', 'percent');
ok(C.classifyCellValue('NT$8,800').type === 'currency', 'currency');
ok(C.classifyCellValue('2026-12-26').type === 'date', 'date');
ok(C.classifyCellValue('民國115/12/26').value === '2026-12-26', 'roc date');
ok(C.classifyCellValue('(500)').value === -500, 'paren negative');
ok(C.classifyCellValue('0912345678').type === 'text', 'phone stays text');

// 表格歸位
const t = C.itemsToTable([
  { str: '品名', x: 0, y: 0, h: 12 }, { str: '金額', x: 200, y: 0, h: 12 },
  { str: '蘋果', x: 0, y: 20, h: 12 }, { str: '1,200', x: 200, y: 20, h: 12 },
]);
ok(t.cols === 2 && t.rows[1][0] === '蘋果', 'table grid');
ok(t.typedRows[1][1].value === 1200, 'table typed');

// 文件結構
const s = C.blocksToStructure([
  { text: '大標題', size: 24 }, { text: '小標', size: 16 },
  { text: '內文段落文字', size: 12 }, { text: '• 項目一', size: 12 },
]);
ok(s[0].kind === 'heading' && s[0].level === 1, 'h1');
ok(s[2].kind === 'paragraph' && s[3].kind === 'list', 'para/list');

// 建築分層：牆雙線、窗三線、門弧+扇、尺寸文字
const ents = [
  { type: 'line', x1: 0, y1: 0, x2: 300, y2: 0 },
  { type: 'line', x1: 0, y1: 12, x2: 300, y2: 12 },
  { type: 'line', x1: 0, y1: 100, x2: 120, y2: 100 },
  { type: 'line', x1: 0, y1: 106, x2: 120, y2: 106 },
  { type: 'line', x1: 0, y1: 112, x2: 120, y2: 112 },
  { type: 'arc', cx: 400, cy: 0, r: 60, start: 0, end: Math.PI / 2 },
  { type: 'line', x1: 400, y1: 0, x2: 460, y2: 0 },
  { type: 'text', x: 140, y: -25, text: '3000' },
  { type: 'text', x: 50, y: 50, text: '客廳' },
  { type: 'line', x1: 0, y1: -30, x2: 300, y2: -30 },
];
const r = C.classifyArchEntities(ents);
ok(r.counts.WALL >= 2, 'wall ' + JSON.stringify(r.counts));
ok(r.counts.WINDOW >= 2, 'window ' + JSON.stringify(r.counts));
ok(r.counts.DOOR === 2, 'door ' + JSON.stringify(r.counts));
ok(r.counts.DIM === 1 && r.counts.TEXT === 1, 'dim/text');

// 比例：3000mm 對 300 單位 = 10 mm/unit
const sc = C.estimateScale(ents);
ok(sc && Math.abs(sc.mmPerUnit - 10) < 0.01, 'scale ' + JSON.stringify(sc));

// AI JSON 解析與防幻覺
ok(C.parseAiStructure('前言 {"blocks":[{"kind":"heading","level":1,"text":"題"}]}', 'doc').blocks.length === 1, 'ai doc');
ok(C.parseAiStructure('不是JSON', 'doc') === null, 'ai reject');
ok(C.parseAiStructure('{"walls":[]}', 'arch').doors.length === 0, 'ai arch defaults');
ok(C.aiPrompt('arch').includes('walls'), 'prompt');

console.log('ai-convert-test: ' + n + ' passed');
