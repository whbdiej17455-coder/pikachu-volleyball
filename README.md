# 東和下樓梯

1～10 人即時連線網頁遊戲，玩法源自經典「小朋友下樓梯 / NS-SHAFT」類型的左右移動下墜玩法。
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
npm test   # engine（36）+ online + browser，headless Chromium）
node test/mapgen.stress.js 10000 100   # 地圖可通行壓力測試（10,000 Seed）
```

## 結構

- `shared/config.js` — 全部物理/生命/難度參數集中設定
- `shared/engine.js` — 固定 60Hz 確定性引擎（單機與伺服器共用）
- `shared/sprites.js` — 14x17 像素角色逐影格定義（11 種動作、經典 10 配色（1P黃2P綠））+ 大頭造型動作對應表
- `public/assets/chars/` — 14 款大頭小身體造型 sprite（各 9 姿勢；師哥/東和像素已移除不可選）
- `server.js` — 靜態檔案 + 入口密碼 + WebSocket 房間 + 伺服器權威模擬（60Hz 模擬、30Hz 快照）
- `public/` — 大廳（選人物經典+14自訂共15款、三難度與特殊平台開關、房間 4 碼數字密碼）/房間準備（選人物同步，1~10 人）/遊戲/動畫測試頁
- `test/` — 自動化測試；`screenshots/` — 實測截圖
- `DELIVERY.md` — 本輪交付報告（研究、授權、參數、完成/未完成、已知問題）

與師哥沙灘排球完全獨立：獨立目錄、獨立服務、獨立環境變數、獨立房間資料。
