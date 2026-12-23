# ⚡ 皮卡丘打排球 連線版

開房間把連結傳給朋友，點進來就是 2P 直接開打。先到 15 分獲勝。
也有單人打電腦模式。手機可玩（觸控按鈕）。

## 國老大上傳步驟（GitHub → Railway）

1. 在 GitHub 建一個**新的** repo（例如 `pikachu-volleyball-online`），不要跟飲料網站混在一起。
2. 解壓 `pikachu-volleyball-online-root.zip`，把裡面全部檔案上傳到 repo **根目錄**
   （`server.js`、`package.json`、`public/` 資料夾、`test/`、`README.md`），Commit。
   - 不要上傳 zip 本身；`public/` 資料夾要保留路徑。
   - 不需要上傳 `node_modules`（zip 裡也沒有，Railway 會自己 `npm install`）。
3. Railway 建新專案 → Deploy from GitHub repo → 選這個 repo。
   - 啟動指令不用改，`package.json` 已寫好 `npm start`。
   - **環境變數：無**（PORT 由 Railway 自動提供，程式已讀 `process.env.PORT`）。
4. 部署完成後在 Railway 產生公開網域（Settings → Networking → Generate Domain），打開就是遊戲。

## 怎麼開房邀朋友

1. 打開遊戲網址，按「🏠 建立連線房間」，會產生 4 碼房號和邀請連結。
2. 按「複製連結」傳給朋友（LINE 就可以）。
3. 朋友點連結自動加入成為 2P（右邊），你左邊，馬上開打。
   也可以把房號告訴朋友，他在首頁輸入房號加入。
4. 對手斷線會跳提示；朋友用原連結重進即可（房號不變），或離開重開一房。

## 操作

每人只控自己那隻，兩邊按鍵一樣：

- 電腦：`←` `→` 移動、`↑` 跳躍、`Z` 或空白鍵擊球
- 手機：畫面下方觸控按鈕（左／右／跳／擊球）
- 空中按擊球＝跳殺（球加速往對方地面）；地面移動中按擊球（球不在身邊）＝飛撲救球
- 發球時按擊球發球（不按 4 秒後自動發）；得分方下一球發球
- 下方按鈕可暫停、重新開始／再來一局、離開房間

## 架構

- Node.js + `ws`（WebSocket），單一 `server.js`，無資料庫。
- 伺服器權威物理：球、角色、比分、落地判定都在伺服器 60Hz 模擬，
  客戶端只送按鍵、收狀態渲染（插值平滑），兩邊不會不同步。
- 房間存在記憶體，伺服器重啟房間會消失（重開一房即可）。

## 本機執行 / 測試

```bash
npm install
npm start          # http://localhost:3000
npm test           # 雙 WebSocket 客戶端實測
```

實測紀錄（2026-12-23，`test/ws-test.js`，17/17 通過）：
首頁與 app.js 載入、1P 開房、2P 房號加入、對手加入通知、房滿拒絕、
錯房號提示、雙方狀態廣播與一致性、角色依輸入移動、球落地比分變化、
暫停/恢復、對手斷線通知與回到等待、單人打電腦模式。

## 出處與版權

玩法致敬 1997 年 SACHI SOFT《対戦ぴかちゅ〜 ﾋﾞｰﾁﾊﾞﾚｰ編》，
以及 gorisanson 的線上重製版 https://github.com/gorisanson/pikachu-volleyball
（該 repo 無授權檔，本專案未複製其程式碼或素材，程式與繪圖皆原創重寫）。
皮卡丘為任天堂角色，僅供私人娛樂，請勿公開宣傳或收費。
