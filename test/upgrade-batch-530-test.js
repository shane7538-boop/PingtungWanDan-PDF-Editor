'use strict';
/* 下一批升級回歸（#530/#532/#533/#534）：node-forge 1.7.0、mammoth 1.13.1、
   llama.cpp b13865 常數一致。只用自產測試資料，不碰私人檔案。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const forge = require('node-forge');
const mammoth = require('mammoth');
const JSZip = require('jszip');
const ROOT = path.join(__dirname, '..');
let pass = 0;
const ok = (c, n) => { assert.ok(c, n); pass++; console.log('ok -', n); };

(async () => {
  ok(require('node-forge/package.json').version === '1.7.0', 'node-forge 1.7.0');
  ok(require('mammoth/package.json').version === '1.13.1', 'mammoth 1.13.1');

  // P12 自簽建立 + 解析往返、錯密碼拒絕
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey; cert.serialNumber = '01';
  cert.validity.notBefore = new Date();
  cert.validity.notAfter = new Date(Date.now() + 864e5);
  const attrs = [{ name: 'commonName', value: 'Test Signer' }];
  cert.setSubject(attrs); cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const der = forge.asn1.toDer(
    forge.pkcs12.toPkcs12Asn1(keys.privateKey, cert, 'test1234', { algorithm: '3des' })
  ).getBytes();
  ok(!!forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der), 'test1234'),
    'P12 建立+解析往返');
  assert.throws(() => forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der), 'wrong'));
  ok(true, 'P12 錯密碼拒絕');
  // 畸形憑證快速拒絕、不卡死
  for (const [name, buf] of [
    ['garbage', Buffer.from('not a p12 at all')],
    ['truncated', Buffer.from(der.slice(0, 50), 'binary')],
    ['huge-len', Buffer.from([0x30, 0x84, 0xff, 0xff, 0xff, 0xff, 1, 2, 3])]
  ]) {
    const t = Date.now();
    assert.throws(() =>
      forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(buf.toString('binary')), 'x'));
    ok(Date.now() - t < 5000, '畸形 P12 ' + name + ' 快速拒絕');
  }

  // docx 自產匯入、外部檔案不被讀、畸形快速拒絕
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:r><w:t>Hello Upgrade Test</w:t></w:r></w:p></w:body></w:document>');
  zip.file('word/_rels/document.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="file:///etc/passwd" TargetMode="External"/></Relationships>');
  const docx = await zip.generateAsync({ type: 'nodebuffer' });
  const res = await mammoth.convertToHtml({ buffer: docx });
  ok(res.value.includes('Hello Upgrade Test'), 'docx 匯入文字');
  ok(!res.value.includes('root:'), 'docx 外部檔案不被讀');
  for (const [name, buf] of [
    ['garbage', Buffer.from('nope')],
    ['empty-zip', await new JSZip().generateAsync({ type: 'nodebuffer' })]
  ]) {
    const t = Date.now();
    await assert.rejects(() => mammoth.convertToHtml({ buffer: buf }));
    ok(Date.now() - t < 5000, '畸形 docx ' + name + ' 快速拒絕');
  }

  // llama.cpp b13865 三處常數 + NOTICE 一致、disk prompt cache 未預設開啟
  const sha = 'de6308c8e95f087e4cd9189b1e26eb731738677f6e312f9fbd008eed10121305';
  for (const rel of ['scripts/fetch-llama-server.js', 'src/model-manager.js',
    'src-tauri/core-lib/src/models.rs', 'NOTICE.md',
    'vendor/llama.cpp/manifest.json']) {
    const s = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    ok(s.includes('b13865') && s.includes(sha) && !s.includes('b13642'),
      rel + ' b13865/雜湊一致');
  }
  const mm = fs.readFileSync(path.join(ROOT, 'src/model-manager.js'), 'utf8');
  const rs = fs.readFileSync(path.join(ROOT, 'src-tauri/core-lib/src/models.rs'), 'utf8');
  ok(!mm.includes("'--prompt-cache'") && !rs.includes('"--prompt-cache"'),
    'disk prompt cache 未預設開啟');

  console.log('upgrade-batch-530 test: ' + pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
