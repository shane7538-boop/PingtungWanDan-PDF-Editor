/* #539 標示語言跟介面走＋文字底色可選顏色/透明 */
const assert = require('assert');
const fs = require('fs');
const M = require('../src/measure-core.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const pts = [[0,0],[72,0]];
ok(M.label('measureDist', pts, M.ACTUAL_MM_PER_PT, 'mm', 1) === '距離 25.4 mm', 'zh default');
ok(M.label('measureDist', pts, M.ACTUAL_MM_PER_PT, 'mm', 1, 'en') === 'Distance 25.4 mm', 'en');
ok(M.label('measureDist', pts, M.ACTUAL_MM_PER_PT, 'mm', 1, 'ru') === 'Расстояние 25.4 mm', 'ru');
ok(M.label('measureRadius', pts, M.ACTUAL_MM_PER_PT, 'mm', 1, 'en') === 'Radius 25.4 / Diameter 50.8 mm', 'radius en');
ok(M.label('measureArea', [[0,0],[72,0],[72,72],[0,72]], M.ACTUAL_MM_PER_PT, 'cm', 2, 'ru').startsWith('Площадь '), 'area ru');
ok(M.label('measureAngle', [[100,0],[0,0],[0,100]], 1, 'mm', 1, 'en') === 'Angle 90.0°', 'angle en');
ok(M.relocalizeLabel('距離 25.4 mm', 'measureDist', 'en') === 'Distance 25.4 mm', 'relocalize keeps number');
ok(M.relocalizeLabel('Distance 25.4 mm', 'measureDist', 'zh-Hant') === '距離 25.4 mm', 'relocalize back');
ok(M.relocalizeLabel('半徑 25.4 / 直徑 50.8 mm', 'measureRadius', 'ru') === 'Радиус 25.4 / Диаметр 50.8 mm', 'radius relocalize');
ok(M.relocalizeLabel('我的自訂文字', 'measureDist', 'en') === '我的自訂文字', 'custom text untouched');
ok(M.snapLabel(0, 'en') === 'Horizontal 0°' && M.snapLabel(90, 'ru') === 'Вертикаль 90°', 'snap labels');
ok(M.normalizeLabelBg('transparent') === 'transparent', 'transparent bg');
ok(M.normalizeLabelBg('#FFEE58') === '#ffee58', 'color bg');
ok(M.normalizeLabelBg(undefined) === '#ffffff' && M.normalizeLabelBg('bogus') === '#ffffff', 'default white');
const app = fs.readFileSync('src/renderer/app.js', 'utf8');
const exp = fs.readFileSync('src/export-core.js', 'utf8');
const v8 = fs.readFileSync('src/renderer/v8.js', 'utf8');
ok(app.includes('prop-measure-bg') && app.includes('prop-measure-bg-clear'), 'props bg controls');
ok(app.includes('normalizeLabelBg(a.labelBg)'), 'canvas uses labelBg');
ok(exp.includes('ann.labelBg'), 'export uses labelBg');
ok(v8.includes('__relocalizeMeasureLabels'), 'language switch relocalizes');
(async () => {
  const PDFLib = require('pdf-lib');
  const fontkit = require('@pdf-lib/fontkit');
  const ExportCore = require('../src/export-core.js');
  const fontBytes = fs.readFileSync('assets/NotoSansTC-Regular.otf');
  const base = await PDFLib.PDFDocument.create(); base.addPage([600, 800]);
  const baseBytes = await base.save();
  const build = (labelBg) => ExportCore.buildPdf({ PDFLib, fontkit, fontBytes,
    sources: [baseBytes], pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0,
      anns: [{ type: 'measure', measureKind: 'measureDist',
        points: [[100, 400], [300, 400]], text: 'Distance 25.4 mm',
        labelBg, color: '#d32f2f', lineWidth: 2 }] }] });
  const streamOf = async (bytes) => {
    const doc = await PDFLib.PDFDocument.load(bytes);
    const contents = doc.context.lookup(doc.getPage(0).node.get(PDFLib.PDFName.of('Contents')));
    const parts = [];
    const arr = contents && contents.asArray ? contents.asArray() : [contents];
    arr.forEach(r => { const st = doc.context.lookup(r);
      if (st) parts.push(Buffer.from(PDFLib.decodePDFRawStream(st).decode()).toString('latin1')); });
    return parts.join('\n');
  };
  const yellow = await streamOf(await build('#ffee58'));
  ok(/1 0\.933[\d.]* 0\.345[\d.]* rg/.test(yellow), 'export label bg color written');
  const clear = await streamOf(await build('transparent'));
  ok(!/1 0\.933[\d.]* 0\.345[\d.]* rg/.test(clear) && !/1 1 1 rg/.test(clear),
    'export transparent bg draws no label rect');
  console.log('measure-lang-bg-539: ' + n + '/' + n + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
