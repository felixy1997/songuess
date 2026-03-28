// === Songuess Platform — Host ===
// Platform code: WS connection, lobby, game type selection, message routing

let ws = null;
let roomCode = null;
let gameType = null;
let gameHandler = null; // set by game-specific script via registerGameHost()

const playerNames = [];

// === Game Registration ===
// Game-specific scripts call this to register their handler
function registerGameHost(handler) {
  gameHandler = handler;
  if (handler.init) handler.init();
}

// === WebSocket ===
function connectWS(config) {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${location.host}`);
  ws.onopen = () => {
    if (roomCode) {
      ws.send(JSON.stringify({ type: 'host:rejoin', roomCode }));
    } else {
      ws.send(JSON.stringify({ type: 'host:createRoom', gameType, ...config }));
    }
  };
  ws.onmessage = (event) => { handleMessage(JSON.parse(event.data)); };
  ws.onclose = () => { setTimeout(() => connectWS(config), 2000); };
}

function wsSend(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

// === Message Routing ===
function handleMessage(msg) {
  switch (msg.type) {
    // Platform messages
    case 's:roomCreated':
      roomCode = msg.roomCode;
      gameType = msg.gameType;
      document.getElementById('lobby-count').textContent = msg.playerCount;
      showLobbyWithRoom();
      break;

    case 's:hostOk':
      document.getElementById('lobby-count').textContent = msg.playerCount;
      break;

    case 's:playerJoined':
      document.getElementById('lobby-count').textContent = msg.playerCount;
      addPlayerBadge(msg.name);
      break;

    case 's:playerLeft':
      document.getElementById('lobby-count').textContent = msg.playerCount;
      break;

    case 's:error':
      alert(msg.message);
      break;

    // Game-specific messages — delegate to game handler
    default:
      if (gameHandler && gameHandler.handleMessage) {
        gameHandler.handleMessage(msg);
      }
      break;
  }
}

// === Lobby ===
function addPlayerBadge(name) {
  playerNames.push(name);
  const container = document.getElementById('lobby-players');
  container.innerHTML = playerNames.map(n =>
    `<span class="player-badge">${escapeHtml(n)}</span>`
  ).join('');
}

function showLobbyWithRoom() {
  showScreen('screen-lobby');
  document.getElementById('lobby-room-code').textContent = roomCode;

  const playerUrl = `${location.protocol}//${location.host}/player.html?room=${roomCode}`;
  document.getElementById('qr-url').textContent = playerUrl;
  const canvas = document.getElementById('qr-canvas');
  QRCode.toCanvas(canvas, playerUrl, { width: 300, margin: 2 }, (err) => {
    if (err) console.error('QR Code error:', err);
  });
}

function hostStartGame() {
  wsSend({ type: 'host:start' });
}

function hostReset() {
  playerNames.length = 0;
  wsSend({ type: 'host:reset' });
  showScreen('screen-lobby');
  document.getElementById('lobby-players').innerHTML = '';
  if (gameHandler && gameHandler.onReset) gameHandler.onReset();
}

// === Game Selection ===
// Called when user picks a game from the selection screen
function selectGame(selectedGameType) {
  gameType = selectedGameType;

  // Load game-specific scripts
  const scriptMap = {
    'song-guess': ['songs.js', 'games/song-guess/host.js'],
    'trivia': ['games/trivia/host.js'],
  };
  const scripts = scriptMap[gameType] || [];
  loadScripts(scripts).then(() => {
    // Game handler will show its own setup screen via registerGameHost
  }).catch(err => {
    console.error('Failed to load game scripts:', err);
    alert('載入遊戲模組失敗');
  });
}

// Called by game handler when setup is complete and ready to start
function startMultiplayer(config) {
  connectWS(config);
}

// === Init ===
// Fetch available games and render selection screen
fetch('/api/games')
  .then(r => r.json())
  .then(gameList => {
    const container = document.getElementById('game-list');
    container.innerHTML = gameList.map(g => `
      <div class="game-card" onclick="selectGame('${g.id}')">
        <h3>${escapeHtml(g.name)}</h3>
        <p>${escapeHtml(g.description)}</p>
      </div>
    `).join('');
  })
  .catch(() => {
    // Fallback: directly go to song-guess
    selectGame('song-guess');
  });
