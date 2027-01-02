/* 繁中 PDF 編輯器 - 標註（callout）樣式庫（#60，瀏覽器與 Node 共用）
   14 種樣式：7 色邊框版、6 色雲朵填滿版、黑虛線。 */
(function (global) {
  'use strict';
  var COLORS = [
    ['紅色', '#d32f2f'], ['紫色', '#8e24aa'], ['靛色', '#3949ab'],
    ['藍色', '#1e88e5'], ['綠色', '#43a047'], ['黃色', '#f9a825'],
    ['黑色', '#212121']
  ];
  function mk(name, color, extra) {
    return Object.assign({ name: name, color: color, fill: null, cloud: false,
      dashed: false, shape: 'rect', borderStyle: 'solid', lineWidthMul: 1,
      textColor: null }, extra || {});
  }
  var STYLES = COLORS.map(function (c) { return mk(c[0], c[1]); })
  .concat(COLORS.slice(0, 6).map(function (c) {
    return mk(c[0].replace('色', '色雲'), c[1], { fill: c[1], cloud: true, shape: 'cloud', textColor: '#ffffff' });
  })).concat([
    mk('黑色虛線', '#212121', { dashed: true, borderStyle: 'dashed' }),
    // 網路常見 callout 形狀（圓角/橢圓/膠囊/雲朵）與邊框（虛線/點線/雙線/粗框）、淺底填色
    mk('紅色圓角', '#d32f2f', { shape: 'rounded' }),
    mk('藍色圓角', '#1e88e5', { shape: 'rounded' }),
    mk('綠色圓角', '#43a047', { shape: 'rounded' }),
    mk('紅色橢圓', '#d32f2f', { shape: 'oval' }),
    mk('藍色橢圓', '#1e88e5', { shape: 'oval' }),
    mk('紫色膠囊', '#8e24aa', { shape: 'pill', fill: '#f3e5f5', textColor: '#6a1b9a' }),
    mk('警告黃底', '#f9a825', { shape: 'rounded', fill: '#fff8e1', textColor: '#5d4037', lineWidthMul: 1.4 }),
    mk('注意紅底', '#d32f2f', { shape: 'rounded', fill: '#ffebee', textColor: '#b71c1c', lineWidthMul: 1.4 }),
    mk('資訊藍底', '#1e88e5', { shape: 'rounded', fill: '#e3f2fd', textColor: '#0d47a1' }),
    mk('成功綠底', '#43a047', { shape: 'rounded', fill: '#e8f5e9', textColor: '#1b5e20' }),
    mk('便籤黃', '#d9b310', { fill: '#fff59d', textColor: '#4e342e' }),
    mk('灰色便籤', '#616161', { fill: '#f5f5f5', textColor: '#212121' }),
    mk('紅色點線', '#d32f2f', { borderStyle: 'dotted', dashed: true }),
    mk('藍色點線', '#1e88e5', { borderStyle: 'dotted', dashed: true, shape: 'rounded' }),
    mk('黑色雙線', '#212121', { borderStyle: 'double' }),
    mk('紅色粗框', '#d32f2f', { lineWidthMul: 2.2 }),
    mk('黑色粗框', '#212121', { lineWidthMul: 2.2 }),
    mk('雲朵白底', '#d32f2f', { cloud: true, shape: 'cloud', fill: '#ffffff', textColor: '#d32f2f' }),
    mk('藍雲白底', '#1e88e5', { cloud: true, shape: 'cloud', fill: '#ffffff', textColor: '#1e88e5' }),
    mk('深色標籤', '#212121', { shape: 'pill', fill: '#212121', textColor: '#ffffff' }),
    mk('漫畫對話框', '#212121', { shape: 'speech', fill: '#ffffff', textColor: '#212121', lineWidthMul: 1.5 }),
    mk('漫畫黃對話框', '#212121', { shape: 'speech', fill: '#fff9c4', textColor: '#212121', lineWidthMul: 1.5 }),
    mk('思考泡泡', '#3949ab', { shape: 'thought', fill: '#ffffff', textColor: '#212121' }),
    mk('吶喊爆炸框', '#d32f2f', { shape: 'shout', fill: '#fff3e0', textColor: '#b71c1c', lineWidthMul: 1.4 }),
    mk('黃色爆炸框', '#212121', { shape: 'shout', fill: '#ffeb3b', textColor: '#212121', lineWidthMul: 1.4 }),
    mk('漫畫旁白框', '#212121', { shape: 'caption', fill: '#fffde7', textColor: '#212121' }),
    mk('悄悄話泡泡', '#616161', { shape: 'oval', fill: '#ffffff', textColor: '#424242', borderStyle: 'dashed', dashed: true }),
    mk('黑白漫畫框', '#000000', { shape: 'speech', fill: '#ffffff', textColor: '#000000', lineWidthMul: 2 })
  ]);
  function styleByName(name) {
    return STYLES.find(function (s) { return s.name === name; }) || STYLES[0];
  }
  /* 雲朵邊框取樣點（PDF 座標 y 向下或向上皆可，純幾何） */
  function cloudPoints(x, y, w, h, r) {
    r = r || 7;
    var pts = [];
    function edge(x0, y0, x1, y1, nx, ny) {
      var len = Math.hypot(x1 - x0, y1 - y0);
      var n = Math.max(1, Math.round(len / (r * 1.6)));
      for (var i = 0; i < n; i++) {
        var t0 = i / n, t1 = (i + 1) / n;
        for (var k = 0; k < 6; k++) {
          var t = t0 + (t1 - t0) * k / 6;
          var bulge = Math.sin(Math.PI * k / 6) * r * 0.55;
          pts.push([x0 + (x1 - x0) * t + nx * bulge,
                    y0 + (y1 - y0) * t + ny * bulge]);
        }
      }
    }
    edge(x, y, x + w, y, 0, -1);
    edge(x + w, y, x + w, y + h, 1, 0);
    edge(x + w, y + h, x, y + h, 0, 1);
    edge(x, y + h, x, y, -1, 0);
    return pts;
  }
  /* #510 漫畫對話框：本體與突出尖尾同一條封閉路徑，尖尾就是指示，
     不再另外畫獨立引線/箭頭。tip 為尖端（標註 points[0]，即使用者
     先點的目標/之後拖曳的把手），可位在任意方向、任意距離：
     尾巴基部落在最靠近尖端的那條本體邊上，拉長/縮短/換邊都連著。
     尖端被拖進本體或太靠近時，往外推到最短尾巴長度，尖尾不消失、
     路徑不自交。座標 y 向上（PDF）或向下（圖片編輯器）皆可。 */
  function isSpeechShape(shape) { return shape === 'speech'; }
  /* #545 爆炸形（shout）是完整標示本身，不需引線箭頭；與漫畫
     對話框同屬「不畫獨立引線」形狀，但爆炸形連尖尾也沒有。 */
  function isShoutShape(shape) { return shape === 'shout'; }
  function isNoLeaderShape(shape) {
    /* wang 追加：雲形泡泡也不要箭頭（cloud/thought 同 shout/speech） */
    return shape === 'speech' || shape === 'shout' ||
      shape === 'cloud' || shape === 'thought';
  }
  /* 標註實際形狀：舊資料只有 styleName 時回推，避免各路徑不一致 */
  function shapeOfAnn(a) {
    if (!a) return 'rect';
    if (a.shape) return a.shape;
    if (a.cloud) return 'cloud';
    var st = a.styleName ? styleByName(a.styleName) : null;
    return (st && st.shape) || 'rect';
  }
  /* 指示器：無/箭頭/尖尾/小圓尾，使用者可逐顆切換（ann.indicator）。
     未設定時依形狀預設：漫畫尖尾、思考小圓尾、爆炸/雲朵無、其餘箭頭，
     舊標註開啟維持原樣。 */
  var INDICATORS = [
    { value: 'none', label: '無', hint: '只有文字框' },
    { value: 'arrow', label: '箭頭', hint: '引線＋箭頭頭' },
    { value: 'tail', label: '尖尾', hint: '本體一體尖尾，拖尖端改方向長短' },
    { value: 'circles', label: '小圓尾', hint: '思考泡泡遞減小圓' }
  ];
  function defaultIndicator(shape) {
    if (shape === 'speech') return 'tail';
    if (shape === 'thought') return 'circles';
    if (shape === 'shout' || shape === 'cloud') return 'none';
    return 'arrow';
  }
  function indicatorOf(a) {
    if (typeof a === 'string') return defaultIndicator(a);
    if (a && INDICATORS.some(function (x) { return x.value === a.indicator; }))
      return a.indicator;
    return defaultIndicator(shapeOfAnn(a));
  }
  function hasLeader(a) { return indicatorOf(a) === 'arrow'; }
  function hasTip(a) { return indicatorOf(a) !== 'none'; }
  /* 尖尾三角形（非漫畫形狀用）：基部落在最靠近尖端的邊上，
     先畫三角形再畫本體，基部被本體蓋住、兩側連著不斷開。 */
  function tailTriangle(box, tip) {
    var T = clampSpeechTip(box.x, box.y, box.w, box.h, tip);
    var nx = Math.max(box.x, Math.min(box.x + box.w, T[0]));
    var ny = Math.max(box.y, Math.min(box.y + box.h, T[1]));
    var dx = T[0] - nx, dy = T[1] - ny, d = Math.hypot(dx, dy) || 1;
    var ux = -dy / d, uy = dx / d;
    var half = Math.max(7, Math.min(20, Math.min(box.w, box.h) * 0.14));
    return [[nx + ux * half, ny + uy * half], T,
      [nx - ux * half, ny - uy * half]];
  }
  /* 小圓尾：框邊往目標遞減三圓 */
  function circleTail(box, tip) {
    var T = tip && isFinite(tip[0]) ? tip
      : [box.x + box.w * 0.3, box.y + box.h + 30];
    var nx = Math.max(box.x, Math.min(box.x + box.w, T[0]));
    var ny = Math.max(box.y, Math.min(box.y + box.h, T[1]));
    return [[0.30, 9], [0.62, 6], [0.88, 3.5]].map(function (c) {
      return { x: nx + (T[0] - nx) * c[0], y: ny + (T[1] - ny) * c[0], r: c[1] };
    });
  }
  var SPEECH_MIN_TAIL = 16;
  function speechBodyVertices(x, y, w, h) {
    var c = Math.max(0, Math.min(18, w / 4, h / 4));
    return [[x + c, y], [x + w - c, y], [x + w, y + c], [x + w, y + h - c],
      [x + w - c, y + h], [x + c, y + h], [x, y + h - c], [x, y + c]];
  }
  function clampSpeechTip(x, y, w, h, tip) {
    var cx = x + w / 2, cy = y + h / 2;
    var tx = tip && isFinite(tip[0]) ? tip[0] : x + w * 0.3;
    var ty = tip && isFinite(tip[1]) ? tip[1] : y + h + 30;
    var inside = tx > x && tx < x + w && ty > y && ty < y + h;
    if (inside) {
      var dx = tx - cx, dy = ty - cy;
      if (!dx && !dy) dy = 1;
      var t = Math.min(dx ? (w / 2) / Math.abs(dx) : Infinity,
        dy ? (h / 2) / Math.abs(dy) : Infinity);
      var bx = cx + dx * t, by = cy + dy * t;
      var bl = Math.hypot(dx, dy) || 1;
      return [bx + dx / bl * SPEECH_MIN_TAIL, by + dy / bl * SPEECH_MIN_TAIL];
    }
    /* 本體外但離邊太近：沿「最近邊點 -> 尖端」推到最短長度 */
    var nx = Math.max(x, Math.min(x + w, tx));
    var ny = Math.max(y, Math.min(y + h, ty));
    var d = Math.hypot(tx - nx, ty - ny);
    if (d >= SPEECH_MIN_TAIL) return [tx, ty];
    if (d > 0.01) return [nx + (tx - nx) / d * SPEECH_MIN_TAIL,
      ny + (ty - ny) / d * SPEECH_MIN_TAIL];
    var ex = tx - cx, ey = ty - cy, el = Math.hypot(ex, ey) || 1;
    return [tx + ex / el * SPEECH_MIN_TAIL, ty + ey / el * SPEECH_MIN_TAIL];
  }
  function speechPoints(x, y, w, h, tip) {
    var V = speechBodyVertices(x, y, w, h);
    var T = clampSpeechTip(x, y, w, h, tip);
    /* 四條主邊（切角之間）：下、右、上、左，索引對應 V 的起點 */
    var mainEdges = [0, 2, 4, 6];
    var best = null;
    mainEdges.forEach(function (i) {
      var p = V[i], q = V[(i + 1) % V.length];
      var dx = q[0] - p[0], dy = q[1] - p[1];
      var len2 = dx * dx + dy * dy || 1;
      var s = Math.max(0, Math.min(1,
        ((T[0] - p[0]) * dx + (T[1] - p[1]) * dy) / len2));
      var px = p[0] + dx * s, py = p[1] + dy * s;
      var d = Math.hypot(T[0] - px, T[1] - py);
      if (!best || d < best.d)
        best = { i: i, s: s, d: d, len: Math.sqrt(len2), ux: dx / Math.sqrt(len2),
          uy: dy / Math.sqrt(len2), px: px, py: py };
    });
    var half = Math.max(7, Math.min(20, Math.min(w, h) * 0.14,
      best.len / 2 - 1));
    var center = best.s * best.len;
    center = Math.max(half, Math.min(best.len - half, center));
    var b1 = [V[best.i][0] + best.ux * (center - half),
              V[best.i][1] + best.uy * (center - half)];
    var b2 = [V[best.i][0] + best.ux * (center + half),
              V[best.i][1] + best.uy * (center + half)];
    var out = [];
    V.forEach(function (v, i) {
      out.push(v);
      if (i === best.i) { out.push(b1); out.push(T); out.push(b2); }
    });
    return out.filter(function (p, i) {
      var q = out[(i + 1) % out.length];
      return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.01;
    });
  }
  /* 漫畫框文字區：本體內縮，置中排版不貼邊、不進尖尾 */
  function speechTextBox(x, y, w, h) {
    var ix = Math.min(16, w * 0.12), iy = Math.min(12, h * 0.16);
    return { x: x + ix, y: y + iy, w: Math.max(10, w - ix * 2),
      h: Math.max(10, h - iy * 2) };
  }
  /* 形狀取樣點：rect/rounded/pill/oval/cloud，畫面與匯出共用。
     speech 另帶 tip（尖尾尖端）；沒給 tip 時尖尾預設朝上。 */
  function shapePoints(x, y, w, h, shape, tip) {
    if (shape === 'cloud') return cloudPoints(x, y, w, h, 7);
    if (shape === 'oval') {
      var pts = [], cx = x + w / 2, cy = y + h / 2;
      for (var i = 0; i < 48; i++) { var t = i / 48 * Math.PI * 2;
        pts.push([cx + Math.cos(t) * w / 2, cy + Math.sin(t) * h / 2]); }
      return pts;
    }
    if (shape === 'speech') return speechPoints(x, y, w, h, tip);
    if (shape === 'thought') {
      var tp = [], tcx = x + w / 2, tcy = y + h * 0.44;
      for (var ti = 0; ti < 72; ti++) { var ta = ti / 72 * Math.PI * 2;
        var tr = 1 + Math.sin(ta * 9) * 0.045;
        tp.push([tcx + Math.cos(ta) * w / 2 * tr, tcy + Math.sin(ta) * h * 0.44 * tr]); }
      return tp;
    }
    if (shape === 'shout') {
      var sp = [], scx = x + w / 2, scy = y + h / 2;
      for (var si = 0; si < 32; si++) { var sa = si / 32 * Math.PI * 2;
        var sr = si % 2 ? 0.78 : 1;
        sp.push([scx + Math.cos(sa) * w / 2 * sr, scy + Math.sin(sa) * h / 2 * sr]); }
      return sp;
    }
    if (shape === 'caption') {
      return [[x, y], [x + w, y], [x + w, y + h], [x + 14, y + h], [x, y + h - 14]];
    }
    if (shape === 'rounded' || shape === 'pill') {
      var r = shape === 'pill' ? Math.min(w, h) / 2 : Math.min(12, w / 2, h / 2);
      var corners = [[x + w - r, y + r, -90], [x + w - r, y + h - r, 0],
                     [x + r, y + h - r, 90], [x + r, y + r, 180]], out = [];
      corners.forEach(function (cn) {
        for (var k = 0; k <= 8; k++) { var a = (cn[2] + k * 90 / 8) * Math.PI / 180;
          out.push([cn[0] + Math.cos(a) * r, cn[1] + Math.sin(a) * r]); }
      });
      return out;
    }
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  }
  /* #509 橢圓/圓形內文字排版：文字排在橢圓內接矩形（寬高各
     1/√2 倍、與橢圓同心，四角落在曲線上）再內縮一點留邊，
     依該寬換行、水平置中、垂直置中；文字太多或框太小時
     自動縮小有效字級（不改 ann.size），保證每行都在曲線內。
     畫面/匯出/編輯器共用，避免各算一份。measure(text,size)
     回傳該字級下文字寬（pt）。非橢圓回 null，維持原排版。 */
  /* #545 所有形狀文字置中：每種形狀的安全文字區（同心內縮）。
     舊版只有橢圓走置中排版，其餘形狀（爆炸/雲朵/思考/膠囊/矩形…）
     落回左上排版，fitTextBox 只長高不置中，實機文字跑出框外。
     爆炸框鋸齒內徑 0.78，安全區取 0.56；思考泡泡本體中心在
     0.44h，文字區跟著上移。 */
  var SHAPE_TEXT_SCALE = { oval: [0.7071, 0.7071], circle: [0.7071, 0.7071],
    shout: [0.56, 0.56], thought: [0.68, 0.60], cloud: [0.80, 0.72],
    pill: [0.78, 0.72], speech: [0.82, 0.78], rounded: [0.92, 0.86],
    caption: [0.90, 0.84], rect: [0.94, 0.88] };
  function shapeTextRect(shape, x, y, w, h) {
    if (!(w > 0) || !(h > 0)) return null;
    var sc = SHAPE_TEXT_SCALE[shape] || SHAPE_TEXT_SCALE.rect;
    var tw = w * sc[0], th = h * sc[1];
    var cy = shape === 'thought' ? y + h * 0.44 : y + h / 2;
    return { x: x + (w - tw) / 2, y: cy - th / 2, w: tw, h: th };
  }
  function resolveShape(a) {
    if (!a) return 'rect';
    if (a.shape) return a.shape;
    if (a.cloud) return 'cloud';
    if (a.styleName) return styleByName(a.styleName).shape || 'rect';
    return 'rect';
  }
  /* #545 爆炸形/雲形泡泡不要引線箭頭（漫畫框尖尾一體成形亦然） */
  function hasLeader(aOrShape) { return indicatorOf(aOrShape) === 'arrow'; }
  function wrapShapeLines(text, size, maxWidth, measure) {
    var lines = [];
    String(text || '').split('\n').forEach(function (para) {
      if (!para) { lines.push(''); return; }
      var tokens = para.match(/(?:(?![\u2e80-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af])[\p{L}\p{N}])(?:(?![\u2e80-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af])[\p{L}\p{N}._%+\/-])*|\s+|./gu) || [];
      var line = '';
      var push = function () { lines.push(line.replace(/\s+$/, '')); line = ''; };
      tokens.forEach(function (tok) {
        if (/^\s+$/.test(tok)) {
          if (line && measure(line + ' ', size) <= maxWidth) line += ' ';
          return;
        }
        if (measure(line + tok, size) <= maxWidth) line += tok;
        else {
          /* 前方已有文字（「備註：」等）時，後面長中文/長詞也要
             逐字斷行；舊版整串塞進新行，layout 只能把字縮到
             6pt 才塞得下（Egg W 複驗 #509） */
          if (line) push();
          if (measure(tok, size) > maxWidth) {
            for (var ch of tok) {
              if (measure(line + ch, size) > maxWidth && line) push();
              line += ch;
            }
          } else line = tok;
        }
      });
      if (line || !lines.length) lines.push(line.replace(/\s+$/, ''));
    });
    return lines;
  }
  function shapeTextLayout(shape, box, text, size, lineSpacing, measure) {
    var rect = shapeTextRect(shape, box.x, box.y, box.w, box.h);
    if (!rect || typeof measure !== 'function') return null;
    var pad = Math.min(6, rect.w / 10, rect.h / 10);
    var inner = { x: rect.x + pad, y: rect.y + pad,
      w: Math.max(1, rect.w - pad * 2), h: Math.max(1, rect.h - pad * 2) };
    var ls = lineSpacing || 1.35;
    var eff = Math.max(1, parseFloat(size) || 12);
    var lines = [''], lh = eff * ls;
    for (var guard = 0; guard < 60; guard++) {
      lines = wrapShapeLines(text, eff, inner.w, measure);
      lh = eff * ls;
      var widest = 0;
      lines.forEach(function (ln) {
        widest = Math.max(widest, measure(ln, eff));
      });
      if (lines.length * lh <= inner.h && widest <= inner.w) break;
      if (eff <= 2) break;
      eff = Math.max(2, eff * 0.92);
    }
    var totalH = lines.length * lh;
    return { x: inner.x, y: inner.y, w: inner.w, h: inner.h,
      rect: rect, align: 'center', size: eff, lines: lines,
      lineHeight: lh, totalH: totalH,
      yTop: rect.y + rect.h / 2 + totalH / 2 };
  }
  /* #514 樣式庫真縮圖：依實際形狀/顏色/線型/底色/文字色繪 SVG，
     範例文字「標註文字」置中；自訂樣式傳同欄位物件即可相容。
     漫畫尾巴在縮圖朝右上（設計圖），思考泡泡加小圓尾。 */
  function thumbnailSvg(st, label) {
    st = st || {};
    /* 自訂樣式欄位可能來自使用者輸入：顏色只接受 hex/rgb/命名色，
       範例文字跳脫，避免拼進 innerHTML 時注入標記（Egg W 複驗 #514） */
    var safeColor = function (v, fb) {
      v = String(v == null ? '' : v).trim();
      return /^(#[0-9a-f]{3,8}|rgba?\([0-9.,\s%]+\)|[a-z]+)$/i.test(v) ? v : fb;
    };
    var escText = function (v) {
      return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    var shape = st.shape || 'rect';
    var color = safeColor(st.color, '#212121');
    var fill = safeColor(st.fill, '#ffffff');
    var textColor = safeColor(st.textColor, st.fill ? '#ffffff' : color);
    var sw = Math.max(1.4, Math.min(4.5, (st.lineWidthMul || 1) * 1.8));
    var dash = st.borderStyle === 'dotted' ? ' stroke-dasharray="1 4" stroke-linecap="round"'
      : (st.dashed || st.borderStyle === 'dashed') ? ' stroke-dasharray="6 4"' : '';
    var pts;
    if (shape === 'speech') {
      pts = [[16,26],[74,26],[98,8],[86,26],[104,26],[112,36],[112,50],[104,58],[16,58],[8,50],[8,36]];
    } else if (shape === 'thought') {
      pts = shapePoints(10, 18, 100, 40, 'thought');
    } else if (shape === 'cloud') {
      pts = cloudPoints(12, 16, 96, 36, 5);
    } else if (shape === 'shout') {
      pts = shapePoints(8, 8, 104, 52, 'shout');
    } else {
      pts = shapePoints(10, 14, 100, 40, shape);
    }
    var d = pts.map(function (q, i) {
      return (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1);
    }).join('') + 'Z';
    var extra = '';
    if (st.borderStyle === 'double')
      extra += '<rect x="15" y="19" width="90" height="30" fill="none" stroke="' + color + '" stroke-width="1.2"/>';
    if (shape === 'thought')
      extra += '<circle cx="34" cy="10" r="3" fill="' + fill + '" stroke="' + color + '" stroke-width="1.4"/>' +
               '<circle cx="26" cy="5" r="1.8" fill="' + fill + '" stroke="' + color + '" stroke-width="1.2"/>';
    var ty = shape === 'speech' ? 46 : 39;
    return '<svg class="cs-thumb" data-no-i18n viewBox="0 0 120 64" aria-hidden="true" focusable="false">' +
      '<path d="' + d + '" fill="' + fill + '" stroke="' + color +
      '" stroke-width="' + sw.toFixed(1) + '" stroke-linejoin="round"' + dash + '/>' + extra +
      '<text x="60" y="' + ty + '" text-anchor="middle" font-size="13" font-weight="700" fill="' +
      textColor + '">' + escText(label || '標註文字') + '</text></svg>';
  }
  /* 引線：目標點 -> 折點 -> 文字框靠目標側中點 */
  var LEADER_SHAPES = [
    { value: 'elbow', label: '折線' },
    { value: 'straight', label: '直線' }
  ];
  function normalizeLeaderShape(v) { return v === 'straight' ? 'straight' : 'elbow'; }
  function leaderPoints(target, box, shape) {
    var midY = box.y + box.h / 2;
    var sideX = target[0] < box.x + box.w / 2 ? box.x : box.x + box.w;
    if (normalizeLeaderShape(shape) === 'straight') return [target, [sideX, midY]];
    var elbowX = (target[0] + sideX) / 2;
    return [target, [elbowX, target[1]], [elbowX, midY], [sideX, midY]];
  }
  /* #511 文字框與箭頭各自移動：命中部位判定與分開平移。
     拖文字框只移框（x/y），箭頭端點 points[0] 不動，引線由
     leaderPoints 依新框位置重算、連線不斷；拖端點/引線只移
     points[0]，文字框不動。包圍盒空白不命中，避免誤選整顆。 */
  function distToSeg(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    var len2 = dx * dx + dy * dy;
    if (!len2) return Math.hypot(px - x1, py - y1);
    var t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }
  function bbox(a) {
    var x0 = a.x, y0 = a.y, x1 = a.x + (a.w || 0), y1 = a.y + (a.h || 0);
    if (a.points && a.points[0] && hasTip(a)) {
      x0 = Math.min(x0, a.points[0][0]); y0 = Math.min(y0, a.points[0][1]);
      x1 = Math.max(x1, a.points[0][0]); y1 = Math.max(y1, a.points[0][1]);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  /* tol：PDF pt 容差（呼叫端依縮放換算）。回傳 'tip'|'box'|'leader'|null */
  function hitPart(a, px, py, tol) {
    if (!a || a.x == null || a.y == null) return null;
    var t = Math.max(2, tol || 6);
    var tip = hasTip(a) ? a.points && a.points[0] : null;
    if (tip && Math.hypot(tip[0] - px, tip[1] - py) <= t + 4) return 'tip';
    if (px >= a.x - 3 && px <= a.x + (a.w || 0) + 3 &&
        py >= a.y - 3 && py <= a.y + (a.h || 0) + 3) return 'box';
    if (tip && indicatorOf(a) === 'arrow') {
      var lp = leaderPoints(tip, a, a.leaderShape);
      for (var i = 1; i < lp.length; i++) {
        if (distToSeg(px, py, lp[i - 1][0], lp[i - 1][1],
            lp[i][0], lp[i][1]) <= t) return 'leader';
      }
    }
    return null;
  }
  function moveBox(a, dx, dy) { a.x += dx; a.y += dy; return a; }
  function moveTip(a, dx, dy) {
    if (a.points && a.points[0])
      a.points[0] = [a.points[0][0] + dx, a.points[0][1] + dy];
    return a;
  }
  /* #94 箭頭樣式共用定義：箭頭工具、標註引線、圖片編輯器同一套，
     不要各寫一份造成不一致。value 存入註解 arrowStyle。 */
  var ARROW_STYLES = [
    { value: 'none', label: '無箭頭' },
    { value: 'solid', label: '實心三角' },
    { value: 'hollow', label: '空心三角' },
    { value: 'open', label: '開放箭頭' },
    { value: 'dot', label: '圓點' },
    { value: 'diamond', label: '菱形' },
    { value: 'double', label: '雙向箭頭' },
    { value: 'curved', label: '彎曲箭頭' },
    { value: 'thick', label: '粗箭頭' }
  ];
  var LEADER_STYLES = [
    { value: 'solid', label: '實線' },
    { value: 'dashed', label: '虛線' },
    { value: 'dotted', label: '點線' }
  ];
  function normalizeArrowStyle(v, fallback) {
    return ARROW_STYLES.some(function (x) { return x.value === v; })
      ? v : (fallback || 'solid');
  }
  function normalizeLeaderStyle(v) {
    return LEADER_STYLES.some(function (x) { return x.value === v; }) ? v : 'solid';
  }
  function clampArrowSize(v) {
    v = parseFloat(v);
    /* #497 四捨五入到小數 2 位，避免步進浮點誤差（0.30000000004）
       寫回欄位/設定顯示長小數 */
    return isFinite(v) ? Math.round(Math.max(0.4, Math.min(3, v)) * 100) / 100 : 1;
  }
  /* #497 數值欄位顯示格式化：四捨五入到小數 2 位並去掉尾隨 0，
     回傳字串（0.10000000000000001 → '0.1'、0.30000000004 → '0.3'、
     14.5 → '14.5'、2 → '2'）。所有線寬/箭頭大小欄位寫入前都走
     這裡，設定當下就不閃長小數；非數值回傳空字串。 */
  function formatDecimal(v, places) {
    v = parseFloat(v);
    if (!isFinite(v)) return '';
    var p = places == null ? 2 : places;
    return String(Number(v.toFixed(p)));
  }
  /* #497 判斷欄位字串是不是浮點長小數雜訊（小數位超過 4 位），
     輸入當下即收斂格式化，不等失焦；正常輸入（0.1/0.15/1.1）
     不受影響。 */
  function isLongDecimalNoise(s) {
    return typeof s === 'string' && /^-?\d+\.\d{5,}$/.test(s.trim());
  }
  /* #489 線寬下限 0.1（滑桿/輸入 step 0.1）：所有入口共用夾限，
     不要各處 Math.max(0.5) 把 0.1–0.4 夾掉。max 預設 60pt，
     圖片編輯器像素粗細傳 300。回傳值四捨五入到小數 2 位，
     避免滑桿浮點誤差（0.30000000004）寫進設定。 */
  function clampLineWidth(v, max, fallback) {
    v = parseFloat(v);
    if (!isFinite(v)) v = fallback == null ? 2 : fallback;
    v = Math.max(0.1, Math.min(max || 60, v));
    return Math.round(v * 100) / 100;
  }
  /* #489 線身回縮量：線身畫到尖端時，等寬端面兩角會凸出往尖端
     收窄的箭頭頭邊緣（線寬 14.5 時尖端處凸出 7.25pt）。
     回傳線身應距尖端多遠停下（沿指向尖端方向回縮）：
     - 三角頭（實心/開放/雙向/彎曲的實心頭）：頭半寬 = 距尖端
       d × tan30°，d ≥ 線寬×√3/2 時端角才藏進頭內，取 0.95 倍
       留抗鋸齒餘裕；不超過頭底（head×cos30°），免得線身與頭
       之間留缺口。
     - 空心：頭內是空的，線身停在頭底，不穿進空心內部。
     - 圓點：停在圓心（端角距圓心半線寬 < 半徑）。
     - 菱形：前半菱形半寬 = 距尖端 d × 0.75，d ≥ 線寬×2/3，
       取 0.75 倍留餘裕。
     - 無箭頭/粗箭頭（一體多邊形）/一般直線：不回縮。 */
  function arrowShaftTrim(style, lineWidth, head) {
    var lw = Math.max(0, parseFloat(lineWidth) || 0);
    var hd = Math.max(0, parseFloat(head) || 0);
    if (!lw || style === 'none' || style === 'thick' || style === 'line')
      return 0;
    if (style === 'dot') return Math.max(3, hd * 0.42);
    if (style === 'diamond') return Math.min(lw * 0.75, hd || lw * 0.75);
    var base = hd * Math.cos(Math.PI / 6);
    if (style === 'hollow') return base;
    return base ? Math.min(lw * 0.95, base) : lw * 0.95;
  }
  /* 線身終點：tip 沿 ang 反方向回縮 trim（ang 指向尖端）。 */
  function arrowShaftEnd(tip, ang, trim) {
    return [tip[0] - Math.cos(ang) * trim, tip[1] - Math.sin(ang) * trim];
  }
  /* 彎曲箭頭線身是二次貝茲曲線（p0→ctrl→tip）：回傳曲線上距
     尖端約 trim 處的參數 t（0–1），線身只畫到 B(t)。
     尖端切線速率 |B'(1)| = 2|tip-ctrl|，近尖端弧長 ≈ 速率×(1-t)。 */
  function curvedShaftT(p0, ctrl, tip, trim) {
    var rate = 2 * Math.hypot(tip[0] - ctrl[0], tip[1] - ctrl[1]);
    if (!rate || !trim) return 1;
    return Math.max(0, Math.min(1, 1 - trim / rate));
  }
  function quadPoint(p0, ctrl, tip, t) {
    var mt = 1 - t;
    return [mt * mt * p0[0] + 2 * mt * t * ctrl[0] + t * t * tip[0],
            mt * mt * p0[1] + 2 * mt * t * ctrl[1] + t * t * tip[1]];
  }
  /* 箭頭頭幾何（tip 尖端、ang 指向尖端方向、head 頭長）：回傳三角兩翼點 */
  function arrowHeadPoints(tip, ang, head) {
    return [
      [tip[0] - head * Math.cos(ang - Math.PI / 6),
       tip[1] - head * Math.sin(ang - Math.PI / 6)],
      [tip[0] - head * Math.cos(ang + Math.PI / 6),
       tip[1] - head * Math.sin(ang + Math.PI / 6)]
    ];
  }
  /* 文字換行（與畫面 wrapCanvas / 匯出 wrapLines 同規則）：
     Latin 詞整體換行、CJK 逐字可斷、超寬長詞逐字斷。
     measure(text, size) 回傳寬度（pt）。 */
  function wrapTextLines(text, size, maxWidth, measure) {
    var lines = [];
    String(text || '').split('\n').forEach(function (para) {
      if (!para) { lines.push(''); return; }
      var tokens = para.match(/(?:(?![\u2e80-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af])[\p{L}\p{N}])(?:(?![\u2e80-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af])[\p{L}\p{N}._%+\/-])*|\s+|./gu) || [];
      var line = '';
      var push = function () { lines.push(line.replace(/\s+$/, '')); line = ''; };
      tokens.forEach(function (tok) {
        if (/^\s+$/.test(tok)) {
          if (line && measure(line + ' ', size) <= maxWidth) line += ' ';
          return;
        }
        if (measure(line + tok, size) <= maxWidth) line += tok;
        else {
          if (line) push();
          if (measure(tok, size) > maxWidth) {
            for (var ch of tok) {
              if (measure(line + ch, size) > maxWidth && line) push();
              line += ch;
            }
          } else line = tok;
        }
      });
      if (line || !lines.length) lines.push(line.replace(/\s+$/, ''));
    });
    return lines;
  }
  /* 標註/便籤文字跑出框線修復：文字換行後行數×行高超過框高時，
     框高自動長到裝得下（頂邊不動、往下長，箭頭引線連接點不跳；
     PDF 座標 y 為底邊，故 y 同步下移）。只長不縮，使用者拉大
     的框不被改小。畫面繪製與匯出存檔都呼叫，舊檔溢出、縮窄
     寬度、放大字級、改行距後都會自動修正。回傳是否長高。 */
  function fitTextBox(ann, measure) {
    if (!ann || (ann.type !== 'callout' && ann.type !== 'note')) return false;
    if (!ann.text || !(ann.w > 0) || typeof measure !== 'function') return false;
    var size = ann.size || 12;
    var padX = ann.type === 'callout' ? 8 : 6;
    var padTop = ann.type === 'callout' ? 6 : 4;
    /* 非矩形形狀（橢圓/雲朵/泡泡/爆炸框）邊緣內縮，文字區再收一點 */
    var shape = ann.shape || (ann.cloud ? 'cloud' : 'rect');
    if (ann.type === 'callout' &&
        ['oval', 'cloud', 'thought', 'shout', 'speech'].indexOf(shape) >= 0) {
      padX += Math.min(18, ann.w * 0.08);
      padTop += 4;
    }
    var rect = ann.type === 'callout'
      ? shapeTextRect(shape, ann.x || 0, ann.y || 0, ann.w, ann.h || 1) : null;
    var innerW = rect ? Math.max(10, rect.w - 12)
      : Math.max(10, ann.w - padX * 2);
    var lines = wrapTextLines(ann.text, size, innerW, measure);
    var lh = size * (ann.lineSpacing || ann.lineHeight || 1.35);
    var needed = padTop + lines.length * lh + 6;
    if (rect && ann.h > 0)
      needed = Math.max(needed, (lines.length * lh + 12) / (rect.h / ann.h));
    if ((ann.h || 0) >= needed - 0.01) return false;
    var top = (ann.y || 0) + (ann.h || 0);
    ann.h = needed;
    ann.y = top - needed;
    /* 框貼頁面底邊時往下長會跑出頁面（y<0，存檔文字被截斷）：
       整框上移到底邊貼齊頁底，框高不變、文字完整留在頁內 */
    if (ann.y < 0) ann.y = 0;
    if (ann.yTop != null) ann.yTop = ann.y + ann.h;
    return true;
  }
  var api = { STYLES: STYLES, styleByName: styleByName,
    wrapTextLines: wrapTextLines, fitTextBox: fitTextBox,
    cloudPoints: cloudPoints, shapePoints: shapePoints, leaderPoints: leaderPoints,
    isSpeechShape: isSpeechShape, isShoutShape: isShoutShape,
    isNoLeaderShape: isNoLeaderShape, shapeOfAnn: shapeOfAnn,
    hasLeader: hasLeader, speechPoints: speechPoints,
    clampSpeechTip: clampSpeechTip, speechTextBox: speechTextBox,
    shapeTextRect: shapeTextRect, shapeTextLayout: shapeTextLayout,
    resolveShape: resolveShape, hasLeader: hasLeader, INDICATORS: INDICATORS,
    indicatorOf: indicatorOf, defaultIndicator: defaultIndicator, hasTip: hasTip,
    tailTriangle: tailTriangle, circleTail: circleTail,
    bbox: bbox, hitPart: hitPart, moveBox: moveBox, moveTip: moveTip,
    distToSeg: distToSeg,
    cloudPoints: cloudPoints, shapePoints: shapePoints, thumbnailSvg: thumbnailSvg, leaderPoints: leaderPoints,
    ARROW_STYLES: ARROW_STYLES, LEADER_STYLES: LEADER_STYLES, LEADER_SHAPES: LEADER_SHAPES,
    normalizeLeaderShape: normalizeLeaderShape,
    normalizeArrowStyle: normalizeArrowStyle,
    normalizeLeaderStyle: normalizeLeaderStyle,
    clampArrowSize: clampArrowSize, arrowHeadPoints: arrowHeadPoints,
    clampLineWidth: clampLineWidth, formatDecimal: formatDecimal,
    isLongDecimalNoise: isLongDecimalNoise, arrowShaftTrim: arrowShaftTrim,
    arrowShaftEnd: arrowShaftEnd, curvedShaftT: curvedShaftT,
    quadPoint: quadPoint };
  global.CalloutCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
