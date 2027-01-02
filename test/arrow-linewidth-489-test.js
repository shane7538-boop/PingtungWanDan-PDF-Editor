/* #489 箭頭頂端線身凸出＋線寬 0.1 回歸：
   幾何斷言（各樣式/角度/線寬/箭頭大小，線身端角藏進箭頭頭內）、
   存檔內容流座標斷言（線身終點回縮、圓角接合、0.1 線寬寫入）、
   所有線寬入口 min/step=0.1 盤點、記住設定夾限、英俄標籤存在。 */
const fs = require('fs'); const path = require('path');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
const ExportCore = require('../src/export-core.js');
const CC = require('../src/callout-core.js');
const V8 = require('../src/v8-core.js');
const I18n = require('../src/i18n-core.js');
const ROOT = path.join(__dirname, '..');
const fontBytes = fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* ---- 線寬夾限 ---- */
check('clampLineWidth 0.1 保留', CC.clampLineWidth(0.1) === 0.1);
check('clampLineWidth 0.2/14.5 保留', CC.clampLineWidth(0.2) === 0.2 && CC.clampLineWidth(14.5) === 14.5);
check('clampLineWidth 低於 0.1 夾到 0.1', CC.clampLineWidth(0.01) === 0.1 && CC.clampLineWidth(0) === 0.1);
check('clampLineWidth 上限 60/圖片 300', CC.clampLineWidth(999) === 60 && CC.clampLineWidth(999, 300, 6) === 300);
check('clampLineWidth 非數值用 fallback', CC.clampLineWidth('x') === 2 && CC.clampLineWidth('', 300, 6) === 6);
check('clampLineWidth 浮點誤差收斂', CC.clampLineWidth(0.30000000004) === 0.3);

/* ---- 箭頭幾何：線身端角必須在箭頭頭內 ---- */
function pointInTri(p, a, b, c) {
  const s = (x, y, z) => (y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0]);
  const d1 = s(a, b, p), d2 = s(b, c, p), d3 = s(c, a, p);
  const neg = d1 < -1e-9 || d2 < -1e-9 || d3 < -1e-9;
  const pos = d1 > 1e-9 || d2 > 1e-9 || d3 > 1e-9;
  return !(neg && pos);
}
for (const style of ['solid', 'open', 'double', 'hollow', 'dot', 'diamond']) {
  for (const lw of [0.1, 2, 14.5, 40, 60]) {
    for (const sizeMul of [0.4, 1, 3]) {
      for (const deg of [0, 30, 90, 137, 180, 270]) {
        const ang = deg * Math.PI / 180;
        const head = (12 + lw * 3) * sizeMul;
        const tip = [400, 600];
        const trim = CC.arrowShaftTrim(style, lw, head);
        const end = CC.arrowShaftEnd(tip, ang, trim);
        const nx = -Math.sin(ang), ny = Math.cos(ang);
        const corners = [[end[0] + nx * lw / 2, end[1] + ny * lw / 2],
          [end[0] - nx * lw / 2, end[1] - ny * lw / 2]];
        let inside;
        if (style === 'dot') {
          const r = Math.max(3, head * 0.42);
          const c = [tip[0] - Math.cos(ang) * r, tip[1] - Math.sin(ang) * r];
          inside = corners.every(q => Math.hypot(q[0] - c[0], q[1] - c[1]) <= r + 1e-9);
        } else if (style === 'diamond') {
          const r = Math.max(3, head * 0.42, lw * 0.8);
          const c = [tip[0] - Math.cos(ang) * r, tip[1] - Math.sin(ang) * r];
          const pts = [tip, [c[0] + nx * r * 0.75, c[1] + ny * r * 0.75],
            [tip[0] - Math.cos(ang) * head, tip[1] - Math.sin(ang) * head],
            [c[0] - nx * r * 0.75, c[1] - ny * r * 0.75]];
          inside = corners.every(q =>
            pointInTri(q, pts[0], pts[1], pts[2]) || pointInTri(q, pts[0], pts[2], pts[3]));
        } else {
          const [p1, p2] = CC.arrowHeadPoints(tip, ang, head);
          inside = corners.every(q => pointInTri(q, tip, p1, p2));
        }
        if (!inside)
          check(`幾何 ${style} lw=${lw} size=${sizeMul} ang=${deg}`, false,
            'trim=' + trim.toFixed(2) + ' head=' + head.toFixed(2));
        else pass++;
      }
    }
  }
}
check('幾何矩陣全數通過（6 樣式×5 線寬×3 大小×6 角度）', fail === 0, 'pass=' + pass);
check('無箭頭/粗箭頭/直線不回縮',
  CC.arrowShaftTrim('none', 14.5, 55) === 0 &&
  CC.arrowShaftTrim('thick', 14.5, 55) === 0 &&
  CC.arrowShaftTrim('line', 14.5, 55) === 0);
check('實心回縮 >= 線寬×√3/2（14.5 時 >=12.56）',
  CC.arrowShaftTrim('solid', 14.5, 55.5) >= 14.5 * Math.sqrt(3) / 2,
  CC.arrowShaftTrim('solid', 14.5, 55.5).toFixed(2));
check('空心回縮到頭底', Math.abs(CC.arrowShaftTrim('hollow', 14.5, 55.5) -
  55.5 * Math.cos(Math.PI / 6)) < 1e-9);
/* 彎曲：子曲線終點距尖端約 trim */
{
  const p0 = [100, 600], ctrl = [250, 684], tip = [400, 600];
  const trim = CC.arrowShaftTrim('solid', 14.5, 55.5);
  const t = CC.curvedShaftT(p0, ctrl, tip, trim);
  const end = CC.quadPoint(p0, ctrl, tip, t);
  const dist = Math.hypot(tip[0] - end[0], tip[1] - end[1]);
  check('彎曲線身終點在尖端前', t < 1 && dist > trim * 0.7 && dist < trim * 1.3,
    't=' + t.toFixed(3) + ' dist=' + dist.toFixed(2) + ' trim=' + trim.toFixed(2));
}

/* ---- 存檔內容流 ---- */
async function contentOf(ann) {
  const doc = await PDFLib.PDFDocument.create();
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const p = doc.addPage([595, 842]);
  p.drawText('Base', { x: 60, y: 800, size: 14, font });
  const src = await doc.save();
  const out = await ExportCore.buildPdf({ PDFLib, fontkit, fontBytes,
    sources: [src], sourceFields: [[]],
    pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0, anns: [ann] }],
    formValues: {}, metadata: {} });
  const loaded = await PDFLib.PDFDocument.load(out);
  const page = loaded.getPage(0);
  const co = loaded.context.lookup(page.node.get(PDFLib.PDFName.of('Contents')));
  const refs = co && co.asArray ? co.asArray() : [co];
  let content = '';
  for (const ref of refs) {
    const stream = loaded.context.lookup(ref);
    try { content += new TextDecoder('latin1').decode(PDFLib.decodePDFRawStream(stream).decode()); }
    catch (e) { /* ignore */ }
  }
  return content;
}
/* 內容流裡所有線段 (x1,y1)->(x2,y2)（drawLine 格式 m/m/l/S） */
function segments(content) {
  const out = [];
  const re = /(-?[\d.]+) (-?[\d.]+) m\n-?[\d.]+ -?[\d.]+ m\n(-?[\d.]+) (-?[\d.]+) l\nS/g;
  let m;
  while ((m = re.exec(content)))
    out.push([[parseFloat(m[1]), parseFloat(m[2])], [parseFloat(m[3]), parseFloat(m[4])]]);
  return out;
}
(async () => {
  const base = { type: 'arrow', points: [[100, 600], [400, 600]],
    color: '#d32f2f', lineWidth: 14.5, opacity: 1 };
  for (const style of ['solid', 'open', 'hollow', 'dot', 'diamond']) {
    const c = await contentOf({ ...base, arrowStyle: style });
    const shaft = segments(c).find(s => Math.abs(s[0][0] - 100) < 0.01 && Math.abs(s[0][1] - 600) < 0.01);
    const trim = CC.arrowShaftTrim(style, 14.5, 55.5);
    check(`存檔 ${style} 線身回縮`, !!shaft &&
      Math.abs(shaft[1][0] - (400 - trim)) < 0.01 && Math.abs(shaft[1][1] - 600) < 0.01,
      shaft ? 'end=' + shaft[1].join(',') + ' expect=' + (400 - trim).toFixed(2) : 'no shaft');
  }
  {
    const c = await contentOf({ ...base, arrowStyle: 'double' });
    const shaft = segments(c)[0];
    const trim = CC.arrowShaftTrim('solid', 14.5, 55.5);
    check('存檔 double 兩端回縮', !!shaft &&
      Math.abs(shaft[0][0] - (100 + trim)) < 0.01 &&
      Math.abs(shaft[1][0] - (400 - trim)) < 0.01, JSON.stringify(shaft));
  }
  {
    const c = await contentOf({ ...base, arrowStyle: 'none' });
    const shaft = segments(c)[0];
    check('存檔 none 不回縮', !!shaft && Math.abs(shaft[1][0] - 400) < 0.01,
      JSON.stringify(shaft));
  }
  {
    const c = await contentOf({ ...base, arrowStyle: 'curved' });
    const segs = segments(c);
    const last = segs[segs.length - 1];
    const dist = Math.hypot(400 - last[1][0], 600 - last[1][1]);
    check('存檔 curved 線身停在尖端前', dist > 8 && dist < 20,
      'last=' + JSON.stringify(last) + ' dist=' + dist.toFixed(2));
  }
  for (const style of ['hollow', 'diamond', 'thick']) {
    const c = await contentOf({ ...base, arrowStyle: style });
    check(`存檔 ${style} 描邊圓角接合（1 j）`, c.includes('\n1 j\n'));
  }
  /* 描邊樣式尖端頂點內縮：圓角描邊外緣剛好到尖端(400)，不凸出。
     hollow/open/thick 內縮半線寬 7.25 → 392.75；diamond 描邊 lw*0.6
     內縮 0.3lw=4.35 → 395.65。路徑裡不得出現尖端座標 400 作為頂點。 */
  for (const [style, vx] of [['hollow','392.75'],['open','392.75'],
                             ['thick','392.75'],['diamond','395.65']]) {
    const c = await contentOf({ ...base, arrowStyle: style });
    check(`存檔 ${style} 尖端頂點內縮至 ${vx}`,
      c.includes(vx) && !/(^|\s)400(\.0+)?\s+-?600/.test(c),
      'hasVx=' + c.includes(vx));
  }
  /* 斜向箭頭存檔回縮（45 度） */
  {
    const ann = { ...base, arrowStyle: 'solid', points: [[100, 400], [400, 700]] };
    const c = await contentOf(ann);
    const shaft = segments(c)[0];
    const trim = CC.arrowShaftTrim('solid', 14.5, 55.5);
    const expect = [400 - Math.SQRT1_2 * trim, 700 - Math.SQRT1_2 * trim];
    check('存檔斜向 45° 線身回縮', !!shaft &&
      Math.abs(shaft[1][0] - expect[0]) < 0.01 &&
      Math.abs(shaft[1][1] - expect[1]) < 0.01, JSON.stringify(shaft));
  }
  /* 標註引線存檔回縮（目標端） */
  {
    const ann = { type: 'callout', text: '123', x: 320, y: 460, w: 200, h: 70,
      size: 12, color: '#d32f2f', lineWidth: 14.5, points: [[200, 600]],
      arrowStyle: 'solid' };
    const c = await contentOf(ann);
    const segs = segments(c);
    const head = (10 + 14.5 * 3) * 1;
    const trim = CC.arrowShaftTrim('solid', 14.5, head);
    const first = segs[0];
    const distFromTip = Math.hypot(first[0][0] - 200, first[0][1] - 600);
    check('存檔標註引線回縮', Math.abs(distFromTip - trim) < 0.5,
      'first=' + JSON.stringify(first) + ' dist=' + distFromTip.toFixed(2) +
      ' trim=' + trim.toFixed(2));
  }
  /* 0.1 線寬存檔寫入內容流 */
  {
    const c = await contentOf({ ...base, arrowStyle: 'solid', lineWidth: 0.1 });
    check('存檔 0.1 線寬寫入（0.1 w）', /\n0\.1 w\n/.test(c));
    const c2 = await contentOf({ ...base, arrowStyle: 'solid', lineWidth: 0.3 });
    check('存檔 0.3 線寬寫入（0.3 w）', /\n0\.3 w\n/.test(c2));
  }

  /* ---- 線寬入口盤點：min/step 都是 0.1 ---- */
  const html = read('src/renderer/index.html');
  for (const id of ['opt-linewidth-range', 'opt-linewidth',
                    'fmt-linewidth-range', 'fmt-linewidth']) {
    const m = html.match(new RegExp('id="' + id + '"[^>]*'));
    check('入口 ' + id + ' min/step=0.1', !!m &&
      m[0].includes('min="0.1"') && m[0].includes('step="0.1"'), m && m[0]);
  }
  const app = read('src/renderer/app.js');
  check('入口 prop-lw-range/prop-lw min/step=0.1',
    app.includes('id="prop-lw-range" type="range" min="0.1" max="40" step="0.1"') &&
    app.includes('id="prop-lw" type="number" min="0.1" max="60" step="0.1"'));
  check('入口 vprop-lw-range/vprop-lw min/step=0.1',
    app.includes('id="vprop-lw-range" type="range" min="0.1" max="20" step="0.1"') &&
    app.includes('id="vprop-lw" type="number" min="0.1" max="60" step="0.1"'));
  check('opts/prop 用 clampLineWidth（無 0.5 夾限）',
    app.includes('clampLineWidth($(\'#opt-linewidth\').value)') &&
    !/Math\.max\(0\.5, Math\.min\(60/.test(app));
  check('屬性改線寬同步工具列並記住',
    app.includes("window.__rememberStyle({ defaultLineWidth: a.lineWidth })"));
  const ie = read('src/renderer/image-editor.js');
  check('入口 ie-brush-size/num min/step=0.1',
    ie.includes('id="ie-brush-size" type="range" min="0.1" max="120" step="0.1"') &&
    ie.includes('id="ie-brush-size-num" type="number" min="0.1" max="300" step="0.1"') &&
    ie.includes('clampLineWidth(v, 300, 6)'));
  const v8 = read('src/renderer/v8.js');
  check('入口 v8-sh-lw step=0.1', v8.includes('id="v8-sh-lw" type="number" step="0.1" min="0.1"'));
  check('偏好套用同步滑桿/格式列', v8.includes("setVal('#opt-linewidth-range', dlwFmt)") &&
    v8.includes("setVal('#fmt-linewidth', dlwFmt)") &&
    v8.includes('formatDecimal(p.defaultLineWidth)'));
  const pref = V8.PREF_CATEGORIES.flatMap(c => c.settings)
    .find(s => s.key === 'defaultLineWidth');
  check('偏好中心預設線寬 min/max/step', pref.min === 0.1 && pref.max === 60 && pref.step === 0.1,
    JSON.stringify(pref));
  check('記住設定 0.1 不被夾掉', V8.mergePrefs({ defaultLineWidth: 0.1 }).defaultLineWidth === 0.1 &&
    V8.mergePrefs({ defaultLineWidth: 0.3 }).defaultLineWidth === 0.3 &&
    V8.mergePrefs({ defaultLineWidth: 0 }).defaultLineWidth === 0.1);
  const table = read('src/renderer/table.js');
  check('表格框線粗細含 0.1', table.includes('[0.1, 0.25, 0.5,'));
  const v9 = read('src/renderer/v9.js');
  check('校對工具線寬不截小數', v9.includes('clampLineWidth($(\'#opt-linewidth\').value)') &&
    !v9.includes("parseInt($('#opt-linewidth')"));
  /* 三條繪製路徑都用共用回縮 */
  const exp = read('src/export-core.js');
  check('存檔路徑用 arrowShaftTrim', exp.includes('CC.arrowShaftTrim'));
  check('畫面路徑用 arrowShaftTrim', app.includes('window.CalloutCore.arrowShaftTrim'));
  check('圖片編輯器用 arrowShaftTrim', ie.includes('window.CalloutCore.arrowShaftTrim'));
  /* 英俄標籤 */
  for (const z of ['線寬', '邊框線寬', '形狀/線條預設線寬', '粗細', '線寬數值（可自訂）']) {
    check('i18n en ' + z, z in I18n.DICT.en, I18n.DICT.en[z]);
    check('i18n ru ' + z, z in I18n.DICT.ru, I18n.DICT.ru[z]);
  }
  console.log(`\n結果: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
