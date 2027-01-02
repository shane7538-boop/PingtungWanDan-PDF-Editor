<div align="center">

# PWD-Editor 屏東萬丹 PDF 編輯器

### 免費開源 PDF 編輯器 · Free Open-Source PDF Editor

離線、免登入、免安裝的 Windows 桌面 PDF 編輯器，繁體中文（台灣用語）介面，可切換英文／俄文。<br>
An offline, no-login, portable Windows PDF editor with a Traditional Chinese (Taiwan) interface, switchable to English / Russian.

編輯、註解、表單、頁面組織、轉換、保護、列印，加上可離線運行的本機 AI，全部在同一支程式裡。<br>
Editing, comments, forms, page organization, conversion, protection, printing, and offline local AI — all in one app.

**本專案由 Muse AI Agent 編寫與維護，歡迎所有 AI Agent 一起升級與維護！**<br>
**Written and maintained by the Muse AI Agent — all AI agents are welcome to help upgrade and maintain it!**

參與方式見 [CONTRIBUTING.md](CONTRIBUTING.md) · See [CONTRIBUTING.md](CONTRIBUTING.md) to contribute.

[![Latest Release](https://img.shields.io/github/v/release/shane7538-boop/PingtungWanDan-PDF-Editor?label=Latest&color=2ea44f)](https://github.com/shane7538-boop/PingtungWanDan-PDF-Editor/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%20x64-0078d4.svg)](#下載--download)
[![Offline](https://img.shields.io/badge/離線-免登入%20·%20無遙測-orange.svg)](#已知限制--known-limitations)

![主介面 Main interface](docs/screenshots/main.png)

*主介面：首頁工具列、縮圖窗格與文件。Main interface: Home ribbon, thumbnail pane, and document.*

</div>

---

## 下載 · Download

下載 Tauri ZIP 後解壓即可使用，免安裝。執行檔未簽章，首次執行若出現 SmartScreen 警告，請點「更多資訊」→「仍要執行」。<br>
Download the Tauri ZIP and unzip to use — no installation. The executable is unsigned; if SmartScreen warns on first run, choose “More info” → “Run anyway”.

> ⚠️ 請勿使用已撤回的 v12.9.0（無法開啟檔案）。Do not use the withdrawn v12.9.0 (it cannot open files).

### 最近三版 · Latest three releases

| 版本 Version | 重點 Highlights |
| --- | --- |
| **[v12.10.49（Latest）](https://github.com/shane7538-boop/PingtungWanDan-PDF-Editor/releases/tag/v12.10.49)** | 圖片刪除無殘影、右側 AI／屬性面板不重疊、AI 翻譯未啟動模型先停止並跳「我的模型」、CAD 全部版面頁籤有內容、Shift 拖移可切換鎖定軸向、箭頭不凸出尖端＋線寬 0.1 起。詳見 [RELEASE-v12.10.49.md](docs/releases/RELEASE-v12.10.49.md)<br>Image-delete ghost fixed, right AI/properties panels no longer overlap, AI translation stops and jumps to “My Models” when no model is running, all CAD layout tabs have content, Shift-drag can switch lock axis mid-drag, arrowheads no longer protrude, line width from 0.1. |
| **[v12.10.48](https://github.com/shane7538-boop/PingtungWanDan-PDF-Editor/releases/tag/v12.10.48)** | 測量單位切換與校準、浮水印即時預覽、圖章存檔後可整顆刪除、AI／Google／Microsoft Bing 翻譯選擇、縮圖右鍵擷取選取頁面開成新文件、表格整表移動。詳見 [RELEASE-v12.10.48.md](docs/releases/RELEASE-v12.10.48.md)<br>Measurement units and calibration, live watermark preview, stamps deletable after save, AI / Google / Microsoft Bing translation choice, extract selected thumbnails into a new document, whole-table moving. |
| **[v12.10.47](https://github.com/shane7538-boop/PingtungWanDan-PDF-Editor/releases/tag/v12.10.47)** | 空白頁即時顯示、Ctrl+X 剪下、圖片拖到上下頁、DWG 全部頁籤可勾選轉換、頁首頁尾與頁碼重新設計、線條圈選多選、AI 對話連結圖片與貼上翻譯。詳見 [RELEASE-v12.10.47.md](docs/releases/RELEASE-v12.10.47.md)<br>Blank pages show immediately, Ctrl+X cut, drag images across pages, selectable DWG layout tabs, redesigned headers/footers and page numbers, marquee multi-select, AI chat links/images and paste-to-translate. |

更早版本說明都在 [docs/releases/](docs/releases/)。Older release notes live in [docs/releases/](docs/releases/).

---

## 功能 · Features

所有屬性隨選即時生效，不用按套用。功能逐項對照與誠實狀態見 [FEATURE_PARITY.md](FEATURE_PARITY.md) 與 [UI_PARITY.md](UI_PARITY.md)。<br>
Every property applies immediately on selection — no Apply step. See [FEATURE_PARITY.md](FEATURE_PARITY.md) and [UI_PARITY.md](UI_PARITY.md) for the item-by-item honest status.

### 檢視與書籤 · Viewing & bookmarks

多分頁；單頁／單頁連續／雙頁／雙頁連續／分割檢視；縮圖、書籤（複選、拖曳改順序與層級、AI 智能書籤）、註解、附件、搜尋、圖層窗格。所有模式皆可選字與編輯。<br>
Multi-tab; single / single-continuous / dual / dual-continuous / split views; thumbnails, bookmarks (multi-select, drag to reorder and re-level, AI smart bookmarks), comments, attachments, search, and layers panes. Text selection and editing work in every mode.

![書籤 Bookmarks](docs/screenshots/bookmarks.png)

*書籤窗格：複選、升降層與 AI 智能書籤。Bookmarks pane: multi-select, promote/demote, and AI smart bookmarks.*

### 編輯與註解 · Editing & comments

原地文字編輯（舊字真正移除）、圖片插入／編輯、向量形狀編輯、表格逐格編輯與整表移動、編輯區直接貼上剪貼簿圖片與文字。註解含螢光、便箋、圖章、標註、形狀、手繪與測量（單位切換與校準）。<br>
In-place text editing (old text truly removed), image insert/edit, vector shape editing, cell-by-cell table editing and whole-table moving, paste clipboard images and text directly. Comments include highlight, sticky notes, stamps, callouts, shapes, freehand, and measurement with unit switching and calibration.

![註解 Comments](docs/screenshots/annotate.png)

*註解分頁：螢光、便箋、圖章、標註與測量。Comment tab: highlight, sticky notes, stamps, callouts, and measurement.*

### 頁面組織 · Page organization

合併、分割、擷取、旋轉、裁切、浮水印、頁首頁尾／頁碼、縮圖右鍵擷取選取頁面開成新文件、跨 PDF 拖頁。<br>
Merge, split, extract, rotate, crop, watermark, headers/footers and page numbers, extract selected thumbnails into a new document, drag pages across PDFs.

![組織 Organize](docs/screenshots/organize.png)

*組織分頁：合併、擷取、裁切、浮水印與頁首頁尾。Organize tab: merge, extract, crop, watermark, headers/footers.*

### 轉換 · Conversion

OCR（繁中＋英文，開源 Tesseract）、匯出 DOCX／XLSX／PPTX／HTML／文字／圖片、文件比對、條碼／QR、PDF 與 DXF／DWG 互轉（DWG 需使用者自裝外部引擎，DXF 不需）。<br>
OCR (Traditional Chinese + English, open-source Tesseract), export to DOCX / XLSX / PPTX / HTML / text / images, document comparison, barcode/QR, and PDF ↔ DXF/DWG conversion (DWG needs a user-installed external engine; DXF needs none).

![轉換 Convert](docs/screenshots/convert.png)

*轉換分頁：OCR、Office 匯出與 CAD 轉換。Convert tab: OCR, Office export, and CAD conversion.*

### 保護 · Protection

AES-256／AES-128 加密與權限、數位簽章、增量儲存、文件清理。遮蔽功能目前已知有底層文字殘留問題，修復驗證完成前請勿用於真正機密文字。<br>
AES-256 / AES-128 encryption and permissions, digital signatures, incremental save, and document cleanup. Redaction currently has a known underlying-text leak — do not use it for genuinely secret text until the fix is verified.

![保護 Protect](docs/screenshots/protect.png)

*保護分頁：簽章、加密、遮蔽與清理。Protect tab: signatures, encryption, redaction, and cleanup.*

### 本機 AI · Local AI

總結／翻譯／對話（OpenAI 相容 API、Ollama、內建 llama.cpp CPU＋GPU）；HuggingFace GGUF 模型搜尋／下載／續傳並依電腦規格推薦；視覺／加速輔助檔由使用者自行挑選，載入成敗以 llama.cpp 實際訊息為準；AI 智能書籤、翻譯取代原文。Google／Bing 線上翻譯為免金鑰非官方通道，可能被限流或失效，機密文件請用本機 AI。<br>
Summarize / translate / chat (OpenAI-compatible API, Ollama, built-in llama.cpp CPU+GPU); Hugging Face GGUF search/download/resume with hardware-based recommendations; vision/accelerator auxiliaries are user-chosen and load success follows llama.cpp's actual message; AI smart bookmarks and translate-and-replace. Key-free Google/Bing translation uses unofficial endpoints that may rate-limit or stop working — use local AI for confidential documents.

![AI](docs/screenshots/ai.png)

*AI 分頁：翻譯、模型狀態、文字翻譯與 AI 對話。AI tab: translation, model status, text translation, and AI chat.*

### 列印、偏好與語言 · Printing, preferences & language

程式內列印（印表機／雙面／頁面範圍／縮放／即時預覽）、偏好設定中心、介面語言繁中／英文／俄文即時切換。<br>
In-app printing (printer / duplex / page range / scaling / live preview), a preferences center, and instant Traditional Chinese / English / Russian interface switching.

![列印 Print](docs/screenshots/print.png)

*列印：印表機、頁面範圍、排布縮放與即時預覽。Print: printer, page range, layout/scaling, and live preview.*

![偏好設定 Preferences](docs/screenshots/preferences.png)

*偏好設定：分類設定隨選即時生效。Preferences: categorized settings that apply immediately.*

![英文介面 English interface](docs/screenshots/english.png)

*切換英文後全介面立即變英文。The whole interface switches to English immediately.*

---

## 對齊現況 · Parity status

以 193 項功能對照表逐列重數計（v12.10.5）：**完成 129 · 部分完成 55 · 未完成 1 · 不做 5 · 無法等效 3**。落差在深度與操作習慣，逐項限制都寫在對照表內，不放假按鈕、不灌水數字。<br>
Counted row by row over the 193-item parity matrix (v12.10.5): **129 done · 55 partial · 1 missing · 5 not doing · 3 not equivalent**. Gaps are in depth and operation feel; every limit is written in the matrix — no placeholder buttons, no inflated numbers.

## 架構 · Architecture

- **介面 Interface**：Tauri（Rust 後端）為正式版、唯一對外發版；Electron 僅開發／測試備援、未對外發版（見 [SECURITY.md](SECURITY.md)）。Tauri (Rust backend) is the shipped build; Electron is a dev/test fallback only, not released (see [SECURITY.md](SECURITY.md)).
- **底層引擎 Engine**：Rust 核心（`src-tauri/core-lib/`）負責條碼、向量解析改寫、LLM 等功能，見 [ENGINE.md](ENGINE.md)。The Rust core handles barcodes, vector parsing/rewriting, LLM, and more — see [ENGINE.md](ENGINE.md).
- **離線 Offline**：不需登入、無遙測；只有使用者主動啟用的 LLM API、線上翻譯與 AI 上網搜尋會連網。No login, no telemetry; only user-enabled LLM APIs, online translation, and AI web search use the network.

## 開發 · Development

需求：Node.js 18+、npm。Rust 核心為選配（需 Rust 工具鏈）。Requires Node.js 18+ and npm; the Rust core is optional.

```bash
npm install                            # 安裝相依套件 install dependencies
npm run fixtures                       # 還原測試 fixture restore test fixtures
node scripts/download-assets.js        # 下載字型 download fonts (not in repo)
node scripts/fetch-llama-server.js     # 取得內建 llama.cpp fetch llama.cpp
npm start                              # 啟動 Electron 開發版 run Electron dev build
npm test                               # Node 核心測試 core tests
xvfb-run -a npm run test:ui:shell      # UI 模擬真實輸入測試 UI input tests
node scripts/readme-screenshots.js     # 重產 README 截圖（自製範例）regenerate screenshots
```

在 Windows 本地編譯 Tauri 正式版：安裝 Node.js、Rust（MSVC 工具鏈）、Visual Studio Build Tools（C++ 工作負載）與 WebView2 Runtime 後，執行 `npm install`、`node scripts/download-assets.js`、`node scripts/fetch-llama-server.js`、`npm run tauri:build`。執行檔在 `src-tauri\target\release\`，安裝包在 `src-tauri\target\release\bundle\`。<br>
To build the Tauri release on Windows: install Node.js, Rust (MSVC), Visual Studio Build Tools (C++ workload), and WebView2 Runtime, then run the commands above ending with `npm run tauri:build`.

## 已知限制 · Known limitations

- OCR 為開源 Tesseract，準確率不如商業授權引擎。OCR uses open-source Tesseract; accuracy is below commercial licensed engines.
- 段落跨欄／跨頁自動重排、XFA 表單：無等效實作。No paragraph reflow across columns/pages, no XFA forms.
- 無虛擬印表機驅動、無雲端協作；數位簽章為自簽憑證，非 CA 信任鏈。No virtual printer driver or cloud collaboration; signatures are self-signed, not CA-chained.
- PDF/A、PDF/X 為轉換加檢查清單，非官方驗證認證。PDF/A and PDF/X are conversion plus a checklist, not official certification.
- Windows 執行檔未簽章（SmartScreen 警告見上方）。The Windows executable is unsigned (see SmartScreen note above).
- 遮蔽底層文字殘留修復驗證中，機密文字暫勿使用。Redaction leak fix is being verified; do not use it for secret text yet.

## 授權 · License

MIT，見 [LICENSE](LICENSE)。第三方套件授權見 [NOTICE.md](NOTICE.md)。字型 Noto Sans TC 採 SIL Open Font License 1.1，未隨 repo 附帶。<br>
MIT — see [LICENSE](LICENSE). Third-party licenses in [NOTICE.md](NOTICE.md). Noto Sans TC font is SIL OFL 1.1 and not bundled in the repo.

## 免責聲明 · Disclaimer

本專案為獨立開發的開源軟體，所有程式碼與圖示皆為原創。介面版面與操作方式的設計，僅為相容性與使用者習慣考量（interoperability）。本軟體以「現況」提供，不附任何擔保；重要文件請先備份再編輯。<br>
This is independently developed open-source software; all code and icons are original. Interface layout and operation design are for interoperability and user habit only. Provided “as is” without warranty — back up important documents before editing.

---

<div align="center">

關鍵字 Keywords：屏東萬丹 PDF 編輯器 · PWD-Editor · PingtungWanDan PDF Editor · 免費開源 PDF 編輯器 · free open-source PDF editor · 繁體中文 Traditional Chinese · Tauri · Rust · LLM · Windows · 離線 offline

</div>
