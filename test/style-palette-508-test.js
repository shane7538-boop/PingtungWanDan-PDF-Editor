/* #508 註解樣式調色盤：新增/編輯/連點、字型文字色背景色、文字大小自輸入。 */
const assert = require('assert');
const fs = require('fs'); const path = require('path');
const C = require('../src/style-palette-core.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
ok(C.DEFAULTS.length === 6, 'six defaults');
const custom = C.normalizeStyle({ id: 'c1', name: '我的藍筆', color: '1565C0',
  size: '27.5', width: '3.5', opacity: 80, fontFamily: 'dfkai', bold: true,
  textColor: '#0d47a1', bgColor: '#e3f2fd' });
ok(custom.size === 27.5 && custom.color === '#1565c0' && custom.fontFamily === 'dfkai'
  && custom.bold && custom.bgColor === '#e3f2fd', 'custom normalize incl typed size');
ok(C.normalizeStyle({ size: 9999 }).size === 500, 'size clamp high');
ok(C.normalizeStyle({ size: 'abc' }).size === 14, 'size fallback');
ok(C.normalizeStyle({ size: 0 }).size === 1, 'size clamp low');
const merged = C.mergeStyles([custom,
  { id: 'purple-proof', name: '紫色校對改', size: 20 }, null, 'junk']);
ok(merged.length === 7, 'custom appended, junk skipped');
ok(merged.find(s => s.id === 'purple-proof').size === 20, 'preset override by id');
ok(merged.find(s => s.id === 'purple-proof').color === '#6a1b9a', 'override keeps other fields');
const diff = C.diffForStore(merged);
ok(diff.length === 2, 'only changed+custom stored');
ok(C.mergeStyles(diff).length === 7, 'store roundtrip');
const v6 = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/v6.js'), 'utf8');
for (const s of ['＋ 新增樣式', '編輯樣式', 'dblclick', 'se-size', 'type="number"',
  '文字顏色', '文字背景色', 'annStyles', 'annTextColor', 'annBgColor'])
  ok(v6.includes(s), 'v6 has ' + s);
const html = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
ok(html.includes('style-palette-core.js'), 'core loaded');
const prep = fs.readFileSync(path.join(__dirname, '..', 'scripts/prepare-tauri-frontend.js'), 'utf8');
ok(prep.includes('style-palette-core.js'), 'tauri packaging includes core');
console.log('style-palette-508: ' + n + '/' + n + ' passed');
