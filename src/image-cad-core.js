/* PWD-Editor - 圖片轉 CAD 圖塊核心（瀏覽器與 Node 共用）
   用途：花瓶、腳踏車、機車、汽車等圖案描成 CAD 圖塊（BLOCK）重複運用。
   方法（程式描形為主，本地 AI 只輔助判斷、不畫座標）：
     1. OpenCV 等效前處理（純 JS，離線免原生相依）：中值去噪、色階量化
        把陰影漸層壓成少數色帶，marching squares 描外形輪廓與孔洞。
     2. Canny 等效邊緣（Sobel＋雙門檻遲滯）描內部細節線。
     3. Douglas-Peucker 簡化後做乾淨線條擬合：近水平/垂直吸附成正
        水平/垂直直線，共線合併；連續同向彎曲擬合成圓弧（DXF bulge），
        直線就直線、圓弧就圓弧，不留模糊鋸齒小段。
     4. 本地視覺 AI（可選）只能回固定 JSON 規格（細節量/圖層命名/是否
        保留文字），程式驗證後套用；AI 不得給座標、不得改幾何。
     5. PDF：有向量/OCG 圖層照圖層精準保留；掃描/圖片頁渲染後走同一
        描圖管線。
     4. 座標換算成 mm（依使用者指定圖塊寬度），原點在圖塊左下角，
        外形放 BLOCK-OUTLINE 圖層、細節放 BLOCK-DETAIL 圖層。
   基本形狀方式（wang 2026-12-27 核准樣子，預設）：程式依顏色分區量測
   部件位置/大小，擬合成矩形、直線、真圓、橢圓、多邊形乾淨畫出，
   不描照片陰影線條、不要歪七扭八；同時可輸出 AutoCAD script (.scr)。
   本地 AI 只輔助填固定規格（部件類型→圖層名），座標由程式量測。
   誠實限制：2D 圖塊示意，不是工程圖；尺寸依指定寬度等比縮放。 */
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


  /* ---------- 乾淨線條擬合：直線吸附 + 圓弧 bulge ---------- */
  // 近水平/垂直（4° 內）吸附成正水平/垂直；共線中間點移除
  function snapHV(pts) {
    var out = pts.map(function (p) { return [p[0], p[1]]; });
    for (var i = 0; i < out.length; i++) {
      var a = out[i], b = out[(i + 1) % out.length];
      var dx = b[0] - a[0], dy = b[1] - a[1];
      if (Math.abs(dx) > 2 && Math.abs(dy) < Math.abs(dx) * 0.07) b[1] = a[1];
      else if (Math.abs(dy) > 2 && Math.abs(dx) < Math.abs(dy) * 0.07) b[0] = a[0];
    }
    return out.filter(function (p, i) {
      var a = out[(i + out.length - 1) % out.length], b = out[(i + 1) % out.length];
      var cross = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]);
      var d1 = Math.hypot(p[0] - a[0], p[1] - a[1]), d2 = Math.hypot(b[0] - p[0], b[1] - p[1]);
      return !(d1 > 0.5 && d2 > 0.5 && Math.abs(cross) / (d1 * d2) < 0.02);
    });
  }
  // 三點定圓，回傳圓心/半徑；近共線回 null
  function circle3(a, b, c) {
    var d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
    if (Math.abs(d) < 1e-9) return null;
    var ux = ((a[0]*a[0]+a[1]*a[1]) * (b[1]-c[1]) + (b[0]*b[0]+b[1]*b[1]) * (c[1]-a[1]) + (c[0]*c[0]+c[1]*c[1]) * (a[1]-b[1])) / d;
    var uy = ((a[0]*a[0]+a[1]*a[1]) * (c[0]-b[0]) + (b[0]*b[0]+b[1]*b[1]) * (a[0]-c[0]) + (c[0]*c[0]+c[1]*c[1]) * (b[0]-a[0])) / d;
    return { x: ux, y: uy, r: Math.hypot(a[0]-ux, a[1]-uy) };
  }
  /* 把簡化後輪廓擬合成直線段＋圓弧段：
     連續 ≥3 段同向轉彎、且中間點貼合同一圓（誤差<1.2px）→ 合成一段圓弧
     （bulge=tan(圓心角/4)）；其餘保持直線（bulge=0）。 */
  function fitLinesArcs(ptsIn) {
    var pts = snapHV(ptsIn), n = pts.length;
    if (n < 4) return { points: pts, bulges: pts.map(function(){return 0;}) };
    var outP = [], outB = [], i = 0, guard = n * 3;
    function P(k) { return pts[((k % n) + n) % n]; }
    while (i < n && guard-- > 0) {
      var best = 0, bestBulge = 0;
      // 試著從 i 往前吃最長的圓弧（至少跨 3 段）
      for (var span = 3; span <= Math.min(24, n - i); span++) {
        var a = P(i), mid = P(i + Math.floor(span / 2)), b = P(i + span);
        var cir = circle3(a, mid, b);
        if (!cir || cir.r < 3 || cir.r > 4000) break;
        var ok = true;
        for (var k = 1; k < span; k++) {
          var q = P(i + k);
          if (Math.abs(Math.hypot(q[0]-cir.x, q[1]-cir.y) - cir.r) > 1.4) { ok = false; break; }
        }
        if (!ok) break;
        var a1 = Math.atan2(a[1]-cir.y, a[0]-cir.x), a2 = Math.atan2(b[1]-cir.y, b[0]-cir.x);
        var sweep = a2 - a1;
        while (sweep > Math.PI) sweep -= 2 * Math.PI;
        while (sweep < -Math.PI) sweep += 2 * Math.PI;
        // 方向須與中間點一致，避免吃反向大弧
        var am = Math.atan2(mid[1]-cir.y, mid[0]-cir.x) - a1;
        while (am > Math.PI) am -= 2 * Math.PI;
        while (am < -Math.PI) am += 2 * Math.PI;
        if (Math.sign(am) !== Math.sign(sweep) || Math.abs(sweep) < 0.08 || Math.abs(sweep) > 2.6) break;
        best = span; bestBulge = -Math.tan(sweep / 4); // 像素 y 向下→CAD y 向上，bulge 反號
      }
      outP.push(P(i));
      if (best >= 3) { outB.push(+bestBulge.toFixed(6)); i += best; }
      else { outB.push(0); i += 1; }
    }
    if (outP.length < 3) return { points: pts, bulges: pts.map(function(){return 0;}) };
    return { points: outP, bulges: outB };
  }

  /* ---------- 本地 AI 輔助：固定 JSON 規格，程式驗證 ---------- */
  var AI_SPEC_SCHEMA = { type: 'object', additionalProperties: false,
    properties: { detail: { type: 'integer', minimum: 0, maximum: 100 },
      outlineLayer: { type: 'string' }, detailLayer: { type: 'string' },
      keepText: { type: 'boolean' }, note: { type: 'string' } },
    required: ['detail'] };
  function buildAiAssistPrompt() {
    return '你是 CAD 基本形狀輔助。看這張圖，只回固定 JSON 規格，不要座標、不要畫圖：' +
      '{"detail":0-100整數,"parts":[{"kind":"body|pipe|round|part","layer":"圖層名"}],"keepText":true/false,"note":"一句話"}。' +
      'parts 只判斷部件類型屬哪一層（如筒身 body、管路 pipe、圓形閥門 round），座標由程式量測。' +
      'detail 依細節多寡給：簡單圖案 30-50、一般產品圖 60-80、細節很多 85-95。';
  }
  // 驗證 AI 規格：含座標/幾何欄位一律拒絕，數值夾限，圖層名正規化
  function parseAiAssistSpec(input) {
    var o = typeof input === 'string' ? JSON.parse(input) : input;
    if (!o || typeof o !== 'object') throw new Error('AI 規格不是物件');
    ['points', 'coordinates', 'entities', 'lines', 'arcs', 'x', 'y'].forEach(function (k) {
      if (k in o) throw new Error('AI 規格不得含座標/幾何欄位：' + k);
    });
    function layer(v, dflt) {
      var t = String(v || dflt).toUpperCase().replace(/[^A-Z0-9_-]/g, '-').slice(0, 40);
      return t || dflt;
    }
    var parts = {};
    if (Array.isArray(o.parts)) o.parts.forEach(function (pt) {
      if (!pt || typeof pt !== 'object') return;
      ['points','coordinates','x','y','cx','cy','r'].forEach(function(k){
        if (k in pt) throw new Error('AI 規格不得含座標/幾何欄位：parts.' + k); });
      var kind = String(pt.kind || '').toLowerCase();
      if (['rect','circle','ellipse','line','polygon','body','pipe','round','part'].indexOf(kind) >= 0)
        parts[kind] = layer(pt.layer, 'BLOCK-PART');
    });
    return { detail: clamp(Math.round(+o.detail || 65), 0, 100),
      outlineLayer: layer(o.outlineLayer, 'BLOCK-OUTLINE'),
      detailLayer: layer(o.detailLayer, 'BLOCK-DETAIL'), parts: parts,
      keepText: !!o.keepText, note: String(o.note || '').slice(0, 120) };
  }


  /* ---------- 基本形狀擬合（預設）：量測部件 → 矩形/直線/真圓/橢圓/多邊形 ---------- */
  function basicShapeEntities(data, w, h, mask, fg, detail, toMmPt, scale, aiSpec) {
    // 依量化顏色分區連通元件（同色相連 = 同一部件）
    var key = new Int32Array(w * h).fill(-1);
    for (var i = 0; i < w * h; i++) {
      if (!mask[i]) continue;
      var o = i * 4;
      key[i] = ((data[o] >> 6) << 4) | ((data[o + 1] >> 6) << 2) | (data[o + 2] >> 6); // 粗色帶分區，陰影不切碎部件
    }
    var seen = new Uint8Array(w * h), comps = [];
    var minArea = Math.max(60, fg * (0.012 - detail * 0.0001));
    for (var s0 = 0; s0 < w * h; s0++) {
      if (key[s0] < 0 || seen[s0]) continue;
      var stack = [s0]; seen[s0] = 1;
      var area = 0, x0 = w, y0 = h, x1 = -1, y1 = -1, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
      var pixels = [];
      while (stack.length) {
        var idx = stack.pop(), x = idx % w, y = (idx / w) | 0;
        area++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (pixels.length < 200000) pixels.push(idx);
        var nb = [idx - 1, idx + 1, idx - w, idx + w];
        for (var ni = 0; ni < 4; ni++) {
          var n = nb[ni];
          if (n < 0 || n >= w * h || seen[n] || key[n] !== key[s0]) continue;
          if (ni === 0 && x === 0) continue; if (ni === 1 && x === w - 1) continue;
          seen[n] = 1; stack.push(n);
        }
      }
      if (area >= minArea) comps.push({ area: area, x0: x0, y0: y0, x1: x1, y1: y1,
        cx: sx / area, cy: sy / area, sxx: sxx / area, syy: syy / area, sxy: sxy / area, pixels: pixels });
    }
    comps.sort(function (a, b) { return b.area - a.area; });
    comps = comps.slice(0, Math.round(10 + detail * 0.28));
    if (!comps.length) throw new Error('量不到可擬合的部件，請換一張對比清楚的圖片');
    var shapes = { rect: 0, circle: 0, ellipse: 0, line: 0, polygon: 0 };
    var entities = [];
    function layerFor(kind, isBody) {
      var parts = (aiSpec && aiSpec.parts) || {};
      if (parts[kind]) return parts[kind];
      if (isBody && parts.body) return parts.body;
      if (kind === 'line' && parts.pipe) return parts.pipe;
      if ((kind === 'circle' || kind === 'ellipse') && parts.round) return parts.round;
      if (parts.part) return parts.part;
      return isBody ? 'BLOCK-BODY' : kind === 'line' ? 'BLOCK-PIPE'
        : (kind === 'circle' || kind === 'ellipse') ? 'BLOCK-ROUND' : 'BLOCK-PART';
    }
    comps.forEach(function (c, ci) {
      var bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
      var fill = c.area / (bw * bh), isBody = ci === 0;
      var vx = c.sxx - c.cx * c.cx, vy = c.syy - c.cy * c.cy, vxy = c.sxy - c.cx * c.cy;
      var tr = vx + vy, disc = Math.sqrt(Math.max(0, (vx - vy) * (vx - vy) / 4 + vxy * vxy));
      var l1 = tr / 2 + disc, l2 = Math.max(0.01, tr / 2 - disc);
      var kind, ent;
      if (!isBody && l1 / l2 > 28 && Math.sqrt(l2) * 4 < Math.min(16, Math.max(bw, bh) * 0.16) && fill < 0.75) {
        kind = 'line'; // 細長部件（管路/車架）→ 直線，端點取投影極值
        var ang = 0.5 * Math.atan2(2 * vxy, vx - vy);
        var ux = Math.cos(ang), uy = Math.sin(ang), mn = 1e9, mx = -1e9;
        c.pixels.forEach(function (idx) {
          var t = ((idx % w) - c.cx) * ux + (((idx / w) | 0) - c.cy) * uy;
          if (t < mn) mn = t; if (t > mx) mx = t;
        });
        var a = [c.cx + ux * mn, c.cy + uy * mn], b = [c.cx + ux * mx, c.cy + uy * mx];
        if (Math.abs(a[0] - b[0]) < Math.abs(a[1] - b[1]) * 0.07) { var mxv = (a[0] + b[0]) / 2; a[0] = b[0] = mxv; }
        if (Math.abs(a[1] - b[1]) < Math.abs(a[0] - b[0]) * 0.07) { var myv = (a[1] + b[1]) / 2; a[1] = b[1] = myv; }
        ent = { type: 'line', points: [toMmPt(a), toMmPt(b)] };
      } else if (!isBody && fill > 0.68 && fill < 0.88 && bw / bh > 0.35 && bw / bh < 2.8 &&
                 Math.abs(c.area / (Math.PI * bw * bh / 4) - 1) < 0.12 && bw > 12 && bh > 12) {
        var ctr = toMmPt([c.cx, c.cy]);
        if (Math.abs(bw / bh - 1) < 0.18) { kind = 'circle';
          ent = { type: 'circle', cx: ctr[0], cy: ctr[1], r: +((bw + bh) / 4 * scale).toFixed(3) };
        } else { kind = 'ellipse';
          ent = { type: 'ellipse', cx: ctr[0], cy: ctr[1],
            rx: +(bw / 2 * scale).toFixed(3), ry: +(bh / 2 * scale).toFixed(3) };
        }
      } else if (fill >= 0.45) { // 部件以量測外框矩形乾淨表示，不描鋸齒輪廓
        kind = 'rect';
        ent = { type: 'polyline', closed: true, bulges: [0, 0, 0, 0], points: [
          toMmPt([c.x0, c.y1]), toMmPt([c.x1, c.y1]), toMmPt([c.x1, c.y0]), toMmPt([c.x0, c.y0])] };
      } else {
        kind = 'polygon'; // 輪廓強力簡化成少邊多邊形（不留鋸齒）
        var cw2 = bw + 2, ch2 = bh + 2, sub = new Uint8Array(cw2 * ch2);
        c.pixels.forEach(function (idx) {
          sub[(((idx / w) | 0) - c.y0 + 1) * cw2 + ((idx % w) - c.x0 + 1)] = 1;
        });
        var contours = traceContours(sub, cw2, ch2)
          .sort(function (p, q) { return contourArea(q) - contourArea(p); });
        var pts = contours.length ? contours[0].map(function (p) { return [p[0] + c.x0 - 1, p[1] + c.y0 - 1]; }) : [];
        var eps = Math.max(1.2, Math.hypot(bw, bh) * 0.008), simp = simplifyClosed(pts, eps), guard = 0;
        while (simp.length > 18 && guard++ < 6) { eps *= 1.5; simp = simplifyClosed(pts, eps); }
        simp = snapHV(simp);
        if (simp.length < 3) { kind = 'rect';
          ent = { type: 'polyline', closed: true, bulges: [0, 0, 0, 0], points: [
            toMmPt([c.x0, c.y1]), toMmPt([c.x1, c.y1]), toMmPt([c.x1, c.y0]), toMmPt([c.x0, c.y0])] };
        } else ent = { type: 'polyline', closed: true,
          bulges: simp.map(function () { return 0; }), points: simp.map(toMmPt) };
      }
      shapes[kind]++;
      ent.layer = layerFor(kind, isBody);
      ent.color = [0, 0, 0]; ent.kind = kind;
      entities.push(ent);
    });
    return { entities: entities, shapes: shapes };
  }

  /* ---------- 主入口 ---------- */
  // img: {width, height, data:Uint8ClampedArray RGBA}
  // opts: {detail:0..100(預設65), targetWidthMm(預設100), name}
  function traceImageToBlock(img, opts) {
    opts = opts || {};
    var w = img.width, h = img.height, data = img.data;
    if (Math.max(w, h) > 800) { // 大圖先縮到 800 內描，線條才乾淨不毛躁
      var f = 800 / Math.max(w, h), nw = Math.max(2, Math.round(w * f)), nh = Math.max(2, Math.round(h * f));
      var nd = new Uint8ClampedArray(nw * nh * 4);
      for (var yy = 0; yy < nh; yy++) for (var xx = 0; xx < nw; xx++) {
        var sx = Math.min(w - 1, Math.floor(xx / f)), sy = Math.min(h - 1, Math.floor(yy / f));
        nd.set(data.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (yy * nw + xx) * 4);
      }
      w = nw; h = nh; data = nd;
    }
    if (!w || !h || !data || data.length < w * h * 4) throw new Error('圖片資料不完整');
    var aiSpec = opts.aiSpec ? parseAiAssistSpec(opts.aiSpec) : null;
    var detail = clamp(opts.detail == null ? (aiSpec ? aiSpec.detail : 65) : opts.detail, 0, 100);
    var outlineLayer = aiSpec ? aiSpec.outlineLayer : 'BLOCK-OUTLINE';
    var detailLayer = aiSpec ? aiSpec.detailLayer : 'BLOCK-DETAIL';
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
    // OpenCV 等效：中值去噪＋色階量化，陰影漸層壓成色帶，邊緣只剩真邊界
    var grayClean = new Float32Array(w * h);
    for (var my = 0; my < h; my++) for (var mx = 0; mx < w; mx++) {
      var vals = [];
      for (var dy2 = -1; dy2 <= 1; dy2++) for (var dx2 = -1; dx2 <= 1; dx2++)
        vals.push(gray[clamp(my + dy2, 0, h - 1) * w + clamp(mx + dx2, 0, w - 1)]);
      vals.sort(function (a, b) { return a - b; });
      var step = 68 - detail * 0.45; grayClean[my * w + mx] = Math.round(vals[4] / step) * step;
    }

    // 前景邊界
    var minX = w, minY = h, maxX = -1, maxY = -1;
    for (var y2 = 0; y2 < h; y2++) for (var x2 = 0; x2 < w; x2++) {
      if (!mask[y2 * w + x2]) continue;
      if (x2 < minX) minX = x2; if (x2 > maxX) maxX = x2;
      if (y2 < minY) minY = y2; if (y2 > maxY) maxY = y2;
    }
    var bw = Math.max(1, maxX - minX + 1), bh = Math.max(1, maxY - minY + 1);
    var scale = targetW / bw; // mm/px

    var mode = opts.mode === 'trace' ? 'trace' : 'basic'; // 預設基本形狀乾淨畫
    if (mode === 'basic' && fg / (bw * bh) < 0.32) mode = 'trace'; // 稀疏線條圖（腳踏車）走直線/圓弧擬合描線
    if (mode === 'basic') {
      var toMmPt = function (p) {
        return [+((p[0] - minX + 0.5) * scale).toFixed(3),
                +((maxY + 0.5 - p[1]) * scale).toFixed(3)];
      };
      var basic = basicShapeEntities(data, w, h, mask, fg, detail, toMmPt, scale, aiSpec);
      return { block: { name: name, entities: basic.entities },
        insert: { type: 'insert', layer: '0', color: [0,0,0], block: name, x: 0, y: 0, scale: 1, rotation: 0 },
        stats: { mode: 'basic', shapes: basic.shapes, outline: 1,
          detail: basic.entities.length - 1, entities: basic.entities.length,
          points: basic.entities.reduce(function (n, e) { return n + (e.points ? e.points.length : 1); }, 0),
          lines: basic.shapes.line, arcs: basic.shapes.circle + basic.shapes.ellipse,
          aiAssist: !!aiSpec, widthMm: +(bw * scale).toFixed(2),
          heightMm: +(bh * scale).toFixed(2), sourceWidth: w, sourceHeight: h } };
    }
    var eps = 9 - detail * 0.08; // 細節越高，簡化越少（低細節強力簡化鋸齒）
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
      .filter(function (c) { return c.len >= 14 && c.area >= 24; })
      .sort(function (a, b2) { return b2.area - a.area; });
    if (!sil.length) throw new Error('描不出輪廓，請換一張對比清楚的圖片');

    var entities = [], totalPts = 0, lineSegs = 0, arcSegs = 0, vertSegs = 0, horizSegs = 0;
    function addContour(pts, layer, color) {
      var simp = simplifyClosed(pts, eps);
      if (simp.length < 3) return;
      var fit = fitLinesArcs(simp);
      if (fit.points.length < 3) return;
      totalPts += fit.points.length;
      fit.bulges.forEach(function (bg, bi) {
        if (bg) arcSegs++; else {
          lineSegs++;
          var a = fit.points[bi], b = fit.points[(bi + 1) % fit.points.length];
          if (Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) > 2) vertSegs++;
          if (Math.abs(a[1] - b[1]) < 0.01 && Math.abs(a[0] - b[0]) > 2) horizSegs++;
        }
      });
      entities.push({ type: 'polyline', layer: layer, color: color,
        points: toMm(fit.points), bulges: fit.bulges, closed: true });
    }
    addContour(sil[0].pts, outlineLayer, [0, 0, 0]);
    var outlineCount = entities.length;
    sil.slice(1).forEach(function (c) { addContour(c.pts, detailLayer, [90, 90, 90]); });

    // 內部細節：Sobel 邊緣（只取前景內部，避免重描外形邊界）
    var edgeThresh = 170 - detail * 1.3;
    var edge = new Uint8Array(w * h);
    for (var ey = 1; ey < h - 1; ey++) for (var ex = 1; ex < w - 1; ex++) {
      var idx = ey * w + ex;
      if (!mask[idx]) continue;
      // 四鄰居都在前景內才算內部邊緣
      if (!mask[idx - 1] || !mask[idx + 1] || !mask[idx - w] || !mask[idx + w]) continue;
      var gx = -grayClean[idx - w - 1] - 2 * grayClean[idx - 1] - grayClean[idx + w - 1]
               + grayClean[idx - w + 1] + 2 * grayClean[idx + 1] + grayClean[idx + w + 1];
      var gy = -grayClean[idx - w - 1] - 2 * grayClean[idx - w] - grayClean[idx - w + 1]
               + grayClean[idx + w - 1] + 2 * grayClean[idx + w] + grayClean[idx + w + 1];
      if (Math.hypot(gx, gy) > edgeThresh) edge[idx] = 1;
    }
    var maxDetail = Math.round(24 + detail * 1.4);
    var detailContours = traceContours(edge, w, h)
      .map(function (pts) { return { pts: pts, len: contourLength(pts) }; })
      .filter(function (c) { return c.len >= 26; })
      .sort(function (a, b3) { return b3.len - a.len; })
      .slice(0, maxDetail);
    detailContours.forEach(function (c) { addContour(c.pts, detailLayer, [90, 90, 90]); });

    var block = { name: name, entities: entities };
    var insert = { type: 'insert', layer: '0', color: [0, 0, 0], block: name, x: 0, y: 0, scale: 1, rotation: 0 };
    return {
      block: block, insert: insert,
      stats: {
        mode: 'trace', outline: outlineCount,
        detail: entities.length - outlineCount,
        entities: entities.length,
        points: totalPts, lines: lineSegs, arcs: arcSegs, vertical: vertSegs, horizontal: horizSegs,
        aiAssist: !!aiSpec,
        widthMm: +(bw * scale).toFixed(2),
        heightMm: +(bh * scale).toFixed(2),
        sourceWidth: w, sourceHeight: h
      }
    };
  }

  /* 自帶 DXF 寫入（不依賴 PDF 轉 CAD 的 dxf-core，該功能取消也不受影響）：
     HEADER(mm)＋圖層表＋BLOCK 定義（LWPOLYLINE）＋模型空間 INSERT。 */
  function blockToDxf(block) {
    var handle = 0x10;
    function H() { return (handle++).toString(16).toUpperCase(); }
    var out = [];
    function pair(c, v) { out.push(String(c), String(v)); }
    function section(name) { pair(0, 'SECTION'); pair(2, name); }
    function endsec() { pair(0, 'ENDSEC'); }
    section('HEADER');
    pair(9, '$ACADVER'); pair(1, 'AC1021');
    pair(9, '$INSUNITS'); pair(70, 4); // 4 = mm
    pair(9, '$MEASUREMENT'); pair(70, 1);
    endsec();
    var layerSet = [['0', 7]];
    block.entities.forEach(function (e) {
      if (!layerSet.some(function (L) { return L[0] === e.layer; }))
        layerSet.push([e.layer, /DETAIL|PART/.test(e.layer) ? 8 : /PIPE/.test(e.layer) ? 5 : /ROUND/.test(e.layer) ? 1 : 7]);
    });
    section('TABLES');
    pair(0, 'TABLE'); pair(2, 'LAYER'); pair(5, H()); pair(330, 0);
    pair(100, 'AcDbSymbolTable'); pair(70, layerSet.length);
    layerSet.forEach(function (L) {
      pair(0, 'LAYER'); pair(5, H()); pair(330, 0);
      pair(100, 'AcDbSymbolTableRecord'); pair(100, 'AcDbLayerTableRecord');
      pair(2, L[0]); pair(70, 0); pair(62, L[1]); pair(6, 'Continuous');
    });
    pair(0, 'ENDTAB');
    endsec();
    section('BLOCKS');
    // *Model_Space / *Paper_Space 空定義（CAD 相容慣例）
    ['*Model_Space', '*Paper_Space'].forEach(function (n) {
      pair(0, 'BLOCK'); pair(5, H()); pair(330, 0);
      pair(100, 'AcDbEntity'); pair(8, '0'); pair(100, 'AcDbBlockBegin');
      pair(2, n); pair(70, 0); pair(10, 0); pair(20, 0); pair(30, 0); pair(3, n); pair(1, '');
      pair(0, 'ENDBLK'); pair(5, H()); pair(330, 0);
      pair(100, 'AcDbEntity'); pair(8, '0'); pair(100, 'AcDbBlockEnd');
    });
    pair(0, 'BLOCK'); pair(5, H()); pair(330, 0);
    pair(100, 'AcDbEntity'); pair(8, '0'); pair(100, 'AcDbBlockBegin');
    pair(2, block.name); pair(70, 0);
    pair(10, 0); pair(20, 0); pair(30, 0); // 圖塊原點＝左下角
    pair(3, block.name); pair(1, '');
    block.entities.forEach(function (e) {
      if (e.type === 'circle') {
        pair(0, 'CIRCLE'); pair(5, H()); pair(330, 0);
        pair(100, 'AcDbEntity'); pair(8, e.layer); pair(100, 'AcDbCircle');
        pair(10, e.cx); pair(20, e.cy); pair(30, 0); pair(40, e.r); return;
      }
      if (e.type === 'ellipse') {
        var major = Math.max(e.rx, e.ry), minor = Math.min(e.rx, e.ry);
        pair(0, 'ELLIPSE'); pair(5, H()); pair(330, 0);
        pair(100, 'AcDbEntity'); pair(8, e.layer); pair(100, 'AcDbEllipse');
        pair(10, e.cx); pair(20, e.cy); pair(30, 0);
        pair(11, e.rx >= e.ry ? major : 0); pair(21, e.rx >= e.ry ? 0 : major); pair(31, 0);
        pair(40, +(minor / major).toFixed(6)); pair(41, 0); pair(42, 6.283185307179586); return;
      }
      if (e.type === 'line') {
        pair(0, 'LINE'); pair(5, H()); pair(330, 0);
        pair(100, 'AcDbEntity'); pair(8, e.layer); pair(100, 'AcDbLine');
        pair(10, e.points[0][0]); pair(20, e.points[0][1]); pair(30, 0);
        pair(11, e.points[1][0]); pair(21, e.points[1][1]); pair(31, 0); return;
      }
      pair(0, 'LWPOLYLINE'); pair(5, H()); pair(330, 0);
      pair(100, 'AcDbEntity'); pair(8, e.layer);
      pair(100, 'AcDbPolyline'); pair(90, e.points.length); pair(70, e.closed ? 1 : 0);
      e.points.forEach(function (pt, pi) {
        pair(10, pt[0]); pair(20, pt[1]);
        if (e.bulges && e.bulges[pi]) pair(42, e.bulges[pi]); // 圓弧段
      });
    });
    pair(0, 'ENDBLK'); pair(5, H()); pair(330, 0);
    pair(100, 'AcDbEntity'); pair(8, '0'); pair(100, 'AcDbBlockEnd');
    endsec();
    section('ENTITIES');
    pair(0, 'INSERT'); pair(5, H()); pair(330, 0);
    pair(100, 'AcDbEntity'); pair(8, '0'); pair(100, 'AcDbBlockReference');
    pair(2, block.name);
    pair(10, 0); pair(20, 0); pair(30, 0);
    pair(41, 1); pair(42, 1); pair(43, 1); pair(50, 0);
    endsec();
    pair(0, 'EOF');
    return out.join('\n') + '\n';
  }


  /* AutoCAD script (.scr)：輸入 SCRIPT 選此檔即以基本形狀畫出（單位 mm） */
  function blockToScript(block) {
    var colors = { 'BLOCK-BODY': 8, 'BLOCK-PART': 8, 'BLOCK-PIPE': 5, 'BLOCK-ROUND': 1,
      'BLOCK-OUTLINE': 7, 'BLOCK-DETAIL': 8 };
    var layers = [];
    block.entities.forEach(function (e) { if (layers.indexOf(e.layer) < 0) layers.push(e.layer); });
    var out = ['; PWD-Editor basic-shape AutoCAD script (mm)', '-UNITS', '2', '4', '1', '4', '0', 'N'];
    layers.forEach(function (L) {
      out.push('-LAYER', 'M', L, 'C', String(colors[L] || 7), '', '');
    });
    function pt(p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }
    block.entities.forEach(function (e) {
      out.push('-LAYER', 'S', e.layer, '');
      if (e.type === 'circle') out.push('CIRCLE', pt([e.cx, e.cy]), e.r.toFixed(1));
      else if (e.type === 'ellipse') {
        var horiz = e.rx >= e.ry;
        out.push('ELLIPSE', pt([e.cx, e.cy]),
          pt(horiz ? [e.cx + e.rx, e.cy] : [e.cx, e.cy + e.ry]),
          (horiz ? e.ry : e.rx).toFixed(1));
      } else if (e.type === 'line') out.push('LINE', pt(e.points[0]), pt(e.points[1]), '');
      else {
        out.push('PLINE');
        e.points.forEach(function (p) { out.push(pt(p)); });
        out.push(e.closed ? 'C' : '');
      }
    });
    out.push('-LAYER', 'S', '0', '', 'ZOOM', 'E', '');
    return out.join('\n') + '\n';
  }

  // 產出含圖塊定義＋插入的 DXF 文字（單位 mm）
  // 相容舊呼叫 imageToBlockDxf(DxfCore, img, opts) 與新呼叫 imageToBlockDxf(img, opts)
  function imageToBlockDxf(a, b, c) {
    var img = (b && b.data) ? b : a;
    var opts = (b && b.data) ? c : b;
    var r = traceImageToBlock(img, opts);
    return { dxf: blockToDxf(r.block), script: blockToScript(r.block), block: r.block, insert: r.insert, stats: r.stats };
  }

  /* PDF 頁轉圖塊：向量/OCG 頁照圖層精準保留（entities 已含 layer），
     掃描/圖片頁（image 像素）走同一描圖管線。程式轉檔為主，AI 只輔助規格。 */
  function tracePdfPageToBlock(page, opts) {
    opts = opts || {};
    if (page && page.vectorEntities && page.vectorEntities.length) {
      var name = String(opts.name || 'PDF_BLOCK').toUpperCase()
        .replace(/[^A-Z0-9_]/g, '_') || 'PDF_BLOCK';
      var ents = page.vectorEntities.map(function (e) {
        return { type: 'polyline', layer: e.layer || '0', color: e.color || [0,0,0],
          points: e.points, bulges: e.bulges || e.points.map(function(){return 0;}),
          closed: e.closed !== false };
      });
      return { block: { name: name, entities: ents },
        stats: { entities: ents.length, outline: ents.length, detail: 0,
          source: 'pdf-vector-ocg', aiAssist: !!opts.aiSpec } };
    }
    if (page && page.image) {
      var r = traceImageToBlock(page.image, opts);
      r.stats.source = 'pdf-raster-trace';
      return r;
    }
    throw new Error('PDF 頁面沒有向量圖層也沒有圖片可描');
  }

  var api = { traceImageToBlock: traceImageToBlock, imageToBlockDxf: imageToBlockDxf,
    traceContours: traceContours, simplifyClosed: simplifyClosed, blockToDxf: blockToDxf,
    fitLinesArcs: fitLinesArcs, snapHV: snapHV, tracePdfPageToBlock: tracePdfPageToBlock, blockToScript: blockToScript, basicShapeEntities: basicShapeEntities,
    buildAiAssistPrompt: buildAiAssistPrompt, parseAiAssistSpec: parseAiAssistSpec,
    AI_SPEC_SCHEMA: AI_SPEC_SCHEMA };
  global.ImageCadCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
