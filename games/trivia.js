// Trivia Quiz — 搶答問答遊戲插件

module.exports = {
  id: 'trivia',
  name: '搶答問答',
  description: '回答選擇題，比速度比知識',
  minPlayers: 1,
  maxPlayers: 200,

  hostScripts: ['games/trivia/host.js'],
  playerScripts: ['games/trivia/player.js'],

  createState(config) {
    return {
      questions: config.questions || [],
      currentQuestionIndex: -1,
      submitCount: 0,
    };
  },

  handleMessage(room, ws, msg) {
    const gs = room.gameState;

    switch (msg.type) {
      case 'host:start': {
        if (gs.questions.length === 0) break;
        gs.currentQuestionIndex = 0;
        room.phase = 'playing';

        room.players.forEach(p => { p.songScore = 0; }); // songScore reused as roundScore

        sendQuestion(room, gs, 0);
        break;
      }

      case 'host:nextQuestion': {
        gs.currentQuestionIndex++;
        if (gs.currentQuestionIndex >= gs.questions.length) {
          // Game over
          room.phase = 'finished';
          const rankings = room.computeLeaderboard();
          room.send(room.hostWs, { type: 's:gameOver', rankings: rankings.slice(0, 20) });
          room.broadcast({ type: 's:gameOver', rankings: rankings.slice(0, 20) });
        } else {
          gs.submitCount = 0;
          room.players.forEach(p => {
            p.triviaAnswer = null;
            p.triviaSubmitOrder = 0;
          });
          sendQuestion(room, gs, gs.currentQuestionIndex);
        }
        break;
      }

      case 'host:revealAnswer': {
        room.phase = 'question_revealed';

        const q = gs.questions[gs.currentQuestionIndex];
        // Compute answer distribution BEFORE scoring (scoring resets answers)
        const distribution = [0, 0, 0, 0];
        room.players.forEach(p => {
          if (p.triviaAnswer !== null && p.triviaAnswer >= 0 && p.triviaAnswer < 4) {
            distribution[p.triviaAnswer]++;
          }
        });

        scoreCurrentQuestion(room, gs);

        room.send(room.hostWs, {
          type: 's:answerRevealed',
          questionIndex: gs.currentQuestionIndex,
          correctIndex: q.correctIndex,
          distribution,
          isLast: gs.currentQuestionIndex >= gs.questions.length - 1,
        });
        break;
      }

      case 'host:reset': {
        room.phase = 'lobby';
        gs.currentQuestionIndex = -1;
        gs.submitCount = 0;
        room.players.forEach(p => {
          p.totalScore = 0; p.songScore = 0;
          p.triviaAnswer = null; p.triviaSubmitOrder = 0;
        });
        room.broadcast({ type: 's:phase', phase: 'lobby' });
        room.send(room.hostWs, { type: 's:hostOk', playerCount: room.getConnectedPlayerCount() });
        break;
      }

      case 'player:answer': {
        if (room.phase !== 'question_active') break;
        const pid = ws._playerId;
        const player = room.players.get(pid);
        if (!player || player.triviaAnswer !== null) break; // already answered

        player.triviaAnswer = msg.answerIndex;
        gs.submitCount++;
        player.triviaSubmitOrder = gs.submitCount;

        room.send(ws, { type: 's:submitted' });
        room.send(room.hostWs, {
          type: 's:answersIn',
          answeredCount: gs.submitCount,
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

    if (room.phase === 'question_active' && gs.currentQuestionIndex >= 0) {
      const q = gs.questions[gs.currentQuestionIndex];
      room.send(player.ws, {
        type: 's:question',
        questionIndex: gs.currentQuestionIndex,
        total: gs.questions.length,
        text: q.text,
        options: q.options,
      });
    } else if (room.phase === 'finished') {
      room.send(player.ws, { type: 's:gameOver', rankings: room.computeLeaderboard().slice(0, 20) });
    }
  },

  onPlayerLeave(room, playerId) {},
};

// --- Internal helpers ---

function sendQuestion(room, gs, index) {
  const q = gs.questions[index];
  room.phase = 'question_active';
  gs.submitCount = 0;

  room.players.forEach(p => {
    p.triviaAnswer = null;
    p.triviaSubmitOrder = 0;
  });

  // Send question to all (without correct answer)
  const questionMsg = {
    type: 's:question',
    questionIndex: index,
    total: gs.questions.length,
    text: q.text,
    options: q.options,
  };
  room.broadcast(questionMsg);
  room.send(room.hostWs, {
    ...questionMsg,
    type: 's:hostQuestion',
  });

  room.send(room.hostWs, {
    type: 's:answersIn',
    answeredCount: 0,
    totalPlayers: room.getConnectedPlayerCount(),
  });
}

function scoreCurrentQuestion(room, gs) {
  const q = gs.questions[gs.currentQuestionIndex];
  const correctIndex = q.correctIndex;

  // Speed bonus: first 25% correct answers
  const correctSubmissions = [];
  room.players.forEach((p, id) => {
    if (p.triviaAnswer === correctIndex) {
      correctSubmissions.push({ id, order: p.triviaSubmitOrder || Infinity });
    }
  });
  correctSubmissions.sort((a, b) => a.order - b.order);
  const speedBonusCount = Math.ceil(correctSubmissions.length * 0.25);
  const speedBonusIds = new Set(correctSubmissions.slice(0, speedBonusCount).map(s => s.id));

  room.players.forEach((p, id) => {
    const isCorrect = p.triviaAnswer === correctIndex;
    let questionScore = isCorrect ? 1 : 0;

    const hasSpeedBonus = speedBonusIds.has(id);
    if (hasSpeedBonus) questionScore += 1;

    p.totalScore += questionScore;

    const rankings = room.computeLeaderboard();
    const myRank = rankings.findIndex(r => r.id === id) + 1;

    room.send(p.ws, {
      type: 's:questionResult',
      questionIndex: gs.currentQuestionIndex,
      isCorrect,
      correctIndex,
      userAnswer: p.triviaAnswer,
      questionScore,
      totalScore: p.totalScore,
      rank: myRank,
      totalPlayers: room.players.size,
      hasSpeedBonus,
    });

    // Reset for next question
    p.triviaAnswer = null;
    p.triviaSubmitOrder = 0;
  });

  gs.submitCount = 0;
}
