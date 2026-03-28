// === Songuess Platform — Player ===
// Platform code: WS connection, join, room code, message routing

let ws = null;
let gameHandler = null;

// Player state — shared between platform and game module
const playerState = {
  playerId: sessionStorage.getItem('songuess_playerId'),
  playerName: sessionStorage.getItem('songuess_playerName') || '',
  roomCode: new URLSearchParams(location.search).get('room')
    || sessionStorage.getItem('songuess_roomCode')
    || '',
  totalScore: 0,
  gameScriptsLoaded: false,
};

// === Game Registration ===
function registerGamePlayer(handler) {
  gameHandler = handler;
}

// === WebSocket ===
function connectWS() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${location.host}`);
  ws.onopen = () => {
    if (playerState.playerId && playerState.roomCode) {
      ws.send(JSON.stringify({
        type: 'player:rejoin',
        playerId: playerState.playerId,
        roomCode: playerState.roomCode,
      }));
    }
  };
  ws.onmessage = (event) => handleMessage(JSON.parse(event.data));
  ws.onclose = () => setTimeout(connectWS, 2000);
}

function wsSend(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

// === Message Routing ===
function handleMessage(msg) {
  switch (msg.type) {
    // Platform messages
    case 's:joined':
      playerState.playerId = msg.playerId;
      playerState.playerName = msg.name;
      playerState.roomCode = msg.roomCode || playerState.roomCode;
      sessionStorage.setItem('songuess_playerId', playerState.playerId);
      sessionStorage.setItem('songuess_playerName', playerState.playerName);
      sessionStorage.setItem('songuess_roomCode', playerState.roomCode);

      // Load game-specific scripts if not yet loaded
      if (!playerState.gameScriptsLoaded && msg.playerScripts) {
        playerState.gameScriptsLoaded = true;
        loadScripts(msg.playerScripts).catch(err => {
          console.error('Failed to load game scripts:', err);
        });
      }

      showScreen('screen-waiting');
      setWaiting('等待遊戲開始...', '主持人正在準備中');
      break;

    case 's:error':
      alert(msg.message);
      if (msg.message.includes('找不到') || msg.message.includes('房間已關閉')) {
        playerState.playerId = null;
        sessionStorage.removeItem('songuess_playerId');
        sessionStorage.removeItem('songuess_roomCode');
        showScreen('screen-join');
      }
      break;

    case 's:roomClosed':
      playerState.playerId = null;
      sessionStorage.removeItem('songuess_playerId');
      sessionStorage.removeItem('songuess_roomCode');
      alert(msg.message);
      showScreen('screen-join');
      break;

    case 's:phase':
      if (msg.phase === 'lobby') {
        showScreen('screen-waiting');
        setWaiting('等待遊戲開始...', '主持人正在準備中');
      }
      break;

    case 's:gameOver':
      showFinal(msg.rankings);
      break;

    // Game-specific messages — delegate to game handler
    default:
      if (gameHandler && gameHandler.handleMessage) {
        gameHandler.handleMessage(msg);
      }
      break;
  }
}

// === Waiting Screen ===
function setWaiting(title, subtitle) {
  document.getElementById('waiting-title').textContent = title;
  document.getElementById('waiting-msg').textContent = subtitle;
}

// === Join ===
function joinGame() {
  const name = document.getElementById('input-name').value.trim();
  if (!name) { alert('請輸入暱稱！'); return; }

  const roomInput = document.getElementById('input-room');
  if (roomInput && roomInput.value.trim()) {
    playerState.roomCode = roomInput.value.trim().toUpperCase();
  }
  if (!playerState.roomCode) { alert('請輸入房間代碼！'); return; }

  if (!ws || ws.readyState !== WebSocket.OPEN) { alert('連線中，請稍候再試...'); return; }
  ws.send(JSON.stringify({ type: 'player:join', name, roomCode: playerState.roomCode }));
}

document.getElementById('input-room').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('input-name').focus();
});

document.getElementById('input-name').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') joinGame();
});

// === Final Screen (platform-level, same for all games) ===
function showFinal(rankings) {
  showScreen('screen-final');
  const myRanking = rankings.find(r => r.id === playerState.playerId);
  if (myRanking) {
    document.getElementById('final-my-rank').textContent = `第 ${myRanking.rank} 名`;
    document.getElementById('final-my-score').textContent = myRanking.score;
  }
  renderLeaderboard('final-leaderboard', rankings, playerState.playerId);
}

// === Init ===
connectWS();
if (playerState.playerName) document.getElementById('input-name').value = playerState.playerName;

// If room code from URL, hide room input
if (playerState.roomCode) {
  const roomInput = document.getElementById('input-room');
  if (roomInput) roomInput.value = playerState.roomCode;
  const roomGroup = document.getElementById('room-input-group');
  if (roomGroup) roomGroup.style.display = 'none';
}
