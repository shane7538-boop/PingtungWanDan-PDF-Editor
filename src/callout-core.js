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
    return isFinite(v) ? Math.max(0.4, Math.min(3, v)) : 1;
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
  var api = { STYLES: STYLES, styleByName: styleByName,
    cloudPoints: cloudPoints, shapePoints: shapePoints, leaderPoints: leaderPoints,
    isSpeechShape: isSpeechShape, speechPoints: speechPoints,
    clampSpeechTip: clampSpeechTip, speechTextBox: speechTextBox,
    ARROW_STYLES: ARROW_STYLES, LEADER_STYLES: LEADER_STYLES, LEADER_SHAPES: LEADER_SHAPES,
    normalizeLeaderShape: normalizeLeaderShape,
    normalizeArrowStyle: normalizeArrowStyle,
    normalizeLeaderStyle: normalizeLeaderStyle,
    clampArrowSize: clampArrowSize, arrowHeadPoints: arrowHeadPoints,
    clampLineWidth: clampLineWidth, arrowShaftTrim: arrowShaftTrim,
    arrowShaftEnd: arrowShaftEnd, curvedShaftT: curvedShaftT,
    quadPoint: quadPoint };
  global.CalloutCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
