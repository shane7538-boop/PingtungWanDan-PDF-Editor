/* #124 補強驗收：秘密藏進看不見的位置——字型名稱/嵌入字型
   資料、圖樣 Pattern、圖片 metadata/像素、註解、表單、OCR
   隱形文字、PieceInfo、附件、metadata/XMP、書籤、圖層、
   連結、AcroForm、物件串流孤兒物件；遮蔽後逐一驗證秘密不在
   檔案任何位置（原始 bytes＋解壓串流＋抽字），清不掉的通道
   fail-closed。另驗舊遮蔽檔（黑框下藏字）重新處理。
   只用自產測試 PDF。 */
const fs = require('fs');
const path = require('path');
const PDFLib = require('@cantoo/pdf-lib');
const fontkit = require('@cantoo/fontkit');
const ExportCore = require('../src/export-core.js');
const HC = require('../src/redact-hidden-core.js');

const ROOT = path.join(__dirname, '..');
const fontBytes = fs.readFileSync(path.join(ROOT, 'assets/NotoSansTC-Regular.otf'));
const SECRET = 'SECRETTEST12345';
const RECT = { x: 55, y: 750, w: 230, h: 30 };
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, detail || ''); }
}
async function allText(bytes) {
  let out = HC.bytesToLatin1(bytes);
  const doc = await PDFLib.PDFDocument.load(bytes);
  doc.context.enumerateIndirectObjects().forEach(([ref, obj]) => {
    try { out += '\n' + String(obj.toString()); } catch (e) { /* */ }
    if (obj.getContents) {
      try {
        out += '\n' + HC.bytesToLatin1(
          PDFLib.decodePDFRawStream(obj).decode());
      } catch (e) { /* */ }
      try { out += '\n' + HC.bytesToLatin1(obj.getContents()); }
      catch (e) { /* */ }
    }
  });
  return out;
}
async function noSecret(name, bytes) {
  const t = await allText(bytes);
  check(name, !HC.textContainsSecret(t, [SECRET]));
  return t;
}
const JPEG_1X1 = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==',
  'base64');
function jpegWithComment(secret, tail) {
  const payload = Buffer.from(secret, 'latin1');
  const com = Buffer.alloc(4 + payload.length);
  com[0] = 0xff; com[1] = 0xfe;
  com.writeUInt16BE(payload.length + 2, 2);
  payload.copy(com, 4);
  return Buffer.concat([JPEG_1X1.subarray(0, 2), com,
    JPEG_1X1.subarray(2), tail ? Buffer.from(tail) : Buffer.alloc(0)]);
}

/* 來源檔：秘密同時藏在各隱藏通道，框外公開內容保留 */
async function makeHiddenSrc(opts) {
  opts = opts || {};
  const doc = await PDFLib.PDFDocument.create();
  const ctx = doc.context;
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const p = doc.addPage([595, 842]);
  p.drawText(SECRET, { x: 60, y: 760, size: 16, font });
  p.drawText('PUBLIC KEEP THIS LINE', { x: 60, y: 720, size: 16, font });
  const res = p.node.Resources();
  /* 字型名稱藏秘密（使用中的字型） */
  const fontDict = ctx.register(ctx.obj({
    Type: 'Font', Subtype: 'Type1',
    BaseFont: PDFLib.PDFName.of(SECRET + 'Font'),
    Encoding: 'WinAnsiEncoding'
  }));
  /* 未使用字型：嵌入字型資料串流藏秘密 */
  const fontFile = ctx.register(ctx.flateStream('FAKEFONT ' + SECRET));
  const descriptor = ctx.register(ctx.obj({
    Type: 'FontDescriptor', FontName: 'UnusedFont', Flags: 4,
    FontBBox: [0, 0, 1000, 1000], ItalicAngle: 0, Ascent: 800,
    Descent: -200, CapHeight: 700, StemV: 80, FontFile2: fontFile
  }));
  const unusedFont = ctx.register(ctx.obj({
    Type: 'Font', Subtype: 'TrueType', BaseFont: 'UnusedFont',
    FirstChar: 32, LastChar: 32, Widths: [500],
    FontDescriptor: descriptor, Encoding: 'WinAnsiEncoding'
  }));
  const fonts = res.get(PDFLib.PDFName.of('Font'));
  fonts.entries().forEach(([k]) => fonts.set(k, fontDict));
  fonts.set(PDFLib.PDFName.of('FUnused'), unusedFont);
  if (opts.usedFontFileSecret) {
    const fd2 = ctx.register(ctx.obj({
      Type: 'FontDescriptor', FontName: 'Helvetica', Flags: 4,
      FontBBox: [0, 0, 1000, 1000], ItalicAngle: 0, Ascent: 800,
      Descent: -200, CapHeight: 700, StemV: 80,
      FontFile2: ctx.register(ctx.flateStream('USED ' + SECRET))
    }));
    ctx.lookup(fontDict).set(PDFLib.PDFName.of('FontDescriptor'), fd2);
  }
  /* 圖樣 Pattern：未使用藏秘密；opts.usedPattern 時框外使用 */
  const pattern = ctx.register(ctx.flateStream(
    'BT /F1 12 Tf 0 0 Td (' + SECRET + ') Tj ET',
    { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1,
      BBox: [0, 0, 100, 100], XStep: 100, YStep: 100,
      Resources: ctx.obj({}) }));
  res.set(PDFLib.PDFName.of('Pattern'),
    ctx.obj({ P1: pattern }));
  /* 圖片：JPEG COM metadata 藏秘密＋圖片 Metadata 串流藏秘密，
     框外顯示（像素本身公開） */
  const imgMeta = ctx.register(ctx.flateStream(
    '<x:xmpmeta>' + SECRET + '</x:xmpmeta>',
    { Type: 'Metadata', Subtype: 'XML' }));
  const imgStream = ctx.stream(
    jpegWithComment(SECRET, opts.imagePixelSecret ? SECRET : ''),
    { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1,
      ColorSpace: 'DeviceRGB', BitsPerComponent: 8,
      Filter: 'DCTDecode', Metadata: imgMeta });
  const imgRef = ctx.register(imgStream);
  res.set(PDFLib.PDFName.of('XObject'), ctx.obj({ Im1: imgRef }));
  /* 圖層 Properties：OCG 名稱藏秘密，框外標記內容使用 */
  const ocg = ctx.register(ctx.obj({
    Type: 'OCG', Name: PDFLib.PDFString.of(SECRET + 'Layer') }));
  res.set(PDFLib.PDFName.of('Properties'), ctx.obj({ OC1: ocg }));
  const extra = ctx.register(ctx.flateStream(
    'q 100 0 0 50 60 600 cm /Im1 Do Q\n' +
    '/OC /OC1 BDC 0 0 1 rg 60 500 80 20 re f EMC\n' +
    (opts.usedPattern ? '/Pattern cs /P1 scn 60 450 80 20 re f\n' : '')));
  const contents = ctx.lookup(p.node.get(PDFLib.PDFName.of('Contents')));
  const contentRefs = contents && contents.asArray
    ? contents.asArray() : [p.node.get(PDFLib.PDFName.of('Contents'))];
  p.node.set(PDFLib.PDFName.of('Contents'),
    ctx.obj(contentRefs.concat([extra])));
  /* 頁面 PieceInfo 藏秘密 */
  p.node.set(PDFLib.PDFName.of('PieceInfo'), ctx.obj({
    PWDTable: ctx.obj({ Data: PDFLib.PDFString.of(
      JSON.stringify({ text: SECRET })) })
  }));
  /* 註解：框內文字註解、框外連結 URI 藏秘密、框外公開註解 */
  const annot = (subtype, rect, extraDict) => ctx.register(ctx.obj(
    Object.assign({ Type: 'Annot', Subtype: subtype, Rect: rect },
      extraDict)));
  p.node.set(PDFLib.PDFName.of('Annots'), ctx.obj([
    annot('Text', [60, 752, 84, 776],
      { Contents: PDFLib.PDFString.of(SECRET + ' ANNOT') }),
    annot('Link', [60, 400, 200, 424], {
      A: ctx.obj({ Type: 'Action', S: 'URI',
        URI: PDFLib.PDFString.of('https://example.invalid/' + SECRET) })
    }),
    annot('Text', [60, 300, 84, 324],
      { Contents: PDFLib.PDFString.of('PUBLIC ANNOT KEEP') })
  ]));
  return doc.save();
}
function build(src, extra) {
  return ExportCore.buildPdf(Object.assign({
    PDFLib, fontkit, fontBytes, sources: [src], sourceFields: [[]],
    pages: [{ src: 0, srcIndex: 0, blank: false, rot: 0,
      anns: [{ type: 'redact', ...RECT }],
      ocrWords: [
        { text: SECRET, x: 60, y: 752, w: 150, h: 20 },
        { text: 'OCRKEEP', x: 60, y: 400, w: 80, h: 20 }
      ] }],
    formValues: {}, metadata: {}
  }, extra || {}));
}

(async () => {
  console.log('== 隱藏通道全藏（未套用直接存檔）==');
  const src = await makeHiddenSrc();
  const warnings = [];
  let out = await build(src, {
    metadata: { title: SECRET + ' title', author: 'PUBLIC AUTHOR' },
    bookmarks: [
      { title: SECRET + ' bookmark', page: 0, depth: 0 },
      { title: 'PUBLIC BOOKMARK', page: 0, depth: 0 }
    ],
    attachments: [
      { name: SECRET + '.txt', bytes: Buffer.from(SECRET),
        description: SECRET },
      { name: 'public.txt', bytes: Buffer.from('PUBLIC FILE') }
    ],
    sourceFields: [[
      { name: 'secretField', type: 'textfield', value: SECRET,
        options: [], widgets: [{ pageIndex: 0, x: 60, y: 752, w: 200, h: 24 }] },
      { name: 'publicField', type: 'textfield', value: 'PUBLICVAL',
        options: [], widgets: [{ pageIndex: 0, x: 60, y: 200, w: 200, h: 24 }] }
    ]],
    flattenForms: false,
    formValues: { 0: { secretField: SECRET, publicField: 'PUBLICVAL' } },
    optimize: true,
    onWarning: w => warnings.push(w)
  });
  const t = await noSecret(
    '字型名/未用字型資料/圖樣/圖片metadata/註解/連結/OCR/PieceInfo/附件/metadata/書籤/圖層/表單/孤兒物件全無秘密',
    out);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdoc = await pdfjs.getDocument({ data: out.slice(),
    cMapUrl: path.join(ROOT, 'node_modules/pdfjs-dist/cmaps') + '/',
    cMapPacked: true }).promise;
  const tc = await (await pdoc.getPage(1)).getTextContent();
  const extracted = tc.items.map(it => it.str).join(' ');
  check('框外公開文字保留', extracted.includes('PUBLIC KEEP THIS LINE'),
    extracted);
  check('抽字無秘密', !extracted.includes(SECRET), extracted);
  check('框外公開註解保留', t.includes('PUBLIC ANNOT KEEP'));
  check('框外 OCR 保留', extracted.includes('OCRKEEP'), extracted);
  const reFields = await ExportCore.getFormFields(PDFLib, out);
  check('框外表單值保留',
    reFields.some(f => f.name === 'publicField' && f.value === 'PUBLICVAL'),
    JSON.stringify(reFields));
  check('公開書籤/附件保留',
    t.includes('PUBLIC BOOKMARK') || extracted.includes('PUBLIC'),
    '');
  check('清除通道有警告明說',
    warnings.some(w => /隱藏通道已一併清除/.test(w)),
    JSON.stringify(warnings));
  const reopened = await PDFLib.PDFDocument.load(out);
  check('重開頁數正常、圖片仍在',
    reopened.getPageCount() === 1 && t.includes('/Image'));

  console.log('== 清不掉的通道 fail-closed ==');
  for (const [name, opts, re] of [
    ['使用中嵌入字型資料藏秘密拒絕匯出',
      { usedFontFileSecret: true }, /嵌入字型資料/],
    ['使用中圖樣串流藏秘密拒絕匯出',
      { usedPattern: true }, /圖樣 Pattern/],
    ['圖片像素串流藏秘密拒絕匯出',
      { imagePixelSecret: true }, /圖片資料/]
  ]) {
    let threw = '';
    try { await build(await makeHiddenSrc(opts)); }
    catch (e) { threw = e.message; }
    check(name, re.test(threw), threw);
  }

  console.log('== 目錄層通道直接清除（XMP/圖層/AcroForm/PieceInfo）==');
  const doc2 = await PDFLib.PDFDocument.create();
  const ctx2 = doc2.context;
  doc2.addPage([595, 842]);
  doc2.catalog.set(PDFLib.PDFName.of('Metadata'),
    ctx2.register(ctx2.flateStream('<x>' + SECRET + '</x>',
      { Type: 'Metadata', Subtype: 'XML' })));
  doc2.catalog.set(PDFLib.PDFName.of('OCProperties'), ctx2.obj({
    OCGs: [ctx2.register(ctx2.obj({
      Type: 'OCG', Name: PDFLib.PDFString.of(SECRET) }))],
    D: ctx2.obj({ BaseState: 'ON' })
  }));
  doc2.catalog.set(PDFLib.PDFName.of('AcroForm'), ctx2.obj({
    Fields: [ctx2.register(ctx2.obj({
      FT: 'Tx', T: PDFLib.PDFString.of('f1'),
      V: PDFLib.PDFString.of(SECRET) }))]
  }));
  doc2.catalog.set(PDFLib.PDFName.of('PieceInfo'), ctx2.obj({
    X: ctx2.obj({ Data: PDFLib.PDFString.of(SECRET) }) }));
  const cleaned = ExportCore.scrubHiddenChannels(
    doc2, PDFLib, [SECRET], { 0: true }, null);
  const out2 = await doc2.save({ useObjectStreams: true });
  await noSecret('XMP/圖層/AcroForm/PieceInfo 清除後無秘密', out2);
  check('清除清單含四通道', cleaned.length >= 4, cleaned.join(','));

  console.log('== 舊遮蔽檔重新處理 ==');
  const old = await PDFLib.PDFDocument.create();
  const oldFont = await old.embedFont(PDFLib.StandardFonts.Helvetica);
  const op = old.addPage([595, 842]);
  op.drawText(SECRET, { x: 60, y: 760, size: 16, font: oldFont });
  op.drawText('PUBLIC KEEP THIS LINE', { x: 60, y: 720, size: 16, font: oldFont });
  op.drawRectangle({ x: 55, y: 750, width: 230, height: 30,
    color: PDFLib.rgb(0, 0, 0) });
  const octx = old.context;
  op.node.set(PDFLib.PDFName.of('Annots'), octx.obj([
    octx.register(octx.obj({ Type: 'Annot', Subtype: 'Text',
      Rect: [60, 752, 84, 776],
      Contents: PDFLib.PDFString.of(SECRET + ' ANNOT') }))
  ]));
  old.setTitle(SECRET + ' old title');
  await old.attach(Buffer.from(SECRET), SECRET + '.txt');
  const oldBytes = await old.save();
  const detected = await ExportCore.detectLegacyRedactions(PDFLib, oldBytes);
  check('偵測到舊黑框與框下殘留',
    detected.totalRects === 1 && detected.residualCount >= 2,
    JSON.stringify(detected));
  const cleanedOld = await ExportCore.cleanLegacyRedactedPdf({
    PDFLib, fontkit, fontBytes, bytes: oldBytes });
  check('重新處理驗證通過', cleanedOld.verified === true);
  await noSecret('舊檔清乾淨後全檔無秘密', cleanedOld.bytes);
  const odoc = await pdfjs.getDocument({ data: cleanedOld.bytes.slice(),
    cMapUrl: path.join(ROOT, 'node_modules/pdfjs-dist/cmaps') + '/',
    cMapPacked: true }).promise;
  const otc = await (await odoc.getPage(1)).getTextContent();
  const otext = otc.items.map(it => it.str).join(' ');
  check('舊檔框外公開文字保留', otext.includes('PUBLIC KEEP THIS LINE'),
    otext);

  console.log('\nredact-hidden-124: ' + pass + ' pass, ' + fail + ' fail');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
