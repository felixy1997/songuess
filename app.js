// State
let songs = [];
let currentSongIndex = 0;
let score = 0;
let totalBlanks = 0;
let player = null;

// --- Screen management ---
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  if (id === 'screen-setup') renderSongList();
}

// --- Song management ---
function loadSongsFromStorage() {
  const saved = localStorage.getItem('songuess_songs');
  if (saved) {
    songs = JSON.parse(saved);
  }
}

function saveSongsToStorage() {
  localStorage.setItem('songuess_songs', JSON.stringify(songs));
}

function extractYoutubeId(url) {
  if (!url) return null;
  // Already an ID (no dots, no slashes)
  if (/^[\w-]{11}$/.test(url)) return url;
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([^&?\s]+)/,
    /youtube\.com\/shorts\/([^&?\s]+)/
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

function addSong() {
  const title = document.getElementById('input-title').value.trim();
  const url = document.getElementById('input-url').value.trim();
  const lyrics = document.getElementById('input-lyrics').value.trim();
  const answersRaw = document.getElementById('input-answers').value.trim();

  if (!title || !url || !lyrics || !answersRaw) {
    alert('請填寫所有欄位！');
    return;
  }

  const youtubeId = extractYoutubeId(url);
  if (!youtubeId) {
    alert('無法解析 YouTube 網址，請確認格式正確！');
    return;
  }

  const answers = answersRaw.split(/[,，]/).map(a => a.trim()).filter(Boolean);
  const blankCount = (lyrics.match(/___/g) || []).length;

  if (answers.length !== blankCount) {
    alert(`歌詞中有 ${blankCount} 個填空，但你提供了 ${answers.length} 個答案，請確認數量一致！`);
    return;
  }

  songs.push({ title, youtubeId, lyrics, answers });
  saveSongsToStorage();
  renderSongList();

  // Clear form
  document.getElementById('input-title').value = '';
  document.getElementById('input-url').value = '';
  document.getElementById('input-lyrics').value = '';
  document.getElementById('input-answers').value = '';
}

function removeSong(index) {
  songs.splice(index, 1);
  saveSongsToStorage();
  renderSongList();
}

function renderSongList() {
  const container = document.getElementById('song-list');
  if (songs.length === 0) {
    container.innerHTML = '<p style="text-align:center;color:#ad1457;">尚未新增歌曲，請新增或載入範例歌曲。</p>';
    return;
  }
  container.innerHTML = songs.map((s, i) => `
    <div class="song-item">
      <div>
        <div class="song-item-info">${i + 1}. ${s.title}</div>
        <div class="song-item-blanks">${s.answers.length} 個填空</div>
      </div>
      <button onclick="removeSong(${i})">刪除</button>
    </div>
  `).join('');
}

function loadDemo() {
  songs = [...DEMO_SONGS];
  saveSongsToStorage();
  renderSongList();
}

function exportSongs() {
  if (songs.length === 0) {
    alert('目前沒有歌曲可匯出！');
    return;
  }
  const blob = new Blob([JSON.stringify(songs, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'songuess_songs.json';
  a.click();
  URL.revokeObjectURL(url);
}

function importSongsPrompt() {
  document.getElementById('import-file').click();
}

function importSongs(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function (e) {
    try {
      const data = JSON.parse(e.target.result);
      if (!Array.isArray(data)) throw new Error();
      songs = data;
      saveSongsToStorage();
      renderSongList();
      alert('匯入成功！');
    } catch {
      alert('檔案格式錯誤，請確認是正確的 JSON 檔案。');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

// --- YouTube Player ---
function loadVideo(youtubeId) {
  const wrapper = document.getElementById('youtube-player');
  wrapper.innerHTML = `<iframe
    src="https://www.youtube.com/embed/${youtubeId}?rel=0&modestbranding=1"
    frameborder="0"
    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
    allowfullscreen
    style="width:100%;height:100%;position:absolute;top:0;left:0;">
  </iframe>`;
}

// --- Game logic ---
function startGame() {
  if (songs.length === 0) {
    alert('請先設定歌曲清單！');
    showScreen('screen-setup');
    return;
  }

  currentSongIndex = 0;
  score = 0;
  totalBlanks = 0;
  showScreen('screen-game');
  loadCurrentSong();
}

function loadCurrentSong() {
  const song = songs[currentSongIndex];

  document.getElementById('game-progress').textContent =
    `第 ${currentSongIndex + 1} / ${songs.length} 首`;
  document.getElementById('game-score').textContent = `得分：${score}`;
  document.getElementById('game-song-title').textContent = song.title;

  // Render lyrics with blanks
  let blankIndex = 0;
  const lyricsHtml = song.lyrics.split('\n').map(line => {
    const parts = line.split('___');
    let lineHtml = '';
    parts.forEach((part, i) => {
      lineHtml += escapeHtml(part);
      if (i < parts.length - 1) {
        const width = Math.max(song.answers[blankIndex].length * 18, 80);
        lineHtml += `<input type="text" class="lyrics-blank" data-index="${blankIndex}" style="width:${width}px" autocomplete="off">`;
        blankIndex++;
      }
    });
    return `<div class="lyrics-line">${lineHtml}</div>`;
  }).join('');

  document.getElementById('lyrics-display').innerHTML = lyricsHtml;

  // Reset buttons
  document.getElementById('btn-check').style.display = '';
  document.getElementById('btn-reveal').style.display = '';
  document.getElementById('btn-next').style.display = 'none';

  // Load video
  loadVideo(song.youtubeId);
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function checkAnswers() {
  const song = songs[currentSongIndex];
  const blanks = document.querySelectorAll('.lyrics-blank');
  let songCorrect = 0;

  blanks.forEach((input, i) => {
    const userAnswer = input.value.trim().toLowerCase();
    const correctAnswer = song.answers[i].toLowerCase();
    input.disabled = true;

    if (userAnswer === correctAnswer) {
      input.classList.add('correct');
      songCorrect++;
      score++;
    } else {
      input.classList.add('wrong');
    }
  });

  totalBlanks += song.answers.length;
  document.getElementById('game-score').textContent = `得分：${score}`;

  // Show next button
  document.getElementById('btn-check').style.display = 'none';
  document.getElementById('btn-next').style.display = '';
}

function revealAnswers() {
  const song = songs[currentSongIndex];
  const blanks = document.querySelectorAll('.lyrics-blank');

  blanks.forEach((input, i) => {
    input.value = song.answers[i];
    input.disabled = true;
    if (!input.classList.contains('correct') && !input.classList.contains('wrong')) {
      input.classList.add('revealed');
    }
  });
}

function nextSong() {
  currentSongIndex++;
  if (currentSongIndex >= songs.length) {
    showResult();
    return;
  }
  loadCurrentSong();
}

function showResult() {
  document.getElementById('final-score').textContent = score;
  document.getElementById('final-total').textContent = totalBlanks;

  const pct = totalBlanks > 0 ? score / totalBlanks : 0;
  let msg = '';
  if (pct === 1) msg = '滿分！你是歌神！🎤✨';
  else if (pct >= 0.8) msg = '太厲害了！幾乎全對！🎉';
  else if (pct >= 0.5) msg = '不錯喔！你很會唱歌呢！👏';
  else if (pct >= 0.2) msg = '再接再厲！多聽幾次就會了！💪';
  else msg = '沒關係，重點是開心！🥳';

  document.getElementById('result-message').textContent = msg;
  showScreen('screen-result');

  // Clear player
  document.getElementById('youtube-player').innerHTML = '';
}

// --- Init ---
loadSongsFromStorage();
