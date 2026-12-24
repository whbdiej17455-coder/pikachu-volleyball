# 東和下樓梯

1～6 人即時連線網頁遊戲，玩法源自經典「小朋友下樓梯 / NS-SHAFT」類型的左右移動下墜玩法。
**美術與程式均為 clean-room 自行重繪、重實作，非原版素材。私人非商業遊玩。**

## 本機啟動

```bash
npm install
SITE_PASSWORD=你自訂的密碼 npm start
# 開 http://localhost:3000 ，輸入入口密碼
```

未設定 `SITE_PASSWORD` 時網站會鎖站並顯示設定提示（比照師哥沙灘排球做法，密碼只放環境變數）。

## 測試

```bash
npm test   # engine（30）+ online（16）+ browser（15，headless Chromium）
```

## 結構

- `shared/config.js` — 全部物理/生命/難度參數集中設定
- `shared/engine.js` — 固定 60Hz 確定性引擎（單機與伺服器共用）
- `shared/sprites.js` — 14x17 像素角色逐影格定義（11 種動作、6 配色）+ 大頭造型動作對應表
- `public/assets/chars/` — 6 款大頭小身體造型 sprite（師哥/安全帽哥/刺青猴/驚嚇哥/香蕉狗/襯衫哥，各 9 姿勢）
- `server.js` — 靜態檔案 + 入口密碼 + WebSocket 房間 + 伺服器權威模擬（60Hz 模擬、20Hz 快照）
- `public/` — 大廳（選人物 7 款）/房間準備（選人物同步）/遊戲/動畫測試頁
- `test/` — 自動化測試；`screenshots/` — 實測截圖
- `DELIVERY.md` — 本輪交付報告（研究、授權、參數、完成/未完成、已知問題）

## 取代排球站部署（2026-12-24 使用者確認）

本包覆蓋師哥沙灘排球 repo 根目錄同名檔後，Railway 自動部署即變成東和下樓梯，
網址與 `SITE_PASSWORD` 環境變數不變（密碼不寫在程式裡）。

GitHub 網頁上傳覆蓋不會刪除排球舊檔，以下殘留檔不會被東和程式引用、無害，
日後想清理可在 GitHub 逐檔刪除（可選，不影響運作）：
`shared/netcode.js`、`shared/render.js`、`shared/sprite.js`、
`public/assets/factory-bg.webp`、`public/assets/og-cover.jpg`、
`test/ai-matches.js`、`test/four-player.test.js`、`test/latency.test.js`、
`test/touch.test.js`、`test/v40.test.js`（及 v41/v42 若曾上傳）。
`public/manifest.webmanifest` 已由本包東和版覆蓋。
排球程式備份保留在本機（V4.2 更新包與各版 app 備份），日後可還原。
