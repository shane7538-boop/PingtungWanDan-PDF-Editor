# 發版簽章與來源證明（#444）

兩件事分開看，不要混為一談：

| | 來源證明（provenance） | Windows 執行檔簽章（Authenticode） |
| --- | --- | --- |
| 證明什麼 | ZIP 是由本 repo 的 GitHub Actions、從哪個 commit 建出來的 | `PWD-Editor.exe` 的發行者，Windows / SmartScreen 認得 |
| 免費方案 | GitHub Artifact Attestations（公開 repo 免費，Sigstore） | SignPath Foundation（符合條件的開源專案免費，需申請審核） |
| 狀態 | workflow 已接好，合併後下一版 main 發版自動產生 | 申請準備中，**目前尚未簽章**；設定齊全前 workflow 不啟用簽章 |

## 來源證明怎麼驗

合併後的新版 Release 會有三個檔：ZIP、`.zip.sha256`、`.zip.sigstore.json`（證明 bundle）。

```powershell
gh attestation verify .\PWD-Editor-Windows-v<版本>-Tauri.zip -R shane7538-boop/PingtungWanDan-PDF-Editor
# 或用 Release 附的 bundle 離線驗：
gh attestation verify .\PWD-Editor-Windows-v<版本>-Tauri.zip -R shane7538-boop/PingtungWanDan-PDF-Editor --bundle .\PWD-Editor-Windows-v<版本>-Tauri.zip.sigstore.json
```

設計重點：

- 只有 push `main` 的獨立 `attest` job 有 `id-token` / `attestations` 寫入權限；PR 執行程式碼的 job 拿不到，避免外來 PR 冒用身分簽證明。
- 證明綁 ZIP 的 SHA-256 digest；同版號重跑若 Release 上已有不同 digest 的 ZIP，發版 job 直接失敗，要求升版號，不附對不上的 bundle。
- checkout 一律 `persist-credentials: false`，PR 程式碼讀不到 repo token。

## SignPath Foundation 申請與啟用清單

免費，但不是按一個按鈕就好。條件（signpath.org/terms）：OSI 授權、已公開發行、自動化建置、全體團隊在 GitHub 與 SignPath 都開 MFA、首頁 Code signing policy 與團隊角色、隱私說明、產品名稱/版本 metadata 強制檢查、每次發版人工核准。審核也看專案信譽，**不保證通過**。

啟用前要完成（需要 repo 擁有者本人操作，agent 不能代辦身分與 MFA）：

1. 全體協作者（`shane7538-boop`、`pcat8633-design`、`shane7538-spec`）在 GitHub 開啟 MFA/2FA。
2. 到 <https://signpath.org/apply> 申請 Foundation 免費方案，附 repo 與 Release 連結。
3. 通過後在 SignPath：啟用 Trusted Build System「GitHub.com」並連結專案、安裝 SignPath GitHub App 授權本 repo。
4. Artifact configuration 貼上 [`.github/signpath/artifact-configuration.xml`](../.github/signpath/artifact-configuration.xml)；先上傳一顆未簽 exe 樣本，比對 product-name / product-version metadata 格式（workflow 傳的是 package.json 版號，如 `12.10.44`；若 exe 是四段版號，先改 workflow 傳的參數，不要拿掉限制）。
5. Signing policy 設人工核准，核准人為 repo 擁有者；CI 使用者只給 submitter 權限。
6. GitHub repo 設定：secret `SIGNPATH_API_TOKEN`；variables `SIGNPATH_ORGANIZATION_ID`、`SIGNPATH_PROJECT_SLUG`、`SIGNPATH_SIGNING_POLICY_SLUG`、`SIGNPATH_ARTIFACT_CONFIGURATION_SLUG`。
7. 第一次啟用的 main 發版：workflow 會等人工核准（最多 90 分鐘），核准後先驗 Authenticode 狀態為 Valid、發行者含 SignPath Foundation、產品名稱/版本正確，才打包。之後在實機確認 SmartScreen 與檔案內容「數位簽章」分頁，再更新 README 的未簽章說明。

注意：

- 只簽本專案建置的 `PWD-Editor.exe`。ZIP 內的 llama.cpp 等上游執行檔不冒用本專案憑證簽（SignPath 條款禁止），維持上游原樣。
- 四個 `SIGNPATH_*` variables 只要設定不齊，main 發版直接失敗，不靜默發未簽版；全部未設定時維持現況（未簽章＋來源證明）。
- 憑證發行者顯示的是 SignPath Foundation，不是專案或個人名稱。
- 申請審核可能追問封裝元件授權（WebView2Loader 為系統元件、字型 OFL、llama.cpp 為上游開源）；如實說明，不要宣稱全部自製。
