/* 繁中 PDF 編輯器 - 註解樣式調色盤（#508）
   內建六種預設＋使用者新增/編輯（存 store.annStyles，依 id 覆蓋預設）。
   每種樣式含線條顏色、線寬、不透明度與文字設定（字型、文字大小可自輸入、
   粗體/斜體/底線、文字顏色、文字背景色）。純邏輯，Node 可測。 */
(function (global) {
  'use strict';
  function hex(v, fallback) {
    var s = String(v == null ? '' : v).trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(s))
      return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
    if (/^[0-9a-f]{6}$/i.test(s)) return ('#' + s).toLowerCase();
    return fallback;
  }
  function num(v, fallback, min, max) {
    var n = parseFloat(String(v == null ? '' : v).replace(/[^\d.\-]/g, ''));
    if (!isFinite(n)) n = fallback;
    return Math.max(min, Math.min(max, n));
  }
  function frameBg(v){ if(v==='transparent'||v==='follow')return v; var h=hex(v,null); return h||'follow'; }
  /* 框體背景解析：follow=跟隨樣式庫 fill，transparent=透明，#hex=自選 */
  function resolveFrameBg(fb, libraryFill){ var v=frameBg(fb); if(v==='follow')return libraryFill||undefined; return v; }
  function normalizeStyle(raw, fallback) {
    var f = fallback || {};
    var r = raw || {};
    var color = hex(r.color, hex(f.color, '#1565c0'));
    return {
      id: String(r.id || f.id || ('custom-' + Date.now().toString(36))),
      name: String(r.name || f.name || '我的樣式').trim().slice(0, 40) || '我的樣式',
      color: color,
      /* 文字大小：使用者可自己輸入任意數字（含小數），夾 1–500pt */
      size: num(r.size, num(f.size, 14, 1, 500), 1, 500),
      width: num(r.width, num(f.width, 2, 0.1, 60), 0.1, 60),
      opacity: Math.round(num(r.opacity, num(f.opacity, 100, 0, 100), 0, 100)),
      fontFamily: String(r.fontFamily || f.fontFamily || 'jhenghei'),
      bold: r.bold != null ? !!r.bold : !!f.bold,
      italic: r.italic != null ? !!r.italic : !!f.italic,
      underline: r.underline != null ? !!r.underline : !!f.underline,
      textColor: hex(r.textColor, hex(f.textColor, color)),
      bgColor: (r.bgColor==='transparent'||(!r.bgColor&&f.bgColor==='transparent'))?'transparent':hex(r.bgColor,hex(f.bgColor,'#ffffff')),
      frameBg: frameBg(r.frameBg!=null?r.frameBg:f.frameBg)
    };
  }
  var DEFAULTS = [
    { id: 'red-pen', name: '紅筆標記', color: '#d32f2f', size: 16, width: 2, opacity: 100, textColor: '#d32f2f', bgColor: '#ffffff' },
    { id: 'highlight-yellow', name: '螢光黃', color: '#ffee58', size: 16, width: 6, opacity: 60, textColor: '#333333', bgColor: '#fff9c4' },
    { id: 'blue-note', name: '藍色註解', color: '#1565c0', size: 14, width: 2, opacity: 100, textColor: '#1565c0', bgColor: '#ffffff' },
    { id: 'green-ok', name: '綠色核准', color: '#2e7d32', size: 16, width: 3, opacity: 100, textColor: '#2e7d32', bgColor: '#ffffff' },
    { id: 'black-thin', name: '黑色細線', color: '#000000', size: 12, width: 1, opacity: 100, textColor: '#000000', bgColor: '#ffffff' },
    { id: 'purple-proof', name: '紫色校對', color: '#6a1b9a', size: 14, width: 2, opacity: 90, textColor: '#6a1b9a', bgColor: '#fff8e1', bold: true }
  ].map(function (d) { return normalizeStyle(d); });
  /* 已存樣式依 id 覆蓋預設、自訂附加在後；壞資料略過不擋開啟。 */
  function mergeStyles(stored) {
    var list = DEFAULTS.map(function (d) { return Object.assign({}, d); });
    (Array.isArray(stored) ? stored : []).forEach(function (raw) {
      if (!raw || typeof raw !== 'object') return;
      var i = list.findIndex(function (s) { return s.id === raw.id; });
      if (i >= 0) list[i] = normalizeStyle(raw, list[i]);
      else list.push(normalizeStyle(raw));
    });
    return list;
  }
  /* 只存與預設不同者＋自訂，store 不膨脹；全同預設存空陣列。 */
  function diffForStore(list) {
    return (list || []).filter(function (s) {
      var d = DEFAULTS.find(function (x) { return x.id === s.id; });
      return !d || JSON.stringify(normalizeStyle(s)) !== JSON.stringify(d);
    }).map(function (s) { return normalizeStyle(s); });
  }
  var api = { DEFAULTS: DEFAULTS, normalizeStyle: normalizeStyle,
    mergeStyles: mergeStyles, diffForStore: diffForStore, hex: hex, frameBg: frameBg, resolveFrameBg: resolveFrameBg };
  global.StylePaletteCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
