/* 測量核心（#476）：單位換算、校準比例、Shift 拉線吸附、Shift 拖移鎖方向。
   純邏輯，瀏覽器與 node 共用。
   校準比例一律以「1 pt = 多少 mm」（mmPerPt）為內部標準值：
   顯示單位換算與已知長度校準都先換成 mm 再算，避免單位互換時誤差累積。
   未校準時 mmPerPt = 實際尺寸 25.4/72 ≈ 0.353 mm。 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.MeasureCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var UNITS = ['mm', 'cm', 'm', 'in', 'ft', 'yd', 'pt'];
  var UNIT_LABELS = { mm: 'mm', cm: 'cm', m: 'm', in: 'inch', ft: 'ft', yd: 'yd', pt: 'pt' };
  var MM_PER_UNIT = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8, yd: 914.4, pt: 25.4 / 72 };
  var ACTUAL_MM_PER_PT = 25.4 / 72;

  function normalizeUnit(u, fallback) {
    if (u === 'inch') u = 'in';
    if (UNITS.indexOf(u) >= 0) return u;
    return fallback && UNITS.indexOf(fallback) >= 0 ? fallback : 'mm';
  }
  function unitLabel(u) { return UNIT_LABELS[normalizeUnit(u)] || 'mm'; }

  function posNum(v) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) && n > 0 ? n : null;
  }
  /* 已知長度校準：圖上量得 ptLen pt = 實際 value（unit）→ mmPerPt；不合法回 null */
  function knownToMmPerPt(ptLen, value, unit) {
    var p = posNum(ptLen), v = posNum(value);
    if (p == null || v == null) return null;
    return v * MM_PER_UNIT[normalizeUnit(unit)] / p;
  }
  /* 舊填法：直接填 1 pt = value（unit）→ mmPerPt */
  function directToMmPerPt(value, unit) {
    var v = posNum(value);
    if (v == null) return null;
    return v * MM_PER_UNIT[normalizeUnit(unit)];
  }
  /* 目前比例換成某單位顯示：1 pt = 多少 unit */
  function mmPerPtToUnit(mmPerPt, unit) {
    var m = posNum(mmPerPt) || ACTUAL_MM_PER_PT;
    return m / MM_PER_UNIT[normalizeUnit(unit)];
  }
  /* 圖面 pt 值 → 顯示單位值（area=true 時 ptValue 為 pt²，比例平方） */
  function convert(ptValue, mmPerPt, unit, area) {
    var m = posNum(mmPerPt) || ACTUAL_MM_PER_PT;
    var perPt = m / MM_PER_UNIT[normalizeUnit(unit)];
    return ptValue * (area ? perPt * perPt : perPt);
  }

  function dist(a, b) { return Math.hypot(b[0] - a[0], b[1] - a[1]); }
  /* 原始測量值（圖面 pt）：kind 與工具名相同。
     周長含閉合段（最後一點回第一點）；舊版只加開放折線、漏閉合段（#476 一併修正）。 */
  function rawValue(kind, points) {
    var pts = points || [];
    if (kind === 'measureAngle') {
      if (pts.length < 3) return { kind: kind, angle: 0 };
      var ax = pts[0][0] - pts[1][0], ay = pts[0][1] - pts[1][1];
      var bx = pts[2][0] - pts[1][0], by = pts[2][1] - pts[1][1];
      var la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (!la || !lb) return { kind: kind, angle: 0 };
      var cos = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)));
      return { kind: kind, angle: Math.acos(cos) * 180 / Math.PI };
    }
    if (kind === 'measureRadius') {
      var r = pts.length >= 2 ? dist(pts[0], pts[1]) : 0;
      return { kind: kind, pt: r, diameterPt: r * 2 };
    }
    if (kind === 'measureArea') {
      var a = 0;
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i], q = pts[(i + 1) % pts.length];
        a += p[0] * q[1] - q[0] * p[1];
      }
      return { kind: kind, pt: Math.abs(a / 2), area: true };
    }
    var d = 0;
    for (var j = 1; j < pts.length; j++) d += dist(pts[j - 1], pts[j]);
    if (kind === 'measurePerim' && pts.length > 2) d += dist(pts[pts.length - 1], pts[0]);
    return { kind: kind, pt: d };
  }
  /* 校準「圖上量得 X pt」自動帶入值：距離/周長用總長、半徑用直徑；
     面積（pt²）與角度沒有單一長度，回 null 由使用者自己填。 */
  function calibrationPt(kind, points) {
    var raw = rawValue(kind, points);
    if (kind === 'measureRadius') return raw.diameterPt > 0 ? raw.diameterPt : null;
    if (kind === 'measureDist' || kind === 'measurePerim')
      return raw.pt > 0 ? raw.pt : null;
    return null;
  }

  function fmt(v, dec) {
    var d = dec == null ? 1 : Math.max(0, Math.min(4, dec));
    return Number(v).toFixed(d);
  }
  /* #539 標示文字跟介面語言走（繁中/英文/俄文）；數字與單位不變 */
  var LABEL_WORDS = {
    'zh-Hant': { dist: '距離', perim: '周長', area: '面積', radius: '半徑',
      diameter: '直徑', angle: '角度', horizontal: '水平', vertical: '垂直', snap: '吸附' },
    en: { dist: 'Distance', perim: 'Perimeter', area: 'Area', radius: 'Radius',
      diameter: 'Diameter', angle: 'Angle', horizontal: 'Horizontal', vertical: 'Vertical', snap: 'Snap' },
    ru: { dist: 'Расстояние', perim: 'Периметр', area: 'Площадь', radius: 'Радиус',
      diameter: 'Диаметр', angle: 'Угол', horizontal: 'Горизонталь', vertical: 'Вертикаль', snap: 'Привязка' }
  };
  function normalizeLocale(locale) {
    var l = String(locale || '');
    if (/^en/i.test(l)) return 'en';
    if (/^ru/i.test(l)) return 'ru';
    return 'zh-Hant';
  }
  function words(locale) { return LABEL_WORDS[normalizeLocale(locale)]; }
  /* 測量標記文字（頁面上與結果視窗共用同一份，單位/比例一致） */
  function label(kind, points, mmPerPt, unit, dec, locale) {
    var u = normalizeUnit(unit), ul = unitLabel(u), w = words(locale);
    var raw = rawValue(kind, points);
    if (kind === 'measureAngle') return w.angle + ' ' + fmt(raw.angle, dec) + '°';
    if (kind === 'measureRadius')
      return w.radius + ' ' + fmt(convert(raw.pt, mmPerPt, u), dec) +
        ' / ' + w.diameter + ' ' + fmt(convert(raw.diameterPt, mmPerPt, u), dec) + ' ' + ul;
    if (kind === 'measureArea')
      return w.area + ' ' + fmt(convert(raw.pt, mmPerPt, u, true), dec) + ' ' + ul + '²';
    return (kind === 'measurePerim' ? w.perim : w.dist) + ' ' +
      fmt(convert(raw.pt, mmPerPt, u), dec) + ' ' + ul;
  }
  /* 已建立標示切語言：只換已知測量詞，數字/單位/使用者自訂文字不動。
     非測量格式（使用者改過文字）原樣回傳，不覆寫。 */
  function relocalizeLabel(text, kind, locale) {
    var t = String(text == null ? '' : text), w = words(locale);
    var all = [];
    Object.keys(LABEL_WORDS).forEach(function (loc) {
      ['dist', 'perim', 'area', 'radius', 'diameter', 'angle'].forEach(function (k) {
        all.push([LABEL_WORDS[loc][k], k]);
      });
    });
    all.sort(function (a, b) { return b[0].length - a[0].length; });
    var hit = false, out = t;
    all.forEach(function (pair) {
      var idx = out.indexOf(pair[0]);
      if (idx >= 0 && (idx === 0 || out.slice(0, idx).endsWith('/ '))) {
        out = out.slice(0, idx) + w[pair[1]] + out.slice(idx + pair[0].length);
        hit = true;
      }
    });
    return hit ? out : t;
  }
  function snapLabel(angle, locale) {
    var w = words(locale);
    return angle === 0 ? w.horizontal + ' 0°' : angle === 90 ? w.vertical + ' 90°'
      : w.snap + (normalizeLocale(locale) === 'zh-Hant' ? '：' : ': ') + angle + '°';
  }
  /* #539 標示文字底色：'transparent' 或 #rrggbb；未設定預設白底（舊行為） */
  function normalizeLabelBg(bg) {
    if (bg === 'transparent' || bg === 'none') return 'transparent';
    return /^#[0-9a-f]{6}$/i.test(bg || '') ? String(bg).toLowerCase() : '#ffffff';
  }

  /* Shift 拉線吸附：線段 origin→point 吸附最近的 0°/45°/90°…（含反向同組），
     長度不變。回傳吸附後落點與方向角（正規化 0–179，水平 0、垂直 90、斜向 45/135）。 */
  function snapPoint(origin, point) {
    var dx = point[0] - origin[0], dy = point[1] - origin[1];
    var len = Math.hypot(dx, dy);
    if (!len) return { point: [point[0], point[1]], angle: 0 };
    var step = Math.PI / 4;
    var snapped = Math.round(Math.atan2(dy, dx) / step) * step;
    var deg = Math.round(snapped * 180 / Math.PI) % 180;
    if (deg < 0) deg += 180;
    return {
      point: [origin[0] + len * Math.cos(snapped), origin[1] + len * Math.sin(snapped)],
      angle: deg
    };
  }

  /* Shift 拖移鎖方向：依拖曳主方向（先拖得多者）鎖水平或垂直。
     tracker 記錄拖曳起點與已套用位移，每次 move 回傳本次增量；
     放開 Shift 回自由拖移並重新錨定（不跳位），再按 Shift 以新錨點重新判定主方向。
     同一次拖曳可切換軸向（#476 wang 實機補充）：鎖水平時若游標改往垂直
     主導方向移動、累積垂直位移超過門檻，就以當下位置為新基準改鎖垂直
     （先向左移、接著向上移，不用放開重來）；反之亦然。切換當下物件
     不跳位，之後沿新軸向跟著游標走。斜向拖（兩軸相當）不切換，
     小抖動累積不到門檻、或回到原軸主導就清掉累積，不會誤切。 */
  var LOCK_THRESHOLD = 2; // pt：位移太小時不判定主方向，避免抖動誤鎖
  var SWITCH_THRESHOLD = 8; // pt：垂直主導累積達此值才切換軸向
  function pickAxis(rawTotal) {
    if (Math.max(Math.abs(rawTotal[0]), Math.abs(rawTotal[1])) < LOCK_THRESHOLD) return null;
    return Math.abs(rawTotal[0]) >= Math.abs(rawTotal[1]) ? 'h' : 'v';
  }
  function createDragLock(origin) {
    return { axis: null, origin: origin ? [origin[0], origin[1]] : null,
      last: origin ? [origin[0], origin[1]] : null,
      applied: [0, 0], wasShift: false, pressPoint: null, pressApplied: null,
      turn: 0 };
  }
  function dragLockDelta(lock, point, shift) {
    if (!lock.origin) { lock.origin = [point[0], point[1]]; lock.last = [point[0], point[1]]; }
    var eff;
    if (shift) {
      if (!lock.wasShift) {
        /* 按下 Shift 當下為錨點：主方向以按下後的拖曳判定，
           中途才按不會把物件跳回拖曳起點的軸線。 */
        lock.pressPoint = [lock.last[0], lock.last[1]];
        lock.pressApplied = [lock.applied[0], lock.applied[1]];
        lock.axis = null;
        lock.turn = 0;
      }
      var disp = [point[0] - lock.pressPoint[0], point[1] - lock.pressPoint[1]];
      if (!lock.axis) {
        lock.axis = pickAxis(disp);
        lock.turn = 0;
      } else {
        /* 軸向切換偵測：看本步游標位移，垂直分量主導才累積；
           累積達門檻＝使用者明顯改方向，以當下位置為新基準改鎖另一軸。 */
        var step = [point[0] - lock.last[0], point[1] - lock.last[1]];
        var para = lock.axis === 'h' ? step[0] : step[1];
        var perp = lock.axis === 'h' ? step[1] : step[0];
        if (Math.abs(perp) > Math.abs(para)) {
          if (lock.turn && (lock.turn > 0) !== (perp > 0)) lock.turn = 0;
          lock.turn += perp;
        } else {
          lock.turn = 0;
        }
        if (Math.abs(lock.turn) >= SWITCH_THRESHOLD) {
          lock.axis = lock.axis === 'h' ? 'v' : 'h';
          lock.pressPoint = [point[0], point[1]];
          lock.pressApplied = [lock.applied[0], lock.applied[1]];
          lock.turn = 0;
          disp = [0, 0];
        }
      }
      var proj = lock.axis === 'h' ? [disp[0], 0]
        : lock.axis === 'v' ? [0, disp[1]] : disp;
      eff = [lock.pressApplied[0] + proj[0], lock.pressApplied[1] + proj[1]];
    } else {
      if (lock.wasShift) {
        /* 放開 Shift：重新錨定使本點增量＝游標本點位移，不跳位也不吃掉 */
        lock.origin = [lock.last[0] - lock.applied[0],
          lock.last[1] - lock.applied[1]];
        lock.axis = null;
        lock.turn = 0;
      }
      eff = [point[0] - lock.origin[0], point[1] - lock.origin[1]];
    }
    lock.wasShift = !!shift;
    lock.last = [point[0], point[1]];
    var delta = [eff[0] - lock.applied[0], eff[1] - lock.applied[1]];
    lock.applied = eff;
    return delta;
  }

  return {
    UNITS: UNITS, UNIT_LABELS: UNIT_LABELS, MM_PER_UNIT: MM_PER_UNIT,
    ACTUAL_MM_PER_PT: ACTUAL_MM_PER_PT,
    normalizeUnit: normalizeUnit, unitLabel: unitLabel,
    knownToMmPerPt: knownToMmPerPt, directToMmPerPt: directToMmPerPt,
    mmPerPtToUnit: mmPerPtToUnit, convert: convert,
    rawValue: rawValue, calibrationPt: calibrationPt,
    fmt: fmt, label: label, relocalizeLabel: relocalizeLabel,
    snapLabel: snapLabel, normalizeLocale: normalizeLocale,
    normalizeLabelBg: normalizeLabelBg, LABEL_WORDS: LABEL_WORDS,
    snapPoint: snapPoint,
    pickAxis: pickAxis, createDragLock: createDragLock, dragLockDelta: dragLockDelta
  };
});
