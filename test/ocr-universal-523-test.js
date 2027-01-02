/* #523 萬用 OCR：模式/語言/格線/透視/陰影/分數/表格/RichTextBox/正確率。
   自產合成圖（像素陣列）量測，不依賴外部檔案。 */
const assert = require('assert');
const OC = require('../src/ocr-core.js');
const V7 = require('../src/v7-core.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

/* 模式與參數 */
ok(OC.MODES.length === 6, '六種模式');
const math = OC.modeConfig('math', 'auto');
ok(math.tessLang === 'eng' && math.whitelist.includes('0123456789'), '數學白名單');
ok(math.pre.gridRemove && math.psm === 6, '數學格線移除+PSM6');
ok(OC.modeConfig('handwriting').vision === 'prefer', '手寫視覺優先');
ok(OC.modeConfig('table').pre.gridRemove, '表格格線移除');
ok(OC.modeConfig('photo').pre.perspective, '照片透視');
ok(OC.modeConfig('auto', 'jpn').tessLang === 'jpn', '語言手動鎖定');
ok(OC.modeConfig('auto', 'digits').whitelist.length > 5, '純數字白名單');

/* 語言偵測 */
ok(OC.detectLanguage('3.6 : 5.2 18.2').lang === 'digits', '數字偵測');
ok(OC.detectLanguage('繁體中文測試文件').lang === 'chi_tra+eng', '繁中偵測');
ok(OC.detectLanguage('Привет мир тест').lang === 'rus', '俄文偵測');
ok(OC.detectLanguage('こんにちは世界').lang === 'jpn', '日文偵測');

/* 合成影像工具 */
function makeGray(w, h, bg) {
  return { gray: new Float32Array(w * h).fill(bg == null ? 255 : bg), w, h };
}
function rect(g, x0, y0, x1, y1, v) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g.gray[y * g.w + x] = v || 0;
}

/* 虛線格線移除保留文字塊 */
{
  const g = makeGray(400, 200, 210);
  for (let x = 10; x < 390; x += 28) rect(g, x, 100, x + 16, 102, 120); // 虛線
  rect(g, 40, 40, 90, 80, 0); rect(g, 120, 40, 170, 80, 0); // 文字塊
  const r = OC.removeGridLines(g, 160);
  ok(r.removed > 100, '虛線移除像素 ' + r.removed);
  ok(r.gray.gray[60 * 400 + 60] === 0, '文字塊保留');
  ok(r.gray.gray[100 * 400 + 210] === 255, '虛線段清除');
}
/* 表格實線移除 */
{
  const g = makeGray(400, 200);
  rect(g, 0, 98, 400, 101, 0); rect(g, 198, 0, 201, 200, 0);
  rect(g, 40, 40, 90, 80, 0);
  const r = OC.removeGridLines(g, 128);
  ok(r.gray.gray[99 * 400 + 300] === 255, '實線列清除');
  ok(r.gray.gray[60 * 400 + 199] === 255, '實線欄清除');
  ok(r.gray.gray[60 * 400 + 60] === 0, '格內文字保留');
}
/* 去陰影灰底拉白 */
{
  const g = makeGray(300, 200, 190);
  rect(g, 50, 50, 110, 90, 30);
  const out = OC.removeShadow(g);
  ok(out.gray[10 * 300 + 10] > 235, '灰底拉白 ' + out.gray[10 * 300 + 10]);
  ok(out.gray[70 * 300 + 70] < 90, '文字仍暗');
}
/* 透視：梯形文件校正；鋪滿畫面不校正 */
{
  const g = makeGray(600, 400, 170);
  for (let y = 60; y < 340; y++) {
    const t = (y - 60) / 280, x0 = 120 - 60 * t, x1 = 480 + 60 * t;
    for (let x = Math.round(x0); x < x1; x++) g.gray[y * 600 + x] = 240;
  }
  rect(g, 200, 120, 400, 140, 0);
  const pc = OC.perspectiveCorrect(g, 200);
  ok(pc.applied, '梯形文件透視校正');
  ok(pc.gray.w > 300 && pc.gray.h > 200, '校正尺寸');
  const full = makeGray(400, 300); rect(full, 10, 10, 390, 290, 0);
  ok(!OC.perspectiveCorrect(full, 128).applied, '掃描件鋪滿不扭曲');
}
/* 前處理管線整合 + 細去歪斜 */
{
  const w = 400, h = 200, data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 210; data[i * 4 + 3] = 255; }
  const pre = V7.preprocessOcr({ data, w, h },
    { deskew: true, contrast: true, gridRemove: true, shadow: true, perspective: true });
  ok(pre.image.w === w && pre.meta && pre.meta.stats, '管線回傳統計');
}
/* 自動模式判斷 */
ok(OC.detectMode({ hasGrid: true, background: 210 }, '3.6 5.2 18') === 'math', '格線+數字=數學');
ok(OC.detectMode({ hasGrid: true, background: 255 }, '品名 數量') === 'table', '格線=表格');
ok(OC.detectMode({ hasGrid: false, background: 190 }, 'hello') === 'photo', '灰底=照片');
ok(OC.detectMode({ hasGrid: false, background: 255 }, '公文內容') === 'document', '一般文件');

/* 分數還原 */
{
  const words = [
    { text: '13', confidence: 90, bbox: { x0: 100, y0: 40, x1: 140, y1: 70 } },
    { text: ':', confidence: 90, bbox: { x0: 160, y0: 55, x1: 175, y1: 85 } },
    { text: '52', confidence: 90, bbox: { x0: 195, y0: 40, x1: 235, y1: 70 } },
    { text: '16', confidence: 88, bbox: { x0: 100, y0: 80, x1: 140, y1: 110 } },
    { text: '112', confidence: 88, bbox: { x0: 190, y0: 80, x1: 240, y1: 110 } }
  ];
  const text = OC.postprocess({ text: '', words }, 'math');
  ok(text.includes('13/16') && text.includes('52/112'), '分數合併: ' + text);
}
/* 表格 TSV */
{
  const mk = (t, x, y) => ({ text: t, confidence: 95, bbox: { x0: x, y0: y, x1: x + 60, y1: y + 30 } });
  const words = [mk('Item', 40, 40), mk('Qty', 340, 40), mk('Apple', 40, 160), mk('12', 340, 160)];
  const tsv = OC.postprocess({ text: '', words }, 'table');
  ok(tsv === 'Item\tQty\nApple\t12', '表格欄列 TSV: ' + JSON.stringify(tsv));
}
/* Rich TextBox 資料與編輯寫回 */
{
  const words = [
    { text: 'Hello', confidence: 95, bbox: { x0: 10, y0: 10, x1: 80, y1: 40 } },
    { text: 'wrld', confidence: 31, bbox: { x0: 90, y0: 10, x1: 150, y1: 40 } }
  ];
  const rich = OC.richLines(words, '');
  ok(rich[0].words[1].low === true && rich[0].words[0].low === false, '低信心標示');
  const edited = OC.applyRichEdit(words, 'Hello world');
  ok(edited[1].text === 'world' && edited[1].bbox.x0 === 90, '編輯寫回座標保留');
}
/* 品質擇優與正確率 */
ok(OC.accuracy('3.6:5.2', '3.6:5.2') === 1, '正確率全對');
ok(OC.accuracy('3.6:5.2', 's/n/e') < 0.3, '亂碼正確率低');
{
  const good = { text: '(4) 3.6 : 5.2', words: [{ text: '3.6', confidence: 96, bbox: { x0: 0, y0: 0, x1: 10, y1: 10 } }] };
  const bad = { text: 's n e ~^|', words: [{ text: 's', confidence: 20, bbox: { x0: 0, y0: 0, x1: 10, y1: 10 } }] };
  ok(OC.chooseBetter(bad, good) === good, '雙引擎擇優');
}
ok(OC.visionPrompt('math', 'draft').includes('13/16') === false, '視覺提示不洩範例答案');
ok(OC.visionPrompt('math', '').includes('虛線格線'), '數學視覺提示');

/* Egg W 複驗補：300dpi 中文表格逐字切詞不拆欄、CJK 空格移除、
   分數合併可重跑、Rich 中文編輯拆字對座標、白名單清除/視覺本機限定 */
{
  const mk = (t, x, y) => ({ text: t, confidence: 95, bbox: { x0: x, y0: y, x1: x + 64, y1: y + 64 } });
  const words = [mk('品', 140, 135), mk('名', 204, 135), mk('數', 600, 135), mk('量', 664, 135),
    mk('蘋', 140, 285), mk('果', 204, 285), mk('12', 600, 285)];
  ok(OC.tableText(words) === '品名\t數量\n蘋果\t12',
    '中文表格 TSV 不拆欄: ' + JSON.stringify(OC.tableText(words)));
}
ok(OC.postprocess({ text: '屏 東 萬 丹 English 混 排', words: [] }, 'document') ===
  '屏東萬丹 English 混排', 'CJK 逐字空格移除');
{
  const words = [
    { text: '13', confidence: 90, bbox: { x0: 100, y0: 40, x1: 140, y1: 70 } },
    { text: '16', confidence: 88, bbox: { x0: 100, y0: 80, x1: 140, y1: 110 } }
  ];
  const once = OC.postprocess({ text: '', words }, 'math');
  const twice = OC.postprocess({ text: '', words }, 'math');
  ok(once === '13/16' && twice === '13/16', '分數合併重跑一致');
}
{
  const words = ['屏', '東', '萬', '丹'].map((t, i) => ({
    text: t, confidence: 90, bbox: { x0: i * 70, y0: 0, x1: i * 70 + 64, y1: 64 } }));
  const edited = OC.applyRichEdit(words, '屏東萬丹市');
  ok(edited.length === 5 && edited[3].bbox.x0 === 210 && edited[4].bbox.x0 > 210,
    'Rich 中文編輯拆字對座標');
}
{
  const fs = require('fs'); const path = require('path');
  const ocrJs = fs.readFileSync(path.join(__dirname, '../src/ocr.js'), 'utf8');
  const bridge = fs.readFileSync(path.join(__dirname, '../src/renderer/bridge.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8');
  ok(ocrJs.includes("tessedit_char_whitelist: params.whitelist || ''") &&
     bridge.includes("tessedit_char_whitelist: params.whitelist || ''"),
     '白名單每次設定、空字串清除（不黏住）');
  ok(app.includes("if (cfg.engine === 'api') return null;"),
     '視覺複核只用本機引擎，不送雲端 API');
  ok(app.includes('未辨識到文字（空白頁或影像品質不足'),
     '空白/低品質誠實回報，不假裝成功');
}
{
  const words = ['屏', '東', '萬', '丹'].map((t, i) => ({
    text: t, confidence: 90, bbox: { x0: i * 70, y0: 0, x1: i * 70 + 64, y1: 64 } }));
  words.push({ text: 'English', confidence: 95, bbox: { x0: 300, y0: 0, x1: 460, y1: 64 } });
  const merged = OC.mergeCjkWords(words);
  ok(merged.length === 2 && merged[0].text === '屏東萬丹' && merged[0].bbox.x1 === 274,
    '文字層相鄰中文字合併成詞（存檔可搜尋）');
}

console.log('ocr-universal-523-test: ' + n + ' passed, 0 failed');
