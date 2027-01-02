/* #497 線寬欄位長小數格式化回歸：
   formatDecimal 收斂浮點雜訊、clampArrowSize 四捨五入、
   長小數雜訊判定、偏好設定長小數收斂、各線寬入口寫入前
   格式化接線盤點（工具列/格式列/屬性/向量/內容樹/偏好/
   圖片編輯器/全域防線）。 */
const fs = require('fs'); const path = require('path');
const CC = require('../src/callout-core.js');
const V8 = require('../src/v8-core.js');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* ---- formatDecimal ---- */
check('formatDecimal 0.10000000000000001 → 0.1',
  CC.formatDecimal(0.10000000000000001) === '0.1');
check('formatDecimal 0.1+0.2 浮點誤差 → 0.3',
  CC.formatDecimal(0.1 + 0.2) === '0.3', String(0.1 + 0.2));
check('formatDecimal 1.1-1 → 0.1', CC.formatDecimal(1.1 - 1) === '0.1');
check('formatDecimal 0.3/1.1/14.5 原樣',
  CC.formatDecimal(0.3) === '0.3' && CC.formatDecimal(1.1) === '1.1' &&
  CC.formatDecimal(14.5) === '14.5');
check('formatDecimal 整數去尾隨 0（2 → 2、60 → 60）',
  CC.formatDecimal(2) === '2' && CC.formatDecimal(60) === '60');
check('formatDecimal 兩位小數保留（0.15/0.25/2.25）',
  CC.formatDecimal(0.15) === '0.15' && CC.formatDecimal(0.25) === '0.25' &&
  CC.formatDecimal(2.25) === '2.25');
check('formatDecimal 字串輸入與非數值',
  CC.formatDecimal('0.1000000001') === '0.1' && CC.formatDecimal('x') === '' &&
  CC.formatDecimal(null) === '');
check('formatDecimal 不改變實際值（parse 回來等於 clamp 值）',
  [0.1, 0.3, 1.1, 14.5, 0.15].every(v =>
    parseFloat(CC.formatDecimal(v)) === CC.clampLineWidth(v)));

/* ---- 長小數雜訊判定 ---- */
check('isLongDecimalNoise 長小數判定',
  CC.isLongDecimalNoise('0.10000000000000001') === true &&
  CC.isLongDecimalNoise('0.30000000004') === true);
check('isLongDecimalNoise 正常輸入不誤判',
  ['0.1', '0.15', '1.1', '14.5', '2', '0.', '', '0.1234']
    .every(s => CC.isLongDecimalNoise(s) === false));

/* ---- clampArrowSize 四捨五入 ---- */
check('clampArrowSize 浮點誤差收斂',
  CC.clampArrowSize(0.70000000004) === 0.7 && CC.clampArrowSize(1.1000000001) === 1.1);
check('clampArrowSize 範圍與自訂值保留',
  CC.clampArrowSize(0.1) === 0.4 && CC.clampArrowSize(9) === 3 &&
  CC.clampArrowSize(1.25) === 1.25 && CC.clampArrowSize('x') === 1);

/* ---- 偏好設定長小數收斂 ---- */
check('mergePrefs defaultLineWidth 長小數收斂 0.1',
  V8.mergePrefs({ defaultLineWidth: 0.10000000000000001 }).defaultLineWidth === 0.1);
check('mergePrefs defaultLineWidth 0.30000000004 收斂 0.3',
  V8.mergePrefs({ defaultLineWidth: 0.30000000004 }).defaultLineWidth === 0.3);

/* ---- 各入口格式化接線盤點 ---- */
const app = read('src/renderer/app.js');
const shell = read('src/renderer/shell.js');
const v8 = read('src/renderer/v8.js');
const ie = read('src/renderer/image-editor.js');
check('工具列滑桿/數值同步格式化（syncStylePair fmt）',
  app.includes("syncStylePair('#opt-linewidth-range', '#opt-linewidth', true)"));
check('屬性滑桿/數值同步格式化（syncPair fmt）',
  app.includes("syncPair('#prop-lw-range', '#prop-lw', true)"));
check('屬性欄位初始值格式化（既有註解長小數不顯示）',
  app.includes("fmtDec(a.lineWidth || 2)"));
check('屬性改線寬同步工具列/格式列格式化',
  app.includes('el.value = fmtDec(a.lineWidth)'));
check('向量屬性欄位初始/寫回格式化＋clamp 收斂',
  app.includes('fmtDec(lw)') && app.includes('fmtDec(patch.lineWidth)') &&
  app.includes('clampLineWidth(src.value, 60, lw)'));
check('內容樹同步格式化（syncLeft v8-sh-lw）',
  app.includes("set('#v8-sh-lw', fmtDec("));
check('箭頭大小欄位格式化（prop/callout-lib）',
  app.includes('fmtDec(window.CalloutCore.clampArrowSize(a.arrowSize))') &&
  app.includes('fmtDec(calloutArrowSize)'));
check('全域防線涵蓋所有線寬/箭頭大小欄位 id',
  ['opt-linewidth', 'fmt-linewidth', 'prop-lw', 'vprop-lw', 'v8-sh-lw',
   'pref-defaultLineWidth', 'ie-brush-size-num', 'prop-arrow-size-num',
   'callout-lib-arrow-size', 'ie-arrow-size']
    .every(id => app.includes("'" + id + "'")) &&
  app.includes('isLongDecimalNoise'));
check('格式列互相同步格式化（shell copyCtl LW_IDS）',
  shell.includes('LW_IDS') && shell.includes('formatDecimal(from.value)'));
check('格式面板滑桿/數值同步格式化（shell）',
  shell.includes("r === 'fmt-linewidth-range'"));
check('偏好套用寫回欄位格式化＋記住設定 clamp（v8）',
  v8.includes('formatDecimal(p.defaultLineWidth)') &&
  v8.includes('clampLineWidth(v)') &&
  v8.includes("s.key === 'defaultLineWidth'"));
check('內容樹欄位初始值格式化（v8-sh-lw）',
  v8.includes('formatDecimal(\n        existing.lineWidth'));
check('圖片編輯器粗細滑桿/數值同步格式化',
  ie.includes('formatDecimal(el(\'ie-brush-size\').value)') &&
  ie.includes('formatDecimal(Math.min(120, lineWidthVal()))'));
check('表格框線為固定選單（無長小數欄位）',
  read('src/renderer/table.js').includes('[0.1, 0.25, 0.5, 0.75, 1, 1.5, 2.25, 3]'));

console.log(`\n結果: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
