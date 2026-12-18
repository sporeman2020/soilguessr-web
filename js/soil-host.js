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
  var KINDS = { "soil-classic": "game", "soil-satellite": "satsoil" };
  var session = null, watching = null, roster = null, ticker = null;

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

  // ---------- the map's spots: BroBro's spots for that map if it sends them, else Soilguessr's starter map ----------
  function loadSpots(mapId) {
    var starter = function () {
      return fetch("maps/starter.json").then(function (r) { return r.json(); }).then(function (m) {
        return { id: "soilguessr:starter", name: m.name || "Soils of the world", spots: m.spots.filter(function (s) { return s.soil && s.soil.sand != null; }) };
      });
    };
    if (!mapId || mapId === "soilguessr:starter" || !window.SoilToolbar || !SoilToolbar.connected()) return starter();
    return SoilToolbar.api("/api/maps/" + encodeURIComponent(mapId)).then(function (m) {
      var list = m && (m.locations || m.spots || (m.map && (m.map.locations || m.map.spots)));
      list = (list || []).map(function (s) { return { lat: Number(s.lat), lng: Number(s.lng != null ? s.lng : s.lon), panoId: s.panoId || s.pano || null, heading: s.heading || 0, label: s.label || s.name || null, soil: s.soil || null }; })
        .filter(function (s) { return isFinite(s.lat) && isFinite(s.lng); });
      if (list.length < 1) throw new Error("no spots");
      return { id: mapId, name: (m.name || (m.map && m.map.name) || "BroBro map"), spots: list };
    }).catch(starter);
  }
  // soil for a spot that has none yet (SoilGrids WCS via js/spot-finder.js), or null
  function soilFor(spot) {
    if (spot.soil && spot.soil.sand != null) return Promise.resolve(spot.soil);
    if (!window.SpotFinder || !SpotFinder.soilAt) return Promise.resolve(null);
    return SpotFinder.soilAt(spot.lat, spot.lng).then(function (s) { return s && s.sand != null ? (spot.soil = s) : null; }, function () { return null; });
  }

  // ---------- the game, run by the host ----------
  function Game(kind, map, me) {
    var self = this, listeners = [], conns = {}, peer = null;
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
      for (var id in conns) try { conns[id].send({ t: "state", state: json }); } catch (e) {}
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
          if (conns[from]) { try { conns[from].close(); } catch (e) {} delete conns[from]; }
          if (st.phase === "round" && st.members.every(function (x) { return !x.participating || x.guessed; })) closeRound(); else publish();
          return { ok: true };
      }
      return { ok: false, error: "Unknown move." };
    };
    self.onState = function (fn) { listeners.push(fn); };
    self.current = function () { return JSON.parse(JSON.stringify(st)); };
    self.emit = function (ev, data) { return Promise.resolve(self.handle(me.id, ev, data)); };
    self.page = function () { return KINDS[kind]; };
    // open the room for the BroBro party's other members
    self.open = function (bbParty) {
      if (!bbParty || !bbParty.id || !bbParty.members || bbParty.members.length < 2) return;
      st.room = roomOf(bbParty.id);
      loadPeer().then(function () {
        peer = new window.Peer(st.room);
        peer.on("connection", function (c) {
          c.on("data", function (msg) {
            if (!msg || typeof msg !== "object") return;
            if (msg.t === "hello") {
              var u = msg.user || {};
              // only people in this BroBro party
              var ok = (roster || bbParty).members.some(function (x) { return x.id === u.id; });
              if (!ok || u.id === st.hostId) { c.send({ t: "no", error: "You're not in this party." }); setTimeout(function () { c.close(); }, 200); return; }
              if (conns[u.id] && conns[u.id] !== c) try { conns[u.id].close(); } catch (e) {}
              conns[u.id] = c; c.userId = u.id;
              if (!find(u.id)) st.members.push(member({ id: u.id, username: u.username, avatar: u.avatar }));
              publish();
            } else if (msg.t === "emit" && c.userId) {
              var res = self.handle(c.userId, String(msg.ev), msg.data);
              c.send({ t: "ack", rid: msg.rid, res: res });
            }
          });
          // a player whose connection drops is counted as gone after 15 s (unless back), so a round never waits forever
          c.on("close", function () {
            var uid = c.userId; if (!uid || conns[uid] !== c) return;
            delete conns[uid];
            setTimeout(function () { if (!conns[uid] && find(uid) && session === self) self.handle(uid, "party:leave"); }, 15000);
          });
        });
        peer.on("error", function (e) { if (e && e.type === "unavailable-id") { /* an old tab still holds the room: retry shortly */ setTimeout(function () { if (session === self) { try { peer.destroy(); } catch (x) {} self.open(bbParty); } }, 4000); } });
      }).catch(function () {});
    };
    self.end = function () {
      st.phase = "final";
      for (var id in conns) try { conns[id].send({ t: "state", state: null }); conns[id].close(); } catch (e) {}
      conns = {};
      if (peer) try { peer.destroy(); } catch (e) {}
      listeners.forEach(function (fn) { try { fn(null); } catch (e) {} });
      if (session === self) session = null;
    };
    prefetch();
  }

  // ---------- a member: the host's game, through the room ----------
  function Remote(bbParty, me) {
    var self = this, listeners = [], st = null, conn = null, peer = null, rid = 0, waiting = {}, closed = false;
    self.room = roomOf(bbParty.id);
    self.partyId = bbParty.id;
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
    self.try = function () { // look for the host's room; nothing there yet is normal (BroBro may be running the game)
      if (closed || (conn && conn.open) || Date.now() - (self.last || 0) < 8000) return;
      self.last = Date.now();
      loadPeer().then(function () {
        if (!peer || peer.destroyed) { peer = new window.Peer(); peer.on("error", function () {}); }
        var go = function () {
          conn = peer.connect(self.room, { reliable: true });
          conn.on("open", function () { conn.send({ t: "hello", user: { id: me.id, username: me.username, avatar: me.avatar || null } }); });
          conn.on("data", function (msg) {
            if (!msg) return;
            if (msg.t === "state") {
              st = msg.state;
              listeners.forEach(function (fn) { try { fn(st); } catch (e) {} });
              if (!st) { session = session === self ? null : session; }
              else { session = self; follow(st); }
            } else if (msg.t === "ack" && waiting[msg.rid]) { var f = waiting[msg.rid]; delete waiting[msg.rid]; f(msg.res || { ok: false }); }
            else if (msg.t === "no") self.stop();
          });
        };
        if (peer.open) go(); else peer.once("open", go);
      }).catch(function () {});
    };
    self.stop = function () { closed = true; try { if (conn) conn.close(); if (peer) peer.destroy(); } catch (e) {} if (session === self) session = null; };
  }
  // a member's browser goes to the game page when the host's game starts, the way BroBro's soil party:state does
  function follow(st) {
    var page = KINDS[st.kind];
    if (page && st.phase !== "lobby" && window.SoilRoute && SoilRoute.current() !== page) SoilRoute.go(page);
  }

  function wake() {
    if (ticker) clearInterval(ticker);
    ticker = setInterval(function () {
      if (session && session.tick) session.tick();
      if (watching && !(session && session !== watching)) watching.try();
    }, 1000);
  }

  return {
    // host: run the game here (called by js/soil-party.js when BroBro didn't start it)
    host: function (kind, mapId, me, bbParty) {
      if (session && session.end) session.end();
      if (watching) { watching.stop(); watching = null; }
      return loadSpots(mapId).then(function (map) {
        var g = new Game(kind, map, me);
        session = g; g.open(bbParty); wake();
        return g;
      });
    },
    // member (from the toolbar, every page): while in a BroBro party someone else hosts, look for their fallback game
    watch: function (bbParty, me) {
      roster = bbParty;
      if (!bbParty || !me || !bbParty.members || bbParty.members.length < 2 || bbParty.hostId === me.id || SoilHost.isSoilKind(bbParty.kind)) {
        if (watching) { watching.stop(); watching = null; }
        return;
      }
      if (watching && watching.partyId === bbParty.id) { wake(); return; }
      if (watching) watching.stop();
      watching = new Remote(bbParty, me); watching.try(); wake();
    },
    roster: function (bbParty) { if (bbParty && !SoilHost.isSoilKind(bbParty.kind)) roster = bbParty; },
    session: function () { return session; },
    wake: wake,
    isSoilKind: function (k) { return !!KINDS[k] || k === "soil-voicememo"; },
    _texture: texture, _soilScore: soilScore, _placeScore: placeScore
  };
})();
