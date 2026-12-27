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

  // Recorded videos need a byte index; live streams have none and are read segment by segment.
  function canPlay(format, live) {
    var Source = window.MediaSource || window.WebKitMediaSource;
    return !!format.url && (live || (!!format.indexRange && !!format.initRange)) &&
      (!Source || !Source.isTypeSupported || Source.isTypeSupported(format.mimeType));
  }

  // Best H.264 video up to 1080p and the default AAC audio track.
  function pickFormats(json) {
    var formats = (json.streamingData && json.streamingData.adaptiveFormats) || [];
    var live = !!(json.videoDetails && json.videoDetails.isLive);
    var video = null;
    var audio = null;
    for (var i = 0; i < formats.length; i++) {
      var format = formats[i];
      if (!canPlay(format, live)) { continue; }
      if (format.mimeType.indexOf('video/mp4; codecs="avc1') === 0 && format.height <= 1080) {
        if (!video || format.height > video.height || (format.height === video.height && format.bitrate > video.bitrate)) { video = format; }
      } else if (format.mimeType.indexOf('audio/mp4; codecs="mp4a.40.2') === 0 && !format.isDrc) {
        var isDefault = !format.audioTrack || format.audioTrack.audioIsDefault;
        if (isDefault && (!audio || format.bitrate > audio.bitrate)) { audio = format; }
      }
    }
    return video && audio ? { video: video, audio: audio, live: live } : null;
  }

  // onDone(error, { title, seconds, video, audio, live })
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
    // Channel and playlist pages, and playlists in search results, use this newer structure.
    var lockup = node.lockupViewModel;
    if (lockup && lockup.contentId) {
      var meta = lockup.metadata && lockup.metadata.lockupMetadataViewModel;
      var title = meta && meta.title && meta.title.content ? meta.title.content : lockup.contentId;
      var badge = firstBadge(lockup.contentImage) || '';
      if (lockup.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
        found.push({ id: lockup.contentId, title: title, channel: firstMetaText(meta), length: badge });
      } else if (lockup.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' && /^(PL|OL|UU|FL)/.test(lockup.contentId)) {
        // A YouTube playlist: no id of its own to play, so it carries `list` instead of `id`.
        found.push({ list: lockup.contentId, title: title, channel: firstMetaText(meta), length: badge, thumb: thumbVideoId(lockup.contentImage) });
      }
      return;
    }
    for (var key in node) { collectVideos(node[key], found); }
  }

  // The first line under a lockup's title is the channel name.
  function firstMetaText(meta) {
    try {
      var part = meta.metadata.contentMetadataViewModel.metadataRows[0].metadataParts[0];
      return part.text.content || '';
    } catch (e) {
      return '';
    }
  }

  // The video whose picture a playlist uses as its cover, read from the picture's address.
  function thumbVideoId(node) {
    if (!node || typeof node !== 'object') { return ''; }
    if (typeof node.url === 'string') {
      var match = /\/vi\/([\w-]{11})\//.exec(node.url);
      if (match) { return match[1]; }
    }
    for (var key in node) {
      var id = thumbVideoId(node[key]);
      if (id) { return id; }
    }
    return '';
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

  var SEARCH_FILTERS = { live: 'EgJAAQ==', playlists: 'EgIQAw==' };

  // filter: '', 'live' or 'playlists'.
  // onDone(error, [{ id, title, channel, length }]); a YouTube playlist has `list` in place of `id`.
  function search(query, filter, onDone) {
    var body = { query: query, context: { client: SEARCH_CLIENT } };
    if (SEARCH_FILTERS[filter]) { body.params = SEARCH_FILTERS[filter]; }
    post('search', body, function (error, json) {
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
      // On a channel page the line under the title is the view count, not a channel name.
      for (var i = 0; i < found.length; i++) { found[i].channel = ''; }
      onDone(null, found);
    });
  }

  function findToken(node) {
    if (!node || typeof node !== 'object') { return null; }
    if (node.continuationCommand && node.continuationCommand.token) { return node.continuationCommand.token; }
    for (var key in node) {
      var token = findToken(node[key]);
      if (token) { return token; }
    }
    return null;
  }

  function continuationToken(json) {
    // The first "load more" marker is the one at the end of the video list; a later one, when
    // present, loads recommendations instead.
    var holders = [];
    (function walk(node) {
      if (!node || typeof node !== 'object') { return; }
      if (node.continuationItemRenderer) { holders.push(node.continuationItemRenderer); }
      if (node.continuationItemViewModel) { holders.push(node.continuationItemViewModel); }
      for (var key in node) { walk(node[key]); }
    })(json);
    for (var i = 0; i < holders.length; i++) {
      var token = findToken(holders[i]);
      if (token) { return token; }
    }
    return null;
  }

  // The videos of a YouTube playlist, up to PLAYLIST_LIMIT. onDone(error, { title, videos }).
  var PLAYLIST_LIMIT = 300;
  function playlistVideos(listId, onDone) {
    var videos = [];
    var seen = {};
    var title = '';
    function page(body, source) {
      body.context = { client: SEARCH_CLIENT };
      post('browse', body, function (error, json) {
        if (error) { return videos.length ? onDone(null, { title: title, videos: videos }) : onDone(error); }
        if (!title && json.metadata && json.metadata.playlistMetadataRenderer) { title = json.metadata.playlistMetadataRenderer.title || ''; }
        var before = videos.length;
        var found = [];
        collectVideos(json[source], found);
        for (var i = 0; i < found.length; i++) {
          if (found[i].id && !seen[found[i].id]) {
            seen[found[i].id] = true;
            videos.push(found[i]);
          }
        }
        var token = continuationToken(json[source]);
        if (token && videos.length > before && videos.length < PLAYLIST_LIMIT) {
          return page({ continuation: token }, 'onResponseReceivedActions');
        }
        if (!videos.length) { return onDone('this playlist is empty or private'); }
        onDone(null, { title: title, videos: videos.slice(0, PLAYLIST_LIMIT) });
      });
    }
    page({ browseId: 'VL' + listId }, 'contents');
  }

  window.YouTube = {
    resolve: resolve, search: search, channelVideos: channelVideos, playlistVideos: playlistVideos, getBytes: getBytes
  };
})();
