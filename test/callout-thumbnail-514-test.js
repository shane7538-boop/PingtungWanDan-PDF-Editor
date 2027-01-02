/* #514 標註樣式庫真縮圖：42 種依實際形狀/顏色/線型/底色/文字色繪 SVG，
   範例文字置中；自訂樣式物件相容；兩處樣式格共用、選取打勾。 */
const fs = require('fs'); const path = require('path');
const C = require('../src/callout-core.js');
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
check('42 種樣式', C.STYLES.length === 42);
check('每種縮圖含形狀路徑與範例文字', C.STYLES.every(s => {
  const v = C.thumbnailSvg(s);
  return v.includes('class="cs-thumb"') && v.includes('<path') && v.includes('標註文字') && !v.includes('>T<');
}));
const by = n => C.thumbnailSvg(C.styleByName(n));
check('雲朵填滿白字', by('紅色雲').includes('fill="#d32f2f"') && by('紅色雲').includes('fill="#ffffff">標註文字'));
check('虛線/點線線型', by('黑色虛線').includes('stroke-dasharray="6 4"') && by('紅色點線').includes('stroke-dasharray="1 4"'));
check('雙線內框', (by('黑色雙線').match(/<rect/g) || []).length === 1);
check('漫畫尾巴一體路徑', by('漫畫對話框').includes('L98.0 8.0'));
check('思考泡泡小圓尾', (by('思考泡泡').match(/<circle/g) || []).length === 2);
check('爆炸框黃底', by('黃色爆炸框').includes('fill="#ffeb3b"'));
check('淺底文字色', by('警告黃底').includes('fill="#fff8e1"') && by('警告黃底').includes('fill="#5d4037">標註文字'));
check('自訂樣式相容', C.thumbnailSvg({ name: '我的', color: '#123456', shape: 'pill', fill: '#eeeeee', textColor: '#111111' }).includes('#123456'));
const app = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8');
const ie = fs.readFileSync(path.join(__dirname, '../src/renderer/image-editor.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../src/renderer/styles.css'), 'utf8');
check('樣式庫用真縮圖+打勾', app.includes('thumbnailSvg(st,') && app.includes('cs-check'));
check('圖片編輯器同縮圖+選取切換', ie.includes('thumbnailSvg(st,') && ie.includes("classList.toggle('active'"));
check('選取藍框打勾樣式', css.includes('.cs-check{') && css.includes('.callout-style-btn.active{border:2px'));
/* Egg W 複驗補：自訂樣式欄位注入跳脫、範例文字在地化、
   建立標註草稿帶齊 shape 等欄位（否則存檔變矩形，與縮圖不一致） */
const evil = C.thumbnailSvg({ color: 'red"/><script>alert(1)</script>', fill: '#fff' }, '<b>x</b>');
check('縮圖跳脫顏色/標籤注入', !evil.includes('<script>') && !evil.includes('<b>x</b>') && evil.includes('&lt;b&gt;'));
check('縮圖範例文字可傳在地化標籤', C.thumbnailSvg(C.styleByName('紅色'), 'Callout text').includes('>Callout text</text>'));
const drafts = (app.match(/shape: cst\.shape, borderStyle: cst\.borderStyle, lineWidthMul: cst\.lineWidthMul, textColor: (?:o\.textColor \|\| )?cst\.textColor/g) || []).length;
check('標註建立路徑帶齊樣式欄位（>=3 處）', drafts >= 3, String(drafts));
const exp = fs.readFileSync(path.join(__dirname, '../src/export-core.js'), 'utf8');
check('匯出以 styleName 回推形狀', exp.includes('annStyle.shape') && exp.includes('annStyle.textColor'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
