/* 遮蔽（redaction）核心（#124）：遮蔽框是排除區，不是黑貼紙。
   凡是與遮蔽框重疊的註解／OCR 字詞，一律整顆移除，不可保留在
   圖片頁上方或匯出內容裡，否則黑框下原文仍可選取、複製、搜尋，
   註解清單與屬性面板也會顯示原文（v12.10.49 實機外洩真因之一：
   套用遮蔽光柵化後 keepAnns 原封保留文字區塊註解）。
   renderer 與 Node（export-core）共用；座標一律 PDF 原生座標
   （原點左下、pt、未旋轉頁面空間），rect 為 {x,y,w,h} 左下角。 */
(function (global) {
  'use strict';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  /* 註解的 PDF 座標外框。涵蓋 rects（螢光/底線）、points
     （線條/箭頭/多邊形/自由螢光/測量）、text/typewriter 的
     yTop、callout 的引線點＋文字框、attachment 的固定圖示，
     以及一般 x/y/w/h（文字區塊、覆蓋、圖章、表格、表單欄位、
     連結、圖片等）。取不到座標回 null，呼叫端 fail-closed。 */
  function annRect(a) {
    if (!a) return null;
    var xs = [], ys = [];
    if (Array.isArray(a.rects) && a.rects.length) {
      a.rects.forEach(function (r) {
        if (r && isNum(r.x) && isNum(r.y)) {
          xs.push(r.x, r.x + (r.w || 0)); ys.push(r.y, r.y + (r.h || 0));
        }
      });
    }
    if (Array.isArray(a.points) && a.points.length) {
      a.points.forEach(function (p) {
        if (Array.isArray(p) && isNum(p[0]) && isNum(p[1])) {
          xs.push(p[0]); ys.push(p[1]);
        }
      });
    }
    if (isNum(a.x) && (isNum(a.y) || isNum(a.yTop))) {
      var w = isNum(a.w) ? a.w : (a.type === 'attachment' ? 22 : 50);
      var h, y0;
      if (a.type === 'text' || a.type === 'typewriter') {
        var lines = String(a.text || '').split('\n').length;
        h = lines * (a.size || 16) * (a.lineSpacing || 1.35);
        y0 = (isNum(a.yTop) ? a.yTop : a.y + h) - h;
        if (!isNum(a.w)) w = 300;
      } else {
        h = isNum(a.h) ? a.h : (a.type === 'attachment' ? 22 : 30);
        y0 = isNum(a.y) ? a.y : a.yTop - h;
      }
      xs.push(a.x, a.x + w); ys.push(y0, y0 + h);
      /* 文字區塊被拖移後原文在 eraseRect，遮蓋矩形也算外框 */
      if (a.eraseRect && isNum(a.eraseRect.x)) {
        xs.push(a.eraseRect.x, a.eraseRect.x + (a.eraseRect.w || 0));
        ys.push(a.eraseRect.y, a.eraseRect.y + (a.eraseRect.h || 0));
      }
      (a.coverRects || []).forEach(function (r) {
        if (r && isNum(r.x)) {
          xs.push(r.x, r.x + (r.w || 0)); ys.push(r.y, r.y + (r.h || 0));
        }
      });
    }
    if (!xs.length || !ys.length) return null;
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var yMin = Math.min.apply(null, ys), yMax = Math.max.apply(null, ys);
    return { x: x0, y: yMin, w: x1 - x0, h: yMax - yMin };
  }

  function intersects(a, b, pad) {
    if (!a || !b) return false;
    var p = pad || 0;
    return a.x - p < b.x + b.w && b.x - p < a.x + a.w &&
      a.y - p < b.y + b.h && b.y - p < a.y + a.h;
  }

  function redactRectsOf(anns) {
    return (anns || []).filter(function (a) { return a && a.type === 'redact'; })
      .map(function (a) { return { x: a.x, y: a.y, w: a.w, h: a.h }; })
      .filter(function (r) {
        return isNum(r.x) && isNum(r.y) && r.w > 0 && r.h > 0;
      });
  }

  /* 移除與任一遮蔽框重疊的非遮蔽註解（整顆移除，含部分重疊：
     表格/圖章/文字區塊只遮一半時，留下的另一半仍含原文）。
     外框取不到的註解在有遮蔽框時一併移除（fail-closed）。
     回傳 { kept, removed }，不改原陣列。 */
  function scrubAnns(anns, rects) {
    var list = anns || [];
    if (!rects || !rects.length) return { kept: list.slice(), removed: [] };
    var kept = [], removed = [];
    list.forEach(function (a) {
      if (a && a.type === 'redact') { kept.push(a); return; }
      var r = annRect(a);
      var hit = !r || rects.some(function (rr) { return intersects(r, rr); });
      if (hit) removed.push(a); else kept.push(a);
    });
    return { kept: kept, removed: removed };
  }

  /* OCR 隱形文字層字詞 {x,y,w,h} 同理清除。 */
  function scrubWords(words, rects) {
    var list = words || [];
    if (!rects || !rects.length) return { kept: list.slice(), removed: [] };
    var kept = [], removed = [];
    list.forEach(function (w) {
      var r = w && isNum(w.x) && isNum(w.y)
        ? { x: w.x, y: w.y, w: w.w || 0, h: w.h || 0 } : null;
      var hit = !r || rects.some(function (rr) { return intersects(r, rr); });
      if (hit) removed.push(w); else kept.push(w);
    });
    return { kept: kept, removed: removed };
  }

  /* PDF 座標矩形 → 檢視（canvas）座標矩形，供套用遮蔽光柵化時
     在旋轉／裁切頁把黑框畫對位置。vs 為 pageViewSize 結果：
     baseW/baseH 未旋轉尺寸、ox/oy 原點偏移、rot 檢視旋轉。
     換算與 renderer pdfToView 一致（不含 scale，呼叫端自行乘）。 */
  function pdfRectToViewRect(rect, vs) {
    var w = vs.baseW, h = vs.baseH, rot = vs.rot || 0;
    var ox = vs.ox || 0, oy = vs.oy || 0;
    function pt(x, y) {
      x -= ox; y -= oy;
      if (rot === 90) return [y, x];
      if (rot === 180) return [w - x, y];
      if (rot === 270) return [h - y, w - x];
      return [x, h - y];
    }
    var pts = [pt(rect.x, rect.y), pt(rect.x + rect.w, rect.y),
      pt(rect.x, rect.y + rect.h), pt(rect.x + rect.w, rect.y + rect.h)];
    var xs = pts.map(function (p) { return p[0]; });
    var ys = pts.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys);
    return { x: x0, y: y0,
      w: Math.max.apply(null, xs) - x0, h: Math.max.apply(null, ys) - y0 };
  }

  var api = { annRect: annRect, intersects: intersects,
    redactRectsOf: redactRectsOf, scrubAnns: scrubAnns,
    scrubWords: scrubWords, pdfRectToViewRect: pdfRectToViewRect };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.RedactCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
