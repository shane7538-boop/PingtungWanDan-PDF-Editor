/* PWD-Editor - AI 轉換核心（#238 第一期，瀏覽器與 Node 共用）
   目標：PDF 轉 Word/Excel 的版面表格辨識、建築 PDF 圖轉 CAD 的語意分層。
   設計：幾何/版面啟發式為底（無模型也能用，不是空包彈），
   AI 視覺模型以 JSON 結構回覆增強，parseAiStructure 驗證後才採用，
   驗證失敗一律退回啟發式結果，絕不把模型幻覺直接寫進檔案。 */
(function (global) {
  'use strict';

  /* ---------- Excel 儲存格型別辨識 ---------- */
  function classifyCellValue(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return { type: 'empty', value: null, text: s };
    var m;
    // 百分比 12.5% / 12.5％
    if ((m = s.match(/^(-?[\d,]+(?:\.\d+)?)\s*[%％]$/)))
      return { type: 'percent', value: parseFloat(m[1].replace(/,/g, '')) / 100, text: s };
    // 金額 NT$1,234 / $1,234.50 / 1,234元
    if ((m = s.match(/^(?:NT\$|US\$|\$|¥|￥)\s*(-?[\d,]+(?:\.\d+)?)$/)) ||
        (m = s.match(/^(-?[\d,]+(?:\.\d+)?)\s*元$/)))
      return { type: 'currency', value: parseFloat(m[1].replace(/,/g, '')), text: s };
    // 日期 2026-12-26 / 2026/12/26 / 民國115/12/26
    if ((m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/)))
      return { type: 'date', value: m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]), text: s };
    if ((m = s.match(/^(?:民國)?(\d{2,3})[-/](\d{1,2})[-/](\d{1,2})$/)) && +m[1] < 300)
      return { type: 'date', value: (+m[1] + 1911) + '-' + pad2(m[2]) + '-' + pad2(m[3]), text: s };
    // 括號負數 (1,234) 會計格式
    if ((m = s.match(/^\(([\d,]+(?:\.\d+)?)\)$/)))
      return { type: 'number', value: -parseFloat(m[1].replace(/,/g, '')), text: s };
    // 純數字（含千分位），但電話/編號型（前導0且長）保留文字
    if (/^-?[\d,]+(?:\.\d+)?$/.test(s) && !/^0\d{6,}$/.test(s.replace(/,/g, '')))
      return { type: 'number', value: parseFloat(s.replace(/,/g, '')), text: s };
    return { type: 'text', value: s, text: s };
  }
  function pad2(n) { return String(n).length < 2 ? '0' + n : String(n); }

  /* ---------- 文字項目 -> 表格（列聚類 + 欄切分 + 型別） ---------- */
  // items: [{str,x,y,w,h}]（y 向下遞增的頁面座標皆可，只用相對關係）
  function itemsToTable(items, opts) {
    opts = opts || {};
    var its = (items || []).filter(function (i) { return i && String(i.str || '').trim(); })
      .map(function (i) { return { str: String(i.str).trim(), x: i.x || 0, y: i.y || 0, w: i.w || 0, h: i.h || 10 }; })
      .sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    if (!its.length) return { rows: [], cols: 0, typedRows: [] };
    var rowTol = opts.rowTol || 4;
    var rows = [];
    its.forEach(function (it) {
      var r = rows[rows.length - 1];
      if (r && Math.abs(it.y - r.y) <= Math.max(rowTol, it.h * 0.6)) r.items.push(it);
      else rows.push({ y: it.y, items: [it] });
    });
    // 欄邊界：所有項目 x 起點聚類，間距 > colGap 視為新欄
    var colGap = opts.colGap || 18;
    var starts = [];
    its.forEach(function (it) {
      if (!starts.some(function (s) { return Math.abs(s - it.x) <= colGap; })) starts.push(it.x);
    });
    starts.sort(function (a, b) { return a - b; });
    var out = rows.map(function (r) {
      var cells = starts.map(function () { return ''; });
      r.items.sort(function (a, b) { return a.x - b.x; }).forEach(function (it) {
        var ci = 0, best = 1e18;
        starts.forEach(function (s, k) { var d = Math.abs(s - it.x); if (d < best) { best = d; ci = k; } });
        cells[ci] = cells[ci] ? cells[ci] + ' ' + it.str : it.str;
      });
      return cells;
    });
    return { rows: out, cols: starts.length,
      typedRows: out.map(function (r) { return r.map(classifyCellValue); }) };
  }

  /* ---------- 版面區塊 -> 文件結構（Word 用） ---------- */
  // blocks: [{text,size?,bold?,x?,y?}] 或既有 blocks 格式 {lines:[{text,size}]}
  function blocksToStructure(blocks) {
    var flat = [];
    (blocks || []).forEach(function (b) {
      if (!b) return;
      if (Array.isArray(b.lines)) b.lines.forEach(function (l) {
        flat.push({ text: String(l.text || '').trim(), size: l.size || b.size || 12, bold: !!l.bold });
      });
      else if (b.text) flat.push({ text: String(b.text).trim(), size: b.size || 12, bold: !!b.bold });
      else if (Array.isArray(b.rows)) flat.push({ table: b.rows });
    });
    flat = flat.filter(function (f) { return f.table || f.text; });
    var sizes = flat.filter(function (f) { return f.size; }).map(function (f) { return f.size; }).sort(function (a, b) { return a - b; });
    var body = sizes.length ? sizes[Math.floor(sizes.length * 0.25)] : 12;
    return flat.map(function (f) {
      if (f.table) return { kind: 'table', rows: f.table };
      var ratio = f.size / body;
      if (/^([•·\-*▪◦]|\d+[.)、])\s*/.test(f.text) && ratio < 1.25)
        return { kind: 'list', text: f.text.replace(/^([•·\-*▪◦]|\d+[.)、])\s*/, '') };
      if (ratio >= 1.6) return { kind: 'heading', level: 1, text: f.text };
      if (ratio >= 1.3) return { kind: 'heading', level: 2, text: f.text };
      if (ratio >= 1.15 && f.text.length <= 60) return { kind: 'heading', level: 3, text: f.text };
      return { kind: 'paragraph', text: f.text };
    });
  }

  /* ---------- 建築圖語意分層 ---------- */
  function lineGeom(e) {
    var dx = e.x2 - e.x1, dy = e.y2 - e.y1;
    return { len: Math.hypot(dx, dy), ang: Math.atan2(dy, dx),
      mx: (e.x1 + e.x2) / 2, my: (e.y1 + e.y2) / 2 };
  }
  function angDiff(a, b) {
    var d = Math.abs(a - b) % Math.PI;
    return Math.min(d, Math.PI - d);
  }
  // entities: dxf-core 圖元格式。回傳新陣列（不改原物件），layer 改為
  // WALL/DOOR/WINDOW/DIM/TEXT/OTHER，並附 counts。
  function classifyArchEntities(entities, opts) {
    opts = opts || {};
    var wallGapMin = opts.wallGapMin || 3, wallGapMax = opts.wallGapMax || 45;
    var out = (entities || []).map(function (e) {
      var c = {}; for (var k in e) c[k] = e[k]; c.layer = 'OTHER'; return c;
    });
    var lines = [];
    out.forEach(function (e, i) { if (e.type === 'line') lines.push({ e: e, i: i, g: lineGeom(e) }); });
    // 門：弧 + 由弧心出發的線（門扇）=> DOOR
    out.forEach(function (e) {
      if (e.type !== 'arc' || !(e.r >= 15 && e.r <= 200)) return;
      var doorLine = lines.some(function (L) {
        var d1 = Math.hypot(L.e.x1 - e.cx, L.e.y1 - e.cy);
        var d2 = Math.hypot(L.e.x2 - e.cx, L.e.y2 - e.cy);
        return Math.min(d1, d2) < 3 && Math.abs(L.g.len - e.r) < e.r * 0.35;
      });
      if (doorLine) {
        e.layer = 'DOOR';
        lines.forEach(function (L) {
          var d1 = Math.hypot(L.e.x1 - e.cx, L.e.y1 - e.cy);
          var d2 = Math.hypot(L.e.x2 - e.cx, L.e.y2 - e.cy);
          if (Math.min(d1, d2) < 3 && Math.abs(L.g.len - e.r) < e.r * 0.35) L.e.layer = 'DOOR';
        });
      }
    });
    // 牆/窗：平行、投影重疊的線對；三線平行近距=窗，雙線=牆
    var partners = lines.map(function () { return []; });
    for (var a = 0; a < lines.length; a++) for (var b = a + 1; b < lines.length; b++) {
      var A = lines[a], B = lines[b];
      if (A.g.len < 30 || B.g.len < 30) continue;
      if (angDiff(A.g.ang, B.g.ang) > 0.03) continue;
      // 中點連線在法線方向的距離 = 線間距；沿線方向偏移需小於較短線長
      var nx = -Math.sin(A.g.ang), ny = Math.cos(A.g.ang);
      var tx = Math.cos(A.g.ang), ty = Math.sin(A.g.ang);
      var gap = Math.abs((B.g.mx - A.g.mx) * nx + (B.g.my - A.g.my) * ny);
      var along = Math.abs((B.g.mx - A.g.mx) * tx + (B.g.my - A.g.my) * ty);
      if (gap >= wallGapMin && gap <= wallGapMax && along < Math.min(A.g.len, B.g.len) * 0.8) {
        partners[a].push({i:b,gap:gap}); partners[b].push({i:a,gap:gap});
      }
    }
    lines.forEach(function (L, i) {
      if (L.e.layer === 'DOOR') return;
      var close = partners[i].filter(function (p) { return p.gap <= 16; }).length;
      if (close >= 2) L.e.layer = 'WINDOW';
      else if (partners[i].length >= 1) L.e.layer = 'WALL';
    });
    // 尺寸：純數字文字（常見 mm 標註）=> DIM，並標記鄰近標註線
    out.forEach(function (e) {
      if (e.type !== 'text') return;
      var t = String(e.text || '').trim();
      if (/^\d{2,5}(\.\d+)?$/.test(t) || /^\d+\s*[xX×]\s*\d+$/.test(t)) e.layer = 'DIM';
      else e.layer = 'TEXT';
    });
    var counts = {};
    out.forEach(function (e) { counts[e.layer] = (counts[e.layer] || 0) + 1; });
    return { entities: out, counts: counts };
  }

  /* ---------- 比例校正：尺寸標註推算 mm/pt ---------- */
  function estimateScale(entities) {
    var dims = (entities || []).filter(function (e) {
      return e.type === 'text' && /^\d{3,5}$/.test(String(e.text || '').trim());
    });
    var lines = (entities || []).filter(function (e) { return e.type === 'line'; });
    var ratios = [];
    dims.forEach(function (d) {
      var mm = parseFloat(d.text);
      var best = null;
      lines.forEach(function (L) {
        var g = lineGeom(L);
        if (g.len < 20) return;
        var dist = Math.hypot(g.mx - d.x, g.my - d.y);
        if (dist < 60 && (!best || dist < best.dist)) best = { len: g.len, dist: dist };
      });
      if (best) ratios.push(mm / best.len);
    });
    if (!ratios.length) return null;
    ratios.sort(function (a, b) { return a - b; });
    return { mmPerUnit: ratios[Math.floor(ratios.length / 2)], samples: ratios.length };
  }

  /* ---------- AI 視覺模型介面 ---------- */
  function aiPrompt(kind) {
    if (kind === 'arch')
      return '你是建築圖辨識助手。看這張建築平面圖，只回 JSON：' +
        '{"walls":[{"x1":0,"y1":0,"x2":0,"y2":0,"thickness_mm":0}],' +
        '"doors":[{"x":0,"y":0,"width_mm":0,"swing":"left|right"}],' +
        '"windows":[{"x1":0,"y1":0,"x2":0,"y2":0,"width_mm":0}],' +
        '"dimensions":[{"text":"","x":0,"y":0}],"scale_mm_per_px":0}' +
        '。座標用圖片像素，無法確定填 null，不要加說明文字。';
    return '你是文件版面辨識助手。看這頁文件，只回 JSON：' +
      '{"blocks":[{"kind":"heading|paragraph|list|table","level":1,"text":"",' +
      '"rows":[["儲存格"]]}]}。表格逐格填 rows，無法確定填 null，不要加說明文字。';
  }
  function parseAiStructure(text, kind) {
    if (!text) return null;
    var m = String(text).match(/\{[\s\S]*\}/);
    if (!m) return null;
    var obj;
    try { obj = JSON.parse(m[0]); } catch (e) { return null; }
    if (kind === 'arch') {
      var okArr = function (v) { return Array.isArray(v); };
      if (!okArr(obj.walls) && !okArr(obj.doors) && !okArr(obj.windows)) return null;
      ['walls', 'doors', 'windows', 'dimensions'].forEach(function (k) {
        if (!Array.isArray(obj[k])) obj[k] = [];
      });
      return obj;
    }
    if (!Array.isArray(obj.blocks) || !obj.blocks.length) return null;
    obj.blocks = obj.blocks.filter(function (b) {
      return b && ['heading', 'paragraph', 'list', 'table'].indexOf(b.kind) >= 0 &&
        (b.kind === 'table' ? Array.isArray(b.rows) : typeof b.text === 'string');
    });
    return obj.blocks.length ? obj : null;
  }

  /* ---------- 第二期：AI 結構 -> 既有 blocks 格式（Word 匯出用） ---------- */
  function structureToBlocks(structure) {
    var blocks = (structure && structure.blocks) || structure || [];
    var out = [], listBuf = [];
    function flushList() {
      if (listBuf.length) { out.push({ type: 'list', items: listBuf }); listBuf = []; }
    }
    (Array.isArray(blocks) ? blocks : []).forEach(function (b) {
      if (!b) return;
      if (b.kind === 'list') { if (b.text) listBuf.push(String(b.text)); return; }
      flushList();
      if (b.kind === 'heading')
        out.push({ type: 'heading', level: Math.min(3, Math.max(1, b.level || 1)), text: String(b.text || '') });
      else if (b.kind === 'table' && Array.isArray(b.rows))
        out.push({ type: 'table', rows: b.rows.map(function (r) {
          return (Array.isArray(r) ? r : [r]).map(function (c) { return c == null ? '' : String(c); });
        }) });
      else if (b.text) out.push({ type: 'paragraph', text: String(b.text) });
    });
    flushList();
    return out.filter(function (b) { return b.type === 'table' ? b.rows.length : (b.items || b.text); });
  }

  /* ---------- 第二期：掃描圖 AI 辨識 -> CAD 圖元 ----------
     ai: parseAiStructure(text,'arch') 結果，座標為圖片像素（左上原點）。
     opts: {imgW,imgH,pageW,pageH,yOffset} 換算到頁面 pt（左下原點）。
     牆畫雙線、窗畫三線、門畫弧+門扇、尺寸畫 DIM 文字；座標不合法
     （非數字/超出圖面 1.5 倍）一律丟棄，不把幻覺寫進 DXF。 */
  function archAiToEntities(ai, opts) {
    opts = opts || {};
    var imgW = opts.imgW || 1, imgH = opts.imgH || 1;
    var pageW = opts.pageW || imgW, pageH = opts.pageH || imgH;
    var yOff = opts.yOffset || 0;
    var sx = pageW / imgW, sy = pageH / imgH;
    var mmPerPx = ai && ai.scale_mm_per_px > 0 ? ai.scale_mm_per_px : null;
    function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
    function pt(x, y) {
      x = num(x); y = num(y);
      if (x === null || y === null) return null;
      if (x < -imgW * 0.5 || x > imgW * 1.5 || y < -imgH * 0.5 || y > imgH * 1.5) return null;
      return { x: x * sx, y: pageH - y * sy + yOff };
    }
    function offsetLines(p1, p2, halfGap, layer, n) {
      var dx = p2.x - p1.x, dy = p2.y - p1.y, len = Math.hypot(dx, dy);
      if (len < 1) return [];
      var nx = -dy / len, ny = dx / len, out = [];
      var offs = n === 3 ? [-halfGap, 0, halfGap] : [-halfGap, halfGap];
      offs.forEach(function (o) {
        out.push({ type: 'line', layer: layer,
          x1: p1.x + nx * o, y1: p1.y + ny * o,
          x2: p2.x + nx * o, y2: p2.y + ny * o });
      });
      return out;
    }
    var entities = [], counts = {};
    function add(list) { list.forEach(function (e) {
      entities.push(e); counts[e.layer] = (counts[e.layer] || 0) + 1; }); }
    ((ai && ai.walls) || []).forEach(function (w) {
      var p1 = pt(w.x1, w.y1), p2 = pt(w.x2, w.y2);
      if (!p1 || !p2) return;
      var thickPx = (w.thickness_mm > 0 && mmPerPx) ? w.thickness_mm / mmPerPx : 10;
      add(offsetLines(p1, p2, Math.max(1.5, thickPx * sx / 2), 'WALL', 2));
    });
    ((ai && ai.windows) || []).forEach(function (w) {
      var p1 = pt(w.x1, w.y1), p2 = pt(w.x2, w.y2);
      if (!p1 || !p2) return;
      add(offsetLines(p1, p2, 4, 'WINDOW', 3));
    });
    ((ai && ai.doors) || []).forEach(function (d) {
      var c = pt(d.x, d.y);
      if (!c) return;
      var widthPx = (d.width_mm > 0 && mmPerPx) ? d.width_mm / mmPerPx : 60;
      var r = Math.max(8, widthPx * sx);
      var dir = d.swing === 'left' ? -1 : 1;
      add([{ type: 'arc', layer: 'DOOR', cx: c.x, cy: c.y, r: r,
             start: dir > 0 ? 0 : Math.PI / 2, end: dir > 0 ? Math.PI / 2 : Math.PI },
           { type: 'line', layer: 'DOOR', x1: c.x, y1: c.y, x2: c.x + dir * r, y2: c.y }]);
    });
    ((ai && ai.dimensions) || []).forEach(function (d) {
      var p = pt(d.x, d.y);
      var t = String(d.text == null ? '' : d.text).trim();
      if (!p || !t) return;
      add([{ type: 'text', layer: 'DIM', x: p.x, y: p.y, height: 10, rotation: 0, text: t }]);
    });
    return { entities: entities, counts: counts };
  }

  var api = { classifyCellValue: classifyCellValue, itemsToTable: itemsToTable,
    blocksToStructure: blocksToStructure, classifyArchEntities: classifyArchEntities,
    estimateScale: estimateScale, aiPrompt: aiPrompt, parseAiStructure: parseAiStructure,
    structureToBlocks: structureToBlocks, archAiToEntities: archAiToEntities };
  global.AiConvertCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
