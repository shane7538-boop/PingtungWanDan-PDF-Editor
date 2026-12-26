/* AI 製作簡報核心（wang 2026-12-26）：AI 參考開啟的 PDF 先產大綱，
   使用者改好大綱後再產生可編輯 pptx。純邏輯，renderer 與 node 測試共用。
   AI 只負責內容（大綱/條列/講者備註），寫檔用程式組 OOXML；
   無模型或 AI 回覆不合格時退回書籤/文字啟發式，不變空包彈。 */
(function (global) {
  'use strict';

  var TYPES = {
    teaching: { label: '教學簡報', flow: '目標、步驟、範例、重點整理、常見問題' },
    intro: { label: '介紹簡報', flow: '亮點、圖表、結論' },
    report: { label: '報告簡報', flow: '背景、現況、分析、結論、建議' }
  };
  var STYLES = {
    blue: { label: '簡潔藍', bg: 'FFFFFF', accent: '2563EB', title: '1E3A8A', text: '1F2937' },
    dark: { label: '深色科技', bg: '111827', accent: '38BDF8', title: 'F9FAFB', text: 'E5E7EB' },
    green: { label: '清新綠', bg: 'FFFFFF', accent: '16A34A', title: '14532D', text: '1F2937' },
    orange: { label: '暖色橘', bg: 'FFFBEB', accent: 'EA580C', title: '7C2D12', text: '292524' }
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function clean(s, max) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max || 200);
  }
  function clampPages(n) {
    n = Math.round(Number(n) || 10);
    return Math.max(3, Math.min(30, n));
  }

  /* 大綱提示詞：要求只回 JSON，標來源頁，條列不整段複製 */
  function buildOutlineMessages(opts) {
    var type = TYPES[opts.type] || TYPES.teaching;
    var pages = clampPages(opts.slideCount);
    return [
      { role: 'system', content:
        '你是簡報編輯。參考使用者提供的 PDF 內容製作' + type.label +
        '大綱，流程走「' + type.flow + '」。只回 JSON，不要說明文字。' +
        '格式：{"title":"簡報標題","slides":[{"title":"每頁標題",' +
        '"bullets":["重點條列"],"notes":"講者備註","sourcePage":來源頁碼}]}。' +
        '共 ' + pages + ' 頁（含封面與結尾）。每頁條列 3 到 5 點、每點不超過 40 字，' +
        '只留重點不要整段複製原文。sourcePage 填內容主要來自 PDF 第幾頁（1 起算），' +
        '不確定填 0。不要編造 PDF 沒有的數字或結論。' },
      { role: 'user', content: '文件名稱：' + (opts.docName || '文件') +
        '\n\nPDF 內容（【第 N 頁】為頁碼標記）：\n' + String(opts.text || '').slice(0, 60000) }
    ];
  }

  function parseJsonReply(reply) {
    var s = String(reply || '');
    var m = s.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (m) s = m[1];
    var i = s.indexOf('{'), j = s.lastIndexOf('}');
    if (i < 0 || j <= i) throw new Error('AI 回覆沒有 JSON');
    return JSON.parse(s.slice(i, j + 1));
  }

  /* 驗證/正規化投影片清單：標題必填、條列截長、頁數上限 */
  function normalizeSlides(raw, opts) {
    opts = opts || {};
    var list = Array.isArray(raw) ? raw : (raw && raw.slides) || [];
    var slides = [];
    list.forEach(function (s) {
      if (!s) return;
      var title = clean(s.title, 80);
      if (!title) return;
      var bullets = (Array.isArray(s.bullets) ? s.bullets : [])
        .map(function (b) { return clean(b, 120); }).filter(Boolean).slice(0, 6);
      slides.push({
        title: title,
        bullets: bullets,
        notes: clean(s.notes, 600),
        sourcePage: Math.max(0, Math.round(Number(s.sourcePage) || 0))
      });
    });
    var max = clampPages(opts.slideCount || slides.length || 10);
    if (slides.length > max) slides = slides.slice(0, max);
    return slides;
  }

  function parseOutlineReply(reply, opts) {
    var obj = parseJsonReply(reply);
    var slides = normalizeSlides(obj, opts);
    if (slides.length < 2) throw new Error('AI 大綱頁數不足');
    return { title: clean(obj.title, 80), slides: slides };
  }

  /* 無 AI 退路：用書籤或頁面首行組大綱，條列取該頁前幾行重點 */
  function fallbackOutline(opts) {
    var pages = clampPages(opts.slideCount);
    var pageTexts = opts.pageTexts || [];
    var bookmarks = (opts.bookmarks || []).filter(function (b) { return b && b.title; });
    var slides = [{ title: clean(opts.docName, 80) || '簡報', bullets: [], notes: '', sourcePage: 1 }];
    var bodyCount = Math.max(1, pages - 2);
    if (bookmarks.length) {
      var step = Math.max(1, Math.floor(bookmarks.length / bodyCount));
      for (var i = 0; i < bookmarks.length && slides.length <= bodyCount; i += step) {
        var b = bookmarks[i];
        slides.push({ title: clean(b.title, 80), bullets: bulletsFromPage(pageTexts, b.page),
          notes: '', sourcePage: (b.page || 0) + 1 });
      }
    } else {
      var total = Math.max(1, pageTexts.length);
      for (var k = 0; k < bodyCount; k++) {
        var p = Math.min(total - 1, Math.floor(k * total / bodyCount));
        var lines = linesOf(pageTexts[p]);
        slides.push({ title: clean(lines[0], 80) || ('第 ' + (p + 1) + ' 頁'),
          bullets: lines.slice(1, 5).map(function (t) { return clean(t, 120); }),
          notes: '', sourcePage: p + 1 });
      }
    }
    var type = TYPES[opts.type] || TYPES.teaching;
    slides.push({ title: opts.type === 'teaching' ? '重點整理' : '結論',
      bullets: [], notes: '', sourcePage: 0 });
    return { title: slides[0].title, slides: slides, typeLabel: type.label };
  }
  function linesOf(pt) {
    return String((pt && pt.text) || '').split('\n')
      .map(function (t) { return t.trim().replace(/^\[x\d+% y\d+%\]\s*/, ''); })
      .filter(function (t) { return t.length >= 2 && t.indexOf('（每行開頭') !== 0; });
  }
  function bulletsFromPage(pageTexts, page) {
    var pt = (pageTexts || []).filter(function (p) { return p.page === page; })[0] ||
      (pageTexts || [])[page];
    return linesOf(pt).slice(1, 5).map(function (t) { return clean(t, 120); });
  }

  /* 產生 pptx（16:9）：封面大標、內頁標題+條列+色條、講者備註、來源頁碼 */
  async function buildPptx(JSZip, deck) {
    var style = STYLES[deck.style] || STYLES.blue;
    var slides = normalizeSlides(deck.slides, { slideCount: 30 });
    if (!slides.length) throw new Error('沒有投影片內容');
    var zip = new JSZip();
    var n = slides.length;
    var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
      '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
      '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
      '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
      '<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>';
    for (var i = 1; i <= n; i++) {
      ct += '<Override PartName="/ppt/slides/slide' + i + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>';
      ct += '<Override PartName="/ppt/notesSlides/notesSlide' + i + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>';
    }
    zip.file('[Content_Types].xml', ct + '</Types>');
    zip.file('_rels/.rels', relsXml(
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>'));
    var sldIds = '', presRels = '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="notesMasters/notesMaster1.xml"/>';
    for (i = 1; i <= n; i++) {
      sldIds += '<p:sldId id="' + (255 + i) + '" r:id="rId' + (i + 2) + '"/>';
      presRels += '<Relationship Id="rId' + (i + 2) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + i + '.xml"/>';
    }
    zip.file('ppt/presentation.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
      '<p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>' +
      '<p:sldIdLst>' + sldIds + '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>');
    zip.file('ppt/_rels/presentation.xml.rels', relsXml(presRels));
    zip.file('ppt/theme/theme1.xml', themeXml(style));
    zip.file('ppt/slideMasters/slideMaster1.xml', masterXml('p:sldMaster', style));
    zip.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', relsXml(
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>'));
    zip.file('ppt/notesMasters/notesMaster1.xml', masterXml('p:notesMaster', style));
    zip.file('ppt/notesMasters/_rels/notesMaster1.xml.rels', relsXml(
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>'));
    zip.file('ppt/slideLayouts/slideLayout1.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">' +
      '<p:cSld name="Blank"><p:spTree>' + grpPr() + '</p:spTree></p:cSld></p:sldLayout>');
    zip.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', relsXml(
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>'));
    slides.forEach(function (s, idx) {
      zip.file('ppt/slides/slide' + (idx + 1) + '.xml', slideXml(s, idx, style, deck));
      zip.file('ppt/slides/_rels/slide' + (idx + 1) + '.xml.rels', relsXml(
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide' + (idx + 1) + '.xml"/>'));
      zip.file('ppt/notesSlides/notesSlide' + (idx + 1) + '.xml', notesXml(s, deck));
      zip.file('ppt/notesSlides/_rels/notesSlide' + (idx + 1) + '.xml.rels', relsXml(
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide' + (idx + 1) + '.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="../notesMasters/notesMaster1.xml"/>'));
    });
    return zip.generateAsync({ type: 'uint8array' });
  }
  function relsXml(inner) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + inner + '</Relationships>';
  }
  function grpPr() {
    return '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  }
  function themeXml(style) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="PWD"><a:themeElements>' +
      '<a:clrScheme name="PWD"><a:dk1><a:srgbClr val="' + style.text + '"/></a:dk1>' +
      '<a:lt1><a:srgbClr val="' + style.bg + '"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2>' +
      '<a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="' + style.accent + '"/></a:accent1>' +
      '<a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3>' +
      '<a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5>' +
      '<a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink>' +
      '<a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme>' +
      '<a:fontScheme name="PWD"><a:majorFont><a:latin typeface="Microsoft JhengHei"/></a:majorFont>' +
      '<a:minorFont><a:latin typeface="Microsoft JhengHei"/></a:minorFont></a:fontScheme>' +
      '<a:fmtScheme name="PWD"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
      '<a:lnStyleLst><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>' +
      '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
      '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>' +
      '</a:themeElements></a:theme>';
  }
  function masterXml(tag, style) {
    var extra = tag === 'p:sldMaster'
      ? '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
        '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>'
      : '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<' + tag + ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="' + style.bg + '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' +
      '<p:spTree>' + grpPr() + '</p:spTree></p:cSld>' + extra + '</' + tag + '>';
  }
  function textBox(id, name, x, y, cx, cy, paras) {
    return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + name + '"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="' + x + '" y="' + y + '"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
      '<p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>' + paras + '</p:txBody></p:sp>';
  }
  function para(text, size, bold, color, bullet) {
    return '<a:p>' + (bullet ? '<a:pPr marL="228600" indent="-228600"><a:buChar char="•"/></a:pPr>' : '') +
      '<a:r><a:rPr lang="zh-TW" sz="' + size + '"' + (bold ? ' b="1"' : '') +
      '><a:solidFill><a:srgbClr val="' + color + '"/></a:solidFill></a:rPr>' +
      '<a:t>' + esc(text) + '</a:t></a:r></a:p>';
  }
  function slideXml(s, idx, style, deck) {
    var shapes = '';
    /* 左側色條 */
    shapes += '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Accent"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="182880" cy="6858000"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
      '<a:solidFill><a:srgbClr val="' + style.accent + '"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr>' +
      '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>';
    if (idx === 0) {
      shapes += textBox(3, 'Title', 914400, 2286000, 10363200, 1371600,
        para(s.title, 4000, true, style.title));
      var sub = deck.typeLabel || '';
      if (s.bullets.length) sub = s.bullets.join('　');
      if (sub) shapes += textBox(4, 'Subtitle', 914400, 3657600, 10363200, 914400,
        para(sub, 2000, false, style.text));
    } else {
      shapes += textBox(3, 'Title', 685800, 457200, 10820400, 914400,
        para(s.title, 3200, true, style.title));
      var paras = s.bullets.map(function (b) { return para(b, 2000, false, style.text, true); }).join('');
      if (!paras) paras = para('', 2000, false, style.text);
      shapes += textBox(4, 'Body', 914400, 1600200, 10363200, 4572000, paras);
    }
    if (deck.showSource && s.sourcePage > 0)
      shapes += textBox(5, 'Source', 914400, 6309360, 9144000, 365760,
        para('來源：原 PDF 第 ' + s.sourcePage + ' 頁', 1200, false, style.text));
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="' + style.bg + '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' +
      '<p:spTree>' + grpPr() + shapes + '</p:spTree></p:cSld></p:sld>';
  }
  function notesXml(s, deck) {
    var text = deck.withNotes ? (s.notes || '') : '';
    if (s.sourcePage > 0) text += (text ? '\n' : '') + '來源：原 PDF 第 ' + s.sourcePage + ' 頁';
    var paras = String(text || '').split('\n').filter(Boolean)
      .map(function (t) { return para(t, 1400, false, '000000'); }).join('') ||
      para('', 1400, false, '000000');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld><p:spTree>' + grpPr() +
      '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="685800" y="3657600"/><a:ext cx="5486400" cy="3657600"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
      '<p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>' + paras + '</p:txBody></p:sp>' +
      '</p:spTree></p:cSld></p:notes>';
  }

  var api = { TYPES: TYPES, STYLES: STYLES, clampPages: clampPages,
    buildOutlineMessages: buildOutlineMessages, parseOutlineReply: parseOutlineReply,
    normalizeSlides: normalizeSlides, fallbackOutline: fallbackOutline, buildPptx: buildPptx };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.AiPresentationCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
