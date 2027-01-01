/* 表格核心（#435）：純邏輯，瀏覽器與 node 共用。
   模型：ann {type:'table', x,y,w,h, cols:[欄寬], rows:[列高],
   cells:[[cell]]}；x,y 為左下角（PDF 座標），rows[0] 是最上列。
   cell {text,bg,color,size,fontFamily,bold,italic,underline,
   align,valign,borders:{top,right,bottom,left},colSpan,rowSpan,covered}
   border {style:'solid|dashed|dotted|double|none',width,color} */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.TableCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var SIDES = ['top', 'right', 'bottom', 'left'];
  var OPP = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function defBorder() { return { style: 'solid', width: 0.75, color: '#333333' }; }
  function defCell() {
    return { text: '', bg: null, color: '#000000', size: 12,
      fontFamily: 'jhenghei', bold: false, italic: false, underline: false,
      align: 'left', valign: 'middle', colSpan: 1, rowSpan: 1, covered: false,
      borders: { top: defBorder(), right: defBorder(),
        bottom: defBorder(), left: defBorder() } };
  }
  function syncSize(t) {
    t.w = t.cols.reduce(function (s, v) { return s + v; }, 0);
    t.h = t.rows.reduce(function (s, v) { return s + v; }, 0);
    return t;
  }
  function create(x, y, w, h, nRows, nCols, style) {
    nRows = Math.max(1, Math.min(50, nRows | 0 || 1));
    nCols = Math.max(1, Math.min(30, nCols | 0 || 1));
    var t = { type: 'table', x: x, y: y, w: w, h: h,
      cols: [], rows: [], cells: [], style: style || 'grid' };
    for (var c = 0; c < nCols; c++) t.cols.push(w / nCols);
    for (var r = 0; r < nRows; r++) {
      t.rows.push(h / nRows);
      var row = [];
      for (var c2 = 0; c2 < nCols; c2++) row.push(defCell());
      t.cells.push(row);
    }
    applyQuickStyle(t, t.style);
    return syncSize(t);
  }
  function normalize(t) {
    if (!t || t.type !== 'table') return t;
    var nR = t.rows.length, nC = t.cols.length;
    for (var r = 0; r < nR; r++) {
      t.cells[r] = t.cells[r] || [];
      for (var c = 0; c < nC; c++) {
        var cell = Object.assign(defCell(), t.cells[r][c] || {});
        cell.borders = Object.assign(defCell().borders, cell.borders || {});
        SIDES.forEach(function (s) {
          cell.borders[s] = Object.assign(defBorder(), cell.borders[s] || {});
        });
        cell.colSpan = Math.max(1, Math.min(nC - c, cell.colSpan | 0 || 1));
        cell.rowSpan = Math.max(1, Math.min(nR - r, cell.rowSpan | 0 || 1));
        t.cells[r][c] = cell;
      }
      t.cells[r].length = nC;
    }
    t.cells.length = nR;
    return syncSize(t);
  }
  /* 格矩形（PDF 座標，左下原點）。covered 格回傳其主格矩形需先 masterOf。 */
  function cellRect(t, r, c) {
    var cell = t.cells[r][c];
    var x = t.x, i;
    for (i = 0; i < c; i++) x += t.cols[i];
    var w = 0;
    for (i = c; i < c + (cell.colSpan || 1); i++) w += t.cols[i];
    var top = t.y + t.h;
    for (i = 0; i < r; i++) top -= t.rows[i];
    var h = 0;
    for (i = r; i < r + (cell.rowSpan || 1); i++) h += t.rows[i];
    return { x: x, y: top - h, w: w, h: h };
  }
  function masterOf(t, r, c) {
    if (!t.cells[r] || !t.cells[r][c]) return null;
    if (!t.cells[r][c].covered) return { r: r, c: c };
    for (var rr = 0; rr <= r; rr++)
      for (var cc = 0; cc <= c; cc++) {
        var cell = t.cells[rr][cc];
        if (!cell.covered && rr + cell.rowSpan > r && cc + cell.colSpan > c)
          return { r: rr, c: cc };
      }
    return { r: r, c: c };
  }
  function hitCell(t, px, py) {
    if (px < t.x || px > t.x + t.w || py < t.y || py > t.y + t.h) return null;
    var x = t.x, c = t.cols.length - 1, i;
    for (i = 0; i < t.cols.length; i++) {
      if (px <= x + t.cols[i] || i === t.cols.length - 1) { c = i; break; }
      x += t.cols[i];
    }
    var top = t.y + t.h, r = t.rows.length - 1;
    for (i = 0; i < t.rows.length; i++) {
      if (py >= top - t.rows[i] || i === t.rows.length - 1) { r = i; break; }
      top -= t.rows[i];
    }
    return masterOf(t, r, c);
  }
  function key(r, c) { return r + ',' + c; }
  function parseKey(k) { var p = k.split(','); return { r: +p[0], c: +p[1] }; }
  /* 選取矩形（含合併跨距擴張）：回傳主格 key 陣列 */
  function rangeSelection(t, a, b) {
    var r0 = Math.min(a.r, b.r), r1 = Math.max(a.r, b.r);
    var c0 = Math.min(a.c, b.c), c1 = Math.max(a.c, b.c);
    var changed = true, guard = 0;
    while (changed && guard++ < 20) {
      changed = false;
      for (var r = r0; r <= r1; r++)
        for (var c = c0; c <= c1; c++) {
          var m = masterOf(t, r, c), cell = t.cells[m.r][m.c];
          var nr0 = Math.min(r0, m.r), nc0 = Math.min(c0, m.c);
          var nr1 = Math.max(r1, m.r + cell.rowSpan - 1);
          var nc1 = Math.max(c1, m.c + cell.colSpan - 1);
          if (nr0 !== r0 || nc0 !== c0 || nr1 !== r1 || nc1 !== c1) {
            r0 = nr0; c0 = nc0; r1 = nr1; c1 = nc1; changed = true;
          }
        }
    }
    var out = [];
    for (var r2 = r0; r2 <= r1; r2++)
      for (var c2 = c0; c2 <= c1; c2++) {
        var m2 = masterOf(t, r2, c2), k = key(m2.r, m2.c);
        if (out.indexOf(k) < 0) out.push(k);
      }
    return out;
  }
  function selectionBounds(t, sel) {
    var r0 = 1e9, c0 = 1e9, r1 = -1, c1 = -1;
    sel.forEach(function (k) {
      var p = parseKey(k), cell = t.cells[p.r][p.c];
      r0 = Math.min(r0, p.r); c0 = Math.min(c0, p.c);
      r1 = Math.max(r1, p.r + cell.rowSpan - 1);
      c1 = Math.max(c1, p.c + cell.colSpan - 1);
    });
    return { r0: r0, c0: c0, r1: r1, c1: c1 };
  }
  function isRectSelection(t, sel) {
    if (!sel || sel.length < 2) return false;
    var b = selectionBounds(t, sel);
    var expect = rangeSelection(t, { r: b.r0, c: b.c0 }, { r: b.r1, c: b.c1 });
    if (expect.length !== sel.length) return false;
    return expect.every(function (k) { return sel.indexOf(k) >= 0; });
  }
  function merge(t, sel) {
    if (!isRectSelection(t, sel)) return false;
    var b = selectionBounds(t, sel);
    var master = t.cells[b.r0][b.c0];
    var texts = [];
    sel.forEach(function (k) {
      var p = parseKey(k), cell = t.cells[p.r][p.c];
      if (cell.text) texts.push(cell.text);
    });
    for (var r = b.r0; r <= b.r1; r++)
      for (var c = b.c0; c <= b.c1; c++) {
        var cell2 = t.cells[r][c];
        cell2.covered = !(r === b.r0 && c === b.c0);
        if (cell2.covered) { cell2.text = ''; cell2.colSpan = 1; cell2.rowSpan = 1; }
      }
    master.covered = false;
    master.colSpan = b.c1 - b.c0 + 1;
    master.rowSpan = b.r1 - b.r0 + 1;
    master.text = texts.join('\n');
    return true;
  }
  function unmerge(t, sel) {
    var done = false;
    (sel || []).forEach(function (k) {
      var p = parseKey(k), cell = t.cells[p.r] && t.cells[p.r][p.c];
      if (!cell || cell.covered || (cell.colSpan === 1 && cell.rowSpan === 1)) return;
      var spanR = cell.rowSpan, spanC = cell.colSpan;
      for (var r = p.r; r < p.r + spanR; r++)
        for (var c = p.c; c < p.c + spanC; c++) {
          var cc = t.cells[r][c];
          cc.covered = false; cc.colSpan = 1; cc.rowSpan = 1;
          if (!(r === p.r && c === p.c)) {
            cc.bg = cell.bg; cc.color = cell.color; cc.size = cell.size;
            cc.align = cell.align; cc.valign = cell.valign;
            cc.borders = clone(cell.borders);
          }
        }
      cell.colSpan = 1; cell.rowSpan = 1;
      done = true;
    });
    return done;
  }
  function canUnmerge(t, sel) {
    return (sel || []).some(function (k) {
      var p = parseKey(k), cell = t.cells[p.r] && t.cells[p.r][p.c];
      return cell && !cell.covered && (cell.colSpan > 1 || cell.rowSpan > 1);
    });
  }
  function insertRow(t, at) { /* at: 新列插入位置 0..rows.length */
    at = Math.max(0, Math.min(t.rows.length, at));
    var refH = t.rows[Math.min(at, t.rows.length - 1)] || 24;
    var newRow = [];
    for (var c = 0; c < t.cols.length; c++) {
      var cell = defCell();
      var m = (at > 0 && at < t.rows.length) ? masterOf(t, at - 1, c) : null;
      var cross = m && t.cells[m.r][m.c].rowSpan > 1 &&
        m.r + t.cells[m.r][m.c].rowSpan > at;
      if (cross) { cell.covered = true; }
      else if (at < t.rows.length) {
        var src = t.cells[at][masterOf(t, at, c).c];
        cell.bg = src.bg; cell.color = src.color; cell.size = src.size;
        cell.align = src.align; cell.valign = src.valign;
        cell.borders = clone(src.borders);
      }
      newRow.push(cell);
    }
    /* 跨越插入點的合併格列跨距 +1（每主格只加一次） */
    var seen = {};
    if (at > 0 && at < t.rows.length)
      for (var c2 = 0; c2 < t.cols.length; c2++) {
        var m2 = masterOf(t, at - 1, c2), k = key(m2.r, m2.c);
        var mc = t.cells[m2.r][m2.c];
        if (!seen[k] && mc.rowSpan > 1 && m2.r + mc.rowSpan > at) {
          mc.rowSpan++; seen[k] = 1;
        }
      }
    t.rows.splice(at, 0, refH);
    t.cells.splice(at, 0, newRow);
    t.y -= refH; /* 上緣固定、往下長 */
    return syncSize(t);
  }
  function insertCol(t, at) {
    at = Math.max(0, Math.min(t.cols.length, at));
    var refW = t.cols[Math.min(at, t.cols.length - 1)] || 60;
    var seen = {};
    for (var r = 0; r < t.rows.length; r++) {
      var cell = defCell();
      var m = (at > 0 && at < t.cols.length) ? masterOf(t, r, at - 1) : null;
      var cross = m && t.cells[m.r][m.c].colSpan > 1 &&
        m.c + t.cells[m.r][m.c].colSpan > at;
      if (cross) {
        cell.covered = true;
        var k = key(m.r, m.c);
        if (!seen[k]) { t.cells[m.r][m.c].colSpan++; seen[k] = 1; }
      } else if (at < t.cols.length) {
        var src = t.cells[masterOf(t, r, at).r][at];
        cell.bg = src.bg; cell.color = src.color; cell.size = src.size;
        cell.align = src.align; cell.valign = src.valign;
        cell.borders = clone(src.borders);
      }
      t.cells[r].splice(at, 0, cell);
    }
    t.cols.splice(at, 0, refW);
    return syncSize(t);
  }
  function deleteRow(t, at) {
    if (t.rows.length <= 1 || at < 0 || at >= t.rows.length) return false;
    /* 主格在被刪列且跨多列：主格下移到下一列保留文字 */
    var seenM = {};
    for (var c = 0; c < t.cols.length; c++) {
      var cell = t.cells[at][c];
      if (!cell.covered && cell.rowSpan > 1) {
        var below = t.cells[at + 1][c];
        var keep = clone(cell);
        keep.rowSpan = cell.rowSpan - 1;
        t.cells[at + 1][c] = keep;
        void below;
      } else if (cell.covered) {
        var m = masterOf(t, at, c), mk = key(m.r, m.c);
        if (m.r < at && !seenM[mk]) { seenM[mk] = 1;
          t.cells[m.r][m.c].rowSpan =
            Math.max(1, t.cells[m.r][m.c].rowSpan - 1); }
      }
    }
    t.y += t.rows[at];
    t.rows.splice(at, 1);
    t.cells.splice(at, 1);
    normalize(t);
    return true;
  }
  function deleteCol(t, at) {
    if (t.cols.length <= 1 || at < 0 || at >= t.cols.length) return false;
    var seenM2 = {};
    for (var r = 0; r < t.rows.length; r++) {
      var cell = t.cells[r][at];
      if (!cell.covered && cell.colSpan > 1) {
        var keep = clone(cell);
        keep.colSpan = cell.colSpan - 1;
        t.cells[r][at + 1] = keep;
      } else if (cell.covered) {
        var m = masterOf(t, r, at), mk2 = key(m.r, m.c);
        if (m.c < at && !seenM2[mk2]) { seenM2[mk2] = 1;
          t.cells[m.r][m.c].colSpan =
            Math.max(1, t.cells[m.r][m.c].colSpan - 1); }
      }
    }
    t.cols.splice(at, 1);
    t.cells.forEach(function (row) { row.splice(at, 1); });
    normalize(t);
    return true;
  }
  function distributeCols(t) {
    var w = t.w / t.cols.length;
    t.cols = t.cols.map(function () { return w; });
    return syncSize(t);
  }
  function distributeRows(t) {
    var h = t.h / t.rows.length;
    t.rows = t.rows.map(function () { return h; });
    return syncSize(t);
  }
  /* 拖內格線：相鄰欄/列互補，整表尺寸不變；最小 12pt */
  function resizeColLine(t, lineIdx, delta) { /* lineIdx 1..cols-1（左欄右界） */
    if (lineIdx < 1 || lineIdx >= t.cols.length) return false;
    var d = Math.max(12 - t.cols[lineIdx - 1],
      Math.min(t.cols[lineIdx] - 12, delta));
    t.cols[lineIdx - 1] += d; t.cols[lineIdx] -= d;
    return syncSize(t);
  }
  function resizeRowLine(t, lineIdx, deltaDown) { /* lineIdx 1..rows-1，deltaDown>0 線下移 */
    if (lineIdx < 1 || lineIdx >= t.rows.length) return false;
    var d = Math.max(10 - t.rows[lineIdx - 1],
      Math.min(t.rows[lineIdx] - 10, deltaDown));
    t.rows[lineIdx - 1] += d; t.rows[lineIdx] -= d;
    return syncSize(t);
  }
  /* 整表縮放（拖邊角）：欄寬列高等比，x,y 為新左下角 */
  function resizeTable(t, x, y, w, h) {
    var sx = w / t.w, sy = h / t.h;
    t.cols = t.cols.map(function (v) { return Math.max(8, v * sx); });
    t.rows = t.rows.map(function (v) { return Math.max(8, v * sy); });
    t.x = x; t.y = y;
    return syncSize(t);
  }
  function setCellProps(t, sel, props) {
    (sel || []).forEach(function (k) {
      var p = parseKey(k), cell = t.cells[p.r][p.c];
      Object.keys(props).forEach(function (f) { cell[f] = props[f]; });
    });
  }
  /* 框線：scope all|outer|inner|none|top|bottom|left|right。
     同步鏡像到鄰格對邊，共用邊只存一份一致值。 */
  function applyBorders(t, sel, scope, border) {
    if (!sel || !sel.length) return;
    var b = selectionBounds(t, sel);
    var setSide = function (r, c, side, val) {
      var m = masterOf(t, r, c);
      t.cells[m.r][m.c].borders[side] = clone(val);
      var cell = t.cells[m.r][m.c];
      var nr = m.r, nc = m.c;
      if (side === 'top') nr = m.r - 1;
      if (side === 'bottom') nr = m.r + cell.rowSpan;
      if (side === 'left') nc = m.c - 1;
      if (side === 'right') nc = m.c + cell.colSpan;
      if (t.cells[nr] && t.cells[nr][nc]) {
        var nm = masterOf(t, nr, nc);
        t.cells[nm.r][nm.c].borders[OPP[side]] = clone(val);
      }
    };
    sel.forEach(function (k) {
      var p = parseKey(k), cell = t.cells[p.r][p.c];
      var onTop = p.r === b.r0, onBottom = p.r + cell.rowSpan - 1 === b.r1;
      var onLeft = p.c === b.c0, onRight = p.c + cell.colSpan - 1 === b.c1;
      var sides = [];
      if (scope === 'all') sides = SIDES.slice();
      else if (scope === 'none') sides = SIDES.slice();
      else if (scope === 'outer') {
        if (onTop) sides.push('top');
        if (onBottom) sides.push('bottom');
        if (onLeft) sides.push('left');
        if (onRight) sides.push('right');
      } else if (scope === 'inner') {
        if (!onTop) sides.push('top');
        if (!onBottom) sides.push('bottom');
        if (!onLeft) sides.push('left');
        if (!onRight) sides.push('right');
      } else if (SIDES.indexOf(scope) >= 0) {
        var on = scope === 'top' ? onTop : scope === 'bottom' ? onBottom
          : scope === 'left' ? onLeft : onRight;
        if (on) sides.push(scope);
      }
      var val = scope === 'none'
        ? { style: 'none', width: border.width || 0.75, color: border.color || '#333333' }
        : border;
      sides.forEach(function (s) { setSide(p.r, p.c, s, val); });
    });
  }
  function applyQuickStyle(t, style) {
    t.style = style;
    var all = [];
    t.cells.forEach(function (row, r) {
      row.forEach(function (cell, c) { if (!cell.covered) all.push(key(r, c)); });
    });
    t.cells.forEach(function (row, r) {
      row.forEach(function (cell) {
        if (style === 'blue-header') {
          cell.bg = r === 0 ? '#2f6fed' : (r % 2 ? '#eef3fe' : '#ffffff');
          cell.color = r === 0 ? '#ffffff' : '#000000';
          cell.bold = r === 0;
          if (r === 0) cell.align = 'center';
        } else if (style === 'striped') {
          cell.bg = r === 0 ? '#dbe7fb' : (r % 2 ? '#f2f6fd' : '#ffffff');
          cell.color = '#000000';
          cell.bold = r === 0;
        } else { /* grid 黑白格線 */
          cell.bg = null; cell.color = '#000000'; cell.bold = false;
        }
      });
    });
    var bc = style === 'grid' ? '#333333' : '#9db9e8';
    applyBorders(t, all, 'all',
      { style: 'solid', width: style === 'grid' ? 0.75 : 0.5, color: bc });
    if (style === 'blue-header' || style === 'striped') {
      var head = all.filter(function (k) { return parseKey(k).r === 0; });
      applyBorders(t, head, 'bottom',
        { style: 'solid', width: 1.5, color: style === 'blue-header' ? '#1d4fb8' : '#7aa2e0' });
    }
    return t;
  }
  /* 文字所需列高估計（CJK 全形寬=size，拉丁約 0.52*size） */
  function estimateLines(text, size, width) {
    var avail = Math.max(10, width - 8), lines = 0;
    String(text || '').split('\n').forEach(function (para) {
      if (!para) { lines++; return; }
      var w = 0, n = 1;
      for (var i = 0; i < para.length; i++) {
        var cw = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(para[i])
          ? size : size * 0.52;
        if (w + cw > avail && w > 0) { n++; w = 0; }
        w += cw;
      }
      lines += n;
    });
    return Math.max(1, lines);
  }
  function neededRowHeight(t, r) {
    var need = 0;
    t.cells[r].forEach(function (cell, c) {
      if (cell.covered) return;
      var rect = cellRect(t, r, c);
      var lines = estimateLines(cell.text, cell.size || 12, rect.w);
      var h = lines * (cell.size || 12) * 1.3 + 6;
      need = Math.max(need, h / cell.rowSpan);
    });
    return need;
  }
  /* 列高自動長大（不縮小使用者手動高度）：上緣固定往下長 */
  function autoGrowRow(t, r) {
    var need = neededRowHeight(t, r);
    if (need > t.rows[r] + 0.5) {
      var d = need - t.rows[r];
      t.rows[r] = need; t.y -= d; syncSize(t);
      return true;
    }
    return false;
  }
  function nextCell(t, r, c, dir) { /* Tab 順序：列優先跳主格 */
    var masters = [];
    t.cells.forEach(function (row, rr) {
      row.forEach(function (cell, cc) {
        if (!cell.covered) masters.push({ r: rr, c: cc });
      });
    });
    var i = masters.findIndex(function (m) { return m.r === r && m.c === c; });
    if (i < 0) return masters[0] || null;
    var j = i + (dir < 0 ? -1 : 1);
    if (j < 0 || j >= masters.length) return null;
    return masters[j];
  }
  /* ---------- #475 壓平/物件遺失表格辨認 ----------
     表格物件資料不在檔案裡時（壓平、清理、最佳化移除、其他程式
     產生的表格），頁面只剩個別底色矩形、框線與文字。點選時若只選
     到單一矩形拖曳，底色/框線就與文字分離、遮住表頭（#475 真因）。
     這裡以嚴格幾何辨認相鄰框線/底色構成的完整格線＋格內文字，
     重建成整張表格物件，之後整表選取/移動/編輯/存檔都走既有
     還原表格路徑。辨認不到（格線不完整、斜線、圖片表格）回傳
     null，維持原有單一向量/文字編輯，不硬湊。
     shapes: V8Core.parseVectorPaths 形狀；textItems: {str,x,y
     （基線）,w,h,size,bold}；px,py 為點選位置（PDF 座標）。 */
  function rgbHex(c) {
    if (!c || c.length < 3) return '#000000';
    return '#' + c.slice(0, 3).map(function (v) {
      return Math.round(Math.max(0, Math.min(1, v)) * 255)
        .toString(16).padStart(2, '0');
    }).join('');
  }
  function detectFlattenedTable(shapes, textItems, px, py) {
    var TOL = 2.2;
    var near = function (a, b) { return Math.abs(a - b) <= TOL; };
    var overlap = function (a0, a1, b0, b1) {
      return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
    };
    /* 分類形狀：軸對齊底色矩形 / 水平框線 / 垂直框線。
       描邊矩形外框拆成四邊；斜線、曲線、裁切路徑不參與。 */
    var fills = [], hSegs = [], vSegs = [];
    (shapes || []).forEach(function (sh) {
      if (!sh || sh.hasClip || !sh.bbox) return;
      var bx = sh.bbox[0], by = sh.bbox[1], bw = sh.bbox[2], bh = sh.bbox[3];
      if (!(bw >= 0) || !(bh >= 0)) return;
      var axisRect = sh.closed && bw >= 18 && bh >= 9 &&
        (sh.segments || []).every(function (seg) {
          return (seg.pts || []).every(function (p) {
            return (near(p[0], bx) || near(p[0], bx + bw)) &&
              p[1] >= by - TOL && p[1] <= by + bh + TOL ||
              (near(p[1], by) || near(p[1], by + bh)) &&
              p[0] >= bx - TOL && p[0] <= bx + bw + TOL;
          });
        });
      var segOf = function (kind, fixed, from, to) {
        return { kind: kind, fixed: fixed, from: from, to: to,
          index: sh.index, color: rgbHex(sh.stroke),
          width: sh.lineWidth || 0.75,
          dashed: !!(sh.dash && sh.dash.array && sh.dash.array.length) };
      };
      if (axisRect && sh.paint !== 'stroke')
        fills.push({ x: bx, y: by, w: bw, h: bh, index: sh.index,
          bg: rgbHex(sh.fill), opacity: sh.opacity == null ? 1 : sh.opacity });
      if (axisRect && sh.paint !== 'fill') {
        hSegs.push(segOf('h', by, bx, bx + bw));
        hSegs.push(segOf('h', by + bh, bx, bx + bw));
        vSegs.push(segOf('v', bx, by, by + bh));
        vSegs.push(segOf('v', bx + bw, by, by + bh));
      } else if (sh.paint !== 'fill' && bh <= 2.5 && bw >= 15)
        hSegs.push(segOf('h', by + bh / 2, bx, bx + bw));
      else if (sh.paint !== 'fill' && bw <= 2.5 && bh >= 15)
        vSegs.push(segOf('v', bx + bw / 2, by, by + bh));
    });
    if (!fills.length && !(hSegs.length && vSegs.length)) return null;
    if (fills.length + hSegs.length + vSegs.length > 4000) return null;
    /* 被後畫的不透明大矩形遮住的元素畫面上看不到（例如表格
       移動存檔留下的白底遮蓋＋舊表格），不參與辨認，否則新舊
       兩套格線會黏在一起。遮蓋後才畫的新表格元素不受影響。 */
    var coveredByLater = function (bb, index) {
      return fills.some(function (f) {
        if (f.index <= index || f.opacity < 0.99) return false;
        var iw = overlap(bb[0], bb[2], f.x, f.x + f.w);
        var ih = overlap(bb[1], bb[3], f.y, f.y + f.h);
        var w = bb[2] - bb[0], h = bb[3] - bb[1];
        /* 框線 bbox 一邊為 0：以固定座標是否落在遮蓋內判定 */
        var fx = w <= 0.1 ? (bb[0] >= f.x && bb[0] <= f.x + f.w ? 1 : 0)
          : iw / w;
        var fy = h <= 0.1 ? (bb[1] >= f.y && bb[1] <= f.y + f.h ? 1 : 0)
          : ih / h;
        return fx >= 0.85 && fy >= 0.85 &&
          f.w * f.h >= Math.max(0.1, w) * Math.max(0.1, h) * 1.2;
      });
    };
    fills = fills.filter(function (f) {
      return !coveredByLater([f.x, f.y, f.x + f.w, f.y + f.h], f.index);
    });
    hSegs = hSegs.filter(function (sg) {
      return !coveredByLater([sg.from, sg.fixed, sg.to, sg.fixed], sg.index);
    });
    vSegs = vSegs.filter(function (sg) {
      return !coveredByLater([sg.fixed, sg.from, sg.fixed, sg.to], sg.index);
    });
    var cFills = null, cH = null, cV = null;
    var fillAdjacent = function (A, B) {
      if ((near(A.x + A.w, B.x) || near(B.x + B.w, A.x)) &&
          overlap(A.y, A.y + A.h, B.y, B.y + B.h) >=
            Math.min(A.h, B.h) * 0.5) return true;
      if ((near(A.y + A.h, B.y) || near(B.y + B.h, A.y)) &&
          overlap(A.x, A.x + A.w, B.x, B.x + B.w) >=
            Math.min(A.w, B.w) * 0.5) return true;
      return false;
    };
    /* 第一優先：底色鋪排。點到最上層底色矩形時，只沿共邊鋪排
       擴散（新表格的底色彼此共邊；白底遮蓋與舊表格底色不共邊，
       不會黏入）。鋪排外若有對齊框線往外延伸（例如只有表頭
       有底色、表身只有框線），改走框線辨認整張。 */
    var seedFills = fills.filter(function (f) {
      return px >= f.x - 1 && px <= f.x + f.w + 1 &&
        py >= f.y - 1 && py <= f.y + f.h + 1;
    }).sort(function (a, b) { return b.index - a.index; });
    if (seedFills.length) {
      var comp = [seedFills[0]], seenF = new Set(comp), q = comp.slice();
      while (q.length) {
        var curF = q.shift();
        fills.forEach(function (f) {
          if (!seenF.has(f) && fillAdjacent(curF, f)) {
            seenF.add(f); comp.push(f); q.push(f);
          }
        });
      }
      if (comp.length >= 3 && comp.length <= 800) {
        var fx0 = Math.min.apply(null, comp.map(function (f) { return f.x; }));
        var fx1 = Math.max.apply(null, comp.map(function (f) { return f.x + f.w; }));
        var fy0 = Math.min.apply(null, comp.map(function (f) { return f.y; }));
        var fy1 = Math.max.apply(null, comp.map(function (f) { return f.y + f.h; }));
        var area = comp.reduce(function (sum, f) { return sum + f.w * f.h; }, 0);
        var extendsBeyond =
          vSegs.some(function (sg) {
            return comp.some(function (f) {
              return near(sg.fixed, f.x) || near(sg.fixed, f.x + f.w);
            }) && (sg.from < fy0 - 10 || sg.to > fy1 + 10) &&
              sg.fixed >= fx0 - TOL && sg.fixed <= fx1 + TOL;
          }) || hSegs.some(function (sg) {
            return comp.some(function (f) {
              return near(sg.fixed, f.y) || near(sg.fixed, f.y + f.h);
            }) && (sg.from < fx0 - 10 || sg.to > fx1 + 10) &&
              sg.fixed >= fy0 - TOL && sg.fixed <= fy1 + TOL;
          });
        if (area >= (fx1 - fx0) * (fy1 - fy0) * 0.9 && !extendsBeyond) {
          cFills = comp;
          cH = hSegs.filter(function (sg) {
            return comp.some(function (f) {
              return near(sg.fixed, f.y) || near(sg.fixed, f.y + f.h);
            }) && overlap(sg.from, sg.to, fx0, fx1) > 0 &&
              sg.fixed >= fy0 - TOL && sg.fixed <= fy1 + TOL;
          });
          cV = vSegs.filter(function (sg) {
            return comp.some(function (f) {
              return near(sg.fixed, f.x) || near(sg.fixed, f.x + f.w);
            }) && overlap(sg.from, sg.to, fy0, fy1) > 0 &&
              sg.fixed >= fx0 - TOL && sg.fixed <= fx1 + TOL;
          });
        }
      }
    }
    /* 第二優先：框線格線。種子是點到的框線，或包住點的上下
       左右最近框線；擴散只接受與已知格線座標對齊的框線，
       錯位的舊格線/其他圖形線不黏入。 */
    if (!cFills) {
      var seedSegs = [];
      hSegs.forEach(function (sg) {
        if (Math.abs(py - sg.fixed) <= 3.5 &&
            px >= sg.from - 2 && px <= sg.to + 2)
          seedSegs.push({ t: 'h', o: sg });
      });
      vSegs.forEach(function (sg) {
        if (Math.abs(px - sg.fixed) <= 3.5 &&
            py >= sg.from - 2 && py <= sg.to + 2)
          seedSegs.push({ t: 'v', o: sg });
      });
      if (!seedSegs.length) {
        var above = null, below = null, left = null, right = null;
        hSegs.forEach(function (sg) {
          if (px < sg.from - 2 || px > sg.to + 2) return;
          if (sg.fixed > py && (!above || sg.fixed < above.fixed)) above = sg;
          if (sg.fixed < py && (!below || sg.fixed > below.fixed)) below = sg;
        });
        vSegs.forEach(function (sg) {
          if (py < sg.from - 2 || py > sg.to + 2) return;
          if (sg.fixed < px && (!left || sg.fixed > left.fixed)) left = sg;
          if (sg.fixed > px && (!right || sg.fixed < right.fixed)) right = sg;
        });
        if (above && below && left && right &&
            above.fixed - below.fixed <= 160 &&
            right.fixed - left.fixed <= 320)
          seedSegs = [{ t: 'h', o: above }, { t: 'h', o: below },
            { t: 'v', o: left }, { t: 'v', o: right }];
      }
      if (!seedSegs.length) return null;
      var knownX = [], knownY = [];
      var addKnown = function (arr, v) {
        if (!arr.some(function (x) { return near(x, v); })) arr.push(v);
      };
      var inSegComp = new Set();
      seedSegs.forEach(function (e) {
        inSegComp.add(e.o);
        if (e.t === 'h') {
          addKnown(knownY, e.o.fixed);
          addKnown(knownX, e.o.from); addKnown(knownX, e.o.to);
        } else {
          addKnown(knownX, e.o.fixed);
          addKnown(knownY, e.o.from); addKnown(knownY, e.o.to);
        }
      });
      var segAdjacent = function (a, b) {
        if (a.t !== b.t) {
          var h = (a.t === 'h' ? a : b).o, v = (a.t === 'h' ? b : a).o;
          return v.fixed >= h.from - TOL && v.fixed <= h.to + TOL &&
            h.fixed >= v.from - TOL && h.fixed <= v.to + TOL;
        }
        return near(a.o.fixed, b.o.fixed) &&
          (overlap(a.o.from, a.o.to, b.o.from, b.o.to) > 0 ||
           Math.min(Math.abs(a.o.to - b.o.from),
             Math.abs(b.o.to - a.o.from)) <= TOL);
      };
      var allSegs = hSegs.map(function (sg) { return { t: 'h', o: sg }; })
        .concat(vSegs.map(function (sg) { return { t: 'v', o: sg }; }));
      var changed = true, guardN = 0;
      while (changed && guardN++ < 60) {
        changed = false;
        var compSegs = allSegs.filter(function (e) { return inSegComp.has(e.o); });
        allSegs.forEach(function (e) {
          if (inSegComp.has(e.o)) return;
          var aligned = e.t === 'h'
            ? knownY.some(function (y) { return near(y, e.o.fixed); }) ||
              (knownX.some(function (x) { return near(x, e.o.from); }) &&
               knownX.some(function (x) { return near(x, e.o.to); }))
            : knownX.some(function (x) { return near(x, e.o.fixed); }) ||
              (knownY.some(function (y) { return near(y, e.o.from); }) &&
               knownY.some(function (y) { return near(y, e.o.to); }));
          if (!aligned) return;
          if (!compSegs.some(function (c) { return segAdjacent(c, e); }))
            return;
          inSegComp.add(e.o); changed = true;
          if (e.t === 'h') {
            addKnown(knownY, e.o.fixed);
            addKnown(knownX, e.o.from); addKnown(knownX, e.o.to);
          } else {
            addKnown(knownX, e.o.fixed);
            addKnown(knownY, e.o.from); addKnown(knownY, e.o.to);
          }
        });
        if (inSegComp.size > 800) return null;
      }
      cH = hSegs.filter(function (sg) { return inSegComp.has(sg); });
      cV = vSegs.filter(function (sg) { return inSegComp.has(sg); });
      if (!cH.length || !cV.length) return null;
      var gx0 = Math.min.apply(null, cV.map(function (sg) { return sg.fixed; }));
      var gx1 = Math.max.apply(null, cV.map(function (sg) { return sg.fixed; }));
      var gy0 = Math.min.apply(null, cH.map(function (sg) { return sg.fixed; }));
      var gy1 = Math.max.apply(null, cH.map(function (sg) { return sg.fixed; }));
      cFills = fills.filter(function (f) {
        return f.x >= gx0 - TOL && f.y >= gy0 - TOL &&
          f.x + f.w <= gx1 + TOL && f.y + f.h <= gy1 + TOL &&
          knownX.some(function (x) { return near(x, f.x); }) &&
          knownX.some(function (x) { return near(x, f.x + f.w); }) &&
          knownY.some(function (y) { return near(y, f.y); }) &&
          knownY.some(function (y) { return near(y, f.y + f.h); });
      });
    }
    var shapeIdx = new Set();
    cFills.concat(cH, cV).forEach(function (o) { shapeIdx.add(o.index); });
    /* 格線座標：框線位置＋底色邊緣，聚類後以覆蓋率驗證完整性。 */
    var cluster = function (vals) {
      var out = [];
      vals.slice().sort(function (a, b) { return a - b; }).forEach(function (v) {
        var last = out[out.length - 1];
        if (last && Math.abs(v - last.v) <= TOL) {
          last.v = (last.v * last.n + v) / (last.n + 1); last.n++;
        } else out.push({ v: v, n: 1 });
      });
      return out.map(function (o) { return o.v; });
    };
    var xs = cluster(cV.map(function (s) { return s.fixed; }).concat(
      cFills.flatMap(function (f) { return [f.x, f.x + f.w]; })));
    var ys = cluster(cH.map(function (s) { return s.fixed; }).concat(
      cFills.flatMap(function (f) { return [f.y, f.y + f.h]; })));
    if (xs.length < 2 || ys.length < 2) return null;
    var x0 = xs[0], x1 = xs[xs.length - 1];
    var y0 = ys[0], y1 = ys[ys.length - 1];
    if (x1 - x0 < 40 || y1 - y0 < 24) return null;
    if (px < x0 - 3 || px > x1 + 3 || py < y0 - 3 || py > y1 + 3)
      return null;
    var coverOf = function (intervals, lo, hi) {
      var iv = intervals.map(function (i) {
        return [Math.max(lo, i[0]), Math.min(hi, i[1])];
      }).filter(function (i) { return i[1] > i[0]; })
        .sort(function (a, b) { return a[0] - b[0]; });
      var total = 0, curLo = null, curHi = null;
      iv.forEach(function (i) {
        if (curLo === null) { curLo = i[0]; curHi = i[1]; }
        else if (i[0] <= curHi + TOL) curHi = Math.max(curHi, i[1]);
        else { total += curHi - curLo; curLo = i[0]; curHi = i[1]; }
      });
      if (curLo !== null) total += curHi - curLo;
      return hi > lo ? total / (hi - lo) : 0;
    };
    var xCover = xs.map(function (x) {
      var segIv = cV.filter(function (s) { return near(s.fixed, x); })
        .map(function (s) { return [s.from, s.to]; });
      var fillIv = cFills.filter(function (f) {
        return near(f.x, x) || near(f.x + f.w, x);
      }).map(function (f) { return [f.y, f.y + f.h]; });
      return Math.max(coverOf(segIv, y0, y1), coverOf(fillIv, y0, y1));
    });
    var yCover = ys.map(function (y) {
      var segIv = cH.filter(function (s) { return near(s.fixed, y); })
        .map(function (s) { return [s.from, s.to]; });
      var fillIv = cFills.filter(function (f) {
        return near(f.y, y) || near(f.y + f.h, y);
      }).map(function (f) { return [f.x, f.x + f.w]; });
      return Math.max(coverOf(segIv, x0, x1), coverOf(fillIv, x0, x1));
    });
    /* 覆蓋不足的座標不是格線（例如合併格內的殘線）先剔除；
       外框必須近乎完整，否則不是一張完整的表。 */
    var keepX = xs.filter(function (_, i) { return xCover[i] >= 0.45; });
    var keepY = ys.filter(function (_, i) { return yCover[i] >= 0.45; });
    if (keepX.length < 2 || keepY.length < 2) return null;
    xs = keepX; ys = keepY;
    x0 = xs[0]; x1 = xs[xs.length - 1]; y0 = ys[0]; y1 = ys[ys.length - 1];
    var cols = [], rows = [], i;
    for (i = 0; i < xs.length - 1; i++) cols.push(xs[i + 1] - xs[i]);
    for (i = ys.length - 1; i > 0; i--) rows.push(ys[i] - ys[i - 1]);
    if (cols.length > 30 || rows.length > 50) return null;
    if (cols.some(function (w) { return w < 12; }) ||
        rows.some(function (h) { return h < 8; })) return null;
    if (cols.length * rows.length < 3) return null;
    if (cols.length < 2 && rows.length < 2) return null;
    var fillArea = cFills.reduce(function (s, f) {
      return s + overlap(f.x, f.x + f.w, x0, x1) *
        overlap(f.y, f.y + f.h, y0, y1);
    }, 0);
    var fillRatio = fillArea / ((x1 - x0) * (y1 - y0));
    var lineOk = xs.every(function (x, xi) {
      var iv = cV.filter(function (s) { return near(s.fixed, x); })
        .map(function (s) { return [s.from, s.to]; });
      var need = (xi === 0 || xi === xs.length - 1) ? 0.8 : 0.45;
      return coverOf(iv, y0, y1) >= need;
    }) && ys.every(function (y, yi) {
      var iv = cH.filter(function (s) { return near(s.fixed, y); })
        .map(function (s) { return [s.from, s.to]; });
      var need = (yi === 0 || yi === ys.length - 1) ? 0.8 : 0.45;
      return coverOf(iv, x0, x1) >= need;
    });
    if (fillRatio < 0.9 && !lineOk) return null;
    /* 格內文字：中心落在表內的文字項目才算；無文字又非底色
       鋪滿的格線不辨認（避免把一般圖形格線當表格）。 */
    var items = (textItems || []).filter(function (it) {
      if (!it || !it.str || !String(it.str).trim()) return false;
      var cx = it.x + (it.w || 0) / 2, cy = it.y + (it.size || it.h || 10) * 0.35;
      return cx >= x0 - 1 && cx <= x1 + 1 && cy >= y0 - 1 && cy <= y1 + 1;
    });
    if (!items.length && fillRatio < 0.9) return null;
    /* 重建表格物件：底色矩形決定底色與合併跨距，框線決定
       每格四邊，文字依格歸位。 */
    var t = create(x0, y0, x1 - x0, y1 - y0, rows.length, cols.length, 'grid');
    t.cols = cols.slice(); t.rows = rows.slice(); t.style = 'grid';
    var colAt = function (x) {
      for (var c = 0; c < cols.length; c++)
        if (x < xs[c + 1] - 0.5 || c === cols.length - 1) return c;
      return cols.length - 1;
    };
    var rowAt = function (y) { /* y 為 PDF 座標，rows[0] 在最上 */
      for (var r = 0; r < rows.length; r++) {
        var top = ys[ys.length - 1 - r], bot = ys[ys.length - 2 - r];
        if (y > bot + 0.5 || r === rows.length - 1) return r;
        void top;
      }
      return rows.length - 1;
    };
    var spanOf = function (lo, hi, coords) {
      var a = 0, b = coords.length - 2;
      coords.forEach(function (v, ci) {
        if (near(v, lo)) a = ci;
        if (near(v, hi)) b = ci - 1;
      });
      return [a, Math.max(a, b)];
    };
    cFills.forEach(function (f) {
      if (f.x < x0 - TOL || f.y < y0 - TOL ||
          f.x + f.w > x1 + TOL || f.y + f.h > y1 + TOL) return;
      var cs = spanOf(f.x, f.x + f.w, xs);
      var rs = spanOf(f.y, f.y + f.h, ys);
      var r0 = rows.length - 1 - rs[1], r1 = rows.length - 1 - rs[0];
      var master = t.cells[r0][cs[0]];
      if (master.covered) return;
      master.bg = f.bg;
      master.colSpan = cs[1] - cs[0] + 1;
      master.rowSpan = r1 - r0 + 1;
      for (var r = r0; r <= r1; r++)
        for (var c = cs[0]; c <= cs[1]; c++)
          if (r !== r0 || c !== cs[0]) t.cells[r][c].covered = true;
    });
    var borderOn = function (segs, fixed, from, to) {
      var best = null;
      segs.forEach(function (s) {
        if (!near(s.fixed, fixed)) return;
        if (overlap(s.from, s.to, from, to) < (to - from) * 0.5) return;
        if (!best || s.width > best.width) best = s;
      });
      if (!best) return { style: 'none', width: 0.75, color: '#333333' };
      return { style: best.dashed ? 'dashed' : 'solid',
        width: Math.max(0.25, Math.min(4, best.width)), color: best.color };
    };
    t.cells.forEach(function (row, r) {
      row.forEach(function (cell, c) {
        if (cell.covered) return;
        var rect = cellRect(t, r, c);
        cell.borders = {
          top: borderOn(cH, rect.y + rect.h, rect.x, rect.x + rect.w),
          bottom: borderOn(cH, rect.y, rect.x, rect.x + rect.w),
          left: borderOn(cV, rect.x, rect.y, rect.y + rect.h),
          right: borderOn(cV, rect.x + rect.w, rect.y, rect.y + rect.h)
        };
        if (cell.bg == null && fillRatio >= 0.9) cell.bg = '#ffffff';
      });
    });
    var byCell = {};
    items.forEach(function (it) {
      var cx = it.x + (it.w || 0) / 2;
      var cy = it.y + (it.size || it.h || 10) * 0.35;
      var m = masterOf(t, rowAt(cy), colAt(cx));
      var k = key(m.r, m.c);
      (byCell[k] = byCell[k] || []).push(it);
    });
    Object.keys(byCell).forEach(function (k) {
      var p = parseKey(k), cell = t.cells[p.r][p.c];
      var list = byCell[k].slice().sort(function (a, b) {
        return (b.y - a.y) || (a.x - b.x);
      });
      var lines = [];
      list.forEach(function (it) {
        var size = it.size || it.h || 12;
        var line = lines[lines.length - 1];
        if (!line || Math.abs(line.y - it.y) > size * 0.7) {
          line = { y: it.y, items: [] }; lines.push(line);
        }
        line.items.push(it);
      });
      cell.text = lines.map(function (line) {
        var out = '', prev = null;
        line.items.forEach(function (it) {
          if (prev) {
            var gap = it.x - (prev.x + (prev.w || 0));
            var cjk = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;
            if (gap > (it.size || 12) * 0.3 &&
                !cjk.test(out.slice(-1)) &&
                !cjk.test(String(it.str).charAt(0))) out += ' ';
          }
          out += it.str; prev = it;
        });
        return out.trim();
      }).join('\n');
      var sizes = list.map(function (it) { return it.size || it.h || 12; })
        .sort(function (a, b) { return a - b; });
      cell.size = Math.max(6, Math.min(72,
        Math.round(sizes[Math.floor(sizes.length / 2)])));
      cell.bold = list.some(function (it) { return !!it.bold; });
      var rect = cellRect(t, p.r, p.c);
      var textL = Math.min.apply(null, list.map(function (it) { return it.x; }));
      var textR = Math.max.apply(null, list.map(function (it) {
        return it.x + (it.w || 0);
      }));
      var padL = textL - rect.x, padR = rect.x + rect.w - textR;
      cell.align = (padL > 8 && padR > 8 &&
          Math.abs(padL - padR) <= Math.max(6, rect.w * 0.15)) ? 'center'
        : (padR <= 8 && padR < padL * 0.5) ? 'right' : 'left';
      if (cell.bg) {
        var n = parseInt(cell.bg.slice(1), 16);
        var lum = (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) +
          0.114 * (n & 255)) / 255;
        cell.color = lum < 0.45 ? '#ffffff' : '#000000';
      }
    });
    /* 快速樣式標示跟實際底色一致，不誤標黑白格線 */
    var headBg = t.cells[0] && t.cells[0][0] && t.cells[0][0].bg;
    t.style = headBg === '#2f6fed' ? 'blue-header'
      : headBg === '#dbe7fb' ? 'striped' : 'grid';
    normalize(t);
    return { table: t, rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
      shapeIndices: Array.from(shapeIdx),
      rows: rows.length, cols: cols.length };
  }

  /* 存檔往返：只存表格資料本身（不含 id/還原標記） */
  function serialize(t) {
    var c = clone(t);
    delete c.id; delete c._restoredRect; delete c._restoredData;
    delete c.author; delete c.opacity;
    return c;
  }
  function dataEquals(a, b) {
    return JSON.stringify(serialize(a)) === JSON.stringify(serialize(b));
  }
  return { SIDES: SIDES, defCell: defCell, defBorder: defBorder,
    create: create, normalize: normalize, syncSize: syncSize,
    cellRect: cellRect, masterOf: masterOf, hitCell: hitCell,
    key: key, parseKey: parseKey, rangeSelection: rangeSelection,
    selectionBounds: selectionBounds, isRectSelection: isRectSelection,
    merge: merge, unmerge: unmerge, canUnmerge: canUnmerge,
    insertRow: insertRow, insertCol: insertCol,
    deleteRow: deleteRow, deleteCol: deleteCol,
    distributeCols: distributeCols, distributeRows: distributeRows,
    resizeColLine: resizeColLine, resizeRowLine: resizeRowLine,
    resizeTable: resizeTable, setCellProps: setCellProps,
    applyBorders: applyBorders, applyQuickStyle: applyQuickStyle,
    estimateLines: estimateLines, neededRowHeight: neededRowHeight,
    autoGrowRow: autoGrowRow, nextCell: nextCell,
    detectFlattenedTable: detectFlattenedTable,
    serialize: serialize, dataEquals: dataEquals, clone: clone };
});
