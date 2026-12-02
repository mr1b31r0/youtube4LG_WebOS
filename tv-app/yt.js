// Talks to YouTube directly from the TV. ES5 only.
(function () {
  var API = 'https://www.youtube.com/youtubei/v1/';
  // The only client identity that returns an HLS manifest to a plain request.
  var PLAYER_CLIENT = {
    clientName: 'VISIONOS', clientVersion: '1.02', deviceMake: 'Apple', deviceModel: 'RealityDevice17,1',
    osName: 'visionOS', osVersion: '26.5.23O471', hl: 'en'
  };
  var SEARCH_CLIENT = { clientName: 'WEB', clientVersion: '2.20260114.08.00', hl: 'en' };
  var visitorData = null;

  function post(endpoint, body, onDone) {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', API + endpoint + '?prettyPrint=false');
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 20000;
    xhr.onload = function () {
      var json = null;
      try { json = JSON.parse(xhr.responseText); } catch (e) {}
      if (json) { onDone(null, json); } else { onDone('YouTube answered HTTP ' + xhr.status); }
    };
    xhr.onerror = function () { onDone('request blocked or no network'); };
    xhr.ontimeout = function () { onDone('YouTube did not answer in time'); };
    xhr.send(JSON.stringify(body));
  }

  function playerRequest(id, onDone) {
    var client = {};
    for (var key in PLAYER_CLIENT) { client[key] = PLAYER_CLIENT[key]; }
    if (visitorData) { client.visitorData = visitorData; }
    post('player', { videoId: id, contentCheckOk: true, racyCheckOk: true, context: { client: client } }, onDone);
  }

  function hlsOf(json) {
    return json.streamingData && json.streamingData.hlsManifestUrl;
  }

  // onDone(error, { title, hls })
  function resolve(id, onDone) {
    function finish(error, json) {
      if (error) { return onDone(error); }
      if (!hlsOf(json)) {
        var status = json.playabilityStatus || {};
        return onDone(status.reason || status.status || 'no stream returned');
      }
      onDone(null, { title: json.videoDetails ? json.videoDetails.title : id, hls: hlsOf(json) });
    }

    playerRequest(id, function (error, json) {
      if (error) { return onDone(error); }
      var issued = json.responseContext && json.responseContext.visitorData;
      // Without a visitor token YouTube refuses but hands one out; retry once with it.
      if (!hlsOf(json) && issued && issued !== visitorData) {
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
    for (var key in node) { collectVideos(node[key], found); }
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

  window.YouTube = { resolve: resolve, search: search };
})();
