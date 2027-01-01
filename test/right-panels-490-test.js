/* #490 右側 AI 面板與屬性面板重疊截斷（靜態）：屬性面板浮動貼右緣
   z70 蓋住 AI 面板右側，兩邊無讓位。修法在 shell.js
   layoutRightPanels：寬度夠並排（屬性左移貼 AI 左側、浮動不擠 PDF），
   不夠改切換（後開/後操作顯示、先開暫藏、關閉還原）。
   真實滑鼠量測見 test/ui-right-panels-490-test.js。 */
'use strict';
const fs = require('fs');
const read = p => fs.readFileSync(p, 'utf8');
let pass = 0, fail = 0;
const check = (n, ok) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n); };
const shell = read('src/renderer/shell.js');
const css = read('src/renderer/styles.css');

check('有 layoutRightPanels 讓位邏輯', shell.includes('function layoutRightPanels()'));
check('任一面板關閉就還原（清暫藏與 right 偏移）',
  /if \(props\.hidden \|\| aiDock\.hidden\) \{\s*props\.classList\.remove\('panel-yielded', 'props-beside-ai'\);\s*aiDock\.classList\.remove\('panel-yielded'\);\s*props\.style\.right = '';/ .test(shell));
check('不重疊（AI 浮動視窗擺別處）不動屬性面板',
  shell.includes('if (!overlap) return;'));
check('並排條件留至少 200px PDF 且不蓋左窗格',
  shell.includes("shiftedLeft >= sidebar.getBoundingClientRect().right + 200"));
check('並排時屬性面板右緣貼 AI 左緣',
  shell.includes("props.style.right = Math.round(mainR.right - aiR.left) + 'px';") &&
  shell.includes("props.classList.add('props-beside-ai');"));
check('窄視窗切換：後開/後操作顯示、先開暫藏',
  shell.includes("const winner = lastRightPanel || 'props';") &&
  shell.includes("(winner === 'props' ? aiDock : props).classList.add('panel-yielded');"));
check('開/關面板（hidden 變化）觸發重新排版且開啟者優先',
  shell.includes("if (!el.hidden) lastRightPanel = name;") &&
  shell.includes("attributeFilter: ['hidden']"));
check('視窗縮放重新排版', shell.includes("window.addEventListener('resize', layoutRightPanels);"));
check('AI 拖移/拉伸/最大化/釘選後重新排版',
  shell.includes("layoutRightPanels(); /* #490 AI 位置/大小/釘選改變"));
check('屬性面板拉寬後重新排版',
  shell.includes("layoutRightPanels(); /* #490 拉寬後放不下並排就改切換 */"));
check('點文件區選取物件切回屬性面板',
  shell.includes("if (props && !props.hidden) activateRightPanel('props');"));
check('功能列 AI 按鈕切回 AI 面板',
  shell.includes('[data-act^="v10Ai"]') && shell.includes("activateRightPanel('ai')"));
check('暫藏中的 AI 不被自動收合吃掉（等還原）',
  shell.includes("if (aiDock.classList.contains('panel-yielded')) return;"));
check('暫藏樣式 display none（hidden 不動、狀態保留）',
  /#props\.panel-yielded,#ai-dock\.panel-yielded\{display:none!important\}/.test(css));
check('並排時屬性面板右邊框與 AI 分隔',
  /#props\.props-beside-ai\{border-right:1px solid var\(--border\)\}/.test(css));
check('aria-expanded 反映暫藏狀態',
  shell.includes("!dock.classList.contains('panel-yielded')") &&
  shell.includes("!props.classList.contains('panel-yielded')"));
check('屬性面板維持浮動不擠壓 PDF（absolute z70 不變）',
  /#props\{position:absolute;top:0;right:0;bottom:0;z-index:70/.test(css));
check('暫藏中點 AI 圖示切回顯示不關閉',
  shell.includes("activateRightPanel('ai'); return;"));
check('暫藏中點屬性圖示切回顯示不關閉',
  shell.includes("activateRightPanel('props'); return;"));
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
