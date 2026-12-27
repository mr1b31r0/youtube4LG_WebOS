// ES5 only: webOS 2.x runs a Chrome 38 era engine (no fetch, arrow functions, let/const).
(function () {
  var KEY = {
    OK: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
    PAUSE: 19, PLAY: 415, STOP: 413, REWIND: 412, FORWARD: 417, BACK: 461
  };
  var STORE_KEY = 'playlists';
  var SEARCHES_KEY = 'searches';
  var SEARCHES_KEPT = 200;
  var TOP_SEARCHES = 10;
  var RECENT_SEARCHES = 20;
  var FILTERS = [
    { key: '', label: 'everything' },
    { key: 'live', label: 'live streams only' },
    { key: 'playlists', label: 'playlists only' }
  ];
  var THUMBS_AROUND_FOCUS = 8;

  function el(id) { return document.getElementById(id); }
  var video = el('video');
  var browse = el('browse');
  var sideList = el('side-list');
  var form = el('search-form');
  var query = el('query');
  var heading = el('heading');
  var rowsBox = el('rows');
  var menu = el('menu');
  var menuTitle = el('menu-title');
  var menuInput = el('menu-input');
  var menuList = el('menu-list');
  var osd = el('osd');
  var statusBox = el('status');

  var playlists = loadPlaylists();   // [{ id, name, items: [{ id, title, channel, length }] }]
  var searches = loadSearches();     // [{ text, count, last }]
  var filterIndex = 0;               // which of FILTERS the search uses
  var remote = null;                 // the open YouTube playlist: { list, title, videos, backTo }
  var FEATURED_CHANNEL = { id: 'UCDAQAeFiiFKCax4TkxGE00A', name: 'NoHatHacker' };
  var searchResults = [];            // the featured channel's videos until the first search
  var showingFeatured = true;
  var aboutOpen = false;
  var view = 'search';               // 'search', 'history', 'remote' (a YouTube playlist) or a saved playlist's id
  var zone = 'side';                 // 'side' or 'main'; starts on the menu so the TV keyboard stays closed
  var touched = false;               // true once the user has pressed a key or clicked
  var sideItems = [];
  var sideIndex = 0;
  var mainItems = [];
  var mainIndex = 0;                 // -1 is the search box
  var menuItems = null;              // null while the menu is closed
  var menuIndex = 0;                 // -1 is the menu's text box
  var menuSave = null;
  var queue = null;                  // { items, index } while the player is open
  var playToken = 0;
  var statusTimer = null;
  var osdTimer = null;
  var osdNote = '';

  // ---------- storage ----------

  function loadPlaylists() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; } catch (e) { return []; }
  }

  function savePlaylists() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(playlists));
    } catch (e) {
      toast('Could not save playlists on this TV', true);
    }
  }

  function loadSearches() {
    try { return JSON.parse(localStorage.getItem(SEARCHES_KEY)) || []; } catch (e) { return []; }
  }

  function saveSearches() {
    try { localStorage.setItem(SEARCHES_KEY, JSON.stringify(searches)); } catch (e) {}
  }

  // Counts a search once the user has used one of its results, so half-typed words are not kept.
  var countedSearch = '';
  function countSearch() {
    var text = lastSearch;
    if (!text || showingFeatured || text === countedSearch) { return; }
    countedSearch = text;
    var key = text.toLowerCase();
    var entry = null;
    for (var i = 0; i < searches.length; i++) {
      if (searches[i].text.toLowerCase() === key) { entry = searches[i]; }
    }
    if (!entry) {
      entry = { text: text, count: 0, last: 0 };
      searches.push(entry);
    }
    entry.count++;
    entry.last = new Date().getTime();
    if (searches.length > SEARCHES_KEPT) {
      searches.sort(function (a, b) { return b.last - a.last; });
      searches.length = SEARCHES_KEPT;
    }
    saveSearches();
  }

  function findPlaylist(id) {
    for (var i = 0; i < playlists.length; i++) {
      if (playlists[i].id === id) { return playlists[i]; }
    }
    return null;
  }

  // ---------- small helpers ----------

  function trim(text) { return text.replace(/^\s+|\s+$/g, ''); }

  function toast(text, sticky) {
    clearTimeout(statusTimer);
    statusBox.textContent = text;
    statusBox.style.display = 'block';
    if (!sticky) {
      statusTimer = setTimeout(function () { statusBox.style.display = 'none'; }, 3500);
    }
  }

  function div(className, text) {
    var node = document.createElement('div');
    node.className = className;
    if (text !== undefined) { node.textContent = text; }
    return node;
  }

  function clock(seconds) {
    if (!isFinite(seconds)) { return '-:--'; }
    var s = Math.floor(seconds);
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    var hours = Math.floor(s / 3600);
    return (hours ? hours + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60);
  }

  function keepVisible(box, node) {
    var top = node.offsetTop;
    if (top < box.scrollTop) {
      box.scrollTop = top;
    } else if (top + node.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = top + node.offsetHeight - box.clientHeight;
    }
  }

  // ---------- browse screen ----------

  function buildSide() {
    sideItems = [{ label: 'Search', view: 'search' }];
    for (var i = 0; i < playlists.length; i++) {
      sideItems.push({ label: playlists[i].name + ' (' + playlists[i].items.length + ')', view: playlists[i].id });
    }
    sideItems.push({ label: '+ New playlist', run: function () { newPlaylist(null); } });
    sideItems.push({ label: 'Search history', view: 'history' });
    sideItems.push({ label: 'About', run: openAbout });
    sideList.innerHTML = '';
    sideItems.forEach(function (item, index) {
      var node = div('side-item', item.label);
      node.addEventListener('mouseover', function () { if (!menuItems && !isTyping()) { focusSide(index); } });
      node.addEventListener('click', function () { focusSide(index); activateSide(); });
      sideList.appendChild(node);
    });
  }

  function videoRow(item) {
    var row = div('row');
    var thumb = document.createElement('img');
    thumb.className = 'thumb';
    var entry = item.video;
    var picture = entry.list ? entry.thumb : entry.id;
    if (picture) { thumb.setAttribute('data-src', 'https://i.ytimg.com/vi/' + picture + '/mqdefault.jpg'); }
    row.appendChild(thumb);
    row.appendChild(div('title', entry.title));
    var facts = [];
    if (entry.list) { facts.push('Playlist'); }
    if (entry.length) { facts.push(entry.length); }
    if (entry.channel) { facts.push(entry.channel); }
    var meta = div('meta', facts.join('  -  '));
    if (entry.length === 'LIVE') { meta.className = 'meta live'; }
    row.appendChild(meta);
    return row;
  }

  function buildHistory() {
    heading.textContent = 'Search history';
    if (!searches.length) {
      mainItems.push({ note: 'No searches yet. A search is saved when you play or add something from its results.' });
      return;
    }
    function entryRow(entry, withCount) {
      mainItems.push({
        label: entry.text + (withCount ? '   (' + entry.count + (entry.count === 1 ? ' time)' : ' times)') : ''),
        search: entry,
        run: function () { searchFor(entry.text); }
      });
    }
    var top = searches.slice().sort(function (a, b) { return b.count - a.count || b.last - a.last; }).slice(0, TOP_SEARCHES);
    var recent = searches.slice().sort(function (a, b) { return b.last - a.last; }).slice(0, RECENT_SEARCHES);
    mainItems.push({ note: top.length < TOP_SEARCHES ? 'Top searches' : 'Top ' + TOP_SEARCHES + ' searches' });
    top.forEach(function (entry) { entryRow(entry, true); });
    mainItems.push({ note: 'Most recent' });
    recent.forEach(function (entry) { entryRow(entry, false); });
    mainItems.push({ label: 'Clear search history', run: clearSearches });
  }

  function buildRemote() {
    heading.textContent = remote.title;
    mainItems.push({ label: 'Play all (' + remote.videos.length + ' videos)', run: function () { startQueue(remote.videos, 0); } });
    mainItems.push({ label: 'Shuffle play', run: function () { startQueue(shuffled(remote.videos), 0); } });
    mainItems.push({ label: 'Save to my playlists', run: saveRemote });
    remote.videos.forEach(function (found, position) { mainItems.push({ video: found, list: remote.videos, position: position }); });
  }

  function buildMain() {
    var playlist = findPlaylist(view);
    mainItems = [];
    if (view === 'history' || (view === 'remote' && remote)) {
      form.style.display = 'none';
      heading.className = '';
      heading.style.display = 'block';
      if (view === 'history') { buildHistory(); } else { buildRemote(); }
    } else if (!playlist) {
      view = 'search';
      form.style.display = 'block';
      heading.className = 'sub';
      heading.style.display = showingFeatured && searchResults.length ? 'block' : 'none';
      heading.textContent = 'Videos from the ' + FEATURED_CHANNEL.name + ' channel';
      if (!showingFeatured) {
        mainItems.push({ label: 'Showing: ' + FILTERS[filterIndex].label + '   (OK to change)', run: nextFilter });
      }
      searchResults.forEach(function (found) { mainItems.push({ video: found }); });
    } else {
      form.style.display = 'none';
      heading.className = '';
      heading.style.display = 'block';
      heading.textContent = playlist.name;
      if (playlist.items.length) {
        mainItems.push({ label: 'Play all (' + playlist.items.length + ' videos)', run: function () { startQueue(playlist.items, 0); } });
        mainItems.push({ label: 'Shuffle play', run: function () { startQueue(shuffled(playlist.items), 0); } });
      } else {
        mainItems.push({ note: 'This playlist is empty. Go to Search, focus a video and press Right to add it.' });
      }
      mainItems.push({ label: 'Rename or delete this playlist', run: function () { playlistMenu(playlist); } });
      playlist.items.forEach(function (saved, position) {
        mainItems.push({ video: saved, playlist: playlist, list: playlist.items, position: position });
      });
    }
    rowsBox.innerHTML = '';
    rowsBox.scrollTop = 0;
    mainItems.forEach(function (item, index) {
      var row = item.video ? videoRow(item) : div(item.note ? 'row action note' : 'row action', item.note || item.label);
      row.addEventListener('mouseover', function () { if (!menuItems && !isTyping()) { focusMain(index); } });
      row.addEventListener('click', function () { focusMain(index); activateMain(); });
      rowsBox.appendChild(row);
    });
    mainIndex = Math.min(mainIndex, mainItems.length - 1);
  }

  // While a text box has focus the on-screen keyboard is open. The pointer crosses the lists on its
  // way to the keyboard, and letting that hover move the focus would blur the box and close the keyboard.
  function isTyping() {
    return document.activeElement === query || document.activeElement === menuInput;
  }

  function paint() {
    var i;
    for (i = 0; i < sideList.children.length; i++) {
      sideList.children[i].className = 'side-item' +
        (sideItems[i].view === (view === 'remote' ? 'search' : view) ? ' current' : '') +
        (zone === 'side' && i === sideIndex ? ' focused' : '');
    }
    for (i = 0; i < rowsBox.children.length; i++) {
      var row = rowsBox.children[i];
      var isFocused = zone === 'main' && i === mainIndex;
      row.className = row.className.replace(' focused', '') + (isFocused ? ' focused' : '');
      if (isFocused) { keepVisible(rowsBox, row); }
      var thumb = row.firstChild;
      if (thumb && thumb.tagName === 'IMG' && !thumb.src && Math.abs(i - Math.max(mainIndex, 0)) <= THUMBS_AROUND_FOCUS) {
        thumb.src = thumb.getAttribute('data-src');
      }
    }
    for (i = 0; menuItems && i < menuList.children.length; i++) {
      menuList.children[i].className = 'menu-item' + (i === menuIndex ? ' focused' : '');
    }
    var wantsQuery = !queue && !menuItems && zone === 'main' && mainIndex === -1;
    var wantsMenuInput = !!menuItems && menuIndex === -1;
    setFocus(query, wantsQuery);
    setFocus(menuInput, wantsMenuInput);
  }

  // Only touch focus when it actually changes: refocusing a box resets the TV keyboard's editing state.
  function setFocus(input, wanted) {
    var has = document.activeElement === input;
    if (wanted && !has) { input.focus(); } else if (!wanted && has) { input.blur(); }
  }

  function focusSide(index) {
    zone = 'side';
    sideIndex = Math.max(0, Math.min(sideItems.length - 1, index));
    var target = sideItems[sideIndex].view;
    if (target && target !== view) {
      view = target;
      mainIndex = 0;
      buildMain();
    }
    paint();
  }

  function focusMain(index) {
    zone = 'main';
    var lowest = view === 'search' ? -1 : 0;
    mainIndex = Math.max(lowest, Math.min(mainItems.length - 1, index));
    paint();
  }

  function activateSide() {
    var item = sideItems[sideIndex];
    if (item.run) { item.run(); } else { focusMain(0); }
  }

  function activateMain() {
    var item = mainItems[mainIndex];
    if (mainIndex === -1 || !item) { return runSearch(); }
    if (item.run) { return item.run(); }
    if (!item.video) { return; }
    if (view === 'search') { countSearch(); }
    if (item.video.list) { return openRemote(item.video); }
    if (item.list) { startQueue(item.list, item.position); } else { startQueue([item.video], 0); }
  }

  function refresh() {
    buildSide();
    buildMain();
    if (zone !== 'side') {
      for (var i = 0; i < sideItems.length; i++) {
        if (sideItems[i].view === view) { sideIndex = i; }
      }
    }
    sideIndex = Math.min(sideIndex, sideItems.length - 1);
    paint();
  }

  // ---------- search ----------

  var lastSearch = '';
  var searchTimer = null;

  var searchToken = 0;

  function runSearch() {
    clearTimeout(searchTimer);
    var text = trim(query.value);
    if (!text || text === lastSearch) { return; }
    lastSearch = text;
    var token = ++searchToken;
    toast('Searching: ' + text, true);
    window.YouTube.search(text, FILTERS[filterIndex].key, function (error, found) {
      if (token !== searchToken) { return; }
      if (error) { lastSearch = ''; toast('Search failed: ' + error, true); return; }
      searchResults = found;
      showingFeatured = false;
      if (view === 'search') {
        var typing = document.activeElement === query;
        var onFilter = zone === 'main' && mainIndex === 0 && !typing;
        buildMain();
        // Row 0 is the filter; the first result is row 1.
        mainIndex = typing ? -1 : (onFilter || !found.length ? 0 : 1);
        paint();
      }
      toast(found.length + ' results - press down to choose');
    });
  }

  function nextFilter() {
    filterIndex = (filterIndex + 1) % FILTERS.length;
    lastSearch = '';
    buildMain();
    mainIndex = 0;
    paint();
    runSearch();
  }

  // Runs a search from the history.
  function searchFor(text) {
    query.value = text;
    lastSearch = '';
    view = 'search';
    zone = 'main';
    buildMain();
    mainIndex = Math.min(1, mainItems.length - 1);
    refresh();
    runSearch();
  }

  function clearSearches() {
    openMenu('Clear the whole search history?', [
      { label: 'Cancel', run: closeMenu },
      { label: 'Clear', run: function () {
        closeMenu();
        searches = [];
        countedSearch = '';
        saveSearches();
        mainIndex = 0;
        refresh();
      } }
    ]);
  }

  function searchMenu(item) {
    openMenu(item.search.text, [
      { label: 'Search again', run: function () { closeMenu(); item.run(); } },
      { label: 'Remove from history', run: function () {
        closeMenu();
        searches.splice(searches.indexOf(item.search), 1);
        saveSearches();
        refresh();
      } },
      { label: 'Cancel', run: closeMenu }
    ]);
  }

  // ---------- YouTube playlists ----------

  function openRemote(found) {
    var backTo = mainIndex;
    toast('Opening playlist...', true);
    window.YouTube.playlistVideos(found.list, function (error, result) {
      if (error) { return toast('Cannot open playlist: ' + error, true); }
      if (queue || menuItems || view !== 'search') { return; }   // the user moved on meanwhile
      statusBox.style.display = 'none';
      remote = { list: found.list, title: result.title || found.title, videos: result.videos, backTo: backTo };
      view = 'remote';
      zone = 'main';
      mainIndex = 0;
      refresh();
    });
  }

  function closeRemote() {
    var backTo = remote ? remote.backTo : 0;
    remote = null;
    view = 'search';
    buildMain();
    focusMain(backTo);
  }

  function saveRemote() {
    askName('Save as playlist', remote.title.slice(0, 40), function (name) {
      var playlist = { id: 'p' + new Date().getTime(), name: name, items: [] };
      remote.videos.forEach(function (found) {
        playlist.items.push({ id: found.id, title: found.title, channel: found.channel, length: found.length });
      });
      playlists.push(playlist);
      savePlaylists();
      refresh();
      toast('Saved "' + name + '" with ' + playlist.items.length + ' videos');
    });
  }

  // The TV keyboard's Enter does not reliably submit the form, so also search once typing pauses.
  form.addEventListener('submit', function (event) { event.preventDefault(); runSearch(); });
  query.addEventListener('change', runSearch);
  query.addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 1500);
  });
  query.addEventListener('click', function () { focusMain(-1); });

  function loadFeatured() {
    window.YouTube.channelVideos(FEATURED_CHANNEL.id, function (error, found) {
      if (error || !found.length || !showingFeatured) { return; }
      for (var i = 0; i < found.length; i++) { found[i].channel = found[i].channel || FEATURED_CHANNEL.name; }
      searchResults = found;
      if (view !== 'search') { return; }
      buildMain();
      if (!touched) { zone = 'main'; mainIndex = 0; }
      paint();
    });
  }

  // ---------- about ----------

  function openAbout() {
    aboutOpen = true;
    el('about').style.display = 'block';
  }

  function closeAbout() {
    aboutOpen = false;
    el('about').style.display = 'none';
  }

  el('about').addEventListener('click', closeAbout);
  document.addEventListener('mousedown', function () { touched = true; });

  // ---------- menus ----------

  // items: [{ label, run }]; onSave, when given, adds a text box above the items.
  function openMenu(title, items, inputValue, onSave) {
    menuItems = items;
    menuSave = onSave || null;
    menuTitle.textContent = title;
    menuInput.style.display = onSave ? 'block' : 'none';
    menuInput.value = onSave ? inputValue : '';
    menuList.innerHTML = '';
    items.forEach(function (item, index) {
      var node = div('menu-item', item.label);
      node.addEventListener('mouseover', function () { if (!isTyping()) { menuIndex = index; paint(); } });
      node.addEventListener('click', function () { menuIndex = index; item.run(); });
      menuList.appendChild(node);
    });
    menuIndex = onSave ? -1 : 0;
    menu.style.display = 'block';
    paint();
  }

  function closeMenu() {
    menuItems = null;
    menu.style.display = 'none';
    paint();
  }

  function askName(title, initial, onSave) {
    function save() {
      var name = trim(menuInput.value) || initial;
      closeMenu();
      onSave(name);
    }
    openMenu(title, [{ label: 'Save', run: save }, { label: 'Cancel', run: closeMenu }], initial, save);
  }

  function newPlaylist(firstVideo) {
    askName('New playlist', 'Playlist ' + (playlists.length + 1), function (name) {
      var playlist = { id: 'p' + new Date().getTime(), name: name, items: [] };
      playlists.push(playlist);
      if (firstVideo) {
        addTo(playlist, firstVideo);
      } else {
        savePlaylists();
        view = playlist.id;
        zone = 'main';
        mainIndex = 0;
        refresh();
      }
    });
  }

  function addTo(playlist, found) {
    for (var i = 0; i < playlist.items.length; i++) {
      if (playlist.items[i].id === found.id) { toast('Already in ' + playlist.name); return; }
    }
    playlist.items.push({ id: found.id, title: found.title, channel: found.channel, length: found.length });
    savePlaylists();
    refresh();
    toast('Added to ' + playlist.name);
  }

  function move(item, by) {
    var items = item.playlist.items;
    var to = item.position + by;
    if (to < 0 || to >= items.length) { return; }
    items.splice(to, 0, items.splice(item.position, 1)[0]);
    savePlaylists();
    mainIndex += by;
    refresh();
  }

  function videoMenu(item) {
    if (item.video.list) { return activateMain(); }   // a YouTube playlist: Right opens it
    var options = [{ label: 'Play', run: function () { closeMenu(); activateMain(); } }];
    function option(label, run) {
      options.push({ label: label, run: function () { closeMenu(); run(); } });
    }
    if (item.playlist) {
      option('Move up', function () { move(item, -1); });
      option('Move down', function () { move(item, 1); });
      option('Remove from ' + item.playlist.name, function () {
        item.playlist.items.splice(item.position, 1);
        savePlaylists();
        refresh();
      });
    } else {
      if (view === 'search') { countSearch(); }
      playlists.forEach(function (playlist) {
        option('Add to ' + playlist.name, function () { addTo(playlist, item.video); });
      });
      options.push({ label: 'Add to a new playlist', run: function () { newPlaylist(item.video); } });
    }
    openMenu(item.video.title, options);
  }

  function playlistMenu(playlist) {
    openMenu(playlist.name, [
      { label: 'Rename', run: function () {
        askName('Rename playlist', playlist.name, function (name) {
          playlist.name = name;
          savePlaylists();
          refresh();
        });
      } },
      { label: 'Delete playlist', run: function () {
        openMenu('Delete "' + playlist.name + '" and its ' + playlist.items.length + ' videos?', [
          { label: 'Cancel', run: closeMenu },
          { label: 'Delete', run: function () {
            closeMenu();
            playlists.splice(playlists.indexOf(playlist), 1);
            savePlaylists();
            view = 'search';
            zone = 'side';
            sideIndex = 0;
            refresh();
          } }
        ]);
      } },
      { label: 'Cancel', run: closeMenu }
    ]);
  }

  // ---------- player ----------

  function shuffled(items) {
    var copy = items.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var held = copy[i];
      copy[i] = copy[j];
      copy[j] = held;
    }
    return copy;
  }

  function updateOsd() {
    if (!queue) { return; }
    var item = queue.items[queue.index];
    var position = queue.items.length > 1 ? (queue.index + 1) + '/' + queue.items.length + '   ' : '';
    el('osd-title').textContent = position + item.title;
    var time = queue.live ? 'LIVE' : clock(video.currentTime) + ' / ' + clock(video.duration);
    el('osd-time').textContent = time + (osdNote ? '     ' + osdNote : '');
    el('osd-fill').style.width = (queue.live ? 100 : video.duration ? Math.min(100, 100 * video.currentTime / video.duration) : 0) + '%';
  }

  function showOsd(note, sticky) {
    osdNote = note;
    osd.style.display = 'block';
    updateOsd();
    clearTimeout(osdTimer);
    if (!sticky) {
      osdTimer = setTimeout(function () { osd.style.display = 'none'; }, 4000);
    }
  }

  setInterval(function () {
    if (osd.style.display === 'block') { updateOsd(); }
  }, 1000);

  function startQueue(items, index) {
    queue = { items: items.slice(), index: index };
    browse.style.display = 'none';
    statusBox.style.display = 'none';
    paint();
    playCurrent();
  }

  function playCurrent() {
    var token = ++playToken;
    var item = queue.items[queue.index];
    window.Stream.stop();
    queue.live = false;
    showOsd('Finding stream...', true);
    window.YouTube.resolve(item.id, function (error, stream) {
      if (token !== playToken) { return; }
      if (error) { return itemFailed(token, error); }
      queue.live = stream.live;
      queue.startedAt = new Date().getTime();
      showOsd('Loading ' + (stream.live ? 'live ' : '') + stream.video.qualityLabel + '...', true);
      window.Stream.start(video, stream, window.YouTube.getBytes, function (message) { itemFailed(token, message); });
    });
  }

  // A live stream's addresses expire after a few hours. If one that has been playing for a while
  // breaks, look it up again instead of giving up.
  function rejoinLive(token) {
    if (!queue.live || new Date().getTime() - queue.startedAt < 60000) { return false; }
    showOsd('Reconnecting...', true);
    var waitToken = ++playToken;
    setTimeout(function () { if (waitToken === playToken) { playCurrent(); } }, 2000);
    return true;
  }

  function itemFailed(token, message) {
    if (token !== playToken) { return; }
    var item = queue.items[queue.index];
    window.Stream.stop();
    if (rejoinLive(token)) { return; }
    if (queue.index < queue.items.length - 1) {
      toast('Skipping "' + item.title + '": ' + message);
      queue.index++;
      var waitToken = ++playToken;
      setTimeout(function () { if (waitToken === playToken) { playCurrent(); } }, 2500);
    } else {
      closePlayer();
      toast('Cannot play "' + item.title + '": ' + message, true);
    }
  }

  function step(by) {
    var to = queue.index + by;
    if (to < 0 || to >= queue.items.length) { return false; }
    queue.index = to;
    playCurrent();
    return true;
  }

  function closePlayer() {
    playToken++;
    queue = null;
    window.Stream.stop();
    clearTimeout(osdTimer);
    osd.style.display = 'none';
    browse.style.display = 'block';
    paint();
  }

  function seek(seconds) {
    if (queue.live) { return showOsd('Live: cannot skip'); }
    var last = isFinite(video.duration) ? video.duration - 1 : video.currentTime + seconds;
    video.currentTime = Math.max(0, Math.min(last, video.currentTime + seconds));
    showOsd((seconds > 0 ? '+' : '') + seconds + ' s');
  }

  video.addEventListener('playing', function () { if (queue) { showOsd(''); } });
  video.addEventListener('waiting', function () { if (queue) { showOsd('Buffering...', true); } });
  video.addEventListener('ended', function () { if (queue && !step(1)) { closePlayer(); } });
  video.addEventListener('error', function () {
    if (queue && video.error) { itemFailed(playToken, 'playback error code ' + video.error.code); }
  });

  // ---------- remote control ----------

  function playerKey(key) {
    if (key === KEY.OK) {
      if (video.paused) { video.play(); showOsd(''); } else { video.pause(); showOsd('Paused', true); }
    } else if (key === KEY.PLAY) {
      video.play();
      showOsd('');
    } else if (key === KEY.PAUSE) {
      video.pause();
      showOsd('Paused', true);
    } else if (key === KEY.LEFT) {
      seek(-10);
    } else if (key === KEY.RIGHT) {
      seek(10);
    } else if (key === KEY.REWIND) {
      seek(-60);
    } else if (key === KEY.FORWARD) {
      seek(60);
    } else if (key === KEY.DOWN) {
      if (!step(1)) { showOsd('Last video'); }
    } else if (key === KEY.UP) {
      if (!step(-1)) { showOsd('First video'); }
    } else if (key === KEY.STOP || key === KEY.BACK) {
      closePlayer();
    } else {
      return false;
    }
    return true;
  }

  function menuKey(key) {
    var typing = menuIndex === -1;
    if (key === KEY.DOWN) {
      menuIndex = Math.min(menuItems.length - 1, menuIndex + 1);
    } else if (key === KEY.UP) {
      menuIndex = Math.max(menuSave ? -1 : 0, menuIndex - 1);
    } else if (key === KEY.OK) {
      if (typing) { menuSave(); } else { menuItems[menuIndex].run(); }
      return true;
    } else if (key === KEY.BACK || (key === KEY.LEFT && !typing)) {
      closeMenu();
      return true;
    } else {
      return !typing;   // swallow stray keys unless they belong to the text box
    }
    paint();
    return true;
  }

  function browseKey(key) {
    var typing = zone === 'main' && mainIndex === -1;
    if (zone === 'side') {
      if (key === KEY.DOWN) { focusSide(sideIndex + 1); }
      else if (key === KEY.UP) { focusSide(sideIndex - 1); }
      else if (key === KEY.OK || key === KEY.RIGHT) { activateSide(); }
      else if (key === KEY.BACK) { if (window.PalmSystem && window.PalmSystem.platformBack) { window.PalmSystem.platformBack(); } }
      else { return false; }
      return true;
    }
    if (key === KEY.DOWN) {
      focusMain(mainIndex + 1);
    } else if (key === KEY.UP) {
      focusMain(mainIndex - 1);
    } else if (key === KEY.OK) {
      activateMain();
    } else if (key === KEY.RIGHT && !typing) {
      var focused = mainItems[mainIndex];
      if (focused && focused.video) { videoMenu(focused); } else if (focused && focused.search) { searchMenu(focused); }
    } else if (key === KEY.BACK || (key === KEY.LEFT && (!typing || query.selectionStart === 0))) {
      if (view === 'remote') { closeRemote(); } else { focusSide(sideIndex); }
    } else {
      return false;
    }
    return true;
  }

  document.addEventListener('keydown', function (event) {
    var key = event.keyCode;
    touched = true;
    if (aboutOpen) { closeAbout(); event.preventDefault(); return; }
    var handled = queue ? playerKey(key) : menuItems ? menuKey(key) : browseKey(key);
    if (handled) { event.preventDefault(); }
  });

  refresh();
  loadFeatured();

  // ---------- start-up screen ----------

  setTimeout(function () {
    var splash = el('splash');
    splash.className = 'gone';
    setTimeout(function () { splash.style.display = 'none'; }, 600);
  }, 5000);
})();
