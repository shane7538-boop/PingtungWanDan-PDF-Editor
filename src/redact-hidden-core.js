/* 遮蔽隱藏通道核心（#124 補強）：秘密不只藏在黑框底下的文字
   運算子，還可能藏在字型名稱/嵌入字型資料、圖樣 Pattern、
   圖片像素與 metadata、註解、表單、OCR 隱形文字、PieceInfo、
   附件、文件 metadata/XMP、書籤、圖層名稱、連結、AcroForm、
   物件串流裡的孤兒物件。
   策略：收集「被遮蔽移除的原文」字串，匯出前掃描整份輸出
   文件的每個物件（字典文字＋解壓串流＋原始 bytes 的多種編碼
   變體）；能清的通道清掉，清不掉的（嵌入字型資料、仍在用
   的圖樣串流、圖片像素串流）fail-closed 拒絕匯出並明說通道，
   不可假裝乾淨。renderer 與 Node 共用純函式部分。 */
(function (global) {
  'use strict';

  /* 收集秘密字串：整串＋長 token（註解常是「秘密 ANNOT」，
     隱藏通道可能只藏秘密本體）。太短/太常見的詞不收，
     避免誤刪框外正常內容（如 PUBLIC、KEEP）。 */
  var COMMON = { public: 1, keep: 1, text: 1, page: 1, annot: 1,
    note: 1, value: 1, field: 1, secret: 0 };
  function collectSecrets(into, value) {
    if (value == null) return into;
    var s = String(value).trim();
    if (s.length >= 4) into[s] = true;
    s.split(/[^A-Za-z0-9_\-\u3400-\u9fff]+/).forEach(function (tok) {
      if (tok.length >= 6 && !COMMON[tok.toLowerCase()]) into[tok] = true;
      /* 連續中文長串：整串即秘密（無空白分詞） */
      if (/^[\u3400-\u9fff]{4,}$/.test(tok)) into[tok] = true;
    });
    return into;
  }
  function secretList(map) {
    return Object.keys(map || {}).filter(function (s) { return s.length >= 4; })
      .sort(function (a, b) { return b.length - a.length; });
  }

  /* 編碼變體：原文、UTF-16BE（PDF 字串常見）、UTF-16BE hex、
     原文 hex、URL 編碼。掃描時任一命中即視為殘留。 */
  function variants(secret) {
    var out = [secret];
    var u16 = '', hex = '', u16hex = '';
    for (var i = 0; i < secret.length; i++) {
      var c = secret.charCodeAt(i);
      u16 += String.fromCharCode((c >> 8) & 255, c & 255);
      u16hex += ('000' + c.toString(16)).slice(-4);
      if (c < 256) hex += ('0' + c.toString(16)).slice(-2);
    }
    out.push(u16, u16hex, u16hex.toUpperCase());
    if (hex.length === secret.length * 2) out.push(hex, hex.toUpperCase());
    try { out.push(encodeURIComponent(secret)); } catch (e) { /* */ }
    return out.filter(function (v, i2) { return v && out.indexOf(v) === i2; });
  }
  function textContainsSecret(text, secrets) {
    if (!text || !secrets || !secrets.length) return null;
    var t = String(text);
    for (var i = 0; i < secrets.length; i++) {
      var vs = variants(secrets[i]);
      for (var j = 0; j < vs.length; j++) {
        if (vs[j].length >= 4 && t.indexOf(vs[j]) >= 0) return secrets[i];
      }
    }
    return null;
  }
  function bytesToLatin1(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 8192) {
      s += String.fromCharCode.apply(null,
        bytes.subarray ? bytes.subarray(i, i + 8192) : bytes.slice(i, i + 8192));
    }
    return s;
  }
  function bytesContainSecret(bytes, secrets) {
    if (!bytes || !bytes.length) return null;
    return textContainsSecret(bytesToLatin1(bytes), secrets);
  }

  /* JPEG metadata 清除：移除 APP0-APP15 與 COM 段（EXIF/XMP/
     註解常藏字），保留量化/霍夫曼/SOF/SOS 與影像資料。
     不是合法 JPEG 回 null（呼叫端 fail-closed）。 */
  function stripJpegMetadata(bytes) {
    if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8)
      return null;
    var out = [0xff, 0xd8], i = 2, stripped = 0;
    while (i < bytes.length - 1) {
      if (bytes[i] !== 0xff) return null;
      var marker = bytes[i + 1];
      if (marker === 0xda) { /* SOS：其後全是影像資料，原樣保留 */
        for (var k = i; k < bytes.length; k++) out.push(bytes[k]);
        return { bytes: new Uint8Array(out), stripped: stripped };
      }
      if (marker === 0xd9) { out.push(0xff, 0xd9); break; }
      if (i + 4 > bytes.length) return null;
      var len = (bytes[i + 2] << 8) | bytes[i + 3];
      if (len < 2 || i + 2 + len > bytes.length) return null;
      var isMeta = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
      if (isMeta) stripped++;
      else for (var m = i; m < i + 2 + len; m++) out.push(bytes[m]);
      i += 2 + len;
    }
    return { bytes: new Uint8Array(out), stripped: stripped };
  }

  /* 舊遮蔽檔偵測：內容串流裡的黑色填滿矩形（舊版只畫黑框）。
     追蹤填色（g/rg/k，含 q/Q 還原）與 re 路徑，填滿運算子
     且填色近黑、尺寸像遮蔽框（寬>=20、高 6..200）才算候選。
     回傳 [{x,y,w,h}] PDF 座標。 */
  function detectBlackRects(content) {
    var toks = String(content || '').split(/\s+/).filter(Boolean);
    var rects = [], stack = [], fill = [1, 1, 1], pending = [], nums = [];
    var ctm = [1, 0, 0, 1, 0, 0], pathPts = [];
    function isBlack(c) { return c[0] < 0.05 && c[1] < 0.05 && c[2] < 0.05; }
    function mul(m, n) {
      return [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
        m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
        m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
    }
    function pt(x, y) {
      return [ctm[0] * x + ctm[2] * y + ctm[4],
        ctm[1] * x + ctm[3] * y + ctm[5]];
    }
    function bboxOf(pts) {
      var xs = pts.map(function (p) { return p[0]; });
      var ys = pts.map(function (p) { return p[1]; });
      return { x: Math.min.apply(null, xs), y: Math.min.apply(null, ys),
        w: Math.max.apply(null, xs) - Math.min.apply(null, xs),
        h: Math.max.apply(null, ys) - Math.min.apply(null, ys) };
    }
    toks.forEach(function (t) {
      var n = Number(t);
      if (/^-?\d+(\.\d+)?$/.test(t) && isFinite(n)) { nums.push(n); return; }
      switch (t) {
        case 'q': stack.push({ fill: fill.slice(), ctm: ctm.slice() }); break;
        case 'Q': {
          var saved = stack.pop();
          if (saved) { fill = saved.fill; ctm = saved.ctm; }
          break;
        }
        case 'cm': if (nums.length >= 6)
          ctm = mul(nums.slice(-6), ctm); break;
        case 'g': if (nums.length) fill = [nums[nums.length - 1],
          nums[nums.length - 1], nums[nums.length - 1]]; break;
        case 'rg': if (nums.length >= 3) fill = nums.slice(-3); break;
        case 'k': if (nums.length >= 4) {
          var cmyk = nums.slice(-4);
          fill = [1 - Math.min(1, cmyk[0] + cmyk[3]),
            1 - Math.min(1, cmyk[1] + cmyk[3]),
            1 - Math.min(1, cmyk[2] + cmyk[3])];
        } break;
        case 're': if (nums.length >= 4) {
          var r = nums.slice(-4);
          pending.push(bboxOf([pt(r[0], r[1]), pt(r[0] + r[2], r[1]),
            pt(r[0], r[1] + r[3]), pt(r[0] + r[2], r[1] + r[3])]));
        } break;
        case 'm': case 'l':
          if (nums.length >= 2)
            pathPts.push(pt(nums[nums.length - 2], nums[nums.length - 1]));
          break;
        case 'c':
          if (nums.length >= 6) {
            var c6 = nums.slice(-6);
            pathPts.push(pt(c6[0], c6[1]), pt(c6[2], c6[3]),
              pt(c6[4], c6[5]));
          }
          break;
        case 'f': case 'f*': case 'B': case 'B*': case 'b': case 'b*':
          if (pathPts.length >= 2) pending.push(bboxOf(pathPts));
          if (isBlack(fill)) pending.forEach(function (r) {
            if (r.w >= 20 && r.h >= 6 && r.h <= 400) rects.push(r);
          });
          pending = []; pathPts = [];
          break;
        case 'n': case 'S': case 's': pending = []; pathPts = []; break;
      }
      nums = [];
    });
    return rects.filter(function (r, i) {
      return !rects.slice(0, i).some(function (o) {
        return Math.abs(o.x - r.x) < 1 && Math.abs(o.y - r.y) < 1 &&
          Math.abs(o.w - r.w) < 1 && Math.abs(o.h - r.h) < 1;
      });
    });
  }

  var api = { collectSecrets: collectSecrets, secretList: secretList,
    variants: variants, textContainsSecret: textContainsSecret,
    bytesContainSecret: bytesContainSecret, bytesToLatin1: bytesToLatin1,
    stripJpegMetadata: stripJpegMetadata,
    detectBlackRects: detectBlackRects };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.RedactHiddenCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
