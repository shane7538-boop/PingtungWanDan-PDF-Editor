/* PWD-Editor - 圖片轉 CAD 圖塊核心（瀏覽器與 Node 共用）
   用途：花瓶、腳踏車、機車、汽車等圖案描成 CAD 圖塊（BLOCK）重複運用。
   方法（程式描形，不靠 AI 猜）：
     1. 以圖片四角背景色判前景，marching squares 描外形輪廓與孔洞。
     2. Sobel 邊緣偵測描內部細節線（輪圈、車架、把手、花紋等）。
     3. Douglas-Peucker 簡化（細節量越高，保留越多節點與細節線）。
     4. 座標換算成 mm（依使用者指定圖塊寬度），原點在圖塊左下角，
        外形放 BLOCK-OUTLINE 圖層、細節放 BLOCK-DETAIL 圖層。
   誠實限制：描的是 2D 形狀與線條，不是工程圖；照片陰影/背景雜訊會影響
   輪廓，清晰、背景單純的圖案效果最好。尺寸依指定寬度等比縮放。 */
(function (global) {
  'use strict';

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /* ---------- marching squares 輪廓 ---------- */
  // mask: Uint8Array(w*h)，回傳閉合輪廓陣列（像素座標，y 向下）
  function traceContours(mask, w, h) {
    var segs = []; // [x1,y1,x2,y2]
    function val(x, y) { return (x < 0 || y < 0 || x >= w || y >= h) ? 0 : mask[y * w + x]; }
    // 邊中點：0=上 1=右 2=下 3=左（格子左上為 x,y）
    function edgePt(x, y, e) {
      if (e === 0) return [x + 0.5, y];
      if (e === 1) return [x + 1, y + 0.5];
      if (e === 2) return [x + 0.5, y + 1];
      return [x, y + 0.5];
    }
    var TABLE = {
      1: [[3, 2]], 2: [[2, 1]], 3: [[3, 1]], 4: [[0, 1]], 5: [[3, 0], [2, 1]],
      6: [[0, 2]], 7: [[3, 0]], 8: [[3, 0]], 9: [[0, 2]], 10: [[0, 1], [3, 2]],
      11: [[0, 1]], 12: [[3, 1]], 13: [[2, 1]], 14: [[3, 2]]
    };
    for (var y = -1; y < h; y++) {
      for (var x = -1; x < w; x++) {
        var idx = (val(x, y) ? 8 : 0) | (val(x + 1, y) ? 4 : 0) |
                  (val(x + 1, y + 1) ? 2 : 0) | (val(x, y + 1) ? 1 : 0);
        var pairs = TABLE[idx];
        if (!pairs) continue;
        for (var i = 0; i < pairs.length; i++) {
          var a = edgePt(x, y, pairs[i][0]), b = edgePt(x, y, pairs[i][1]);
          segs.push([a[0], a[1], b[0], b[1]]);
        }
      }
    }
    // 線段串接成閉合輪廓
    var byPoint = {};
    segs.forEach(function (s, i) {
      var k1 = s[0] + ',' + s[1], k2 = s[2] + ',' + s[3];
      (byPoint[k1] = byPoint[k1] || []).push(i);
      (byPoint[k2] = byPoint[k2] || []).push(i);
    });
    var used = new Uint8Array(segs.length), contours = [];
    for (var s0 = 0; s0 < segs.length; s0++) {
      if (used[s0]) continue;
      used[s0] = 1;
      var pts = [[segs[s0][0], segs[s0][1]], [segs[s0][2], segs[s0][3]]];
      var guard = segs.length + 2;
      while (guard-- > 0) {
        var last = pts[pts.length - 1];
        if (pts.length > 2 && last[0] === pts[0][0] && last[1] === pts[0][1]) break;
        var cand = byPoint[last[0] + ',' + last[1]] || [], next = -1;
        for (var c = 0; c < cand.length; c++) if (!used[cand[c]]) { next = cand[c]; break; }
        if (next < 0) break;
        used[next] = 1;
        var sg = segs[next];
        if (sg[0] === last[0] && sg[1] === last[1]) pts.push([sg[2], sg[3]]);
        else pts.push([sg[0], sg[1]]);
      }
      if (pts.length >= 4) {
        if (pts[pts.length - 1][0] === pts[0][0] && pts[pts.length - 1][1] === pts[0][1]) pts.pop();
        if (pts.length >= 3) contours.push(pts);
      }
    }
    return contours;
  }

  function contourLength(pts) {
    var L = 0;
    for (var i = 0; i < pts.length; i++) {
      var a = pts[i], b = pts[(i + 1) % pts.length];
      L += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    return L;
  }
  function contourArea(pts) {
    var A = 0;
    for (var i = 0; i < pts.length; i++) {
      var a = pts[i], b = pts[(i + 1) % pts.length];
      A += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(A / 2);
  }

  /* Douglas-Peucker（閉合輪廓：以最遠點切兩半分別簡化） */
  function simplifyOpen(pts, eps) {
    if (pts.length <= 2) return pts.slice();
    var keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    var stack = [[0, pts.length - 1]];
    while (stack.length) {
      var seg = stack.pop(), a = pts[seg[0]], b = pts[seg[1]];
      var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1e-9;
      var maxD = 0, maxI = -1;
      for (var i = seg[0] + 1; i < seg[1]; i++) {
        var d = Math.abs((pts[i][0] - a[0]) * dy - (pts[i][1] - a[1]) * dx) / len;
        if (d > maxD) { maxD = d; maxI = i; }
      }
      if (maxD > eps && maxI > 0) {
        keep[maxI] = 1;
        stack.push([seg[0], maxI], [maxI, seg[1]]);
      }
    }
    return pts.filter(function (_, i) { return keep[i]; });
  }
  function simplifyClosed(pts, eps) {
    if (pts.length <= 4) return pts.slice();
    var far = 0, farD = -1;
    for (var i = 1; i < pts.length; i++) {
      var d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
      if (d > farD) { farD = d; far = i; }
    }
    var h1 = simplifyOpen(pts.slice(0, far + 1), eps);
    var h2 = simplifyOpen(pts.slice(far).concat([pts[0]]), eps);
    var out = h1.concat(h2.slice(1, -1));
    // 薄線輪廓強力簡化會退化成 2 點：降低強度重試，不退回未簡化原輪廓
    if (out.length < 3 && eps > 0.05) return simplifyClosed(pts, eps / 4);
    return out.length >= 3 ? out : pts.slice();
  }

  /* ---------- 主入口 ---------- */
  // img: {width, height, data:Uint8ClampedArray RGBA}
  // opts: {detail:0..100(預設65), targetWidthMm(預設100), name}
  function traceImageToBlock(img, opts) {
    opts = opts || {};
    var w = img.width, h = img.height, data = img.data;
    if (!w || !h || !data || data.length < w * h * 4) throw new Error('圖片資料不完整');
    var detail = clamp(opts.detail == null ? 65 : opts.detail, 0, 100);
    var targetW = opts.targetWidthMm > 0 ? opts.targetWidthMm : 100;
    var name = String(opts.name || 'IMAGE_BLOCK').toUpperCase()
      .replace(/[^A-Z0-9_]/g, '_').replace(/^_+|_+$/g, '') || 'IMAGE_BLOCK';

    // 背景色：四角取樣平均
    var bg = [0, 0, 0], bn = 0;
    [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].forEach(function (c) {
      for (var dy = 0; dy < 4; dy++) for (var dx = 0; dx < 4; dx++) {
        var x = clamp(c[0] + (c[0] ? -dx : dx), 0, w - 1);
        var y = clamp(c[1] + (c[1] ? -dy : dy), 0, h - 1);
        var o = (y * w + x) * 4;
        if (data[o + 3] < 128) continue;
        bg[0] += data[o]; bg[1] += data[o + 1]; bg[2] += data[o + 2]; bn++;
      }
    });
    if (bn) { bg = bg.map(function (v) { return v / bn; }); }

    var gray = new Float32Array(w * h);
    var mask = new Uint8Array(w * h), fg = 0;
    var distThresh = 42 - detail * 0.18; // 細節越高，前景判定越敏感
    for (var i = 0; i < w * h; i++) {
      var o2 = i * 4, r = data[o2], g = data[o2 + 1], b = data[o2 + 2], a = data[o2 + 3];
      gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
      var dist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
      if (a >= 128 && dist > distThresh) { mask[i] = 1; fg++; }
    }
    // 前景比例異常（整張都是前景或幾乎沒有）：退回深色像素判定
    if (fg > w * h * 0.92 || fg < w * h * 0.001) {
      fg = 0;
      for (var j = 0; j < w * h; j++) {
        mask[j] = (data[j * 4 + 3] >= 128 && gray[j] < 180) ? 1 : 0;
        fg += mask[j];
      }
    }
    if (!fg) throw new Error('圖片裡找不到可描的形狀（前景太少）');

    // 前景邊界
    var minX = w, minY = h, maxX = -1, maxY = -1;
    for (var y2 = 0; y2 < h; y2++) for (var x2 = 0; x2 < w; x2++) {
      if (!mask[y2 * w + x2]) continue;
      if (x2 < minX) minX = x2; if (x2 > maxX) maxX = x2;
      if (y2 < minY) minY = y2; if (y2 > maxY) maxY = y2;
    }
    var bw = Math.max(1, maxX - minX + 1), bh = Math.max(1, maxY - minY + 1);
    var scale = targetW / bw; // mm/px

    var eps = 4.5 - detail * 0.04; // 細節越高，簡化越少（低細節強力簡化鋸齒）
    function toMm(pts) {
      return pts.map(function (p) {
        // marching squares 輪廓在像素邊界上，+0.5 對齊前景邊界
        return [+( (p[0] - minX + 0.5) * scale ).toFixed(3),
                +( (maxY + 0.5 - p[1]) * scale ).toFixed(3)];
      });
    }

    // 外形＋孔洞輪廓：最大面積為外形，其餘（孔洞/獨立部件）為細節
    var sil = traceContours(mask, w, h)
      .map(function (pts) { return { pts: pts, area: contourArea(pts), len: contourLength(pts) }; })
      .filter(function (c) { return c.len >= 6 && c.area >= 4; })
      .sort(function (a, b2) { return b2.area - a.area; });
    if (!sil.length) throw new Error('描不出輪廓，請換一張對比清楚的圖片');

    var entities = [], totalPts = 0;
    function addContour(pts, layer, color) {
      var simp = simplifyClosed(pts, eps);
      if (simp.length < 3) return;
      totalPts += simp.length;
      entities.push({ type: 'polyline', layer: layer, color: color,
        points: toMm(simp), bulges: simp.map(function () { return 0; }), closed: true });
    }
    addContour(sil[0].pts, 'BLOCK-OUTLINE', [0, 0, 0]);
    var outlineCount = entities.length;
    sil.slice(1).forEach(function (c) { addContour(c.pts, 'BLOCK-DETAIL', [90, 90, 90]); });

    // 內部細節：Sobel 邊緣（只取前景內部，避免重描外形邊界）
    var edgeThresh = 200 - detail * 1.5;
    var edge = new Uint8Array(w * h);
    for (var ey = 1; ey < h - 1; ey++) for (var ex = 1; ex < w - 1; ex++) {
      var idx = ey * w + ex;
      if (!mask[idx]) continue;
      // 四鄰居都在前景內才算內部邊緣
      if (!mask[idx - 1] || !mask[idx + 1] || !mask[idx - w] || !mask[idx + w]) continue;
      var gx = -gray[idx - w - 1] - 2 * gray[idx - 1] - gray[idx + w - 1]
               + gray[idx - w + 1] + 2 * gray[idx + 1] + gray[idx + w + 1];
      var gy = -gray[idx - w - 1] - 2 * gray[idx - w] - gray[idx - w + 1]
               + gray[idx + w - 1] + 2 * gray[idx + w] + gray[idx + w + 1];
      if (Math.hypot(gx, gy) > edgeThresh) edge[idx] = 1;
    }
    var maxDetail = Math.round(60 + detail * 6);
    var detailContours = traceContours(edge, w, h)
      .map(function (pts) { return { pts: pts, len: contourLength(pts) }; })
      .filter(function (c) { return c.len >= 10; })
      .sort(function (a, b3) { return b3.len - a.len; })
      .slice(0, maxDetail);
    detailContours.forEach(function (c) { addContour(c.pts, 'BLOCK-DETAIL', [90, 90, 90]); });

    var block = { name: name, entities: entities };
    var insert = { type: 'insert', layer: '0', color: [0, 0, 0], block: name, x: 0, y: 0, scale: 1, rotation: 0 };
    return {
      block: block, insert: insert,
      stats: {
        outline: outlineCount,
        detail: entities.length - outlineCount,
        entities: entities.length,
        points: totalPts,
        widthMm: +(bw * scale).toFixed(2),
        heightMm: +(bh * scale).toFixed(2),
        sourceWidth: w, sourceHeight: h
      }
    };
  }

  // 產出含圖塊定義＋插入的 DXF 文字（單位 mm）
  function imageToBlockDxf(DxfCore, img, opts) {
    var r = traceImageToBlock(img, opts);
    var dxf = DxfCore.entitiesToDxf([r.insert], null, [r.block], { units: 'mm' });
    return { dxf: dxf, block: r.block, insert: r.insert, stats: r.stats };
  }

  var api = { traceImageToBlock: traceImageToBlock, imageToBlockDxf: imageToBlockDxf,
    traceContours: traceContours, simplifyClosed: simplifyClosed };
  global.ImageCadCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
