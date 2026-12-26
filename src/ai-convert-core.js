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
    if (kind === 'flow')
      return '你是流程圖辨識助手。看這張流程圖，只回 JSON：' +
        '{"nodes":[{"id":"n1","type":"process|decision|start|end","x":0,"y":0,"w":0,"h":0,"text":""}],' +
        '"edges":[{"from":"n1","to":"n2","label":"是|否|"}]}' +
        '。x,y 是框左上角、w,h 是框寬高，座標用圖片像素；判斷用 decision（菱形）、處理用 process（方框）、開始結束用 start/end。無法確定填 null，不要加說明文字。';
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
    if (kind === 'flow') {
      if (!Array.isArray(obj.nodes) && !Array.isArray(obj.edges)) return null;
      if (!Array.isArray(obj.nodes)) obj.nodes = [];
      if (!Array.isArray(obj.edges)) obj.edges = [];
      obj.nodes = obj.nodes.filter(function (n) {
        return n && ['process', 'decision', 'start', 'end'].indexOf(n.type) >= 0;
      });
      return obj;
    }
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


  /* ---------- 流程圖語意分層（向量圖） ----------
     方框（兩橫兩直閉合）=FLOW_BOX、菱形（四斜線閉合）=FLOW_DECISION、
     箭頭連線（含箭頭頭短線）=FLOW_ARROW、框內文字=FLOW_TEXT。 */
  function classifyFlowEntities(entities) {
    var out = (entities || []).map(function (e) {
      var c = {}; for (var k in e) c[k] = e[k]; c.layer = 'OTHER'; return c;
    });
    var lines = out.filter(function (e) { return e.type === 'line'; });
    function near(a, b, t) { return Math.abs(a - b) <= (t || 3); }
    var horiz = lines.filter(function (e) { return near(e.y1, e.y2) && Math.abs(e.x2 - e.x1) > 20; });
    var vert = lines.filter(function (e) { return near(e.x1, e.x2) && Math.abs(e.y2 - e.y1) > 15; });
    var boxes = [];
    horiz.forEach(function (t) {
      horiz.forEach(function (b) {
        if (b === t || Math.abs(b.y1 - t.y1) < 15) return;
        var x1 = Math.min(t.x1, t.x2), x2 = Math.max(t.x1, t.x2);
        if (!near(Math.min(b.x1, b.x2), x1) || !near(Math.max(b.x1, b.x2), x2)) return;
        var y1 = Math.min(t.y1, b.y1), y2 = Math.max(t.y1, b.y1);
        var hasL = vert.some(function (v) { return near(v.x1, x1) && near(Math.min(v.y1, v.y2), y1) && near(Math.max(v.y1, v.y2), y2); });
        var hasR = vert.some(function (v) { return near(v.x1, x2) && near(Math.min(v.y1, v.y2), y1) && near(Math.max(v.y1, v.y2), y2); });
        if (hasL && hasR && !boxes.some(function (x) { return near(x.x1, x1) && near(x.y1, y1); })) {
          boxes.push({ x1: x1, y1: y1, x2: x2, y2: y2 });
          [t, b].forEach(function (e) { e.layer = 'FLOW_BOX'; });
          vert.forEach(function (v) {
            if ((near(v.x1, x1) || near(v.x1, x2)) && near(Math.min(v.y1, v.y2), y1) && near(Math.max(v.y1, v.y2), y2))
              v.layer = 'FLOW_BOX';
          });
        }
      });
    });
    // 菱形：四條斜線，端點落在上/右/下/左四個頂點
    var diag = lines.filter(function (e) {
      return e.layer === 'OTHER' && Math.abs(e.x2 - e.x1) > 10 && Math.abs(e.y2 - e.y1) > 10;
    });
    var diamonds = [];
    diag.forEach(function (e) {
      var pts = [[e.x1, e.y1], [e.x2, e.y2]];
      pts.forEach(function (pt) {
        // pt 視為上或下頂點：找另一條斜線共用此點、且對稱
        var sharing = diag.filter(function (d) {
          return d !== e && ((near(d.x1, pt[0]) && near(d.y1, pt[1])) || (near(d.x2, pt[0]) && near(d.y2, pt[1])));
        });
        if (!sharing.length) return;
        var others = [e].concat(sharing).map(function (d) {
          return (near(d.x1, pt[0]) && near(d.y1, pt[1])) ? [d.x2, d.y2] : [d.x1, d.y1];
        });
        if (others.length < 2) return;
        var cx = pt[0], midY = others[0][1];
        if (!near(others[1][1], midY, 4)) return;
        var halfW = Math.abs(others[0][0] - cx);
        if (halfW < 15 || !near(Math.abs(others[1][0] - cx), halfW, 4)) return;
        var halfH = Math.abs(midY - pt[1]);
        if (halfH < 12) return;
        var cy = midY;
        if (diamonds.some(function (d) { return near(d.cx, cx, 4) && near(d.cy, cy, 4); })) return;
        // 需有下半兩條斜線接左右頂點到下頂點
        var lower = diag.filter(function (d) {
          var a = [d.x1, d.y1], b = [d.x2, d.y2];
          var touchSide = others.some(function (o) {
            return (near(a[0], o[0]) && near(a[1], o[1])) || (near(b[0], o[0]) && near(b[1], o[1]));
          });
          var touchBottom = (near(a[0], cx) && near(a[1], cy + (pt[1] < cy ? halfH : -halfH))) ||
                            (near(b[0], cx) && near(b[1], cy + (pt[1] < cy ? halfH : -halfH)));
          return touchSide && touchBottom;
        });
        if (lower.length < 2) return;
        diamonds.push({ cx: cx, cy: cy, hw: halfW, hh: halfH });
        [e].concat(sharing, lower).forEach(function (d) { d.layer = 'FLOW_DECISION'; });
      });
    });
    // 箭頭：短斜線兩條在某線端點附近（箭頭頭），主線與頭都 FLOW_ARROW；
    // 其餘未分類線若端點靠近框/菱形，也視為連線
    lines.forEach(function (e) {
      if (e.layer !== 'OTHER') return;
      var g = lineGeom(e);
      var nearShape = boxes.some(function (b) {
        return [[e.x1, e.y1], [e.x2, e.y2]].some(function (pt) {
          return pt[0] >= b.x1 - 6 && pt[0] <= b.x2 + 6 && pt[1] >= b.y1 - 6 && pt[1] <= b.y2 + 6;
        });
      }) || diamonds.some(function (d) {
        return [[e.x1, e.y1], [e.x2, e.y2]].some(function (pt) {
          return Math.abs(pt[0] - d.cx) <= d.hw + 6 && Math.abs(pt[1] - d.cy) <= d.hh + 6;
        });
      });
      if (nearShape || g.len < 25) e.layer = 'FLOW_ARROW';
    });
    out.forEach(function (e) {
      if (e.type !== 'text') return;
      var inside = boxes.some(function (b) { return e.x >= b.x1 && e.x <= b.x2 && e.y >= b.y1 - 14 && e.y <= b.y2 + 4; }) ||
        diamonds.some(function (d) { return Math.abs(e.x - d.cx) <= d.hw && Math.abs(e.y - d.cy) <= d.hh; });
      e.layer = inside ? 'FLOW_TEXT' : 'TEXT';
    });
    var counts = {};
    out.forEach(function (e) { counts[e.layer] = (counts[e.layer] || 0) + 1; });
    return { entities: out, counts: counts, boxes: boxes.length, diamonds: diamonds.length };
  }

  /* ---------- 掃描流程圖 AI 辨識 -> CAD 圖元 ---------- */
  function flowAiToEntities(ai, opts) {
    opts = opts || {};
    var imgW = opts.imgW || 1, imgH = opts.imgH || 1;
    var pageW = opts.pageW || imgW, pageH = opts.pageH || imgH, yOff = opts.yOffset || 0;
    var sx = pageW / imgW, sy = pageH / imgH;
    function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
    function pt(x, y) {
      x = num(x); y = num(y);
      if (x === null || y === null) return null;
      if (x < -imgW * 0.5 || x > imgW * 1.5 || y < -imgH * 0.5 || y > imgH * 1.5) return null;
      return { x: x * sx, y: pageH - y * sy + yOff };
    }
    var entities = [], counts = {}, centers = {};
    function add(list) { list.forEach(function (e) {
      entities.push(e); counts[e.layer] = (counts[e.layer] || 0) + 1; }); }
    function seg(a, b, layer) { return { type: 'line', layer: layer, x1: a.x, y1: a.y, x2: b.x, y2: b.y }; }
    ((ai && ai.nodes) || []).forEach(function (n, idx) {
      var tl = pt(n.x, n.y);
      var w = num(n.w), h = num(n.h);
      if (!tl || !(w > 5) || !(h > 5) || w > imgW * 1.5 || h > imgH * 1.5) return;
      var br = { x: tl.x + w * sx, y: tl.y - h * sy };
      var cx = (tl.x + br.x) / 2, cy = (tl.y + br.y) / 2;
      centers[n.id || ('n' + idx)] = { cx: cx, cy: cy, x1: tl.x, y1: br.y, x2: br.x, y2: tl.y };
      if (n.type === 'decision') {
        var top = { x: cx, y: tl.y }, right = { x: br.x, y: cy },
            bot = { x: cx, y: br.y }, left = { x: tl.x, y: cy };
        add([seg(top, right, 'FLOW_DECISION'), seg(right, bot, 'FLOW_DECISION'),
             seg(bot, left, 'FLOW_DECISION'), seg(left, top, 'FLOW_DECISION')]);
      } else {
        var layer = 'FLOW_BOX';
        add([seg(tl, { x: br.x, y: tl.y }, layer), seg({ x: br.x, y: tl.y }, br, layer),
             seg(br, { x: tl.x, y: br.y }, layer), seg({ x: tl.x, y: br.y }, tl, layer)]);
      }
      var t = String(n.text == null ? '' : n.text).trim();
      if (t) add([{ type: 'text', layer: 'FLOW_TEXT', x: cx - t.length * 4, y: cy - 5,
                    height: 10, rotation: 0, text: t }]);
    });
    ((ai && ai.edges) || []).forEach(function (e) {
      var a = centers[e.from], b = centers[e.to];
      if (!a || !b) return;
      var vertical = Math.abs(b.cy - a.cy) >= Math.abs(b.cx - a.cx);
      var p1 = vertical ? { x: a.cx, y: b.cy < a.cy ? a.y1 : a.y2 }
                        : { x: b.cx < a.cx ? a.x1 : a.x2, y: a.cy };
      var p2 = vertical ? { x: b.cx, y: b.cy < a.cy ? b.y2 : b.y1 }
                        : { x: b.cx < a.cx ? b.x2 : b.x1, y: b.cy };
      var dx = p2.x - p1.x, dy = p2.y - p1.y, len = Math.hypot(dx, dy);
      if (len < 2) return;
      var ux = dx / len, uy = dy / len, hs = Math.min(12, len * 0.35);
      var h1 = { x: p2.x - ux * hs - uy * hs * 0.45, y: p2.y - uy * hs + ux * hs * 0.45 };
      var h2 = { x: p2.x - ux * hs + uy * hs * 0.45, y: p2.y - uy * hs - ux * hs * 0.45 };
      add([seg(p1, p2, 'FLOW_ARROW'), seg(p2, h1, 'FLOW_ARROW'), seg(p2, h2, 'FLOW_ARROW')]);
      var lab = String(e.label == null ? '' : e.label).trim();
      if (lab) add([{ type: 'text', layer: 'FLOW_TEXT', x: (p1.x + p2.x) / 2 + 4,
                      y: (p1.y + p2.y) / 2, height: 10, rotation: 0, text: lab }]);
    });
    return { entities: entities, counts: counts };
  }

  var api = { classifyCellValue: classifyCellValue, itemsToTable: itemsToTable,
    blocksToStructure: blocksToStructure, classifyArchEntities: classifyArchEntities,
    estimateScale: estimateScale, aiPrompt: aiPrompt, parseAiStructure: parseAiStructure,
    structureToBlocks: structureToBlocks, archAiToEntities: archAiToEntities,
    classifyFlowEntities: classifyFlowEntities, flowAiToEntities: flowAiToEntities };
  global.AiConvertCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
