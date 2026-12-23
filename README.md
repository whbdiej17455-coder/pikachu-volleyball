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

## V3.1 個人非商業聲明與密碼存取

本專案僅供本人私人娛樂、程式研究及技術測試使用，並非商業營運專案。
僅供本人私人使用；不對外公開提供遊戲服務；不收取任何費用；不加入廣告或營利機制；
不公開散布修改後的原始碼及遊戲素材；不主張原始遊戲、角色及素材的著作權；
保留原作者署名及著作權聲明；透過密碼限制網站存取。

原作 © SACHI SOFT / SAWAYAKAN Programmers、© Satoshi Takenouchi (1997)；
網頁版研究致敬：gorisanson（github.com/gorisanson/pikachu-volleyball、
github.com/gorisanson/pikachu-volleyball-p2p-online）。
本聲明僅說明私人非商業使用目的，不代表已取得原作者或第三方權利人的正式授權。
本版程式、像素素材與音效皆自行重寫／繪製／合成，未複製原作或第三方 repo 之程式與素材。

### 設定網站密碼（必做）

密碼只從環境變數 `SITE_PASSWORD` 讀取，不寫死在程式、不在更新包內。
未設定時網站會鎖定並顯示設定提示，不會開放遊戲。

Railway 設定步驟：
1. 開 Railway 專案 → 點服務卡片 → `Variables` 分頁
2. 新增變數：名稱 `SITE_PASSWORD`，值填你自訂的密碼（自己記好，不要傳到公開地方）
3. 存檔後 Railway 會自動重新部署；之後開網站先輸入密碼，朋友輸入一次即可（cookie 記住 30 天；伺服器重啟後需重新輸入）

本機測試：`SITE_PASSWORD=你的密碼 npm start`

## V3.2 手機全螢幕修正（iOS Safari）
- iOS Safari 不支援元素 Fullscreen API 與方向鎖定，按「手機全螢幕」會自動切「偽全螢幕」滿版模式：隱藏標題/面板/聲明、畫面 100dvh 填滿置中（432:304）、鎖捲動、搖桿與跳躍/殺撲覆蓋、右上「✕ 退出全螢幕」。不再顯示「不支援瀏覽器」。
- 直向顯示「請將手機轉橫向」提示，轉橫向自動填滿。支援 Fullscreen API 的瀏覽器（Android Chrome 等）仍用真全螢幕＋橫向鎖定。
- PWA meta（apple-mobile-web-app-capable、viewport-fit=cover、theme-color）＋manifest：iPhone 用 Safari「分享 → 加入主畫面」，從主畫面圖示開啟即真全螢幕（無網址列），這是 iOS 唯一真全螢幕方式。
