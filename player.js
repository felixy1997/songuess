// === State ===
let ws = null;
let playerId = sessionStorage.getItem('songuess_playerId');
let playerName = sessionStorage.getItem('songuess_playerName') || '';
let totalScore = 0;

// === Screen ===
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

// === WebSocket ===
function connectWS() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${protocol}//${location.host}`);
  ws.onopen = () => {
    if (playerId) ws.send(JSON.stringify({ type: 'player:rejoin', playerId }));
  };
  ws.onmessage = (event) => handleMessage(JSON.parse(event.data));
  ws.onclose = () => setTimeout(connectWS, 2000);
}

function handleMessage(msg) {
  switch (msg.type) {
    case 's:joined':
      playerId = msg.playerId;
      playerName = msg.name;
      sessionStorage.setItem('songuess_playerId', playerId);
      sessionStorage.setItem('songuess_playerName', playerName);
      showScreen('screen-waiting');
      setWaiting('等待遊戲開始...', '主持人正在準備中');
      break;

    case 's:error':
      alert(msg.message);
      if (msg.message.includes('找不到')) {
        playerId = null;
        sessionStorage.removeItem('songuess_playerId');
        showScreen('screen-join');
      }
      break;

    case 's:phase':
      if (msg.phase === 'lobby') {
        showScreen('screen-waiting');
        setWaiting('等待遊戲開始...', '主持人正在準備中');
      }
      break;

    case 's:songStart':
      showScreen('screen-waiting');
      setWaiting(`第 ${msg.index + 1} / ${msg.total} 首`, `${msg.title}\n聽歌中，準備作答...`);
      document.getElementById('answer-progress').textContent = `第 ${msg.index + 1} / ${msg.total} 首`;
      document.getElementById('answer-score').textContent = `得分：${totalScore}`;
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
      // Update leaderboard on result screen if visible
      if (document.getElementById('screen-result').classList.contains('active')) {
        renderLeaderboard('result-leaderboard', msg.rankings);
      }
      break;

    case 's:gameOver':
      showFinal(msg.rankings);
      break;
  }
}

function setWaiting(title, subtitle) {
  document.getElementById('waiting-title').textContent = title;
  document.getElementById('waiting-msg').textContent = subtitle;
}

// === Join ===
function joinGame() {
  const name = document.getElementById('input-name').value.trim();
  if (!name) { alert('請輸入暱稱！'); return; }
  if (!ws || ws.readyState !== WebSocket.OPEN) { alert('連線中，請稍候再試...'); return; }
  ws.send(JSON.stringify({ type: 'player:join', name }));
}

document.getElementById('input-name').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') joinGame();
});

// === Blank Line (fill answer for one line) ===
function showBlankLine(msg) {
  showScreen('screen-answer');
  document.getElementById('answer-song-title').textContent = '';

  // Render single line with blanks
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

  // Auto-focus first blank
  const firstBlank = document.querySelector('.player-blank');
  if (firstBlank) setTimeout(() => firstBlank.focus(), 100);

  // Tab through with Enter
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

function submitAnswers() {
  const blanks = document.querySelectorAll('.player-blank');
  const answers = [];
  blanks.forEach(input => { answers.push(input.value.trim()); input.disabled = true; });

  document.getElementById('btn-submit').disabled = true;
  document.getElementById('btn-submit').textContent = '已提交';

  if (navigator.vibrate) navigator.vibrate(50);
  ws.send(JSON.stringify({ type: 'player:lineAnswer', answers }));
}

// === Line Result ===
function showLineResult(msg) {
  showScreen('screen-result');
  totalScore = msg.totalScore;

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

// === Final ===
function showFinal(rankings) {
  showScreen('screen-final');
  const myRanking = rankings.find(r => r.id === playerId);
  if (myRanking) {
    document.getElementById('final-my-rank').textContent = `第 ${myRanking.rank} 名`;
    document.getElementById('final-my-score').textContent = myRanking.score;
  }
  renderLeaderboard('final-leaderboard', rankings);
}

// === Leaderboard ===
function renderLeaderboard(containerId, rankings) {
  const container = document.getElementById(containerId);
  container.innerHTML = rankings.map((r, i) => {
    const medal = i === 0 ? '&#129351;' : i === 1 ? '&#129352;' : i === 2 ? '&#129353;' : `${r.rank}.`;
    const isMe = r.id === playerId;
    return `<div class="leaderboard-item ${isMe ? 'is-me' : ''} ${i < 3 ? 'top-three' : ''}">
      <span class="lb-rank">${medal}</span>
      <span class="lb-name">${escapeHtml(r.name)}${isMe ? ' (你)' : ''}</span>
      <span class="lb-score">${r.score} 分</span>
    </div>`;
  }).join('');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// === Init ===
connectWS();
if (playerName) document.getElementById('input-name').value = playerName;
