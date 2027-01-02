/* 繁中 PDF 編輯器 v2 - 匯出核心（瀏覽器與 Node 共用）
   座標：一律 PDF 原生座標（原點左下、pt、未旋轉頁面空間）。
   rect 類註解 {x,y,w,h} 左下角；text 類 {x,yTop}。 */
(function (global) {
  'use strict';
  var Engine = global.Engine ||
    (typeof require !== 'undefined' ? require('./engine.js') : null);
  var ContentRewrite = Engine ? { rewriteContent: Engine.rewriteContent,
    parseOps: Engine.parseContentOps, opText: Engine.opText } : null;
  var BarcodeCore = Engine ? { encode: Engine.encodeBarcode } : null;
  var V8Core = global.V8Core ||
    (typeof require !== 'undefined' ? require('./v8-core.js') : null);
  var V9Core = global.V9Core ||
    (typeof require !== 'undefined' ? require('./v9-core.js') : null);
  /* #124 遮蔽排除區：瀏覽器載入順序在 export-core 之前
     （index.html），Node 直接 require。取不到時遮蔽匯出
     fail-closed 拋錯，不可退回只畫黑框。 */
  function redactCore() {
    return global.RedactCore ||
      (typeof require !== 'undefined' ? require('./redact-core.js') : null);
  }
  function redactHiddenCore() {
    return global.RedactHiddenCore ||
      (typeof require !== 'undefined' ? require('./redact-hidden-core.js') : null);
  }
  function hfCore() {
    return global.HeaderFooterCore ||
      (typeof require !== 'undefined' ? require('./header-footer-core.js') : null);
  }
  function tableCore() {
    return global.TableCore ||
      (typeof require !== 'undefined' ? require('./table-core.js') : null);
  }
  /* image-core 在瀏覽器載入順序可能晚於本檔，呼叫時才取 */
  function imageCore() {
    return global.ImageCore ||
      (typeof require !== 'undefined' ? require('./image-core.js') : null);
  }
  function isUneditedImageEdit(ann) {
    var ic = imageCore();
    return !!(ic && ic.isUneditedImageEdit && ic.isUneditedImageEdit(ann));
  }
  /* #472 圖章物件往返：圖章畫進頁面內容（文字＋向量邊框）後，
     重開只剩一般文字/線條，選取/編輯註解/右鍵都找不到物件、
     刪除走向量路徑刪 0 個。比照 #435 表格，圖章資料另存
     PieceInfo，重開還原成 stamp 註解整顆選取/移動/刪除；
     未修改不重畫（來源內容已有），已修改/刪除真擦舊文字與邊框。 */
  var STAMP_FIELDS = ['text', 'dataUrl', 'x', 'y', 'w', 'h', 'size',
    'color', 'bg', 'borderColor', 'borderStyle', 'shape', 'lineWidth',
    'opacity', 'bold', 'italic', 'fontFamily', 'textColor', 'blendMode',
    'stampId', 'rotation'];
  function serializeStamp(ann) {
    var out = { type: 'stamp' };
    STAMP_FIELDS.forEach(function (k) {
      if (ann && ann[k] !== undefined) out[k] = ann[k];
    });
    return out;
  }
  function stampDataEquals(ann, data) {
    if (!ann || !data) return false;
    return JSON.stringify(serializeStamp(ann)) ===
      JSON.stringify(serializeStamp(data));
  }
  function validStampData(a) {
    if (!a || a.type !== 'stamp') return false;
    if (![a.x, a.y, a.w, a.h].every(function (v) {
      return typeof v === 'number' && isFinite(v);
    })) return false;
    if (!(a.w > 0 && a.h > 0 && a.w < 10000 && a.h < 10000)) return false;
    if (a.text != null && typeof a.text !== 'string') return false;
    if (a.dataUrl != null &&
        !/^data:image\/(png|jpe?g);base64,/.test(String(a.dataUrl)))
      return false;
    return !!(a.text || a.dataUrl);
  }

  function hexToRgb(PDFLib, hex) {
    if (!/^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(hex || ''))) return PDFLib.rgb(1, 1, 1);
    var h = String(hex || '#000000').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(h, 16);
    return PDFLib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  }
  function dataUrlToBytes(dataUrl) {
    var b64 = String(dataUrl).split(',')[1] || '';
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function wrapLines(font, text, size, maxWidth) {
    var lines = [];
    String(text || '').split('\n').forEach(function (para) {
      if (!para) { lines.push(''); return; }
      var tokens = para.match(/[\p{L}\p{N}][\p{L}\p{N}._%+\/-]*|\s+|./gu) || [];
      var line = '';
      var push = function () { lines.push(line.replace(/\s+$/, '')); line = ''; };
      tokens.forEach(function (tok) {
        if (/^\s+$/.test(tok)) {
          if (line && font.widthOfTextAtSize(line + ' ', size) <= maxWidth) line += ' ';
          return;
        }
        if (font.widthOfTextAtSize(line + tok, size) <= maxWidth) line += tok;
        else if (!line) {
          for (var i = 0; i < tok.length; i++) {
            if (font.widthOfTextAtSize(line + tok[i], size) > maxWidth && line) push();
            line += tok[i];
          }
        } else { push(); line = tok; }
      });
      if (line || !lines.length) lines.push(line.replace(/\s+$/, ''));
    });
    return lines;
  }
  /* rich text: {bold, align, lineSpacing, bg, borderColor} */
  function sanitizeText(text) {
    // 缺字字元（emoji/RTL/控制字元）以 □ 呈現，避免靜默變成 NUL 豆腐字
    return String(text || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/g, '□')
      .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '□')
      .replace(/[\uD800-\uDFFF]/g, '□');
  }
  function drawTextBlock(page, font, PDFLib, text, x, yTop, size, colorHex, maxWidth, rich) {
    rich = rich || {};
    text = sanitizeText(text);
    size = Math.max(6, Math.min(200, size || 14));
    var lines = maxWidth ? wrapLines(font, text, size, maxWidth) : String(text || '').split('\n');
    var lh = size * (rich.lineSpacing || 1.35);
    // 溢出頁面底部：先縮字，仍放不下則截斷並加提示，避免內容靜默消失
    var avail = yTop - 30;
    while (lines.length * lh > avail && size > 7) {
      size = Math.max(7, size * 0.85);
      lh = size * (rich.lineSpacing || 1.35);
      lines = maxWidth ? wrapLines(font, text, size, maxWidth) : lines;
    }
    if (lines.length * lh > avail && avail > 0) {
      var maxLines = Math.max(1, Math.floor(avail / lh));
      if (lines.length > maxLines) {
        lines = lines.slice(0, maxLines);
        lines[maxLines - 1] = lines[maxLines - 1].slice(0, 40) + '…（內容過長已截斷）';
      }
    }
    // 打字機無固定寬度也要畫背景/邊框：以最長行寬為準；透明背景不畫
    var bgW = maxWidth || Math.max.apply(null, [0].concat(lines.map(function (ln) {
      return font.widthOfTextAtSize(ln, size); })));
    if (rich.bg && rich.bg !== 'transparent' && bgW) {
      page.drawRectangle({ x: x - 3, y: yTop - lines.length * lh - 3, width: bgW + 6, height: lines.length * lh + 6, color: hexToRgb(PDFLib, rich.bg), opacity: rich.opacity == null ? 1 : rich.opacity });
    }
    if (rich.borderColor && bgW) {
      page.drawRectangle({ x: x - 3, y: yTop - lines.length * lh - 3, width: bgW + 6, height: lines.length * lh + 6, borderColor: hexToRgb(PDFLib, rich.borderColor), borderWidth: rich.borderWidth || 1, opacity: 0, borderOpacity: 1 });
    }
    /* 斜向標籤譯文沿原文角度（與畫面一致）：以區塊中心為軸旋轉每行起點 */
    var rotDeg = (rich.rotation && Math.abs(rich.rotation) > 3 && maxWidth)
      ? rich.rotation : 0;
    var rotPt = function (px, py) {
      if (!rotDeg) return [px, py];
      var cx = x + maxWidth / 2, cy = yTop - lines.length * lh / 2;
      var r = rotDeg * Math.PI / 180, dx = px - cx, dy = py - cy;
      return [cx + dx * Math.cos(r) - dy * Math.sin(r),
        cy + dx * Math.sin(r) + dy * Math.cos(r)];
    };
    lines.forEach(function (line, i) {
      if (!line) return;
      var lx = x;
      if (maxWidth && rich.align === 'center') lx = x + Math.max(0, (maxWidth - font.widthOfTextAtSize(line, size)) / 2);
      if (maxWidth && rich.align === 'right') lx = x + Math.max(0, maxWidth - font.widthOfTextAtSize(line, size));
      var rp = rotPt(lx, yTop - size - i * lh);
      var o = { x: rp[0], y: rp[1], size: size, font: font, color: hexToRgb(PDFLib, colorHex), opacity: rich.opacity == null ? 1 : rich.opacity };
      if (rotDeg && PDFLib.degrees) o.rotate = PDFLib.degrees(rotDeg);
      /* #151：斜體以 12° 剪切矩陣模擬，套在中文上字形明顯歪斜
         （畫面 canvas 對中文不合成斜體、存檔重開才歪）。中文不剪切，
         保持字形正常；拉丁文字維持斜體剪切。 */
      if (rich.italic && !/[\u3400-\u9fff\uf900-\ufaff]/.test(line))
        o.xSkew = PDFLib.degrees ? PDFLib.degrees(12) : 12;
      if (rich.bold) { o.borderWidth = Math.max(0.4, size * 0.045); o.borderColor = o.color; o.borderOpacity = o.opacity; }
      page.drawText(line, o);
      if (rich.underline) {
        var uw = font.widthOfTextAtSize(line, size);
        var u1 = rotPt(lx, yTop - size - i * lh - size * 0.12);
        var u2 = rotPt(lx + uw, yTop - size - i * lh - size * 0.12);
        page.drawLine({ start: { x: u1[0], y: u1[1] }, end: { x: u2[0], y: u2[1] },
          thickness: Math.max(0.6, size * 0.06), color: hexToRgb(PDFLib, colorHex) });
      }
    });
    return lines.length * lh;
  }
  function borderHex(ann) { return /^#[0-9a-f]{6}$/i.test(ann.borderColor || '') ? ann.borderColor : null; }
  function rectsOf(ann) { return ann.rects && ann.rects.length ? ann.rects : [{ x: ann.x, y: ann.y, w: ann.w, h: ann.h }]; }


  function windowCalloutCore() {
    return (typeof window !== 'undefined' && window.CalloutCore) ||
      (typeof globalThis !== 'undefined' && globalThis.CalloutCore) ||
      (typeof require !== 'undefined' ? require('./callout-core.js') : null);
  }
  /* #489 線身回縮量（與畫面共用 callout-core 幾何） */
  function shaftTrim(style, lw, head) {
    var CC = windowCalloutCore();
    return CC && CC.arrowShaftTrim ? CC.arrowShaftTrim(style, lw, head) : 0;
  }
  /* #489 描邊尖角圓角接合：miter 尖角會往箭頭尖端外伸出。
     drawSvgPath 無 lineJoin 選項，用圖形狀態運算子包住。 */
  function drawRoundJoin(page, PDFLib, fn) {
    if (page.pushOperators && PDFLib.pushGraphicsState &&
        PDFLib.setLineJoin && PDFLib.LineJoinStyle) {
      page.pushOperators(PDFLib.pushGraphicsState(),
        PDFLib.setLineJoin(PDFLib.LineJoinStyle.Round));
      try { fn(); } finally {
        page.pushOperators(PDFLib.popGraphicsState());
      }
    } else fn();
  }
  /* #94 圓點/菱形箭頭頭（匯出，與畫面同一幾何） */
  function drawDotDiamond(page, PDFLib, tip, ang, head, style, color, op, ann, lw) {
    /* #489 菱形半寬只有 0.75r，粗線+小箭頭時比線身窄：r 至少 0.8 倍線寬 */
    var r = Math.max(3, head * 0.42, style === 'diamond' ? lw * 0.8 : 0);
    var cx = tip[0] - Math.cos(ang) * r, cy = tip[1] - Math.sin(ang) * r;
    if (style === 'dot') {
      page.drawEllipse({ x: cx, y: cy, xScale: r, yScale: r,
        color: color, opacity: op });
      return;
    }
    var ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux;
    /* #489 描邊(borderWidth=lw*0.6)圓角半徑 0.3lw：尖端頂點內縮 0.3lw */
    var vt = [tip[0] - ux * lw * 0.3, tip[1] - uy * lw * 0.3];
    var pts = [vt, [cx + nx * r * 0.75, cy + ny * r * 0.75],
      [tip[0] - ux * head, tip[1] - uy * head],
      [cx - nx * r * 0.75, cy - ny * r * 0.75]];
    if (page.drawSvgPath) {
      var path = pts.map(function (q, i) {
        return (i ? 'L' : 'M') + q[0] + ' ' + (-q[1]);
      }).join(' ') + ' Z';
      drawRoundJoin(page, PDFLib, function () {
        page.drawSvgPath(path, { x: 0, y: 0, color: color, opacity: op,
          borderColor: color, borderWidth: lw * 0.6, borderOpacity: op });
      });
    }
  }
  /* #94 標註引線箭頭頭：樣式/大小與畫面一致 */
  function drawCalloutHead(page, PDFLib, tip, ang, style, head, color, op, ann, lw) {
    if (style === 'none') return;
    if (style === 'dot' || style === 'diamond') {
      drawDotDiamond(page, PDFLib, tip, ang, head, style, color, op, ann, lw);
      return;
    }
    var q1 = [tip[0] - head * Math.cos(ang - Math.PI / 6),
              tip[1] - head * Math.sin(ang - Math.PI / 6)];
    var q2 = [tip[0] - head * Math.cos(ang + Math.PI / 6),
              tip[1] - head * Math.sin(ang + Math.PI / 6)];
    /* #489 開放箭頭改單一路徑描邊圓角接合，頂點內縮半線寬，
       描邊外緣剛好到尖端（兩段 drawLine 平端點端角會凸出） */
    var vt = (style === 'open' || style === 'hollow')
      ? [tip[0] - Math.cos(ang) * lw / 2, tip[1] - Math.sin(ang) * lw / 2] : tip;
    if (style === 'open') {
      if (page.drawSvgPath) drawRoundJoin(page, PDFLib, function () {
        page.drawSvgPath('M' + q1[0] + ' ' + (-q1[1]) + ' L' + vt[0] + ' ' + (-vt[1]) +
          ' L' + q2[0] + ' ' + (-q2[1]),
          { x: 0, y: 0, borderColor: color, borderWidth: lw, borderOpacity: op, opacity: 0 });
      });
      return;
    }
    if (page.drawSvgPath) {
      var hp = 'M' + vt[0] + ' ' + (-vt[1]) + ' L' + q1[0] + ' ' + (-q1[1]) +
        ' L' + q2[0] + ' ' + (-q2[1]) + ' Z';
      if (style === 'hollow') {
        drawRoundJoin(page, PDFLib, function () {
          page.drawSvgPath(hp, { x: 0, y: 0, borderColor: color,
            borderWidth: lw, borderOpacity: op, opacity: 0 });
        });
      } else {
        page.drawSvgPath(hp, { x: 0, y: 0, color: color, opacity: op });
      }
    }
  }
  /* #408 遮原文顏色：取樣的原底色優先，其次舊資料的實心 bg；
     都沒有就不畫色塊（不預設白色），譯文底色透明、字色為原文字顏色。 */
  function coverColorOf(ann) {
    if (/^#[0-9a-f]{6}$/i.test(ann.coverColor || '')) return ann.coverColor;
    if (ann.bg && ann.bg !== 'transparent') return ann.bg;
    return null;
  }
  function drawCoverPolys(page, PDFLib, ann) {
    if (!ann.coverPolys || !ann.coverPolys.length ||
        Math.abs(ann.origAngle || 0) <= 3 || !page.drawSvgPath) return false;
    var coverCol = coverColorOf(ann);
    if (!coverCol) return false;
    var col = hexToRgb(PDFLib, coverCol);
    ann.coverPolys.forEach(function (poly) {
      var path = poly.map(function (q, i) {
        return (i ? 'L' : 'M') + q[0] + ' ' + (-q[1]);
      }).join(' ') + ' Z';
      page.drawSvgPath(path, { x: 0, y: 0, color: col, opacity: 1 });
    });
    return true;
  }
  async function drawAnnotation(doc, page, ann, ctx) {
    var gsName = null;
    if (V9Core && ann.blendMode && ann.blendMode !== 'Normal') {
      try {
        gsName = V9Core.applyBlendMode(doc, page, ctx.PDFLib, ann.blendMode,
          ann.opacity == null ? 1 : ann.opacity);
        if (gsName) page.pushOperators(ctx.PDFLib.pushGraphicsState(),
          ctx.PDFLib.setGraphicsState(gsName));
      } catch (e) { gsName = null; if (ctx.onWarning) ctx.onWarning('混色模式寫入失敗：' + e.message); }
    }
    try { await drawAnnotationInner(doc, page, ann, ctx); }
    finally {
      if (gsName) { try { page.pushOperators(ctx.PDFLib.popGraphicsState()); } catch (e) { /* */ } }
    }
  }
  async function drawAnnotationInner(doc, page, ann, ctx) {
    var PDFLib = ctx.PDFLib, font = ctx.font;
    var color = hexToRgb(PDFLib, ann.color || '#d32f2f');
    var lw = ann.lineWidth || 2;
    var op = ann.opacity == null ? 1 : ann.opacity;
    // #92 虛線：pdf-lib 無 dash 參數，分段繪製（畫面 setLineDash 一致）
    var segLine = function (x1, y1, x2, y2) {
      if (!ann.dashed) {
        page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 },
          thickness: lw, color: color, opacity: op });
        return;
      }
      var len = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.floor(len / 9));
      for (var d = 0; d < n; d += 2)
        page.drawLine({ start: { x: x1 + (x2 - x1) * d / n, y: y1 + (y2 - y1) * d / n },
          end: { x: x1 + (x2 - x1) * Math.min(d + 1, n) / n, y: y1 + (y2 - y1) * Math.min(d + 1, n) / n },
          thickness: lw, color: color, opacity: op });
    };
    switch (ann.type) {
      case 'text': case 'typewriter':
        drawTextBlock(page, font, PDFLib, ann.text, ann.x, ann.yTop, ann.size || 16, ann.color || '#000000',
          ann.type === 'typewriter' ? 0 : (ann.w || 0),
          { bold: ann.bold, italic: ann.italic, underline: ann.underline, align: ann.align, lineSpacing: ann.lineSpacing || ann.lineHeight, bg: ann.bg, borderColor: ann.borderColor, borderWidth: ann.lineWidth, opacity: op });
        break;
      case 'cover':
        if (ann._eraseRestored && ctx.erased) {
          /* #472 刪還原圖章/表格：舊文字與邊框已真移除，
             不再貼白塊，原底色與底下內容保留。真刪不到
             （圖片圖章/表單物件內）才落到下方白底遮蓋。 */
        } else if (ann.preserveBackground && ctx.erased) {
          // 底色保留：真刪除後不畫底，原底色/分隔線/圖片保留
          if (borderHex(ann)) page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h,
            borderColor: hexToRgb(PDFLib, ann.borderColor), borderWidth: ann.lineWidth || 1, opacity: 0, borderOpacity: op });
        } else if (ann.preserveBackground && ann.coverRects && ann.coverRects.length) {
          var coverCol2 = coverColorOf(ann);
          if (coverCol2) ann.coverRects.forEach(function (r) {
            page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h,
              color: hexToRgb(PDFLib, coverCol2) });
          });
          if (borderHex(ann)) page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h,
            borderColor: hexToRgb(PDFLib, ann.borderColor), borderWidth: ann.lineWidth || 1, opacity: 0, borderOpacity: op });
        }
        // 透明背景：真刪除成功不畫底；刪不掉才白底遮舊字，避免新舊疊字
        else if (ann.bg !== 'transparent' || !ctx.erased) page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h, color: hexToRgb(PDFLib, ann.bg === 'transparent' ? '#ffffff' : (ann.bg || '#ffffff')),
          borderColor: borderHex(ann) ? hexToRgb(PDFLib, ann.borderColor) : undefined, borderWidth: borderHex(ann) ? (ann.lineWidth || 1) : 0, opacity: op, borderOpacity: op });
        else if (borderHex(ann)) page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h,
          borderColor: hexToRgb(PDFLib, ann.borderColor), borderWidth: ann.lineWidth || 1, opacity: 0, borderOpacity: op });
        drawTextBlock(page, font, PDFLib, ann.text, ann.x + 2, ann.y + ann.h - 2, ann.size || 14, ann.color || '#000000', ann.w - 4,
          { bold: ann.bold, italic: ann.italic, align: ann.align, lineSpacing: ann.lineSpacing || ann.lineHeight, opacity: op });
        break;
      case 'textblock': {
        // 原地編輯區塊：先遮蓋原文，再以區塊寬度換行寫回。
        // 區塊被拖移時原文在 eraseRect 處，也要遮（#53）
        if (ann.cover !== false && ann.bg === 'transparent' && !ctx.erased && ann.eraseRect) {
          // #408 透明底、舊字刪不掉：只以原底色緊貼遮原文處，
          // 不貼白塊；取不到原底色就不畫（不預設白色）
          var coverCol3 = coverColorOf(ann);
          if (coverCol3 && !drawCoverPolys(page, PDFLib, ann))
          (ann.coverRects && ann.coverRects.length ? ann.coverRects : [ann.eraseRect])
            .forEach(function (r) {
              page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h,
                color: hexToRgb(PDFLib, coverCol3) });
            });
          if (borderHex(ann)) page.drawRectangle({ x: ann.x - 2, y: ann.y - 2, width: ann.w + 4, height: ann.h + 6,
            borderColor: hexToRgb(PDFLib, ann.borderColor), borderWidth: ann.lineWidth || 1, opacity: 0, borderOpacity: op });
        } else if (ann.preserveBackground && ctx.erased) {
          // 翻譯取代底色保留：舊字真刪除後不畫任何底色矩形，
          // 原警告框底色/表格底色與框線原樣保留（只畫使用者邊框若有）
          if (borderHex(ann)) page.drawRectangle({ x: ann.x - 2, y: ann.y - 2, width: ann.w + 4, height: ann.h + 6,
            borderColor: hexToRgb(PDFLib, ann.borderColor), borderWidth: ann.lineWidth || 1, opacity: 0, borderOpacity: op });
        } else if (ann.preserveBackground && !ctx.erased && ann.eraseRect) {
          // #408 刪不掉舊字：只以取樣原底色遮原文緊貼範圍；
          // 旋轉標籤以 quad 遮；取不到原底色不畫白塊
          var coverCol4 = coverColorOf(ann);
          if (coverCol4 && !drawCoverPolys(page, PDFLib, ann))
          (ann.coverRects && ann.coverRects.length ? ann.coverRects : [ann.eraseRect])
            .forEach(function (r) {
              page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h,
                color: hexToRgb(PDFLib, coverCol4) });
            });
          if (borderHex(ann)) page.drawRectangle({ x: ann.x - 2, y: ann.y - 2, width: ann.w + 4, height: ann.h + 6,
            borderColor: hexToRgb(PDFLib, ann.borderColor), borderWidth: ann.lineWidth || 1, opacity: 0, borderOpacity: op });
        } else if (ann.bg !== 'transparent' && (ann.cover !== false || ann.bg) && (!ctx.erased || ann.bg)) {
          // 真刪除成功也要畫使用者選的背景色（否則存檔後背景消失、畫面存檔不一致）
          if (ann.cover !== false && ann.eraseRect && !ctx.erased) page.drawRectangle({ x: ann.eraseRect.x, y: ann.eraseRect.y,
            width: ann.eraseRect.w, height: ann.eraseRect.h,
            color: hexToRgb(PDFLib, ann.bg || '#ffffff') });
          page.drawRectangle({ x: ann.x - 2, y: ann.y - 2, width: ann.w + 4, height: ann.h + 6,
            color: hexToRgb(PDFLib, ann.bg || '#ffffff'),
            borderColor: borderHex(ann) ? hexToRgb(PDFLib, ann.borderColor) : undefined,
            borderWidth: borderHex(ann) ? (ann.lineWidth || 1) : 0, opacity: op, borderOpacity: op });
        } else if (borderHex(ann)) {
          page.drawRectangle({ x: ann.x - 2, y: ann.y - 2, width: ann.w + 4, height: ann.h + 6,
            borderColor: hexToRgb(PDFLib, ann.borderColor), borderWidth: ann.lineWidth || 1, opacity: 0, borderOpacity: op });
        }
        drawTextBlock(page, font, PDFLib, ann.text, ann.x, ann.y + ann.h - (ann.size || 14) * 0.25,
          ann.size || 14, ann.color || '#000000', ann.w,
          { bold: ann.bold, italic: ann.italic, underline: ann.underline,
            align: ann.align, rotation: ann.origAngle || 0,
            lineSpacing: ann.lineSpacing || ann.lineHeight, opacity: op });
        break;
      }
      case 'highlight':
        rectsOf(ann).forEach(function (r) {
          page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h, color: color, opacity: 0.35 * op });
        });
        break;
      case 'underline': case 'strikethrough':
        rectsOf(ann).forEach(function (r) {
          var yy = ann.type === 'underline' ? r.y + 1 : r.y + r.h * 0.45;
          page.drawLine({ start: { x: r.x, y: yy }, end: { x: r.x + r.w, y: yy }, thickness: lw * 0.7, color: color, opacity: op });
        });
        break;
      case 'rect':
        page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h,
          borderColor: ann.dashed ? undefined : color, borderWidth: ann.dashed ? 0 : lw,
          opacity: (ann.fill || (ann.bg && ann.bg !== 'transparent')) ? (ann.fillOpacity == null ? 0.5 : ann.fillOpacity) * op : 0, borderOpacity: op,
          color: (ann.fill || (ann.bg && ann.bg !== 'transparent')) ? hexToRgb(PDFLib, ann.fill || ann.bg) : undefined });
        if (ann.dashed) {
          segLine(ann.x, ann.y, ann.x + ann.w, ann.y);
          segLine(ann.x + ann.w, ann.y, ann.x + ann.w, ann.y + ann.h);
          segLine(ann.x + ann.w, ann.y + ann.h, ann.x, ann.y + ann.h);
          segLine(ann.x, ann.y + ann.h, ann.x, ann.y);
        }
        break;
      case 'ellipse':
        page.drawEllipse({ x: ann.x + ann.w / 2, y: ann.y + ann.h / 2, xScale: ann.w / 2, yScale: ann.h / 2,
          borderColor: ann.dashed ? undefined : color, borderWidth: ann.dashed ? 0 : lw,
          opacity: (ann.fill || (ann.bg && ann.bg !== 'transparent')) ? (ann.fillOpacity == null ? 0.5 : ann.fillOpacity) * op : 0, borderOpacity: op,
          color: (ann.fill || (ann.bg && ann.bg !== 'transparent')) ? hexToRgb(PDFLib, ann.fill || ann.bg) : undefined });
        if (ann.dashed) {
          var eprev = null;
          for (var ei = 0; ei <= 48; ei++) {
            var ea = ei / 48 * Math.PI * 2;
            var ep = [ann.x + ann.w / 2 + Math.cos(ea) * ann.w / 2,
                      ann.y + ann.h / 2 + Math.sin(ea) * ann.h / 2];
            if (eprev) segLine(eprev[0], eprev[1], ep[0], ep[1]);
            eprev = ep;
          }
        }
        break;
      case 'polygon': case 'polyline': case 'cloud': {
        var pts = ann.points || [];
        if (ann.fill && ann.type === 'cloud') {
          page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h,
            color: hexToRgb(PDFLib, ann.fill),
            opacity: (ann.fillOpacity == null ? 0.5 : ann.fillOpacity) * op });
        }
        if (ann.fill && ann.type === 'polygon' && pts.length > 2 && page.drawSvgPath) {
          var path = pts.map(function (q, i) {
            return (i ? 'L' : 'M') + q[0] + ' ' + (-q[1]);
          }).join(' ') + ' Z';
          page.drawSvgPath(path, { x: 0, y: 0, color: hexToRgb(PDFLib, ann.fill),
            opacity: (ann.fillOpacity == null ? 0.5 : ann.fillOpacity) * op });
        }
        if (ann.type === 'cloud') {
          // 雲朵：平滑小弧（與畫面共用 cloudPoints），不要直線鋸齒
          var CCc = windowCalloutCore();
          var cpts = CCc && CCc.cloudPoints
            ? CCc.cloudPoints(ann.x, ann.y, ann.w, ann.h, 7)
            : [[ann.x, ann.y], [ann.x + ann.w, ann.y], [ann.x + ann.w, ann.y + ann.h], [ann.x, ann.y + ann.h]];
          for (var ci = 0; ci < cpts.length; ci++) {
            var cp0 = cpts[ci], cp1 = cpts[(ci + 1) % cpts.length];
            page.drawLine({ start: { x: cp0[0], y: cp0[1] }, end: { x: cp1[0], y: cp1[1] }, thickness: lw, color: color, opacity: op });
          }
          break;
        }
        var seq = ann.type === 'polygon' ? pts.concat(pts.length ? [pts[0]] : []) : pts;
        for (var i = 1; i < seq.length; i++) segLine(seq[i - 1][0], seq[i - 1][1], seq[i][0], seq[i][1]);
        break;
      }
      case 'line': case 'arrow': {
        var p = ann.points;
        var astyle = ann.type === 'arrow' ? (ann.arrowStyle || 'open') : 'line';
        var ang = Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]);
        var alen = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) || 1;
        var drawHead = function (tip, a, style) {
          if (style === 'none') return;
          var head = (12 + lw * 3) * ((windowCalloutCore() || {}).clampArrowSize
            ? windowCalloutCore().clampArrowSize(ann.arrowSize) : 1);
          if (style === 'dot' || style === 'diamond') {
            drawDotDiamond(page, PDFLib, tip, a, head, style, color, op, ann, lw);
            return;
          }
          var q1 = [tip[0] - head * Math.cos(a - Math.PI / 6),
                    tip[1] - head * Math.sin(a - Math.PI / 6)];
          var q2 = [tip[0] - head * Math.cos(a + Math.PI / 6),
                    tip[1] - head * Math.sin(a + Math.PI / 6)];
          /* #489 開放箭頭單一路徑描邊圓角，頂點內縮半線寬到尖端為止 */
          var vt = (style === 'open' || style === 'hollow')
            ? [tip[0] - Math.cos(a) * lw / 2, tip[1] - Math.sin(a) * lw / 2] : tip;
          if (style === 'open') {
            if (page.drawSvgPath) drawRoundJoin(page, PDFLib, function () {
              page.drawSvgPath('M' + q1[0] + ' ' + (-q1[1]) + ' L' + vt[0] + ' ' + (-vt[1]) +
                ' L' + q2[0] + ' ' + (-q2[1]),
                { x: 0, y: 0, borderColor: color, borderWidth: lw, borderOpacity: op, opacity: 0 });
            });
            return;
          }
          if (page.drawSvgPath) {
            var hp = 'M' + vt[0] + ' ' + (-vt[1]) + ' L' + q1[0] + ' ' + (-q1[1]) +
              ' L' + q2[0] + ' ' + (-q2[1]) + ' Z';
            if (style === 'hollow') {
              drawRoundJoin(page, PDFLib, function () {
                if (ann.fill) page.drawSvgPath(hp, { x: 0, y: 0,
                  color: hexToRgb(PDFLib, ann.fill),
                  opacity: (ann.fillOpacity == null ? 0.5 : ann.fillOpacity) * op,
                  borderColor: color, borderWidth: lw, borderOpacity: op });
                else page.drawSvgPath(hp, { x: 0, y: 0, borderColor: color,
                  borderWidth: lw, borderOpacity: op, opacity: 0 });
              });
            } else {
              page.drawSvgPath(hp, { x: 0, y: 0, color: color, opacity: op });
            }
          }
        };
        if (astyle === 'thick') {
          var headLen = Math.min(alen * 0.45, 16 + lw * 5);
          var hw = Math.max(6, lw * 2.2), sw = hw * 0.42;
          var ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux;
          var bx = p[1][0] - ux * headLen, by = p[1][1] - uy * headLen;
          var tpts = [
            [p[0][0] + nx * sw, p[0][1] + ny * sw], [bx + nx * sw, by + ny * sw],
            [bx + nx * hw, by + ny * hw],
            /* #489 描邊圓角半徑半線寬：尖端頂點內縮半線寬 */
            [p[1][0] - ux * lw / 2, p[1][1] - uy * lw / 2],
            [bx - nx * hw, by - ny * hw], [bx - nx * sw, by - ny * sw],
            [p[0][0] - nx * sw, p[0][1] - ny * sw]
          ];
          if (page.drawSvgPath) {
            var tp = tpts.map(function (q, i) {
              return (i ? 'L' : 'M') + q[0] + ' ' + (-q[1]);
            }).join(' ') + ' Z';
            drawRoundJoin(page, PDFLib, function () {
              page.drawSvgPath(tp, { x: 0, y: 0,
                color: (ann.fill || (ann.bg && ann.bg !== 'transparent')) ? hexToRgb(PDFLib, ann.fill || ann.bg) : color,
                opacity: ann.fill
                  ? Math.max(ann.fillOpacity == null ? 0.5 : ann.fillOpacity, 0.85) * op : op,
                borderColor: color, borderWidth: lw, borderOpacity: op });
            });
          }
        } else if (astyle === 'curved') {
          var mx = (p[0][0] + p[1][0]) / 2, my = (p[0][1] + p[1][1]) / 2;
          var bend = alen * 0.28;
          var cxp = mx + Math.sin(ang) * bend, cyp = my - Math.cos(ang) * bend;
          /* #489 曲線線身停在箭頭頭內 */
          var CCc2 = windowCalloutCore();
          var headC = (12 + lw * 3) * (CCc2 && CCc2.clampArrowSize
            ? CCc2.clampArrowSize(ann.arrowSize) : 1);
          var tEnd = CCc2 && CCc2.curvedShaftT
            ? CCc2.curvedShaftT(p[0], [cxp, cyp], p[1],
                shaftTrim('solid', lw, headC)) : 1;
          var prev = p[0];
          for (var ci = 1; ci <= 24; ci++) {
            var t = tEnd * ci / 24, mt = 1 - t;
            var q = [mt * mt * p[0][0] + 2 * mt * t * cxp + t * t * p[1][0],
                     mt * mt * p[0][1] + 2 * mt * t * cyp + t * t * p[1][1]];
            page.drawLine({ start: { x: prev[0], y: prev[1] }, end: { x: q[0], y: q[1] },
              thickness: lw, color: color, opacity: op });
            prev = q;
          }
          drawHead(p[1], Math.atan2(p[1][1] - cyp, p[1][0] - cxp), 'solid');
        } else {
          /* #489 線身兩端依箭頭樣式回縮（雙向兩端都回縮），
             端角藏進箭頭頭內、不凸出尖端；一般直線不回縮 */
          var CCa = windowCalloutCore();
          var headA = (12 + lw * 3) * (CCa && CCa.clampArrowSize
            ? CCa.clampArrowSize(ann.arrowSize) : 1);
          var trimEnd = ann.type === 'arrow'
            ? Math.min(shaftTrim(astyle, lw, headA), alen * 0.45) : 0;
          var trimStart = astyle === 'double'
            ? Math.min(shaftTrim('solid', lw, headA), alen * 0.45) : 0;
          var ux2 = Math.cos(ang), uy2 = Math.sin(ang);
          segLine(p[0][0] + ux2 * trimStart, p[0][1] + uy2 * trimStart,
            p[1][0] - ux2 * trimEnd, p[1][1] - uy2 * trimEnd);
          if (ann.type === 'arrow') {
            drawHead(p[1], ang, astyle);
            if (astyle === 'double') drawHead(p[0], ang + Math.PI, 'solid');
          }
        }
        break;
      }
      case 'freehand': {
        var fp = ann.points || [];
        for (var j = 1; j < fp.length; j++) segLine(fp[j - 1][0], fp[j - 1][1], fp[j][0], fp[j][1]);
        break;
      }
      case 'note': {
        if (ann.bg !== 'transparent' || borderHex(ann) || ann.borderColor !== 'none')
          page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h,
            color: ann.bg === 'transparent' ? undefined : hexToRgb(PDFLib, ann.bg || '#fff59d'),
            borderColor: ann.borderColor === 'none' ? undefined
              : borderHex(ann) ? hexToRgb(PDFLib, ann.borderColor) : PDFLib.rgb(0.85, 0.7, 0.1),
            borderWidth: ann.borderColor === 'none' ? 0 : (ann.lineWidth || 1),
            opacity: ann.bg === 'transparent' ? 0 : op, borderOpacity: op });
        drawTextBlock(page, font, PDFLib, ann.text, ann.x + 6, ann.y + ann.h - 4, ann.size || 12, ann.textColor || (ann.richText && ann.richText.color) || '#333333', ann.w - 12,
          { bold: ann.bold, italic: ann.italic, align: ann.align, lineSpacing: ann.lineSpacing || ann.lineHeight, opacity: op });
        // #2 富文字：另寫 FreeText 註解的 /RC（XHTML）與 /DA，閱讀器可編輯
        if (ann.richText) {
          var rt = ann.richText;
          var escXml = function (t) { return String(t || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;'); };
          // style/DA 只拼驗證過的值，避免匯入專案等外部資料做 XHTML 注入：
          // size 限有限數值並夾在 UI 允許的 6–72pt；color 只接受 #rgb/#rrggbb。
          var rtSize = Number(rt.size != null ? rt.size : ann.size);
          if (!isFinite(rtSize) || rtSize <= 0) rtSize = 12;
          rtSize = Math.max(6, Math.min(72, rtSize));
          var rtColor = /^#[0-9a-fA-F]{6}$/.test(rt.color || '') ? rt.color.toLowerCase()
            : (/^#[0-9a-fA-F]{3}$/.test(rt.color || '')
              ? '#' + rt.color.slice(1).split('').map(function (ch) { return ch + ch; }).join('').toLowerCase()
              : '#333333');
          var style = 'font-family:Helvetica;font-size:' + rtSize + 'pt;color:' + rtColor;
          var inner = escXml(ann.text).replace(/\n/g, '<br/>');
          if (rt.bold) inner = '<b>' + inner + '</b>';
          if (rt.italic) inner = '<i>' + inner + '</i>';
          var rc = '<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml" xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/" xfa:APIVersion="Acrobat:8.0.0" xfa:spec="2.0.2"><p dir="ltr"><span style="' + style + '">' + inner + '</span></p></body>';
          var c = hexToRgb(PDFLib, rtColor);
          var dict = doc.context.obj({
            Type: 'Annot', Subtype: 'FreeText',
            Rect: [ann.x, ann.y, ann.x + ann.w, ann.y + ann.h],
            Contents: PDFLib.PDFHexString.fromText(ann.text || ''),
            RC: PDFLib.PDFHexString.fromText(rc),
            DA: PDFLib.PDFString.of('/Helv ' + rtSize + ' Tf ' + c.red + ' ' + c.green + ' ' + c.blue + ' rg'),
            F: 4
          });
          var ref = doc.context.register(dict);
          var annots = page.node.lookup(PDFLib.PDFName.of('Annots'));
          if (annots && annots.push) annots.push(ref);
          else page.node.set(PDFLib.PDFName.of('Annots'), doc.context.obj([ref]));
        }
        break;
      }
      case 'callout': {
        // #60 標註：引線折線+箭頭、雲朵/填滿/虛線樣式，存入 PDF 內容
        var CC = windowCalloutCore();
        var tp = ann.points && ann.points[0];
        if (tp && CC) {
          var lp = CC.leaderPoints(tp, ann, ann.leaderShape);
          var leaderStyle = CC.normalizeLeaderStyle
            ? CC.normalizeLeaderStyle(ann.leaderStyle) : 'solid';
          var leaderSeg = function (x1, y1, x2, y2) {
            if (leaderStyle === 'solid') {
              page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 },
                thickness: lw, color: color, opacity: op });
              return;
            }
            var llen = Math.hypot(x2 - x1, y2 - y1);
            var step = leaderStyle === 'dotted' ? 4 : 9;
            var n = Math.max(1, Math.floor(llen / step));
            for (var d = 0; d < n; d += (leaderStyle === 'dotted' ? 1 : 2)) {
              var t0 = d / n, t1 = Math.min(d + (leaderStyle === 'dotted' ? 0.35 : 1), n) / n;
              page.drawLine({ start: { x: x1 + (x2 - x1) * t0, y: y1 + (y2 - y1) * t0 },
                end: { x: x1 + (x2 - x1) * t1, y: y1 + (y2 - y1) * t1 },
                thickness: lw, color: color, opacity: op });
            }
          };
          var astyle2 = CC.normalizeArrowStyle
            ? CC.normalizeArrowStyle(ann.arrowStyle, 'solid') : 'solid';
          var head = (10 + lw * 3) * (CC.clampArrowSize
            ? CC.clampArrowSize(ann.arrowSize) : 1) *
            (astyle2 === 'thick' ? 1.45 : 1);
          /* #489 引線線身回縮：目標端（雙向時框端也）停在箭頭頭內。
             標註的粗箭頭是放大三角頭，回縮照實心三角算 */
          var headStyle2 = (astyle2 === 'curved' || astyle2 === 'double' ||
            astyle2 === 'thick') ? 'solid' : astyle2;
          var trimTip = shaftTrim(headStyle2, lw, head);
          var trimBox = astyle2 === 'double' ? shaftTrim('solid', lw, head) : 0;
          var curvedLeader = astyle2 === 'curved';
          if (curvedLeader) {
            var ctrlL = [lp[1][0], lp[lp.length-1][1]];
            var tRev = CC.curvedShaftT
              ? CC.curvedShaftT(lp[lp.length-1], ctrlL, lp[0], trimTip) : 1;
            var tStart = 1 - tRev;
            var cprev = CC.quadPoint
              ? CC.quadPoint(lp[0], ctrlL, lp[lp.length-1], tStart) : lp[0];
            for (var ci2 = 1; ci2 <= 20; ci2++) {
              var tt = tStart + (1 - tStart) * ci2 / 20, mt2 = 1 - tt;
              var qq = [mt2 * mt2 * lp[0][0] + 2 * mt2 * tt * lp[1][0] + tt * tt * lp[lp.length-1][0],
                        mt2 * mt2 * lp[0][1] + 2 * mt2 * tt * lp[lp.length-1][1] + tt * tt * lp[lp.length-1][1]];
              leaderSeg(cprev[0], cprev[1], qq[0], qq[1]);
              cprev = qq;
            }
          } else for (var li = 1; li < lp.length; li++) {
            var lp0 = lp[li - 1], lp1 = lp[li];
            var segLen = Math.hypot(lp1[0] - lp0[0], lp1[1] - lp0[1]) || 1;
            var lux = (lp1[0] - lp0[0]) / segLen, luy = (lp1[1] - lp0[1]) / segLen;
            if (li === 1) {
              var ttip = Math.min(trimTip, segLen * 0.9);
              lp0 = [lp0[0] + lux * ttip, lp0[1] + luy * ttip];
            }
            if (li === lp.length - 1 && trimBox) {
              var tbox = Math.min(trimBox, segLen * 0.9);
              lp1 = [lp1[0] - lux * tbox, lp1[1] - luy * tbox];
            }
            leaderSeg(lp0[0], lp0[1], lp1[0], lp1[1]);
          }
          var ang = Math.atan2(lp[0][1] - lp[1][1], lp[0][0] - lp[1][0]);
          drawCalloutHead(page, PDFLib, tp, ang,
            (astyle2 === 'curved' || astyle2 === 'thick' || astyle2 === 'double')
              ? 'solid' : astyle2, head, color, op, ann, lw);
          if (astyle2 === 'double') {
            var ang2 = Math.atan2(lp[lp.length-1][1] - lp[lp.length-2][1], lp[lp.length-1][0] - lp[lp.length-2][0]);
            drawCalloutHead(page, PDFLib, lp[lp.length-1], ang2, 'solid',
              head, color, op, ann, lw);
          }
        } else if (tp) {
          page.drawLine({ start: { x: tp[0], y: tp[1] }, end: { x: ann.x, y: ann.y + ann.h / 2 }, thickness: lw, color: color, opacity: op });
        }
        var calloutFill = ann.bg === 'transparent' ? null : (ann.bg || ann.fill || null);
        var fillC = calloutFill ? hexToRgb(PDFLib, calloutFill) : PDFLib.rgb(1, 1, 1);
        var calloutBorder = ann.borderColor === 'none' ? null : color; // #341 圖框與箭頭同色
        var annShape = ann.shape || (ann.cloud ? 'cloud' : 'rect');
        if (CC && CC.shapePoints && (annShape !== 'rect' || ann.borderStyle === 'double')) {
          var pts = CC.shapePoints(ann.x, ann.y, ann.w, ann.h, annShape);
          var path = pts.map(function (q, i) {
            return (i ? 'L' : 'M') + ' ' + q[0].toFixed(1) + ' ' + (-q[1]).toFixed(1);
          }).join(' ') + ' Z';
          var bs2 = ann.borderStyle || (ann.dashed ? 'dashed' : 'solid');
          page.drawSvgPath(path, { x: 0, y: 0, color: fillC,
            borderColor: (calloutBorder && bs2 === 'solid' || calloutBorder && bs2 === 'double') ? calloutBorder : undefined,
            borderWidth: calloutBorder && (bs2 === 'solid' || bs2 === 'double') ? lw * (ann.lineWidthMul || 1) : 0,
            opacity: ann.bg === 'transparent' ? 0 : (calloutFill ? 0.85 * op : op), borderOpacity: op });
          if (calloutBorder && (bs2 === 'dashed' || bs2 === 'dotted')) {
            var segLen = bs2 === 'dotted' ? 2 : 7, gapLen = bs2 === 'dotted' ? 4 : 5;
            for (var si = 0; si < pts.length; si++) {
              var p1 = pts[si], p2 = pts[(si + 1) % pts.length];
              var sl = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
              for (var sd = 0; sd < sl; sd += segLen + gapLen) {
                var t1 = sd / sl, t2 = Math.min(sd + segLen, sl) / sl;
                page.drawLine({ start: { x: p1[0] + (p2[0] - p1[0]) * t1, y: p1[1] + (p2[1] - p1[1]) * t1 },
                  end: { x: p1[0] + (p2[0] - p1[0]) * t2, y: p1[1] + (p2[1] - p1[1]) * t2 },
                  thickness: lw * (ann.lineWidthMul || 1), color: calloutBorder, opacity: op });
              }
            }
          }
          if (calloutBorder && bs2 === 'double') {
            var innerPts = CC.shapePoints(ann.x + 3, ann.y + 3, ann.w - 6, ann.h - 6, annShape);
            var innerPath = innerPts.map(function (q, i) {
              return (i ? 'L' : 'M') + ' ' + q[0].toFixed(1) + ' ' + (-q[1]).toFixed(1);
            }).join(' ') + ' Z';
            page.drawSvgPath(innerPath, { x: 0, y: 0, borderColor: calloutBorder,
              borderWidth: lw, opacity: 0, borderOpacity: op });
          }
        } else if (ann.dashed) {
          if (ann.bg !== 'transparent') page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h,
            color: fillC, opacity: op });
          var dashSeg = function (x1, y1, x2, y2) {
            var len = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.floor(len / 9));
            for (var d = 0; d < n; d += 2)
              page.drawLine({ start: { x: x1 + (x2 - x1) * d / n, y: y1 + (y2 - y1) * d / n },
                end: { x: x1 + (x2 - x1) * Math.min(d + 1, n) / n, y: y1 + (y2 - y1) * Math.min(d + 1, n) / n },
                thickness: lw, color: color, opacity: op });
          };
          if (calloutBorder) {
            dashSeg(ann.x, ann.y, ann.x + ann.w, ann.y);
            dashSeg(ann.x + ann.w, ann.y, ann.x + ann.w, ann.y + ann.h);
            dashSeg(ann.x + ann.w, ann.y + ann.h, ann.x, ann.y + ann.h);
            dashSeg(ann.x, ann.y + ann.h, ann.x, ann.y);
          }
        } else {
          page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h,
            color: ann.bg === 'transparent' ? undefined : fillC,
            borderColor: calloutBorder || undefined, borderWidth: calloutBorder ? lw : 0,
            opacity: ann.bg === 'transparent' ? 0 : (calloutFill ? 0.85 * op : op), borderOpacity: op });
        }
        drawTextBlock(page, font, PDFLib, ann.text, ann.x + 8, ann.y + ann.h - 6,
          ann.size || 12, ann.textColor || (calloutFill && !ann.shape ? '#ffffff' : (ann.color || '#000000')), ann.w - 16,
          { bold: ann.bold, italic: ann.italic, align: ann.align, lineSpacing: ann.lineSpacing || ann.lineHeight, opacity: op });
        break;
      }
      case 'stamp': {
        /* #472 重開還原且未修改：來源頁內容已有同一顆圖章，
           不重畫避免疊字/邊框變粗；已修改先擦舊處（trueRewrite
           真刪文字＋邊框），真刪不到才白底遮舊圖章再畫新的。 */
        if (ann._restoredData && stampDataEquals(ann, ann._restoredData))
          break;
        if (ann._restoredRect && !ctx.erased) {
          var srr = ann._restoredRect;
          page.drawRectangle({ x: srr.x - 1, y: srr.y - 1,
            width: srr.w + 2, height: srr.h + 2,
            color: PDFLib.rgb(1, 1, 1), opacity: op });
        }
        if (ann.dataUrl) {
          var sb = dataUrlToBytes(ann.dataUrl);
          var simg = /image\/png/.test(ann.dataUrl) ? await doc.embedPng(sb) : await doc.embedJpg(sb);
          page.drawImage(simg, { x: ann.x, y: ann.y, width: ann.w, height: ann.h, opacity: op });
          break;
        }
        var stampShapeDraw = function (inset, borderOnly, width) {
          var bx = ann.x + inset, by = ann.y + inset, bw = ann.w - inset * 2, bh = ann.h - inset * 2;
          var bc = borderHex(ann) ? hexToRgb(PDFLib, ann.borderColor) : color;
          if (ann.shape === 'oval' || ann.shape === 'circle') {
            page.drawEllipse({ x: bx + bw / 2, y: by + bh / 2, xScale: bw / 2, yScale: bh / 2,
              color: borderOnly ? undefined : (ann.bg && ann.bg !== 'transparent' ? hexToRgb(PDFLib, ann.bg) : undefined),
              borderColor: borderOnly ? bc : undefined, borderWidth: borderOnly ? width : 0,
              opacity: borderOnly ? 0 : op, borderOpacity: op });
          } else {
            page.drawRectangle({ x: bx, y: by, width: bw, height: bh,
              color: borderOnly ? undefined : (ann.bg && ann.bg !== 'transparent' ? hexToRgb(PDFLib, ann.bg) : undefined),
              borderColor: borderOnly ? bc : undefined, borderWidth: borderOnly ? width : 0,
              opacity: borderOnly ? 0 : op, borderOpacity: op });
          }
        };
        if (ann.bg && ann.bg !== 'transparent') stampShapeDraw(0, false, 0);
        if (ann.borderColor !== 'none') {
          if (ann.borderStyle === 'dashed') {
            var bc2 = borderHex(ann) ? hexToRgb(PDFLib, ann.borderColor) : color;
            var dashSeg = function (x1, y1, x2, y2) {
              var len = Math.hypot(x2 - x1, y2 - y1), n = Math.max(2, Math.floor(len / 9));
              for (var d = 0; d < n; d += 2)
                page.drawLine({ start: { x: x1 + (x2 - x1) * d / n, y: y1 + (y2 - y1) * d / n },
                  end: { x: x1 + (x2 - x1) * Math.min(d + 1, n) / n, y: y1 + (y2 - y1) * Math.min(d + 1, n) / n },
                  thickness: lw, color: bc2, opacity: op });
            };
            if (ann.shape === 'oval' || ann.shape === 'circle') stampShapeDraw(0, true, lw);
            else {
              dashSeg(ann.x, ann.y, ann.x + ann.w, ann.y);
              dashSeg(ann.x + ann.w, ann.y, ann.x + ann.w, ann.y + ann.h);
              dashSeg(ann.x + ann.w, ann.y + ann.h, ann.x, ann.y + ann.h);
              dashSeg(ann.x, ann.y + ann.h, ann.x, ann.y);
            }
          } else {
            stampShapeDraw(0, true, lw);
            if (ann.borderStyle === 'double' || !ann.borderStyle) stampShapeDraw(3.5, true, 0.8);
          }
        }
        var lines = String(ann.text || '').split('\n');
        var size = ann.size || 18;
        lines.forEach(function (line, li) {
          var tw = font.widthOfTextAtSize(line, size);
          var o2 = { x: ann.x + (ann.w - tw) / 2, y: ann.y + ann.h / 2 + (lines.length - 1 - li) * size * 1.25 - size * 0.36, size: size, font: font, color: color, opacity: op };
          o2.borderWidth = Math.max(0.5, size * 0.045); o2.borderColor = color; o2.borderOpacity = op;
          page.drawText(line, o2);
        });
        break;
      }
      case 'placeholder': {
        // 簽名/日期放置提示框（虛線框以短線段模擬）
        var dash = function (x1, y1, x2, y2) {
          var len = Math.hypot(x2 - x1, y2 - y1), n = Math.floor(len / 10);
          for (var d = 0; d < n; d += 2) {
            page.drawLine({ start: { x: x1 + (x2 - x1) * d / n, y: y1 + (y2 - y1) * d / n },
              end: { x: x1 + (x2 - x1) * Math.min(d + 1, n) / n, y: y1 + (y2 - y1) * Math.min(d + 1, n) / n },
              thickness: lw, color: borderHex(ann) ? hexToRgb(PDFLib, ann.borderColor) : color, opacity: op });
          }
        };
        if (ann.bg && ann.bg !== 'transparent')
          page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h,
            color: hexToRgb(PDFLib, ann.bg), opacity: op });
        if (ann.borderColor !== 'none') {
          dash(ann.x, ann.y, ann.x + ann.w, ann.y); dash(ann.x + ann.w, ann.y, ann.x + ann.w, ann.y + ann.h);
          dash(ann.x + ann.w, ann.y + ann.h, ann.x, ann.y + ann.h); dash(ann.x, ann.y + ann.h, ann.x, ann.y);
        }
        drawTextBlock(page, font, PDFLib, ann.text || '請在此簽名', ann.x + 6, ann.y + ann.h - 4, ann.size || 12, ann.color || '#2f6fed', ann.w - 12,
          { bold: ann.bold, italic: ann.italic, align: ann.align, lineSpacing: ann.lineSpacing || ann.lineHeight, opacity: op });
        break;
      }
      case 'measure': {
        var mp = ann.points || [];
        for (var m = 1; m < mp.length; m++) {
          page.drawLine({ start: { x: mp[m - 1][0], y: mp[m - 1][1] }, end: { x: mp[m][0], y: mp[m][1] }, thickness: lw, color: color, opacity: op });
        }
        if (ann.closed && mp.length > 2) {
          page.drawLine({ start: { x: mp[mp.length - 1][0], y: mp[mp.length - 1][1] }, end: { x: mp[0][0], y: mp[0][1] }, thickness: lw, color: color, opacity: op });
        }
        if (ann.measureKind === 'measureRadius' && mp.length >= 2) {
          var mr = Math.hypot(mp[1][0] - mp[0][0], mp[1][1] - mp[0][1]);
          if (mr > 0.5) {
            page.drawCircle({ x: mp[0][0], y: mp[0][1], size: mr, borderColor: color, borderWidth: lw * 0.8, borderOpacity: op * 0.85 });
          }
        } else if (ann.measureKind === 'measureAngle' && mp.length >= 3) {
          var vx = mp[1][0], vy = mp[1][1];
          var a1 = Math.atan2(mp[0][1] - vy, mp[0][0] - vx);
          var a2 = Math.atan2(mp[2][1] - vy, mp[2][0] - vx);
          var diff = a2 - a1;
          while (diff > Math.PI) diff -= 2 * Math.PI;
          while (diff < -Math.PI) diff += 2 * Math.PI;
          var armMin = Math.min(Math.hypot(mp[0][0] - vx, mp[0][1] - vy), Math.hypot(mp[2][0] - vx, mp[2][1] - vy));
          var arcR = Math.max(8, Math.min(28, armMin * 0.35));
          var steps = 16;
          for (var si = 0; si < steps; si++) {
            var t0 = a1 + diff * (si / steps), t1 = a1 + diff * ((si + 1) / steps);
            page.drawLine({
              start: { x: vx + Math.cos(t0) * arcR, y: vy + Math.sin(t0) * arcR },
              end: { x: vx + Math.cos(t1) * arcR, y: vy + Math.sin(t1) * arcR },
              thickness: lw * 0.8, color: color, opacity: op
            });
          }
        }
        if (ann.text && mp.length) {
          var lx2 = ann.measureKind === 'measureAngle' && mp.length >= 2 ? mp[1][0] : mp.reduce(function (s, q) { return s + q[0]; }, 0) / mp.length;
          var ly2 = ann.measureKind === 'measureAngle' && mp.length >= 2 ? mp[1][1] : mp.reduce(function (s, q) { return s + q[1]; }, 0) / mp.length;
          page.drawRectangle({ x: lx2 - 4, y: ly2 - 4, width: font.widthOfTextAtSize(ann.text, 11) + 8, height: 18, color: PDFLib.rgb(1, 1, 1), opacity: 0.85 });
          page.drawText(ann.text, { x: lx2, y: ly2, size: 11, font: font, color: color });
        }
        break;
      }
      case 'redact':
        page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h, color: PDFLib.rgb(0, 0, 0) });
        break;
      case 'attachment': {
        page.drawRectangle({ x: ann.x, y: ann.y, width: 22, height: 22, color: PDFLib.rgb(1, 0.85, 0.3), borderColor: color, borderWidth: 1 });
        page.drawText('附', { x: ann.x + 4, y: ann.y + 6, size: 12, font: font, color: PDFLib.rgb(0.2, 0.2, 0.2) });
        if (ann.fileDataUrl && doc.attach) {
          try { await doc.attach(dataUrlToBytes(ann.fileDataUrl), ann.fileName || 'attachment.bin', { description: ann.text || '' }); } catch (e) { /* ignore */ }
        }
        break;
      }
      case 'imageedit': {
        /* 底層替換失敗時的備援：以選取時重建的真實背景遮原圖，
           不填白色方框（#415：透明圖編輯／移動後白底蓋住背景）。
           無背景且確定原圖不透明的舊資料才保留白填色。 */
        if (ann.bgPatch) {
          var br = ann.bgPatchRect || ann.orig;
          if (br) {
            var bb = dataUrlToBytes(ann.bgPatch);
            var bimg = /image\/png/.test(ann.bgPatch)
              ? await doc.embedPng(bb) : await doc.embedJpg(bb);
            page.drawImage(bimg, { x: br.x, y: br.y, width: br.w, height: br.h });
          }
        } else if (ann.orig && ann.origHasAlpha === false) {
          page.drawRectangle({ x: ann.orig.x, y: ann.orig.y, width: ann.orig.w, height: ann.orig.h, color: PDFLib.rgb(1, 1, 1) });
        }
        if (ann.dataUrl) {
          var b2 = dataUrlToBytes(ann.dataUrl);
          var img2 = /image\/png/.test(ann.dataUrl) ? await doc.embedPng(b2) : await doc.embedJpg(b2);
          page.drawImage(img2, { x: ann.flipH ? ann.x + ann.w : ann.x, y: ann.y, width: ann.flipH ? -ann.w : ann.w, height: ann.h, opacity: op,
            rotate: ann.rotation ? PDFLib.degrees(ann.rotation) : undefined });
        }
        break;
      }
      case 'image': case 'signature': {
        var bytes = dataUrlToBytes(ann.dataUrl);
        var img = /image\/png/.test(ann.dataUrl) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
        page.drawImage(img, { x: ann.flipH ? ann.x + ann.w : ann.x, y: ann.y, width: ann.flipH ? -ann.w : ann.w, height: ann.h, opacity: op,
          rotate: ann.rotation ? PDFLib.degrees(ann.rotation) : undefined });
        break;
      }
      case 'barcode': {
        if (!BarcodeCore) throw new Error('條碼模組未載入');
        var enc = (ann.modules && ann.modules.length) ? { kind: 'linear', modules: ann.modules, text: ann.text || '' } : BarcodeCore.encode(ann.format || 'qr', ann.text || '');
        page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h, color: PDFLib.rgb(1, 1, 1) });
        if (enc.kind === 'qr') {
          var n = enc.rows.length, quiet = 2;
          var cell = Math.min(ann.w, ann.h) / (n + quiet * 2);
          var ox = ann.x + (ann.w - cell * n) / 2, oy = ann.y + (ann.h - cell * n) / 2;
          enc.rows.forEach(function (row, r) {
            var run = 0;
            for (var c = 0; c <= n; c++) {
              if (c < n && row[c]) run++;
              else if (run) {
                page.drawRectangle({ x: ox + (c - run) * cell, y: oy + (n - 1 - r) * cell,
                  width: run * cell, height: cell, color: color });
                run = 0;
              }
            }
          });
        } else {
          var mods = enc.modules, quietM = 10;
          var mw = ann.w / (mods.length + quietM * 2);
          var textH = ann.showText === false ? 0 : Math.min(16, ann.h * 0.22);
          var run2 = 0;
          for (var mi = 0; mi <= mods.length; mi++) {
            if (mi < mods.length && mods[mi]) run2++;
            else if (run2) {
              page.drawRectangle({ x: ann.x + (quietM + mi - run2) * mw, y: ann.y + textH,
                width: run2 * mw, height: ann.h - textH, color: color });
              run2 = 0;
            }
          }
          if (textH) {
            var label = enc.text, ls = Math.min(12, textH);
            page.drawText(label, { x: ann.x + Math.max(0, (ann.w - font.widthOfTextAtSize(label, ls)) / 2),
              y: ann.y + 2, size: ls, font: font, color: PDFLib.rgb(0, 0, 0) });
          }
        }
        break;
      }
      case 'freehighlight': {
        var hp = ann.points || [];
        var hw = ann.lineWidth || 14;
        for (var hj = 1; hj < hp.length; hj++) {
          page.drawLine({ start: { x: hp[hj - 1][0], y: hp[hj - 1][1] },
            end: { x: hp[hj][0], y: hp[hj][1] }, thickness: hw, color: color,
            opacity: 0.35 * op, lineCap: PDFLib.LineCapStyle ? PDFLib.LineCapStyle.Round : undefined });
        }
        break;
      }
      case 'proof': {
        var mark = V9Core ? V9Core.proofMarkText(ann) : (ann.text || '');
        if (ann.bg && ann.bg !== 'transparent')
          page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w || 40, height: ann.h || 12,
            color: hexToRgb(PDFLib, ann.bg), opacity: op });
        var proofBorder = ann.borderColor === 'none' ? null
          : borderHex(ann) ? hexToRgb(PDFLib, ann.borderColor) : color;
        if (ann.proofType === 'delete' || ann.proofType === 'replace' || ann.proofType === 'correct') {
          page.drawLine({ start: { x: ann.x, y: ann.y + (ann.h || 12) / 2 },
            end: { x: ann.x + (ann.w || 40), y: ann.y + (ann.h || 12) / 2 },
            thickness: lw, color: color, opacity: op });
          if (proofBorder) page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w || 40, height: ann.h || 12,
            borderColor: proofBorder, borderWidth: lw, opacity: 0, borderOpacity: op });
        } else {
          // 插入：插入點 caret（∧）
          page.drawLine({ start: { x: ann.x - 5, y: ann.y }, end: { x: ann.x, y: ann.y + 10 },
            thickness: lw, color: color, opacity: op });
          page.drawLine({ start: { x: ann.x, y: ann.y + 10 }, end: { x: ann.x + 5, y: ann.y },
            thickness: lw, color: color, opacity: op });
        }
        if (mark) drawTextBlock(page, font, PDFLib, mark, ann.x + 6,
          ann.y + (ann.h || 12) + (ann.size || 12) + 2, ann.size || 12,
          ann.color || '#c62828', 260, { bg: ann.bg === 'transparent' ? 'transparent' : (ann.bg || '#ffffff'), opacity: op });
        break;
      }
      case 'table': {
        /* #435 表格向量輸出：底色矩形、框線（含虛線/點線分段、雙線兩條）、
           每格文字（自動換行、水平/垂直對齊）。重開還原且未修改的表格
           來源頁已有相同向量，不重畫避免疊字；已修改先以白底遮舊向量
           （舊表格底下原內容無法還原，誠實限制見 PR）。 */
        var TC = tableCore();
        if (!TC) throw new Error('表格模組未載入');
        var tbl = TC.normalize(JSON.parse(JSON.stringify(ann)));
        if (ann._restoredData && TC.dataEquals(tbl, ann._restoredData)) break;
        if (ann._restoredRect) {
          var rr = ann._restoredRect;
          page.drawRectangle({ x: rr.x - 1, y: rr.y - 1,
            width: rr.w + 2, height: rr.h + 2,
            color: PDFLib.rgb(1, 1, 1), opacity: op });
        }
        var drawBorder = function (x1, y1, x2, y2, bd) {
          if (!bd || bd.style === 'none') return;
          var bc = hexToRgb(PDFLib, bd.color || '#333333');
          var bw = Math.max(0.25, bd.width || 0.75);
          var seg = function (ax, ay, bx, by, dash, gap) {
            var len = Math.hypot(bx - ax, by - ay);
            if (!dash) {
              page.drawLine({ start: { x: ax, y: ay }, end: { x: bx, y: by },
                thickness: bw, color: bc, opacity: op });
              return;
            }
            var step = dash + gap;
            for (var d = 0; d < len; d += step) {
              var e = Math.min(len, d + dash);
              page.drawLine({
                start: { x: ax + (bx - ax) * d / len, y: ay + (by - ay) * d / len },
                end: { x: ax + (bx - ax) * e / len, y: ay + (by - ay) * e / len },
                thickness: bw, color: bc, opacity: op });
            }
          };
          if (bd.style === 'dashed') seg(x1, y1, x2, y2, 6, 4);
          else if (bd.style === 'dotted') seg(x1, y1, x2, y2, Math.max(1, bw), 3);
          else if (bd.style === 'double') {
            var dx = x2 - x1, dy = y2 - y1, len2 = Math.hypot(dx, dy) || 1;
            var nx = -dy / len2 * 1.4, ny = dx / len2 * 1.4;
            seg(x1 + nx, y1 + ny, x2 + nx, y2 + ny, 0, 0);
            seg(x1 - nx, y1 - ny, x2 - nx, y2 - ny, 0, 0);
          } else seg(x1, y1, x2, y2, 0, 0);
        };
        tbl.cells.forEach(function (row, r) {
          row.forEach(function (cell, c) {
            if (cell.covered) return;
            var rect = TC.cellRect(tbl, r, c);
            if (cell.bg && cell.bg !== 'transparent')
              page.drawRectangle({ x: rect.x, y: rect.y,
                width: rect.w, height: rect.h,
                color: hexToRgb(PDFLib, cell.bg), opacity: op });
          });
        });
        tbl.cells.forEach(function (row, r) {
          row.forEach(function (cell, c) {
            if (cell.covered) return;
            var rect = TC.cellRect(tbl, r, c);
            var bd = cell.borders || {};
            drawBorder(rect.x, rect.y + rect.h, rect.x + rect.w, rect.y + rect.h, bd.top);
            drawBorder(rect.x, rect.y, rect.x + rect.w, rect.y, bd.bottom);
            drawBorder(rect.x, rect.y, rect.x, rect.y + rect.h, bd.left);
            drawBorder(rect.x + rect.w, rect.y, rect.x + rect.w, rect.y + rect.h, bd.right);
          });
        });
        tbl.cells.forEach(function (row, r) {
          row.forEach(function (cell, c) {
            if (cell.covered || !cell.text) return;
            var rect = TC.cellRect(tbl, r, c);
            var size = Math.max(6, cell.size || 12);
            var lines = wrapLines(font, sanitizeText(cell.text), size,
              Math.max(10, rect.w - 8));
            var lh = size * 1.3;
            var textH = lines.length * lh;
            var yTop = cell.valign === 'top' ? rect.y + rect.h - 3
              : cell.valign === 'bottom' ? rect.y + textH + 3
              : rect.y + (rect.h + textH) / 2;
            drawTextBlock(page, font, PDFLib, cell.text, rect.x + 4, yTop,
              size, cell.color || '#000000', Math.max(10, rect.w - 8),
              { bold: cell.bold, italic: cell.italic,
                underline: cell.underline, align: cell.align,
                lineSpacing: 1.3, opacity: op });
          });
        });
        break;
      }
      case 'link': case 'formfield':
        break; // 由 buildPdf 另外處理（真連結/真欄位）；壓平模式在 buildPdf 畫值
    }
  }

  function addLinkAnnotation(doc, page, ann, targetPage) {
    var PDFLib = ctxLib;
    var context = doc.context;
    var annot = context.flateStream('', {});
    var dict = annot.dict;
    dict.set(PDFLib.PDFName.of('Type'), PDFLib.PDFName.of('Annot'));
    dict.set(PDFLib.PDFName.of('Subtype'), PDFLib.PDFName.of('Link'));
    dict.set(PDFLib.PDFName.of('Rect'), context.obj([ann.x, ann.y, ann.x + ann.w, ann.y + ann.h]));
    dict.set(PDFLib.PDFName.of('Border'), context.obj([0, 0, 0]));
    if (ann.url) {
      var action = context.obj({ Type: 'Action', S: 'URI', URI: PDFLib.PDFString.of(ann.url) });
      dict.set(PDFLib.PDFName.of('A'), action);
    } else if (targetPage) {
      dict.set(PDFLib.PDFName.of('Dest'), context.obj([targetPage.ref, PDFLib.PDFName.of('XYZ'), null, null, null]));
    }
    var ref = context.register(annot);
    var annots = page.node.lookup(PDFLib.PDFName.of('Annots'));
    if (annots && annots.push) annots.push(ref);
    else page.node.set(PDFLib.PDFName.of('Annots'), context.obj([ref]));
  }
  var ctxLib = null;

  async function getFormFields(PDFLib, bytes) {
    var doc = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
    var pages = doc.getPages();
    var fields = [];
    try {
      doc.getForm().getFields().forEach(function (field) {
        // 型別偵測用 /FT 字典（minified bundle 的 constructor.name 不可靠，QA S1-5）
        var type = 'textfield';
        try {
          var ft = field.acroField.dict.lookup(PDFLib.PDFName.of('FT'));
          var ftName = ft ? ft.asString().replace('/', '') : '';
          var ffObj = field.acroField.dict.lookup(PDFLib.PDFName.of('Ff'));
          var ff = ffObj && ffObj.asNumber ? ffObj.asNumber() : 0;
          if (ftName === 'Tx') type = 'textfield';
          else if (ftName === 'Btn') type = (ff & (1 << 15)) ? 'radiogroup' : ((ff & (1 << 16)) ? 'button' : 'checkbox');
          else if (ftName === 'Ch') type = (ff & (1 << 17)) ? 'dropdown' : 'optionlist';
          else if (ftName === 'Sig') type = 'signature';
        } catch (e) { /* 預設文字欄位 */ }
        var value = '';
        try {
          if (type === 'textfield') value = field.getText() || '';
          else if (type === 'checkbox') value = field.isChecked();
          else if (type === 'dropdown' || type === 'optionlist') value = (field.getSelected() || [])[0] || '';
          else if (type === 'radiogroup') value = field.getSelected() || '';
        } catch (e) { /* ignore */ }
        var widgets = [];
        try {
          field.acroField.getWidgets().forEach(function (w) {
            var rect = w.getRectangle();
            var pageRef = w.P();
            var pageIndex = -1;
            pages.forEach(function (p, i) { if (pageRef && p.ref === pageRef) pageIndex = i; });
            widgets.push({ pageIndex: pageIndex, x: rect.x, y: rect.y, w: rect.width, h: rect.height });
          });
        } catch (e) { /* ignore */ }
        var options = [];
        try { if (field.getOptions) options = field.getOptions(); } catch (e) { /* ignore */ }
        var readOnly = false, required = false, multiline = false, maxLength = 0;
        try { readOnly = !!(field.isReadOnly && field.isReadOnly()); } catch (e) { /* ignore */ }
        try { required = !!(field.isRequired && field.isRequired()); } catch (e) { /* ignore */ }
        try { multiline = !!(field.isMultiline && field.isMultiline()); } catch (e) { /* ignore */ }
        try { maxLength = (field.getMaxLength && field.getMaxLength()) || 0; } catch (e) { /* ignore */ }
        fields.push({ name: field.getName(), type: type, value: value, options: options,
          widgets: widgets, readOnly: readOnly, required: required,
          multiline: multiline, maxLength: maxLength });
      });
    } catch (e) { /* 無表單 */ }
    return fields;
  }

  function drawFormValues(page, font, PDFLib, fields, values, srcPageIndex,
      redactRects) {
    var RC = redactCore();
    (fields || []).forEach(function (f) {
      if (!(f.name in (values || {}))) return;
      var v = values[f.name];
      f.widgets.forEach(function (w) {
        if (w.pageIndex !== srcPageIndex) return;
        /* #124：欄位落在遮蔽框內，值不可再畫回黑框上方 */
        if (redactRects && redactRects.length && RC &&
            redactRects.some(function (r) { return RC.intersects(w, r); }))
          return;
        if (f.type === 'checkbox') {
          if (v) {
            page.drawLine({ start: { x: w.x + 2, y: w.y + 2 }, end: { x: w.x + w.w - 2, y: w.y + w.h - 2 }, thickness: 2, color: PDFLib.rgb(0, 0, 0.8) });
            page.drawLine({ start: { x: w.x + 2, y: w.y + w.h - 2 }, end: { x: w.x + w.w - 2, y: w.y + 2 }, thickness: 2, color: PDFLib.rgb(0, 0, 0.8) });
          }
        } else if (v) {
          var size = Math.max(9, Math.min(14, w.h - 4));
          drawTextBlock(page, font, PDFLib, String(v), w.x + 3, w.y + w.h - 2, size, '#0000aa', w.w - 6);
        }
      });
    });
  }


  /* 壓平（#243）：把來源頁原有註解／圖章／表單 widget 的外觀串流（/AP /N）
     畫進頁面內容，之後移除 /Annots 與 AcroForm，定版不可再編輯。
     無外觀的註解以邊框＋文字內容近似繪出並警告，不靜默丟棄。
     skipFieldNames：使用者已改值的表單欄位，值由 drawFormValues 畫，不畫舊外觀。 */
  var flattenCounter = 0;
  function lookupDict(ctx, dict, name, PDFLib) {
    var raw = dict.get(PDFLib.PDFName.of(name));
    if (!raw) return null;
    var v = ctx.lookup(raw);
    return v && v.lookup ? v : null;
  }
  function annotFieldName(ctx, dict, PDFLib) {
    var cur = dict, parts = [], guard = 0;
    while (cur && guard++ < 20) {
      var t = cur.lookup(PDFLib.PDFName.of('T'));
      if (t && t.decodeText) parts.unshift(t.decodeText());
      cur = lookupDict(ctx, cur, 'Parent', PDFLib);
    }
    return parts.join('.');
  }
  function flattenSourceAnnots(out, page, font, PDFLib, skipFieldNames, onWarning) {
    var annots = page.node.lookup(PDFLib.PDFName.of('Annots'));
    if (!annots || !annots.asArray) return 0;
    var items = annots.asArray().slice();
    var drawn = 0, approximated = 0;
    items.forEach(function (item) {
      var dictRaw = out.context.lookup(item);
      var dict = dictRaw && dictRaw.lookup ? dictRaw : null;
      if (!dict) return;
      var subtypeObj = dict.lookup(PDFLib.PDFName.of('Subtype'));
      var subtype = subtypeObj && subtypeObj.asString ? subtypeObj.asString().replace('/', '') : '';
      if (subtype === 'Popup' || subtype === 'Link') return;
      var flagsObj = dict.lookup(PDFLib.PDFName.of('F'));
      var flags = flagsObj && flagsObj.asNumber ? flagsObj.asNumber() : 0;
      if (flags & 2 || flags & 32) return; // Hidden / NoView 不畫
      if (subtype === 'Widget' && skipFieldNames &&
          skipFieldNames.indexOf(annotFieldName(out.context, dict, PDFLib)) >= 0) return;
      var rectArr = dict.lookup(PDFLib.PDFName.of('Rect'));
      if (!rectArr || !rectArr.asArray || rectArr.asArray().length < 4) return;
      var rv = rectArr.asArray().map(function (n) {
        var v = out.context.lookup(n);
        return v && v.asNumber ? v.asNumber() : 0;
      });
      var rx = Math.min(rv[0], rv[2]), ry = Math.min(rv[1], rv[3]);
      var rw = Math.abs(rv[2] - rv[0]), rh = Math.abs(rv[3] - rv[1]);
      if (!(rw > 0) || !(rh > 0)) return;
      var ap = lookupDict(out.context, dict, 'AP', PDFLib);
      var apN = ap ? ap.get(PDFLib.PDFName.of('N')) : null;
      var apStream = apN ? out.context.lookup(apN) : null;
      if (apStream && apStream.dict && !apStream.getContents) {
        // 按鈕類外觀是狀態字典：依 /AS 選狀態，退回第一個
        var asObj = dict.lookup(PDFLib.PDFName.of('AS'));
        var stateRef = (asObj && apStream.get(asObj)) || null;
        if (!stateRef) {
          var entries = apStream.entries ? apStream.entries() : [];
          if (entries.length) stateRef = entries[0][1];
        }
        apN = stateRef;
        apStream = apN ? out.context.lookup(apN) : null;
      }
      if (apStream && apStream.dict && apStream.getContents) {
        var bboxArr = apStream.dict.lookup(PDFLib.PDFName.of('BBox'));
        var bbox = bboxArr && bboxArr.asArray ? bboxArr.asArray().map(function (n) {
          var v = out.context.lookup(n);
          return v && v.asNumber ? v.asNumber() : 0;
        }) : [0, 0, rw, rh];
        var matArr = apStream.dict.lookup(PDFLib.PDFName.of('Matrix'));
        var mat = matArr && matArr.asArray && matArr.asArray().length >= 6
          ? matArr.asArray().map(function (n) {
              var v = out.context.lookup(n);
              return v && v.asNumber ? v.asNumber() : 0;
            }) : [1, 0, 0, 1, 0, 0];
        var bw = Math.abs(bbox[2] - bbox[0]) || rw, bh = Math.abs(bbox[3] - bbox[1]) || rh;
        // R：BBox -> Rect；CTM = R * Matrix^-1（Do 會先套 Matrix）
        var sx = rw / bw, sy = rh / bh;
        var R = [sx, 0, 0, sy, rx - Math.min(bbox[0], bbox[2]) * sx, ry - Math.min(bbox[1], bbox[3]) * sy];
        var det = mat[0] * mat[3] - mat[1] * mat[2];
        var inv = Math.abs(det) > 1e-9
          ? [mat[3] / det, -mat[1] / det, -mat[2] / det, mat[0] / det,
             (mat[2] * mat[5] - mat[3] * mat[4]) / det,
             (mat[1] * mat[4] - mat[0] * mat[5]) / det]
          : [1, 0, 0, 1, 0, 0];
        var ctm = [
          R[0] * inv[0] + R[2] * inv[1],
          R[1] * inv[0] + R[3] * inv[1],
          R[0] * inv[2] + R[2] * inv[3],
          R[1] * inv[2] + R[3] * inv[3],
          R[0] * inv[4] + R[2] * inv[5] + R[4],
          R[1] * inv[4] + R[3] * inv[5] + R[5]
        ];
        var resources = lookupDict(out.context, page.node, 'Resources', PDFLib);
        if (!resources) {
          resources = out.context.obj({});
          page.node.set(PDFLib.PDFName.of('Resources'), resources);
        }
        var xobjects = lookupDict(out.context, resources, 'XObject', PDFLib);
        if (!xobjects) {
          xobjects = out.context.obj({});
          resources.set(PDFLib.PDFName.of('XObject'), xobjects);
        }
        var name = 'FlatAnnot' + (++flattenCounter);
        xobjects.set(PDFLib.PDFName.of(name), apN);
        page.pushOperators(
          PDFLib.pushGraphicsState(),
          PDFLib.concatTransformationMatrix(ctm[0], ctm[1], ctm[2], ctm[3], ctm[4], ctm[5]),
          PDFLib.drawObject(name),
          PDFLib.popGraphicsState());
        drawn++;
        return;
      }
      // 無外觀：邊框＋內容文字近似（FreeText/Text/Stamp 等），不靜默丟棄
      var contents = dict.lookup(PDFLib.PDFName.of('Contents'));
      var text = contents && contents.decodeText ? contents.decodeText() : '';
      try {
        page.drawRectangle({ x: rx, y: ry, width: rw, height: rh,
          borderColor: PDFLib.rgb(0.6, 0.6, 0.6), borderWidth: 0.8, opacity: 0, borderOpacity: 1 });
        if (text) drawTextBlock(page, font, PDFLib, text, rx + 3, ry + rh - 2,
          Math.max(8, Math.min(14, rh - 4)), '#000000', Math.max(10, rw - 6));
        approximated++;
      } catch (e) { /* 近似失敗由下方警告涵蓋 */ }
    });
    page.node.delete(PDFLib.PDFName.of('Annots'));
    if (approximated && onWarning) {
      onWarning('有 ' + approximated + ' 個原有註解沒有外觀資料，壓平時以邊框與文字近似繪出，請檢查定版檔。');
    }
    return drawn + approximated;
  }

  /* #124 來源頁原有註解落在遮蔽框內：自 /Annots 移除並清掉
     字典內容。只移除參照不夠——pdf-lib 會把孤兒物件一併寫進
     檔案，/Contents 文字與 /AP 外觀串流仍可被擷取，必須把
     內容清掉（外觀串流指派空串流、欄位值刪除）。
     回傳 { removed:n, fieldNames:[被遮蔽的表單欄位名] }。 */
  function scrubSourceAnnots(out, page, PDFLib, redactRects) {
    var result = { removed: 0, fieldNames: [], secrets: [] };
    if (!redactRects || !redactRects.length) return result;
    var RC = redactCore();
    var annots = page.node.lookup(PDFLib.PDFName.of('Annots'));
    if (!annots || !annots.asArray) return result;
    var items = annots.asArray().slice();
    var rectOf = function (dict) {
      var arr = dict.lookup(PDFLib.PDFName.of('Rect'));
      if (!arr || !arr.asArray || arr.asArray().length < 4) return null;
      var rv = arr.asArray().map(function (n) {
        var v = out.context.lookup(n);
        return v && v.asNumber ? v.asNumber() : 0;
      });
      return { x: Math.min(rv[0], rv[2]), y: Math.min(rv[1], rv[3]),
        w: Math.abs(rv[2] - rv[0]), h: Math.abs(rv[3] - rv[1]) };
    };
    var purgeStreamRef = function (ref, seen) {
      if (!ref || typeof ref.objectNumber !== 'number') return;
      var key = String(ref);
      if (seen[key]) return;
      seen[key] = true;
      var obj = null;
      try { obj = out.context.lookup(ref); } catch (e) { obj = null; }
      if (!obj) return;
      if (obj.getContents && obj.dict) {
        try { out.context.assign(ref, out.context.flateStream('')); }
        catch (e) { /* ignore */ }
      } else if (obj.entries) {
        obj.entries().forEach(function (entry) {
          purgeStreamRef(entry[1], seen);
        });
      }
    };
    var purgeDict = function (dict) {
      var seen = {};
      ['AP', 'A', 'AA'].forEach(function (name) {
        var raw = dict.get(PDFLib.PDFName.of(name));
        if (raw) purgeStreamRef(raw, seen);
      });
      /* 表單欄位值在 Parent 鏈上，一併刪除避免 AcroForm 殘留 */
      var cur = dict, guard = 0;
      while (cur && guard++ < 20) {
        ['V', 'DV'].forEach(function (name) {
          try { cur.delete(PDFLib.PDFName.of(name)); } catch (e) { /* */ }
        });
        cur = lookupDict(out.context, cur, 'Parent', PDFLib);
      }
      dict.entries().slice().forEach(function (entry) {
        var key = entry[0].toString();
        if (key !== '/Type' && key !== '/Subtype')
          dict.delete(entry[0]);
      });
      dict.set(PDFLib.PDFName.of('Rect'),
        out.context.obj([0, 0, 0, 0]));
      dict.set(PDFLib.PDFName.of('F'), PDFLib.PDFNumber.of(2));
    };
    var removedRefs = {};
    var kept = [];
    items.forEach(function (item) {
      var dictRaw = out.context.lookup(item);
      var dict = dictRaw && dictRaw.lookup ? dictRaw : null;
      if (!dict) { kept.push(item); return; }
      var r = rectOf(dict);
      var hit = !r || redactRects.some(function (rr) {
        return RC && RC.intersects(r, rr);
      });
      if (!hit) { kept.push(item); return; }
      removedRefs[String(item)] = true;
      /* 收集被移除註解的原文，供隱藏通道掃描同一串秘密 */
      ['Contents', 'URI', 'V', 'DV'].forEach(function (name) {
        try {
          var v = dict.lookup(PDFLib.PDFName.of(name));
          if (v && v.decodeText) result.secrets.push(v.decodeText());
          else if (v) result.secrets.push(String(v.toString()));
        } catch (e) { /* */ }
      });
      var subtypeObj = dict.lookup(PDFLib.PDFName.of('Subtype'));
      var subtype = subtypeObj && subtypeObj.asString
        ? subtypeObj.asString().replace('/', '') : '';
      if (subtype === 'Widget') {
        var fname = annotFieldName(out.context, dict, PDFLib);
        if (fname && result.fieldNames.indexOf(fname) < 0)
          result.fieldNames.push(fname);
      }
      purgeDict(dict);
      result.removed++;
    });
    /* Popup 本身可能不在框內，但 Parent 已被清除時一併移除 */
    kept = kept.filter(function (item) {
      var dictRaw = out.context.lookup(item);
      var dict = dictRaw && dictRaw.lookup ? dictRaw : null;
      if (!dict) return true;
      var parentRaw = dict.get(PDFLib.PDFName.of('Parent'));
      if (parentRaw && removedRefs[String(parentRaw)]) {
        purgeDict(dict);
        result.removed++;
        return false;
      }
      return true;
    });
    if (result.removed) {
      if (kept.length)
        page.node.set(PDFLib.PDFName.of('Annots'), out.context.obj(kept));
      else page.node.delete(PDFLib.PDFName.of('Annots'));
    }
    return result;
  }

  /* 建立真 AcroForm 欄位（v7 深化）。defs: [{name,fieldType(text/checkbox/dropdown/listbox/
     radiogroup/button/signature),x,y,w,h,page,options,defaultValue,required,readOnly,fontSize,
     multiline,password,comb,maxLength,align,borderColor,bgColor,textColor,borderWidth,
     format,calc,validate,tooltip}] */
  function createSignatureField(doc, PDFLib, name, page, d) {
    var ctx = doc.context;
    var widget = ctx.obj({});
    widget.set(PDFLib.PDFName.of('Type'), PDFLib.PDFName.of('Annot'));
    widget.set(PDFLib.PDFName.of('Subtype'), PDFLib.PDFName.of('Widget'));
    widget.set(PDFLib.PDFName.of('FT'), PDFLib.PDFName.of('Sig'));
    widget.set(PDFLib.PDFName.of('T'), PDFLib.PDFHexString.fromText(name));
    widget.set(PDFLib.PDFName.of('Rect'), ctx.obj([d.x, d.y, d.x + d.w, d.y + d.h]));
    widget.set(PDFLib.PDFName.of('F'), PDFLib.PDFNumber.of(4));
    widget.set(PDFLib.PDFName.of('P'), page.ref);
    var bs = ctx.obj({}); bs.set(PDFLib.PDFName.of('W'), PDFLib.PDFNumber.of(1));
    bs.set(PDFLib.PDFName.of('S'), PDFLib.PDFName.of('S'));
    widget.set(PDFLib.PDFName.of('BS'), bs);
    var mk = ctx.obj({});
    mk.set(PDFLib.PDFName.of('BC'), ctx.obj([0.2, 0.4, 0.9]));
    mk.set(PDFLib.PDFName.of('BG'), ctx.obj([0.95, 0.97, 1]));
    widget.set(PDFLib.PDFName.of('MK'), mk);
    var ref = ctx.register(widget);
    var annots = page.node.lookup(PDFLib.PDFName.of('Annots'));
    if (!annots) { annots = ctx.obj([]); page.node.set(PDFLib.PDFName.of('Annots'), annots); }
    annots.push(ref);
    var acroRef = doc.catalog.lookup(PDFLib.PDFName.of('AcroForm'));
    var acro;
    if (acroRef) { acro = doc.catalog.lookup(PDFLib.PDFName.of('AcroForm'), PDFLib.PDFDict); }
    if (!acro) {
      acro = ctx.obj({}); acro.set(PDFLib.PDFName.of('Fields'), ctx.obj([]));
      doc.catalog.set(PDFLib.PDFName.of('AcroForm'), ctx.register(acro));
    }
    var fields = acro.lookup(PDFLib.PDFName.of('Fields'), PDFLib.PDFArray);
    if (fields) fields.push(ref);
    var sigFlags = acro.lookup(PDFLib.PDFName.of('SigFlags'));
    var cur = sigFlags && sigFlags.asNumber ? sigFlags.asNumber() : 0;
    acro.set(PDFLib.PDFName.of('SigFlags'), PDFLib.PDFNumber.of(cur | 3));
    return ref;
  }
  function rgbArr(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length !== 6) return null;
    var n = parseInt(h, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  function applyFieldAppearance(PDFLib, field, d, context) {
    try {
      var widgets = field.acroField.getWidgets ? field.acroField.getWidgets() : [];
      widgets.forEach(function (w) {
        var dict = w.dict;
        var bs = dict.lookup(PDFLib.PDFName.of('BS'));
        if (!bs) { bs = context.obj({}); dict.set(PDFLib.PDFName.of('BS'), bs); }
        bs.set(PDFLib.PDFName.of('W'), PDFLib.PDFNumber.of(d.borderWidth == null ? 1 : d.borderWidth));
        bs.set(PDFLib.PDFName.of('S'), PDFLib.PDFName.of('S'));
        var mk = dict.lookup(PDFLib.PDFName.of('MK'));
        if (!mk) { mk = context.obj({}); dict.set(PDFLib.PDFName.of('MK'), mk); }
        var bc = rgbArr(d.borderColor), bg = rgbArr(d.bgColor);
        if (bc) mk.set(PDFLib.PDFName.of('BC'), context.obj(bc));
        if (bg) mk.set(PDFLib.PDFName.of('BG'), context.obj(bg));
      });
      if (d.tooltip) field.acroField.dict.set(PDFLib.PDFName.of('TU'), PDFLib.PDFHexString.fromText(d.tooltip));
    } catch (e) { /* 外觀失敗不中斷 */ }
  }
  function createFormFields(doc, PDFLib, font, defs, values) {
    var V7 = global.V7Core || (typeof require !== 'undefined' ? require('./v7-core.js') : null);
    var form = doc.getForm();
    var used = {};
    try { form.getFields().forEach(function (f) { used[f.getName()] = true; }); } catch (e) { /* ignore */ }
    var created = [];
    (defs || []).forEach(function (d) {
      if (d.page == null || d.page < 0 || d.page >= doc.getPageCount()) return;
      var page = doc.getPage(d.page);
      if (!page) return;
      var name = d.name || '欄位';
      if (used[name] && d.fieldType !== 'radiogroup') {
        var n = 2; while (used[name + '_' + n]) n++;
        name = name + '_' + n;
      }
      var val = values && (d.name in values) ? values[d.name] : d.defaultValue;
      try {
        if (d.fieldType === 'signature') {
          createSignatureField(doc, PDFLib, name, page, d);
          used[name] = true; created.push(name); return;
        }
        var field = null;
        var addOpts = { x: d.x, y: d.y, width: d.w, height: d.h, font: font };
        if (d.borderWidth != null) addOpts.borderWidth = d.borderWidth;
        var bc2 = rgbArr(d.borderColor), bg2 = rgbArr(d.bgColor), tc2 = rgbArr(d.textColor);
        if (bc2) addOpts.borderColor = PDFLib.rgb(bc2[0], bc2[1], bc2[2]);
        if (bg2) addOpts.backgroundColor = PDFLib.rgb(bg2[0], bg2[1], bg2[2]);
        if (tc2) addOpts.textColor = PDFLib.rgb(tc2[0], tc2[1], tc2[2]);
        if (d.fieldType === 'checkbox') {
          field = form.createCheckBox(name);
          field.addToPage(page, addOpts);
          if (val === true || val === 'true' || val === '是' || val === 'yes' || val === 'on' || val === '1' || val === 1) field.check();
        } else if (d.fieldType === 'dropdown' || d.fieldType === 'listbox') {
          field = d.fieldType === 'dropdown' ? form.createDropdown(name) : form.createOptionList(name);
          field.addOptions(d.options && d.options.length ? d.options : ['選項1', '選項2']);
          field.addToPage(page, addOpts);
          if (field.setFontSize && d.fontSize) field.setFontSize(d.fontSize);
          if (val && (d.options || []).includes(String(val))) { try { field.select(String(val)); } catch (e) { /* ignore */ } }
        } else if (d.fieldType === 'radiogroup') {
          var existing = null;
          try { existing = form.getRadioGroup(name); } catch (e) { /* ignore */ }
          field = existing || form.createRadioGroup(name);
          field.addOptionToPage(d.option || '選項', page, { x: d.x, y: d.y, width: d.w, height: d.h });
          if (val && val === d.option) { try { field.select(d.option); } catch (e) { /* ignore */ } }
        } else if (d.fieldType === 'button' || d.fieldType === 'image') {
          field = form.createButton(name);
          field.addToPage(d.fieldType === 'image' ? '' : (d.defaultValue || name), page, addOpts);
          if (d.fieldType === 'image') {
            field.acroField.dict.set(PDFLib.PDFName.of('TU'),
              PDFLib.PDFHexString.fromText('圖片欄位（點選更換圖片）'));
          }
        } else if (d.fieldType === 'barcode') {
          field = form.createTextField(name);
          field.addToPage(page, addOpts);
          if (d.fontSize) field.setFontSize(d.fontSize);
          var bcVal = val ? String(val) : (d.defaultValue || '');
          if (bcVal) field.setText(bcVal);
          field.acroField.dict.set(PDFLib.PDFName.of('TU'),
            PDFLib.PDFHexString.fromText('條碼欄位 ' + (d.barcodeFormat || 'code128')));
          /* 條碼外觀直接繪入頁面（值變更後需重新產生外觀） */
          if (bcVal && BarcodeCore) {
            try {
              var enc = BarcodeCore.encode(d.barcodeFormat || 'code128', bcVal);
              if (enc.kind === 'linear' && enc.modules && enc.modules.length) {
                var mw = d.w / enc.modules.length;
                enc.modules.forEach(function (bit, mi) {
                  if (bit) page.drawRectangle({ x: d.x + mi * mw, y: d.y + 4,
                    width: Math.max(0.4, mw), height: Math.max(6, d.h - 14),
                    color: PDFLib.rgb(0, 0, 0) });
                });
              } else if (enc.kind === 'qr' && enc.rows) {
                var cell = Math.min(d.w, d.h) / enc.rows.length;
                enc.rows.forEach(function (row, ry) {
                  row.forEach(function (bit, rx) {
                    if (bit) page.drawRectangle({ x: d.x + rx * cell,
                      y: d.y + d.h - (ry + 1) * cell, width: cell, height: cell,
                      color: PDFLib.rgb(0, 0, 0) });
                  });
                });
              }
            } catch (e) { /* 條碼值不合格式時只留欄位 */ }
          }
        } else {
          field = form.createTextField(name);
          if (d.multiline) field.enableMultiline();
          if (d.password && field.enablePassword) field.enablePassword();
          if (d.comb && field.enableCombing) field.enableCombing();
          if (d.maxLength && field.setMaxLength) field.setMaxLength(d.maxLength);
          if (d.align && field.setAlignment && PDFLib.TextAlignment) {
            field.setAlignment(d.align === 'center' ? PDFLib.TextAlignment.Center :
              d.align === 'right' ? PDFLib.TextAlignment.Right : PDFLib.TextAlignment.Left);
          }
          field.addToPage(page, addOpts);
          if (d.fontSize) field.setFontSize(d.fontSize);
          if (val) field.setText(String(val));
        }
        if (field) {
          if (d.required && field.enableRequired) field.enableRequired();
          if (d.readOnly && field.enableReadOnly) field.enableReadOnly();
          /* 格式/驗證/計算動作（表單 JavaScript）：F=格式、V=驗證、C=計算 */
          if (V7) {
            var fmtJs = d.formatScript || (d.format ? V7.formatScript(d.format) : '');
            var valJs = d.validate || (d.validateExpr ? V7.validateScript(d.validateExpr) : '');
            var calcJs = d.calc || (d.calcExpr ? V7.calcScript(d.calcExpr) : '');
            if (fmtJs) setFieldScript(PDFLib, field, 'F', fmtJs, doc.context);
            if (valJs) setFieldScript(PDFLib, field, 'V', valJs, doc.context);
            if (calcJs) setFieldScript(PDFLib, field, 'C', calcJs, doc.context);
          } else {
            if (d.calc) setFieldScript(PDFLib, field, 'C', d.calc, doc.context);
            if (d.validate) setFieldScript(PDFLib, field, 'V', d.validate, doc.context);
          }
          applyFieldAppearance(PDFLib, field, d, doc.context);
          used[name] = true;
          created.push(name);
        }
      } catch (e) { /* 單一欄位失敗不中斷整份匯出 */ }
    });
    /* 逐欄位更新外觀；簽名欄位無外觀更新（updateFieldAppearances 會壞掉其 Kids） */
    try {
      form.getFields().forEach(function (f) {
        try {
          var ft = f.acroField.dict.lookup(PDFLib.PDFName.of('FT'));
          if (ft && ft.toString() === '/Sig') return;
          if (f.updateAppearances) f.updateAppearances(font);
        } catch (e) { /* ignore */ }
      });
    } catch (e) { /* ignore */ }
    return created;
  }
  function setFieldScript(PDFLib, field, kind, script, context) {
    try {
      var dict = field.acroField.dict;
      var aa = dict.lookup(PDFLib.PDFName.of('AA'));
      if (!aa) { aa = context.obj({}); dict.set(PDFLib.PDFName.of('AA'), aa); }
      aa.set(PDFLib.PDFName.of(kind), context.obj({
        Type: 'Action', S: 'JavaScript', JS: PDFLib.PDFHexString.fromText(script)
      }));
    } catch (e) { /* ignore */ }
  }

  function formatPageText(tpl, pageNo, total, extra) {
    var HF = hfCore();
    if (HF) return HF.expandTemplate(tpl, {
      page: pageNo, total: total, pad: (extra && extra.pad) || 1,
      displayPage: HF.displayPage(extra || {}, pageNo),
      fileName: (extra && extra.fileName) || '',
      title: (extra && extra.title) || '',
      date: extra && extra.date, time: extra && extra.time
    });
    return String(tpl || '')
      .replace(/\{page\}/g, pageNo).replace(/\{total\}/g, total)
      .replace(/\{n\}/g, String(pageNo).padStart((extra && extra.pad) || 1, '0'))
      .replace(/\{date\}/g, new Date().toLocaleDateString('zh-TW'));
  }
  /* #473 浮水印適用頁：pages（明確頁清單，如 [1,3,5]）優先，
     舊資料只有 range [起,訖] 時沿用連續範圍；都沒有＝全部頁。
     pages 為空清單＝範圍清空/無效，沒有任何頁適用，不可落回全部頁
     （Egg W 複驗：範圍打錯字曾靜默套用到全部頁）。
     畫面預覽與存檔寫入共用同一判斷，預覽才不會騙人。 */
  function watermarkApplies(wm, pageNo) {
    if (!wm || !wm.text) return false;
    if (Array.isArray(wm.pages)) return wm.pages.indexOf(pageNo) >= 0;
    return inRange(wm.range, pageNo);
  }
  /* #473 浮水印中心點（PDF pt，左下原點）：預覽與寫入共用同一組座標。
     平鋪格點沿用既有間距（x 自 120 起每 320、y 自 80 起每 220）。 */
  function watermarkCenters(wm, pageW, pageH) {
    if (!wm || !wm.tile) return [[pageW / 2, pageH / 2]];
    var pts = [];
    for (var yy = 80; yy < pageH; yy += 220)
      for (var xx = 120; xx < pageW; xx += 320) pts.push([xx, yy]);
    return pts.length ? pts : [[pageW / 2, pageH / 2]];
  }
  function drawWatermark(page, font, PDFLib, wm, pageNo, total) {
    var size = page.getSize();
    var text = formatPageText(wm.text, pageNo, total);
    var fs = Math.min(500, Math.max(1, wm.size || 48));
    var tw = font.widthOfTextAtSize(text, fs);
    var op = Math.min(1, Math.max(0, wm.opacity == null ? 0.18 : wm.opacity));
    var color = hexToRgb(PDFLib, wm.color || '#888888');
    var rot = wm.rotation == null ? 45 : wm.rotation;
    var rad = rot * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    /* 以文字中心為旋轉軸置於中心點（舊版以左端基線為軸，45 度時
       整段偏離中心，與畫面預覽對不起來 #473）。基線下移約 0.35em
       使字身垂直置中，與預覽 textBaseline=middle 一致。 */
    watermarkCenters(wm, size.width, size.height).forEach(function (c) {
      page.drawText(text, {
        x: c[0] - cos * tw / 2 + sin * fs * 0.35,
        y: c[1] - sin * tw / 2 - cos * fs * 0.35,
        size: fs, font: font, color: color, opacity: op,
        rotate: PDFLib.degrees(rot) });
    });
  }
  /* 頁首/頁尾/頁碼寫入：每段包標記內容（/Artifact + /PWDHF kind），
     「全部移除」與重新加入時只刪自己寫的段落。邊距 mm（舊資料無邊距
     時沿用原固定位置：左右 36pt、頁首距頂 30pt、頁尾距底 24pt）。 */
  function drawHeaderFooter(page, font, PDFLib, hf, pageNo, total) {
    var size = page.getSize();
    var fs = hf.size || 11;
    var color = hexToRgb(PDFLib, hf.color || '#555555');
    var HF = hfCore();
    var mg = hf.marginsMm ? {
      left: HF.mmToPt(hf.marginsMm.left), right: HF.mmToPt(hf.marginsMm.right),
      top: HF.mmToPt(hf.marginsMm.top), bottom: HF.mmToPt(hf.marginsMm.bottom)
    } : { left: 36, right: 36, top: 30 - fs, bottom: 24 };
    var kind = hf.kind === 'pageNumber' ? 'pageNumber' : 'headerFooter';
    var put = function (tpl, y, align, subtype) {
      if (!tpl) return;
      putText(formatPageText(tpl, pageNo, total, hf), y, align, subtype);
    };
    /* 已展開的文字直接寫入（Bates 前綴是字面文字，不展開代碼），
       同樣包 /PWDHF 標記，重新加入取代、全部移除才移除得掉 */
    var putText = function (text, y, align, subtype) {
      if (!text) return;
      var tw = font.widthOfTextAtSize(text, fs);
      var x = align === 'left' ? mg.left
        : align === 'right' ? size.width - mg.right - tw
        : (size.width - tw) / 2;
      try {
        page.pushOperators(PDFLib.PDFOperator.of(
          PDFLib.PDFOperatorNames.BeginMarkedContentSequence,
          [PDFLib.PDFName.of('Artifact'), page.doc.context.obj({
            Type: 'Pagination', Subtype: subtype, PWDHF: PDFLib.PDFString.of(kind)
          })]));
      } catch (e) { /* 標記失敗仍畫文字（移除時退回存檔前旗標） */ }
      if (hf.italic && PDFLib.concatTransformationMatrix) {
        page.pushOperators(PDFLib.pushGraphicsState(),
          PDFLib.concatTransformationMatrix(1, 0, 0.25, 1, -0.25 * y, 0));
      }
      page.drawText(text, { x: x, y: y, size: fs, font: font, color: color });
      if (hf.bold) page.drawText(text, { x: x + Math.max(0.3, fs * 0.03), y: y, size: fs, font: font, color: color });
      if (hf.italic && PDFLib.concatTransformationMatrix)
        page.pushOperators(PDFLib.popGraphicsState());
      try { page.pushOperators(PDFLib.endMarkedContent()); } catch (e) { /* ignore */ }
    };
    var hy = size.height - mg.top - fs;
    put(hf.headerLeft, hy, 'left', 'Header');
    put(hf.headerCenter, hy, 'center', 'Header');
    put(hf.headerRight, hy, 'right', 'Header');
    put(hf.footerLeft, mg.bottom, 'left', 'Footer');
    put(hf.footerCenter, mg.bottom, 'center', 'Footer');
    put(hf.footerRight, mg.bottom, 'right', 'Footer');
    if (hf.batesPrefix) {
      var bt = HF && HF.batesText ? HF.batesText(hf, pageNo)
        : hf.batesPrefix + String((hf.batesStart == null ? 1 : hf.batesStart) + pageNo - 1)
            .padStart(hf.pad || 6, '0');
      putText(bt, mg.bottom + fs + 6, 'right', 'Footer');
    }
  }

  /* 讀頁面內容串流文字（Contents 可能是 ref、ref 陣列或直接串流物件） */
  function pageContentTexts(doc, page, PDFLib) {
    var contentsRaw = page.node.get(PDFLib.PDFName.of('Contents'));
    if (!contentsRaw) return [];
    var contents = doc.context.lookup(contentsRaw);
    var refs = [];
    if (contents && contents.asArray) contents.asArray().forEach(function (r) { refs.push(r); });
    else refs.push(contentsRaw);
    return refs.map(function (ref, ri) {
      var stream = null, decoded = null;
      try { stream = doc.context.lookup(ref); } catch (e) { stream = null; }
      if (stream && PDFLib.decodePDFRawStream) {
        try { decoded = PDFLib.decodePDFRawStream(stream).decode(); }
        catch (e) { decoded = null; }
      }
      var text = null;
      if (decoded) {
        text = '';
        for (var bi = 0; bi < decoded.length; bi += 8192)
          text += String.fromCharCode.apply(null, decoded.subarray(bi, bi + 8192));
      }
      return { ref: ref, index: ri, contents: contents, text: text };
    });
  }
  function writePageContentText(doc, page, entry, newText, PDFLib) {
    if (entry.ref && typeof entry.ref.objectNumber === 'number') {
      doc.context.assign(entry.ref, doc.context.flateStream(newText));
    } else {
      var newRef = doc.context.register(doc.context.flateStream(newText));
      if (entry.contents && entry.contents.asArray && entry.contents.set)
        entry.contents.set(entry.index, newRef);
      else page.node.set(PDFLib.PDFName.of('Contents'), newRef);
    }
  }
  /* 移除本程式寫入的頁首/頁尾/頁碼標記段落。kind 省略=兩種都移除。
     回傳移除段數；解不開的串流不動（誠實保留）。 */
  function stripHeaderFooterFromPage(doc, page, PDFLib, kind) {
    var HF = hfCore(); if (!HF) return 0;
    var removed = 0;
    pageContentTexts(doc, page, PDFLib).forEach(function (entry) {
      if (entry.text == null) return;
      var r = HF.stripMarked(entry.text, kind);
      if (r.removed) {
        writePageContentText(doc, page, entry, r.text, PDFLib);
        removed += r.removed;
      }
    });
    return removed;
  }
  function pageHasHeaderFooter(doc, page, PDFLib, kind) {
    var HF = hfCore(); if (!HF) return false;
    return pageContentTexts(doc, page, PDFLib).some(function (entry) {
      return entry.text != null && HF.hasMarked(entry.text, kind);
    });
  }
  /* 對整份 PDF bytes 移除標記（全部移除立即套用到目前文件用）。
     回傳 {bytes, removed}；無標記時 bytes 原樣回傳。 */
  async function removeHeaderFooterFromBytes(opts) {
    var PDFLib = opts.PDFLib;
    var doc = await PDFLib.PDFDocument.load(opts.bytes, { ignoreEncryption: true });
    /* 加密文件：內容串流解不開、存檔又會默默解密，原樣回傳並明說，
       不要讓畫面誤報「沒有可移除的」 */
    if (doc.isEncrypted) return { bytes: opts.bytes, removed: 0, encrypted: true };
    var removed = 0;
    doc.getPages().forEach(function (page) {
      removed += stripHeaderFooterFromPage(doc, page, PDFLib, opts.kind);
    });
    if (!removed) return { bytes: opts.bytes, removed: 0 };
    return { bytes: await doc.save(), removed: removed };
  }
  async function hasHeaderFooterInBytes(opts) {
    var PDFLib = opts.PDFLib;
    var doc = await PDFLib.PDFDocument.load(opts.bytes, { ignoreEncryption: true });
    return doc.getPages().some(function (page) {
      return pageHasHeaderFooter(doc, page, PDFLib, opts.kind);
    });
  }
  /* 縮小頁面內容避免被頁首頁尾覆蓋：既有內容等比縮進邊距框內。
     在畫頁首頁尾「之前」呼叫，只縮當時已存在的內容串流。 */
  function shrinkPageContent(page, PDFLib, marginsMm) {
    var HF = hfCore(); if (!HF || !marginsMm || !page.scaleContent) return false;
    var size = page.getSize();
    var ml = HF.mmToPt(marginsMm.left), mr = HF.mmToPt(marginsMm.right);
    var mt = HF.mmToPt(marginsMm.top), mb = HF.mmToPt(marginsMm.bottom);
    var availW = size.width - ml - mr, availH = size.height - mt - mb;
    if (availW < 36 || availH < 36) return false;
    var s = Math.min(availW / size.width, availH / size.height);
    if (s >= 0.999) return false;
    try {
      page.scaleContent(s, s);
      page.translateContent(ml + (availW - size.width * s) / 2,
        mb + (availH - size.height * s) / 2);
      return true;
    } catch (e) { return false; }
  }
  function hfAppliesTo(hf, pageNo) {
    if (!hf) return false;
    if (Array.isArray(hf.pages)) return hf.pages.indexOf(pageNo) >= 0;
    return inRange(hf.range, pageNo);
  }

  /* 寫入書籤大綱。items: [{title,page(outIndex),depth}] */
  function writeOutline(doc, PDFLib, items) {
    if (!items || !items.length) return;
    var context = doc.context;
    var nodes = items.map(function (it) {
      return { title: it.title, page: Math.max(0, Math.min(doc.getPageCount() - 1, it.page || 0)), depth: it.depth || 0, zoom: it.zoom || null, y: (typeof it.y === 'number' && isFinite(it.y)) ? it.y : null, actionUrl: it.actionUrl || null, children: [], parent: null };
    });
    var roots = [], stack = [];
    nodes.forEach(function (node) {
      while (stack.length && stack[stack.length - 1].depth >= node.depth) stack.pop();
      if (stack.length) { node.parent = stack[stack.length - 1]; node.parent.children.push(node); }
      else roots.push(node);
      stack.push(node);
    });
    var countDesc = function (node) {
      return node.children.reduce(function (s, c) { return s + 1 + countDesc(c); }, 0);
    };
    var outlineRef = context.nextRef();
    var makeRef = function (node) {
      node.ref = context.nextRef();
      node.children.forEach(makeRef);
    };
    roots.forEach(makeRef);
    var assign = function (siblings, parentRef) {
      siblings.forEach(function (node, i) {
        var dict = context.obj({});
        dict.set(PDFLib.PDFName.of('Title'), PDFLib.PDFHexString.fromText(node.title));
        dict.set(PDFLib.PDFName.of('Parent'), parentRef);
        if (node.actionUrl) {
          dict.set(PDFLib.PDFName.of('A'), context.obj({ Type: 'Action', S: 'URI', URI: PDFLib.PDFString.of(node.actionUrl) }));
        } else {
          dict.set(PDFLib.PDFName.of('Dest'), context.obj([doc.getPage(node.page).ref, PDFLib.PDFName.of('XYZ'), null, node.y != null ? PDFLib.PDFNumber.of(node.y) : null, node.zoom ? PDFLib.PDFNumber.of(node.zoom) : null]));
        }
        if (i > 0) dict.set(PDFLib.PDFName.of('Prev'), siblings[i - 1].ref);
        if (i < siblings.length - 1) dict.set(PDFLib.PDFName.of('Next'), siblings[i + 1].ref);
        if (node.children.length) {
          dict.set(PDFLib.PDFName.of('First'), node.children[0].ref);
          dict.set(PDFLib.PDFName.of('Last'), node.children[node.children.length - 1].ref);
          dict.set(PDFLib.PDFName.of('Count'), PDFLib.PDFNumber.of(countDesc(node)));
        }
        context.assign(node.ref, dict);
        assign(node.children, node.ref);
      });
    };
    assign(roots, outlineRef);
    var outlineDict = context.obj({});
    outlineDict.set(PDFLib.PDFName.of('Type'), PDFLib.PDFName.of('Outlines'));
    outlineDict.set(PDFLib.PDFName.of('First'), roots[0].ref);
    outlineDict.set(PDFLib.PDFName.of('Last'), roots[roots.length - 1].ref);
    outlineDict.set(PDFLib.PDFName.of('Count'), PDFLib.PDFNumber.of(nodes.length));
    context.assign(outlineRef, outlineDict);
    doc.catalog.set(PDFLib.PDFName.of('Outlines'), outlineRef);
    doc.catalog.set(PDFLib.PDFName.of('PageMode'), PDFLib.PDFName.of('UseOutlines'));
  }

  /* 組裝輸出 PDF。opts 見 README；v2 新增：
     watermark, headerFooter, flattenForms, bookmarks, attachments:[{name,bytes}],
     sanitize, optimize, encrypt:{userPassword,ownerPassword,permissions},
     pages[i]: crop, imageDataUrl, ocrWords, background, transition */
  /* #151 表單 XObject 內文字殘留偵測：頁首/頁尾等文字常藏在 Form
     XObject 裡，頁面內容串流改寫刪不到（且 form 多頁共享、不能直接
     改寫，否則其他頁跟著消失）。偵測到墨跡與譯文框重疊就記為殘留，
     呼叫端保留遮蓋，存檔重開（與其他閱讀器）只見譯文。 */
  function streamLatin1(out, stream, PDFLib) {
    if (!stream || !PDFLib.decodePDFRawStream) return null;
    var decoded;
    try { decoded = PDFLib.decodePDFRawStream(stream).decode(); }
    catch (e) { return null; }
    var text = '';
    for (var i = 0; i < decoded.length; i += 8192)
      text += String.fromCharCode.apply(null, decoded.subarray(i, i + 8192));
    return text;
  }
  function matMul(m, n) { // m ∘ n（先 n 後 m），PDF 矩陣 [a b c d e f]
    return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
      m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
      m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  }
  function transformRect(rect, m) {
    var pts = [[rect.x, rect.y], [rect.x + rect.w, rect.y],
      [rect.x, rect.y + rect.h], [rect.x + rect.w, rect.y + rect.h]]
      .map(function (p) {
        return [m[0] * p[0] + m[2] * p[1] + m[4],
                m[1] * p[0] + m[3] * p[1] + m[5]];
      });
    var xs = pts.map(function (p) { return p[0]; });
    var ys = pts.map(function (p) { return p[1]; });
    return { x: Math.min.apply(null, xs), y: Math.min.apply(null, ys),
      w: Math.max.apply(null, xs) - Math.min.apply(null, xs),
      h: Math.max.apply(null, ys) - Math.min.apply(null, ys) };
  }
  /* xobjectDicts：由內而外的 XObject 字典鏈（form 自身 Resources
     優先，查不到退回外層 form／頁面 Resources——巢狀 form 常不帶
     Resources，名稱要靠頁面字典解析，審查 B2）。
     Fail-closed（審查 B2）：查不到物件、Subtype 無法確認為
     Image/Form、解碼失敗、巢狀過深或循環引用時，一律記殘留，
     呼叫端保留遮蓋並警告；只有確認是 Image 或已完整解析 form
     且墨跡不重疊時才不記。寧可多畫遮蓋，不可誤判全刪成功。 */
  function markFormTextRemaining(out, placements, xobjectDicts, eraseRects,
      eraseRectAnn, remainingPerAnn, PDFLib, depth, seen) {
    if (!placements || !placements.length) return;
    var markAll = function () {
      var done = {};
      eraseRectAnn.forEach(function (ai) {
        if (!done[ai]) { done[ai] = true; remainingPerAnn[ai]++; }
      });
    };
    if (depth > 5) { markAll(); return; }
    placements.forEach(function (pl) {
      try {
      var ref = null;
      (xobjectDicts || []).forEach(function (dict) {
        if (ref || !dict || !dict.get) return;
        try { ref = dict.get(PDFLib.PDFName.of(pl.name)); } catch (e) { /* */ }
      });
      if (!ref) { markAll(); return; }
      var stream = out.context.lookup(ref);
      if (!stream || !stream.dict) { markAll(); return; }
      /* Subtype 可能是間接物件，須 lookup 後再判（審查 B2） */
      var subtypeObj = stream.dict.get(PDFLib.PDFName.of('Subtype'));
      var subtype = subtypeObj ? out.context.lookup(subtypeObj) : null;
      var subtypeStr = subtype ? subtype.toString() : '';
      if (subtypeStr === '/Image') return; // 確認是圖片，無文字
      if (subtypeStr !== '/Form') { markAll(); return; }
      var key = String(ref);
      if (seen[key]) { markAll(); return; } // 循環引用：深層文字查不完
      var text = streamLatin1(out, stream, PDFLib);
      if (text == null || !ContentRewrite.parseOps) { markAll(); return; }
      var matrix = [1, 0, 0, 1, 0, 0];
      var mObj = stream.dict.get(PDFLib.PDFName.of('Matrix'));
      if (mObj) {
        var mArr = out.context.lookup(mObj);
        if (!mArr || !mArr.asArray || mArr.asArray().length < 6) {
          markAll(); return; // Matrix 查不到：墨跡位置不可信
        }
        var badMatrix = false;
        matrix = mArr.asArray().slice(0, 6).map(function (n) {
          var v = out.context.lookup(n);
          if (!v || !v.asNumber) { badMatrix = true; return 0; }
          return v.asNumber();
        });
        if (badMatrix) { markAll(); return; }
      }
      var toPage = matMul(pl.ctm || [1, 0, 0, 1, 0, 0], matrix);
      var ops = ContentRewrite.parseOps(text);
      var nested = [];
      ops.forEach(function (op) {
        if (op.name === 'Do') {
          var nameTok = op.operands.filter(function (o) {
            return o.type === 'name'; })[0];
          if (nameTok) nested.push({ name: nameTok.value,
            ctm: matMul(toPage, op.ctm) });
          return;
        }
        if (!op.hasInk || !op.textBbox) return;
        var bbox = transformRect(op.textBbox, toPage);
        eraseRects.forEach(function (r, ri) {
          var iw = Math.min(bbox.x + bbox.w, r.x + r.w) - Math.max(bbox.x, r.x);
          var ih = Math.min(bbox.y + bbox.h, r.y + r.h) - Math.max(bbox.y, r.y);
          if (iw > 2 && ih > bbox.h * 0.3)
            remainingPerAnn[eraseRectAnn[ri]]++;
        });
      });
      if (nested.length) {
        var nestedXo = null;
        try {
          var resObj = stream.dict.get(PDFLib.PDFName.of('Resources'));
          var res = resObj ? out.context.lookup(resObj) : null;
          nestedXo = res && res.lookup
            ? res.lookup(PDFLib.PDFName.of('XObject')) : null;
        } catch (e) { nestedXo = null; }
        var seen2 = Object.assign({}, seen); seen2[key] = true;
        /* 自身 Resources 查不到時退回外層字典鏈（審查 B2） */
        markFormTextRemaining(out, nested,
          [nestedXo].concat(xobjectDicts || []), eraseRects,
          eraseRectAnn, remainingPerAnn, PDFLib, depth + 1, seen2);
      }
      } catch (e) { markAll(); }
    });
  }

  /* v5 真改寫：移除編輯區塊的舊文字運算子、底層替換既有圖片 XObject。
     回傳 { erasedAnns:Set(ann), replacedAnns:Set(ann) }；失敗時保留遮蓋並警告。
     #151：erasedAnns 只收「有刪到且無殘留」的區塊；刪一半或表單物件
     內還有字時不算成功，繪製端會畫遮蓋，避免存檔重開中英疊字。 */
  async function trueRewritePage(out, page, pg, PDFLib, onWarning) {
    var result = { erasedAnns: new Set(), replacedAnns: new Set(),
      erasedStrings: [] };
    var RC = redactCore();
    var redactRects = RC ? RC.redactRectsOf(pg.anns || []) : [];
    /* #124 fail-closed：有遮蔽框卻無法真移除時拒絕匯出，
       不可退回只畫黑框讓原文留在檔案裡。圖片頁的像素同理，
       必須先套用遮蔽（重新光柵化塗黑）才能存檔。 */
    var redactFail = function () {
      throw new Error('遮蔽範圍內含圖片或表單物件，無法直接真移除；' +
        '請先用「保護 → 套用遮蔽」永久移除後再存檔。');
    };
    if (redactRects.length && pg.imageDataUrl) redactFail();
    if (!ContentRewrite || pg.blank || pg.imageDataUrl) {
      if (redactRects.length && !pg.blank) redactFail();
      return result;
    }
    var anns = pg.anns || [];
    var eraseAnns = anns.filter(function (a) {
      if ((a.type === 'textblock' && a.cover !== false) || a.type === 'cover')
        return true;
      /* #435 重開還原且已修改的表格：舊向量文字真移除，
         不只白底遮蓋（擷取仍讀得到舊字）。框線/底色由繪製端白底遮。 */
      if (a.type === 'table' && a._restoredRect && a._restoredData) {
        var TC2 = tableCore();
        return TC2 && !TC2.dataEquals(a, a._restoredData);
      }
      /* #472 重開還原且已修改/移動的圖章：舊處文字真移除，
         邊框向量在下方一併真刪，不只白底遮蓋。 */
      if (a.type === 'stamp' && a._restoredRect && a._restoredData)
        return !stampDataEquals(a, a._restoredData);
      return false;
    });
    /* #415 未編輯不底層替換 */
    var imageAnns = anns.filter(function (a) { return a.type === 'imageedit' && a.orig && a.dataUrl && !isUneditedImageEdit(a); });
    var vectorEdits = pg.vectorEdits || [];
    if (!eraseAnns.length && !imageAnns.length && !vectorEdits.length &&
        !redactRects.length) return result;
    /* Contents 可能是 ref、ref 陣列，或直接串流物件（#151：直接
       物件時 assign(ref) 寫不回去、改寫 silently 失效卻回報已刪）。
       取原始 entry 區分，寫回時直接物件改註冊新 ref 並更新頁面。 */
    var contentsRaw = page.node.get(PDFLib.PDFName.of('Contents'));
    if (!contentsRaw) return result;
    var contents = out.context.lookup(contentsRaw);
    var refs = [];
    if (contents && contents.asArray)
      contents.asArray().forEach(function (r) { refs.push(r); });
    else refs.push(contentsRaw);
    // 每個編輯區塊同時擦原文處（eraseRect）與目前位置，避免拖移後原文殘留（#53）
    var eraseRects = [], eraseRectAnn = [];
    /* #472 還原圖章改/刪：舊邊框向量也要真刪，收集舊矩形；
       完全落在矩形內的向量形狀（雙框/底色/虛線段）一併移除，
       穿出矩形的原內容線條 bbox 較大、不受影響。 */
    var vectorEraseRects = [];
    eraseAnns.forEach(function (a, ai) {
      if (a.type === 'table' || a.type === 'stamp') {
        eraseRects.push(a._restoredRect); eraseRectAnn.push(ai);
        if (a.type === 'stamp') vectorEraseRects.push(a._restoredRect);
        return;
      }
      if (a._eraseRestored)
        vectorEraseRects.push({ x: a.x, y: a.y, w: a.w, h: a.h });
      if (a.eraseRect) { eraseRects.push(a.eraseRect); eraseRectAnn.push(ai); }
      eraseRects.push({ x: a.x, y: a.y, w: a.w, h: a.h }); eraseRectAnn.push(ai);
    });
    var adjusts = imageAnns.map(function (a) {
      return { ann: a, orig: a.orig, rect: { x: a.x, y: a.y, w: a.w, h: a.h }, rotation: a.rotation || 0 };
    });
    var erasedPerRect = eraseAnns.map(function () { return 0; });
    var remainingPerAnn = eraseAnns.map(function () { return 0; });
    var placements = [];
    var vectorOffset = 0, vectorApplied = 0;
    for (var ri = 0; ri < refs.length; ri++) {
      var stream = null;
      try { stream = out.context.lookup(refs[ri]); } catch (e) { stream = null; }
      var decoded = null;
      if (stream && PDFLib.decodePDFRawStream) {
        try { decoded = PDFLib.decodePDFRawStream(stream).decode(); }
        catch (e) { decoded = null; }
      }
      if (!decoded) {
        /* pdf-lib 本次匯出新畫的內容串流（PDFContentStream）不是
           PDFRawStream，decodePDFRawStream 解不開；其內容只有
           已清除過的表單值/壓平註解（框內不畫），遮蔽時可跳過，
           不可拿 getContents 的壓縮位元組當原文改寫（會損壞
           串流、後續註解消失，#124 實測）。 */
        if (redactRects.length && stream && stream.getUnencodedContents)
          continue;
        /* 內容串流解不開：無法確認舊文字已刪光，記殘留保留
           遮蓋警告（fail-closed，審查 B2），不可當作沒事。
           有遮蔽框時更不可放行，直接拒絕匯出（#124）。 */
        if (redactRects.length) redactFail();
        eraseAnns.forEach(function (a, ai) { remainingPerAnn[ai]++; });
        continue;
      }
      var text = '';
      for (var bi = 0; bi < decoded.length; bi += 8192) {
        text += String.fromCharCode.apply(null, decoded.subarray(bi, bi + 8192));
      }
      var rw = ContentRewrite.rewriteContent(text, { eraseRects: eraseRects,
        strictEraseRects: redactRects, imageAdjusts: adjusts });
      /* #124：遮蔽框內有圖片/表單物件或 inline image 時，物件
         本身仍在檔案裡可擷取，拒絕匯出並引導先套用遮蔽。 */
      if (redactRects.length &&
          ((rw.strictPlacements || []).length || rw.inlineImages > 0))
        redactFail();
      (rw.erasedStrings || []).forEach(function (s) {
        result.erasedStrings.push(s);
      });
      rw.erasedPerRect.forEach(function (n, i) { erasedPerRect[eraseRectAnn[i]] += n; });
      (rw.remainingPerRect || []).forEach(function (n, i) {
        remainingPerAnn[eraseRectAnn[i]] += n;
      });
      (rw.imagePlacements || []).forEach(function (pl) { placements.push(pl); });
      var newText = rw.content;
      /* v8：原有向量形狀底層改寫（刪除/改色/線寬/移動/改點）。
         索引為整頁跨內容串流的解析順序；逐串流以 offset 對應。 */
      if ((vectorEdits.length || vectorEraseRects.length ||
          redactRects.length) && V8Core) {
        var pageShapes = V8Core.parseVectorPaths(newText);
        var shapeCount = pageShapes.length;
        var localEdits = vectorEdits
          .filter(function (e) { return e.index >= vectorOffset && e.index < vectorOffset + shapeCount; })
          .map(function (e) { return Object.assign({}, e, { index: e.index - vectorOffset }); });
        /* #472 圖章舊邊框真刪：與使用者向量編輯同批套用，
           索引以同一份解析為準，避免刪完邊框後索引位移。 */
        if (vectorEraseRects.length) {
          var haveEdit = {};
          localEdits.forEach(function (e) { haveEdit[e.index] = true; });
          pageShapes.forEach(function (sh) {
            if (haveEdit[sh.index] || sh.hasClip || !sh.bbox) return;
            var inside = vectorEraseRects.some(function (r) {
              return sh.bbox[0] >= r.x - 2 && sh.bbox[1] >= r.y - 2 &&
                sh.bbox[0] + sh.bbox[2] <= r.x + r.w + 2 &&
                sh.bbox[1] + sh.bbox[3] <= r.y + r.h + 2;
            });
            if (inside) localEdits.push({ index: sh.index, delete: true });
          });
        }
        /* #124 遮蔽框內的向量形狀（可能是字形路徑）大多落在
           框內就真刪；穿出框外的長線條（表格框線等）保留，
           黑框蓋住框內段落即可，不整條刪掉破壞框外內容。 */
        if (redactRects.length) {
          var haveEdit2 = {};
          localEdits.forEach(function (e) { haveEdit2[e.index] = true; });
          pageShapes.forEach(function (sh) {
            if (haveEdit2[sh.index] || sh.hasClip || !sh.bbox) return;
            var area = Math.max(1, sh.bbox[2] * sh.bbox[3]);
            var mostly = redactRects.some(function (r) {
              var iw = Math.min(sh.bbox[0] + sh.bbox[2], r.x + r.w) -
                Math.max(sh.bbox[0], r.x);
              var ih = Math.min(sh.bbox[1] + sh.bbox[3], r.y + r.h) -
                Math.max(sh.bbox[1], r.y);
              return iw > 0 && ih > 0 && (iw * ih) / area >= 0.8;
            });
            if (mostly) localEdits.push({ index: sh.index, delete: true });
          });
        }
        if (localEdits.length) {
          var vr = V8Core.rewriteVectorShapes(newText, localEdits);
          newText = vr.content;
          vectorApplied += Math.min(vr.applied,
            vectorEdits.filter(function (e) {
              return e.index >= vectorOffset &&
                e.index < vectorOffset + shapeCount;
            }).length);
        }
        vectorOffset += shapeCount;
      }
      if (newText !== text) {
        if (refs[ri] && typeof refs[ri].objectNumber === 'number') {
          out.context.assign(refs[ri], out.context.flateStream(newText));
        } else {
          var newRef = out.context.register(out.context.flateStream(newText));
          if (contents && contents.asArray && contents.set) contents.set(ri, newRef);
          else page.node.set(PDFLib.PDFName.of('Contents'), newRef);
        }
      }
    }
    if (vectorEdits.length && vectorApplied < vectorEdits.length && onWarning) {
      onWarning('有 ' + (vectorEdits.length - vectorApplied) +
        ' 個向量形狀編輯無法套用到內容串流（可能在表單物件內），已略過。');
    }
    result.vectorApplied = vectorApplied;
    /* #406 向量不透明度 /PWDVnn gs 需要頁面 ExtGState 資源，
       否則閱讀器找不到名稱會忽略（存檔看似沒改）。 */
    var opNames = {};
    vectorEdits.forEach(function (e) {
      if (e.opacity != null && e.opacity < 0.999)
        opNames['PWDV' + Math.round(Math.max(0, Math.min(1, e.opacity)) * 100)] =
          Math.max(0, Math.min(1, e.opacity));
    });
    if (Object.keys(opNames).length) {
      try {
        var res = page.node.Resources();
        if (!res) {
          res = out.context.obj({});
          page.node.set(PDFLib.PDFName.of('Resources'), res);
        }
        var egs = res.lookup(PDFLib.PDFName.of('ExtGState'));
        if (!egs || !egs.set) {
          egs = out.context.obj({});
          res.set(PDFLib.PDFName.of('ExtGState'), egs);
        }
        Object.keys(opNames).forEach(function (name) {
          egs.set(PDFLib.PDFName.of(name), out.context.obj({
            Type: 'ExtGState', CA: opNames[name], ca: opNames[name]
          }));
        });
      } catch (e) {
        if (onWarning) onWarning('向量不透明度資源寫入失敗：' + e.message);
      }
    }
    var xobjects = null;
    try {
      var resources = page.node.Resources();
      xobjects = resources && resources.lookup(PDFLib.PDFName.of('XObject'));
    } catch (e) { xobjects = null; }
    if (eraseAnns.length)
      markFormTextRemaining(out, placements, [xobjects], eraseRects,
        eraseRectAnn, remainingPerAnn, PDFLib, 0, {});
    eraseAnns.forEach(function (a, i) {
      if (erasedPerRect[i] > 0 && remainingPerAnn[i] === 0)
        result.erasedAnns.add(a);
      else if (a.type === 'table' || a.type === 'stamp' || a._eraseRestored) {
        /* 無文字表格/圖片圖章不警告，白底遮舊框線/圖片 */ }
      else if (onWarning) onWarning(erasedPerRect[i] > 0
        ? '有一處編輯區塊的舊文字只移除一部分（其餘可能在表單物件內或與鄰欄同行），已保留遮蓋避免新舊疊字；機密內容請用遮蔽。'
        : '有一處編輯區塊的舊文字無法自底層移除（可能是表單物件內文字），已保留遮蓋；機密內容請用遮蔽。');
    });
    for (var ai = 0; ai < adjusts.length; ai++) {
      var adj = adjusts[ai];
      if (!adj._matchedName || !xobjects) continue;
      try {
        var oldRef = xobjects.get(PDFLib.PDFName.of(adj._matchedName));
        if (!oldRef) continue;
        var bytes = dataUrlToBytes(adj.ann.dataUrl);
        var embedded = /image\/png/.test(adj.ann.dataUrl)
          ? await out.embedPng(bytes) : await out.embedJpg(bytes);
        if (embedded.embedder && embedded.embedder.embedIntoContext) {
          await embedded.embedder.embedIntoContext(out.context, embedded.ref);
        }
        var newStream = out.context.lookup(embedded.ref);
        // 複製新圖串流指派到舊 ref：舊圖資料真正被取代
        // （同一串流物件掛兩個 ref 會讓 writer 失敗，必須複製）
        var rawBytes = PDFLib.decodePDFRawStream(newStream).decode();
        var filterName = '';
        var filterObj = newStream.dict.get(PDFLib.PDFName.of('Filter'));
        if (filterObj) filterName = filterObj.toString();
        var clone = filterName.indexOf('DCTDecode') >= 0
          ? out.context.stream(rawBytes)
          : out.context.flateStream(rawBytes);
        newStream.dict.entries().forEach(function (entry) {
          var key = entry[0].toString().replace(/^\//, '');
          if (['Length', 'Filter', 'DecodeParms'].indexOf(key) < 0) {
            clone.dict.set(entry[0], entry[1]);
          }
        });
        if (filterName.indexOf('DCTDecode') >= 0) {
          clone.dict.set(PDFLib.PDFName.of('Filter'), PDFLib.PDFName.of('DCTDecode'));
        }
        out.context.assign(oldRef, clone);
        result.replacedAnns.add(adj.ann);
      } catch (e) {
        if (onWarning) onWarning('既有圖片底層替換失敗，已改用遮蓋方式：' + e.message);
      }
    }
    return result;
  }

  /* #435 表格/#472 圖章物件往返：內容向量之外，物件資料存文件
     目錄 PieceInfo，重開可整張/整顆再編輯刪除。壓平/清理模式
     不嵌入（定版不可再編輯）。兩種物件共用同一 PieceInfo，
     不可互相覆蓋。 */
  function embedTables(out, PDFLib, opts, indices, effPages) {
    if (opts.flattenAll || opts.sanitize) return 0;
    var TC = tableCore();
    var tables = [], stamps = [];
    indices.forEach(function (idx, k) {
      /* #124 用遮蔽清除後的頁面，框內表格/圖章資料不嵌入 */
      var pg = (effPages || opts.pages)[idx];
      (pg.anns || []).forEach(function (a) {
        if (a.type === 'table' && TC)
          tables.push({ page: k, ann: TC.serialize(a) });
        /* 圖片圖章 dataUrl 過大就不嵌入（避免檔案膨脹），
           該圖章重開維持一般圖片內容、誠實限制見 PR。 */
        if (a.type === 'stamp' && validStampData(a) &&
            (!a.dataUrl || a.dataUrl.length <= 4000000))
          stamps.push({ page: k, ann: serializeStamp(a) });
      });
    });
    if (!tables.length && !stamps.length) return 0;
    var piece = out.context.obj({});
    var put = function (name, kind, key, list) {
      if (!list.length) return;
      var payload = { app: 'PWD-Editor', kind: kind, version: 1 };
      payload[key] = list;
      var json = JSON.stringify(payload);
      var entry = out.context.obj({});
      entry.set(PDFLib.PDFName.of('Version'), PDFLib.PDFNumber.of(1));
      entry.set(PDFLib.PDFName.of('Data'),
        PDFLib.PDFHexString.fromText(json));
      piece.set(PDFLib.PDFName.of(name), entry);
    };
    put('PWDTable', 'tables', 'tables', tables);
    put('PWDStamp', 'stamps', 'stamps', stamps);
    out.catalog.set(PDFLib.PDFName.of('PieceInfo'), piece);
    return tables.length + stamps.length;
  }
  async function readStamps(PDFLib, bytes) {
    try {
      var doc = await PDFLib.PDFDocument.load(bytes,
        { ignoreEncryption: true });
      var piece = doc.catalog.lookup(PDFLib.PDFName.of('PieceInfo'));
      if (!piece || !piece.lookup) return [];
      var entry = piece.lookup(PDFLib.PDFName.of('PWDStamp'));
      if (!entry || !entry.lookup) return [];
      var data = entry.lookup(PDFLib.PDFName.of('Data'));
      if (!data || !data.decodeText) return [];
      var parsed = JSON.parse(data.decodeText());
      if (!parsed || parsed.kind !== 'stamps' ||
          !Array.isArray(parsed.stamps)) return [];
      return parsed.stamps.filter(function (it) {
        return it && typeof it.page === 'number' &&
          validStampData(it.ann);
      }).map(function (it) {
        var ann = serializeStamp(
          JSON.parse(JSON.stringify(it.ann)));
        ann._restoredRect = { x: ann.x, y: ann.y, w: ann.w, h: ann.h };
        ann._restoredData = serializeStamp(ann);
        return { page: it.page, ann: ann };
      });
    } catch (e) { return []; }
  }
  async function readTables(PDFLib, bytes) {
    var TC = tableCore();
    if (!TC) return [];
    try {
      var doc = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
      var piece = doc.catalog.lookup(PDFLib.PDFName.of('PieceInfo'));
      if (!piece || !piece.lookup) return [];
      var entry = piece.lookup(PDFLib.PDFName.of('PWDTable'));
      if (!entry || !entry.lookup) return [];
      var data = entry.lookup(PDFLib.PDFName.of('Data'));
      if (!data || !data.decodeText) return [];
      var parsed = JSON.parse(data.decodeText());
      if (!parsed || parsed.kind !== 'tables' || !Array.isArray(parsed.tables))
        return [];
      return parsed.tables.filter(function (it) {
        return it && typeof it.page === 'number' && it.ann &&
          it.ann.type === 'table' && Array.isArray(it.ann.rows) &&
          Array.isArray(it.ann.cols) && Array.isArray(it.ann.cells);
      }).map(function (it) {
        var ann = TC.normalize(JSON.parse(JSON.stringify(it.ann)));
        ann._restoredRect = { x: ann.x, y: ann.y, w: ann.w, h: ann.h };
        ann._restoredData = TC.serialize(ann);
        return { page: it.page, ann: ann };
      });
    } catch (e) { return []; }
  }

  /* #124 補強：遮蔽隱藏通道清除。secrets 為被遮蔽移除的原文
     字串清單；掃描輸出文件各通道，藏同一串秘密者清除，
     清不掉（嵌入字型資料、仍在用的圖樣、圖片像素串流等）
     fail-closed 拋錯明說通道，不產生可能外洩的檔案。
     redactedOutPages: 有遮蔽框/已套用遮蔽的輸出頁索引集合。 */
  function scrubHiddenChannels(out, PDFLib, secrets, redactedOutPages, onWarning) {
    var HC = redactHiddenCore();
    if (!HC) throw new Error('遮蔽隱藏通道元件未載入，已取消存檔以免原文外洩。');
    var ctx = out.context;
    var cleaned = [];
    var note = function (channel) {
      if (cleaned.indexOf(channel) < 0) cleaned.push(channel);
    };
    var fail = function (channel) {
      throw new Error('遮蔽原文仍藏在「' + channel + '」裡，無法直接真移除；' +
        '請先用「保護 → 套用遮蔽」永久移除後再存檔，或先移除該通道內容。');
    };
    var has = function (text) { return !!HC.textContainsSecret(text, secrets); };
    var streamText = function (obj) {
      if (!obj) return '';
      if (obj.getUnencodedContents) {
        try { return HC.bytesToLatin1(obj.getUnencodedContents()); }
        catch (e) { /* */ }
      }
      if (!obj.getContents) return '';
      try {
        return HC.bytesToLatin1(PDFLib.decodePDFRawStream(obj).decode());
      } catch (e) {
        try { return HC.bytesToLatin1(obj.getContents()); }
        catch (e2) { return ''; }
      }
    };
    var objText = function (obj, depth, seen) {
      if (!obj || depth > 8) return '';
      var t = '';
      try { t += String(obj.toString()) + '\n'; } catch (e) { /* */ }
      if (obj.getContents) t += streamText(obj) + '\n';
      if (obj.entries && !(obj.getContents && obj.dict)) {
        obj.entries().forEach(function (entry) {
          /* /P /Parent /Dest 指回頁面/上層，跟下去會把整頁
             內容誤判成此通道藏秘密 */
          var keyName = entry[0].toString();
          if (keyName === '/P' || keyName === '/Parent' ||
              keyName === '/Dest') return;
          var v = entry[1];
          if (v && typeof v.objectNumber === 'number') {
            var key = String(v);
            if (seen[key]) return;
            seen[key] = true;
            try { t += objText(ctx.lookup(v), depth + 1, seen); }
            catch (e) { /* */ }
          } else t += objText(v, depth + 1, seen);
        });
      }
      if (obj.asArray) {
        obj.asArray().forEach(function (v) {
          if (v && typeof v.objectNumber === 'number') {
            var key = String(v);
            if (seen[key]) return;
            seen[key] = true;
            try { t += objText(ctx.lookup(v), depth + 1, seen); }
            catch (e) { /* */ }
          } else t += objText(v, depth + 1, seen);
        });
      }
      return t;
    };
    var deepText = function (obj) { return objText(obj, 0, {}); };
    /* 清空物件內容（孤兒物件也會被 pdf-lib 寫進檔案，只斷參照
       不夠）：串流指派空串流、字典逐鍵刪除並遞迴清子物件。 */
    var purgeRef = function (ref, seen) {
      if (!ref || typeof ref.objectNumber !== 'number') return;
      var key = String(ref);
      if (seen[key]) return;
      seen[key] = true;
      var obj = null;
      try { obj = ctx.lookup(ref); } catch (e) { obj = null; }
      if (!obj) return;
      if (obj.getContents && obj.dict) {
        obj.dict.entries().slice().forEach(function (entry) {
          if (['/P', '/Parent', '/Dest'].indexOf(entry[0].toString()) < 0)
            purgeValue(entry[1], seen);
        });
        try { ctx.assign(ref, ctx.flateStream('')); } catch (e) { /* */ }
      } else if (obj.entries) {
        obj.entries().slice().forEach(function (entry) {
          if (['/P', '/Parent', '/Dest'].indexOf(entry[0].toString()) < 0)
            purgeValue(entry[1], seen);
          try { obj.delete(entry[0]); } catch (e) { /* */ }
        });
      } else if (obj.asArray) {
        obj.asArray().forEach(function (v) { purgeValue(v, seen); });
      }
    };
    var purgeValue = function (v, seen) {
      if (!v) return;
      if (typeof v.objectNumber === 'number') { purgeRef(v, seen); return; }
      if (v.entries) v.entries().slice().forEach(function (entry) {
        if (['/P', '/Parent', '/Dest'].indexOf(entry[0].toString()) < 0)
          purgeValue(entry[1], seen);
        try { v.delete(entry[0]); } catch (e) { /* */ }
      });
      if (v.asArray) v.asArray().forEach(function (x) { purgeValue(x, seen); });
    };
    var purgeEntry = function (dict, name) {
      var raw = dict.get(PDFLib.PDFName.of(name));
      if (!raw) return false;
      purgeValue(raw, {});
      try { dict.delete(PDFLib.PDFName.of(name)); } catch (e) { /* */ }
      return true;
    };

    /* pdf-lib dict.lookup 對直接字典/名稱回 undefined，統一用 get+lookup */
    var lv = function (dict, name) {
      if (!dict || !dict.get) return null;
      var raw = dict.get(PDFLib.PDFName.of(name));
      if (!raw) return null;
      var v = null;
      try { v = ctx.lookup(raw); } catch (e) { v = null; }
      return v || raw;
    };
    var catalog = out.catalog;
    /* XMP metadata：常複製標題/作者/關鍵字，有遮蔽就整份移除 */
    if (purgeEntry(catalog, 'Metadata')) note('文件 metadata（XMP）');
    /* Info 字典：藏秘密的欄位刪除 */
    try {
      var infoRef = ctx.trailerInfo && ctx.trailerInfo.Info;
      var info = infoRef ? ctx.lookup(infoRef) : null;
      if (info && info.entries) {
        info.entries().slice().forEach(function (entry) {
          if (has(deepText(entry[1]))) {
            purgeValue(entry[1], {});
            try { info.delete(entry[0]); } catch (e) { /* */ }
            note('文件 metadata');
          }
        });
      }
    } catch (e) { /* */ }
    /* 書籤：標題藏秘密就整份移除（連結清單重建易損壞，寧可明說） */
    try {
      var outlines = lv(catalog, 'Outlines');
      if (outlines && has(deepText(outlines))) {
        purgeEntry(catalog, 'Outlines');
        try { catalog.delete(PDFLib.PDFName.of('PageMode')); } catch (e) { /* */ }
        note('書籤');
      }
    } catch (e) { /* */ }
    /* 附件（Names/EmbeddedFiles）：名稱/說明/內容藏秘密就移除 */
    try {
      var names = lv(catalog, 'Names');
      if (names && has(deepText(names))) {
        purgeEntry(catalog, 'Names');
        note('附件');
      }
    } catch (e) { /* */ }
    /* PieceInfo（目錄層，表格/圖章還原資料）：藏秘密就移除 */
    try {
      var piece = lv(catalog, 'PieceInfo');
      if (piece && has(deepText(piece))) {
        purgeEntry(catalog, 'PieceInfo');
        note('PieceInfo 還原資料');
      }
    } catch (e) { /* */ }
    /* 圖層（OCProperties）：圖層名稱藏秘密就移除圖層定義 */
    try {
      var ocp = lv(catalog, 'OCProperties');
      if (ocp && has(deepText(ocp))) {
        purgeEntry(catalog, 'OCProperties');
        note('圖層');
      }
    } catch (e) { /* */ }
    /* AcroForm：欄位名/值藏秘密就移除表單定義（Widget 註解
       在下方逐頁清除） */
    try {
      var acro = lv(catalog, 'AcroForm');
      if (acro && has(deepText(acro))) {
        /* 不整份刪 AcroForm（pdf-lib 存檔更新外觀會壞），
           逐欄位清值、改名、清外觀串流 */
        var scrubField = function (dict, depth) {
          if (!dict || !dict.entries || depth > 10) return;
          ['V', 'DV'].forEach(function (name) {
            var v = lv(dict, name);
            if (v && has(deepText(v))) purgeEntry(dict, name);
          });
          var t = lv(dict, 'T');
          if (t && has(deepText(t)))
            dict.set(PDFLib.PDFName.of('T'),
              PDFLib.PDFString.of('field'));
          var ap = lv(dict, 'AP');
          if (ap && has(deepText(ap))) purgeEntry(dict, 'AP');
          var kids = lv(dict, 'Kids');
          if (kids && kids.asArray) kids.asArray().forEach(function (k) {
            var kd = null;
            try { kd = ctx.lookup(k) || k; } catch (e) { kd = k; }
            scrubField(kd, depth + 1);
          });
        };
        var fields = lv(acro, 'Fields');
        if (fields && fields.asArray) fields.asArray().forEach(function (f) {
          var fd = null;
          try { fd = ctx.lookup(f) || f; } catch (e) { fd = f; }
          scrubField(fd, 0);
        });
        /* DR 資源字型名稱等殘留：清掉 DR */
        if (has(deepText(acro))) purgeEntry(acro, 'DR');
        note('AcroForm 表單');
      }
    } catch (e) { /* */ }
    /* OpenAction/AA：動作可能藏 URI/JS 秘密 */
    ['OpenAction', 'AA'].forEach(function (name) {
      try {
        var v = lv(catalog, name);
        if (v && has(deepText(v))) {
          purgeEntry(catalog, name);
          note('開啟動作');
        }
      } catch (e) { /* */ }
    });

    var pages = out.getPages();
    pages.forEach(function (page, pageIdx) {
      var isRedacted = !!redactedOutPages[pageIdx];
      /* 頁面 PieceInfo：遮蔽頁一律移除（來源還原資料可能含原文） */
      try {
        var pp = lv(page.node, 'PieceInfo');
        if (pp && (isRedacted || has(deepText(pp)))) {
          purgeEntry(page.node, 'PieceInfo');
          note('PieceInfo 還原資料');
        }
      } catch (e) { /* */ }
      /* 註解/連結：字典或外觀串流藏秘密就整顆移除並清空 */
      try {
        var annots = lv(page.node, 'Annots');
        if (annots && annots.asArray) {
          var kept = [];
          annots.asArray().forEach(function (item) {
            var dict = null;
            try { dict = ctx.lookup(item); } catch (e) { dict = null; }
            if (dict && has(deepText(dict))) {
              purgeValue(item, {});
              note('註解/連結');
            } else kept.push(item);
          });
          if (kept.length !== annots.asArray().length) {
            if (kept.length)
              page.node.set(PDFLib.PDFName.of('Annots'), ctx.obj(kept));
            else page.node.delete(PDFLib.PDFName.of('Annots'));
          }
        }
      } catch (e) { /* */ }
      if (!isRedacted) return;
      /* 遮蔽頁資源修剪：內容與註解外觀沒引用到的字型/圖樣/
         圖片/表單物件整顆清空，避免孤兒物件把秘密留在檔案。
         仍在用的字型名稱藏秘密就改名；嵌入字型資料/圖樣串流/
         圖片串流藏秘密清不掉，fail-closed。 */
      var referenced = {};
      var collectRefs = function (text) {
        var re = /\/([A-Za-z0-9_\-\.]+)/g, m;
        while ((m = re.exec(text || ''))) referenced[m[1]] = true;
      };
      try {
        var contents = lv(page.node, 'Contents');
        var contentObjs = contents && contents.asArray
          ? contents.asArray().map(function (r) { return ctx.lookup(r); })
          : [contents];
        contentObjs.forEach(function (o) { collectRefs(streamText(o)); });
        var annots2 = lv(page.node, 'Annots');
        if (annots2 && annots2.asArray) annots2.asArray().forEach(function (item) {
          try { collectRefs(deepText(ctx.lookup(item))); } catch (e) { /* */ }
        });
      } catch (e) { /* */ }
      var res = null;
      try { res = page.node.Resources(); } catch (e) { res = null; }
      if (!res) return;
      ['Font', 'XObject', 'Pattern', 'ExtGState', 'ColorSpace',
        'Shading', 'Properties'].forEach(function (cat) {
        var dict = null;
        try { dict = lv(res, cat); } catch (e) { dict = null; }
        if (!dict || !dict.entries) return;
        dict.entries().slice().forEach(function (entry) {
          var resName = entry[0].toString().replace(/^\//, '');
          var target = null;
          try { target = ctx.lookup(entry[1]) || entry[1]; } catch (e) { target = entry[1]; }
          if (!referenced[resName]) {
            purgeValue(entry[1], {});
            try { dict.delete(entry[0]); } catch (e) { /* */ }
            note('未使用資源（' + cat + '）');
            return;
          }
          if (!target) return;
          if (cat === 'Font') {
            var baseFont = target.lookup
              ? lv(target, 'BaseFont') : null;
            if (baseFont && has(baseFont.toString())) {
              target.set(PDFLib.PDFName.of('BaseFont'),
                PDFLib.PDFName.of('PWDRedactedFont'));
              note('字型名稱');
            }
            /* DescendantFonts / FontDescriptor / ToUnicode / FontFile */
            var sub = deepText(target);
            if (has(sub)) {
              var desc = target.lookup
                ? lv(target, 'FontDescriptor') : null;
              var renamed = false;
              if (desc && desc.lookup) {
                var fn = lv(desc, 'FontName');
                if (fn && has(fn.toString())) {
                  desc.set(PDFLib.PDFName.of('FontName'),
                    PDFLib.PDFName.of('PWDRedactedFont'));
                  renamed = true;
                }
              }
              if (renamed) note('字型名稱');
              if (has(deepText(target))) fail('嵌入字型資料');
            }
          } else if (cat === 'Properties' && target.lookup) {
            var ocName = lv(target, 'Name');
            if (ocName && has(deepText(ocName))) {
              target.set(PDFLib.PDFName.of('Name'),
                PDFLib.PDFString.of('Layer'));
              note('圖層');
            }
          } else if (cat === 'Pattern') {
            if (has(deepText(target))) fail('圖樣 Pattern');
          } else if (cat === 'XObject' && target.dict) {
            var subtype = lv(target.dict, 'Subtype');
            var st = subtype ? subtype.toString() : '';
            if (st === '/Image') {
              if (purgeEntry(target.dict, 'Metadata'))
                note('圖片 metadata');
              if (purgeEntry(target.dict, 'OC')) note('圖層');
              var filter = lv(target.dict, 'Filter');
              var raw = null;
              try { raw = target.getContents(); } catch (e) { raw = null; }
              if (raw && filter && /DCTDecode/.test(filter.toString())) {
                var strippedJpeg = HC.stripJpegMetadata(raw);
                if (strippedJpeg && strippedJpeg.stripped > 0 &&
                    target.updateContents) {
                  target.updateContents(strippedJpeg.bytes);
                  note('圖片 metadata');
                  raw = strippedJpeg.bytes;
                }
              }
              if (raw && HC.bytesContainSecret(raw, secrets))
                fail('圖片資料');
              if (has(streamText(target))) fail('圖片資料');
            } else if (st === '/Form') {
              if (purgeEntry(target.dict, 'PieceInfo'))
                note('PieceInfo 還原資料');
              if (purgeEntry(target.dict, 'Metadata'))
                note('文件 metadata（XMP）');
            }
          }
        });
      });
    });

    /* 最終驗證：列舉全部間接物件（物件串流孤兒物件也在內），
       頁面內容串流除外（可見文字層屬各頁遮蔽範圍，已由嚴格
       真移除處理），其餘任何物件仍藏秘密就 fail-closed。 */
    var contentRefs = {};
    pages.forEach(function (page) {
      var raw = page.node.get(PDFLib.PDFName.of('Contents'));
      var collect = function (v) {
        if (v && typeof v.objectNumber === 'number')
          contentRefs[String(v)] = true;
        else if (v && v.asArray) v.asArray().forEach(collect);
      };
      collect(raw);
      try { collect(ctx.lookup(raw)); } catch (e) { /* */ }
    });
    if (secrets.length) {
      ctx.enumerateIndirectObjects().forEach(function (pair) {
        var ref = pair[0], obj = pair[1];
        if (contentRefs[String(ref)]) return;
        var t = '';
        try { t += String(obj.toString()) + '\n'; } catch (e) { /* */ }
        if (obj.getContents) {
          t += streamText(obj) + '\n';
          try { t += HC.bytesToLatin1(obj.getContents()); } catch (e) { /* */ }
        }
        if (has(t)) {
          var kind = '隱藏物件';
          try {
            var d = obj.dict || obj;
            var sub = d.lookup ? lv(d, 'Subtype') : null;
            var typ = d.lookup ? lv(d, 'Type') : null;
            if (sub) kind = '隱藏物件（' + sub.toString() + '）';
            else if (typ) kind = '隱藏物件（' + typ.toString() + '）';
          } catch (e) { /* */ }
          fail(kind);
        }
      });
    }
    if (cleaned.length && onWarning)
      onWarning('遮蔽隱藏通道已一併清除：' + cleaned.join('、') +
        '，避免黑框外仍藏原文。');
    return cleaned;
  }

  /* 舊遮蔽檔重新處理（#124 補強）：偵測已套用黑框但底層還藏字
     的舊檔（舊版只畫黑框），回報每頁黑框與框下殘留文字/註解。 */
  async function detectLegacyRedactions(PDFLib, bytes) {
    var HC = redactHiddenCore();
    var RC = redactCore();
    if (!HC || !RC) throw new Error('遮蔽元件未載入，無法偵測舊遮蔽檔。');
    var doc = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
    var report = { pages: [], totalRects: 0, residualCount: 0 };
    var pages = doc.getPages();
    for (var i = 0; i < pages.length; i++) {
      var page = pages[i];
      var contents = page.node.lookup(PDFLib.PDFName.of('Contents'));
      var objs = contents && contents.asArray
        ? contents.asArray().map(function (r) { return doc.context.lookup(r); })
        : [contents];
      var rects = [], residualTexts = [];
      objs.forEach(function (o) {
        if (!o || !o.getContents) return;
        var text = '';
        try {
          text = HC.bytesToLatin1(PDFLib.decodePDFRawStream(o).decode());
        } catch (e) { return; }
        var found = HC.detectBlackRects(text);
        rects = rects.concat(found);
        if (found.length && ContentRewrite && ContentRewrite.parseOps) {
          ContentRewrite.parseOps(text).forEach(function (op) {
            if (['Tj', 'TJ', "'", '"'].indexOf(op.name) < 0 || !op.hasInk)
              return;
            var bbox = op.textBbox || { x: 0, y: 0, w: 0, h: 0 };
            var under = found.some(function (r) {
              var iw = Math.min(bbox.x + bbox.w, r.x + r.w) -
                Math.max(bbox.x, r.x);
              var ih = Math.min(bbox.y + bbox.h, r.y + r.h) -
                Math.max(bbox.y, r.y);
              return iw > 0.5 && ih > 0.5;
            });
            if (under && ContentRewrite.opText) {
              var s = ContentRewrite.opText(op).trim();
              if (s) residualTexts.push(s);
            }
          });
        }
      });
      var annotCount = 0;
      try {
        var annots = page.node.lookup(PDFLib.PDFName.of('Annots'));
        if (annots && annots.asArray && rects.length) {
          annots.asArray().forEach(function (item) {
            var dict = doc.context.lookup(item);
            if (!dict || !dict.lookup) return;
            var arr = dict.lookup(PDFLib.PDFName.of('Rect'));
            if (!arr || !arr.asArray || arr.asArray().length < 4) return;
            var rv = arr.asArray().map(function (n) {
              var v = doc.context.lookup(n);
              return v && v.asNumber ? v.asNumber() : 0;
            });
            var r = { x: Math.min(rv[0], rv[2]), y: Math.min(rv[1], rv[3]),
              w: Math.abs(rv[2] - rv[0]), h: Math.abs(rv[3] - rv[1]) };
            if (rects.some(function (rr) { return RC.intersects(r, rr); }))
              annotCount++;
          });
        }
      } catch (e) { /* */ }
      if (rects.length) {
        report.pages.push({ pageIndex: i, rects: rects,
          residualTexts: residualTexts, annotCount: annotCount });
        report.totalRects += rects.length;
        report.residualCount += residualTexts.length + annotCount;
      }
    }
    return report;
  }

  /* 一鍵重新清乾淨舊遮蔽檔：偵測到的黑框轉成遮蔽框走嚴格真
     移除＋隱藏通道清除，書籤/附件/metadata 不帶入新檔；
     清完再偵測一次驗證框下無殘留文字。 */
  async function cleanLegacyRedactedPdf(opts) {
    var PDFLib = opts.PDFLib;
    var before = await detectLegacyRedactions(PDFLib, opts.bytes);
    if (!before.totalRects)
      throw new Error('沒有偵測到舊遮蔽黑框，無法重新處理。');
    var doc = await PDFLib.PDFDocument.load(opts.bytes,
      { ignoreEncryption: true });
    var byPage = {};
    before.pages.forEach(function (p) { byPage[p.pageIndex] = p.rects; });
    var pages = doc.getPages().map(function (page, i) {
      return { src: 0, srcIndex: i, blank: false, rot: 0,
        anns: (byPage[i] || []).map(function (r) {
          return { type: 'redact', x: r.x, y: r.y, w: r.w, h: r.h };
        }) };
    });
    var bytes = await buildPdf({
      PDFLib: PDFLib, fontkit: opts.fontkit, fontBytes: opts.fontBytes,
      sources: [opts.bytes], sourceFields: [[]], pages: pages,
      formValues: {}, metadata: {}, bookmarks: [], attachments: [],
      flattenForms: true, onWarning: opts.onWarning
    });
    var after = await detectLegacyRedactions(PDFLib, bytes);
    var residual = after.pages.reduce(function (n, p) {
      return n + p.residualTexts.length + p.annotCount;
    }, 0);
    if (residual > 0)
      throw new Error('舊遮蔽檔重新處理後仍偵測到 ' + residual +
        ' 處框下殘留，已取消輸出以免外洩。');
    return { bytes: bytes, before: before, after: after, verified: true };
  }

  async function buildPdf(opts) {
    if (opts.flattenAll) opts.flattenForms = true; // 壓平含表單（#243）
    var PDFLib = opts.PDFLib;
    ctxLib = PDFLib;
    var out = await PDFLib.PDFDocument.create({ updateMetadata: false });
    out.registerFontkit(opts.fontkit);
    var font = await out.embedFont(opts.fontBytes, { subset: opts.embedSubset !== false });
    var srcDocs = [];
    for (var s = 0; s < opts.sources.length; s++) {
      srcDocs.push(opts.sources[s] ? await PDFLib.PDFDocument.load(opts.sources[s], { ignoreEncryption: true }) : null);
    }
    var indices = opts.onlyIndices || opts.pages.map(function (_, i) { return i; });
    if (!indices.length) throw new Error('沒有可輸出的頁面（頁數為 0），已取消存檔以免產生空白文件。');
    srcDocs.forEach(function (sd) {
      if (sd && sd.isEncrypted) throw new Error('來源 PDF 已加密，無法直接匯出（內容會遺失）。請先以密碼開啟文件，程式會先解密再編輯。');
    });
    var total = indices.length;
    var fieldDefs = [];
    var skippedAnns = 0;
    var linkAnns = [];
    var outIndexOf = {};
    indices.forEach(function (idx, k) { outIndexOf[idx] = k; });

    /* #124 遮蔽排除區（匯出端防線，不依賴使用者有沒有先套用）：
       每頁先算遮蔽框，與框重疊的註解/OCR 字詞整顆移除，不畫進
       輸出、不嵌入 PieceInfo；來源文字由 trueRewritePage 嚴格
       真移除，來源註解/表單欄位在下方清除。原 opts.pages 不改。 */
    var RC = redactCore();
    var HC = redactHiddenCore();
    var secretMap = {};
    var collectSecret = function (v) {
      if (HC) HC.collectSecrets(secretMap, v);
    };
    var redactedFieldNames = {};
    var effPages = opts.pages.map(function (pg0) {
      var rects = RC ? RC.redactRectsOf(pg0.anns || []) : [];
      if ((pg0.anns || []).some(function (a) { return a.type === 'redact'; }) &&
          !RC)
        throw new Error('遮蔽元件未載入，已取消存檔以免原文外洩。');
      /* 已套用遮蔽的圖片頁帶 appliedRedactRects：來源已光柵化
         塗黑，只需再清除框內註解/OCR（防保留註解把原文帶回）。 */
      var appliedRects = (pg0.appliedRedactRects || []).filter(
        function (r) { return r && r.w > 0 && r.h > 0; });
      var scrubRects = rects.concat(appliedRects);
      if (!scrubRects.length) return pg0;
      var scrubbed = RC.scrubAnns(pg0.anns || [], scrubRects);
      var scrubbedWords = RC.scrubWords(pg0.ocrWords || [], scrubRects);
      scrubbed.removed.forEach(function (a) {
        if (a.type === 'formfield' && a.name)
          redactedFieldNames[a.name] = true;
        collectSecret(a.text); collectSecret(a.fileName);
        collectSecret(a.name);
      });
      scrubbedWords.removed.forEach(function (w) { collectSecret(w.text); });
      if ((scrubbed.removed.length || scrubbedWords.removed.length) &&
          opts.onWarning)
        opts.onWarning('遮蔽範圍內有 ' +
          (scrubbed.removed.length + scrubbedWords.removed.length) +
          ' 個註解/文字已一併移除，避免黑框下原文外洩。');
      return Object.assign({}, pg0, { anns: scrubbed.kept,
        ocrWords: scrubbedWords.kept,
        _appliedRedact: appliedRects.length > 0,
        _redactRects: rects.length ? rects : undefined });
    });

    /* 批次複製頁面（v6 修匯出肥大）：同一來源只呼叫一次 copyPages，
       共享字型/圖片只複製一份。逐頁呼叫會讓 pdf-lib 每次新建
       PDFObjectCopier、去重表歸零，共享資源被複製 total 份
       （233 頁手冊 20MB -> 394MB）。例外維持逐頁個別複製：
       imageedit 底層替換（改寫 XObject ref 會連帶共享頁）、
       同一 srcIndex 重複出現（複製頁，避免共用內容串流互相污染）。 */
    var preCopied = {};
    var batchBySrc = {};
    indices.forEach(function (idx, k) {
      var pg0 = effPages[idx];
      if (pg0.blank || pg0.imageDataUrl) return;
      var hasImageEdit = (pg0.anns || []).some(function (a) {
        return a.type === 'imageedit' && a.orig && a.dataUrl && !isUneditedImageEdit(a);
      });
      if (hasImageEdit) return;
      if ((pg0.vectorEdits || []).length) return; // 向量改寫改內容串流，不可共享
      if (pg0._redactRects) return; // #124 遮蔽真移除改內容串流，不可共享
      (batchBySrc[pg0.src] = batchBySrc[pg0.src] || []).push(k);
    });
    for (var srcKey in batchBySrc) {
      var seenSrcIndex = {}, batchKs = [], batchSrcIndices = [];
      batchBySrc[srcKey].forEach(function (k2) {
        var si = effPages[indices[k2]].srcIndex;
        if (seenSrcIndex[si]) return;
        seenSrcIndex[si] = true;
        batchKs.push(k2); batchSrcIndices.push(si);
      });
      if (!batchSrcIndices.length) continue;
      var batchPages = await out.copyPages(srcDocs[srcKey], batchSrcIndices);
      batchKs.forEach(function (k2, i2) { preCopied[k2] = batchPages[i2]; });
    }

    for (var k = 0; k < total; k++) {
      var pg = effPages[indices[k]];
      var page;
      if (pg.imageDataUrl) {
        // 遮蔽/光柵化後的圖片頁：原內容完全移除
        var ib = dataUrlToBytes(pg.imageDataUrl);
        var iimg = /image\/png/.test(pg.imageDataUrl) ? await out.embedPng(ib) : await out.embedJpg(ib);
        page = out.addPage([pg.w || 595, pg.h || 842]);
        page.drawImage(iimg, { x: 0, y: 0, width: pg.w || 595, height: pg.h || 842 });
      } else if (pg.blank) {
        page = out.addPage([pg.w || 595, pg.h || 842]);
      } else {
        if (preCopied[k]) {
          page = preCopied[k];
        } else {
          var copied = await out.copyPages(srcDocs[pg.src], [pg.srcIndex]);
          page = copied[0];
        }
        out.addPage(page);
        var baseRot = page.getRotation().angle || 0;
        if (pg.rot) page.setRotation(PDFLib.degrees(((baseRot + pg.rot) % 360 + 360) % 360));
        if (pg.pageScale && pg.pageScale !== 1 && page.scale) {
          /* pdf-lib page.scale(x, y) 吃縮放倍率，不是目標寬高 */
          try { page.scale(pg.pageScale, pg.pageScale); } catch (e) { /* ignore */ }
        }
        /* #124 來源註解先清除再壓平/畫表單值，框內原文不進輸出 */
        if (pg._redactRects) {
          var scrubbedSrc = scrubSourceAnnots(out, page, PDFLib,
            pg._redactRects);
          scrubbedSrc.fieldNames.forEach(function (n) {
            redactedFieldNames[n] = true;
          });
          (scrubbedSrc.secrets || []).forEach(collectSecret);
          if (scrubbedSrc.removed && opts.onWarning)
            opts.onWarning('遮蔽範圍內有 ' + scrubbedSrc.removed +
              ' 個文件原有註解已一併移除，避免黑框下原文外洩。');
        }
        if (opts.flattenAll) {
          flattenSourceAnnots(out, page, font, PDFLib,
            Object.keys((opts.formValues || {})[pg.src] || {}), opts.onWarning);
        }
        if (opts.flattenForms !== false && opts.sourceFields && opts.sourceFields[pg.src]) {
          drawFormValues(page, font, PDFLib, opts.sourceFields[pg.src],
            (opts.formValues || {})[pg.src] || {}, pg.srcIndex,
            pg._redactRects);
        }
      }
      var rewrite = await trueRewritePage(out, page, pg, PDFLib, opts.onWarning);
      (rewrite.erasedStrings || []).forEach(collectSecret);
      if (pg.background) {
        var ps = page.getSize();
        page.drawRectangle({ x: 0, y: 0, width: ps.width, height: ps.height, color: hexToRgb(PDFLib, pg.background), opacity: pg.backgroundOpacity == null ? 0.25 : pg.backgroundOpacity });
      }
      var anns = pg.anns || [];
      for (var a = 0; a < anns.length; a++) {
        var ann = anns[a];
        if (ann.type === 'formfield') {
          if (opts.flattenForms) {
            var fv = (opts.newFieldValues || {})[ann.name];
            if (ann.fieldType === 'checkbox') {
              page.drawRectangle({ x: ann.x, y: ann.y, width: ann.w, height: ann.h, borderColor: PDFLib.rgb(0.3, 0.3, 0.3), borderWidth: 1, opacity: 0, borderOpacity: 1 });
              if (fv) drawTextBlock(page, font, PDFLib, '✓', ann.x + 2, ann.y + ann.h, Math.min(16, ann.h), '#0000aa', 0);
            } else if (fv) {
              drawTextBlock(page, font, PDFLib, String(fv), ann.x + 3, ann.y + ann.h - 2, ann.fontSize || 12, '#0000aa', ann.w - 6);
            }
          } else {
            if (ann.fieldType === 'image' && ann.dataUrl) {
              try {
                var ib2 = dataUrlToBytes(ann.dataUrl);
                var iimg2 = /image\/png/.test(ann.dataUrl)
                  ? await out.embedPng(ib2) : await out.embedJpg(ib2);
                page.drawImage(iimg2, { x: ann.x, y: ann.y, width: ann.w, height: ann.h });
              } catch (e) { if (opts.onWarning) opts.onWarning('圖片欄位圖片無法寫入：' + e.message); }
            }
            fieldDefs.push(Object.assign({}, ann, { page: k }));
          }
          continue;
        }
        if (ann.type === 'link') { if (!opts.flattenAll) linkAnns.push({ ann: ann, page: page }); continue; }
        if (rewrite.replacedAnns.has(ann)) continue;
        if (isUneditedImageEdit(ann)) continue; // #415 未編輯：不畫白框不疊圖
        try { await drawAnnotation(out, page, ann, { PDFLib: PDFLib, font: font, erased: rewrite.erasedAnns.has(ann) }); }
        catch (e) { skippedAnns++; if (opts.onWarning) opts.onWarning('有註解無法寫入已略過：' + e.message); }
      }
      // OCR 隱形文字層
      (pg.ocrWords || []).forEach(function (w) {
        if (!w.text) return;
        try {
          page.drawText(w.text, { x: w.x, y: w.y, size: Math.max(4, w.h || 10), font: font, color: PDFLib.rgb(0, 0, 0), opacity: 0 });
        } catch (e) { /* 字元不在字型內時略過 */ }
      });
      if (watermarkApplies(opts.watermark, k + 1)) drawWatermark(page, font, PDFLib, opts.watermark, k + 1, total);
      /* 頁首頁尾/頁碼：先移除同類舊標記（重新加入取代舊的、不疊加；
         removeHeaderFooter 旗標=全部移除存檔時生效），縮小內容後再畫新的 */
      var removeKinds = opts.removeHeaderFooter === true
        ? ['headerFooter', 'pageNumber']
        : (Array.isArray(opts.removeHeaderFooter) ? opts.removeHeaderFooter : []);
      ['headerFooter', 'pageNumber'].forEach(function (kind) {
        var spec = kind === 'headerFooter' ? opts.headerFooter : opts.pageNumber;
        if (spec || removeKinds.indexOf(kind) >= 0)
          stripHeaderFooterFromPage(out, page, PDFLib, kind);
      });
      var hfShrunk = false;
      [opts.headerFooter, opts.pageNumber].forEach(function (spec) {
        if (spec && hfAppliesTo(spec, k + 1)) {
          if (spec.shrink && !hfShrunk) hfShrunk = shrinkPageContent(page, PDFLib, spec.marginsMm);
          drawHeaderFooter(page, font, PDFLib, spec, k + 1, total);
        }
      });
      if (pg.targetSize && pg.targetSize.w > 0 && pg.targetSize.h > 0) {
        // 正規化：內容等比縮放至目標尺寸並置中，頁面框改為目標尺寸
        try {
          var cur = page.getSize(), ts = pg.targetSize;
          var sx = 1, sy = 1;
          if (ts.scaleContent !== false) {
            sx = ts.w / cur.width; sy = ts.h / cur.height;
            if (ts.keepRatio !== false) { var fit = Math.min(sx, sy); sx = fit; sy = fit; }
          }
          if ((Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001) && page.scaleContent)
            page.scaleContent(sx, sy);
          if (page.translateContent) {
            page.translateContent((ts.w - cur.width * sx) / 2 + (ts.offsetX || 0),
              (ts.h - cur.height * sy) / 2 - (ts.offsetY || 0));
          }
          page.setSize(ts.w, ts.h);
          if (ts.zeroOrigin && page.setMediaBox) page.setMediaBox(0, 0, ts.w, ts.h);
        } catch (e) { if (opts.onWarning) opts.onWarning('頁面正規化失敗：' + e.message); }
      }
      if (pg.crop) {
        /* #381 裁切／分割：可指定套用到哪些頁面框（Crop/Media/Trim/Bleed/Art）。
           分割塊五框全設為該塊矩形，新頁尺寸＝塊的實際尺寸、內容不縮放。
           cropFitSize/cropZeroOrigin：內容平移讓框原點歸零、頁面大小配合裁切。 */
        try {
          var cb = pg.crop;
          if (pg.cropRemoveOutside) {
            /* 移除框外內容（視覺）：白底蓋掉框外四條，機密內容仍請用遮蔽 */
            var full = page.getMediaBox();
            var strips = [
              { x: full.x, y: full.y, width: full.width, height: cb.y - full.y },
              { x: full.x, y: cb.y + cb.h, width: full.width,
                height: full.y + full.height - (cb.y + cb.h) },
              { x: full.x, y: cb.y, width: cb.x - full.x, height: cb.h },
              { x: cb.x + cb.w, y: cb.y, width: full.x + full.width - (cb.x + cb.w), height: cb.h }
            ];
            strips.forEach(function (st) {
              if (st.width > 0 && st.height > 0)
                page.drawRectangle({ x: st.x, y: st.y, width: st.width, height: st.height,
                  color: PDFLib.rgb(1, 1, 1) });
            });
          }
          var ox = cb.x, oy = cb.y;
          if ((pg.cropFitSize || pg.cropZeroOrigin) && page.translateContent) {
            page.translateContent(-cb.x, -cb.y);
            ox = 0; oy = 0;
          }
          var boxSetters = { CropBox: 'setCropBox', MediaBox: 'setMediaBox',
            TrimBox: 'setTrimBox', BleedBox: 'setBleedBox', ArtBox: 'setArtBox' };
          var boxes = (pg.cropBoxes && pg.cropBoxes.length) ? pg.cropBoxes : ['CropBox'];
          if (pg.cropFitSize && boxes.indexOf('MediaBox') < 0) boxes = boxes.concat(['MediaBox']);
          boxes.forEach(function (bn) {
            var fn = boxSetters[bn];
            if (fn && page[fn]) page[fn](ox, oy, cb.w, cb.h);
          });
        } catch (e) { if (opts.onWarning) opts.onWarning('裁切套用失敗：' + e.message); }
      } else if (pg.margins) {
        try {
          var ms = page.getSize(), mg = pg.margins;
          page.setCropBox(mg.left || 0, mg.bottom || 0,
            Math.max(10, ms.width - (mg.left || 0) - (mg.right || 0)),
            Math.max(10, ms.height - (mg.top || 0) - (mg.bottom || 0)));
        } catch (e) { /* ignore */ }
      }
      if (pg.transition) {
        try {
          page.node.set(PDFLib.PDFName.of('Trans'), out.context.obj({
            Type: 'Trans', S: pg.transition, D: 1
          }));
          page.node.set(PDFLib.PDFName.of('Dur'), PDFLib.PDFNumber.of(5));
        } catch (e) { /* ignore */ }
      }
    }

    // 連結（需等所有頁建立後才能指向內部頁）
    linkAnns.forEach(function (la) {
      var target = null;
      if (la.ann.targetPage != null && outIndexOf[la.ann.targetPage] != null) {
        target = out.getPage(outIndexOf[la.ann.targetPage]);
      }
      try { addLinkAnnotation(out, la.page, la.ann, target); } catch (e) { /* ignore */ }
    });

    // 真表單欄位：新欄位 + 原有欄位重建（非壓平模式）
    if (opts.flattenForms === false) {
      var allValues = Object.assign({}, opts.newFieldValues || {});
      /* #124 被遮蔽欄位的值整份丟棄，不留在 AcroForm 裡 */
      Object.keys(redactedFieldNames).forEach(function (n) {
        delete allValues[n];
      });
      if (opts.recreateSourceFields !== false && opts.sourceFields) {
        opts.sourceFields.forEach(function (fields, srcIdx) {
          (fields || []).forEach(function (f) {
            (f.widgets || []).forEach(function (w) {
              var outIdx = null, wRedacted = false;
              indices.forEach(function (idx, kk) {
                var p2 = effPages[idx];
                if (!p2.blank && p2.src === srcIdx && p2.srcIndex === w.pageIndex) {
                  outIdx = kk;
                  if (p2._redactRects && RC && p2._redactRects.some(
                    function (r) { return RC.intersects(w, r); }))
                    wRedacted = true;
                }
              });
              if (outIdx == null || wRedacted) return;
              fieldDefs.push({ name: f.name, fieldType: f.type === 'textfield' ? 'text' : f.type,
                x: w.x, y: w.y, w: w.w, h: w.h, page: outIdx, options: f.options,
                defaultValue: redactedFieldNames[f.name] ? undefined
                  : (opts.formValues && opts.formValues[srcIdx] || {})[f.name] });
            });
          });
        });
      }
      if (fieldDefs.length) createFormFields(out, PDFLib, font, fieldDefs, allValues);
    }

    /* #124 補強：書籤/附件/metadata 在加入前先過濾藏被遮原文者
       （附件與字型是存檔時才寫入，事後掃描掃不到） */
    var hasRedactionEarly = indices.some(function (idx) {
      var p3 = effPages[idx];
      return p3._redactRects || p3._appliedRedact;
    });
    if (hasRedactionEarly) {
      Object.keys(redactedFieldNames).forEach(function (n) {
        collectSecret(n);
        (opts.sourceFields || []).forEach(function (fields) {
          (fields || []).forEach(function (f) {
            if (f.name === n) collectSecret(f.value);
          });
        });
        Object.keys(opts.formValues || {}).forEach(function (srcIdx) {
          collectSecret((opts.formValues[srcIdx] || {})[n]);
        });
      });
    }
    var secretListEarly = HC ? HC.secretList(secretMap) : [];
    var containsSecret = function (v) {
      return hasRedactionEarly && HC &&
        !!HC.textContainsSecret(String(v == null ? '' : v), secretListEarly);
    };
    if (opts.bookmarks && opts.bookmarks.length) {
      var bmAll = opts.bookmarks.filter(function (b) {
        if (containsSecret(b.title) || containsSecret(b.actionUrl)) {
          if (opts.onWarning)
            opts.onWarning('書籤標題含遮蔽原文，已一併移除該書籤。');
          return false;
        }
        return true;
      });
      var bm = bmAll
        .filter(function (b) { return outIndexOf[b.page] != null; })
        .map(function (b) { return { title: b.title, page: outIndexOf[b.page], depth: b.depth || 0, zoom: b.zoom || null, y: (typeof b.y === 'number') ? b.y : null, actionUrl: b.actionUrl || null }; });
      try { writeOutline(out, PDFLib, bm); } catch (e) { /* ignore */ }
    }
    (opts.attachments || []).forEach(function (at) {
      // attach 為 async，於下方統一 await
      void at;
    });
    if (opts.attachments && out.attach) {
      for (var ai = 0; ai < opts.attachments.length; ai++) {
        var at2 = opts.attachments[ai];
        if (containsSecret(at2.name) || containsSecret(at2.description) ||
            (hasRedactionEarly && HC &&
             HC.bytesContainSecret(at2.bytes, secretListEarly))) {
          if (opts.onWarning)
            opts.onWarning('附件含遮蔽原文，已一併移除該附件。');
          continue;
        }
        try { await out.attach(at2.bytes, at2.name, { description: at2.description || '' }); } catch (e) { /* ignore */ }
      }
    }
    if (opts.flattenAll) {
      // 定版：所有頁面不留註解，文件不留表單定義（#243）
      out.getPages().forEach(function (p) { p.node.delete(PDFLib.PDFName.of('Annots')); });
      try { out.catalog.delete(PDFLib.PDFName.of('AcroForm')); } catch (e) { /* ignore */ }
    }
    if (opts.sanitize) {
      out.setTitle(''); out.setAuthor(''); out.setSubject(''); out.setKeywords([]);
      try { out.catalog.delete(PDFLib.PDFName.of('Names')); } catch (e) { /* ignore */ }
      try { out.catalog.delete(PDFLib.PDFName.of('OpenAction')); } catch (e) { /* ignore */ }
      try { out.catalog.delete(PDFLib.PDFName.of('AA')); } catch (e) { /* ignore */ }
    } else if (opts.metadata) {
      if (opts.metadata.title) out.setTitle(opts.metadata.title);
      if (opts.metadata.author) out.setAuthor(opts.metadata.author);
      if (opts.metadata.subject) out.setSubject(opts.metadata.subject);
      if (opts.metadata.keywords) out.setKeywords(String(opts.metadata.keywords).split(/[,，]/).map(function (x) { return x.trim(); }).filter(Boolean));
    }
    if (opts.docLanguage && !opts.sanitize) {
      try { out.catalog.set(PDFLib.PDFName.of('Lang'), PDFLib.PDFString.of(opts.docLanguage)); } catch (e) {}
    }
    if (opts.icc && opts.icc.bytes && V9Core) {
      try { V9Core.embedOutputIntent(out, PDFLib, opts.icc.bytes, opts.icc); }
      catch (e) { if (opts.onWarning) opts.onWarning('ICC 嵌入失敗：' + e.message); }
    }
    if (opts.tags && opts.tags.pagesBlocks && V9Core) {
      try { V9Core.writeBasicTags(out, PDFLib, opts.tags.pagesBlocks, opts.tags.lang); }
      catch (e) { if (opts.onWarning) opts.onWarning('標籤樹寫入失敗：' + e.message); }
    }
    try { embedTables(out, PDFLib, opts, indices, effPages); } catch (e) {
      if (opts.onWarning) opts.onWarning('表格/圖章資料嵌入失敗，重開將無法整張/整顆編輯：' + e.message);
    }
    /* #124 補強：有遮蔽就掃描隱藏通道（字型/圖樣/圖片/註解/
       表單/OCR/PieceInfo/附件/metadata/XMP/書籤/圖層/連結/
       AcroForm/孤兒物件），藏被遮原文者清除，清不掉 fail-closed。 */
    var redactedOutPages = {};
    var hasRedaction = false;
    indices.forEach(function (idx, kk) {
      var p3 = effPages[idx];
      if (p3._redactRects || p3._appliedRedact) {
        redactedOutPages[kk] = true;
        hasRedaction = true;
      }
    });
    if (hasRedaction) {
      /* 被遮欄位的值也是秘密來源 */
      Object.keys(redactedFieldNames).forEach(function (n) {
        collectSecret(n);
        (opts.sourceFields || []).forEach(function (fields) {
          (fields || []).forEach(function (f) {
            if (f.name === n) collectSecret(f.value);
          });
        });
        Object.keys(opts.formValues || {}).forEach(function (srcIdx) {
          collectSecret((opts.formValues[srcIdx] || {})[n]);
        });
      });
      scrubHiddenChannels(out, PDFLib,
        HC ? HC.secretList(secretMap) : [], redactedOutPages,
        opts.onWarning);
    }
    out.setProducer('PWD-Editor');
    out.setCreator(opts.organization ? ('PWD-Editor（' + opts.organization + '）') : 'PWD-Editor');
    if (opts.encrypt && out.encrypt) {
      out.encrypt({
        userPassword: opts.encrypt.userPassword || undefined,
        ownerPassword: opts.encrypt.ownerPassword || undefined,
        permissions: opts.encrypt.permissions
      });
    }
    return out.save({ useObjectStreams: !!opts.optimize });
  }
  function inRange(range, pageNo) {
    if (!range) return true;
    return pageNo >= (range[0] || 1) && pageNo <= (range[1] || 1e9);
  }

  /* 批次處理單檔：浮水印/頁碼/旋轉（pdf-lib 直接操作） */
  async function batchTransform(opts) {
    var PDFLib = opts.PDFLib;
    var doc = await PDFLib.PDFDocument.load(opts.bytes, { ignoreEncryption: true });
    if (doc.isEncrypted) throw new Error('此 PDF 已加密，批次處理無法套用。請先解密或以密碼開啟後另存。');
    if (!doc.getPageCount()) throw new Error('此 PDF 沒有頁面，無法處理。');
    doc.registerFontkit(opts.fontkit);
    var font = await doc.embedFont(opts.fontBytes, { subset: true });
    var pages = doc.getPages();
    var expand = function (tpl, i) {
      return V8Core ? V8Core.expandMacroVars(tpl, {
        fileName: opts.fileName, author: opts.author, title: opts.title,
        page: i + 1, total: pages.length }) : tpl;
    };
    pages.forEach(function (page, i) {
      if (opts.rotate) page.setRotation(PDFLib.degrees(((page.getRotation().angle + opts.rotate) % 360 + 360) % 360));
      if (opts.watermark) drawWatermark(page, font, PDFLib,
        Object.assign({}, opts.watermark, { text: expand(opts.watermark.text, i) }), i + 1, pages.length);
      [opts.headerFooter, opts.pageNumber].forEach(function (spec) {
        if (!spec) return;
        stripHeaderFooterFromPage(doc, page, PDFLib,
          spec.kind === 'pageNumber' ? 'pageNumber' : 'headerFooter');
        if (!hfAppliesTo(spec, i + 1)) return;
        var hf = Object.assign({}, spec);
        ['headerLeft', 'headerCenter', 'headerRight', 'footerLeft', 'footerCenter', 'footerRight']
          .forEach(function (kk) { if (hf[kk]) hf[kk] = expand(hf[kk], i); });
        if (hf.shrink) shrinkPageContent(page, PDFLib, hf.marginsMm);
        drawHeaderFooter(page, font, PDFLib, hf, i + 1, pages.length);
      });
    });
    if (opts.metadata) {
      if (opts.metadata.title) doc.setTitle(expand(opts.metadata.title, 0));
      if (opts.metadata.author) doc.setAuthor(expand(opts.metadata.author, 0));
      if (opts.metadata.subject) doc.setSubject(expand(opts.metadata.subject, 0));
      if (opts.metadata.keywords) doc.setKeywords([expand(opts.metadata.keywords, 0)]);
    }
    return doc.save({ useObjectStreams: !!opts.optimize });
  }

  /* N-up / 小冊子 / 海報拼版：把來源頁面縮放排到新頁 */
  async function imposePdf(opts) {
    var PDFLib = opts.PDFLib;
    var src = await PDFLib.PDFDocument.load(opts.bytes, { ignoreEncryption: true });
    if (!src.getPageCount()) throw new Error('此 PDF 沒有頁面，無法拼版。');
    if ((opts.cols != null && opts.cols < 1) || (opts.rows != null && opts.rows < 1)) {
      throw new Error('拼版欄列數必須至少為 1。');
    }
    var out = await PDFLib.PDFDocument.create();
    var embedded = await out.embedPdf(src);
    var cols = opts.cols || 2, rows = opts.rows || 1;
    var sheetW = opts.sheetW || 842, sheetH = opts.sheetH || 595; // A4 橫式預設
    var order = opts.order || embedded.map(function (_, i) { return i; });
    var per = cols * rows;
    for (var s = 0; s < order.length; s += per) {
      var page = out.addPage([sheetW, sheetH]);
      for (var k = 0; k < per && s + k < order.length; k++) {
        var idx = order[s + k];
        if (idx == null || idx < 0 || idx >= embedded.length) continue;
        var ep = embedded[idx];
        var cellW = sheetW / cols, cellH = sheetH / rows;
        var scale = opts.zoom ? opts.zoom : Math.min(cellW / ep.width, cellH / ep.height) * 0.96;
        var col = k % cols, row = Math.floor(k / cols);
        page.drawPage(ep, {
          x: col * cellW + (cellW - ep.width * scale) / 2,
          y: sheetH - (row + 1) * cellH + (cellH - ep.height * scale) / 2,
          xScale: scale, yScale: scale
        });
      }
    }
    return out.save();
  }
  function bookletOrder(n) {
    var total = Math.ceil(n / 4) * 4, order = [];
    for (var i = 0; i < total / 2; i += 2) {
      order.push(total - 1 - i, i, i + 1, total - 2 - i);
    }
    return order.map(function (x) { return x < n ? x : -1; });
  }

  var api = {
    buildPdf: buildPdf, getFormFields: getFormFields, hexToRgb: hexToRgb, wrapLines: wrapLines,
    batchTransform: batchTransform, imposePdf: imposePdf, bookletOrder: bookletOrder,
    readTables: readTables, readStamps: readStamps,
    serializeStamp: serializeStamp, stampDataEquals: stampDataEquals,
    createFormFields: createFormFields, formatPageText: formatPageText, flattenSourceAnnots: flattenSourceAnnots,
    drawHeaderFooter: drawHeaderFooter, stripHeaderFooterFromPage: stripHeaderFooterFromPage,
    removeHeaderFooterFromBytes: removeHeaderFooterFromBytes,
    hasHeaderFooterInBytes: hasHeaderFooterInBytes,
    watermarkApplies: watermarkApplies, watermarkCenters: watermarkCenters,
    detectLegacyRedactions: detectLegacyRedactions,
    cleanLegacyRedactedPdf: cleanLegacyRedactedPdf,
    scrubHiddenChannels: scrubHiddenChannels
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ExportCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
