/* #444 發版簽章與來源證明守門測試（靜態檢查 workflow / README / SignPath 設定）
   重點不是有寫，而是權限邊界不能退化：
   - id-token / attestations 寫入權限只能在 push main 的 attest job，PR job 不可有
   - SignPath 未設定不啟用、設定不齊擋發版、簽完驗證才打包
   - Release 必須附 attestation bundle，digest 對不上不附錯 bundle
   - README 不宣稱目前已簽章 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const wf = read('.github/workflows/windows-ci.yml');
const readme = read('README.md');
const signing = read('docs/SIGNING.md');
const artifactCfg = read('.github/signpath/artifact-configuration.xml');
const pkg = JSON.parse(read('package.json'));

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log('  ok -', name); }
  else { fail++; console.log('  FAIL -', name); }
}

// 切出各 job 區塊（兩格縮排的 job 名）
function jobBlock(name) {
  const lines = wf.split('\n');
  const start = lines.findIndex((l) => l === `  ${name}:`);
  if (start < 0) return '';
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^  [a-z][a-z0-9-]*:$/.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join('\n');
}
const tests = jobBlock('tests');
const tauri = jobBlock('tauri');
const attest = jobBlock('attest');
const release = jobBlock('release');

console.log('== 權限邊界 ==');
check('attest job 存在且只在 push main', attest.includes("if: github.event_name == 'push' && github.ref == 'refs/heads/main'"));
check('attest job 有 id-token/attestations/artifact-metadata 寫入', ['id-token: write', 'attestations: write', 'artifact-metadata: write'].every((s) => attest.includes(s)));
check('tests/tauri job 沒有 id-token 權限', !tests.includes('id-token') && !tauri.includes('id-token'));
check('tests/tauri job 沒有 attestations 權限', !tests.includes('attestations:') && !tauri.includes('attestations:'));
check('release job 只有 contents write', release.includes('contents: write') && !release.includes('id-token'));
check('頂層權限維持 contents read', /^permissions:\n  contents: read$/m.test(wf));
check('所有 checkout 都不保存憑證', (wf.match(/actions\/checkout@v4/g) || []).length === (wf.match(/persist-credentials: false/g) || []).length);
check('沒有 pull_request_target / workflow_run', !wf.includes('pull_request_target') && !wf.includes('workflow_run'));

console.log('== 來源證明 ==');
check('attest action 釘 commit SHA', /actions\/attest@[0-9a-f]{40}/.test(attest));
check('證明主體是 ZIP 與 sha256', attest.includes('dist-ci/*.zip') && attest.includes('dist-ci/*.zip.sha256'));
check('bundle 存成 .sigstore.json 並上傳', attest.includes('.sigstore.json') && attest.includes('upload-artifact'));
check('release 需要 attest 完成', release.includes('needs: [tests, tauri, attest]'));
check('release 附 bundle 檔', release.includes('bundle="$zip.sigstore.json"') && release.includes('test -f "$bundle"'));
check('同版號 ZIP digest 不同就擋', release.includes('different digest') && release.includes('existing_digest'));

console.log('== SignPath 簽章（未啟用不靜默） ==');
check('SignPath action 釘 commit SHA', /signpath\/github-action-submit-signing-request@[0-9a-f]{40}/.test(tauri));
check('簽章只在 push main 且四個 variables 齊全', (tauri.match(/vars\.SIGNPATH_ORGANIZATION_ID != ''/g) || []).length >= 3);
check('variables 設定不齊擋發版', tauri.includes('must be all set or all empty'));
check('API token 只從 secret 讀', tauri.includes('api-token: ${{ secrets.SIGNPATH_API_TOKEN }}'));
check('等人工核准完成才繼續', tauri.includes('wait-for-completion: true'));
check('簽完驗 Authenticode 與發行者才打包', tauri.includes('Get-AuthenticodeSignature') && tauri.includes('SignPath Foundation')
  && tauri.indexOf('Verify signed exe') < tauri.indexOf('Package ZIP'));
check('只上傳本專案 exe 給 SignPath', tauri.includes('path: src-tauri/target/release/PWD-Editor.exe'));
check('artifact 設定只簽 PWD-Editor.exe 且限制產品名/版本',
  artifactCfg.includes('<include path="PWD-Editor.exe" />')
  && artifactCfg.includes('product-name="PWD-Editor"')
  && artifactCfg.includes('product-version="${version}"')
  && (artifactCfg.match(/<include /g) || []).length === 1);

console.log('== 誠實標示 ==');
check('README 有 Code signing policy 與指定句', readme.includes('## Code signing policy')
  && readme.includes('Free code signing provided by') && readme.includes('certificate by'));
check('README 明說目前尚未簽章', readme.includes('目前執行檔尚未簽章'));
check('README 有來源證明驗證指令', readme.includes('gh attestation verify'));
check('README 區分來源證明不等於簽章', readme.includes('來源證明不等於 Windows 執行檔簽章'));
check('SIGNING.md 寫明免費但需申請與 MFA', signing.includes('免費') && signing.includes('MFA') && signing.includes('不保證通過'));
check('本測試掛進 npm test', pkg.scripts.test.includes('release-signing-444-test.js'));

console.log(`\nrelease-signing-444: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
