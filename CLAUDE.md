# Songuess — 婚禮猜歌詞遊戲

## 專案概述
婚禮互動猜歌詞遊戲，支援 200 人同時連線。主持人透過投影幕控制遊戲，來賓用手機掃 QR Code 加入填答。

## 技術架構
- **Runtime**: Node.js（無框架）
- **WebSocket**: `ws` 套件（唯一 npm 依賴）
- **前端**: 純 HTML/CSS/JS，無建構工具
- **QR Code**: CDN 載入 qrcode.js（client-side）
- **YouTube**: IFrame API 控制播放/暫停
- **狀態管理**: Server 端 in-memory（無資料庫）
- **歌曲儲存**: Client 端 localStorage

## 檔案結構
```
server.js       — Node.js HTTP + WebSocket 伺服器
host.html/js    — 主持人介面（設定、校準、遊戲控制、排行榜）
player.html/js  — 來賓手機介面（加入、填答、結果）
index.html      — 單機版（原始版本，保留）
app.js          — 單機版邏輯
songs.js        — 預設範例歌曲
style.css       — 共用樣式（婚禮粉色主題）
```

## 核心流程
1. `host.html` 設定歌曲 → 校準時間戳 → 開始多人遊戲
2. 大廳顯示 QR Code → 來賓掃碼加入 `player.html`
3. 影片播放 → 到填空行前 0.5 秒自動暫停 → 來賓填答
4. 主持人揭曉 → Server 計分（含速度加分）→ 排行榜
5. 繼續播放到下一個填空 → 循環至歌曲結束 → 下一首

## 啟動方式
```bash
npm install
node server.js   # http://localhost:3000
```

## 開發注意事項
- WebSocket 訊息格式：`{ type: "xxx:yyy", ...payload }`
- Host 訊息前綴 `host:`，Player 前綴 `player:`，Server 回應前綴 `s:`
- 計分在 server 端執行（防作弊），答案不傳給 player
- 校準模式需要 YouTube IFrame API（`getCurrentTime()`）
- 遊戲播放模式用 `setInterval(100ms)` 輪詢時間來觸發暫停
- 斷線重連透過 `sessionStorage` 存 `playerId`
