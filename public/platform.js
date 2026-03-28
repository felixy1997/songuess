// === Songuess Platform — Shared Utilities ===

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

function renderLeaderboard(containerId, rankings, myPlayerId) {
  const container = document.getElementById(containerId);
  container.innerHTML = rankings.map((r, i) => {
    const medal = i === 0 ? '&#129351;' : i === 1 ? '&#129352;' : i === 2 ? '&#129353;' : `${r.rank}.`;
    const isMe = myPlayerId && r.id === myPlayerId;
    return `<div class="leaderboard-item ${isMe ? 'is-me' : ''} ${i < 3 ? 'top-three' : ''}">
      <span class="lb-rank">${medal}</span>
      <span class="lb-name">${escapeHtml(r.name)}${isMe ? ' (你)' : ''}</span>
      <span class="lb-score">${r.score} 分</span>
    </div>`;
  }).join('');
}

// Dynamic script loader
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = reject;
    document.body.appendChild(script);
  });
}

function loadScripts(srcs) {
  return Promise.all(srcs.map(loadScript));
}
