// === Trivia Quiz — Host Game Module ===

(function() {
  let questions = [];
  let currentQuestionIndex = 0;

  const OPTION_LABELS = ['A', 'B', 'C', 'D'];
  const OPTION_COLORS = ['#e74c3c', '#3498db', '#f39c12', '#2ecc71'];

  // === Question Management ===
  function loadQuestionsFromStorage() {
    const saved = localStorage.getItem('songuess_trivia');
    if (saved) questions = JSON.parse(saved);
    renderQuestionList();
  }

  function saveQuestionsToStorage() {
    localStorage.setItem('songuess_trivia', JSON.stringify(questions));
  }

  window.addQuestion = function() {
    const text = document.getElementById('trivia-question-text').value.trim();
    const optA = document.getElementById('trivia-opt-a').value.trim();
    const optB = document.getElementById('trivia-opt-b').value.trim();
    const optC = document.getElementById('trivia-opt-c').value.trim();
    const optD = document.getElementById('trivia-opt-d').value.trim();
    const correct = parseInt(document.getElementById('trivia-correct').value);

    if (!text || !optA || !optB || !optC || !optD) {
      alert('請填寫題目和所有選項！');
      return;
    }

    questions.push({
      text,
      options: [optA, optB, optC, optD],
      correctIndex: correct,
    });
    saveQuestionsToStorage();
    renderQuestionList();

    // Clear inputs
    document.getElementById('trivia-question-text').value = '';
    document.getElementById('trivia-opt-a').value = '';
    document.getElementById('trivia-opt-b').value = '';
    document.getElementById('trivia-opt-c').value = '';
    document.getElementById('trivia-opt-d').value = '';
    document.getElementById('trivia-correct').value = '0';
  };

  window.removeQuestion = function(index) {
    questions.splice(index, 1);
    saveQuestionsToStorage();
    renderQuestionList();
  };

  function renderQuestionList() {
    const container = document.getElementById('trivia-question-list');
    if (questions.length === 0) {
      container.innerHTML = '<p style="text-align:center;color:#ad1457;">尚未新增題目。</p>';
      return;
    }
    container.innerHTML = questions.map((q, i) => {
      const correctLabel = OPTION_LABELS[q.correctIndex];
      return `<div class="song-item">
        <div>
          <div class="song-item-info">${i + 1}. ${escapeHtml(q.text)}</div>
          <div class="song-item-blanks">正確答案：${correctLabel}. ${escapeHtml(q.options[q.correctIndex])}</div>
        </div>
        <div>
          <button onclick="removeQuestion(${i})">刪除</button>
        </div>
      </div>`;
    }).join('');
  }

  window.loadTriviaDemo = function() {
    questions = [
      { text: '台灣最高的山是哪座？', options: ['阿里山', '玉山', '雪山', '合歡山'], correctIndex: 1 },
      { text: '一年有幾個月份？', options: ['10', '11', '12', '13'], correctIndex: 2 },
      { text: '太陽從哪個方向升起？', options: ['東方', '西方', '南方', '北方'], correctIndex: 0 },
      { text: '水的化學式是什麼？', options: ['CO2', 'O2', 'H2O', 'NaCl'], correctIndex: 2 },
      { text: '哪種動物被稱為「百獸之王」？', options: ['老虎', '獅子', '大象', '熊'], correctIndex: 1 },
    ];
    saveQuestionsToStorage();
    renderQuestionList();
  };

  window.exportTrivia = function() {
    if (questions.length === 0) { alert('沒有題目可匯出！'); return; }
    const blob = new Blob([JSON.stringify(questions, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'songuess_trivia.json';
    a.click();
  };

  window.importTriviaPrompt = function() { document.getElementById('trivia-import-file').click(); };

  window.importTrivia = function(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
      try {
        const data = JSON.parse(e.target.result);
        if (!Array.isArray(data)) throw new Error();
        questions = data;
        saveQuestionsToStorage();
        renderQuestionList();
        alert('匯入成功！');
      } catch { alert('檔案格式錯誤！'); }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  // === Start ===
  window.startTriviaMultiplayer = function() {
    if (questions.length === 0) { alert('請先新增題目！'); return; }
    startMultiplayer({ questions });
  };

  // === Game Screen ===
  function showQuestionScreen(msg) {
    showScreen('screen-trivia-game');
    currentQuestionIndex = msg.questionIndex;

    document.getElementById('trivia-progress').textContent =
      `第 ${msg.questionIndex + 1} / ${msg.total} 題`;
    document.getElementById('trivia-question-display').textContent = msg.text;

    const optionsHtml = msg.options.map((opt, i) => `
      <div class="trivia-option-display" style="border-left: 6px solid ${OPTION_COLORS[i]}">
        <span class="trivia-option-label" style="background:${OPTION_COLORS[i]}">${OPTION_LABELS[i]}</span>
        <span class="trivia-option-text">${escapeHtml(opt)}</span>
      </div>
    `).join('');
    document.getElementById('trivia-options-display').innerHTML = optionsHtml;

    // Hide distribution and action buttons
    document.getElementById('trivia-distribution').style.display = 'none';
    document.getElementById('btn-trivia-reveal').style.display = '';
    document.getElementById('btn-trivia-next').style.display = 'none';
  }

  function showAnswerRevealed(msg) {
    const { correctIndex, distribution, isLast } = msg;

    // Highlight correct answer
    const optionEls = document.querySelectorAll('#trivia-options-display .trivia-option-display');
    optionEls.forEach((el, i) => {
      if (i === correctIndex) {
        el.classList.add('correct');
      } else {
        el.classList.add('dimmed');
      }
    });

    // Show distribution chart
    const total = distribution.reduce((a, b) => a + b, 0) || 1;
    const distHtml = distribution.map((count, i) => {
      const pct = Math.round((count / total) * 100);
      const isCorrect = i === correctIndex;
      return `<div class="trivia-dist-bar">
        <span class="trivia-dist-label" style="background:${OPTION_COLORS[i]}">${OPTION_LABELS[i]}</span>
        <div class="trivia-dist-fill" style="width:${pct}%;background:${OPTION_COLORS[i]};opacity:${isCorrect ? 1 : 0.4}"></div>
        <span class="trivia-dist-count">${count} (${pct}%)</span>
      </div>`;
    }).join('');
    document.getElementById('trivia-distribution').innerHTML = distHtml;
    document.getElementById('trivia-distribution').style.display = '';

    // Show next/finish button
    document.getElementById('btn-trivia-reveal').style.display = 'none';
    if (isLast) {
      document.getElementById('btn-trivia-next').textContent = '查看最終排名';
      document.getElementById('btn-trivia-next').style.display = '';
    } else {
      document.getElementById('btn-trivia-next').textContent = '下一題';
      document.getElementById('btn-trivia-next').style.display = '';
    }
  }

  window.triviaReveal = function() {
    wsSend({ type: 'host:revealAnswer' });
  };

  window.triviaNext = function() {
    wsSend({ type: 'host:nextQuestion' });
  };

  // === Register with platform ===
  registerGameHost({
    init() {
      loadQuestionsFromStorage();
      showScreen('screen-trivia-setup');
    },

    handleMessage(msg) {
      switch (msg.type) {
        case 's:hostQuestion':
          showQuestionScreen(msg);
          break;
        case 's:answersIn':
          document.getElementById('trivia-answered').textContent =
            `已作答：${msg.answeredCount} / ${msg.totalPlayers} 人`;
          break;
        case 's:answerRevealed':
          showAnswerRevealed(msg);
          break;
        case 's:gameOver':
          showScreen('screen-final');
          if (msg.rankings.length > 0) {
            document.getElementById('final-winner').innerHTML =
              `<div class="winner-crown">&#128081;</div>
               <div class="winner-name">${escapeHtml(msg.rankings[0].name)}</div>
               <div class="winner-score">${msg.rankings[0].score} 分</div>`;
          }
          renderLeaderboard('final-leaderboard', msg.rankings);
          break;
      }
    },

    onReset() {},
  });
})();
