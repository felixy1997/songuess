# Songuess — 聚會遊戲平台

## 專案概述
聚會互動遊戲平台，支援多種遊戲類型、多房間同時運行、200 人同時連線。主持人選擇遊戲 → 建立房間 → 來賓掃碼加入。

## 技術架構
- **Runtime**: Node.js（無框架）
- **WebSocket**: `ws` 套件（唯一 npm 依賴）
- **前端**: 純 HTML/CSS/JS，無建構工具，遊戲腳本動態載入
- **QR Code**: CDN 載入 qrcode.js（client-side）
- **YouTube**: IFrame API 控制播放/暫停（猜歌詞遊戲用）
- **狀態管理**: Server 端 in-memory，以房間為單位隔離
- **遊戲插件**: Server 端 `games/` 目錄，前端 `public/games/` 目錄

## 檔案結構
```
server.js               — 平台伺服器（HTTP + WS + 房間管理 + 訊息路由）
games/
  index.js              — 遊戲註冊表
  song-guess.js         — 猜歌詞遊戲插件（server 端邏輯）
  trivia.js             — 搶答問答遊戲插件（server 端邏輯）
public/
  platform.js           — 前端共用工具（escapeHtml, showScreen, renderLeaderboard, loadScripts）
  host.html/js          — 主持人平台介面（遊戲選擇、WS 連線、大廳、訊息路由）
  player.html/js        — 來賓平台介面（加入房間、WS 連線、訊息路由）
  style.css             — 共用樣式
  songs.js              — 範例歌曲
  games/song-guess/
    host.js             — 猜歌詞主持人介面（設定、校準、遊戲控制、排行榜）
    player.js           — 猜歌詞來賓介面（填答、結果）
  games/trivia/
    host.js             — 搶答問答主持人介面（題目設定、答題顯示、分佈圖）
    player.js           — 搶答問答來賓介面（4色選項按鈕、結果）
  index.html / app.js   — 單機版（保留）
```

## 遊戲插件架構
Server 端插件介面 (`games/<id>.js`):
```javascript
module.exports = {
  id, name, description,
  hostScripts: [],     // 前端 host 需載入的腳本
  playerScripts: [],   // 前端 player 需載入的腳本
  createState(config),
  handleMessage(room, ws, msg),
  onPlayerJoin(room, playerId),
  onPlayerLeave(room, playerId),
};
```
`room` 物件提供：`send()`, `broadcast()`, `players`, `hostWs`, `gameState`, `computeLeaderboard()`, `getConnectedPlayerCount()`, `isAlive()`

前端透過 `registerGameHost(handler)` / `registerGamePlayer(handler)` 註冊遊戲模組。

## 核心流程
1. Host 開啟 `host.html` → 選擇遊戲類型 → 動態載入遊戲腳本
2. 遊戲設定（如歌曲清單 + 校準）→ 建立房間 → 大廳顯示房間代碼 + QR Code
3. 來賓掃碼或輸入房間代碼加入 → Server 回傳 `playerScripts` → 動態載入遊戲腳本
4. 遊戲進行（由遊戲插件控制）→ 排行榜 → 下一輪/結束

## 啟動方式
```bash
npm install
node server.js   # http://localhost:3000
```

## 開發注意事項
- WebSocket 訊息：平台處理 `host:createRoom`, `host:rejoin`, `player:join`, `player:rejoin`；其餘路由到遊戲插件
- 新增遊戲：建立 `games/<id>.js` + `public/games/<id>/host.js` + `player.js`，在 `games/index.js` 註冊
- 計分在 server 端執行（防作弊）
- 房間 2 小時無活動自動銷毀
- Host/Player 斷線自動重連（各自帶 roomCode）

## 產品方向
- Phase 1: ✅ 房間系統
- Phase 2: ✅ 遊戲插件架構
- Phase 3: ✅ 第二個遊戲（搶答問答）
- Phase 4: 持久化 & 部署（SQLite + Fly.io）
- Phase 5: 帳號 & 分享
