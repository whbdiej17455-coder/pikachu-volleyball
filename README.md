# 皮卡丘排球 V3 高還原測試版（clean-room）

私人遊玩測試版。依行為規格（`../research-spec.md`：數值、公式、流程）自行重寫，
**未複製** gorisanson 兩個 repo（無授權、UNLICENSED）或 1997 原作的任何程式、
sprite、音檔；畫面素材為程式繪製像素圖、音效與音樂為 WebAudio 合成。
不宣稱 100% 還原；與原版差異見 `../V3-報告.md`。

原作版權：© SACHI SOFT / SAWAYAKAN Programmers、© Satoshi Takenouchi (1997)。
角色相關權利屬其權利人。本專案僅供私人遊玩，請勿公開散布或商用。

## 執行

```bash
npm install
npm start          # http://localhost:3000
npm test           # 物理單元 + AI 20場 + 連線整合測試
```

## 架構

- `shared/engine.js` — 物理/AI 引擎，伺服器與瀏覽器共用同一份 JS；
  整數運算、固定 timestep（原版 25FPS 邏輯幀，高速 30FPS，累加器驅動，
  60/120/144Hz 螢幕一致）。
- `shared/render.js` — canvas 432×304 程式繪製（NEAREST 放大）。
- `server.js` — Node + `ws`。連線採**伺服器權威**：伺服器跑同一引擎、
  客戶端送輸入收 snapshot 並插值。選此而非 lockstep 的理由：台灣朋友
  連線穩定優先、單一權威永不 desync、斷線重連直接補 snapshot 保留局勢；
  代價是操作延遲約 1 個 RTT（台灣寬頻可接受，畫面以插值平滑）。
- `public/` — 大廳/選單/設定/觸控/音效合成。

## 模式

單人打電腦（AI 難度 簡單/普通=原版/困難/超級）、同機雙人、練習、
AI 對 AI 觀戰、回放（輸入序列＋種子）、好友房間（房碼/邀請連結/暱稱/
雙方準備/重賽同意/斷線重連保留局勢）、隨機快速配對、觀戰加入。

## 操作（原版預設，可自訂）

- 1P：D 左、G 右、R 跳、V 下、Z 殺球/飛撲、F 下+右
- 2P：方向鍵 + Enter 殺球/飛撲
- 手機：多點觸控按鈕（左右/下/跳/殺撲），可調大小與透明度，支援橫向全螢幕

## 設定

勝分 5/10/15/21（預設 15）、速度原版/高速、音樂/音效開關與音量、
AI 難度、選邊、自訂按鍵、觸控大小/透明度；存 localStorage。
