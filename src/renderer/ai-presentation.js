/* AI 製作簡報介面層（wang 2026-12-26 核准設計圖）。
   AI 參考開啟的 PDF：選類型/頁數/風格 → AI 先產大綱 → 使用者改大綱
   （改標題/條列/備註、刪頁、上下移）→ 產生可編輯 pptx 存檔。
   純邏輯在 src/ai-presentation-core.js；無模型時退回書籤/文字大綱。 */
const B = window.AppBridge;
const Core = window.AiPresentationCore;
const $ = (s) => document.querySelector(s);
const esc = (s) => B.esc(s);
let busy = false;

function settingsHTML() {
  const name = B.activeDocName || '文件';
  return '<p class="hint">AI 參考開啟的 PDF，先產大綱給你改，再做成簡報（.pptx）。</p>' +
    '<div class="row"><label>參考文件</label><span>' + esc(name) +
    '（共 ' + B.pages.length + ' 頁）</span></div>' +
    '<div class="row"><label>簡報類型</label><select id="aipres-type">' +
    '<option value="teaching" selected>教學簡報</option>' +
    '<option value="intro">介紹簡報</option>' +
    '<option value="report">報告簡報</option></select></div>' +
    '<div class="row"><label>頁數</label>' +
    '<input id="aipres-pages" type="number" min="3" max="30" value="10"></div>' +
    '<div class="row"><label>風格</label><select id="aipres-style">' +
    '<option value="blue" selected>簡潔藍</option>' +
    '<option value="dark">深色科技</option>' +
    '<option value="green">清新綠</option>' +
    '<option value="orange">暖色橘</option></select></div>' +
    '<div class="row"><label><input id="aipres-notes" type="checkbox" checked> ' +
    '加上講者備註</label>' +
    '<label><input id="aipres-source" type="checkbox"> 每頁標來源頁碼</label></div>' +
    '<p class="hint">每頁只留重點條列，不整段複製。' +
    '使用目前啟動的本機模型，檔案不外傳；沒有模型時用書籤與文字先組大綱。</p>';
}

function outlineHTML(slides) {
  const rows = slides.map((s, i) =>
    '<div class="aipres-row" data-i="' + i + '">' +
    '<div class="row"><strong>' + (i + 1) + '.</strong>' +
    '<input type="text" class="aipres-title" value="' + B.escapeAttr(s.title) + '">' +
    '<button type="button" class="aipres-up">往上</button>' +
    '<button type="button" class="aipres-down">往下</button>' +
    '<label><input type="checkbox" class="aipres-del"> 刪掉這頁</label></div>' +
    '<textarea class="aipres-bullets" rows="3" placeholder="重點條列，一行一點">' +
    esc(s.bullets.join('\n')) + '</textarea>' +
    '<div class="row"><label>講者備註</label>' +
    '<input type="text" class="aipres-note" value="' + B.escapeAttr(s.notes || '') + '">' +
    '<label>來源頁 <input type="number" class="aipres-src" min="0" value="' +
    (s.sourcePage || 0) + '"></label></div></div>').join('');
  return '<p class="hint">大綱預覽：改標題、條列與備註，往上/往下改順序，' +
    '勾選刪掉不要的頁。確認後產生簡報並存成 .pptx。</p>' +
    '<div class="aipres-list">' + rows + '</div>';
}

function readOutline() {
  return [...document.querySelectorAll('.aipres-row')]
    .filter(r => !r.querySelector('.aipres-del').checked)
    .map(r => ({
      title: r.querySelector('.aipres-title').value,
      bullets: r.querySelector('.aipres-bullets').value.split('\n'),
      notes: r.querySelector('.aipres-note').value,
      sourcePage: Number(r.querySelector('.aipres-src').value) || 0
    }));
}
function bindMoveButtons() {
  document.querySelectorAll('.aipres-row').forEach(row => {
    row.querySelector('.aipres-up').addEventListener('click', () => {
      const prev = row.previousElementSibling;
      if (prev) row.parentNode.insertBefore(row, prev);
    });
    row.querySelector('.aipres-down').addEventListener('click', () => {
      const next = row.nextElementSibling;
      if (next) row.parentNode.insertBefore(next, row);
    });
  });
}

async function openAiPresentation() {
  if (busy) { B.status('AI 製作簡報進行中'); return; }
  if (!B.needDoc()) return;
  const ok = await B.showModal('AI 製作簡報', settingsHTML(), '先產生大綱');
  if (!ok) return;
  const type = $('#aipres-type').value;
  const slideCount = Core.clampPages($('#aipres-pages').value);
  const style = $('#aipres-style').value;
  const withNotes = $('#aipres-notes').checked;
  const showSource = $('#aipres-source').checked;

  busy = true;
  B.showProgress('AI 製作簡報');
  B.setProgress(0.1, '讀取文件文字中…');
  try {
    const info = await window.V10UI.pagesTextInfo(0, B.pages.length - 1,
      (m) => B.setProgress(0.2, m));
    let deck = null;
    const cfg = window.V10UI.llmConfig();
    const invalid = window.LlmCore.validateConfig(cfg);
    if (!invalid && info.text.trim()) {
      try {
        B.setProgress(0.4, 'AI 產生大綱中…');
        const reply = await window.V10UI.chatFn(cfg, Core.buildOutlineMessages({
          type, slideCount, docName: B.activeDocName, text: info.text }), {});
        deck = Core.parseOutlineReply(
          typeof reply === 'string' ? reply : (reply && reply.content) || '',
          { slideCount });
      } catch (e) { deck = null; }
    }
    if (!deck) {
      deck = Core.fallbackOutline({ type, slideCount, docName: B.activeDocName,
        pageTexts: info.pageTexts, bookmarks: B.extras.bookmarks || [] });
      B.status(invalid ? '尚未設定模型，先用書籤與文字組大綱'
        : 'AI 大綱不合格，先用書籤與文字組大綱');
    }
    B.hideProgress();
    const okOutline = await B.showModal('AI 簡報大綱預覽',
      outlineHTML(deck.slides), '產生簡報並存檔',
      { wide: true, resizable: { storageKey: 'aiPresentationSize',
          minW: 640, minH: 420, defaultW: 960, defaultH: 680 },
        onShow: bindMoveButtons });
    if (!okOutline) { B.status('已取消，未產生簡報'); return; }
    const slides = Core.normalizeSlides(readOutline(), { slideCount: 30 });
    if (!slides.length) { B.status('沒有保留任何頁，未產生簡報'); return; }
    const bytes = await Core.buildPptx(window.JSZip, {
      slides, style, withNotes, showSource,
      typeLabel: (Core.TYPES[type] || {}).label || '' });
    const base = String(B.activeDocName || '簡報').replace(/\.pdf$/i, '');
    const saved = await window.api.saveFile(bytes, base + '-簡報.pptx');
    B.status(saved ? '簡報已存檔：' + saved : '已取消存檔');
  } catch (e) {
    B.hideProgress();
    await B.showModal('AI 製作簡報失敗',
      '<p>' + esc((e && e.message) || String(e)) + '</p>');
  } finally {
    busy = false;
    B.hideProgress();
  }
}

Object.assign(B.actions, { aiPresentation: openAiPresentation });
window.AiPresentationUI = { openAiPresentation, get busy() { return busy; } };
