// === Song Guess — Player Game Module ===

(function() {

  // === Blank Line (fill answer for one line) ===
  function showBlankLine(msg) {
    showScreen('screen-answer');
    document.getElementById('answer-song-title').textContent = '';

    const parts = msg.lyricLine.split('___');
    let blankIndex = 0;
    let lineHtml = '';
    parts.forEach((part, i) => {
      lineHtml += escapeHtml(part);
      if (i < parts.length - 1) {
        const isLast = blankIndex === msg.blankCount - 1;
        lineHtml += `<input type="text" class="lyrics-blank player-blank"
          data-index="${blankIndex}"
          autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
          enterkeyhint="${isLast ? 'done' : 'next'}"
          placeholder="？">`;
        blankIndex++;
      }
    });

    document.getElementById('answer-lyrics').innerHTML =
      `<div class="lyrics-line player-active-line">${lineHtml}</div>`;

    document.getElementById('btn-submit').style.display = '';
    document.getElementById('btn-submit').disabled = false;
    document.getElementById('btn-submit').textContent = '提交答案';

    const firstBlank = document.querySelector('.player-blank');
    if (firstBlank) setTimeout(() => firstBlank.focus(), 100);

    document.querySelectorAll('.player-blank').forEach((input, i, all) => {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (i < all.length - 1) all[i + 1].focus();
          else submitAnswers();
        }
      });
    });
  }

  window.submitAnswers = function() {
    const blanks = document.querySelectorAll('.player-blank');
    const answers = [];
    blanks.forEach(input => { answers.push(input.value.trim()); input.disabled = true; });

    document.getElementById('btn-submit').disabled = true;
    document.getElementById('btn-submit').textContent = '已提交';

    if (navigator.vibrate) navigator.vibrate(50);
    wsSend({ type: 'player:lineAnswer', answers });
  };

  // === Line Result ===
  function showLineResult(msg) {
    showScreen('screen-result');
    playerState.totalScore = msg.totalScore;

    document.getElementById('result-title').textContent = '本句結果';
    document.getElementById('result-song-score').textContent = msg.lineScore;
    document.getElementById('result-total-score').textContent = msg.totalScore;
    document.getElementById('result-rank').textContent = `第 ${msg.rank} 名 / ${msg.totalPlayers} 人`;
    document.getElementById('result-speed-bonus').style.display = msg.hasSpeedBonus ? '' : 'none';

    const blanksHtml = msg.blanks.map((b, i) => `
      <div class="result-blank-item ${b.correct ? 'correct' : 'wrong'}">
        <span class="result-blank-user">${escapeHtml(b.userAnswer || '（未填）')}</span>
        <span class="result-blank-icon">${b.correct ? '&#10004;' : '&#10008;'}</span>
        ${!b.correct ? `<span class="result-blank-correct">正確：${escapeHtml(b.correctAnswer)}</span>` : ''}
      </div>
    `).join('');
    document.getElementById('result-blanks').innerHTML = blanksHtml;
  }

  // === Register with platform ===
  registerGamePlayer({
    handleMessage(msg) {
      switch (msg.type) {
        case 's:songStart':
          showScreen('screen-waiting');
          setWaiting(`第 ${msg.index + 1} / ${msg.total} 首`, `${msg.title}\n聽歌中，準備作答...`);
          document.getElementById('answer-progress').textContent = `第 ${msg.index + 1} / ${msg.total} 首`;
          document.getElementById('answer-score').textContent = `得分：${playerState.totalScore}`;
          break;

        case 's:blank':
          showBlankLine(msg);
          break;

        case 's:submitted':
          showScreen('screen-waiting');
          setWaiting('已提交！', '等待揭曉答案...');
          break;

        case 's:lineResult':
          showLineResult(msg);
          break;

        case 's:resume':
          showScreen('screen-waiting');
          setWaiting('繼續聽歌...', '等待下一句填空');
          break;

        case 's:leaderboard':
          if (document.getElementById('screen-result').classList.contains('active')) {
            renderLeaderboard('result-leaderboard', msg.rankings, playerState.playerId);
          }
          break;
      }
    },
  });
})();
