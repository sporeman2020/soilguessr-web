// Soilguessr's fallback party host, used only when BroBro doesn't start a soil game (it refuses the soil kind,
// or no soil party:state arrives). It plays the game exactly as docs/brobro-requests.md item 11 asks BroBro to:
// the same phases (lobby -> round -> results -> final), events, party:state shape and scoring, so game.html
// can't tell the two apart.
//
// Who plays: your BroBro party. The party's host runs the game in their browser; the other members' browsers
// connect to it directly (WebRTC, introduced by the free PeerJS service) and send the same events BroBro would get.
// The host only lets in people who are in its BroBro party. Solo (or no BroBro connection) needs no connection.
// window.SoilHost.
window.SoilHost = window.SoilHost || (function () {
  "use strict";
  var PEERJS = "https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js";
  var MAX = 2500, ROUNDS = 5, TIMES = [0, 30, 60, 90, 120, 180, 300], GRACE = 1500;
  // Duels (Soil Classic with settings.vs, like BroBro's Duels on its Classic): everyone starts with 6,000 health;
  // score below the round's best and you lose the gap, times the round's multiplier; last one standing wins.
  // Multiplier as GeoGuessr's duels: x1 for rounds 1-4, then +0.5 a round (x1.5, x2, ...).
  var HEALTH = 6000, RUSH = [0, 10, 15, 30];
  function multiplier(n) { return n <= 4 ? 1 : 1 + 0.5 * (n - 4); }
  var KINDS = { "soil-classic": "game", "soil-satellite": "satsoil", "soil-voicememo": "voicememo", "soil-sentinel": "sentinel", "soil-wikirace": "wikirace" };
  var session = null, watching = null, roster = null, ticker = null;
  // the host's game follows its BroBro party: who's in the lobby, who's still to connect
  function hostRoster(bb) {
    if (!bb || !session || !session.roster || !session.hostId || bb.hostId !== session.hostId) return;
    // the host's BroBro party (the same one, or the one BroBro made when this game was opened)
    if (!session.bb || session.bb.id === bb.id || (session.current().phase === "lobby" && !session.roomOpen())) session.roster(bb);
  }

  // ---------- a refresh doesn't lose the game ----------
  // The host's game lives in this browser tab, so every change is saved to the tab's sessionStorage (it survives a
  // refresh, and only this tab sees it) and the game is picked up again when soil-host.js loads. Voice Memos'
  // recordings are saved one by one, beside it. The members' browsers reconnect by themselves (Remote.try).
  var SAVE = "soilguessr-hosted-game", SAVE_AUDIO = SAVE + ":audio:", SAVE_AGE = 12 * 3600 * 1000;
  function persist(g) {
    if (session !== g || !g.snapshot) return;
    try { var s = g.snapshot(); s.at = Date.now(); s.bb = g.bb || null; sessionStorage.setItem(SAVE, JSON.stringify(s)); } catch (e) {}
  }
  function persistAudio(ref, data) { try { sessionStorage.setItem(SAVE_AUDIO + ref, data); } catch (e) {} }
  function savedAudio(ref) { try { return sessionStorage.getItem(SAVE_AUDIO + ref); } catch (e) { return null; } }
  function forget(g) {
    if (g && session !== g) return;
    try {
      sessionStorage.removeItem(SAVE);
      for (var i = sessionStorage.length - 1; i >= 0; i--) { var k = sessionStorage.key(i); if (k && k.indexOf(SAVE_AUDIO) === 0) sessionStorage.removeItem(k); }
    } catch (e) {}
  }
  function restore() {
    var s = null;
    try { s = JSON.parse(sessionStorage.getItem(SAVE) || "null"); } catch (e) {}
    if (!s || !s.kind || !s.me || !s.st || Date.now() - (s.at || 0) > SAVE_AGE) { if (s) forget(); return; }
    var u = window.BroBro && BroBro.cachedUser && BroBro.cachedUser();
    if (u && u.id && u.id !== s.me.id) { forget(); return; } // someone else logged in on this tab
    var g;
    try {
      if (s.kind === "soil-wikirace") g = new WikiGame(s.me, s);
      else if (s.kind === "soil-sentinel") {
        g = new SentinelGame(s.deck || [], s.me, s);
        fetch("maps/ship-rounds.json").then(function (r) { return r.json(); }).then(function (d) { if (d && d.rounds && d.rounds.length) g.ships(d.rounds); }).catch(function () {});
      } else if (s.kind === "soil-voicememo") g = new VoiceGame(s.map, s.me, s);
      else if (KINDS[s.kind] && s.map) g = new Game(s.kind, s.map, s.me, s);
      else { forget(); return; }
    } catch (e) { forget(); return; }
    session = g;
    if (s.bb) g.open(s.bb); else persist(g);
    wake();
  }

  // ---------- helpers ----------
  function roomOf(partyId) { return "soilguessr-" + String(partyId).replace(/[^A-Za-z0-9]/g, "").slice(0, 48); }
  function loadPeer() {
    if (window.Peer) return Promise.resolve();
    if (loadPeer.p) return loadPeer.p;
    return (loadPeer.p = new Promise(function (ok, no) {
      var s = document.createElement("script"); s.src = PEERJS; s.onload = ok;
      s.onerror = function () { loadPeer.p = null; no(new Error("Couldn't load the party connection.")); };
      document.head.appendChild(s);
    }));
  }
  // ---------- BroBro's relay inside the party (docs/brobro-requests.md item 24) ----------
  // Once BroBro forwards party:relay between a party's members, the room's messages go through BroBro's socket instead of
  // PeerJS (which some networks and browsers block). A member asks BroBro once whether it relays (an answer of any kind
  // means yes; no answer means not yet, and it asks again in five minutes); until then PeerJS carries everything, and a host
  // always accepts both. Messages over 180,000 characters go in parts, and sending is paced under BroBro's limit of about
  // 20 a second: a newer state for the same player replaces one still waiting to go.
  var relay = { ok: null, asked: 0, queue: [], sent: [], timer: null, timerAt: 0, inbox: {} }, activeRoom = null;
  var PART = 180000, PER_SECOND = 15;
  function relaySocket() { var s = window.__tbSocket; return s && s.connected ? s : null; }
  function relayPing() {
    var s = relaySocket();
    if (relay.ok !== null || !s || Date.now() - relay.asked < 300000) return;
    relay.asked = Date.now();
    try { s.timeout(5000).emit("party:relay", { data: { t: "ping" } }, function (err) { if (!err) relay.ok = true; }); } catch (e) {}
  }
  function relaySend(to, msg) {
    var s; try { s = JSON.stringify(msg); } catch (e) { return; }
    var parts = [];
    if (s.length > PART) { var id = Math.random().toString(36).slice(2, 10), n = Math.ceil(s.length / PART); for (var i = 0; i < n; i++) parts.push({ t: "part", id: id, i: i, n: n, s: s.slice(i * PART, (i + 1) * PART) }); }
    else parts.push(msg);
    var key = parts.length === 1 && msg && msg.t === "state" ? (to || "host") + ":state" : null;
    if (key) for (var q = 0; q < relay.queue.length; q++) if (relay.queue[q].key === key) { relay.queue[q].data = msg; return; }
    parts.forEach(function (p) { relay.queue.push({ to: to, data: p, key: key }); });
    relayPump();
  }
  function relayPump() {
    if (relay.timer && Date.now() - relay.timerAt < 2000) return;   // a page swap clears timers: a stale one is started again
    relay.timer = null;
    var s = relaySocket(), now = Date.now();
    relay.sent = relay.sent.filter(function (t) { return now - t < 1000; });
    while (s && relay.queue.length && relay.sent.length < PER_SECOND) {
      var e = relay.queue.shift(); relay.sent.push(now);
      try { s.emit("party:relay", e.to ? { to: e.to, data: e.data } : { data: e.data }); } catch (x) {}
    }
    if (relay.queue.length) { relay.timerAt = now; relay.timer = setTimeout(function () { relay.timer = null; relayPump(); }, s ? Math.max(50, 1000 - (now - relay.sent[0])) : 1000); }
  }
  function relayAssemble(from, p) {
    if (typeof p.id !== "string" || typeof p.s !== "string" || !(p.n > 0 && p.n <= 64) || !(p.i >= 0 && p.i < p.n)) return null;
    var now = Date.now();
    for (var k in relay.inbox) if (now - relay.inbox[k].at > 60000) delete relay.inbox[k];
    var key = from + ":" + p.id, box = relay.inbox[key] || (relay.inbox[key] = { parts: [], got: 0, at: now });
    if (box.parts[p.i] === undefined) { box.parts[p.i] = p.s; box.got++; }
    if (box.got < p.n) return null;
    delete relay.inbox[key];
    try { return JSON.parse(box.parts.join("")); } catch (e) { return null; }
  }
  // party:relay { from, data } from BroBro: to this browser's room (it hosts) or to the host's game it watches
  function relayIn(m) {
    if (!m || typeof m !== "object" || m.from === undefined || m.from === null || !m.data || typeof m.data !== "object") return;
    relay.ok = true;                                     // BroBro relayed something, so it relays
    var from = String(m.from), data = m.data;
    if (data.t === "part") { data = relayAssemble(from, data); if (!data || typeof data !== "object") return; }
    if (activeRoom) activeRoom.relayIn(from, data);
    if (watching && String(watching.hostId) === from) watching.relayIn(data);
  }
  // a member reached through the relay, made to look like a PeerJS connection to the room
  function relayConn(uid) {
    var h = {}, c = { open: true, relay: true, peer: uid };
    c.on = function (ev, fn) { h[ev] = fn; };
    c.fire = function (ev, x) { if (h[ev]) try { h[ev](x); } catch (e) {} };
    c.send = function (msg) { if (c.open) relaySend(uid, msg); };
    c.close = function () { if (!c.open) return; c.open = false; relaySend(uid, { t: "bye" }); c.fire("close"); };
    c.dropped = function () { if (!c.open) return; c.open = false; c.fire("close"); };
    return c;
  }
  function km(a, b) {
    var R = 6371, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  // USDA texture classes, the same polygons as game.html's triangle ([sand, clay] corners)
  var TEX = {
    "clay": [[0, 100], [45, 55], [45, 40], [20, 40], [0, 60]], "sandy clay": [[45, 55], [65, 35], [45, 35]],
    "silty clay": [[0, 60], [20, 40], [0, 40]], "clay loam": [[20, 40], [45, 40], [45, 27], [20, 27]],
    "silty clay loam": [[0, 40], [20, 40], [20, 27], [0, 27]], "sandy clay loam": [[45, 35], [65, 35], [80, 20], [52, 20], [45, 27]],
    "loam": [[45, 27], [23, 27], [43, 7], [52, 7], [52, 20]], "silt loam": [[23, 27], [0, 27], [0, 12], [8, 12], [20, 0], [50, 0], [43, 7]],
    "silt": [[0, 12], [8, 12], [20, 0], [0, 0]], "sandy loam": [[52, 20], [80, 20], [85, 15], [70, 0], [50, 0], [43, 7], [52, 7]],
    "loamy sand": [[85, 15], [90, 10], [85, 0], [70, 0]], "sand": [[90, 10], [100, 0], [85, 0]]
  };
  function texture(s) {
    if (!s) return null;
    var x = s.sand, y = s.clay;
    for (var name in TEX) {
      var p = TEX[name], inside = false;
      for (var i = 0, j = p.length - 1; i < p.length; j = i++) {
        if (((p[i][1] > y) !== (p[j][1] > y)) && (x < (p[j][0] - p[i][0]) * (y - p[i][1]) / ((p[j][1] - p[i][1]) || 1e-9) + p[i][0])) inside = !inside;
      }
      if (inside) return name;
    }
    return y >= 40 ? "clay" : "loam";
  }
  function norm(s) { var t = (s.sand || 0) + (s.silt || 0) + (s.clay || 0) || 1; return { sand: s.sand * 100 / t, silt: s.silt * 100 / t, clay: s.clay * 100 / t }; }
  // item 11's scoring
  function soilScore(g, t) {
    var a = norm(t), d = Math.sqrt((Math.pow(g.sand - a.sand, 2) + Math.pow(g.silt - a.silt, 2) + Math.pow(g.clay - a.clay, 2)) / 2);
    return { off: d, pts: d <= 2 ? MAX : Math.round(MAX * Math.exp(-(d - 2) / 11.5)) };
  }
  function placeScore(d, max) { return d < 0.15 ? max : Math.round(max * Math.exp(-d / 1492.7)); }
  function validSoil(s) {
    if (!s || typeof s !== "object") return null;
    var v = ["sand", "silt", "clay"].map(function (k) { return Number(s[k]); });
    if (v.some(function (n) { return !isFinite(n) || n < 0 || n > 100; }) || Math.abs(v[0] + v[1] + v[2] - 100) > 1.5) return null;
    return { sand: v[0], silt: v[1], clay: v[2] };
  }

  // ---------- the map's spots: the map the host picked, and only that one (there's no default map) ----------
  // BroBro's spots for that map; Soilguessr's starter map only when it's the map asked for. Anything else that
  // can't be loaded is an error the page shows, never a quiet swap to another map.
  function loadSpots(mapId) {
    if (!mapId) return Promise.reject(new Error("Pick a map first."));
    if (mapId === "soilguessr:starter") {
      return fetch("maps/starter.json").then(function (r) { return r.json(); }).then(function (m) {
        return { id: "soilguessr:starter", name: m.name || "Soils of the world", spots: m.spots.filter(function (s) { return s.soil && s.soil.sand != null; }) };
      });
    }
    if (!window.SoilToolbar || !SoilToolbar.connected()) return Promise.reject(new Error("That map is on BroBro: connect to BroBro to play it."));
    return SoilToolbar.api("/api/maps/" + encodeURIComponent(mapId)).then(function (m) {
      var list = m && (m.locations || m.spots || (m.map && (m.map.locations || m.map.spots)));
      list = (list || []).map(function (s) { return { lat: Number(s.lat), lng: Number(s.lng != null ? s.lng : s.lon), panoId: s.panoId || s.pano || null, heading: s.heading || 0, label: s.label || s.name || null, soil: s.soil || null }; })
        .filter(function (s) { return isFinite(s.lat) && isFinite(s.lng); });
      if (list.length < 1) throw new Error("That map has no places in it.");
      return { id: mapId, name: (m.name || (m.map && m.map.name) || "BroBro map"), spots: list };
    }, function () { throw new Error("BroBro didn't send that map."); });
  }
  // soil for a spot that has none yet (SoilGrids WCS via js/spot-finder.js), or null
  function soilFor(spot) {
    if (spot.soil && spot.soil.sand != null) return Promise.resolve(spot.soil);
    if (!window.SpotFinder || !SpotFinder.soilAt) return Promise.resolve(null);
    return SpotFinder.soilAt(spot.lat, spot.lng).then(function (s) { return s && s.sand != null ? (spot.soil = s) : null; }, function () { return null; });
  }

  // ---------- the game, run by the host ----------
  function Game(kind, map, me, saved) {
    var self = this, listeners = [], room = null;
    var now = function () { return Date.now(); };
    var st = {
      id: "local-" + Math.random().toString(36).slice(2, 10), local: true, kind: kind, phase: "lobby", round: 0, totalRounds: Math.min(ROUNDS, map.spots.length),
      hostId: me.id, members: [], settings: { timeLimit: 0, expert: false, vs: false, vsRush: 0 }, options: { timeLimit: TIMES, vsRush: RUSH },
      map: { id: map.id, name: map.name, locationCount: map.spots.length }, location: null, roundEndsAt: null, isLastRound: false, history: [], lastRound: null
    };
    var plan = [], truth = null, guesses = {}, deck = shuffle(map.spots.slice());
    function member(u) { var m = { id: u.id, username: u.username || "Player", avatar: u.avatar || null, points: 0, guessed: false, participating: st.phase === "lobby", roundsPlayed: 0, timeMs: 0 }; if (st.vs) m.health = st.phase === "lobby" ? HEALTH : 0; return m; }
    st.members.push(member(me)); st.members[0].participating = true;
    function find(id) { return st.members.find(function (m) { return m.id === id; }); }
    // the next playable spot (soil found), drawn from the shuffled map; skips spots with no soil, like BroBro should
    var tries = 0;
    function draw() {
      var spot = deck.shift();
      if (!spot && st.settings.vs && tries < 3) { tries++; deck = shuffle(map.spots.slice()); spot = deck.shift(); }
      if (!spot) return Promise.resolve(null);
      return soilFor(spot).then(function (s) { if (s) tries = 0; return s ? spot : draw(); });
    }
    function prefetch() { // round n+1's spot while round n plays (round 1's in the lobby)
      if ((!st.settings.vs && plan.length >= st.totalRounds) || plan.pending) return;
      plan.pending = draw().then(function (s) { plan.pending = null; if (s) plan.push(s); else st.totalRounds = Math.max(1, plan.length); });
    }
    function spotFor(n) {
      if (plan[n - 1]) return Promise.resolve(plan[n - 1]);
      return (plan.pending || Promise.resolve()).then(function () { if (plan[n - 1]) return plan[n - 1]; prefetch(); return plan.pending ? plan.pending.then(function () { return plan[n - 1] || null; }) : null; });
    }
    function publish() {
      st.serverNow = now();
      var json = JSON.parse(JSON.stringify(st));
      listeners.forEach(function (fn) { try { fn(json); } catch (e) {} });
      if (room) room.each(function (id, c) { try { c.send({ t: "state", state: json }); } catch (e) {} });
      persist(self);
    }
    function startRound(n) {
      return spotFor(n).then(function (spot) {
        if (!spot) { finish(); return; }
        st.phase = "round"; st.round = n; st.isLastRound = !st.settings.vs && n >= st.totalRounds; guesses = {}; truth = spot;
        if (st.settings.vs) { st.vs.multiplier = multiplier(n); st.totalRounds = n; }
        st.location = { lat: spot.lat, lng: spot.lng, panoId: spot.panoId || null, heading: spot.heading || 0 }; // never the soil before the round closes
        st.startedAt = now();
        st.roundEndsAt = st.settings.timeLimit ? now() + st.settings.timeLimit * 1000 : null;
        st.members.forEach(function (m) { m.guessed = false; m.participating = !st.settings.vs || m.health > 0; });
        publish(); prefetch();
      });
    }
    function closeRound() {
      if (st.phase !== "round") return;
      var sat = kind === "soil-satellite", t = truth, list = [];
      st.members.forEach(function (m) {
        if (!m.participating) return;
        var g = guesses[m.id] || {}, d = g.lat != null ? km(g, t) : null;
        var soil = sat ? null : g.soil || null, sc = soil ? soilScore(soil, t.soil) : null;
        var placePts = d == null ? 0 : placeScore(d, sat ? 2 * MAX : MAX), soilPts = sc ? sc.pts : 0;
        m.points += placePts + soilPts; m.roundsPlayed += 1; m.timeMs += g.timeMs || 0;
        list.push({ userId: m.id, username: m.username, lat: g.lat != null ? g.lat : null, lng: g.lng != null ? g.lng : null, soil: soil, texture: soil ? texture(soil) : null,
          soilOff: sc ? Math.round(sc.off * 10) / 10 : null, distanceKm: d, soilPts: soilPts, placePts: placePts, points: placePts + soilPts, timeMs: g.timeMs || null });
      });
      list.sort(function (a, b) { return b.points - a.points; });
      var n = norm(t.soil);
      st.lastRound = { round: st.round, location: { lat: t.lat, lng: t.lng, panoId: t.panoId || null, label: t.label || null, soil: t.soil,
        truth: { sand: Math.round(n.sand * 10) / 10, silt: Math.round(n.silt * 10) / 10, clay: Math.round(n.clay * 10) / 10 } }, guesses: list };
      if (st.settings.vs) { // the duel: everyone below the round's best loses the gap, times the multiplier
        var best = list.reduce(function (b, g) { return Math.max(b, g.points); }, 0), dmg = {}, mult = st.vs.multiplier;
        list.forEach(function (g) {
          var m = find(g.userId), d = Math.round((best - g.points) * mult);
          dmg[g.userId] = d; m.health = Math.max(0, m.health - d);
        });
        st.lastRound.vs = { damage: dmg, multiplier: mult };
        st.isLastRound = st.members.filter(function (m) { return m.health > 0; }).length <= 1;
      }
      st.history.push(st.lastRound);
      st.phase = "results"; st.roundEndsAt = null;
      publish();
    }
    function finish() { st.phase = "final"; st.location = null; st.roundEndsAt = null; publish(); }
    function reset() {
      st.round = 0; st.history = []; st.lastRound = null; st.location = null; st.isLastRound = false;
      st.members.forEach(function (m) { m.points = 0; m.guessed = false; m.participating = true; m.roundsPlayed = 0; m.timeMs = 0; });
      plan = []; deck = shuffle(map.spots.slice()); st.totalRounds = Math.min(ROUNDS, map.spots.length);
      if (st.settings.vs) { st.vs = { start: HEALTH, multiplier: 1 }; st.members.forEach(function (m) { m.health = HEALTH; }); st.totalRounds = 1; }
      else { delete st.vs; st.members.forEach(function (m) { delete m.health; }); }
      prefetch();
    }
    // the clock: closes a timed round (checked every second; route.js page swaps stop timers, so wake() restarts it)
    self.tick = function () { if (st.phase === "round" && st.roundEndsAt && now() > st.roundEndsAt + GRACE) closeRound(); };
    // every event, from this browser or a member's, answered { ok, error } like BroBro
    self.handle = function (from, ev, data) {
      data = data || {};
      var m = find(from), host = from === st.hostId;
      if (!m && ev !== "party:leave") return { ok: false, error: "You're not in this party." };
      switch (ev) {
        case "party:create": return { ok: true };
        case "party:settings":
          if (!host) return { ok: false, error: "Only the host can change the settings." };
          if (st.phase !== "lobby") return { ok: false, error: "Settings change in the lobby." };
          if (data.timeLimit != null && TIMES.indexOf(Number(data.timeLimit)) !== -1) st.settings.timeLimit = Number(data.timeLimit);
          if (data.vs != null) { if (kind !== "soil-classic") return { ok: false, error: "Duels are Soil Classic only." }; st.settings.vs = !!data.vs; }
          if (data.vsRush != null && RUSH.indexOf(Number(data.vsRush)) !== -1) st.settings.vsRush = Number(data.vsRush);
          if (data.expert) return publish(), { ok: false, error: "Expert needs BroBro's server (soil group, elevation and climate answers)." };
          // the host picked another map (on the home page): the lobby moves to it
          if (data.mapId && data.mapId !== map.id) {
            var want = String(data.mapId);
            loadSpots(want).then(function (mm) {
              if (st.phase !== "lobby" || !mm.spots.length) return;
              map = mm; st.map = { id: mm.id, name: mm.name, locationCount: mm.spots.length };
              plan = []; deck = shuffle(map.spots.slice()); reset(); publish();
            }).catch(function () {}); // couldn't load it: the lobby keeps the map it has
          }
          publish(); return { ok: true };
        case "party:start":
          if (!host) return { ok: false, error: "Only the host can start." };
          if (st.phase === "round") return { ok: false, error: "The game is on." };
          if (st.settings.vs && st.members.length < 2) return { ok: false, error: "A duel needs at least one friend. Invite one from the Friends list." };
          reset(); startRound(1); return { ok: true };
        case "party:guess":
          if (st.phase !== "round" || !m.participating) return { ok: false, error: "This round is closed." };
          if (st.roundEndsAt && now() > st.roundEndsAt + GRACE) return { ok: false, error: "Time's up." };
          if (m.guessed) return { ok: false, error: "Your guess is in." };
          var lat = Number(data.lat), lng = Number(data.lng), hasPin = data.lat != null && isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
          guesses[m.id] = { lat: hasPin ? lat : null, lng: hasPin ? lng : null, soil: kind === "soil-satellite" ? null : validSoil(data.soil), timeMs: now() - st.startedAt };
          m.guessed = true;
          // duel rush: after the first guess, the others have vsRush seconds
          if (st.settings.vs && st.settings.vsRush && Object.keys(guesses).length === 1) {
            var until = now() + st.settings.vsRush * 1000;
            if (!st.roundEndsAt || until < st.roundEndsAt) st.roundEndsAt = until;
          }
          if (st.members.every(function (x) { return !x.participating || x.guessed; })) closeRound(); else publish();
          return { ok: true };
        case "party:endRound":
          if (!host) return { ok: false, error: "Only the host can end the round." };
          closeRound(); return { ok: true };
        case "party:next":
          if (!host) return { ok: false, error: "Only the host can go on." };
          if (st.phase !== "results") return { ok: false, error: "Not now." };
          if (st.isLastRound) finish(); else startRound(st.round + 1);
          return { ok: true };
        case "party:toLobby":
          if (!host) return { ok: false, error: "Only the host can do that." };
          reset(); st.phase = "lobby"; publish(); return { ok: true };
        case "party:leave":
          if (host) { self.end(); return { ok: true }; }
          st.members = st.members.filter(function (x) { return x.id !== from; });
          if (room) room.drop(from);
          if (self.bb) st.invited = invitedOf(self.bb, st.members);
          if (st.phase === "round" && st.members.every(function (x) { return !x.participating || x.guessed; })) closeRound(); else publish();
          return { ok: true };
      }
      return { ok: false, error: "Unknown move." };
    };
    self.onState = function (fn) { listeners.push(fn); };
    self.current = function () { st.serverNow = now(); return JSON.parse(JSON.stringify(st)); };
    self.emit = function (ev, data) { return Promise.resolve(self.handle(me.id, ev, data)); };
    self.page = function () { return KINDS[kind]; };
    // open the room for the BroBro party's other members; the lobby lists the whole BroBro party, with the ones
    // whose browser hasn't connected yet as `invited`
    self.hostId = me.id;
    self.roomOpen = function () { return !!room; };
    self.open = function (bbParty) { if (bbParty && bbParty.id && bbParty.members) self.roster(bbParty); };
    // the room opens once the BroBro party has someone besides the host (now, or when a friend joins later)
    function openRoom() {
      if (room || !self.bb || self.bb.members.length < 2) return;
      st.room = roomOf(self.bb.id); st.bbPartyId = self.bb.id;
      room = new Room(self.bb, st.hostId, {
        joined: function (u) { if (!find(u.id)) st.members.push(member({ id: u.id, username: u.username, avatar: u.avatar })); self.roster(); },
        emit: function (uid, ev, data) { return self.handle(uid, ev, data); },
        gone: function (uid) { if (find(uid) && session === self) self.handle(uid, "party:leave"); }
      });
    }
    self.roster = function (bb) {
      if (bb) self.bb = bb;
      if (!self.bb) return;
      openRoom();
      var ids = self.bb.members.map(function (x) { return x.id; });
      // someone who left the BroBro party leaves the lobby too
      if (st.phase === "lobby") st.members = st.members.filter(function (m) { return m.id === st.hostId || ids.indexOf(m.id) !== -1; });
      st.invited = invitedOf(self.bb, st.members);
      publish();
    };
    self.end = function () {
      st.phase = "final";
      if (room) room.close();
      listeners.forEach(function (fn) { try { fn(null); } catch (e) {} });
      forget(self);
      if (session === self) session = null;
    };
    self.snapshot = function () { return { kind: kind, me: me, map: map, st: st, plan: plan.slice(), truth: truth, guesses: guesses, deck: deck }; };
    if (saved) { st = saved.st; plan = saved.plan || []; truth = saved.truth || null; guesses = saved.guesses || {}; deck = saved.deck || shuffle(map.spots.slice()); }
    prefetch();
  }

  // the BroBro party's members who aren't in the game yet (their browser hasn't connected to the host)
  function invitedOf(bb, members) {
    return ((bb && bb.members) || []).filter(function (x) { return !members.some(function (m) { return m.id === x.id; }); })
      .map(function (x) { return { id: x.id, username: x.username || "Player", avatar: x.avatar || null }; });
  }

  // ---------- the host's room: the BroBro party's other members connect here (PeerJS) ----------
  // on.joined(user), on.emit(uid, ev, data) -> {ok, error}, on.gone(uid) (30 s after a connection drops, unless back)
  function Room(bbParty, hostId, on) {
    var self = this, peer = null, conns = {}, dead = false, viaRelay = {};
    self.send = function (uid, msg) { var c = conns[uid]; if (c) try { c.send(msg); } catch (e) {} };
    self.each = function (fn) { for (var id in conns) fn(id, conns[id]); };
    self.drop = function (uid) { var c = conns[uid]; if (c) { delete conns[uid]; try { c.close(); } catch (e) {} } };
    // a member's connection, through PeerJS or BroBro's relay: the same hello, emits and acks either way
    function accept(c) {
      c.on("data", function (msg) {
        if (!msg || typeof msg !== "object") return;
        if (msg.t === "hello") {
          var u = msg.user || {};
          // only people in this BroBro party (its latest roster); through the relay, BroBro has already said who sent it
          var bb = roster && roster.id === bbParty.id ? roster : bbParty;
          var ok = (bb.members || []).some(function (x) { return x.id === u.id; }) && !(c.relay && String(u.id) !== c.peer);
          if (!ok || u.id === hostId) { c.send({ t: "no", error: "You're not in this party." }); setTimeout(function () { c.close(); }, 200); return; }
          if (conns[u.id] && conns[u.id] !== c) try { conns[u.id].close(); } catch (e) {}
          conns[u.id] = c; c.userId = u.id; c.sent = {};
          on.joined(u);
        } else if (msg.t === "emit" && c.userId) {
          c.send({ t: "ack", rid: msg.rid, res: on.emit(c.userId, String(msg.ev), msg.data) });
        }
      });
      c.on("close", function () {
        var uid = c.userId; if (!uid || conns[uid] !== c) return;
        delete conns[uid];
        setTimeout(function () { if (!dead && !conns[uid]) on.gone(uid); }, 30000); // time enough for a refresh
      });
    }
    function start() {
      loadPeer().then(function () {
        if (dead) return;
        peer = new window.Peer(roomOf(bbParty.id));
        peer.on("connection", accept);
        // an old tab still holds the room: try again shortly
        peer.on("error", function (e) { if (e && e.type === "unavailable-id" && !dead) setTimeout(function () { if (dead) return; try { peer.destroy(); } catch (x) {} start(); }, 4000); });
      }).catch(function () {});
    }
    start();
    // a member's message through BroBro's relay: a hello opens (or reopens) its connection, a bye closes it
    self.relayIn = function (from, msg) {
      if (dead) return;
      var c = viaRelay[from];
      if (msg.t === "hello" && (!c || !c.open)) { c = viaRelay[from] = relayConn(from); accept(c); }
      if (!c || !c.open) return;
      if (msg.t === "bye") { c.dropped(); return; }
      c.fire("data", msg);
    };
    activeRoom = self;
    self.close = function () {
      dead = true;
      if (activeRoom === self) activeRoom = null;
      self.each(function (id, c) { try { c.send({ t: "state", state: null }); c.close(); } catch (e) {} });
      conns = {}; viaRelay = {};
      if (peer) try { peer.destroy(); } catch (e) {}
    };
  }

  // ---------- Streetview Voice Memos, as docs/README-for-brobro.md "simultaneous chains" ----------
  // Every member starts a chain; each step has a speak phase (everyone records a take for the next player in
  // their chain) and a listen phase (everyone hears the memo sent to them and pins it). Each pin scores for its
  // distance to its chain's first place. Recordings go from browser to browser through the room (BroBro doesn't
  // store them yet): a memo travels as { ref } in the state, and its audio (a data: URL) is sent once to each
  // player who may hear it, just before the state that first shows it to them.
  var VM_MIN = 2, VM_MAX = 12, SPEAK = [15, 30, 45, 60, 90, 120, 180], SEARCH = [15, 30, 45, 60, 90, 120, 180, 300], READY = 5000, UPLOAD = 10000;
  function VoiceGame(map, me, saved) {
    var self = this, listeners = [], room = null, audio = {}, nMemo = 0;
    var now = function () { return Date.now(); };
    var S = {
      id: "local-" + Math.random().toString(36).slice(2, 10), local: true, kind: "soil-voicememo", phase: "lobby", hostId: me.id,
      members: [{ id: me.id, username: me.username || "You", avatar: me.avatar || null, points: 0 }], invited: [],
      settings: { speakTime: 60, searchTime: 60, chains: 1 }, options: { speakTime: SPEAK, searchTime: SEARCH, chains: [1] },
      map: { id: map.id, name: map.name, locationCount: map.spots.length },
      hop: 0, hops: 0, readyEndsAt: null, phaseEndsAt: null, done: [], chains: null
    };
    // what only the host knows: each chain's places and memos, who is on which chain this step
    var order = [], C = [], rec = {}, gone = {}, spare = [];
    function find(id) { return S.members.find(function (m) { return m.id === id; }); }
    function idx(uid) { return order.indexOf(uid); }
    // at step h, player i speaks for chain (i - h + 1) and listens on chain (i - h), both mod N
    function speakChain(uid) { var N = order.length; return ((idx(uid) - S.hop + 1) % N + N) % N; }
    function listenChain(uid) { var N = order.length; return ((idx(uid) - S.hop) % N + N) % N; }
    function stepOf(c) { return C[c].hops[S.hop - 1]; }
    function sync() { var N = S.members.length; S.settings.chains = Math.max(1, N); S.options.chains = [Math.max(1, N)]; }
    function publish() {
      S.serverNow = now();
      listeners.forEach(function (fn) { try { fn(view(me.id, true)); } catch (e) {} });
      if (room) room.each(function (uid, c) {
        var v = view(uid, false);
        refs(v).forEach(function (m) { if (!c.sent[m.ref] && audio[m.ref]) { c.sent[m.ref] = 1; try { c.send({ t: "memo", id: m.ref, data: audio[m.ref] }); } catch (e) {} } });
        try { c.send({ t: "state", state: v }); } catch (e) {}
      });
      persist(self);
    }
    function refs(v) {
      var out = [];
      if (v.you && v.you.memo && v.you.memo.ref) out.push(v.you.memo);
      (v.chains || []).forEach(function (c) { c.hops.forEach(function (h) { if (h.memo && h.memo.ref) out.push(h.memo); }); });
      return out;
    }
    // one player's view: their own task only; the places and memos of others stay with the host
    function view(uid, fill) {
      var v = JSON.parse(JSON.stringify(S));
      v.recording = !!rec[uid];
      if ((S.phase === "speak" || S.phase === "listen") && idx(uid) !== -1) {
        var doneMe = S.done.indexOf(uid) !== -1;
        if (S.phase === "speak") {
          var c = speakChain(uid), st = stepOf(c);
          v.you = { chain: c, location: doneMe ? null : st.target, to: st.listenerId, done: doneMe };
        } else {
          var c2 = listenChain(uid), st2 = stepOf(c2);
          v.you = { chain: c2, memo: doneMe || !st2.memo ? null : JSON.parse(JSON.stringify(st2.memo)), from: st2.speakerId, done: doneMe };
        }
      }
      if (fill) refs(v).forEach(function (m) { m.url = audio[m.ref] || null; });
      return v;
    }
    function randomSpot() { var s = map.spots[Math.floor(Math.random() * map.spots.length)]; return { lat: s.lat, lng: s.lng, panoId: s.panoId || null, heading: s.heading || 0, label: s.label || null }; }
    function beginPhase(ph) {
      S.phase = ph; S.done = []; rec = {};
      S.readyEndsAt = now() + READY;
      S.phaseEndsAt = S.readyEndsAt + (ph === "speak" ? S.settings.speakTime : S.settings.searchTime) * 1000;
      // players who left are done at once, and so is a listener whose speaker sent nothing (the next place is random)
      order.forEach(function (uid) { if (gone[uid] || (ph === "listen" && !stepOf(listenChain(uid)).memo)) autoDone(uid); });
      if (S.done.length >= order.length) return next();
      publish();
    }
    function beginSpeak() {
      S.hop += 1;
      C.forEach(function (ch, c) {
        var N = order.length, speaker = order[(c + S.hop - 1) % N], listener = order[(c + S.hop) % N], target;
        if (S.hop === 1) target = { lat: ch.origin.lat, lng: ch.origin.lng, panoId: ch.origin.panoId, heading: ch.origin.heading, kind: "origin", label: ch.origin.label };
        else {
          var last = ch.hops[S.hop - 2];
          target = last.guess ? { lat: last.guess.lat, lng: last.guess.lng, kind: "guess" } : (function () { var r = randomSpot(); r.kind = "lost"; return r; })();
        }
        ch.hops.push({ speakerId: speaker, listenerId: listener, target: target, memo: null, guess: null, km: null, points: 0 });
      });
      beginPhase("speak");
    }
    // a player who ran out of time (or left): no memo, or no pin
    function autoDone(uid) {
      if (S.done.indexOf(uid) !== -1) return;
      if (S.phase === "listen") { var h = stepOf(listenChain(uid)); h.guess = null; h.km = null; h.points = 0; }
      S.done.push(uid);
    }
    function next() {
      if (S.phase === "speak") return beginPhase("listen");
      if (S.hop < S.hops) return beginSpeak();
      // every chain is done: the results show them all
      S.phase = "results"; S.readyEndsAt = S.phaseEndsAt = null; S.done = [];
      S.chains = C.map(function (ch) {
        var hops = ch.hops.map(function (h) { return { speakerId: h.speakerId, listenerId: h.listenerId, target: { lat: h.target.lat, lng: h.target.lng }, guess: h.guess, km: h.km, points: h.points, memo: h.memo }; });
        var lastPin = hops[hops.length - 1];
        return { starter: ch.starter, order: ch.order, origin: { lat: ch.origin.lat, lng: ch.origin.lng, label: ch.origin.label }, finalKm: lastPin ? lastPin.km : null, hops: hops };
      });
      publish();
    }
    function finishedOne(uid) {
      if (S.done.indexOf(uid) === -1) S.done.push(uid);
      if (S.done.length >= order.length) next(); else publish();
    }
    self.tick = function () {
      if (S.phase !== "speak" && S.phase !== "listen") return;
      // the speaker's upload needs a moment after the clock; the listener's pin is accepted 1.5 s late
      var late = S.phase === "speak" ? UPLOAD : GRACE;
      if (now() > S.phaseEndsAt + late) { order.forEach(autoDone); next(); }
    };
    self.handle = function (from, ev, data) {
      data = data || {};
      var m = find(from), host = from === S.hostId;
      if (!m && ev !== "party:leave") return { ok: false, error: "You're not in this party." };
      switch (ev) {
        case "party:create": return { ok: true };
        case "party:settings":
          if (!host || S.phase !== "lobby") return { ok: false, error: "Only the host can change that in the lobby." };
          if (data.speakTime != null && SPEAK.indexOf(Number(data.speakTime)) !== -1) S.settings.speakTime = Number(data.speakTime);
          if (data.searchTime != null && SEARCH.indexOf(Number(data.searchTime)) !== -1) S.settings.searchTime = Number(data.searchTime);
          if (data.mapId && data.mapId !== map.id) {
            loadSpots(data.mapId).then(function (mm) { if (mm.spots.length) { map = mm; S.map = { id: mm.id, name: mm.name, locationCount: mm.spots.length }; publish(); } }).catch(function () {});
          }
          publish(); return { ok: true };
        case "party:start":
          if (!host || S.phase !== "lobby") return { ok: false, error: "Only the host can start." };
          if (S.members.length < VM_MIN) return { ok: false, error: "Voice Memos needs at least " + VM_MIN + " players in the game." };
          if (S.members.length > VM_MAX) return { ok: false, error: "At most " + VM_MAX + " players." };
          order = S.members.map(function (x) { return x.id; }); gone = {};
          var picks = shuffle(map.spots.slice());
          C = order.map(function (uid, i) {
            var s = picks[i % picks.length];
            return { starter: uid, order: order.slice(i).concat(order.slice(0, i)), origin: { lat: s.lat, lng: s.lng, panoId: s.panoId || null, heading: s.heading || 0, label: s.label || null }, hops: [] };
          });
          spare = picks.slice(order.length);
          S.members.forEach(function (x) { x.points = 0; });
          S.hop = 0; S.hops = order.length - 1; S.chains = null; sync();
          beginSpeak(); return { ok: true };
        case "party:swapSpot":
          if (S.phase !== "speak" || S.hop !== 1 || rec[from] || idx(from) === -1) return { ok: false, error: "You can only swap the starting place, before you record." };
          if (!spare.length) return { ok: false, error: "No other places left." };
          var ch = C[speakChain(from)], sp = spare.shift();
          ch.origin = { lat: sp.lat, lng: sp.lng, panoId: sp.panoId || null, heading: sp.heading || 0, label: sp.label || null };
          ch.hops[0].target = { lat: sp.lat, lng: sp.lng, panoId: ch.origin.panoId, heading: ch.origin.heading, kind: "origin", label: ch.origin.label };
          publish(); return { ok: true };
        case "party:record":
          if (S.phase !== "speak" || idx(from) === -1 || S.done.indexOf(from) !== -1 || rec[from]) return { ok: false, error: "Not now." };
          rec[from] = true; publish(); return { ok: true };
        case "party:memo":
          if (S.phase !== "speak" || idx(from) === -1 || S.done.indexOf(from) !== -1) return { ok: false, error: "Not now." };
          var mm = data.memo || {};
          if (typeof mm.data !== "string" || !/^data:audio\//.test(mm.data) || mm.data.length > 6e6) return { ok: false, error: "That recording didn't come through." };
          var ref = "m" + (++nMemo); audio[ref] = mm.data; persistAudio(ref, mm.data);
          var tr = Array.isArray(mm.transcript) ? mm.transcript.slice(0, 200).map(function (s) { return { t: Number(s.t) || 0, text: String(s.text || "").slice(0, 500) }; }) : [];
          stepOf(speakChain(from)).memo = { ref: ref, url: null, durMs: Math.max(0, Number(mm.durMs) || 0), transcript: tr, transcribed: !!mm.transcribed };
          finishedOne(from); return { ok: true };
        case "party:guess":
          if (S.phase !== "listen" || idx(from) === -1 || S.done.indexOf(from) !== -1) return { ok: false, error: "Not now." };
          if (now() > S.phaseEndsAt + GRACE) return { ok: false, error: "Time's up." };
          var lat = Number(data.lat), lng = Number(data.lng), pin = data.lat != null && isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
          var c = listenChain(from), h = stepOf(c);
          h.guess = pin ? { lat: lat, lng: lng } : null;
          h.km = pin ? km(h.guess, C[c].origin) : null;
          h.points = pin ? Math.round(5000 * Math.exp(-h.km / 1492.7)) : 0;
          m.points += h.points;
          finishedOne(from); return { ok: true };
        case "party:next":
          if (!host || S.phase !== "results") return { ok: false, error: "Only the host moves the party on." };
          S.phase = "final"; publish(); return { ok: true };
        case "party:toLobby":
          if (!host) return { ok: false, error: "Only the host." };
          S.phase = "lobby"; S.hop = 0; S.hops = 0; S.chains = null; S.done = []; S.readyEndsAt = S.phaseEndsAt = null;
          S.members.forEach(function (x) { x.points = 0; });
          if (self.bb) S.invited = invitedOf(self.bb, S.members);
          publish(); return { ok: true };
        case "party:leave":
          if (host) { self.end(); return { ok: true }; }
          if (room) room.drop(from);
          if (S.phase === "lobby" || S.phase === "final" || S.phase === "results") { S.members = S.members.filter(function (x) { return x.id !== from; }); sync(); }
          else { gone[from] = true; autoDoneNow(from); }
          if (self.bb) S.invited = invitedOf(self.bb, S.members);
          publish(); return { ok: true };
      }
      return { ok: false, error: "Unknown move." };
    };
    function autoDoneNow(uid) { if (S.phase !== "speak" && S.phase !== "listen") return; autoDone(uid); if (S.done.length >= order.length) next(); }
    self.onState = function (fn) { listeners.push(fn); };
    self.current = function () { S.serverNow = now(); return view(me.id, true); };
    self.emit = function (ev, data) { return Promise.resolve(self.handle(me.id, ev, data)); };
    self.page = function () { return "voicememo"; };
    self.hostId = me.id;
    self.roomOpen = function () { return !!room; };
    self.open = function (bbParty) { if (bbParty && bbParty.id && bbParty.members) self.roster(bbParty); };
    function openRoom() {
      if (room || !self.bb || self.bb.members.length < 2) return;
      S.room = roomOf(self.bb.id); S.bbPartyId = self.bb.id;
      room = new Room(self.bb, S.hostId, {
        joined: function (u) {
          if (!find(u.id)) { if (S.phase !== "lobby") return; S.members.push({ id: u.id, username: u.username || "Player", avatar: u.avatar || null, points: 0 }); sync(); }
          delete rec[u.id]; // back after a refresh mid-take: the take was lost with the page, so they may record again
          self.roster();
        },
        emit: function (uid, ev, data) { return self.handle(uid, ev, data); },
        gone: function (uid) { if (find(uid) && session === self) self.handle(uid, "party:leave"); }
      });
    }
    self.roster = function (bb) {
      if (bb) self.bb = bb;
      if (!self.bb) return;
      openRoom();
      var ids = self.bb.members.map(function (x) { return x.id; });
      if (S.phase === "lobby") { S.members = S.members.filter(function (x) { return x.id === S.hostId || ids.indexOf(x.id) !== -1; }); sync(); }
      S.invited = invitedOf(self.bb, S.members);
      publish();
    };
    self.end = function () {
      S.phase = "final";
      if (room) room.close();
      listeners.forEach(function (fn) { try { fn(null); } catch (e) {} });
      forget(self);
      if (session === self) session = null;
    };
    // the recordings are saved on their own as they come in (persistAudio), not with every change
    self.snapshot = function () { return { kind: "soil-voicememo", me: me, map: map, S: S, st: { phase: S.phase }, order: order, C: C, rec: rec, gone: gone, spare: spare, nMemo: nMemo }; };
    if (saved) {
      S = saved.S; order = saved.order || []; C = saved.C || []; rec = saved.rec || {}; gone = saved.gone || {}; spare = saved.spare || []; nMemo = saved.nMemo || 0;
      delete rec[me.id]; // the host's own take in progress went with the page
      for (var i = 1; i <= nMemo; i++) { var a = savedAudio("m" + i); if (a) audio["m" + i] = a; }
    }
  }

  // ---------- Sentinel: find a real ship from the picture around it (maps/ship-rounds.json) ----------
  // lobby -> round -> results -> final, like Soil Classic: every player pins where the ship was, the round closes
  // when everyone has or the clock runs out, points = 5000·e^(−km/300). The clue (name, type, flag, the picture's
  // centre and the track before T) goes to everyone; the reveal (the whole track, where and when) only in results.
  var SHIP_SCALE = 300, SHIP_MAX = 5000;
  function SentinelGame(ships, me, saved) {
    var self = this, listeners = [], room = null, deck = [], truth = null, guesses = {};
    var now = function () { return Date.now(); };
    var st = {
      id: "local-" + Math.random().toString(36).slice(2, 10), local: true, kind: "soil-sentinel", phase: "lobby", round: 0, totalRounds: Math.min(ROUNDS, ships.length),
      hostId: me.id, members: [], invited: [], settings: { timeLimit: 0 }, options: { timeLimit: TIMES },
      map: { id: "sentinel:ships", name: "Ship tracking", locationCount: ships.length }, location: null, roundEndsAt: null, isLastRound: false, history: [], lastRound: null
    };
    function member(u) { return { id: u.id, username: u.username || "Player", avatar: u.avatar || null, points: 0, guessed: false, participating: st.phase === "lobby" }; }
    st.members.push(member(me)); st.members[0].participating = true;
    function find(id) { return st.members.find(function (m) { return m.id === id; }); }
    function publish() {
      st.serverNow = now();
      var json = JSON.parse(JSON.stringify(st));
      listeners.forEach(function (fn) { try { fn(json); } catch (e) {} });
      if (room) room.each(function (id, c) { try { c.send({ t: "state", state: json }); } catch (e) {} });
      persist(self);
    }
    function startRound(n) {
      var s = deck[n - 1]; if (!s) return finish();
      truth = s; guesses = {};
      st.phase = "round"; st.round = n; st.isLastRound = n >= st.totalRounds; st.startedAt = now();
      st.roundEndsAt = st.settings.timeLimit ? now() + st.settings.timeLimit * 1000 : null;
      st.location = { name: s.name, type: s.type || null, flag: s.flag || null, year: s.year, at: { lat: s.answer.lat, lng: s.answer.lng, heading: s.answer.heading },
        track: (s.track || []).filter(function (p) { return p[2] <= 0 && p[2] >= -120; }) };
      st.members.forEach(function (m) { m.guessed = false; m.participating = true; });
      publish();
    }
    function closeRound() {
      if (st.phase !== "round") return;
      var t = truth, list = [];
      st.members.forEach(function (m) {
        var g = guesses[m.id] || {}, d = g.lat != null ? km(g, { lat: t.answer.lat, lng: t.answer.lng }) : null;
        var pts = d == null ? 0 : Math.round(SHIP_MAX * Math.exp(-d / SHIP_SCALE));
        m.points += pts;
        list.push({ userId: m.id, username: m.username, lat: g.lat != null ? g.lat : null, lng: g.lng != null ? g.lng : null, distanceKm: d, points: pts, timeMs: g.timeMs || null });
      });
      list.sort(function (a, b) { return b.points - a.points; });
      st.lastRound = { round: st.round, ship: { name: t.name, type: t.type || null, flag: t.flag || null, area: t.area || null, time: t.time || null, placeholderName: !!t.placeholderName,
        answer: t.answer, track: t.track || [] }, guesses: list };
      st.history.push({ round: st.round, name: t.name, guesses: list.map(function (g) { return { userId: g.userId, distanceKm: g.distanceKm, points: g.points }; }) });
      st.phase = "results"; st.roundEndsAt = null;
      publish();
    }
    function finish() { st.phase = "final"; st.location = null; st.roundEndsAt = null; publish(); }
    self.tick = function () { if (st.phase === "round" && st.roundEndsAt && now() > st.roundEndsAt + GRACE) closeRound(); };
    self.handle = function (from, ev, data) {
      data = data || {};
      var m = find(from), host = from === st.hostId;
      if (!m && ev !== "party:leave") return { ok: false, error: "You're not in this party." };
      switch (ev) {
        case "party:create": return { ok: true };
        case "party:settings":
          if (!host || st.phase !== "lobby") return { ok: false, error: "Only the host can change that in the lobby." };
          if (data.timeLimit != null && TIMES.indexOf(Number(data.timeLimit)) !== -1) st.settings.timeLimit = Number(data.timeLimit);
          publish(); return { ok: true };
        case "party:start":
          if (!host) return { ok: false, error: "Only the host can start." };
          if (st.phase === "round") return { ok: false, error: "The game is on." };
          deck = shuffle(ships.slice()).slice(0, ROUNDS); st.totalRounds = deck.length; st.history = []; st.lastRound = null;
          st.members.forEach(function (x) { x.points = 0; });
          startRound(1); return { ok: true };
        case "party:guess":
          if (st.phase !== "round" || !m.participating) return { ok: false, error: "This round is closed." };
          if (st.roundEndsAt && now() > st.roundEndsAt + GRACE) return { ok: false, error: "Time's up." };
          if (m.guessed) return { ok: false, error: "Your guess is in." };
          var lat = Number(data.lat), lng = Number(data.lng);
          if (!(data.lat != null && isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90)) return { ok: false, error: "Place your pin first." };
          lng = ((lng + 180) % 360 + 360) % 360 - 180;
          guesses[from] = { lat: lat, lng: lng, timeMs: now() - st.startedAt }; m.guessed = true;
          if (st.members.every(function (x) { return !x.participating || x.guessed; })) closeRound(); else publish();
          return { ok: true };
        case "party:next":
          if (!host || st.phase !== "results") return { ok: false, error: "Only the host moves the party on." };
          if (st.isLastRound) finish(); else startRound(st.round + 1);
          return { ok: true };
        case "party:toLobby":
          if (!host) return { ok: false, error: "Only the host." };
          st.phase = "lobby"; st.round = 0; st.location = null; st.lastRound = null; st.history = [];
          st.members.forEach(function (x) { x.points = 0; x.guessed = false; x.participating = true; });
          if (self.bb) st.invited = invitedOf(self.bb, st.members);
          publish(); return { ok: true };
        case "party:leave":
          if (host) { self.end(); return { ok: true }; }
          st.members = st.members.filter(function (x) { return x.id !== from; });
          if (room) room.drop(from);
          if (self.bb) st.invited = invitedOf(self.bb, st.members);
          if (st.phase === "round" && st.members.every(function (x) { return !x.participating || x.guessed; })) closeRound(); else publish();
          return { ok: true };
      }
      return { ok: false, error: "Unknown move." };
    };
    self.onState = function (fn) { listeners.push(fn); };
    self.current = function () { st.serverNow = now(); return JSON.parse(JSON.stringify(st)); };
    self.emit = function (ev, data) { return Promise.resolve(self.handle(me.id, ev, data)); };
    self.page = function () { return "sentinel"; };
    self.hostId = me.id;
    self.roomOpen = function () { return !!room; };
    self.open = function (bbParty) { if (bbParty && bbParty.id && bbParty.members) self.roster(bbParty); };
    function openRoom() {
      if (room || !self.bb || self.bb.members.length < 2) return;
      st.room = roomOf(self.bb.id); st.bbPartyId = self.bb.id;
      room = new Room(self.bb, st.hostId, {
        joined: function (u) { if (!find(u.id)) st.members.push(member(u)); self.roster(); },
        emit: function (uid, ev, data) { return self.handle(uid, ev, data); },
        gone: function (uid) { if (find(uid) && session === self) self.handle(uid, "party:leave"); }
      });
    }
    self.roster = function (bb) {
      if (bb) self.bb = bb;
      if (!self.bb) return;
      openRoom();
      var ids = self.bb.members.map(function (x) { return x.id; });
      if (st.phase === "lobby") st.members = st.members.filter(function (x) { return x.id === st.hostId || ids.indexOf(x.id) !== -1; });
      st.invited = invitedOf(self.bb, st.members);
      publish();
    };
    self.end = function () {
      st.phase = "final";
      if (room) room.close();
      listeners.forEach(function (fn) { try { fn(null); } catch (e) {} });
      forget(self);
      if (session === self) session = null;
    };
    // the ships file is fetched again after a refresh (self.ships); the save keeps this game's own ships
    self.snapshot = function () { return { kind: "soil-sentinel", me: me, st: st, deck: deck, truth: truth, guesses: guesses }; };
    self.ships = function (list) { ships = list; };
    if (saved) { st = saved.st; deck = saved.deck || []; truth = saved.truth || null; guesses = saved.guesses || {}; }
  }

  // ---------- Wikipedia Duels: a party race between two Wikipedia pages (js/wiki.js talks to Wikipedia) ----------
  // lobby -> round -> results -> final. Everyone starts on the same page and follows links; the first to reach the end
  // page wins the round and the round ends for everyone. If the clock runs out first, whoever is fewest links away
  // wins. During a round each player sees only how many clicks the others have made, not their pages; the results
  // show every route, and for those who didn't get there, how many links they were from the end and the way there.
  var WIKI_MIN = 1, WIKI_TIMES = [0, 60, 120, 180, 300, 600], WIKI_ROUNDS = [1, 3, 5];
  function WikiGame(me, saved) {
    var self = this, listeners = [], room = null, used = {};
    var now = function () { return Date.now(); };
    var st = {
      id: "local-" + Math.random().toString(36).slice(2, 10), local: true, kind: "soil-wikirace", phase: "lobby", round: 0, totalRounds: 3,
      hostId: me.id, members: [], invited: [], settings: { timeLimit: 0, rounds: 3 }, options: { timeLimit: WIKI_TIMES, rounds: WIKI_ROUNDS },
      map: { id: "wikipedia:en", name: "English Wikipedia" }, location: null, startedAt: null, roundEndsAt: null, isLastRound: false, history: [], lastRound: null
    };
    function member(u) { return { id: u.id, username: u.username || "Player", avatar: u.avatar || null, points: 0, timeMs: 0, path: [], clicks: 0, finished: false, participating: st.phase === "lobby" }; }
    st.members.push(member(me)); st.members[0].participating = true;
    function find(id) { return st.members.find(function (m) { return m.id === id; }); }
    // what one player sees: during a round, only their own path (the others' click counts stay)
    function view(uid) {
      var v = JSON.parse(JSON.stringify(st));
      if (st.phase === "round") v.members.forEach(function (m) { if (m.id !== uid) { m.path = []; m.page = null; } });
      return v;
    }
    function publish() {
      st.serverNow = now();
      listeners.forEach(function (fn) { try { fn(view(me.id)); } catch (e) {} });
      if (room) room.each(function (uid, c) { try { c.send({ t: "state", state: view(uid) }); } catch (e) {} });
      persist(self);
    }
    function startRound(n) {
      // a player's pick for this round (either page may be left to chance), otherwise a random pair
      var pick = st.pick || {}, rnd = window.WikiRace ? WikiRace.pair(used) : { start: "Platypus", target: "Moon" };
      var p = { start: pick.start || rnd.start, target: pick.target || rnd.target };
      for (var i = 0; i < 20 && window.WikiRace && WikiRace.same(p.start, p.target); i++) { rnd = WikiRace.pair(used); if (pick.target) p.start = rnd.start; else p.target = rnd.target; }
      st.pick = null;
      used[p.start] = used[p.target] = 1;
      st.phase = "round"; st.round = n; st.isLastRound = n >= st.totalRounds;
      st.location = { start: p.start, target: p.target };
      // the clock is for solo games only: a party race runs until someone gets there
      st.startedAt = now(); st.roundEndsAt = st.settings.timeLimit && st.members.length === 1 ? now() + st.settings.timeLimit * 1000 : null;
      st.members.forEach(function (m) { m.path = [p.start]; m.page = p.start; m.clicks = 0; m.finished = false; m.participating = true; });
      publish();
    }
    function closeRound(winnerId) {
      if (st.phase !== "round") return;
      var target = st.location.target, w = winnerId ? find(winnerId) : null, ms = (w ? w.finishedAt : now()) - st.startedAt;
      var lr = { round: st.round, start: st.location.start, target: target, timeMs: ms, winnerId: w ? w.id : null, byTime: !w, computing: true,
        players: st.members.filter(function (m) { return m.participating; }).map(function (m) {
          return { userId: m.id, username: m.username, avatar: m.avatar, path: m.path.slice(), clicks: m.clicks, finished: m.finished,
            timeMs: m.finished ? m.finishedAt - st.startedAt : null, away: m.finished ? 0 : null, route: m.finished ? [target] : null };
        }) };
      if (w) { w.points += 1; w.timeMs += ms; }
      st.lastRound = lr; st.history.push(lr);
      st.phase = "results"; st.roundEndsAt = null;
      publish();
      measure(lr);
    }
    // how far everyone else was: one at a time, so Wikipedia isn't asked too much at once (picked up again after a refresh)
    function measure(lr) {
      var todo = lr.players.filter(function (p) { return !p.finished && !p.measured; });
      (function nextOne() {
        if (st.lastRound !== lr) return;
        var p = todo.shift();
        if (!p) {
          lr.computing = false;
          if (!lr.winnerId && lr.players.length > 1) { // time ran out: fewest links away wins, then fewest clicks (solo: no win)
            var best = lr.players.slice().sort(function (a, b) { return ((a.away == null ? 99 : a.away) - (b.away == null ? 99 : b.away)) || (a.clicks - b.clicks); })[0];
            lr.winnerId = best.userId; var bm = find(best.userId); if (bm) { bm.points += 1; bm.timeMs += lr.timeMs; }
          }
          publish(); return;
        }
        var at = p.path[p.path.length - 1] || lr.start;
        (window.WikiRace ? WikiRace.route(at, lr.target) : Promise.resolve(null)).then(function (r) {
          p.route = r; p.away = r ? r.length - 1 : null; p.measured = true; publish(); nextOne();
        });
      })();
    }
    function finish() { st.phase = "final"; st.location = null; st.roundEndsAt = null; publish(); }
    function reset() {
      st.round = 0; st.history = []; st.lastRound = null; st.location = null; st.isLastRound = false; used = {};
      st.totalRounds = st.settings.rounds;
      st.members.forEach(function (m) { m.points = 0; m.timeMs = 0; m.path = []; m.page = null; m.clicks = 0; m.finished = false; m.participating = true; });
    }
    self.tick = function () { if (st.phase === "round" && st.roundEndsAt && now() > st.roundEndsAt + GRACE) closeRound(null); };
    self.handle = function (from, ev, data) {
      data = data || {};
      var m = find(from), host = from === st.hostId;
      if (!m && ev !== "party:leave") return { ok: false, error: "You're not in this party." };
      switch (ev) {
        case "party:create": return { ok: true };
        case "party:settings":
          if (!host || st.phase !== "lobby") return { ok: false, error: "Only the host can change that in the lobby." };
          if (data.timeLimit != null && WIKI_TIMES.indexOf(Number(data.timeLimit)) !== -1) st.settings.timeLimit = Number(data.timeLimit);
          if (data.rounds != null && WIKI_ROUNDS.indexOf(Number(data.rounds)) !== -1) st.settings.rounds = st.totalRounds = Number(data.rounds);
          publish(); return { ok: true };
        case "party:start":
          if (!host) return { ok: false, error: "Only the host can start." };
          if (st.phase === "round") return { ok: false, error: "The race is on." };
          if (st.members.length < WIKI_MIN) return { ok: false, error: "Wikipedia Duels needs at least " + WIKI_MIN + " players. Invite friends from the Friends list." };
          reset(); startRound(1); return { ok: true };
        // a player opened a page (a link they followed); the title is the page's real title after redirects
        case "party:move":
          if (st.phase !== "round" || !m.participating || m.finished) return { ok: false, error: "This round is over." };
          var t = String(data.title || "").slice(0, 256).trim();
          if (!t) return { ok: false, error: "No page." };
          if (m.path.length && window.WikiRace && WikiRace.same(m.path[m.path.length - 1], t)) return { ok: true };
          m.path.push(t); m.page = t; m.clicks = m.path.length - 1;
          if (window.WikiRace ? WikiRace.same(t, st.location.target) : t === st.location.target) { m.finished = true; m.finishedAt = now(); closeRound(m.id); }
          else publish();
          return { ok: true };
        case "party:endRound":
          if (!host) return { ok: false, error: "Only the host can end the round." };
          closeRound(null); return { ok: true };
        // anyone may choose the next round's start and end pages between rounds (blank = random; the latest pick counts)
        case "party:pick":
          if (st.phase !== "lobby" && !(st.phase === "results" && !st.isLastRound)) return { ok: false, error: "Pages can be picked between rounds." };
          var ps = String(data.start || "").slice(0, 256).trim(), pt = String(data.target || "").slice(0, 256).trim();
          if (ps && pt && (window.WikiRace ? WikiRace.same(ps, pt) : ps === pt)) return { ok: false, error: "The start and end pages must be different." };
          st.pick = ps || pt ? { start: ps || null, target: pt || null, by: m.username, byId: m.id } : null;
          publish(); return { ok: true };
        case "party:next":
          if (!host || st.phase !== "results") return { ok: false, error: "Only the host moves the party on." };
          if (st.isLastRound) finish(); else startRound(st.round + 1);
          return { ok: true };
        case "party:toLobby":
          if (!host) return { ok: false, error: "Only the host." };
          reset(); st.phase = "lobby";
          if (self.bb) st.invited = invitedOf(self.bb, st.members);
          publish(); return { ok: true };
        case "party:leave":
          if (host) { self.end(); return { ok: true }; }
          st.members = st.members.filter(function (x) { return x.id !== from; });
          if (room) room.drop(from);
          if (self.bb) st.invited = invitedOf(self.bb, st.members);
          if (st.phase === "round" && !st.members.some(function (x) { return x.participating && !x.finished; })) closeRound(null); else publish();
          return { ok: true };
      }
      return { ok: false, error: "Unknown move." };
    };
    self.onState = function (fn) { listeners.push(fn); };
    self.current = function () { st.serverNow = now(); return view(me.id); };
    self.emit = function (ev, data) { return Promise.resolve(self.handle(me.id, ev, data)); };
    self.page = function () { return "wikirace"; };
    self._join = function (u) { if (!find(u.id)) st.members.push(member(u)); publish(); }; // for local tests only
    self.hostId = me.id;
    self.roomOpen = function () { return !!room; };
    self.open = function (bbParty) { if (bbParty && bbParty.id && bbParty.members) self.roster(bbParty); };
    function openRoom() {
      if (room || !self.bb || self.bb.members.length < 2) return;
      st.room = roomOf(self.bb.id); st.bbPartyId = self.bb.id;
      room = new Room(self.bb, st.hostId, {
        joined: function (u) { if (!find(u.id)) st.members.push(member(u)); self.roster(); },
        emit: function (uid, ev, data) { return self.handle(uid, ev, data); },
        gone: function (uid) { if (find(uid) && session === self) self.handle(uid, "party:leave"); }
      });
    }
    self.roster = function (bb) {
      if (bb) self.bb = bb;
      if (!self.bb) return;
      openRoom();
      var ids = self.bb.members.map(function (x) { return x.id; });
      if (st.phase === "lobby") st.members = st.members.filter(function (x) { return x.id === st.hostId || ids.indexOf(x.id) !== -1; });
      st.invited = invitedOf(self.bb, st.members);
      publish();
    };
    self.end = function () {
      st.phase = "final";
      if (room) room.close();
      listeners.forEach(function (fn) { try { fn(null); } catch (e) {} });
      forget(self);
      if (session === self) session = null;
    };
    self.snapshot = function () { return { kind: "soil-wikirace", me: me, st: st, used: used }; };
    if (saved) {
      st = saved.st; used = saved.used || {};
      // the save stores the last round twice (lastRound and the end of history): make them one again
      if (st.lastRound && st.history.length && st.history[st.history.length - 1].round === st.lastRound.round) st.history[st.history.length - 1] = st.lastRound;
      // the distances that were still being worked out when the page went
      if (st.phase === "results" && st.lastRound && st.lastRound.computing) setTimeout(function () { measure(st.lastRound); }, 0);
    }
  }

  // a memo's audio, sent by the host once; the state carries { ref } and gets its url filled in here
  function fillMemos(st, cache) {
    if (!st) return st;
    var all = [];
    if (st.you && st.you.memo) all.push(st.you.memo);
    (st.chains || []).forEach(function (c) { (c.hops || []).forEach(function (h) { if (h.memo) all.push(h.memo); }); });
    all.forEach(function (m) { if (m.ref && !m.url && cache[m.ref]) m.url = cache[m.ref]; });
    return st;
  }

  // ---------- a member: the host's game, through the room ----------
  function Remote(bbParty, me) {
    var self = this, listeners = [], st = null, conn = null, peer = null, rid = 0, waiting = {}, closed = false, memos = {}, relayTries = 0;
    self.room = roomOf(bbParty.id);
    self.partyId = bbParty.id;
    self.hostId = bbParty.hostId;
    self.onState = function (fn) { listeners.push(fn); };
    self.current = function () { return st; };
    self.emit = function (ev, data) {
      return new Promise(function (ok) {
        if (!conn || !conn.open) { ok({ ok: false, error: "Lost the connection to the host." }); return; }
        var id = ++rid; waiting[id] = ok;
        conn.send({ t: "emit", rid: id, ev: ev, data: data || {} });
        setTimeout(function () { if (waiting[id]) { delete waiting[id]; ok({ ok: false, error: "The host didn't answer." }); } }, 8000);
      });
    };
    self.page = function () { return st && KINDS[st.kind]; };
    function onData(msg) {
      if (!msg || typeof msg !== "object") return;
      if (msg.t === "memo") { if (msg.id && typeof msg.data === "string" && /^data:audio\//.test(msg.data)) memos[msg.id] = msg.data; return; }
      if (msg.t === "state") {
        st = fillMemos(msg.state, memos);
        listeners.forEach(function (fn) { try { fn(st); } catch (e) {} });
        if (!st) { session = session === self ? null : session; }
        else { session = self; follow(st); }
      } else if (msg.t === "ack" && waiting[msg.rid]) { var f = waiting[msg.rid]; delete waiting[msg.rid]; f(msg.res || { ok: false }); }
      else if (msg.t === "no") self.stop();
    }
    var hello = function () { return { t: "hello", user: { id: me.id, username: me.username, avatar: me.avatar || null } }; };
    // the host's messages through BroBro's relay
    self.relayIn = function (msg) { if (closed || !conn || !conn.relay) return; conn.heard = true; relayTries = 0; onData(msg); };
    self.try = function () { // look for the host's room; nothing there yet is normal (BroBro may be running the game)
      if (closed || (conn && conn.open && (!conn.relay || conn.heard)) || Date.now() - (self.last || 0) < 8000) return;
      self.last = Date.now();
      // BroBro relays inside the party: say hello through it (a host whose page can't take the relay never answers, so
      // after three tries this falls back to PeerJS)
      if (relay.ok === true && relayTries < 3) {
        relayTries++;
        if (!conn || !conn.relay) conn = { open: true, relay: true, heard: false, send: function (m) { relaySend(null, m); }, close: function () { conn.open = false; relaySend(null, { t: "bye" }); } };
        conn.send(hello());
        return;
      }
      if (conn && conn.relay && !conn.heard) conn = null;
      relayPing();
      loadPeer().then(function () {
        if (closed) return;
        if (!peer || peer.destroyed) { peer = new window.Peer(); peer.on("error", function () {}); }
        var go = function () {
          if (closed) return;
          conn = peer.connect(self.room, { reliable: true });
          conn.on("open", function () { conn.send(hello()); });
          conn.on("data", onData);
        };
        if (peer.open) go(); else peer.once("open", go);
      }).catch(function () {});
    };
    self.stop = function () { closed = true; try { if (conn) conn.close(); if (peer) peer.destroy(); } catch (e) {} if (session === self) session = null; };
  }
  // a member's browser goes to the game page when the host's game starts, the way BroBro's soil party:state does
  // (and to its lobby once, the way BroBro takes a party's members to the lobby when the host picks a game)
  var lobbied = {};
  function follow(st) {
    var page = KINDS[st.kind];
    if (!page || !window.SoilRoute || SoilRoute.current() === page) return;
    if (st.phase === "lobby") { if (lobbied[st.id]) return; lobbied[st.id] = 1; }
    SoilRoute.go(page);
  }

  function wake() {
    if (ticker) clearInterval(ticker);
    if (relay.queue.length) relayPump();                 // messages still waiting when a page swap stopped the timers
    ticker = setInterval(function () {
      if (session && session.tick) session.tick();
      if (watching && !(session && session !== watching)) watching.try();
    }, 1000);
  }

  restore();

  return {
    // host: run the game here (called by js/soil-party.js when BroBro didn't start it)
    host: function (kind, mapId, me, bbParty) {
      if (session && session.end) session.end();
      if (watching) { watching.stop(); watching = null; }
      if (kind === "soil-sentinel") return fetch("maps/ship-rounds.json").then(function (r) { return r.json(); }).then(function (d) {
        if (!d || !d.rounds || !d.rounds.length) throw new Error("Couldn't load the ships.");
        var g = new SentinelGame(d.rounds, me);
        session = g; g.open(bbParty); persist(g); wake();
        return g;
      });
      if (kind === "soil-wikirace") { var w = new WikiGame(me); session = w; w.open(bbParty); persist(w); wake(); return Promise.resolve(w); }
      return loadSpots(mapId).then(function (map) {
        var g = kind === "soil-voicememo" ? new VoiceGame(map, me) : new Game(kind, map, me);
        session = g; g.open(bbParty); persist(g); wake();
        return g;
      });
    },
    // member (from the toolbar, every page): while in a BroBro party someone else hosts, look for their fallback game.
    // Also when BroBro holds a soil party: if BroBro doesn't run its rounds, the host's browser takes it over.
    watch: function (bbParty, me) {
      roster = bbParty;
      hostRoster(bbParty);
      if (!bbParty || !me || !bbParty.members || bbParty.members.length < 2 || bbParty.hostId === me.id) {
        if (watching) { watching.stop(); watching = null; }
        return;
      }
      if (watching && watching.partyId === bbParty.id) { wake(); return; }
      if (watching) watching.stop();
      watching = new Remote(bbParty, me); watching.try(); wake();
    },
    roster: function (bbParty) { if (bbParty) { roster = bbParty; hostRoster(bbParty); } },
    session: function () { return session; },
    wake: wake,
    relayIn: relayIn,                                    // BroBro's party:relay messages (from js/toolbar.js)
    relayState: function () { return relay.ok; },
    isSoilKind: function (k) { return !!KINDS[k]; },
    _texture: texture, _soilScore: soilScore, _placeScore: placeScore
  };
})();
