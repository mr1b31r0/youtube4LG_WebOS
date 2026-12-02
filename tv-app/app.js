// ES5 only: webOS 2.x runs a Chrome 38 era engine (no fetch, arrow functions, let/const).
(function () {
  var KEY = {
    OK: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
    PAUSE: 19, PLAY: 415, STOP: 413, REWIND: 412, FORWARD: 417, BACK: 461
  };
  var ROWS_VISIBLE = 8;

  var video = document.getElementById('video');
  var browse = document.getElementById('browse');
  var form = document.getElementById('search-form');
  var query = document.getElementById('query');
  var results = document.getElementById('results');
  var statusBox = document.getElementById('status');

  var videos = [{ id: 'aqz-KE-bpKQ', title: 'Test video: Big Buck Bunny', channel: 'Blender', length: '10:35' }];
  var focused = 0;
  var playing = false;
  var title = '';
  var statusTimer = null;

  function showStatus(text, sticky) {
    clearTimeout(statusTimer);
    statusBox.textContent = text;
    statusBox.style.display = 'block';
    if (!sticky) {
      statusTimer = setTimeout(function () { statusBox.style.display = 'none'; }, 3000);
    }
  }

  // focused === -1 means the search box has focus.
  function setFocus(index) {
    focused = Math.max(-1, Math.min(videos.length - 1, index));
    if (focused === -1) { query.focus(); } else { query.blur(); }
    for (var i = 0; i < results.children.length; i++) {
      results.children[i].className = i === focused ? 'row focused' : 'row';
    }
    var first = Math.max(0, focused - ROWS_VISIBLE + 1);
    results.scrollTop = results.children.length ? results.children[first].offsetTop - results.offsetTop : 0;
  }

  function addRow(item, index) {
    var row = document.createElement('div');
    var name = document.createElement('div');
    var meta = document.createElement('div');
    name.className = 'title';
    name.textContent = item.title;
    meta.className = 'meta';
    meta.textContent = item.length + (item.channel ? '  -  ' + item.channel : '');
    row.appendChild(name);
    row.appendChild(meta);
    row.addEventListener('mouseover', function () { setFocus(index); });
    row.addEventListener('click', function () { play(item); });
    results.appendChild(row);
  }

  function renderResults(keepTyping) {
    results.innerHTML = '';
    for (var i = 0; i < videos.length; i++) { addRow(videos[i], i); }
    setFocus(videos.length && !keepTyping ? 0 : -1);
  }

  function stop() {
    playing = false;
    window.Stream.stop();
    browse.style.display = 'block';
  }

  function play(item) {
    showStatus('Finding stream: ' + item.title, true);
    window.YouTube.resolve(item.id, function (error, stream) {
      if (error) { showStatus('Cannot play: ' + error, true); return; }
      title = stream.title;
      playing = true;
      browse.style.display = 'none';
      query.blur();
      showStatus('Loading ' + stream.video.qualityLabel + ': ' + title, true);
      window.Stream.start(video, stream, window.YouTube.getBytes, function (message) {
        playing = false;
        browse.style.display = 'block';
        showStatus('Playback stopped: ' + message, true);
      });
    });
  }

  function seek(seconds) {
    video.currentTime = Math.max(0, video.currentTime + seconds);
    showStatus((seconds > 0 ? '+' : '') + seconds + ' s');
  }

  video.addEventListener('playing', function () { showStatus(title); });
  video.addEventListener('waiting', function () { if (playing) { showStatus('Buffering...', true); } });
  video.addEventListener('ended', function () { stop(); showStatus('Finished: ' + title); });
  video.addEventListener('error', function () {
    if (!playing) { return; }
    var code = video.error ? video.error.code : '?';
    stop();
    showStatus('Playback error (code ' + code + '): ' + title, true);
  });

  var lastSearch = '';
  var searchTimer = null;

  function runSearch() {
    clearTimeout(searchTimer);
    var text = query.value.replace(/^\s+|\s+$/g, '');
    if (!text || text === lastSearch) { return; }
    lastSearch = text;
    showStatus('Searching: ' + text, true);
    window.YouTube.search(text, function (error, found) {
      if (error) { lastSearch = ''; showStatus('Search failed: ' + error, true); return; }
      if (text !== lastSearch) { return; }
      videos = found;
      renderResults(document.activeElement === query);
      showStatus(found.length + ' results - press down to choose');
    });
  }

  // The TV keyboard's Enter does not reliably submit the form, so also search once typing pauses.
  form.addEventListener('submit', function (event) { event.preventDefault(); runSearch(); });
  query.addEventListener('change', runSearch);
  query.addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 1500);
  });

  function playerKey(key) {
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
      return false;
    }
    return true;
  }

  function browseKey(key) {
    if (key === KEY.DOWN) {
      setFocus(focused + 1);
    } else if (key === KEY.UP) {
      setFocus(focused - 1);
    } else if (key === KEY.OK && focused >= 0) {
      play(videos[focused]);
    } else if (key === KEY.OK) {
      runSearch();
    } else if (key === KEY.BACK) {
      if (window.PalmSystem && window.PalmSystem.platformBack) { window.PalmSystem.platformBack(); }
    } else {
      return false;
    }
    return true;
  }

  document.addEventListener('keydown', function (event) {
    var handled = playing ? playerKey(event.keyCode) : browseKey(event.keyCode);
    if (handled) { event.preventDefault(); }
  });

  renderResults();
})();
