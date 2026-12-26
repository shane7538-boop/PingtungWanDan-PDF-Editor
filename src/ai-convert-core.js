/* PWD-Editor - AI 轉換核心（#238 第一期，瀏覽器與 Node 共用）
   目標：PDF 轉 Word/Excel 的版面表格辨識、建築 PDF 圖轉 CAD 的語意分層。
   設計：幾何/版面啟發式為底（無模型也能用，不是空包彈），
   AI 視覺模型以 JSON 結構回覆增強，parseAiStructure 驗證後才採用，
   驗證失敗一律退回啟發式結果，絕不把模型幻覺直接寫進檔案。 */
(function (global) {
  'use strict';

  /* ---------- Excel 儲存格型別辨識 ---------- */
  function classifyCellValue(raw) {
    var s = String(raw == null ? '' : raw).trim()
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 65248); })
      .replace(/[﹩＄]/g, '$').replace(/，/g, ',').replace(/．/g, '.')
      .replace(/^(NT|US)\s*\$/i, '$1$');
    /* 手寫金額尾綴 16,800.- / 16,800- 視為整數金額 */
    var hw = s.match(/^(-?[\d,]+(?:\.\d+)?)\s*(?:\.-|-)$/);
    if (hw && /\d/.test(hw[1]) && s.length > 2)
      return { type: 'number', value: parseFloat(hw[1].replace(/,/g, '')), text: s };
    if (!s) return { type: 'empty', value: null, text: s };
    var m;
    // 百分比 12.5% / 12.5％
    if ((m = s.match(/^(-?[\d,]+(?:\.\d+)?)\s*[%％]$/)))
      return { type: 'percent', value: parseFloat(m[1].replace(/,/g, '')) / 100, text: s };
    // 金額 NT$1,234 / $1,234.50 / 1,234元
    if (((m = s.match(/^(-)?\s*(?:NT\$|US\$|\$|¥|￥)\s*(-?[\d,]+(?:\.\d+)?)$/)) &&
         (m = [m[0], (m[1] ? '-' : '') + m[2]])) ||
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

  /* ---------- 文字項目 -> 表格（列聚類 + 欄切分 + 型別 + 樣式） ----------
     items 接受三種來源格式，統一正規化（#238 wang 範例重現）：
     1) pageText 文字層 {str,transform,width,height,fontName}（y 為 PDF 左下原點）
     2) OCR 字 {text,x,y,w,h}（y 為左上原點；opts.flipY 時 y 為左下原點）
     3) 測試/幾何 {str,x,y,w,h,bold,size,color,fill}
     舊版只讀 x/y，pageText 項目全變 x=0,y=0 壓成一列；圖片型 PDF
     無文字層則整頁空白，匯出端改走 AI 視覺/OCR（見 app.js）。 */
  function normalizeTextItem(i, opts) {
    opts = opts || {};
    var str = String(i && (i.str != null ? i.str : i.text) || '').trim();
    if (!str) return null;
    var x, y, w, h;
    if (Array.isArray(i.transform)) {
      x = i.transform[4] || 0; y = -(i.transform[5] || 0);
      h = Math.abs(i.transform[3]) || i.height || 10; w = i.width || 0;
    } else {
      x = i.x || 0; y = opts.flipY ? -(i.y || 0) : (i.y || 0);
      w = i.w || i.width || 0; h = i.h || i.height || 10;
    }
    var font = String(i.fontName || '');
    return { str: str, x: x, y: y, w: w, h: h,
      size: i.size || h, bold: !!i.bold || /bold|black|heavy/i.test(font),
      italic: !!i.italic || /italic|oblique/i.test(font),
      color: normColor(i.color), fill: normColor(i.fill),
      align: normAlign(i.align), strike: !!i.strike,
      conf: i.conf != null ? i.conf : i.confidence };
  }
  function normColor(c) {
    if (!c) return null;
    var m = String(c).trim().match(/^#?([0-9a-fA-F]{6})$/);
    return m ? m[1].toUpperCase() : null;
  }
  function normAlign(a) {
    return ['left', 'center', 'right'].indexOf(a) >= 0 ? a : null;
  }
  function styledCell(text, style) {
    var t = classifyCellValue(text);
    var st = {};
    style = style || {};
    ['bold', 'italic', 'strike', 'wrap'].forEach(function (k) { if (style[k]) st[k] = true; });
    if (style.size) st.size = Math.min(36, Math.max(8, Math.round(style.size * 10) / 10));
    if (normColor(style.color)) st.color = normColor(style.color);
    if (normColor(style.fill)) st.fill = normColor(style.fill);
    st.align = normAlign(style.align) ||
      ((t.type === 'number' || t.type === 'currency' || t.type === 'percent') ? 'right' : 'left');
    st.valign = ['top', 'center', 'bottom'].indexOf(style.valign) >= 0 ? style.valign : 'center';
    if (style.border && style.border !== 'none') st.border = style.border;
    if (t.type === 'currency') st.numFmt = '"$"#,##0.00';
    else if (t.type === 'percent') st.numFmt = '0.00%';
    else if (t.type === 'date') st.numFmt = 'yyyy/mm/dd';
    else if (t.type === 'number' && /,/.test(String(text))) st.numFmt = /\./.test(String(text)) ? '#,##0.00' : '#,##0';
    var cell = { text: String(text == null ? '' : text), style: st };
    if (t.type === 'date') {
      var dp = String(t.value).split('-');
      cell.value = Math.round((Date.UTC(+dp[0], +dp[1] - 1, +dp[2]) -
        Date.UTC(1899, 11, 30)) / 86400000);
      cell.type = t.type;
    } else if (t.type !== 'text' && t.type !== 'empty') {
      cell.value = t.value; cell.type = t.type;
    }
    return cell;
  }
  /* OCR 清理（#238 wang 4 張報價單實測）：低解析圖 OCR 會把表格格線
     認成 | ˍ 等符號、每字一詞，欄數爆到上限、內容全是噪聲。
     濾低信心與純符號詞，同行相鄰字合併成詞組再分欄。 */
  function cleanOcrItems(its) {
    var ws = its.filter(function (w) {
      if (w.conf != null && w.conf < 35) return false;
      return !/^[|ˍ﹍_~﹁﹂【】\[\]{}()<>\\\/+=*•·.,:;'"`^﹒﹕-]+$/.test(w.str.trim());
    }).sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var out = [];
    ws.forEach(function (w) {
      var last = out[out.length - 1];
      if (last && Math.abs(w.y - last.y) <= Math.max(4, Math.min(w.h, last.h) * 0.6) &&
          w.x >= last.x && w.x - (last.x + last.w) <= Math.max(6, last.h * 0.9)) {
        var gap = w.x - (last.x + last.w);
        last.str += (gap > last.h * 0.55 &&
          !/[\u4e00-\u9fff]$/.test(last.str) ? ' ' : '') + w.str;
        last.w = w.x + w.w - last.x;
        last.h = Math.max(last.h, w.h);
        last.size = Math.max(last.size || 0, w.size || 0);
      } else out.push(Object.assign({}, w));
    });
    return out;
  }
  function itemsToTable(items, opts) {
    opts = opts || {};
    var its = (items || []).map(function (i) { return normalizeTextItem(i, opts); })
      .filter(Boolean).sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    if (its.some(function (i) { return i.conf != null; })) its = cleanOcrItems(its);
    if (!its.length) return { rows: [], cols: 0, typedRows: [], styledRows: [],
      colWidths: [], rowHeights: [], merges: [] };
    var rowTol = opts.rowTol || 4;
    var rows = [];
    its.forEach(function (it) {
      var r = rows[rows.length - 1];
      if (r && Math.abs(it.y - r.y) <= Math.max(rowTol, it.h * 0.6)) r.items.push(it);
      else rows.push({ y: it.y, items: [it] });
    });
    /* 欄聚類：起點接近同欄；右緣對齊（金額靠右）即使起點差很多也同欄 */
    var colGap = opts.colGap || 18;
    var cols = [];
    its.forEach(function (it) {
      var right = it.x + it.w;
      var c = cols.find(function (c) {
        return Math.abs(c.x - it.x) <= colGap ||
          (it.w > 0 && Math.abs(c.right - right) <= colGap && Math.abs(c.x - it.x) <= 110);
      });
      if (!c) { c = { x: it.x, right: right }; cols.push(c); }
      c.x = Math.min(c.x, it.x); c.right = Math.max(c.right, right);
    });
    cols.sort(function (a, b) { return a.x - b.x; });
    /* 欄數過多（每字一欄）時併到上限，保留最左欄界 */
    var maxCols = opts.maxCols || 8;
    if (cols.length > maxCols) cols = cols.slice(0, maxCols - 1)
      .concat([{ x: cols[maxCols - 1].x, right: cols[cols.length - 1].right }]);
    function colOf(it) {
      var ci = 0, best = 1e18, right = it.x + it.w;
      cols.forEach(function (c, k) {
        var d = Math.min(Math.abs(c.x - it.x), Math.abs(c.right - right) + 4);
        if (d < best) { best = d; ci = k; }
      });
      return ci;
    }
    var out = [], styledRows = [], rowHeights = [], merges = [];
    var pageW = opts.pageW || Math.max.apply(null, its.map(function (i) { return i.x + i.w; }));
    rows.forEach(function (r, ri) {
      /* 大段落間距留空白列，保留版面呼吸感 */
      if (ri > 0) {
        var gap = r.y - rows[ri - 1].y;
        var lineH = Math.max(10, r.items[0].h);
        if (gap > lineH * 4.2) {
          out.push(cols.map(function () { return ''; }));
          styledRows.push(cols.map(function () { return styledCell('', {}); }));
          rowHeights.push(Math.min(28, Math.max(8, gap * 0.35)));
        }
      }
      var cells = cols.map(function () { return ''; });
      var cellItems = cols.map(function () { return []; });
      r.items.sort(function (a, b) { return a.x - b.x; }).forEach(function (it) {
        var ci = colOf(it);
        cellItems[ci].push(it);
        cells[ci] = cells[ci] ? cells[ci] + ' ' + it.str : it.str;
      });
      var nonEmpty = cells.filter(function (c) { return c; }).length;
      var maxH = Math.max.apply(null, r.items.map(function (i) { return i.h; }).concat([10]));
      var isHeader = ri === 0 && nonEmpty >= 2 &&
        r.items.some(function (i) { return i.bold; });
      var styled = cells.map(function (text, ci) {
        var list = cellItems[ci];
        var first = list[0] || {};
        return styledCell(text, {
          bold: list.some(function (i) { return i.bold; }) || isHeader,
          italic: list.some(function (i) { return i.italic; }),
          strike: list.some(function (i) { return i.strike; }),
          size: Math.max.apply(null, list.map(function (i) { return i.size || 11; }).concat([11])),
          color: first.color, fill: first.fill || (isHeader ? 'F2F2F2' : null),
          align: first.align,
          border: nonEmpty >= 2 ? (isHeader ? 'bottom' : 'bottom-light') : null,
          wrap: true
        });
      });
      /* 單欄長行（標題/段落）跨欄合併，照原版面一整行 */
      if (nonEmpty === 1 && cols.length > 1) {
        var only = r.items[0];
        if (only.w > pageW * 0.42 || only.size >= 15) {
          var ci0 = cells.findIndex(function (c) { return c; });
          if (ci0 >= 0 && ci0 < cols.length - 1)
            merges.push({ r: out.length, c: ci0, rowSpan: 1, colSpan: cols.length - ci0 });
        }
      }
      out.push(cells); styledRows.push(styled);
      rowHeights.push(Math.min(64, Math.max(16, maxH * 1.55)));
    });
    var colWidths = cols.map(function (c, k) {
      var nextX = k + 1 < cols.length ? cols[k + 1].x : Math.max(c.right, pageW);
      var pt = Math.max(42, nextX - c.x);
      return Math.min(72, Math.max(12, Math.round(pt / 6.4 * 10) / 10));
    });
    return { rows: out, cols: cols.length,
      typedRows: out.map(function (r) { return r.map(classifyCellValue); }),
      styledRows: styledRows, colWidths: colWidths,
      rowHeights: rowHeights, merges: merges };
  }
  /* 文字/OCR 項目 -> 可直接餵 buildXlsx 的樣式工作表 */
  function itemsToSheet(items, opts) {
    var t = itemsToTable(items, opts);
    return { rows: t.styledRows, plainRows: t.rows, colWidths: t.colWidths,
      rowHeights: t.rowHeights, merges: t.merges, cols: t.cols };
  }
  /* AI 文件結構 -> 樣式工作表：全部區塊照順序排（標題/段落/表格），
     不再只取第一個表格丟掉抬頭、客戶、總計（#238 報價單範例）。 */
  function structureToSheet(structure) {
    var blocks = (structure && structure.blocks) || [];
    var tableCols = 0, ratios = null;
    blocks.forEach(function (b) {
      if (b && b.kind === 'table' && Array.isArray(b.rows)) {
        var bc = b.cols || b.rows.reduce(function (m, r) {
          return Math.max(m, Array.isArray(r) ? r.length : 1); }, 0);
        if (bc >= tableCols) {
          tableCols = bc;
          if (Array.isArray(b.colWidths) && b.colWidths.length) ratios = b.colWidths;
        }
      }
    });
    var cols = Math.max(2, tableCols);
    var rows = [], plainRows = [], rowHeights = [], merges = [];
    function pushRow(cells, height, mergeAll) {
      var plain = cells.map(function (c) { return c.text; });
      while (cells.length < cols) { cells.push(styledCell('', {})); plain.push(''); }
      if (mergeAll && cols > 1)
        merges.push({ r: rows.length, c: 0, rowSpan: 1, colSpan: cols });
      rows.push(cells); plainRows.push(plain); rowHeights.push(height);
    }
    function spacer() { pushRow([styledCell('', {})], 8, false); }
    blocks.forEach(function (b, bi) {
      if (!b) return;
      var st = b.style || {};
      if (b.kind === 'table' && Array.isArray(b.rows)) {
        var baseRow = rows.length;
        b.rows.forEach(function (row, ri) {
          var arr = Array.isArray(row) ? row : [row];
          var isHeader = ri === 0 && b.header !== false;
          var rowText = arr.map(function (c) {
            return c && typeof c === 'object' ? String(c.text || '') : String(c == null ? '' : c);
          }).join(' ');
          var isTotal = /總計|合計|總金額|grand total|^total/i.test(rowText);
          var maxLines = 1;
          var cells = arr.map(function (c, ci) {
            var obj = c && typeof c === 'object' ? c : { text: c == null ? '' : String(c) };
            var cs = obj.style || {};
            /* 依欄寬比例估換行數，列高不足會裁切規格說明（範例2） */
            var ratioSum = ratios ? ratios.reduce(function (a, v) { return a + (Number(v) || 0); }, 0) : 0;
            var colChars = ratios && ratioSum ?
              Math.max(6, 112 * (Number(ratios[ci]) || ratioSum / cols) / ratioSum) *
              (ci === 0 && arr.length < cols ? 4 : 1) : 18;
            String(obj.text || '').split('\n').forEach(function (line) {
              var w = 0;
              for (var ch = 0; ch < line.length; ch++)
                w += line.charCodeAt(ch) > 255 ? 2 : 1;
              maxLines = Math.max(maxLines, Math.ceil(w / colChars));
            });
            if ((obj.colSpan > 1 || obj.rowSpan > 1) && !obj.covered)
              merges.push({ r: baseRow + ri, c: ci,
                rowSpan: obj.rowSpan || 1, colSpan: obj.colSpan || 1 });
            return styledCell(obj.text, {
              bold: cs.bold || isHeader || isTotal, italic: cs.italic,
              strike: cs.strike, size: cs.size || st.size || 11,
              color: cs.color || st.color,
              fill: cs.fill || (isHeader ? (st.fill || 'F2F2F2') : null),
              align: cs.align, valign: cs.valign,
              border: cs.border || b.borders || 'all', wrap: true
            });
          });
          /* 窄表（單號/總計 2 欄）放進寬工作表：首格合併擴展，
             金額落在右側，不擠在左邊兩欄 */
          if (arr.length > 1 && arr.length < cols &&
              !arr.some(function (c) { return c && (c.colSpan > 1 || c.rowSpan > 1); })) {
            var pad = cols - arr.length;
            merges.push({ r: baseRow + ri, c: 0, rowSpan: 1, colSpan: pad + 1 });
            var tail = cells.slice(1);
            cells = [cells[0]];
            for (var pi = 0; pi < pad; pi++) cells.push(styledCell('', {}));
            cells = cells.concat(tail);
          }
          pushRow(cells, Math.max(isHeader ? 24 : 22, maxLines * 16 + 6), false);
        });
      } else if (b.text) {
        var level = b.kind === 'heading' ? Math.min(3, Math.max(1, b.level || 1)) : 0;
        var size = st.size || (level === 1 ? 18 : level === 2 ? 14 : level === 3 ? 12 : 11);
        var text = (b.kind === 'list' ? '• ' : '') + String(b.text);
        pushRow([styledCell(text, {
          bold: st.bold || level > 0, italic: st.italic, strike: st.strike, size: size,
          color: st.color || (level === 1 && st.fill ? 'FFFFFF' : null),
          fill: st.fill, align: st.align || (level === 1 && st.fill ? 'center' : 'left'),
          wrap: true
        })], Math.max(20, size * 1.9, text.split('\n').length * 17), true);
      }
      if (bi < blocks.length - 1 && b.kind !== 'list') spacer();
    });
    var colWidths;
    if (ratios && ratios.length) {
      var sum = ratios.reduce(function (a, v) { return a + (Number(v) || 0); }, 0) || 1;
      colWidths = [];
      for (var k = 0; k < cols; k++)
        colWidths.push(Math.max(9, Math.round(112 * (Number(ratios[k]) || sum / cols) / sum)));
    } else if (cols === 2) colWidths = [76, 30];
    else {
      colWidths = [];
      for (var j = 0; j < cols; j++) colWidths.push(j === 0 ? 52 : Math.max(16, 60 / (cols - 1)));
    }
    return { rows: rows, plainRows: plainRows, colWidths: colWidths,
      rowHeights: rowHeights, merges: merges, cols: cols };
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

  /* ---------- 設備圖示 -> CAD 圖塊 ----------
     流程圖/平面圖的設備圖示（閥門/泵浦/馬達/開關等）辨識後，
     同類圖示歸成一個 DXF BLOCK 定義，圖面以 INSERT 重複插入
     （位置/比例/旋轉），在 CAD 裡可整批改圖塊、計數。
     符號幾何以原點為中心、寬高約 20 單位繪製（通用圖例畫法，
     非複製任何圖庫）；插入比例 = 圖示實際寬 / 20。 */
  var EQUIP_TYPES = {
    valve:    { label: '閥門', block: 'EQ_VALVE' },
    pump:     { label: '泵浦', block: 'EQ_PUMP' },
    motor:    { label: '馬達', block: 'EQ_MOTOR' },
    fan:      { label: '風機', block: 'EQ_FAN' },
    switch:   { label: '開關', block: 'EQ_SWITCH' },
    breaker:  { label: '斷路器', block: 'EQ_BREAKER' },
    instrument: { label: '儀表', block: 'EQ_INSTRUMENT' },
    tank:     { label: '槽體', block: 'EQ_TANK' },
    light:    { label: '燈具', block: 'EQ_LIGHT' },
    outlet:   { label: '插座', block: 'EQ_OUTLET' },
    equipment: { label: '設備', block: 'EQ_EQUIPMENT' }
  };
  var EQUIP_PROMPT = '"symbols":[{"type":"valve|pump|motor|fan|switch|breaker|instrument|tank|light|outlet|equipment",' +
    '"x":0,"y":0,"w":0,"h":0,"rotation":0,"confidence":0.9,"label":""}]';
  function equipSymbolEntities(type) {
    function L(x1, y1, x2, y2) { return { type: 'line', layer: 'EQUIP', x1: x1, y1: y1, x2: x2, y2: y2 }; }
    function C(cx, cy, r) { return { type: 'circle', layer: 'EQUIP', cx: cx, cy: cy, r: r }; }
    function T(text, x, y, h) { return { type: 'text', layer: 'EQUIP', x: x, y: y, height: h || 7, rotation: 0, text: text }; }
    switch (type) {
      case 'valve': // 雙三角（蝶結）+ 閥桿
        return [L(-10, -6, -10, 6), L(-10, 6, 10, -6), L(10, -6, 10, 6), L(10, 6, -10, -6),
                L(0, 0, 0, 10), L(-5, 10, 5, 10)];
      case 'pump': // 圓 + 出口三角
        return [C(0, 0, 9), L(-9, 0, 0, -9), L(0, -9, 0, 9), L(0, 9, -9, 0), L(9, 0, 14, 0)];
      case 'motor': return [C(0, 0, 10), T('M', -3.5, -3.5, 8)];
      case 'fan': // 圓 + 三葉
        return [C(0, 0, 10), L(0, 0, 0, 9), L(0, 0, 8, -5), L(0, 0, -8, -5), C(0, 0, 2.5)];
      case 'switch': // 觸點 + 斜刀
        return [C(-8, 0, 2), C(8, 0, 2), L(-8, 0, 6, 8), L(-14, 0, -10, 0), L(10, 0, 14, 0)];
      case 'breaker': // 方框 + X
        return [L(-8, -8, 8, -8), L(8, -8, 8, 8), L(8, 8, -8, 8), L(-8, 8, -8, -8),
                L(-8, -8, 8, 8), L(8, -8, -8, 8)];
      case 'instrument': // 儀表圓 + 指針
        return [C(0, 0, 10), L(0, 0, 6, 6), L(-10, 0, -14, 0), L(10, 0, 14, 0)];
      case 'tank': // 槽體 + 液位線
        return [L(-10, -10, 10, -10), L(10, -10, 10, 10), L(10, 10, -10, 10), L(-10, 10, -10, -10),
                L(-10, 2, 10, 2)];
      case 'light': // 燈具圓 + X
        return [C(0, 0, 9), L(-6.5, -6.5, 6.5, 6.5), L(6.5, -6.5, -6.5, 6.5)];
      case 'outlet': // 插座半圓 + 兩孔
        return [{ type: 'arc', layer: 'EQUIP', cx: 0, cy: 0, r: 9, start: 0, end: Math.PI },
                L(-9, 0, 9, 0), L(-3, 0, -3, 5), L(3, 0, 3, 5)];
      default: // equipment 通用方框 + 對角
        return [L(-10, -8, 10, -8), L(10, -8, 10, 8), L(10, 8, -10, 8), L(-10, 8, -10, -8),
                L(-10, -8, 10, 8)];
    }
  }
  // 驗證 AI symbols：型別在清單內、座標數字、信心度夾 0..1
  function sanitizeSymbols(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (s) {
      return s && EQUIP_TYPES[s.type] &&
        ['x', 'y', 'w', 'h'].every(function (k) { return typeof s[k] === 'number' && isFinite(s[k]); }) &&
        s.w > 2 && s.h > 2;
    }).map(function (s) {
      var c = typeof s.confidence === 'number' && isFinite(s.confidence) ? s.confidence : 0.5;
      return { type: s.type, x: s.x, y: s.y, w: s.w, h: s.h,
        rotation: typeof s.rotation === 'number' && isFinite(s.rotation) ? s.rotation : 0,
        confidence: Math.min(1, Math.max(0, c)),
        label: String(s.label == null ? '' : s.label).slice(0, 40) };
    });
  }
  /* AI symbols（圖片像素，左上原點）-> 圖塊定義 + INSERT 清單。
     同類共用一個 BLOCK；信心度 <0.6 標 uncertain 供預覽校正。 */
  function equipSymbolsToBlocks(symbols, opts) {
    opts = opts || {};
    var imgW = opts.imgW || 1, imgH = opts.imgH || 1;
    var pageW = opts.pageW || imgW, pageH = opts.pageH || imgH, yOff = opts.yOffset || 0;
    var sx = pageW / imgW, sy = pageH / imgH;
    var blocksByName = {}, inserts = [];
    sanitizeSymbols(symbols).forEach(function (s) {
      if (s.x < -imgW * 0.5 || s.x > imgW * 1.5 || s.y < -imgH * 0.5 || s.y > imgH * 1.5 ||
          s.w > imgW || s.h > imgH) return; // 幻覺座標丟棄
      var info = EQUIP_TYPES[s.type];
      if (!blocksByName[info.block])
        blocksByName[info.block] = { name: info.block, type: s.type, label: info.label,
          entities: equipSymbolEntities(s.type) };
      inserts.push({ type: 'insert', layer: 'EQUIP', block: info.block, equipType: s.type,
        x: (s.x + s.w / 2) * sx, y: pageH - (s.y + s.h / 2) * sy + yOff,
        scale: Math.max(0.1, (s.w * sx) / 20),
        rotation: -s.rotation * Math.PI / 180,
        confidence: s.confidence, uncertain: s.confidence < 0.6,
        label: s.label || info.label });
    });
    return { blocks: Object.keys(blocksByName).map(function (k) { return blocksByName[k]; }),
             inserts: inserts };
  }
  /* 向量圖重複小圖示偵測：未分類（OTHER/向量層）的小型封閉圖元
     （圓/封閉多段線，寬高 6..70）同形同尺寸出現 >=3 次者，
     歸成圖塊（幾何取第一個正規化到原點），原圖元換成 INSERT。
     只動重複圖示，不碰牆/門/流程框等已分類圖元。 */
  function detectRepeatedSymbols(entities, opts) {
    opts = opts || {};
    var minCount = opts.minCount || 3;
    function bbox(e) {
      if (e.type === 'circle') return { x1: e.cx - e.r, y1: e.cy - e.r, x2: e.cx + e.r, y2: e.cy + e.r };
      if (e.type === 'polyline' && e.closed && e.points.length >= 3) {
        var xs = e.points.map(function (p) { return p[0]; }), ys = e.points.map(function (p) { return p[1]; });
        return { x1: Math.min.apply(null, xs), y1: Math.min.apply(null, ys),
                 x2: Math.max.apply(null, xs), y2: Math.max.apply(null, ys) };
      }
      return null;
    }
    var groups = {};
    (entities || []).forEach(function (e, i) {
      if (e.layer && !/^(OTHER|PDF)/.test(e.layer)) return;
      var b = bbox(e); if (!b) return;
      var w = b.x2 - b.x1, h = b.y2 - b.y1;
      if (w < 6 || h < 6 || w > 70 || h > 70) return;
      var sig = e.type + ':' + Math.round(w / 2) + 'x' + Math.round(h / 2) +
        (e.type === 'polyline' ? ':' + e.points.length : '');
      (groups[sig] = groups[sig] || []).push({ e: e, i: i, b: b, w: w, h: h });
    });
    var blocks = [], inserts = [], replaced = {};
    Object.keys(groups).forEach(function (sig, gi) {
      var g = groups[sig];
      if (g.length < minCount) return;
      var name = 'EQ_REPEAT_' + (gi + 1);
      var first = g[0], cx = (first.b.x1 + first.b.x2) / 2, cy = (first.b.y1 + first.b.y2) / 2;
      var geom;
      if (first.e.type === 'circle')
        geom = [{ type: 'circle', layer: 'EQUIP', cx: 0, cy: 0, r: first.e.r }];
      else
        geom = [{ type: 'polyline', layer: 'EQUIP', closed: true,
          points: first.e.points.map(function (p) { return [p[0] - cx, p[1] - cy]; }),
          bulges: (first.e.bulges || []).slice() }];
      blocks.push({ name: name, type: 'equipment', label: '重複圖示', entities: geom });
      g.forEach(function (it) {
        replaced[it.i] = true;
        inserts.push({ type: 'insert', layer: 'EQUIP', block: name, equipType: 'equipment',
          x: (it.b.x1 + it.b.x2) / 2, y: (it.b.y1 + it.b.y2) / 2,
          scale: first.w ? it.w / first.w : 1, rotation: 0,
          confidence: 1, uncertain: false, label: '重複圖示' });
      });
    });
    var rest = (entities || []).filter(function (e, i) { return !replaced[i]; });
    return { entities: rest, blocks: blocks, inserts: inserts };
  }
  // 圖塊清單彙總（預覽校正用）：每種圖塊數量、不確定數
  function summarizeBlocks(blocks, inserts) {
    return (blocks || []).map(function (b) {
      var mine = (inserts || []).filter(function (i) { return i.block === b.name; });
      return { name: b.name, type: b.type, label: b.label, count: mine.length,
        uncertain: mine.filter(function (i) { return i.uncertain; }).length };
    }).filter(function (s) { return s.count > 0; });
  }
  // 展開 INSERT 成一般圖元（DWG 寫入不支援圖塊時的退路，不變空包彈）
  function expandInserts(blocks, inserts) {
    var byName = {};
    (blocks || []).forEach(function (b) { byName[b.name] = b; });
    var out = [];
    (inserts || []).forEach(function (ins) {
      var b = byName[ins.block]; if (!b) return;
      var s = ins.scale || 1, cos = Math.cos(ins.rotation || 0), sin = Math.sin(ins.rotation || 0);
      function xf(x, y) { return [ins.x + (x * cos - y * sin) * s, ins.y + (x * sin + y * cos) * s]; }
      b.entities.forEach(function (e) {
        if (e.type === 'line') {
          var a = xf(e.x1, e.y1), c = xf(e.x2, e.y2);
          out.push({ type: 'line', layer: ins.layer, x1: a[0], y1: a[1], x2: c[0], y2: c[1] });
        } else if (e.type === 'circle') {
          var c2 = xf(e.cx, e.cy);
          out.push({ type: 'circle', layer: ins.layer, cx: c2[0], cy: c2[1], r: e.r * s });
        } else if (e.type === 'arc') {
          var c3 = xf(e.cx, e.cy);
          out.push({ type: 'arc', layer: ins.layer, cx: c3[0], cy: c3[1], r: e.r * s,
            start: e.start + (ins.rotation || 0), end: e.end + (ins.rotation || 0) });
        } else if (e.type === 'polyline') {
          out.push({ type: 'polyline', layer: ins.layer, closed: !!e.closed,
            points: e.points.map(function (p) { return xf(p[0], p[1]); }),
            bulges: (e.bulges || []).slice() });
        } else if (e.type === 'text') {
          var c4 = xf(e.x, e.y);
          out.push({ type: 'text', layer: ins.layer, x: c4[0], y: c4[1],
            height: (e.height || 7) * s, rotation: (e.rotation || 0) + (ins.rotation || 0), text: e.text });
        }
      });
    });
    return out;
  }

  /* ---------- AI 視覺模型介面（#238 1:1 還原加強） ----------
     提示詞要求完整區塊+表格結構+樣式；parseAiStructure 做 JSON
     驗證修復（欄數一致、補齊缺格、合併夾限、金額型別），修復
     處數記在 obj.repairs，驗證不過（無 blocks）回 null，匯出端
     明說需啟動視覺模型，不靜默產糟糕檔。 */
  var BORDER_MODES = ['all', 'horizontal', 'vertical', 'outer', 'bottom', 'none'];
  function sanitizeStyle(st) {
    st = st || {};
    var out = {};
    ['bold', 'italic', 'strike', 'wrap'].forEach(function (k) { if (st[k]) out[k] = true; });
    if (typeof st.size === 'number' && isFinite(st.size))
      out.size = Math.min(48, Math.max(7, st.size));
    if (normColor(st.color)) out.color = normColor(st.color);
    if (normColor(st.fill)) out.fill = normColor(st.fill);
    if (normAlign(st.align)) out.align = st.align;
    if (['top', 'center', 'bottom'].indexOf(st.valign) >= 0) out.valign = st.valign;
    if (BORDER_MODES.indexOf(st.border) >= 0) out.border = st.border;
    return out;
  }
  function sanitizeCell(c) {
    var obj = c && typeof c === 'object' ? c : { text: c };
    var text = obj.text != null ? obj.text : (obj.value != null && typeof obj.value !== 'object' ? obj.value : '');
    var cell = { text: String(text == null ? '' : text).slice(0, 1000),
                 style: sanitizeStyle(obj.style) };
    var cs = Math.floor(Number(obj.colSpan) || 1), rs = Math.floor(Number(obj.rowSpan) || 1);
    if (cs > 1) cell.colSpan = cs;
    if (rs > 1) cell.rowSpan = rs;
    var t = classifyCellValue(cell.text);
    if (t.type !== 'text' && t.type !== 'empty') {
      cell.valueType = t.type; cell.value = t.value;
    }
    return cell;
  }
  function docPrompt(target) {
    return '你是文件版面 1:1 還原助手。看這頁文件（可能是圖片型 PDF 或掃描報價單），' +
      '把整頁照原版面轉成 ' + target + '，只回一個 JSON 物件，不要 markdown、不要說明：' +
      '{"blocks":[' +
      '{"kind":"heading","level":1,"text":"標題","style":{"bold":true,"size":18,"color":"FFFFFF","fill":"000000","align":"center"}},' +
      '{"kind":"paragraph","text":"公司/客戶/日期等資訊","style":{"size":11,"align":"left"}},' +
      '{"kind":"list","text":"條款一項","style":{"size":10}},' +
      '{"kind":"table","header":true,"borders":"all|horizontal|vertical|outer|none",' +
      '"colWidths":[10,30,25,10,10,15],"rows":[[{"text":"表頭","colSpan":1,"rowSpan":1,' +
      '"style":{"bold":true,"size":11,"color":null,"fill":"F2F2F2","align":"center","valign":"center","strike":false}}]]}]}。' +
      '完整性規則：抬頭/LOGO文字、文件標題橫幅、單號/日期/客戶/公司資訊、每一個表格、' +
      '小計/稅額/總計、付款與保固條款、簽名與日期欄、頁尾，全部照由上而下、由左而右順序收進 blocks，不要只給表格，不要漏掉任何看得到的文字。' +
      '表格規則：逐列逐格填 rows，每列格數必須相同（等於欄數）；空白格也要給 {"text":""}，空白編號列也要保留；' +
      'colWidths 長度必須等於欄數，數字是各欄視覺寬度比例（寬欄給大數字）；' +
      '合併儲存格：左上格給 colSpan/rowSpan，被合併涵蓋的位置仍給 {"text":""} 佔位；' +
      '第一列是表頭時 header=true 並給表頭 fill/粗體；borders 照原表框線（全格線 all、只有橫線 horizontal、無框線 none）；' +
      '兩欄價格表（描述+金額）也是 table。' +
      '樣式規則：style 給實際看到的 bold/size（約略 pt，標題大、內文約 10-12）/color/fill（6 碼 hex，無底色填 null）/' +
      'align（金額與數字靠右 right、數量單位置中 center、文字靠左 left）/刪除線 strike=true 並保留原文；' +
      '標題橫幅有底色時 fill 給底色、color 給字色。' +
      '內容規則：數字金額照原文保留（$、千分位、小數、贈送等文字不要改、不要自行計算或更正總計）；' +
      '格內多行用 \\n 分行；手寫字盡力辨識，看不清的格填 ""，不要臆造頁面上沒有的內容。';
  }
  function aiPrompt(kind) {
    if (kind === 'flow')
      return '你是流程圖辨識助手。看這張流程圖，只回 JSON：' +
        '{"nodes":[{"id":"n1","type":"process|decision|start|end","x":0,"y":0,"w":0,"h":0,"text":""}],' +
        '"edges":[{"from":"n1","to":"n2","label":"是|否|"}],' + EQUIP_PROMPT + '}' +
        '。x,y 是框左上角、w,h 是框寬高，座標用圖片像素；判斷用 decision（菱形）、處理用 process（方框）、開始結束用 start/end。無法確定填 null，不要加說明文字。';
    if (kind === 'arch')
      return '你是建築圖辨識助手。看這張建築平面圖，只回 JSON：' +
        '{"walls":[{"x1":0,"y1":0,"x2":0,"y2":0,"thickness_mm":0}],' +
        '"doors":[{"x":0,"y":0,"width_mm":0,"swing":"left|right"}],' +
        '"windows":[{"x1":0,"y1":0,"x2":0,"y2":0,"width_mm":0}],' +
        '"dimensions":[{"text":"","x":0,"y":0}],' + EQUIP_PROMPT + ',"scale_mm_per_px":0}' +
        '。座標用圖片像素，無法確定填 null，不要加說明文字。';
    if (kind === 'sheet') return docPrompt('Excel');
    return docPrompt('Word');
  }
  var AI_RETRY_SUFFIX = '再次提醒：只回一個完整 JSON 物件，不要 markdown 圍欄、不要說明、不要中途截斷。';
  function extractJson(text) {
    var raw = String(text || '').replace(/```(?:json)?/gi, '').trim();
    var candidates = [raw];
    var a = raw.indexOf('{'), b = raw.lastIndexOf('}');
    if (a >= 0 && b > a) candidates.push(raw.slice(a, b + 1));
    for (var i = 0; i < candidates.length; i++) {
      try { return JSON.parse(candidates[i]); } catch (e) { /* 試修復版 */ }
      try { return JSON.parse(candidates[i].replace(/,\s*([}\]])/g, '$1')); }
      catch (e) { /* 下一個候選 */ }
    }
    return null;
  }
  /* 文件 blocks 驗證修復：欄數以最長列/colWidths 為準補齊缺格、
     colWidths 補到欄數、合併 span 夾限並標 covered、金額型別標記 */
  function repairDocBlocks(blocks, repairs) {
    var out = [];
    (blocks || []).forEach(function (b) {
      if (!b || typeof b !== 'object') { repairs.push('丟棄無效區塊'); return; }
      var kind = b.kind || b.type;
      if (['heading', 'paragraph', 'list', 'table'].indexOf(kind) < 0) {
        repairs.push('丟棄未知區塊 ' + kind); return;
      }
      if (kind !== 'table') {
        var text = String(b.text != null ? b.text :
          (b.content != null ? b.content : '')).slice(0, 4000);
        if (!text.trim()) { repairs.push('丟棄空白文字區塊'); return; }
        out.push({ kind: kind, level: Math.min(3, Math.max(1, Math.floor(b.level) || 1)),
                   text: text, style: sanitizeStyle(b.style) });
        return;
      }
      var rawRows = Array.isArray(b.rows) ? b.rows : [];
      var rows = rawRows.slice(0, 500).map(function (row) {
        var cells = Array.isArray(row) ? row :
          (row && Array.isArray(row.cells) ? row.cells :
           (row && Array.isArray(row.columns) ? row.columns : [row]));
        return cells.slice(0, 16).map(sanitizeCell);
      }).filter(function (r) { return r.length; });
      if (!rows.length) { repairs.push('丟棄空表格'); return; }
      var widths = (Array.isArray(b.colWidths) ? b.colWidths : [])
        .map(Number).filter(function (v) { return isFinite(v) && v > 0 && v < 1000; })
        .slice(0, 16);
      var cols = Math.max.apply(null, rows.map(function (r) { return r.length; })
        .concat([widths.length, 1]));
      rows.forEach(function (r) {
        while (r.length < cols) {
          r.push({ text: '', style: {} });
          repairs.push('表格缺格補齊');
        }
      });
      if (widths.length !== cols) {
        var avg = widths.length ?
          widths.reduce(function (x, y) { return x + y; }, 0) / widths.length : 10;
        while (widths.length < cols) widths.push(Math.round(avg * 10) / 10);
        widths = widths.slice(0, cols);
        repairs.push('欄寬比例補齊到 ' + cols + ' 欄');
      }
      /* 合併夾限 + covered 標記（重疊 span 縮到不重疊） */
      var covered = {};
      rows.forEach(function (r, ri) {
        r.forEach(function (c, ci) {
          if (covered[ri + ':' + ci]) {
            if (c.text) repairs.push('合併涵蓋格文字清除');
            c.text = ''; delete c.value; delete c.valueType;
            delete c.colSpan; delete c.rowSpan; c.covered = true;
            return;
          }
          var cs = Math.min(c.colSpan || 1, cols - ci);
          var rs = Math.min(c.rowSpan || 1, rows.length - ri);
          while (cs > 1 && covered[ri + ':' + (ci + cs - 1)]) cs--;
          while (rs > 1 && covered[(ri + rs - 1) + ':' + ci]) rs--;
          if ((c.colSpan || 1) !== cs || (c.rowSpan || 1) !== rs)
            repairs.push('合併範圍夾限');
          if (cs > 1) c.colSpan = cs; else delete c.colSpan;
          if (rs > 1) c.rowSpan = rs; else delete c.rowSpan;
          for (var dr = 0; dr < rs; dr++) for (var dc = 0; dc < cs; dc++)
            if (dr || dc) covered[(ri + dr) + ':' + (ci + dc)] = true;
        });
      });
      if (!rows.some(function (r) { return r.some(function (c) { return c.text.trim(); }); })) {
        repairs.push('丟棄全空表格'); return;
      }
      out.push({ kind: 'table', header: b.header !== false, cols: cols,
        borders: BORDER_MODES.indexOf(b.borders) >= 0 ? b.borders : 'all',
        colWidths: widths, rows: rows, style: sanitizeStyle(b.style) });
    });
    return out;
  }
  function parseAiStructure(text, kind) {
    if (!text) return null;
    var obj = extractJson(text);
    if (!obj || typeof obj !== 'object') return null;
    if (kind === 'flow') {
      if (!Array.isArray(obj.nodes) && !Array.isArray(obj.edges)) return null;
      if (!Array.isArray(obj.nodes)) obj.nodes = [];
      if (!Array.isArray(obj.edges)) obj.edges = [];
      obj.nodes = obj.nodes.filter(function (n) {
        return n && ['process', 'decision', 'start', 'end'].indexOf(n.type) >= 0;
      });
      obj.symbols = sanitizeSymbols(obj.symbols);
      return obj;
    }
    if (kind === 'arch') {
      var okArr = function (v) { return Array.isArray(v); };
      if (!okArr(obj.walls) && !okArr(obj.doors) && !okArr(obj.windows)) return null;
      ['walls', 'doors', 'windows', 'dimensions'].forEach(function (k) {
        if (!Array.isArray(obj[k])) obj[k] = [];
      });
      obj.symbols = sanitizeSymbols(obj.symbols);
      return obj;
    }
    if (!Array.isArray(obj.blocks) || !obj.blocks.length) return null;
    var repairs = [];
    obj.blocks = repairDocBlocks(obj.blocks, repairs);
    obj.repairs = repairs;
    return obj.blocks.length ? obj : null;
  }

  /* ---------- AI 結構 -> 既有 blocks 格式（Word 匯出用） ---------- */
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
        out.push({ type: 'heading', level: Math.min(3, Math.max(1, b.level || 1)),
          text: String(b.text || ''), style: sanitizeStyle(b.style) });
      else if (b.kind === 'table' && Array.isArray(b.rows)) {
        var rows = [], rowStyles = [], cellSpans = [];
        b.rows.forEach(function (r) {
          var cells = (Array.isArray(r) ? r : [r]).map(sanitizeCell);
          rows.push(cells.map(function (c) { return c.text; }));
          rowStyles.push(cells.map(function (c) { return c.style; }));
          cellSpans.push(cells.map(function (c, ci) {
            return { colSpan: c.colSpan || 1, rowSpan: c.rowSpan || 1,
                     covered: !!c.covered ||
                       (r[ci] && typeof r[ci] === 'object' && !!r[ci].covered) };
          }));
        });
        out.push({ type: 'table', rows: rows, rowStyles: rowStyles,
          cellSpans: cellSpans, header: b.header !== false,
          borders: BORDER_MODES.indexOf(b.borders) >= 0 ? b.borders : 'all',
          colWidths: Array.isArray(b.colWidths) ? b.colWidths : null,
          style: sanitizeStyle(b.style) });
      }
      else if (b.text) out.push({ type: 'para', text: String(b.text),
        style: sanitizeStyle(b.style) });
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
    structureToBlocks: structureToBlocks, itemsToSheet: itemsToSheet,
    structureToSheet: structureToSheet, styledCell: styledCell,
    repairDocBlocks: repairDocBlocks, AI_RETRY_SUFFIX: AI_RETRY_SUFFIX, sanitizeStyle: sanitizeStyle, sanitizeCell: sanitizeCell, cleanOcrItems: cleanOcrItems,
    archAiToEntities: archAiToEntities,
    classifyFlowEntities: classifyFlowEntities, flowAiToEntities: flowAiToEntities,
    EQUIP_TYPES: EQUIP_TYPES, equipSymbolEntities: equipSymbolEntities,
    sanitizeSymbols: sanitizeSymbols, equipSymbolsToBlocks: equipSymbolsToBlocks,
    detectRepeatedSymbols: detectRepeatedSymbols, summarizeBlocks: summarizeBlocks,
    expandInserts: expandInserts };
  global.AiConvertCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
