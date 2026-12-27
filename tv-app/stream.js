// Feeds YouTube's separate H.264 and AAC files to a <video> through Media Source Extensions,
// keeping only a short window buffered so multi-hour videos do not exhaust the TV's memory.
// Recorded videos are read by byte range from an index; live streams are read one numbered
// segment at a time, a few segments behind the broadcast.
// ES5 only.
(function () {
  var AHEAD = 40;        // seconds to keep buffered in front of the playhead
  var BEHIND = 20;       // seconds to keep behind it
  var MAX_RETRIES = 4;
  var MAX_HOPS = 5;
  var LIVE_BEHIND = 3;   // segments to start behind the live edge, so there is something buffered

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

  // ---------- live ----------

  function fourcc(bytes, at) {
    return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  }

  function uint32(bytes, at) {
    return bytes[at] * 16777216 + bytes[at + 1] * 65536 + bytes[at + 2] * 256 + bytes[at + 3];
  }

  function indexOfText(bytes, text, limit) {
    var end = Math.min(bytes.length, limit) - text.length;
    for (var i = 0; i <= end; i++) {
      var j = 0;
      while (j < text.length && bytes[i + j] === text.charCodeAt(j)) { j++; }
      if (j === text.length) { return i; }
    }
    return -1;
  }

  // A live segment is a complete little file: ftyp moov emsg moof mdat. Returns { seq, time } read
  // from it: its sequence number (YouTube writes it as text in the emsg box) and start time in seconds.
  function describeLiveSegment(buffer) {
    var bytes = new Uint8Array(buffer);
    var head = 8192;
    var info = { seq: null, time: null };
    var at = indexOfText(bytes, 'Sequence-Number: ', head);
    if (at >= 0) {
      var digits = '';
      for (at += 17; bytes[at] >= 48 && bytes[at] <= 57; at++) { digits += String.fromCharCode(bytes[at]); }
      if (digits) { info.seq = Number(digits); }
    }
    var mdhd = indexOfText(bytes, 'mdhd', head);
    var tfdt = indexOfText(bytes, 'tfdt', head);
    if (mdhd >= 0 && tfdt >= 0) {
      var timescale = bytes[mdhd + 4] === 1 ? uint32(bytes, mdhd + 24) : uint32(bytes, mdhd + 16);
      var ticks = bytes[tfdt + 4] === 1 ? uint32(bytes, tfdt + 8) * 4294967296 + uint32(bytes, tfdt + 12) : uint32(bytes, tfdt + 8);
      if (timescale) { info.time = ticks / timescale; }
    }
    return info;
  }

  // Keeps only the boxes an old MP4 parser is sure to know: the header once, then moof + mdat.
  function trimLiveSegment(buffer, keepHeader) {
    var bytes = new Uint8Array(buffer);
    var parts = [];
    var total = 0;
    var at = 0;
    while (at + 8 <= bytes.length) {
      var size = uint32(bytes, at);
      var type = fourcc(bytes, at + 4);
      if (size < 8 || at + size > bytes.length) { return buffer; }   // unexpected layout: pass it through
      var isHeader = type === 'ftyp' || type === 'moov';
      if (type === 'moof' || type === 'mdat' || (isHeader && keepHeader)) {
        parts.push(bytes.subarray(at, at + size));
        total += size;
      }
      at += size;
    }
    if (at !== bytes.length || !parts.length) { return buffer; }
    var out = new Uint8Array(total);
    var to = 0;
    for (var i = 0; i < parts.length; i++) {
      out.set(parts[i], to);
      to += parts[i].length;
    }
    return out.buffer;
  }

  function fetchLive(current, track, seq, onData, attempt, hops) {
    var url = track.format.url + (seq === null ? '' : '&sq=' + seq) + '&alr=yes';
    current.get(url, function (error, data, movedTo) {
      if (session !== current) { return; }
      if (movedTo && (hops || 0) < MAX_HOPS) {
        track.format.url = movedTo.replace(/&sq=[^&]*/, '').replace(/&alr=yes/, '');
        return fetchLive(current, track, seq, onData, attempt, (hops || 0) + 1);
      }
      if (movedTo) { error = 'media server keeps redirecting'; }
      if (error) {
        if ((attempt || 0) >= MAX_RETRIES) { return fail(current, 'live stream ended or unreachable: ' + error); }
        setTimeout(function () { fetchLive(current, track, seq, onData, (attempt || 0) + 1); }, 1500);
        return;
      }
      onData(data);
    });
  }

  function pumpLive(current, track) {
    if (session !== current || track.busy || track.buffer.updating || track.next === null) { return; }
    if (track.pending) { return flush(current, track); }
    if (evict(current, track, BEHIND)) { return; }
    var live = current.live;
    var startsAt = live.firstTime + (track.next - live.firstSeq) * live.segmentSeconds;
    if (startsAt > current.video.currentTime + AHEAD) { return; }   // paused or far enough ahead
    track.busy = true;
    // A segment that is not broadcast yet is answered when it is ready: the request simply waits.
    fetchLive(current, track, track.next, function (data) {
      var first = !track.started;
      track.started = true;
      append(current, track, trimLiveSegment(data, first), function () {
        track.busy = false;
        track.next++;
        pumpLive(current, track);
      });
    });
  }

  function startLive(current, stream) {
    var video = addTrack(current, stream.video, pumpLive);
    var audio = addTrack(current, stream.audio, pumpLive);
    video.next = audio.next = null;
    current.live = { segmentSeconds: Number(stream.video.targetDurationSec) || 5 };
    fetchLive(current, video, null, function (data) {
      var newest = describeLiveSegment(data);
      if (newest.seq === null) { return fail(current, 'unreadable live stream'); }
      var live = current.live;
      live.firstSeq = Math.max(0, newest.seq - LIVE_BEHIND);
      // Live timestamps count from the start of the broadcast, which can be months ago. Shift them so
      // playback starts near zero: old media pipelines are not built for such large values.
      live.firstTime = 1;
      if (newest.time !== null) {
        var offset = live.firstTime - (newest.time - (newest.seq - live.firstSeq) * live.segmentSeconds);
        try {
          video.buffer.timestampOffset = offset;
          audio.buffer.timestampOffset = offset;
        } catch (e) {
          live.firstTime = live.firstTime - offset;   // offset refused: keep the stream's own clock
        }
      } else {
        live.firstTime = 0;
        live.unknownClock = true;
      }
      video.next = audio.next = live.firstSeq;
      video.busy = audio.busy = false;
      pumpLive(current, video);
      pumpLive(current, audio);
    });
  }

  // Playback has to be moved to where the first live data landed.
  function alignLive(current) {
    var live = current.live;
    var buffered = current.video.buffered;
    if (!live || live.aligned || !buffered.length) { return; }
    live.aligned = true;
    if (live.unknownClock) { live.firstTime = buffered.start(0); }
    if (current.video.currentTime < buffered.start(0) || current.video.currentTime > buffered.end(0)) {
      current.video.currentTime = buffered.start(0) + 0.1;
    }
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

  function addTrack(current, format, pumpTrack) {
    var track = { format: format, generation: 0, next: 0, busy: true, segments: null, pending: null, afterUpdate: null, pump: pumpTrack };
    track.buffer = current.source.addSourceBuffer(format.mimeType);
    track.buffer.addEventListener('updateend', function () {
      if (session !== current) { return; }
      var done = track.afterUpdate;
      track.afterUpdate = null;
      if (done) { done(); } else { pumpTrack(current, track); }
    });
    current.tracks.push(track);
    return track;
  }

  function startTrack(current, format) {
    var track = addTrack(current, format, pump);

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
    if (current.live || isBuffered(current.video, time)) { return; }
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

  // stream: { video: format, audio: format, seconds, live }, get(url, onDone(error, ArrayBuffer, movedTo))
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
        if (stream.live) { return startLive(current, stream); }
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
      alignLive(current);
      for (var i = 0; i < current.tracks.length; i++) { current.tracks[i].pump(current, current.tracks[i]); }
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
