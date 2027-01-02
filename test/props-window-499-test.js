/* #499 所有屬性視窗浮動／釘住（靜態）：同一個 #props 外框換內容，
   未釘選浮動拖標題列＋四邊四角拉伸、取消選取收合成右緣標籤，
   釘選停靠右側頁面讓位，位置大小釘住狀態記住。
   真實滑鼠量測見 test/ui-props-window-499-test.js。 */
'use strict';
const fs = require('fs');
const read = p => fs.readFileSync(p, 'utf8');
let pass = 0, fail = 0;
const check = (n, ok) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n); };
const shell = read('src/renderer/shell.js');
const css = read('src/renderer/styles.css');
const html = read('src/renderer/index.html');

check('標題列有釘子與拖移把手', html.includes('id="props-pin"') && html.includes('props-grip'));
check('右緣收合標籤存在', html.includes('id="props-tab"'));
check('浮動樣式圓角陰影不擠頁面', /#props\.props-floating\{position:absolute[^}]*border-radius:14px/.test(css));
check('釘選停靠回到版面欄頁面讓位', /#props\.props-pinned\{position:relative[^}]*flex:none/.test(css));
check('收合標籤右緣直式', /#props-tab\{position:absolute;right:0[^}]*writing-mode:vertical-rl/.test(css));
check('四邊四角拉伸把手', ['n','s','e','w','ne','nw','se','sw'].every(d =>
  shell.includes("props-win-resize-' + dir") && css.includes('.props-win-resize-' + d)));
check('拖標題列移動、釘選拖出撕下浮動',
  shell.includes("propsHead.addEventListener('mousedown'") && shell.includes('torn = true'));
check('位置大小釘住狀態記住', shell.includes("localStorage.setItem('propsWindow499'"));
check('取消選取收合成標籤、✕ 關閉不留標籤',
  shell.includes('function syncPropsTab()') && shell.includes('closeByUser'));
check('滑過標籤浮出、移開收合、點標籤固定',
  shell.includes("propsTab.addEventListener('mouseenter'") &&
  shell.includes("propsTab.addEventListener('click'") &&
  shell.includes("propsEl.addEventListener('mouseleave'"));
check('浮動時不被 AI 並排邏輯移走或暫藏',
  shell.includes("props.classList.contains('props-floating')"));
check('釘選與 AI 寬度不夠改切換顯示', shell.includes('room < 200'));
check('複驗：顯示後補並排，非頁面指標選取不蓋 AI',
  /applyPropsWin\(\);\s*\/\* 顯示後補右側面板並排[\s\S]*?layoutRightPanels\(\);/.test(shell));
check('複驗：只點標題列沒拖不標記手動擺放',
  shell.includes('只點標題列沒拖不算手動擺放') &&
  !shell.includes('if (torn) propsWin.placed = true;'));
check('複驗：peek 期間標籤保持可點（層級在浮動視窗之上）',
  shell.includes('const peekTab = propsPeek') &&
  /#props-tab\{position:absolute;right:0;top:42%;z-index:71;/.test(css));
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
