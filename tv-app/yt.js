// Talks to YouTube directly from the TV. ES5 only.
(function () {
  var API = 'https://www.youtube.com/youtubei/v1/';
  // A client identity that gets direct stream URLs from a plain request.
  var PLAYER_CLIENT = {
    clientName: 'VISIONOS', clientVersion: '1.02', deviceMake: 'Apple', deviceModel: 'RealityDevice17,1',
    osName: 'visionOS', osVersion: '26.5.23O471', hl: 'en'
  };
  var SEARCH_CLIENT = { clientName: 'WEB', clientVersion: '2.20260114.08.00', hl: 'en' };
  var visitorData = null;

  // YouTube answers 403 to requests whose Origin is file://, which is what a packaged webOS app
  // sends. Requests made with the XMLHttpRequest of a hidden youtube.com frame are same-origin.
  var frame = document.getElementById('yt-frame');
  var frameReady = false;
  var waiting = [];

  function frameIsReady() {
    if (frameReady) { return; }
    frameReady = true;
    for (var i = 0; i < waiting.length; i++) { waiting[i](); }
    waiting = [];
  }
  frame.addEventListener('load', frameIsReady);
  setTimeout(frameIsReady, 8000);

  function newRequest() {
    try {
      return { xhr: new frame.contentWindow.XMLHttpRequest(), via: 'frame' };
    } catch (e) {
      return { xhr: new XMLHttpRequest(), via: 'direct' };
    }
  }

  function whenReady(run) {
    if (frameReady) { run(); } else { waiting.push(run); }
  }

  function post(endpoint, body, onDone) {
    whenReady(function () {
      var request = newRequest();
      var xhr = request.xhr;
      var via = ' (' + request.via + ')';
      xhr.open('POST', API + endpoint + '?prettyPrint=false');
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.timeout = 20000;
      xhr.onload = function () {
        var json = null;
        try { json = JSON.parse(xhr.responseText); } catch (e) {}
        if (json) { onDone(null, json); } else { onDone('YouTube answered HTTP ' + xhr.status + via); }
      };
      xhr.onerror = function () { onDone('request blocked or no network' + via); };
      xhr.ontimeout = function () { onDone('YouTube did not answer in time' + via); };
      xhr.send(JSON.stringify(body));
    });
  }

  // onDone(error, ArrayBuffer, movedTo). With alr=yes in the URL a media server that wants to hand the
  // request to another server answers with that server's URL as text instead of an HTTP redirect;
  // movedTo is then that URL and there is no data. (This engine refuses cross-site redirects in XHR.)
  function getBytes(url, onDone) {
    whenReady(function () {
      var request = newRequest();
      var xhr = request.xhr;
      var via = ' (' + request.via + ')';
      xhr.open('GET', url);
      xhr.responseType = 'arraybuffer';
      xhr.timeout = 30000;
      xhr.onload = function () {
        if (xhr.status !== 200 && xhr.status !== 206) { return onDone('media server answered HTTP ' + xhr.status + via); }
        var type = xhr.getResponseHeader('Content-Type') || '';
        if (type.indexOf('text/plain') === 0) {
          var text = String.fromCharCode.apply(null, new Uint8Array(xhr.response)).replace(/\s+/g, '');
          if (text.indexOf('https://') === 0) { return onDone(null, null, text); }
          return onDone('media server sent an unexpected answer' + via);
        }
        onDone(null, xhr.response);
      };
      xhr.onerror = function () { onDone('media download blocked or no network' + via); };
      xhr.ontimeout = function () { onDone('media download timed out' + via); };
      xhr.send();
    });
  }

  function playerRequest(id, onDone) {
    var client = {};
    for (var key in PLAYER_CLIENT) { client[key] = PLAYER_CLIENT[key]; }
    if (visitorData) { client.visitorData = visitorData; }
    post('player', { videoId: id, contentCheckOk: true, racyCheckOk: true, context: { client: client } }, onDone);
  }

  function canPlay(format) {
    var Source = window.MediaSource || window.WebKitMediaSource;
    return !!format.url && !!format.indexRange && !!format.initRange &&
      (!Source || !Source.isTypeSupported || Source.isTypeSupported(format.mimeType));
  }

  // Best H.264 video up to 1080p and the default AAC audio track.
  function pickFormats(json) {
    var formats = (json.streamingData && json.streamingData.adaptiveFormats) || [];
    var video = null;
    var audio = null;
    for (var i = 0; i < formats.length; i++) {
      var format = formats[i];
      if (!canPlay(format)) { continue; }
      if (format.mimeType.indexOf('video/mp4; codecs="avc1') === 0 && format.height <= 1080) {
        if (!video || format.height > video.height || (format.height === video.height && format.bitrate > video.bitrate)) { video = format; }
      } else if (format.mimeType.indexOf('audio/mp4; codecs="mp4a.40.2') === 0 && !format.isDrc) {
        var isDefault = !format.audioTrack || format.audioTrack.audioIsDefault;
        if (isDefault && (!audio || format.bitrate > audio.bitrate)) { audio = format; }
      }
    }
    return video && audio ? { video: video, audio: audio } : null;
  }

  // onDone(error, { title, seconds, video, audio })
  function resolve(id, onDone) {
    function finish(error, json) {
      if (error) { return onDone(error); }
      var picked = pickFormats(json);
      if (!picked) {
        var status = json.playabilityStatus || {};
        return onDone(status.reason || (status.status === 'OK' ? 'no H.264 stream offered' : status.status) || 'no stream returned');
      }
      var details = json.videoDetails || {};
      picked.title = details.title || id;
      picked.seconds = Number(details.lengthSeconds) || Number(picked.video.approxDurationMs) / 1000;
      onDone(null, picked);
    }

    playerRequest(id, function (error, json) {
      if (error) { return onDone(error); }
      var issued = json.responseContext && json.responseContext.visitorData;
      // Without a visitor token YouTube refuses but hands one out; retry once with it.
      if (!pickFormats(json) && issued && issued !== visitorData) {
        visitorData = issued;
        return playerRequest(id, finish);
      }
      finish(null, json);
    });
  }

  function collectVideos(node, found) {
    if (!node || typeof node !== 'object') { return; }
    var video = node.videoRenderer;
    if (video && video.videoId) {
      found.push({
        id: video.videoId,
        title: video.title && video.title.runs ? video.title.runs[0].text : video.videoId,
        channel: video.ownerText && video.ownerText.runs ? video.ownerText.runs[0].text : '',
        length: video.lengthText ? video.lengthText.simpleText : 'LIVE'
      });
      return;
    }
    // Channel pages describe videos with this newer structure.
    var lockup = node.lockupViewModel;
    if (lockup && lockup.contentId && lockup.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
      var meta = lockup.metadata && lockup.metadata.lockupMetadataViewModel;
      found.push({
        id: lockup.contentId,
        title: meta && meta.title && meta.title.content ? meta.title.content : lockup.contentId,
        channel: '',
        length: firstBadge(lockup.contentImage) || ''
      });
      return;
    }
    for (var key in node) { collectVideos(node[key], found); }
  }

  function firstBadge(node) {
    if (!node || typeof node !== 'object') { return ''; }
    if (node.thumbnailBadgeViewModel) { return node.thumbnailBadgeViewModel.text || ''; }
    for (var key in node) {
      var text = firstBadge(node[key]);
      if (text) { return text; }
    }
    return '';
  }

  // onDone(error, [{ id, title, channel, length }])
  function search(query, onDone) {
    post('search', { query: query, context: { client: SEARCH_CLIENT } }, function (error, json) {
      if (error) { return onDone(error); }
      var found = [];
      collectVideos(json.contents, found);
      onDone(null, found);
    });
  }

  // The first page (up to 30) of a channel's uploads, newest first. onDone as for search.
  function channelVideos(channelId, onDone) {
    var VIDEOS_TAB = 'EgZ2aWRlb3PyBgQKAjoA';
    post('browse', { browseId: channelId, params: VIDEOS_TAB, context: { client: SEARCH_CLIENT } }, function (error, json) {
      if (error) { return onDone(error); }
      var found = [];
      collectVideos(json.contents, found);
      onDone(null, found);
    });
  }

  window.YouTube = { resolve: resolve, search: search, channelVideos: channelVideos, getBytes: getBytes };
})();
