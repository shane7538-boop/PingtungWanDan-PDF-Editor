/* #523 萬用 OCR 共用核心（純運算，可測）：模式/語言/前處理/後處理/正確率。
   Electron 主程序、Tauri bridge（WASM/CLI）、renderer 共用同一份參數定義，
   避免三路徑各自寫死語言與參數（#523 真因之一）。 */
(function (global) {
'use strict';

var MODES = [
  { id: 'auto', label: '自動判斷（推薦）', desc: '先看文件類型與語言，再選引擎與前處理' },
  { id: 'document', label: '一般掃描文件', desc: '公文、書頁、合約：去歪斜、對比、二值化' },
  { id: 'math', label: '數字／數學', desc: '分數、比例、算式：數字白名單＋分數結構還原' },
  { id: 'table', label: '表格', desc: '格線移除後逐格辨識，保留欄列結構' },
  { id: 'photo', label: '照片文件', desc: '歪斜＋透視校正、陰影與反光處理' },
  { id: 'handwriting', label: '手寫', desc: '本機視覺模型優先，低信心逐字標示' }
];
var LANGS = [
  { id: 'auto', label: '自動偵測' },
  { id: 'chi_tra+eng', label: '繁體中文' },
  { id: 'eng', label: 'English' },
  { id: 'jpn', label: '日本語' },
  { id: 'kor', label: '한국어' },
  { id: 'rus', label: 'Русский' },
  { id: 'digits', label: '純數字' }
];
var MATH_WHITELIST = '0123456789.:/()+-=xX%又';

/* 模式 -> Tesseract 參數 + 前處理預設 + 視覺複核策略。
   langChoice: LANGS id；auto 時先用 chi_tra+eng 快掃再依文字腳本切換。 */
function modeConfig(mode, langChoice) {
  mode = MODES.some(function (m) { return m.id === mode; }) ? mode : 'auto';
  var lang = langChoice || 'auto';
  var cfg = {
    mode: mode, langChoice: lang,
    tessLang: 'chi_tra+eng', whitelist: '', psm: 3,
    pre: { deskew: true, contrast: true, binarize: false, gridRemove: false,
           shadow: false, perspective: false, upscale: 1 },
    vision: 'auto' /* auto=低信心才複核 prefer=優先視覺 off=不用 */
  };
  if (mode === 'document') { cfg.pre.binarize = true; }
  if (mode === 'math') {
    cfg.tessLang = 'eng'; cfg.whitelist = MATH_WHITELIST; cfg.psm = 6;
    cfg.pre.gridRemove = true; cfg.pre.shadow = true; cfg.pre.upscale = 1.5;
  }
  if (mode === 'table') {
    cfg.psm = 6; cfg.pre.gridRemove = true; cfg.pre.binarize = true;
  }
  if (mode === 'photo') {
    cfg.pre.perspective = true; cfg.pre.shadow = true; cfg.pre.gridRemove = true;
  }
  if (mode === 'handwriting') {
    cfg.psm = 6; cfg.pre.shadow = true; cfg.pre.upscale = 1.5; cfg.vision = 'prefer';
  }
  if (lang === 'digits') { cfg.tessLang = 'eng'; cfg.whitelist = MATH_WHITELIST; }
  else if (lang !== 'auto') cfg.tessLang = lang;
  return cfg;
}

/* 文字腳本偵測（自動語言切換依據） */
function detectLanguage(text) {
  var s = String(text || '');
  var counts = { chi: 0, jpn: 0, kor: 0, rus: 0, eng: 0, digit: 0 };
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c >= 0x4e00 && c <= 0x9fff) counts.chi++;
    else if ((c >= 0x3040 && c <= 0x30ff)) counts.jpn++;
    else if (c >= 0xac00 && c <= 0xd7af) counts.kor++;
    else if (c >= 0x0400 && c <= 0x04ff) counts.rus++;
    else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) counts.eng++;
    else if (c >= 48 && c <= 57) counts.digit++;
  }
  var total = counts.chi + counts.jpn + counts.kor + counts.rus + counts.eng + counts.digit;
  if (!total) return { lang: 'chi_tra+eng', counts: counts, digitRatio: 0 };
  var lang = 'chi_tra+eng';
  if (counts.digit / total > 0.7) lang = 'digits';
  else if (counts.jpn > counts.chi * 0.3 && counts.jpn > 2) lang = 'jpn';
  else if (counts.kor > counts.chi && counts.kor > counts.eng) lang = 'kor';
  else if (counts.rus > counts.chi && counts.rus > counts.eng) lang = 'rus';
  else if (counts.eng > counts.chi * 3 && counts.chi < 3) lang = 'eng';
  return { lang: lang, counts: counts, digitRatio: counts.digit / total };
}

/* 影像統計：格線覆蓋、暗像素比、背景灰階（自動模式判斷） */
function analyzeGray(g, thr) {
  var w = g.w, h = g.h, dark = 0;
  var rowCov = new Float32Array(h), colCov = new Float32Array(w);
  var hist = new Array(256).fill(0);
  for (var y = 0; y < h; y++) {
    var rd = 0;
    for (var x = 0; x < w; x++) {
      var v = g.gray[y * w + x];
      hist[Math.max(0, Math.min(255, Math.round(v)))]++;
      if (v <= thr) { dark++; rd++; colCov[x]++; }
    }
    rowCov[y] = rd / w;
  }
  var gridRows = 0, gridCols = 0;
  for (var r = 0; r < h; r++) if (rowCov[r] > 0.35) gridRows++;
  for (var c2 = 0; c2 < w; c2++) if (colCov[c2] / h > 0.35) gridCols++;
  var bg = 255, acc = 0, total = w * h;
  for (var i = 255; i >= 0; i--) { acc += hist[i]; if (acc > total * 0.5) { bg = i; break; } }
  return { darkRatio: dark / total, gridRowRatio: gridRows / h,
           gridColRatio: gridCols / w, background: bg,
           hasGrid: gridRows > 2 || gridCols > 2 };
}

/* 自動模式：影像統計 + 快掃文字 -> 實際模式 */
function detectMode(stats, sampleText) {
  var dl = detectLanguage(sampleText || '');
  if (stats && stats.hasGrid && dl.digitRatio > 0.45) return 'math';
  if (stats && stats.hasGrid) return 'table';
  if (dl.digitRatio > 0.6) return 'math';
  if (stats && stats.background < 215) return 'photo'; /* 灰底/陰影多為照片 */
  return 'document';
}

/* 虛線/實線格線移除：高覆蓋列/欄中只刪短暗段（虛線段、格線段），
   長段視為文字筆畫保留；分數橫線短但不在高覆蓋列上，不受影響。 */
function removeGridLines(g, thr) {
  var w = g.w, h = g.h, out = new Float32Array(g.gray);
  var rowCov = new Float32Array(h), colCov = new Float32Array(w);
  var x, y;
  for (y = 0; y < h; y++) {
    var rd = 0;
    for (x = 0; x < w; x++) if (g.gray[y * w + x] <= thr) { rd++; colCov[x]++; }
    rowCov[y] = rd / w;
  }
  var removed = 0;
  function eraseRuns(horizontal, index, len, get, set) {
    var run = 0, start = 0;
    for (var i = 0; i <= len; i++) {
      var dark = i < len && get(i) <= thr;
      if (dark) { if (!run) start = i; run++; }
      else {
        if (run && run <= Math.max(24, len * 0.06)) {
          for (var j = start; j < start + run; j++) { set(j); removed++; }
        }
        run = 0;
      }
    }
    void horizontal; void index;
  }
  for (y = 0; y < h; y++) {
    if (rowCov[y] <= 0.3) continue;
    if (rowCov[y] > 0.5) { /* 表格實線：整列格線移除，文字只斷 2-3px */
      for (x = 0; x < w; x++) if (out[y * w + x] <= thr) { out[y * w + x] = 255; removed++; }
      continue;
    }
    (function (yy) {
      eraseRuns(true, yy, w,
        function (i) { return g.gray[yy * w + i]; },
        function (i) { out[yy * w + i] = 255; });
    })(y);
  }
  for (x = 0; x < w; x++) {
    if (colCov[x] / h <= 0.3) continue;
    if (colCov[x] / h > 0.5) {
      for (y = 0; y < h; y++) if (out[y * w + x] <= thr) { out[y * w + x] = 255; removed++; }
      continue;
    }
    (function (xx) {
      eraseRuns(false, xx, h,
        function (i) { return g.gray[i * w + xx]; },
        function (i) { out[i * w + xx] = 255; });
    })(x);
  }
  return { gray: { gray: out, w: w, h: h }, removed: removed };
}

/* 去陰影/灰底拉白：大半徑背景估計（積分圖盒式模糊）後除法正規化 */
function removeShadow(g) {
  var w = g.w, h = g.h, n = w * h;
  var integral = new Float64Array((w + 1) * (h + 1));
  for (var y = 0; y < h; y++) {
    var rowSum = 0;
    for (var x = 0; x < w; x++) {
      rowSum += g.gray[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + rowSum;
    }
  }
  var r = Math.max(15, Math.round(Math.min(w, h) / 18));
  /* 背景下限：粗筆畫內部局部平均會被文字拉低，沒下限會把筆畫洗白 */
  var hist = new Array(256).fill(0);
  for (var hi = 0; hi < n; hi++) hist[Math.max(0, Math.min(255, Math.round(g.gray[hi])))]++;
  var acc = 0, p75 = 255;
  for (var hv = 0; hv < 256; hv++) { acc += hist[hv]; if (acc > n * 0.75) { p75 = hv; break; } }
  var bgFloor = p75 * 0.72;
  var out = new Float32Array(n);
  for (var yy = 0; yy < h; yy++) {
    var y0 = Math.max(0, yy - r), y1 = Math.min(h, yy + r + 1);
    for (var xx = 0; xx < w; xx++) {
      var x0 = Math.max(0, xx - r), x1 = Math.min(w, xx + r + 1);
      var sum = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] -
                integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      var bg = Math.max(bgFloor, sum / ((x1 - x0) * (y1 - y0)));
      var v = bg > 20 ? g.gray[yy * w + xx] / bg * 255 : g.gray[yy * w + xx];
      out[yy * w + xx] = Math.max(0, Math.min(255, v));
    }
  }
  return { gray: out, w: w, h: h };
}

/* 文件四角偵測 + 透視校正：暗像素極值角點；四角接近畫面邊界（掃描件）
   時不校正，避免把正常頁面扭曲。回傳 {gray, applied, corners} */
function perspectiveCorrect(g, thr) {
  var w = g.w, h = g.h;
  var tl = null, tr = null, bl = null, br = null;
  var step = Math.max(1, Math.floor(Math.max(w, h) / 1200));
  /* 文件區域是亮紙面（照片背景較暗）；以亮像素找四角，
     掃描件整頁皆亮 -> 面積近滿版 -> 下方不校正 */
  var hist = new Array(256).fill(0);
  for (var hi = 0; hi < w * h; hi += step)
    hist[Math.max(0, Math.min(255, Math.round(g.gray[hi])))]++;
  var sampled = Math.ceil(w * h / step), acc = 0, p50 = 255, p95 = 255;
  for (var hv = 0; hv < 256; hv++) {
    acc += hist[hv];
    if (acc > sampled * 0.5 && p50 === 255) p50 = hv;
    if (acc > sampled * 0.95) { p95 = hv; break; }
  }
  var brightThr = Math.max(thr, (p50 + p95) / 2);
  for (var y = 0; y < h; y += step) {
    for (var x = 0; x < w; x += step) {
      if (g.gray[y * w + x] <= brightThr) continue;
      var s = x + y, d = x - y;
      if (!tl || s < tl.s) tl = { x: x, y: y, s: s };
      if (!br || s > br.s) br = { x: x, y: y, s: s };
      if (!tr || d > tr.d) tr = { x: x, y: y, d: d };
      if (!bl || d < bl.d) bl = { x: x, y: y, d: d };
    }
  }
  if (!tl) return { gray: g, applied: false, corners: null };
  var quad = [tl, tr, br, bl];
  var area = 0;
  for (var i = 0; i < 4; i++) {
    var a = quad[i], b = quad[(i + 1) % 4];
    area += a.x * b.y - b.x * a.y;
  }
  area = Math.abs(area / 2);
  /* 內容幾乎鋪滿畫面＝掃描件，不做透視；太小＝偵測不可靠 */
  if (area > w * h * 0.93 || area < w * h * 0.25)
    return { gray: g, applied: false, corners: quad };
  function dist(p, q) { return Math.hypot(p.x - q.x, p.y - q.y); }
  var outW = Math.round(Math.max(dist(tl, tr), dist(bl, br)));
  var outH = Math.round(Math.max(dist(tl, bl), dist(tr, br)));
  if (outW < 50 || outH < 50) return { gray: g, applied: false, corners: quad };
  /* 單應性矩陣（目標矩形 -> 來源四角） */
  var dst = [[0, 0], [outW - 1, 0], [outW - 1, outH - 1], [0, outH - 1]];
  var src = quad.map(function (p) { return [p.x, p.y]; });
  var A = [], Bv = [];
  for (var k = 0; k < 4; k++) {
    var u = dst[k][0], v = dst[k][1], X = src[k][0], Y = src[k][1];
    A.push([u, v, 1, 0, 0, 0, -u * X, -v * X]); Bv.push(X);
    A.push([0, 0, 0, u, v, 1, -u * Y, -v * Y]); Bv.push(Y);
  }
  var H = solveLinear(A, Bv);
  if (!H) return { gray: g, applied: false, corners: quad };
  var out = new Float32Array(outW * outH).fill(255);
  for (var oy = 0; oy < outH; oy++) {
    for (var ox = 0; ox < outW; ox++) {
      var den = H[6] * ox + H[7] * oy + 1;
      var sx = Math.round((H[0] * ox + H[1] * oy + H[2]) / den);
      var sy = Math.round((H[3] * ox + H[4] * oy + H[5]) / den);
      if (sx >= 0 && sx < w && sy >= 0 && sy < h)
        out[oy * outW + ox] = g.gray[sy * w + sx];
    }
  }
  return { gray: { gray: out, w: outW, h: outH }, applied: true, corners: quad };
}
function solveLinear(A, b) {
  var n = b.length, M = A.map(function (row, i) { return row.concat([b[i]]); });
  for (var col = 0; col < n; col++) {
    var piv = col;
    for (var r = col + 1; r < n; r++)
      if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-12) return null;
    var tmp = M[col]; M[col] = M[piv]; M[piv] = tmp;
    for (var r2 = 0; r2 < n; r2++) {
      if (r2 === col) continue;
      var f = M[r2][col] / M[col][col];
      for (var c = col; c <= n; c++) M[r2][c] -= f * M[col][c];
    }
  }
  return M.map(function (row, i) { return row[n] / row[i]; });
}

/* 詞 -> 行（依 y 重疊分組，行內依 x） */
function wordsToLines(words) {
  var sorted = (words || []).filter(function (w) { return w && w.text && w.bbox; })
    .slice().sort(function (a, b) {
      return (a.bbox.y0 + a.bbox.y1) - (b.bbox.y0 + b.bbox.y1) || a.bbox.x0 - b.bbox.x0;
    });
  var lines = [];
  sorted.forEach(function (w) {
    var cy = (w.bbox.y0 + w.bbox.y1) / 2, h = Math.max(1, w.bbox.y1 - w.bbox.y0);
    var line = lines.find(function (l) { return Math.abs(l.cy - cy) < Math.max(h, l.h) * 0.6; });
    if (!line) { line = { cy: cy, h: h, words: [] }; lines.push(line); }
    line.words.push(w);
    line.cy = line.words.reduce(function (s, x) { return s + (x.bbox.y0 + x.bbox.y1) / 2; }, 0) / line.words.length;
  });
  lines.forEach(function (l) {
    l.words.sort(function (a, b) { return a.bbox.x0 - b.bbox.x0; });
    /* 中文字詞之間不加空格（Tesseract 常逐字切，複製/搜尋才找得到詞） */
    l.text = l.words.map(function (w) { return w.text; }).reduce(function (acc, t) {
      if (!acc) return t;
      var noSpace = /[\u4e00-\u9fff]$/.test(acc) && /^[\u4e00-\u9fff]/.test(t);
      return acc + (noSpace ? '' : ' ') + t;
    }, '');
    l.y0 = Math.min.apply(null, l.words.map(function (w) { return w.bbox.y0; }));
    l.y1 = Math.max.apply(null, l.words.map(function (w) { return w.bbox.y1; }));
  });
  return lines.sort(function (a, b) { return a.cy - b.cy; });
}

/* 分數還原：上下堆疊的數字列（分子/分母）合併為 a/b；帶分數 9又4/5。
   輸入 words，輸出文字行陣列。 */
function mergeFractions(words) {
  var lines = wordsToLines(words);
  var used = new Array(lines.length).fill(false);
  var out = [];
  function numOnly(t) { return /^\(?\d+\)?$/.test(String(t).trim()); }
  for (var i = 0; i < lines.length; i++) {
    if (used[i]) continue;
    var line = lines[i];
    /* 找下一行中與本行某詞 x 重疊的純數字（分母），且行距小 */
    var merged = line.text;
    var next = lines[i + 1];
    if (next && !used[i + 1] && next.y0 - line.y1 < line.h * 1.6) {
      var changed = false;
      var usedDen = new Set(); /* 不在原詞物件上留 _used，重跑才不會漏合併 */
      var parts = line.words.map(function (w) {
        var den = next.words.find(function (d) {
          return numOnly(d.text) && !usedDen.has(d) &&
            d.bbox.x0 < w.bbox.x1 && d.bbox.x1 > w.bbox.x0 &&
            numOnly(w.text.replace(/[^\d]/g, '')) && /\d/.test(w.text);
        });
        if (den) {
          usedDen.add(den); changed = true;
          return w.text.replace(/(\d+)\s*$/, '$1') + '/' + den.text.replace(/[^\d]/g, '');
        }
        return w.text;
      });
      if (changed) {
        merged = parts.join(' ');
        var rest = next.words.filter(function (d) { return !usedDen.has(d); });
        if (!rest.length) used[i + 1] = true;
        else next.text = rest.map(function (d) { return d.text; }).join(' ');
      }
    }
    out.push(merged.replace(/\s+/g, ' ').trim());
  }
  return out.filter(Boolean);
}

/* 表格還原：依 x 欄位聚類輸出 TSV（可貼試算表） */
function tableText(words) {
  var lines = wordsToLines(words);
  if (!lines.length) return '';
  /* 欄聚類門檻依字高縮放：固定 40px 在 300dpi 會把同一格的
     中文字逐字拆成不同欄（Egg W 自產表格實測 3 欄變 6 欄） */
  var heights = [];
  lines.forEach(function (l) {
    l.words.forEach(function (w) { heights.push(Math.max(1, w.bbox.y1 - w.bbox.y0)); });
  });
  heights.sort(function (a, b) { return a - b; });
  var medH = heights.length ? heights[Math.floor(heights.length / 2)] : 20;
  var colThr = Math.max(40, Math.min(180, medH * 1.7));
  var xs = [];
  lines.forEach(function (l) {
    l.words.forEach(function (w) {
      var cx = (w.bbox.x0 + w.bbox.x1) / 2;
      if (!xs.some(function (x) { return Math.abs(x - cx) < colThr; })) xs.push(cx);
    });
  });
  xs.sort(function (a, b) { return a - b; });
  return lines.map(function (l) {
    var cells = new Array(xs.length).fill('');
    l.words.forEach(function (w) {
      var cx = (w.bbox.x0 + w.bbox.x1) / 2;
      var best = 0, bd = 1e9;
      xs.forEach(function (x, i) { var d = Math.abs(x - cx); if (d < bd) { bd = d; best = i; } });
      var noSpace = /[\u4e00-\u9fff]$/.test(cells[best]) && /^[\u4e00-\u9fff]/.test(w.text);
      cells[best] = cells[best] ? cells[best] + (noSpace ? '' : ' ') + w.text : w.text;
    });
    return cells.join('\t');
  }).join('\n');
}

/* 後處理：依模式清理亂碼符號、還原分數/表格 */
function postprocess(result, mode) {
  var text = String((result && result.text) || '');
  var words = (result && result.words) || [];
  if (mode === 'math' && words.length) text = mergeFractions(words).join('\n');
  else if (mode === 'table' && words.length) text = tableText(words);
  if (mode === 'math') {
    text = text.replace(/[sS](?=\s*$)/gm, '')
      .replace(/(\d)\s*[:：]\s*(\d)/g, '$1 : $2')
      .replace(/(\d)\s*\/\s*(\d)/g, '$1/$2');
  }
  text = text.replace(/[﹣－—]/g, '-').replace(/：/g, ':');
  /* 中文字之間的多餘空格移除（逐字切詞的產物），Tab 欄位保留 */
  text = text.replace(/([\u4e00-\u9fff]) +(?=[\u4e00-\u9fff])/g, '$1');
  return text.replace(/[ ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* 品質分數：平均信心 - 亂碼比（雙引擎擇優） */
function qualityScore(result) {
  var words = (result && result.words) || [];
  var text = String((result && result.text) || '');
  if (!text.trim()) return -1;
  var conf = words.length
    ? words.reduce(function (s, w) { return s + (w.confidence || 0); }, 0) / words.length
    : 50;
  var garbage = (text.match(/[^\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af\u0400-\u04ffa-zA-Z0-9\s.,:;!?()\/+\-=%又，。、；：！？（）「」『』《》—…·]/g) || []).length;
  var lowRatio = words.length
    ? words.filter(function (w) { return (w.confidence || 0) < 60; }).length / words.length : 0;
  return conf - garbage / Math.max(1, text.length) * 200 - lowRatio * 30;
}
function chooseBetter(a, b) {
  if (!a) return b; if (!b) return a;
  return qualityScore(b) > qualityScore(a) ? b : a;
}

/* 正確率（字元錯誤率 CER 的補數），自產測試圖集量測用 */
function accuracy(expected, actual) {
  var e = String(expected || '').replace(/\s+/g, '');
  var a = String(actual || '').replace(/\s+/g, '');
  if (!e.length) return a.length ? 0 : 1;
  var prev = new Array(a.length + 1);
  for (var j = 0; j <= a.length; j++) prev[j] = j;
  for (var i = 1; i <= e.length; i++) {
    var cur = [i];
    for (var k = 1; k <= a.length; k++) {
      cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1,
        prev[k - 1] + (e[i - 1] === a[k - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return Math.max(0, 1 - prev[a.length] / e.length);
}

/* Rich TextBox 資料：行 + 詞 span（低信心標示、點字定位用） */
function richLines(words, fallbackText) {
  var lines = wordsToLines(words);
  if (!lines.length && fallbackText) {
    return String(fallbackText).split('\n').map(function (t) {
      return { text: t, words: t ? [{ text: t, confidence: null, bbox: null }] : [] };
    });
  }
  return lines.map(function (l) {
    return { text: l.text, words: l.words.map(function (w) {
      return { text: w.text, confidence: w.confidence, bbox: w.bbox,
               low: w.confidence != null && w.confidence < 60 };
    }) };
  });
}

/* Rich TextBox 編輯寫回：編輯後文字依行對回原詞座標（文字層座標不變、
   文字換新）；行數不同時多出的行沿用最後一行座標往下排。 */
function applyRichEdit(words, editedText) {
  var lines = wordsToLines(words);
  var edited = String(editedText || '').split('\n');
  var out = [];
  edited.forEach(function (lineText, li) {
    var src = lines[Math.min(li, lines.length - 1)];
    if (!src) return;
    var tokens = lineText.trim() ? lineText.trim().split(/\s+/) : [];
    /* 中文行常無空格、原詞逐字切：整行一個 token 會只剩第一個詞的
       座標寬度。拆成中文字/英數串，依序對回原詞座標。 */
    if (tokens.length === 1 && src.words.length > 1 &&
        /[\u4e00-\u9fff]/.test(tokens[0]) && tokens[0].length > 1) {
      tokens = tokens[0].match(/[\u4e00-\u9fff]|[A-Za-z0-9]+|[^\sA-Za-z0-9\u4e00-\u9fff]/g) || tokens;
    }
    var yOff = li >= lines.length ? (li - lines.length + 1) * (src.h || 20) * 1.4 : 0;
    tokens.forEach(function (tok, ti) {
      var w = src.words[Math.min(ti, src.words.length - 1)];
      if (!w) return;
      var xOff = ti >= src.words.length
        ? (ti - src.words.length + 1) * ((w.bbox.x1 - w.bbox.x0) + 8) : 0;
      out.push({ text: tok, confidence: 100, bbox: {
        x0: w.bbox.x0 + xOff, x1: w.bbox.x1 + xOff,
        y0: w.bbox.y0 + yOff, y1: w.bbox.y1 + yOff } });
    });
  });
  return out;
}

/* 文字層詞合併：相鄰中文字（同行、間距小）併成一詞寫入隱形文字層，
   存檔後搜尋「屏東」才找得到（逐字分開畫會被閱讀器插入空格）。 */
function mergeCjkWords(words) {
  var out = [];
  (words || []).forEach(function (w) {
    var prev = out[out.length - 1];
    if (prev && w.bbox && prev.bbox &&
        /[\u4e00-\u9fff]$/.test(prev.text) && /^[\u4e00-\u9fff]/.test(w.text)) {
      var h = Math.max(1, prev.bbox.y1 - prev.bbox.y0);
      var sameLine = Math.abs((prev.bbox.y0 + prev.bbox.y1) / 2 -
                              (w.bbox.y0 + w.bbox.y1) / 2) < h * 0.6;
      var gap = w.bbox.x0 - prev.bbox.x1;
      if (sameLine && gap > -h * 0.3 && gap < h * 0.9) {
        prev.text += w.text;
        prev.bbox = { x0: prev.bbox.x0, y0: Math.min(prev.bbox.y0, w.bbox.y0),
                      x1: w.bbox.x1, y1: Math.max(prev.bbox.y1, w.bbox.y1) };
        prev.confidence = Math.min(prev.confidence == null ? 100 : prev.confidence,
                                   w.confidence == null ? 100 : w.confidence);
        return;
      }
    }
    out.push({ text: w.text, confidence: w.confidence,
               bbox: w.bbox ? { x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 } : w.bbox });
  });
  return out;
}

/* 視覺模型複核提示（本機模型自選、免金鑰；只回文字） */
function visionPrompt(mode, draftText) {
  var base = '你是 OCR 辨識器。請逐字辨識圖片中的全部文字，保留原本行列順序，' +
    '只輸出辨識文字，不要解釋、不要加標題。';
  if (mode === 'math')
    base += '這是數學/比例題：分數寫成 a/b，帶分數寫成 9又4/5，比例寫成 3.6 : 5.2，' +
      '虛線格線不是文字請忽略。';
  if (mode === 'table')
    base += '這是表格：每一列一行，欄位之間用 Tab 分隔，保留欄列結構。';
  if (mode === 'handwriting')
    base += '這是手寫文字，請盡力辨識，看不清的字以 □ 代替，不要猜測整句。';
  if (draftText)
    base += '\n以下是快速辨識的草稿（可能有錯，請以圖片為準修正）：\n' +
      String(draftText).slice(0, 2000);
  return base;
}

var api = { MODES: MODES, LANGS: LANGS, MATH_WHITELIST: MATH_WHITELIST,
  modeConfig: modeConfig, detectLanguage: detectLanguage, analyzeGray: analyzeGray,
  detectMode: detectMode, removeGridLines: removeGridLines, removeShadow: removeShadow,
  perspectiveCorrect: perspectiveCorrect, wordsToLines: wordsToLines,
  mergeFractions: mergeFractions, tableText: tableText, postprocess: postprocess,
  qualityScore: qualityScore, chooseBetter: chooseBetter, accuracy: accuracy,
  richLines: richLines, applyRichEdit: applyRichEdit, mergeCjkWords: mergeCjkWords,
  visionPrompt: visionPrompt };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
global.OcrCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
