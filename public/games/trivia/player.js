// === Trivia Quiz — Player Game Module ===

(function() {
  const OPTION_LABELS = ['A', 'B', 'C', 'D'];
  const OPTION_COLORS = ['#e74c3c', '#3498db', '#f39c12', '#2ecc71'];

  function showQuestion(msg) {
    showScreen('screen-answer');
    document.getElementById('answer-progress').textContent =
      `第 ${msg.questionIndex + 1} / ${msg.total} 題`;
    document.getElementById('answer-score').textContent =
      `得分：${playerState.totalScore}`;
    document.getElementById('answer-song-title').textContent = msg.text;

    const optionsHtml = msg.options.map((opt, i) => `
      <button class="trivia-answer-btn" style="background:${OPTION_COLORS[i]}"
        onclick="selectTriviaAnswer(${i})" id="trivia-btn-${i}">
        <span class="trivia-btn-label">${OPTION_LABELS[i]}</span>
        <span class="trivia-btn-text">${escapeHtml(opt)}</span>
      </button>
    `).join('');

    document.getElementById('answer-lyrics').innerHTML =
      `<div class="trivia-answer-grid">${optionsHtml}</div>`;

    // Hide the generic submit button (trivia uses the option buttons)
    document.getElementById('btn-submit').style.display = 'none';
  }

  window.selectTriviaAnswer = function(index) {
    // Disable all buttons and highlight selected
    document.querySelectorAll('.trivia-answer-btn').forEach((btn, i) => {
      btn.disabled = true;
      if (i === index) {
        btn.classList.add('selected');
      } else {
        btn.style.opacity = '0.4';
      }
    });

    if (navigator.vibrate) navigator.vibrate(50);
    wsSend({ type: 'player:answer', answerIndex: index });
  };

  function showQuestionResult(msg) {
    showScreen('screen-result');
    playerState.totalScore = msg.totalScore;

    document.getElementById('result-title').textContent =
      msg.isCorrect ? '答對了！' : '答錯了';

    const resultHtml = `
      <div class="result-blank-item ${msg.isCorrect ? 'correct' : 'wrong'}">
        <span class="result-blank-user">你的答案：${OPTION_LABELS[msg.userAnswer !== null ? msg.userAnswer : '-']}</span>
        <span class="result-blank-icon">${msg.isCorrect ? '&#10004;' : '&#10008;'}</span>
        ${!msg.isCorrect ? `<span class="result-blank-correct">正確答案：${OPTION_LABELS[msg.correctIndex]}</span>` : ''}
      </div>
    `;
    document.getElementById('result-blanks').innerHTML = resultHtml;

    document.getElementById('result-song-score').textContent = msg.questionScore;
    document.getElementById('result-total-score').textContent = msg.totalScore;
    document.getElementById('result-rank').textContent =
      `第 ${msg.rank} 名 / ${msg.totalPlayers} 人`;
    document.getElementById('result-speed-bonus').style.display =
      msg.hasSpeedBonus ? '' : 'none';
  }

  // === Register with platform ===
  registerGamePlayer({
    handleMessage(msg) {
      switch (msg.type) {
        case 's:question':
          showQuestion(msg);
          break;

        case 's:submitted':
          showScreen('screen-waiting');
          setWaiting('已提交！', '等待揭曉答案...');
          break;

        case 's:questionResult':
          showQuestionResult(msg);
          break;

        case 's:resume':
          showScreen('screen-waiting');
          setWaiting('準備下一題...', '');
          break;
      }
    },
  });
})();
