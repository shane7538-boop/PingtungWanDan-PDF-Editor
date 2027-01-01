/* #479 Bing 翻譯＋Google/Bing 限流節流/退避重試/重試失敗段（Node） */
const assert = require('assert');
const Bing = require('../src/bing-translate.js');
const Core = require('../src/translate-replace-core.js');
const Secret = require('../src/secret-store.js');
let pass = 0;
const queue = []; function ok(name, fn) { queue.push([name, fn]); }

ok('Bing 語言代碼對照（繁/簡 script、偵測反查）', () => {
  assert.strictEqual(Bing.bingLangCode('zh-TW'), 'zh-Hant');
  assert.strictEqual(Bing.bingLangCode('zh-CN'), 'zh-Hans');
  assert.strictEqual(Bing.bingLangCode('en'), 'en');
  assert.strictEqual(Bing.bingLangCode('auto'), 'auto');
  assert.strictEqual(Bing.fromBingLangCode('zh-Hant'), 'zh-TW');
  assert.strictEqual(Bing.fromBingLangCode('zh-Hans'), 'zh-CN');
  assert.strictEqual(Bing.fromBingLangCode('ru'), 'ru');
});

ok('Bing 回應解析（網頁/Azure 同形）與驗證碼辨識', () => {
  const parsed = Bing.parseBingTranslate([{
    detectedLanguage: { language: 'en', score: 1 },
    translations: [{ text: '你好世界', to: 'zh-Hant' }]
  }]);
  assert.strictEqual(parsed.text, '你好世界');
  assert.strictEqual(parsed.detectedLang, 'en');
  assert.strictEqual(Bing.parseBingTranslate({ ShowCaptcha: true }), null);
  assert.strictEqual(Bing.bingCaptchaRequired({ ShowCaptcha: true }), true);
  assert.strictEqual(Bing.parseBingTranslate([]), null);
  assert.strictEqual(Bing.parseBingTranslate([{ translations: [] }]), null);
});

ok('Bing 網頁 session 解析（IG＋防濫用 token/key）', () => {
  const html = 'x IG:"ABC123" y params_AbusePreventionHelper = ' +
    '[1798729084549,"tok_abc",3600000]; z';
  const s = Bing.parseBingSession(html);
  assert.strictEqual(s.ig, 'ABC123');
  assert.strictEqual(s.key, '1798729084549');
  assert.strictEqual(s.token, 'tok_abc');
  assert.strictEqual(Bing.parseBingSession('<html></html>'), null);
});

ok('Bing 免金鑰網頁端點 mock（固定主機、auto-detect、cookie）', async () => {
  Bing.clearBingSessionCache();
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    if (url === 'https://www.bing.com/translator') {
      return { ok: true,
        headers: { getSetCookie: () => ['MUID=abc; path=/', '_SS=def; path=/'] },
        text: async () => 'IG:"IG1" params_AbusePreventionHelper = [111,"tok",3600000]' };
    }
    return { ok: true, json: async () => [{
      detectedLanguage: { language: 'en' },
      translations: [{ text: '你好世界', to: 'zh-Hant' }] }] };
  };
  const r = await Bing.translateBing('Hello world', 'auto', 'zh-TW',
    { fetchImpl, sleep: async () => {} });
  assert.strictEqual(r.text, '你好世界');
  assert.strictEqual(r.detectedLang, 'en');
  assert.strictEqual(r.backend, 'bing');
  assert.strictEqual(calls.length, 2);
  assert(calls[1].url.startsWith('https://www.bing.com/ttranslatev3?'));
  assert(calls[1].opts.body.includes('fromLang=auto-detect'));
  assert(calls[1].opts.body.includes('to=zh-Hant'));
  assert(calls[1].opts.headers.Cookie.includes('MUID=abc'));
  Bing.clearBingSessionCache();
});

ok('Bing 網頁端點 403 換 session 重試、仍失敗顯示狀態碼', async () => {
  Bing.clearBingSessionCache();
  let posts = 0;
  const fetchImpl = async (url) => {
    if (url === 'https://www.bing.com/translator')
      return { ok: true, headers: { getSetCookie: () => [] },
        text: async () =>
          'IG:"IG1" params_AbusePreventionHelper = [111,"tok",3600000]' };
    posts++;
    return { ok: false, status: 403 };
  };
  await assert.rejects(
    () => Bing.translateBing('Hello', 'en', 'zh-TW',
      { fetchImpl, sleep: async () => {} }),
    /回應 403.*非官方/);
  assert.strictEqual(posts, 2, '403 應換新 session 再試一次');
  Bing.clearBingSessionCache();
});

ok('Bing Azure 金鑰走官方 API（金鑰/region 標頭、from 省略=偵測）', async () => {
  let seen = null;
  const fetchImpl = async (url, opts) => {
    seen = { url, opts };
    return { ok: true, json: async () => [{
      detectedLanguage: { language: 'ja' },
      translations: [{ text: '你好', to: 'zh-Hant' }] }] };
  };
  const r = await Bing.translateBing('こんにちは', 'auto', 'zh-TW',
    { fetchImpl, apiKey: 'test-key', region: 'eastasia',
      sleep: async () => {} });
  assert.strictEqual(r.backend, 'bing-azure');
  assert(seen.url.startsWith(
    'https://api.cognitive.microsofttranslator.com/translate?'));
  assert(!seen.url.includes('&from='));
  assert.strictEqual(seen.opts.headers['Ocp-Apim-Subscription-Key'],
    'test-key');
  assert.strictEqual(seen.opts.headers['Ocp-Apim-Subscription-Region'],
    'eastasia');
  await assert.rejects(
    () => Bing.translateBing('hi', 'auto', 'auto', { fetchImpl }),
    /譯成語言/);
  await assert.rejects(
    () => Bing.translateBing('hi', 'en', 'zh-TW',
      { apiKey: 'bad', sleep: async () => {},
        fetchImpl: async () => ({ ok: false, status: 401 }) }),
    /回應 401.*金鑰或 region/);
});

ok('Azure 金鑰列入加密保存清單', () => {
  assert(Secret.SECRET_KEYS.includes('bingApiKey'));
  const disk = Secret.encryptStoreForDisk(
    { prefs: { bingApiKey: 'k1', theme: 'dark' } },
    (v) => Buffer.from(v).toString('base64'));
  assert(disk.prefs.bingApiKey.startsWith(Secret.PREFIX));
  assert.strictEqual(disk.prefs.theme, 'dark');
});

ok('可重試判斷：429/500/403/連線失敗重試，401 金鑰錯誤不重試', () => {
  assert(Core.isRetryableTranslateError(new Error('Google 翻譯回應 500（可能被限流）')));
  assert(Core.isRetryableTranslateError(new Error('Microsoft Bing 翻譯回應 429')));
  assert(Core.isRetryableTranslateError(new Error('Google 翻譯連線失敗（可能離線）')));
  assert(!Core.isRetryableTranslateError(
    new Error('Microsoft Bing 翻譯（Azure 官方）回應 401（金鑰或 region 可能不對）')));
  assert(!Core.isRetryableTranslateError(new Error('需選擇譯成語言')));
  assert.strictEqual(Core.translateErrorStatus(
    new Error('Google 翻譯回應 503')), 503);
});

ok('退避延遲指數成長＋上限', () => {
  const noJitter = () => 0;
  assert.strictEqual(Core.translateBackoffDelay(0, {}, noJitter), 1000);
  assert.strictEqual(Core.translateBackoffDelay(1, {}, noJitter), 2000);
  assert.strictEqual(Core.translateBackoffDelay(2, {}, noJitter), 4000);
  assert.strictEqual(Core.translateBackoffDelay(10, {}, noJitter), 15000);
});

ok('批次節流：逐段間隔、500 退避重試成功、成功/失敗計數', async () => {
  const sleeps = [];
  let calls = 0;
  const items = ['a', 'b', 'c'];
  const r = await Core.runThrottledTranslate(items, async (it) => {
    calls++;
    if (it === 'b' && calls === 2)
      throw new Error('Google 翻譯回應 500（可能被限流）');
    return '譯' + it;
  }, { sleep: async (ms) => { sleeps.push(ms); }, random: () => 0 });
  assert.strictEqual(r.okCount, 3);
  assert.strictEqual(r.failedCount, 0);
  assert.deepStrictEqual(r.results.map(x => x.text),
    ['譯a', '譯b', '譯c']);
  assert.strictEqual(r.results[1].attempts, 2);
  /* 間隔 350（b 前、c 前）＋退避 1000 */
  assert.deepStrictEqual(sleeps, [350, 1000, 350]);
});

ok('批次重試上限：一直 429 只試 1+3 次，失敗段保留原因', async () => {
  let calls = 0;
  const r = await Core.runThrottledTranslate(['x'], async () => {
    calls++;
    throw new Error('Google 翻譯回應 429（可能被限流）');
  }, { sleep: async () => {}, random: () => 0 });
  assert.strictEqual(calls, 4);
  assert.strictEqual(r.failedCount, 1);
  assert(r.results[0].error.includes('429'));
  assert.strictEqual(r.results[0].attempts, 4);
});

ok('重試失敗段邏輯：只重跑失敗段、成功段不重送', async () => {
  const sent = [];
  let failB = true;
  const translateOne = async (it) => {
    sent.push(it);
    if (it === 'b' && failB)
      throw new Error('Google 翻譯回應 500（可能被限流）');
    return '譯' + it;
  };
  const first = await Core.runThrottledTranslate(['a', 'b', 'c'],
    translateOne, { sleep: async () => {}, random: () => 0,
      maxRetries: 0 });
  assert.strictEqual(first.okCount, 2);
  assert.strictEqual(first.failedCount, 1);
  sent.length = 0;
  failB = false;
  const failedIdx = first.results
    .map((r, i) => (r.ok ? -1 : i)).filter(i => i >= 0);
  const retry = await Core.runThrottledTranslate(
    failedIdx.map(i => ['a', 'b', 'c'][i]), translateOne,
    { sleep: async () => {}, random: () => 0 });
  assert.deepStrictEqual(sent, ['b'], '只重送失敗段');
  assert.strictEqual(retry.okCount, 1);
});

ok('批次可取消：取消後未處理段 attempts=0 標 cancelled', async () => {
  let done = 0;
  const r = await Core.runThrottledTranslate(['a', 'b', 'c'],
    async (it) => { done++; return '譯' + it; },
    { sleep: async () => {}, isCancelled: () => done >= 1 });
  assert.strictEqual(r.cancelled, true);
  assert.strictEqual(r.okCount, 1);
  assert.strictEqual(r.results[1].attempts, 0);
  assert.strictEqual(r.results[1].error, 'cancelled');
  assert.strictEqual(r.results[2].attempts, 0);
});

ok('Azure 403 金鑰/region 錯誤不重試，網頁端點 403 仍重試', async () => {
  assert(!Core.isRetryableTranslateError(
    new Error('Microsoft Bing 翻譯（Azure 官方）回應 403（金鑰或 region 可能不對）')));
  assert(Core.isRetryableTranslateError(
    new Error('Microsoft Bing 翻譯回應 403（非官方網頁端點）')));
  /* 驗證碼錯誤訊息提到「填 Azure 金鑰」備援，不可誤判成
     Azure 官方金鑰錯誤而放棄重試 */
  const cap = new Error('Microsoft Bing 翻譯要求驗證碼（非官方網頁' +
    '端點被限流）；或填 Azure 金鑰走官方 API');
  cap.status = 403;
  assert(Core.isRetryableTranslateError(cap));
  let calls = 0;
  const r = await Core.runThrottledTranslate(['x'], async () => {
    calls++;
    throw new Error('Microsoft Bing 翻譯（Azure 官方）回應 403（金鑰或 region 可能不對）');
  }, { sleep: async () => {}, random: () => 0 });
  assert.strictEqual(calls, 1, 'Azure 403 只送一次，不空轉退避');
  assert.strictEqual(r.results[0].attempts, 1);
});

ok('退避含抖動仍不超過上限；取消不用等完退避', async () => {
  assert.strictEqual(
    Core.translateBackoffDelay(10, {}, () => 0.999), 15000);
  let cancelled = false;
  setTimeout(() => { cancelled = true; }, 100);
  const t0 = Date.now();
  const r = await Core.runThrottledTranslate(['a'], async () => {
    throw new Error('Google 翻譯回應 429（可能被限流）');
  }, { isCancelled: () => cancelled, baseDelayMs: 5000,
    random: () => 0 });
  assert(Date.now() - t0 < 2000, '取消後應很快停，不等 5 秒退避');
  assert.strictEqual(r.results[0].attempts, 1);
});

(async () => {
  for (const [name, fn] of queue) { await fn(); pass++;
    console.log('PASS ' + name); }
  console.log('\nbing-translate-479-test: ' + pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
