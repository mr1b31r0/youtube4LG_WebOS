// ES5 only: webOS 2.x runs a Chrome 38 era engine (no fetch, arrow functions, let/const).
(function () {
  var BACKEND = window.BACKEND_URL;
  var KEY = { OK: 13, LEFT: 37, RIGHT: 39, PAUSE: 19, PLAY: 415, STOP: 413, REWIND: 412, FORWARD: 417, BACK: 461 };

  var video = document.getElementById('video');
  var panel = document.getElementById('panel');
  var statusBox = document.getElementById('status');
  var testButton = document.getElementById('test');
  var statusTimer = null;
  var active = false;
  var title = '';

  document.getElementById('backend').textContent = BACKEND;

  function showStatus(text, sticky) {
    clearTimeout(statusTimer);
    statusBox.textContent = text;
    statusBox.style.display = 'block';
    if (!sticky) {
      statusTimer = setTimeout(function () { statusBox.style.display = 'none'; }, 3000);
    }
  }

  function getJson(path, onDone) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', BACKEND + path);
    xhr.timeout = 60000;
    xhr.onload = function () {
      var reply = null;
      try { reply = JSON.parse(xhr.responseText); } catch (e) {}
      onDone(reply);
    };
    xhr.onerror = xhr.ontimeout = function () { onDone(null); };
    xhr.send();
  }

  function stop() {
    active = false;
    video.pause();
    video.removeAttribute('src');
    while (video.firstChild) { video.removeChild(video.firstChild); }
    video.load();
    panel.style.display = 'block';
    testButton.focus();
  }

  function play(id) {
    stop();
    showStatus('Finding stream for ' + id + '...', true);
    getJson('/api/resolve?v=' + encodeURIComponent(id), function (reply) {
      if (!reply) { showStatus('Backend not reachable at ' + BACKEND, true); return; }
      if (reply.error) { showStatus('Error: ' + reply.error, true); return; }
      title = reply.title;
      active = true;
      panel.style.display = 'none';
      testButton.blur();
      var source = document.createElement('source');
      source.src = BACKEND + reply.hls;
      source.type = 'application/x-mpegURL';
      video.appendChild(source);
      video.load();
      video.play();
      showStatus('Loading: ' + title, true);
    });
  }

  function seek(seconds) {
    video.currentTime = Math.max(0, video.currentTime + seconds);
    showStatus((seconds > 0 ? '+' : '') + seconds + ' s');
  }

  function mediaError() {
    if (!active) { return; }
    var code = video.error ? video.error.code : 'source rejected';
    stop();
    showStatus('Playback error (' + code + ') on: ' + title, true);
  }

  video.addEventListener('playing', function () { showStatus(title); });
  video.addEventListener('waiting', function () { if (active) { showStatus('Buffering...', true); } });
  video.addEventListener('ended', function () { stop(); showStatus('Finished: ' + title); });
  video.addEventListener('error', mediaError, true);

  testButton.addEventListener('click', function () { play(window.TEST_VIDEO_ID); });

  document.addEventListener('keydown', function (event) {
    var key = event.keyCode;
    if (!active) {
      if (key === KEY.BACK && window.PalmSystem && window.PalmSystem.platformBack) {
        window.PalmSystem.platformBack();
      }
      return;
    }
    if (key === KEY.OK) {
      if (video.paused) { video.play(); } else { video.pause(); showStatus('Paused', true); }
    } else if (key === KEY.PLAY) {
      video.play();
    } else if (key === KEY.PAUSE) {
      video.pause();
      showStatus('Paused', true);
    } else if (key === KEY.LEFT) {
      seek(-10);
    } else if (key === KEY.RIGHT) {
      seek(10);
    } else if (key === KEY.REWIND) {
      seek(-60);
    } else if (key === KEY.FORWARD) {
      seek(60);
    } else if (key === KEY.STOP || key === KEY.BACK) {
      stop();
    } else {
      return;
    }
    event.preventDefault();
  });

  setInterval(function () {
    getJson('/api/next', function (reply) {
      if (reply && reply.id) { play(reply.id); }
    });
  }, 2000);

  testButton.focus();
})();
