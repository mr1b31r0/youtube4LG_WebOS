const videoPlayer = document.getElementById('video-player');
const urlInput = document.getElementById('url-input');
const playBtn = document.getElementById('play-btn');
const fullscreenBtn = document.getElementById('fullscreen-btn');
const loadingEl = document.getElementById('loading');
const statusEl = document.getElementById('status');
const playerContainer = document.getElementById('player-container');

function updateStatus(msg) {
  statusEl.textContent = msg;
}

function showLoading(show) {
  loadingEl.classList.toggle('hidden', !show);
}

function extractVideoId(input) {
  if (!input) return null;

  // Direct video ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) {
    return input;
  }

  // youtube.com/watch?v=...
  let match = input.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (match) return match[1];

  return null;
}

async function playVideo(input) {
  const videoId = extractVideoId(input);
  if (!videoId) {
    updateStatus('Invalid URL or video ID');
    return;
  }

  showLoading(true);
  updateStatus('Fetching stream...');

  try {
    const response = await fetch(`/api/stream?v=${videoId}`);
    const data = await response.json();

    if (data.error) {
      updateStatus('Error: ' + data.error);
      showLoading(false);
      return;
    }

    videoPlayer.src = data.url;
    videoPlayer.play();
    updateStatus('Playing');
    showLoading(false);
  } catch (err) {
    updateStatus('Error: ' + err.message);
    showLoading(false);
  }
}

// Event listeners
playBtn.addEventListener('click', () => {
  const input = urlInput.value.trim();
  if (input) playVideo(input);
});

urlInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    playBtn.click();
  }
});

fullscreenBtn.addEventListener('click', () => {
  if (playerContainer.requestFullscreen) {
    playerContainer.requestFullscreen();
  }
});

// Keyboard controls
document.addEventListener('keydown', (e) => {
  if (!videoPlayer.src) return;

  switch(e.key || e.keyCode) {
    case ' ': case 32:
      if (videoPlayer.paused) videoPlayer.play();
      else videoPlayer.pause();
      e.preventDefault();
      break;
    case 'ArrowUp': case 38:
      videoPlayer.volume = Math.min(1, videoPlayer.volume + 0.1);
      e.preventDefault();
      break;
    case 'ArrowDown': case 40:
      videoPlayer.volume = Math.max(0, videoPlayer.volume - 0.1);
      e.preventDefault();
      break;
    case 'ArrowRight': case 39:
      videoPlayer.currentTime += 5;
      e.preventDefault();
      break;
    case 'ArrowLeft': case 37:
      videoPlayer.currentTime -= 5;
      e.preventDefault();
      break;
    case 'f': case 70:
      if (playerContainer.requestFullscreen) {
        playerContainer.requestFullscreen();
      }
      e.preventDefault();
      break;
  }
});

// Auto-play from URL param
const params = new URLSearchParams(window.location.search);
if (params.has('v')) {
  playVideo(params.get('v'));
}

updateStatus('Ready. Enter YouTube URL or video ID.');
