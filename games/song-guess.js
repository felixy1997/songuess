// Song Guess — 猜歌詞遊戲插件

module.exports = {
  id: 'song-guess',
  name: '猜歌詞',
  description: '播放歌曲，填寫歌詞空格',
  minPlayers: 1,
  maxPlayers: 200,

  // --- Host-side script paths (relative to public/) ---
  hostScripts: ['songs.js', 'games/song-guess/host.js'],
  playerScripts: ['games/song-guess/player.js'],

  createState(config) {
    return {
      songs: config.songs || [],
      currentSongIndex: -1,
      currentLineIndex: -1,
      lineSubmitCount: 0,
    };
  },

  handleMessage(room, ws, msg) {
    const gs = room.gameState;

    switch (msg.type) {
      case 'host:start': {
        if (gs.songs.length === 0) break;
        gs.currentSongIndex = 0;
        room.phase = 'playing';

        room.players.forEach(p => { p.songScore = 0; });

        const song = gs.songs[0];
        room.broadcast({
          type: 's:songStart',
          index: 0,
          total: gs.songs.length,
          title: song.title,
        });
        room.send(room.hostWs, {
          type: 's:phase', phase: 'playing', songIndex: 0,
        });
        break;
      }

      case 'host:pausedOnLine': {
        room.phase = 'line_blank';
        gs.currentLineIndex = msg.lineIndex;
        gs.lineSubmitCount = 0;

        const { line, blankCount } = getLineBlankInfo(gs, gs.currentSongIndex, msg.lineIndex);

        room.players.forEach(p => { p.lineAnswers = null; p.lineSubmitOrder = 0; });

        room.broadcast({
          type: 's:blank',
          lineIndex: msg.lineIndex,
          lyricLine: line,
          blankCount,
        });

        room.send(room.hostWs, {
          type: 's:answersIn',
          answeredCount: 0,
          totalPlayers: room.getConnectedPlayerCount(),
        });
        break;
      }

      case 'host:revealLine': {
        room.phase = 'line_revealed';
        scoreCurrentLine(room, gs);

        const { answers } = getLineBlankInfo(gs, gs.currentSongIndex, msg.lineIndex);
        room.send(room.hostWs, {
          type: 's:lineRevealed',
          lineIndex: msg.lineIndex,
          answers,
        });
        break;
      }

      case 'host:resume': {
        room.phase = 'playing';
        room.broadcast({ type: 's:resume' });
        break;
      }

      case 'host:next': {
        const isLast = gs.currentSongIndex >= gs.songs.length - 1;
        const rankings = room.computeLeaderboard();

        if (isLast) {
          room.phase = 'finished';
          room.send(room.hostWs, { type: 's:gameOver', rankings: rankings.slice(0, 20) });
          room.broadcast({ type: 's:gameOver', rankings: rankings.slice(0, 20) });
        } else {
          room.send(room.hostWs, {
            type: 's:songLeaderboard',
            rankings: rankings.slice(0, 20),
            isLast: false,
          });
          room.broadcast({ type: 's:leaderboard', rankings: rankings.slice(0, 10) });

          gs.currentSongIndex++;
          room.phase = 'playing';
          gs.currentLineIndex = -1;
          gs.lineSubmitCount = 0;
          room.players.forEach(p => { p.songScore = 0; });

          const song = gs.songs[gs.currentSongIndex];

          setTimeout(() => {
            if (!room.isAlive()) return;
            room.broadcast({
              type: 's:songStart',
              index: gs.currentSongIndex,
              total: gs.songs.length,
              title: song.title,
            });
            room.send(room.hostWs, {
              type: 's:phase', phase: 'playing', songIndex: gs.currentSongIndex,
            });
          }, 3000);
        }
        break;
      }

      case 'host:reset': {
        room.phase = 'lobby';
        gs.currentSongIndex = -1;
        gs.currentLineIndex = -1;
        gs.lineSubmitCount = 0;
        room.players.forEach(p => {
          p.totalScore = 0; p.songScore = 0;
          p.lineAnswers = null; p.lineSubmitOrder = 0;
        });
        room.broadcast({ type: 's:phase', phase: 'lobby' });
        room.send(room.hostWs, { type: 's:hostOk', playerCount: room.getConnectedPlayerCount() });
        break;
      }

      case 'player:lineAnswer': {
        if (room.phase !== 'line_blank') break;
        const pid = ws._playerId;
        const player = room.players.get(pid);
        if (!player || player.lineAnswers) break;

        player.lineAnswers = msg.answers || [];
        gs.lineSubmitCount++;
        player.lineSubmitOrder = gs.lineSubmitCount;

        room.send(ws, { type: 's:submitted' });
        room.send(room.hostWs, {
          type: 's:answersIn',
          answeredCount: gs.lineSubmitCount,
          totalPlayers: room.getConnectedPlayerCount(),
        });
        break;
      }
    }
  },

  onPlayerJoin(room, playerId) {
    const gs = room.gameState;
    const player = room.players.get(playerId);
    if (!player) return;

    if (room.phase === 'line_blank' && gs.currentLineIndex >= 0) {
      const { line, blankCount } = getLineBlankInfo(gs, gs.currentSongIndex, gs.currentLineIndex);
      room.send(player.ws, {
        type: 's:blank',
        lineIndex: gs.currentLineIndex,
        lyricLine: line,
        blankCount,
      });
    } else if (room.phase === 'playing' && gs.currentSongIndex >= 0) {
      const song = gs.songs[gs.currentSongIndex];
      room.send(player.ws, {
        type: 's:songStart',
        index: gs.currentSongIndex,
        total: gs.songs.length,
        title: song.title,
      });
    } else if (room.phase === 'finished') {
      room.send(player.ws, { type: 's:gameOver', rankings: room.computeLeaderboard().slice(0, 20) });
    }
  },

  onPlayerLeave(room, playerId) {},
};

// --- Internal helpers ---

function getLineBlankInfo(gs, songIndex, lineIndex) {
  const song = gs.songs[songIndex];
  const lines = song.lyrics.split('\n');
  const line = lines[lineIndex];

  let answerOffset = 0;
  for (let i = 0; i < lineIndex; i++) {
    answerOffset += (lines[i].match(/___/g) || []).length;
  }
  const blankCount = (line.match(/___/g) || []).length;
  const answers = song.answers.slice(answerOffset, answerOffset + blankCount);

  return { line, blankCount, answerOffset, answers };
}

function scoreCurrentLine(room, gs) {
  const lineIndex = gs.currentLineIndex;
  const { answers } = getLineBlankInfo(gs, gs.currentSongIndex, lineIndex);

  // Speed bonus: first 25% to submit
  const submissions = [];
  room.players.forEach((p, id) => {
    if (p.lineAnswers) submissions.push({ id, order: p.lineSubmitOrder || Infinity });
  });
  submissions.sort((a, b) => a.order - b.order);
  const speedBonusCount = Math.ceil(submissions.length * 0.25);
  const speedBonusIds = new Set(submissions.slice(0, speedBonusCount).map(s => s.id));

  room.players.forEach((p, id) => {
    const userAnswers = p.lineAnswers || [];
    let lineScore = 0;
    const blanks = [];

    answers.forEach((correct, i) => {
      const userAns = (userAnswers[i] || '').trim();
      const isCorrect = userAns.toLowerCase() === correct.toLowerCase();
      if (isCorrect) lineScore++;
      blanks.push({ correct: isCorrect, userAnswer: userAns, correctAnswer: correct });
    });

    const hasSpeedBonus = speedBonusIds.has(id) && lineScore > 0;
    if (hasSpeedBonus) lineScore += 1;

    p.totalScore += lineScore;
    p.songScore = (p.songScore || 0) + lineScore;

    const rankings = room.computeLeaderboard();
    const myRank = rankings.findIndex(r => r.id === id) + 1;

    room.send(p.ws, {
      type: 's:lineResult',
      lineIndex,
      blanks,
      lineScore,
      songScore: p.songScore,
      totalScore: p.totalScore,
      rank: myRank,
      totalPlayers: room.players.size,
      hasSpeedBonus,
    });

    p.lineAnswers = null;
    p.lineSubmitOrder = 0;
  });

  gs.lineSubmitCount = 0;
}
