// === Song Guess — Host Game Module ===

(function() {
  // === State ===
  let songs = [];
  let currentSongIndex = 0;
  let gamePlayer = null;
  let calibratePlayerObj = null;
  let ytReady = false;
  let calibratingSongIndex = -1;
  let calibrateTimestamps = [];
  let calibrateTimerInterval = null;

  let songLines = [];
  let blankLineIndices = [];
  let currentBlankStep = 0;
  let pauseCheckInterval = null;

  // === YouTube IFrame API ===
  function loadYouTubeAPI() {
    return new Promise(resolve => {
      if (ytReady) { resolve(); return; }
      if (window.YT && window.YT.Player) { ytReady = true; resolve(); return; }
      window.onYouTubeIframeAPIReady = () => { ytReady = true; resolve(); };
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    });
  }

  function createPlayer(elementId, videoId, onReady) {
    return new YT.Player(elementId, {
      videoId,
      playerVars: { autoplay: 0, rel: 0, modestbranding: 1, controls: 1 },
      events: { onReady: onReady || (() => {}) }
    });
  }

  // === Song Management ===
  function loadSongsFromStorage() {
    const saved = localStorage.getItem('songuess_songs');
    if (saved) songs = JSON.parse(saved);
    renderSongList();
  }

  function saveSongsToStorage() {
    localStorage.setItem('songuess_songs', JSON.stringify(songs));
  }

  function extractYoutubeId(url) {
    if (!url) return null;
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

  // Exposed globally for onclick handlers in HTML
  window.addSong = function() {
    const title = document.getElementById('input-title').value.trim();
    const url = document.getElementById('input-url').value.trim();
    const lyrics = document.getElementById('input-lyrics').value.trim();
    const answersRaw = document.getElementById('input-answers').value.trim();

    if (!title || !url || !lyrics || !answersRaw) { alert('請填寫所有欄位！'); return; }

    const youtubeId = extractYoutubeId(url);
    if (!youtubeId) { alert('無法解析 YouTube 網址！'); return; }

    const answers = answersRaw.split(/[,，]/).map(a => a.trim()).filter(Boolean);
    const blankCount = (lyrics.match(/___/g) || []).length;
    if (answers.length !== blankCount) {
      alert(`歌詞中有 ${blankCount} 個填空，但你提供了 ${answers.length} 個答案！`);
      return;
    }

    const lines = lyrics.split('\n');
    songs.push({ title, youtubeId, lyrics, answers, timestamps: new Array(lines.length).fill(null) });
    saveSongsToStorage();
    renderSongList();

    document.getElementById('input-title').value = '';
    document.getElementById('input-url').value = '';
    document.getElementById('input-lyrics').value = '';
    document.getElementById('input-answers').value = '';
  };

  window.removeSong = function(index) {
    songs.splice(index, 1);
    saveSongsToStorage();
    renderSongList();
  };

  function renderSongList() {
    const container = document.getElementById('song-list');
    if (songs.length === 0) {
      container.innerHTML = '<p style="text-align:center;color:#ad1457;">尚未新增歌曲。</p>';
      return;
    }
    container.innerHTML = songs.map((s, i) => {
      const hasTimestamps = s.timestamps && s.timestamps.every(t => t !== null);
      const statusText = hasTimestamps ? '<span style="color:#4caf50">已校準</span>' : '<span style="color:#ff9800">未校準</span>';
      return `<div class="song-item">
        <div>
          <div class="song-item-info">${i + 1}. ${escapeHtml(s.title)}</div>
          <div class="song-item-blanks">${s.answers.length} 個填空 | ${statusText}</div>
        </div>
        <div style="display:flex;gap:8px;">
          <button onclick="startCalibrate(${i})">校準</button>
          <button onclick="removeSong(${i})">刪除</button>
        </div>
      </div>`;
    }).join('');
  }

  window.loadDemo = function() {
    songs = JSON.parse(JSON.stringify(DEMO_SONGS));
    saveSongsToStorage();
    renderSongList();
  };

  window.exportSongs = function() {
    if (songs.length === 0) { alert('沒有歌曲可匯出！'); return; }
    const blob = new Blob([JSON.stringify(songs, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'songuess_songs.json';
    a.click();
  };

  window.importSongsPrompt = function() { document.getElementById('import-file').click(); };

  window.importSongs = function(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
      try {
        const data = JSON.parse(e.target.result);
        if (!Array.isArray(data)) throw new Error();
        songs = data;
        saveSongsToStorage();
        renderSongList();
        alert('匯入成功！');
      } catch { alert('檔案格式錯誤！'); }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  // === Calibration Mode ===
  window.startCalibrate = async function(songIndex) {
    calibratingSongIndex = songIndex;
    const song = songs[songIndex];
    const lines = song.lyrics.split('\n');
    calibrateTimestamps = song.timestamps && song.timestamps.length === lines.length
      ? [...song.timestamps]
      : new Array(lines.length).fill(null);

    showScreen('screen-calibrate');
    document.getElementById('calibrate-title').textContent = `校準：${song.title}`;

    const container = document.getElementById('calibrate-lines');
    container.innerHTML = lines.map((line, i) => {
      const hasBlank = line.includes('___');
      const timeStr = calibrateTimestamps[i] !== null ? formatTime(calibrateTimestamps[i]) : '--:--.--';
      return `<div class="calibrate-line-item ${hasBlank ? 'has-blank' : ''}" id="cal-line-${i}">
        <button class="btn btn-secondary cal-mark-btn" onclick="markTimestamp(${i})">標記</button>
        <span class="cal-time" id="cal-time-${i}">${timeStr}</span>
        <span class="cal-lyric">${escapeHtml(line)}</span>
      </div>`;
    }).join('');

    await loadYouTubeAPI();
    if (calibratePlayerObj) { calibratePlayerObj.destroy(); calibratePlayerObj = null; }
    document.getElementById('calibrate-video-wrapper').innerHTML = '<div id="calibrate-player"></div>';

    calibratePlayerObj = createPlayer('calibrate-player', song.youtubeId, () => {
      if (calibrateTimerInterval) clearInterval(calibrateTimerInterval);
      calibrateTimerInterval = setInterval(updateCalibrateTime, 100);
    });
  };

  function updateCalibrateTime() {
    if (!calibratePlayerObj || !calibratePlayerObj.getCurrentTime) return;
    const t = calibratePlayerObj.getCurrentTime();
    document.getElementById('calibrate-time').textContent = formatTime(t);
  }

  window.markTimestamp = function(lineIndex) {
    if (!calibratePlayerObj || !calibratePlayerObj.getCurrentTime) return;
    const t = calibratePlayerObj.getCurrentTime();
    calibrateTimestamps[lineIndex] = Math.round(t * 10) / 10;
    document.getElementById(`cal-time-${lineIndex}`).textContent = formatTime(t);
    document.getElementById(`cal-line-${lineIndex}`).classList.add('marked');
  };

  window.calibratePlay = function() { if (calibratePlayerObj) calibratePlayerObj.playVideo(); };
  window.calibratePause = function() { if (calibratePlayerObj) calibratePlayerObj.pauseVideo(); };
  window.calibrateRestart = function() {
    if (calibratePlayerObj) { calibratePlayerObj.seekTo(0); calibratePlayerObj.playVideo(); }
  };

  window.saveCalibration = function() {
    const hasNulls = calibrateTimestamps.some(t => t === null);
    if (hasNulls) {
      if (!confirm('有些行尚未標記時間，確定要儲存嗎？（未標記的行將無法正確暫停）')) return;
    }
    songs[calibratingSongIndex].timestamps = [...calibrateTimestamps];
    saveSongsToStorage();

    if (calibrateTimerInterval) { clearInterval(calibrateTimerInterval); calibrateTimerInterval = null; }
    if (calibratePlayerObj) { calibratePlayerObj.destroy(); calibratePlayerObj = null; }
    document.getElementById('calibrate-video-wrapper').innerHTML = '<div id="calibrate-player"></div>';

    showScreen('screen-setup');
    renderSongList();
  };

  window.cancelCalibration = function() {
    if (calibrateTimerInterval) { clearInterval(calibrateTimerInterval); calibrateTimerInterval = null; }
    if (calibratePlayerObj) { calibratePlayerObj.destroy(); calibratePlayerObj = null; }
    document.getElementById('calibrate-video-wrapper').innerHTML = '<div id="calibrate-player"></div>';
    showScreen('screen-setup');
  };

  function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
  }

  // === Start Multiplayer (called by setup UI) ===
  window.startSongGuessMultiplayer = function() {
    const uncalibrated = songs.filter(s => !s.timestamps || s.timestamps.some(t => t === null));
    if (uncalibrated.length > 0) {
      if (!confirm(`有 ${uncalibrated.length} 首歌尚未完成校準，未校準的歌無法自動暫停。確定繼續？`)) return;
    }
    if (songs.length === 0) { alert('請先新增歌曲！'); return; }
    startMultiplayer({ songs });
  };

  // === Game Screen ===
  async function showGameScreen(songIndex) {
    const song = songs[songIndex];
    showScreen('screen-game');

    document.getElementById('game-progress').textContent = `第 ${songIndex + 1} / ${songs.length} 首`;
    document.getElementById('game-song-title').textContent = song.title;
    updateAnswerCount(0, 0);

    songLines = song.lyrics.split('\n');
    blankLineIndices = [];
    songLines.forEach((line, i) => {
      if (line.includes('___')) blankLineIndices.push(i);
    });
    currentBlankStep = 0;

    const lyricsHtml = songLines.map((line, i) => {
      return `<div class="lyrics-line host-lyric-line" id="host-line-${i}" data-state="upcoming">
        <span class="line-text">${renderLinePlain(line)}</span>
      </div>`;
    }).join('');
    document.getElementById('lyrics-display').innerHTML = lyricsHtml;

    await loadYouTubeAPI();
    const wrapper = document.getElementById('youtube-player');
    wrapper.parentElement.innerHTML = '<div id="youtube-player"></div>';

    gamePlayer = createPlayer('youtube-player', song.youtubeId, () => {
      gamePlayer.playVideo();
      startPauseMonitor();
    });

    hideAllGameButtons();
  }

  function renderLinePlain(line) {
    const parts = line.split('___');
    return parts.map((part, i) => {
      let html = escapeHtml(part);
      if (i < parts.length - 1) {
        html += '<span class="lyrics-blank-display">？</span>';
      }
      return html;
    }).join('');
  }

  function renderLineWithAnswers(line, answers, startIdx) {
    const parts = line.split('___');
    let idx = startIdx;
    return parts.map((part, i) => {
      let html = escapeHtml(part);
      if (i < parts.length - 1) {
        html += `<span class="lyrics-blank-answer">${escapeHtml(answers[idx])}</span>`;
        idx++;
      }
      return html;
    }).join('');
  }

  // === Pause Monitor ===
  function startPauseMonitor() {
    if (pauseCheckInterval) clearInterval(pauseCheckInterval);
    pauseCheckInterval = setInterval(checkForPause, 100);
  }

  function stopPauseMonitor() {
    if (pauseCheckInterval) { clearInterval(pauseCheckInterval); pauseCheckInterval = null; }
  }

  function checkForPause() {
    if (!gamePlayer || !gamePlayer.getCurrentTime) return;
    if (currentBlankStep >= blankLineIndices.length) {
      stopPauseMonitor();
      return;
    }

    const song = songs[currentSongIndex];
    const blankLineIdx = blankLineIndices[currentBlankStep];
    const timestamp = song.timestamps ? song.timestamps[blankLineIdx] : null;
    if (timestamp === null) return;

    const currentTime = gamePlayer.getCurrentTime();
    const pauseAt = timestamp - 0.5;

    if (currentTime >= pauseAt) {
      gamePlayer.pauseVideo();
      stopPauseMonitor();
      onPausedForBlank(blankLineIdx);
    }
  }

  function onPausedForBlank(lineIndex) {
    const lineEl = document.getElementById(`host-line-${lineIndex}`);
    if (lineEl) {
      lineEl.dataset.state = 'active';
      lineEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    for (let i = 0; i < lineIndex; i++) {
      const el = document.getElementById(`host-line-${i}`);
      if (el && el.dataset.state === 'upcoming') el.dataset.state = 'played';
    }
    wsSend({ type: 'host:pausedOnLine', lineIndex });
    hideAllGameButtons();
    document.getElementById('btn-reveal-line').style.display = '';
    document.getElementById('game-answered').textContent = '已作答：0 / ? 人';
  }

  function updateAnswerCount(answered, total) {
    const el = document.getElementById('game-answered');
    if (el && answered !== null && answered !== undefined) {
      el.textContent = `已作答：${answered} / ${total} 人`;
    }
  }

  // === Host Actions ===
  window.hostRevealLine = function() {
    const lineIndex = blankLineIndices[currentBlankStep];
    wsSend({ type: 'host:revealLine', lineIndex });
  };

  function onLineRevealed(msg) {
    const { lineIndex } = msg;
    const lineEl = document.getElementById(`host-line-${lineIndex}`);
    if (lineEl) {
      const song = songs[currentSongIndex];
      let answerIdx = 0;
      for (let i = 0; i < songLines.length; i++) {
        if (i === lineIndex) break;
        answerIdx += (songLines[i].match(/___/g) || []).length;
      }
      lineEl.querySelector('.line-text').innerHTML = renderLineWithAnswers(songLines[lineIndex], song.answers, answerIdx);
      lineEl.dataset.state = 'revealed';
    }

    currentBlankStep++;
    hideAllGameButtons();

    if (currentBlankStep >= blankLineIndices.length) {
      document.getElementById('btn-next-song').style.display = '';
    } else {
      document.getElementById('btn-resume').style.display = '';
    }
  }

  window.hostResume = function() {
    hideAllGameButtons();
    if (gamePlayer) {
      gamePlayer.playVideo();
      startPauseMonitor();
    }
    wsSend({ type: 'host:resume' });
  };

  window.hostNext = function() {
    stopPauseMonitor();
    if (gamePlayer) { gamePlayer.destroy(); gamePlayer = null; }
    const vw = document.querySelector('#screen-game .video-wrapper');
    if (vw) vw.innerHTML = '<div id="youtube-player"></div>';
    wsSend({ type: 'host:next' });
  };

  function hideAllGameButtons() {
    document.getElementById('btn-reveal-line').style.display = 'none';
    document.getElementById('btn-resume').style.display = 'none';
    document.getElementById('btn-next-song').style.display = 'none';
  }

  // === Leaderboard ===
  function showSongLeaderboard(rankings, isLast) {
    showScreen('screen-leaderboard');
    document.getElementById('leaderboard-title').textContent = `第 ${currentSongIndex + 1} 首排行榜`;
    renderLeaderboard('leaderboard-list', rankings);

    document.getElementById('lb-btn-next').style.display = isLast ? 'none' : '';
    document.getElementById('lb-btn-restart').style.display = isLast ? '' : 'none';
    if (isLast) {
      document.getElementById('lb-btn-restart').textContent = '查看最終排名';
      document.getElementById('lb-btn-restart').onclick = () => {
        wsSend({ type: 'host:next' });
      };
    }
  }

  function showFinalResult(rankings) {
    showScreen('screen-final');
    if (rankings.length > 0) {
      document.getElementById('final-winner').innerHTML =
        `<div class="winner-crown">&#128081;</div>
         <div class="winner-name">${escapeHtml(rankings[0].name)}</div>
         <div class="winner-score">${rankings[0].score} 分</div>`;
    }
    renderLeaderboard('final-leaderboard', rankings);
  }

  // === Register with platform ===
  registerGameHost({
    init() {
      loadSongsFromStorage();
      showScreen('screen-setup');
    },

    handleMessage(msg) {
      switch (msg.type) {
        case 's:phase':
          if (msg.phase === 'playing') {
            currentSongIndex = msg.songIndex;
            showGameScreen(currentSongIndex);
          }
          break;
        case 's:answersIn':
          updateAnswerCount(msg.answeredCount, msg.totalPlayers);
          break;
        case 's:lineRevealed':
          onLineRevealed(msg);
          break;
        case 's:songLeaderboard':
          showSongLeaderboard(msg.rankings, msg.isLast);
          break;
        case 's:gameOver':
          showFinalResult(msg.rankings);
          break;
      }
    },

    onReset() {
      // Could reset game state if needed
    },
  });
})();
