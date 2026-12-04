// Feeds YouTube's separate H.264 and AAC files to a <video> through Media Source Extensions,
// keeping only a short window buffered so multi-hour videos do not exhaust the TV's memory.
// ES5 only.
(function () {
  var AHEAD = 40;        // seconds to keep buffered in front of the playhead
  var BEHIND = 20;       // seconds to keep behind it
  var MAX_RETRIES = 4;
  var MAX_HOPS = 5;

  var session = null;

  // Returns [{ start, end, from, to }] (seconds and inclusive byte offsets) from a sidx box.
  function parseSidx(buffer, indexStart, indexEnd) {
    var view = new DataView(buffer);
    var at = indexStart;
    var version = view.getUint8(at + 8);
    var timescale = view.getUint32(at + 16);
    var time, offset;
    if (version === 0) {
      time = view.getUint32(at + 20);
      offset = view.getUint32(at + 24);
      at += 28;
    } else {
      time = view.getUint32(at + 20) * 4294967296 + view.getUint32(at + 24);
      offset = view.getUint32(at + 28) * 4294967296 + view.getUint32(at + 32);
      at += 36;
    }
    var count = view.getUint16(at + 2);
    at += 4;
    var from = indexEnd + 1 + offset;
    var segments = [];
    for (var i = 0; i < count; i++) {
      var size = view.getUint32(at) & 0x7fffffff;
      var duration = view.getUint32(at + 4);
      segments.push({ start: time / timescale, end: (time + duration) / timescale, from: from, to: from + size - 1 });
      time += duration;
      from += size;
      at += 12;
    }
    return segments;
  }

  function segmentAt(segments, seconds) {
    for (var i = 0; i < segments.length; i++) {
      if (seconds < segments[i].end) { return i; }
    }
    return segments.length;
  }

  function isBuffered(video, seconds) {
    for (var i = 0; i < video.buffered.length; i++) {
      if (seconds >= video.buffered.start(i) && seconds < video.buffered.end(i) - 0.5) { return true; }
    }
    return false;
  }

  function fail(current, message) {
    if (session !== current) { return; }
    var onError = current.onError;
    stop();
    onError(message);
  }

  function fetchRange(current, track, from, to, onData, attempt, hops) {
    var generation = track.generation;
    current.get(track.format.url + '&range=' + from + '-' + to + '&alr=yes', function (error, data, movedTo) {
      if (session !== current || track.generation !== generation) { return; }
      if (movedTo && (hops || 0) < MAX_HOPS) {
        // The media moved to another server: use it for this and every later request of the track.
        track.format.url = movedTo.replace(/&range=[^&]*/, '').replace(/&alr=yes/, '');
        return fetchRange(current, track, from, to, onData, attempt, (hops || 0) + 1);
      }
      if (movedTo) { error = 'media server keeps redirecting'; }
      if (error) {
        if ((attempt || 0) >= MAX_RETRIES) { return fail(current, error); }
        setTimeout(function () { fetchRange(current, track, from, to, onData, (attempt || 0) + 1); }, 1500);
        return;
      }
      onData(data);
    });
  }

  function append(current, track, data, onDone) {
    track.pending = { data: data, onDone: onDone };
    flush(current, track);
  }

  function flush(current, track) {
    if (!track.pending || track.buffer.updating) { return; }
    var pending = track.pending;
    try {
      track.buffer.appendBuffer(pending.data);
      track.pending = null;
      track.afterUpdate = pending.onDone;
    } catch (e) {
      if (e.name !== 'QuotaExceededError') { return fail(current, 'cannot append media: ' + e.name); }
      evict(current, track, 5);   // buffer full: drop more history, flush() runs again on updateend
    }
  }

  function evict(current, track, keep) {
    var buffered = track.buffer.buffered;
    var limit = current.video.currentTime - keep;
    if (track.buffer.updating || !buffered.length || buffered.start(0) >= limit - 10) { return false; }
    track.buffer.remove(0, limit);
    return true;
  }

  function pump(current, track) {
    if (session !== current || track.busy || track.buffer.updating || !track.segments) { return; }
    if (track.pending) { return flush(current, track); }
    if (evict(current, track, BEHIND)) { return; }
    var segment = track.segments[track.next];
    if (!segment) { return finish(current); }
    if (segment.start > current.video.currentTime + AHEAD) { return; }
    track.busy = true;
    fetchRange(current, track, segment.from, segment.to, function (data) {
      append(current, track, data, function () {
        track.busy = false;
        track.next++;
        pump(current, track);
      });
    });
  }

  function finish(current) {
    var source = current.source;
    for (var i = 0; i < current.tracks.length; i++) {
      var track = current.tracks[i];
      if (track.next < track.segments.length || track.buffer.updating) { return; }
    }
    if (source.readyState === 'open') { source.endOfStream(); }
  }

  function startTrack(current, format) {
    var track = { format: format, generation: 0, next: 0, busy: true, segments: null, pending: null, afterUpdate: null };
    track.buffer = current.source.addSourceBuffer(format.mimeType);
    track.buffer.addEventListener('updateend', function () {
      if (session !== current) { return; }
      var done = track.afterUpdate;
      track.afterUpdate = null;
      if (done) { done(); } else { pump(current, track); }
    });
    current.tracks.push(track);

    var indexStart = Number(format.indexRange.start);
    var indexEnd = Number(format.indexRange.end);
    fetchRange(current, track, 0, indexEnd, function (data) {
      try {
        track.segments = parseSidx(data, indexStart, indexEnd);
      } catch (e) {
        return fail(current, 'unreadable stream index');
      }
      append(current, track, data.slice(0, Number(format.initRange.end) + 1), function () {
        track.busy = false;
        pump(current, track);
      });
    });
  }

  function onSeeking(current) {
    var time = current.video.currentTime;
    if (isBuffered(current.video, time)) { return; }
    for (var i = 0; i < current.tracks.length; i++) {
      var track = current.tracks[i];
      if (!track.segments) { continue; }
      track.generation++;
      track.pending = null;
      track.afterUpdate = null;
      track.busy = false;
      track.next = segmentAt(track.segments, time);
      if (track.buffer.updating) { try { track.buffer.abort(); } catch (e) {} }
      pump(current, track);
    }
  }

  // stream: { video: format, audio: format, seconds }, get(url, onDone(error, ArrayBuffer))
  function start(video, stream, get, onError) {
    stop();
    var Source = window.MediaSource || window.WebKitMediaSource;
    if (!Source) { return onError('this TV has no Media Source support'); }

    var current = { video: video, source: new Source(), tracks: [], get: get, onError: onError };
    session = current;
    current.url = URL.createObjectURL(current.source);
    current.source.addEventListener('sourceopen', function () {
      if (session !== current || current.tracks.length) { return; }
      try {
        current.source.duration = stream.seconds;
        startTrack(current, stream.video);
        startTrack(current, stream.audio);
      } catch (e) {
        fail(current, 'TV rejected the stream format: ' + e.name);
      }
    });
    current.seeking = function () { onSeeking(current); };
    video.addEventListener('seeking', current.seeking);
    current.timer = setInterval(function () {
      for (var i = 0; i < current.tracks.length; i++) { pump(current, current.tracks[i]); }
    }, 1000);
    video.src = current.url;
    video.play();
  }

  function stop() {
    var current = session;
    if (!current) { return; }
    session = null;
    clearInterval(current.timer);
    current.video.removeEventListener('seeking', current.seeking);
    current.video.pause();
    current.video.removeAttribute('src');
    current.video.load();
    URL.revokeObjectURL(current.url);
  }

  window.Stream = { start: start, stop: stop, parseSidx: parseSidx };
})();
