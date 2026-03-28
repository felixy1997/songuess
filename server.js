const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const games = require('./games');

// --- Config ---
const PORT = 3000;
const ROOM_TIMEOUT_MS = 2 * 60 * 60 * 1000; // 2 hours
const ROOM_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // exclude O, I, L
const PUBLIC_DIR = path.join(__dirname, 'public');

// --- MIME types ---
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

// --- HTTP server ---
const server = http.createServer((req, res) => {
  const urlPath = req.url.split('?')[0];

  // API: list available games
  if (urlPath === '/api/games') {
    const gameList = [];
    for (const [id, game] of games) {
      gameList.push({ id, name: game.name, description: game.description });
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(gameList));
    return;
  }

  // Static files from public/
  let filePath = urlPath === '/' ? '/index.html' : urlPath;
  filePath = path.join(PUBLIC_DIR, filePath);
  const ext = path.extname(filePath);
  const contentType = MIME[ext] || 'application/octet-stream';
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not Found'); return; }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
});

// --- Room Management ---
const rooms = new Map();

function genId() { return crypto.randomBytes(4).toString('hex'); }

function generateRoomCode() {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return code;
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

// Room object — the interface exposed to game plugins
function createRoom(roomCode, hostWs, gameModule, config) {
  const room = {
    code: roomCode,
    hostWs,
    gameType: gameModule.id,
    gameModule,
    gameState: gameModule.createState(config),
    phase: 'lobby',
    players: new Map(),
    createdAt: Date.now(),
    lastActivity: Date.now(),

    // --- Platform utilities for game plugins ---
    send(ws, msg) {
      send(ws, msg);
    },

    broadcast(msg) {
      room.players.forEach(p => send(p.ws, msg));
    },

    getConnectedPlayerCount() {
      let c = 0;
      room.players.forEach(p => { if (p.connected) c++; });
      return c;
    },

    computeLeaderboard() {
      const rankings = [];
      room.players.forEach((p, id) => {
        rankings.push({ name: p.name, score: p.totalScore, id });
      });
      rankings.sort((a, b) => b.score - a.score);
      rankings.forEach((r, i) => { r.rank = i + 1; });
      return rankings;
    },

    isAlive() {
      return rooms.has(roomCode);
    },
  };

  rooms.set(roomCode, room);
  return room;
}

function destroyRoom(roomCode) {
  const room = rooms.get(roomCode);
  if (!room) return;
  room.players.forEach(p => {
    if (p.ws && p.ws.readyState === 1) {
      send(p.ws, { type: 's:roomClosed', message: '房間已關閉' });
      p.ws.close();
    }
  });
  rooms.delete(roomCode);
}

function touchRoom(room) {
  room.lastActivity = Date.now();
}

// Cleanup stale rooms every 10 minutes
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (now - room.lastActivity > ROOM_TIMEOUT_MS) {
      destroyRoom(code);
    }
  }
}, 10 * 60 * 1000);

// --- WebSocket Server ---
const wss = new WebSocketServer({ server });

// Heartbeat
const heartbeat = setInterval(() => {
  wss.clients.forEach(ws => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);
wss.on('close', () => clearInterval(heartbeat));

// Game-specific message prefixes that the platform routes to game plugins
const GAME_HOST_MESSAGES = new Set([
  'host:start', 'host:reset',
]);
const GAME_PLAYER_MESSAGES = new Set();

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    // --- Platform messages ---
    switch (msg.type) {

      case 'host:createRoom': {
        const gameId = msg.gameType || 'song-guess';
        const gameModule = games.get(gameId);
        if (!gameModule) {
          send(ws, { type: 's:error', message: '找不到此遊戲類型' });
          break;
        }
        const roomCode = generateRoomCode();
        const room = createRoom(roomCode, ws, gameModule, msg);
        ws._role = 'host';
        ws._roomCode = roomCode;
        send(ws, {
          type: 's:roomCreated',
          roomCode,
          playerCount: 0,
          gameType: gameId,
          hostScripts: gameModule.hostScripts || [],
        });
        return; // handled
      }

      case 'host:rejoin': {
        const code = (msg.roomCode || '').toUpperCase().trim();
        const room = rooms.get(code);
        if (!room) {
          send(ws, { type: 's:error', message: '房間已關閉' });
          break;
        }
        room.hostWs = ws;
        ws._role = 'host';
        ws._roomCode = code;
        touchRoom(room);
        send(ws, {
          type: 's:roomCreated',
          roomCode: code,
          playerCount: room.getConnectedPlayerCount(),
          gameType: room.gameType,
          hostScripts: room.gameModule.hostScripts || [],
        });
        return;
      }

      case 'player:join': {
        const roomCode = (msg.roomCode || '').toUpperCase().trim();
        const room = rooms.get(roomCode);
        if (!room) {
          send(ws, { type: 's:error', message: '找不到此房間，請確認房間代碼' });
          return;
        }
        touchRoom(room);

        const name = (msg.name || '').trim().slice(0, 20);
        if (!name) { send(ws, { type: 's:error', message: '請輸入暱稱' }); return; }

        const playerId = genId();
        ws._role = 'player';
        ws._playerId = playerId;
        ws._roomCode = roomCode;
        room.players.set(playerId, {
          name, ws,
          lineAnswers: null, lineSubmitOrder: 0,
          songScore: 0, totalScore: 0, connected: true,
        });
        send(ws, {
          type: 's:joined', playerId, name, roomCode,
          gameType: room.gameType,
          playerScripts: room.gameModule.playerScripts || [],
        });
        send(room.hostWs, {
          type: 's:playerJoined', name, playerCount: room.getConnectedPlayerCount(),
        });

        // Let game plugin send current state to new player
        room.gameModule.onPlayerJoin(room, playerId);
        return;
      }

      case 'player:rejoin': {
        const roomCode = (msg.roomCode || '').toUpperCase().trim();
        const room = rooms.get(roomCode);
        if (!room) {
          send(ws, { type: 's:error', message: '房間已關閉，請重新加入' });
          return;
        }
        touchRoom(room);

        const pid = msg.playerId;
        const player = room.players.get(pid);
        if (!player) {
          send(ws, { type: 's:error', message: '找不到玩家，請重新加入' });
          return;
        }
        player.ws = ws;
        player.connected = true;
        ws._role = 'player';
        ws._playerId = pid;
        ws._roomCode = roomCode;
        send(ws, {
          type: 's:joined', playerId: pid, name: player.name, roomCode,
          gameType: room.gameType,
          playerScripts: room.gameModule.playerScripts || [],
        });
        send(room.hostWs, {
          type: 's:playerJoined', name: player.name, playerCount: room.getConnectedPlayerCount(),
        });

        room.gameModule.onPlayerJoin(room, pid);
        return;
      }
    }

    // --- Route to game plugin ---
    const room = ws._roomCode ? rooms.get(ws._roomCode) : null;
    if (room) {
      // Verify host messages come from actual host
      if (msg.type.startsWith('host:') && room.hostWs !== ws) return;
      // Verify player messages come from actual player
      if (msg.type.startsWith('player:') && ws._role !== 'player') return;

      touchRoom(room);
      room.gameModule.handleMessage(room, ws, msg);
    }
  });

  ws.on('close', () => {
    const roomCode = ws._roomCode;
    const room = roomCode ? rooms.get(roomCode) : null;

    if (ws._role === 'host' && room) {
      room.hostWs = null;
    } else if (ws._role === 'player' && ws._playerId && room) {
      const player = room.players.get(ws._playerId);
      if (player) {
        player.connected = false;
        send(room.hostWs, {
          type: 's:playerLeft', name: player.name, playerCount: room.getConnectedPlayerCount(),
        });
        room.gameModule.onPlayerLeave(room, ws._playerId);
      }
    }
  });
});

// --- Start ---
server.listen(PORT, '0.0.0.0', () => {
  const nets = require('os').networkInterfaces();
  let lanIp = 'localhost';
  for (const iface of Object.values(nets)) {
    for (const cfg of iface) {
      if (cfg.family === 'IPv4' && !cfg.internal) { lanIp = cfg.address; break; }
    }
  }
  console.log(`\n🎵 Songuess 聚會遊戲平台`);
  console.log(`   主持人頁面: http://${lanIp}:${PORT}/host.html`);
  console.log(`   來賓頁面:   http://${lanIp}:${PORT}/player.html`);
  console.log(`   可用遊戲:   ${[...games.values()].map(g => g.name).join(', ')}\n`);
});
