const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');

// --- Config ---
const PORT = 3000;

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

// --- HTTP static file server ---
const server = http.createServer((req, res) => {
  let filePath = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  filePath = path.join(__dirname, filePath);
  const ext = path.extname(filePath);
  const contentType = MIME[ext] || 'application/octet-stream';
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not Found'); return; }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
});

// --- Game State ---
const state = {
  songs: [],
  currentSongIndex: -1,
  phase: 'lobby',         // lobby | playing | line_blank | line_revealed | finished
  currentLineIndex: -1,   // which lyric line we're on for blanking
  players: new Map(),      // playerId -> player object
  hostWs: null,
  lineSubmitCount: 0,
};

function genId() { return crypto.randomBytes(4).toString('hex'); }

function getConnectedPlayerCount() {
  let c = 0;
  state.players.forEach(p => { if (p.connected) c++; });
  return c;
}

function getAllPlayerCount() { return state.players.size; }

function computeLeaderboard() {
  const rankings = [];
  state.players.forEach((p, id) => {
    rankings.push({ name: p.name, score: p.totalScore, id });
  });
  rankings.sort((a, b) => b.score - a.score);
  rankings.forEach((r, i) => { r.rank = i + 1; });
  return rankings;
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcastToPlayers(msg) {
  state.players.forEach(p => send(p.ws, msg));
}

// --- Get blanks info for a specific line ---
function getLineBlankInfo(songIndex, lineIndex) {
  const song = state.songs[songIndex];
  const lines = song.lyrics.split('\n');
  const line = lines[lineIndex];

  // Count blanks in previous lines to get answer offset
  let answerOffset = 0;
  for (let i = 0; i < lineIndex; i++) {
    answerOffset += (lines[i].match(/___/g) || []).length;
  }
  const blankCount = (line.match(/___/g) || []).length;
  const answers = song.answers.slice(answerOffset, answerOffset + blankCount);

  return { line, blankCount, answerOffset, answers };
}

// --- Score a single line for all players ---
function scoreCurrentLine() {
  const song = state.songs[state.currentSongIndex];
  const lineIndex = state.currentLineIndex;
  const { blankCount, answerOffset, answers } = getLineBlankInfo(state.currentSongIndex, lineIndex);

  // Speed bonus: first 25% to submit
  const submissions = [];
  state.players.forEach((p, id) => {
    if (p.lineAnswers) submissions.push({ id, order: p.lineSubmitOrder || Infinity });
  });
  submissions.sort((a, b) => a.order - b.order);
  const speedBonusCount = Math.ceil(submissions.length * 0.25);
  const speedBonusIds = new Set(submissions.slice(0, speedBonusCount).map(s => s.id));

  state.players.forEach((p, id) => {
    const userAnswers = p.lineAnswers || [];
    let lineScore = 0;
    const blanks = [];

    answers.forEach((correct, i) => {
      const userAns = (userAnswers[i] || '').trim();
      const isCorrect = userAns.toLowerCase() === correct.toLowerCase();
      if (isCorrect) lineScore++;
      blanks.push({ correct: isCorrect, userAnswer: userAns, correctAnswer: correct });
    });

    // Speed bonus
    const hasSpeedBonus = speedBonusIds.has(id) && lineScore > 0;
    if (hasSpeedBonus) lineScore += 1;

    p.totalScore += lineScore;
    p.songScore = (p.songScore || 0) + lineScore;

    const rankings = computeLeaderboard();
    const myRank = rankings.findIndex(r => r.id === id) + 1;

    send(p.ws, {
      type: 's:lineResult',
      lineIndex,
      blanks,
      lineScore,
      songScore: p.songScore,
      totalScore: p.totalScore,
      rank: myRank,
      totalPlayers: getAllPlayerCount(),
      hasSpeedBonus,
    });

    // Reset line answers
    p.lineAnswers = null;
    p.lineSubmitOrder = 0;
  });

  state.lineSubmitCount = 0;
}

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

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {

      // === Host messages ===
      case 'host:init': {
        state.hostWs = ws;
        ws._role = 'host';
        if (msg.songs) state.songs = msg.songs;
        state.phase = 'lobby';
        state.currentSongIndex = -1;
        state.currentLineIndex = -1;
        state.players.forEach(p => {
          p.totalScore = 0; p.songScore = 0;
          p.lineAnswers = null; p.lineSubmitOrder = 0;
        });
        state.lineSubmitCount = 0;
        send(ws, { type: 's:hostOk', playerCount: getConnectedPlayerCount() });
        broadcastToPlayers({ type: 's:phase', phase: 'lobby' });
        break;
      }

      case 'host:start': {
        if (state.songs.length === 0) break;
        state.currentSongIndex = 0;
        state.phase = 'playing';

        // Reset song scores
        state.players.forEach(p => { p.songScore = 0; });

        const song = state.songs[0];
        broadcastToPlayers({
          type: 's:songStart',
          index: 0,
          total: state.songs.length,
          title: song.title,
        });
        send(state.hostWs, {
          type: 's:phase', phase: 'playing', songIndex: 0,
        });
        break;
      }

      case 'host:pausedOnLine': {
        state.phase = 'line_blank';
        state.currentLineIndex = msg.lineIndex;
        state.lineSubmitCount = 0;

        const { line, blankCount } = getLineBlankInfo(state.currentSongIndex, msg.lineIndex);

        // Reset line answers for all players
        state.players.forEach(p => { p.lineAnswers = null; p.lineSubmitOrder = 0; });

        broadcastToPlayers({
          type: 's:blank',
          lineIndex: msg.lineIndex,
          lyricLine: line,
          blankCount,
        });

        send(state.hostWs, {
          type: 's:answersIn',
          answeredCount: 0,
          totalPlayers: getConnectedPlayerCount(),
        });
        break;
      }

      case 'host:revealLine': {
        state.phase = 'line_revealed';
        scoreCurrentLine();

        const { answers } = getLineBlankInfo(state.currentSongIndex, msg.lineIndex);
        send(state.hostWs, {
          type: 's:lineRevealed',
          lineIndex: msg.lineIndex,
          answers,
        });
        break;
      }

      case 'host:resume': {
        state.phase = 'playing';
        broadcastToPlayers({ type: 's:resume' });
        break;
      }

      case 'host:next': {
        // Show song leaderboard first, then move to next song
        const isLast = state.currentSongIndex >= state.songs.length - 1;
        const rankings = computeLeaderboard();

        if (isLast) {
          state.phase = 'finished';
          send(state.hostWs, { type: 's:gameOver', rankings: rankings.slice(0, 20) });
          broadcastToPlayers({ type: 's:gameOver', rankings: rankings.slice(0, 20) });
        } else {
          // Send leaderboard to host
          send(state.hostWs, {
            type: 's:songLeaderboard',
            rankings: rankings.slice(0, 20),
            isLast: false,
          });
          broadcastToPlayers({ type: 's:leaderboard', rankings: rankings.slice(0, 10) });

          // Advance to next song
          state.currentSongIndex++;
          state.phase = 'playing';
          state.currentLineIndex = -1;
          state.lineSubmitCount = 0;
          state.players.forEach(p => { p.songScore = 0; });

          const song = state.songs[state.currentSongIndex];

          // Delay sending next song to let leaderboard show
          setTimeout(() => {
            broadcastToPlayers({
              type: 's:songStart',
              index: state.currentSongIndex,
              total: state.songs.length,
              title: song.title,
            });
            send(state.hostWs, {
              type: 's:phase', phase: 'playing', songIndex: state.currentSongIndex,
            });
          }, 3000);
        }
        break;
      }

      case 'host:reset': {
        state.phase = 'lobby';
        state.currentSongIndex = -1;
        state.currentLineIndex = -1;
        state.players.forEach(p => {
          p.totalScore = 0; p.songScore = 0;
          p.lineAnswers = null; p.lineSubmitOrder = 0;
        });
        state.lineSubmitCount = 0;
        broadcastToPlayers({ type: 's:phase', phase: 'lobby' });
        send(state.hostWs, { type: 's:hostOk', playerCount: getConnectedPlayerCount() });
        break;
      }

      // === Player messages ===
      case 'player:join': {
        const name = (msg.name || '').trim().slice(0, 20);
        if (!name) { send(ws, { type: 's:error', message: '請輸入暱稱' }); break; }

        const playerId = genId();
        ws._role = 'player';
        ws._playerId = playerId;
        state.players.set(playerId, {
          name, ws,
          lineAnswers: null, lineSubmitOrder: 0,
          songScore: 0, totalScore: 0, connected: true,
        });
        send(ws, { type: 's:joined', playerId, name });
        send(state.hostWs, {
          type: 's:playerJoined', name, playerCount: getConnectedPlayerCount(),
        });

        // If game in progress, send current state
        if (state.phase === 'line_blank' && state.currentLineIndex >= 0) {
          const { line, blankCount } = getLineBlankInfo(state.currentSongIndex, state.currentLineIndex);
          send(ws, {
            type: 's:blank',
            lineIndex: state.currentLineIndex,
            lyricLine: line,
            blankCount,
          });
        } else if (state.phase === 'playing' && state.currentSongIndex >= 0) {
          const song = state.songs[state.currentSongIndex];
          send(ws, {
            type: 's:songStart',
            index: state.currentSongIndex,
            total: state.songs.length,
            title: song.title,
          });
        }
        break;
      }

      case 'player:rejoin': {
        const pid = msg.playerId;
        const player = state.players.get(pid);
        if (!player) {
          send(ws, { type: 's:error', message: '找不到玩家，請重新加入' });
          break;
        }
        player.ws = ws;
        player.connected = true;
        ws._role = 'player';
        ws._playerId = pid;
        send(ws, { type: 's:joined', playerId: pid, name: player.name });
        send(state.hostWs, {
          type: 's:playerJoined', name: player.name, playerCount: getConnectedPlayerCount(),
        });

        // Send current state
        if (state.phase === 'line_blank' && state.currentLineIndex >= 0) {
          const { line, blankCount } = getLineBlankInfo(state.currentSongIndex, state.currentLineIndex);
          send(ws, { type: 's:blank', lineIndex: state.currentLineIndex, lyricLine: line, blankCount });
        } else if (state.phase === 'playing' && state.currentSongIndex >= 0) {
          const song = state.songs[state.currentSongIndex];
          send(ws, { type: 's:songStart', index: state.currentSongIndex, total: state.songs.length, title: song.title });
        } else if (state.phase === 'finished') {
          send(ws, { type: 's:gameOver', rankings: computeLeaderboard().slice(0, 20) });
        }
        break;
      }

      case 'player:lineAnswer': {
        if (state.phase !== 'line_blank') break;
        const pid = ws._playerId;
        const player = state.players.get(pid);
        if (!player || player.lineAnswers) break; // already submitted

        player.lineAnswers = msg.answers || [];
        state.lineSubmitCount++;
        player.lineSubmitOrder = state.lineSubmitCount;

        send(ws, { type: 's:submitted' });
        send(state.hostWs, {
          type: 's:answersIn',
          answeredCount: state.lineSubmitCount,
          totalPlayers: getConnectedPlayerCount(),
        });
        break;
      }
    }
  });

  ws.on('close', () => {
    if (ws._role === 'host') {
      state.hostWs = null;
    } else if (ws._role === 'player' && ws._playerId) {
      const player = state.players.get(ws._playerId);
      if (player) {
        player.connected = false;
        send(state.hostWs, {
          type: 's:playerLeft', name: player.name, playerCount: getConnectedPlayerCount(),
        });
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
  console.log(`\n🎵 Songuess 婚禮猜歌詞遊戲`);
  console.log(`   主持人頁面: http://${lanIp}:${PORT}/host.html`);
  console.log(`   來賓頁面:   http://${lanIp}:${PORT}/player.html`);
  console.log(`   單機版:     http://${lanIp}:${PORT}/index.html\n`);
});
