/* Microsoft Bing 翻譯（#479）：與 AI 模型、Google 並列的第三種方式。
   查證結論（2026-12-31）：
   - 官方 Microsoft Translator API 需 Azure 訂閱金鑰
     （Ocp-Apim-Subscription-Key，區域資源另需 region）；F0 免費層
     也要先建 Azure 資源。使用者填了金鑰就走官方端點
     api.cognitive.microsofttranslator.com。
   - 過去免金鑰的 Edge token 端點 edge.microsoft.com/translate/auth
     已回 404 失效，不使用。
   - 沒填金鑰時走 Bing 網頁翻譯端點 www.bing.com/ttranslatev3
     （非官方 API，可能限流、跳驗證碼或失效；開發環境機房 IP
     實測回 403，一般家用網路待實機驗證）。介面明示非官方與
     文字會送到 Microsoft，機密文件請改用本機 AI 模型。
   主機固定白名單，不接受任意 URL。Electron 主程序執行，Tauri 版
   對應 Rust core-lib llm::bing_translate，行為一致。 */
'use strict';

const { chunkForGoogle } = require('./google-translate.js');

const BING_PAGE_URL = 'https://www.bing.com/translator';
const BING_TRANSLATE_URL = 'https://www.bing.com/ttranslatev3';
const AZURE_TRANSLATE_URL =
  'https://api.cognitive.microsofttranslator.com/translate';
const BING_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
  'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 ' +
  'Safari/537.36 Edg/131.0.0.0';

/* 本程式語言代碼 → Microsoft 代碼（繁/簡用 script 代碼） */
function bingLangCode(code) {
  const c = String(code || 'auto').trim();
  if (!c || c === 'auto') return 'auto';
  if (c === 'zh-TW') return 'zh-Hant';
  if (c === 'zh-CN') return 'zh-Hans';
  return c;
}
/* Microsoft 偵測代碼 → 本程式代碼 */
function fromBingLangCode(code) {
  const c = String(code || 'auto').trim();
  if (c === 'zh-Hant' || c === 'zh-TW') return 'zh-TW';
  if (c === 'zh-Hans' || c === 'zh-CN') return 'zh-CN';
  return c || 'auto';
}

/* Bing 網頁版與 Azure 官方版回應同形：
   [{detectedLanguage:{language,score},translations:[{text,to}]}]
   跳驗證碼時回 {ShowCaptcha:true}；限流時可能回
   {statusCode:401,...}。回 {text,detectedLang}；格式不符回 null。 */
function parseBingTranslate(data) {
  if (!Array.isArray(data) || !data.length) return null;
  const first = data[0];
  if (!first || !Array.isArray(first.translations)) return null;
  const text = first.translations
    .map(t => (t && typeof t.text === 'string') ? t.text : '')
    .join('');
  if (!text) return null;
  const det = first.detectedLanguage &&
    typeof first.detectedLanguage.language === 'string'
    ? first.detectedLanguage.language : 'auto';
  return { text, detectedLang: fromBingLangCode(det) };
}
function bingCaptchaRequired(data) {
  return !!(data && !Array.isArray(data) && data.ShowCaptcha);
}

/* 從翻譯頁 HTML 取 IG 與防濫用 token/key（params_AbusePreventionHelper
   = [key, token, ttlMs]）。取不到回 null。 */
function parseBingSession(html) {
  const s = String(html || '');
  const ig = s.match(/IG:"([^"]+)"/);
  const abuse = s.match(
    /params_AbusePreventionHelper\s*=\s*\[(\d+),"([^"]+)",(\d+)\]/);
  if (!ig || !abuse) return null;
  return { ig: ig[1], key: abuse[1], token: abuse[2],
    ttlMs: Number(abuse[3]) || 3600000 };
}

function bingHttpError(status, viaAzure) {
  const err = new Error(viaAzure
    ? 'Microsoft Bing 翻譯（Azure 官方）回應 ' + status +
      (status === 401 || status === 403
        ? '（金鑰或 region 可能不對，請檢查後再試）'
        : '（可能被限流，稍後再試或改用 Google／AI 模型）')
    : 'Microsoft Bing 翻譯回應 ' + status +
      '（非官方網頁端點，可能被限流或擋下；稍後再試、改用 Google／AI 模型，' +
      '或填 Azure 金鑰走官方 API）');
  err.status = status;
  return err;
}

/* 網頁端點 session 快取（token 約 1 小時）；403/驗證碼時清掉重取。 */
let cachedSession = null;
function clearBingSessionCache() { cachedSession = null; }

async function fetchBingSession(doFetch) {
  if (cachedSession && cachedSession.expiresAt > Date.now())
    return cachedSession;
  let res;
  try {
    res = await doFetch(BING_PAGE_URL, {
      headers: { 'User-Agent': BING_UA },
      signal: AbortSignal.timeout(20000)
    });
  } catch (e) {
    throw new Error('Microsoft Bing 翻譯連線失敗（可能離線）：' +
      String((e && e.message) || e));
  }
  if (!res.ok) throw bingHttpError(res.status, false);
  const session = parseBingSession(await res.text());
  if (!session)
    throw new Error('Microsoft Bing 翻譯頁面格式已變更（取不到工作階段），' +
      '請改用 Google／AI 模型，或填 Azure 金鑰走官方 API');
  let cookie = '';
  try {
    const setCookies = res.headers &&
      typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie() : [];
    cookie = setCookies.map(c => String(c).split(';')[0]).join('; ');
  } catch (e) { /* 無 cookie 也照送，失敗會顯示狀態碼 */ }
  cachedSession = Object.assign({}, session, { cookie,
    expiresAt: Date.now() + Math.min(session.ttlMs, 50 * 60 * 1000) });
  return cachedSession;
}

async function translateChunkWeb(chunk, src, tgt, doFetch) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const session = await fetchBingSession(doFetch);
    const url = BING_TRANSLATE_URL + '?isVertical=1&&IG=' +
      encodeURIComponent(session.ig) + '&IID=translator.5023.1';
    let res;
    try {
      res = await doFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': BING_UA,
          'Referer': BING_PAGE_URL,
          ...(session.cookie ? { Cookie: session.cookie } : {})
        },
        body: 'fromLang=' + encodeURIComponent(src === 'auto'
            ? 'auto-detect' : src) +
          '&text=' + encodeURIComponent(chunk) +
          '&to=' + encodeURIComponent(tgt) +
          '&token=' + encodeURIComponent(session.token) +
          '&key=' + encodeURIComponent(session.key),
        signal: AbortSignal.timeout(20000)
      });
    } catch (e) {
      throw new Error('Microsoft Bing 翻譯連線失敗（可能離線）：' +
        String((e && e.message) || e));
    }
    if (!res.ok) {
      /* 403 可能是 token 失效：清快取換新 session 再試一次，
         仍失敗就把狀態碼照實拋出（批次層退避重試）。 */
      clearBingSessionCache();
      if (attempt === 0 && (res.status === 401 || res.status === 403))
        continue;
      throw bingHttpError(res.status, false);
    }
    const data = await res.json().catch(() => null);
    if (bingCaptchaRequired(data)) {
      clearBingSessionCache();
      if (attempt === 0) continue;
      const err = new Error('Microsoft Bing 翻譯要求驗證碼（非官方網頁端點' +
        '被限流）；稍後再試、改用 Google／AI 模型，或填 Azure 金鑰走官方 API');
      err.status = 403;
      throw err;
    }
    if (data && !Array.isArray(data) && data.statusCode)
      throw bingHttpError(Number(data.statusCode) || 500, false);
    const parsed = parseBingTranslate(data);
    if (!parsed)
      throw new Error('Microsoft Bing 翻譯回應格式異常，請改用 Google／AI 模型再試');
    return parsed;
  }
  throw bingHttpError(403, false);
}

async function translateChunkAzure(chunk, src, tgt, apiKey, region, doFetch) {
  const url = AZURE_TRANSLATE_URL + '?api-version=3.0&to=' +
    encodeURIComponent(tgt) +
    (src !== 'auto' ? '&from=' + encodeURIComponent(src) : '');
  let res;
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json;charset=UTF-8',
        'Ocp-Apim-Subscription-Key': apiKey,
        ...(region ? { 'Ocp-Apim-Subscription-Region': region } : {})
      },
      body: JSON.stringify([{ Text: chunk }]),
      signal: AbortSignal.timeout(20000)
    });
  } catch (e) {
    throw new Error('Microsoft Bing 翻譯（Azure 官方）連線失敗（可能離線）：' +
      String((e && e.message) || e));
  }
  if (!res.ok) throw bingHttpError(res.status, true);
  const parsed = parseBingTranslate(await res.json().catch(() => null));
  if (!parsed)
    throw new Error('Microsoft Bing 翻譯（Azure 官方）回應格式異常，請檢查金鑰與 region');
  return parsed;
}

/* opts: {fetchImpl, apiKey, region, sleep}。有金鑰走 Azure 官方，
   沒金鑰走 Bing 網頁端點（非官方）。切段 900 字（網頁端點上限
   約 1000 字），段與段之間隔 250ms 避免連續請求被限流。 */
async function translateBing(text, source, target, opts) {
  opts = opts || {};
  const doFetch = opts.fetchImpl || fetch;
  const sleep = opts.sleep ||
    ((ms) => new Promise(r => setTimeout(r, ms)));
  const src = bingLangCode(source);
  const tgt = bingLangCode(target);
  if (tgt === 'auto') throw new Error('Microsoft Bing 翻譯需選擇譯成語言');
  const chunks = chunkForGoogle(text, 900);
  if (!chunks.length) throw new Error('沒有可翻譯的文字');
  const apiKey = String(opts.apiKey || '').trim();
  const region = String(opts.region || '').trim();
  const out = [];
  let detectedLang = 'auto';
  for (let i = 0; i < chunks.length; i++) {
    if (i > 0) await sleep(250);
    const parsed = apiKey
      ? await translateChunkAzure(chunks[i], src, tgt, apiKey, region, doFetch)
      : await translateChunkWeb(chunks[i], src, tgt, doFetch);
    if (detectedLang === 'auto') detectedLang = parsed.detectedLang;
    out.push(parsed.text.trim());
  }
  return { text: out.join('\n\n'), detectedLang, chunks: chunks.length,
    backend: apiKey ? 'bing-azure' : 'bing' };
}

module.exports = { translateBing, parseBingTranslate, parseBingSession,
  bingLangCode, fromBingLangCode, bingCaptchaRequired,
  clearBingSessionCache };
