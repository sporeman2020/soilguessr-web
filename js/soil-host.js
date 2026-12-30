// Soilguessr's fallback party host, used only when BroBro doesn't start a soil game (it refuses the soil kind,
// or no soil party:state arrives). It plays the game exactly as an earlier BroBro request (since withdrawn) asked BroBro to:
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
  var leftId = null;                                     // the BroBro party you've just left (SoilHost.leaveGame)
  // the host's game follows its BroBro party: who's in the lobby, who's still to connect
  function hostRoster(bb) {
    if (!bb || !session || !session.roster || !session.hostId || bb.hostId !== session.hostId) return;
    session.roster(bb);                                  // the host is only ever in one BroBro party: this one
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
    try { g = rebuild(s); } catch (e) { g = null; }
    if (!g) { forget(); return; }
    session = g;
    if (s.bb) g.open(s.bb); else persist(g);
    var cur = g.current && g.current();
    if (cur && cur.code && g.invite) g.invite(cur.code).catch(function () {}); // the same party code again
    wake();
  }

  // a game from its saved snapshot: after a refresh, or a player taking over from a host who left
  function rebuild(s) {
    if (s.kind === "soil-wikirace") return new WikiGame(s.me, s);
    if (s.kind === "soil-sentinel") {
      var g = new SentinelGame(s.deck || [], s.me, s);
      fetch("maps/ship-rounds.json").then(function (r) { return r.json(); }).then(function (d) { if (d && d.rounds && d.rounds.length) g.ships(d.rounds); }).catch(function () {});
      return g;
    }
    if (s.kind === "soil-voicememo") return new VoiceGame(s.map, s.me, s);
    if (KINDS[s.kind] && s.map) return new Game(s.kind, s.map, s.me, s);
    return null;
  }

  // ---------- a host who leaves: the game goes on with the others ----------
  // The host's browser sends one other player (a BroBro player if there is one still connected, else a guest) the
  // whole game every 10 s. If the host is gone for 15 s, that player's browser carries the game on, under the same party
  // code and BroBro party, and the others reconnect to it: the game stays alive with whoever is left. Picking another
  // game stays with BroBro players (guests can't reach the home page). (Not Voice Memos: its recordings are too big.)
  var heirSent = 0;
  function heirTick() {
    var s = session;
    if (!s || !s.snapshot || !s.invite || s.direct || !activeRoom || Date.now() - heirSent < 10000) return;
    var c = s.current && s.current();
    if (!c || c.kind === "soil-voicememo" || c.phase === "final") return;
    var connected = {}; activeRoom.each(function (uid) { connected[uid] = 1; });
    var others = (c.members || []).filter(function (m) { return m.id !== c.hostId && connected[m.id]; });
    var heir = others.filter(function (m) { return !m.guest; })[0] || others[0];   // a BroBro player first, else a guest
    if (!heir) return;
    heirSent = Date.now();
    var snap; try { snap = JSON.parse(JSON.stringify(s.snapshot())); } catch (e) { return; }
    // a new heir: the old one drops the save it had, so only one player ever takes over
    if (lastHeir && lastHeir !== heir.id) activeRoom.send(lastHeir, { t: "heir", save: null });
    lastHeir = heir.id;
    activeRoom.send(heir.id, { t: "heir", save: snap });
    // a guest holding the game open hands it to a BroBro player as soon as one is in it: they take over the code at
    // once, and the guest goes on as a player
    var iAmGuest = !(window.BroBro && BroBro.hasToken && BroBro.hasToken());
    if (iAmGuest && !heir.guest && !s.handedOver) handOff(s, c);
  }
  // let go of the game for the player who has its save, then rejoin it as a player (switching away, or a guest
  // handing it to a BroBro player)
  function handOff(s, c, keepWaiting) {
    var r = activeRoom; if (!r) return;
    r.each(function (uid, cn) { try { cn.send({ t: "away" }); } catch (e) {} });
    s.handedOver = { code: c.code || null, me: (c.members || []).filter(function (m) { return m.id === c.hostId; })[0] || null };
    setTimeout(function () { if (s.handedOver) r.release(); }, 300);   // let the messages go first
    // a guest handing over rejoins straight away; a host switching away rejoins when back on the page
    if (!keepWaiting) setTimeout(function () { if (s.handedOver) rejoinAfterAway(s, 20000); }, 2500);
  }
  var lastHeir = null;
  // the host's Close party: the game ends for everyone, and nobody takes it over
  function closeParty() {
    var s = session;
    if (!s || !s.end || s.direct || !s.invite) return false;
    if (activeRoom) activeRoom.each(function (uid) { activeRoom.send(uid, { t: "heir", save: null }); });
    s.end();
    chatReset();
    return true;
  }
  // the heir takes over: the same game, with themselves as host and the old host out of it
  function takeOver(remote, me) {
    var s = remote.heirSave; if (!s) return false;
    var oldHost = (s.st && s.st.hostId) || (s.S && s.S.hostId);
    var st = s.S || s.st;
    st.members = (st.members || []).filter(function (m) { return m.id !== oldHost; });
    var oldBbId = st.bbPartyId || null;
    st.hostId = me.id; st.invited = []; st.room = null; st.bbPartyId = null;
    if (st.phase === "round") st.members.forEach(function (m) { if (m.id === me.id) m.participating = true; });
    s.me = me; s.bb = null;
    var code = st.code || remote.code || null;
    var g; try { g = rebuild(s); } catch (e) { g = null; }
    if (!g) return false;
    remote.handover();                                   // the page lets go of the old connection
    remote.stop(); if (watching === remote) watching = null;
    session = g; persist(g); wake();
    // the same BroBro party room and the same code: the others' browsers find the game again
    var bb = window.SoilToolbar && SoilToolbar.party();
    if (bb && bb.id && bb.members) g.open(bb);
    // whoever carries it on without a BroBro party of their own (a guest) still opens the old party's room, so its
    // BroBro players find the game again
    else if (oldBbId) g.open({ id: oldBbId, hostId: me.id, members: st.members.map(function (m) { return { id: m.id, username: m.username, avatar: m.avatar || null }; }) });
    if (code) g.invite(code).catch(function () {});
    return true;
  }

  // ---------- the sidebar's party list follows this tab's game: who joined with the party code, and the code ----------
  var partyKey = null, seen = null, seenGame = null;
  // the players in the game now: someone who left a running Voice Memos stays on its list, marked, for their name in the chains
  function here(c) { return (c && c.members || []).filter(function (m) { return !m.left; }); }
  function partyRefresh() {
    var c = session && session.current && session.current();
    var key = c ? JSON.stringify([c.code || "", c.hostId, here(c).map(function (m) { return [m.id, m.username, !!m.guest]; })]) : "";
    if (key === partyKey) return;
    partyKey = key;
    if (window.__tbRenderParty) try { window.__tbRenderParty(); } catch (e) {}
    // everyone in the game sees who comes and goes ("… joined", "… is back" for someone who was in it before, "… left")
    if (!c) { seen = null; seenGame = null; return; }
    var now = {}; here(c).forEach(function (m) { now[m.id] = m.username; });
    var myId = session.hostId && !session.direct ? session.hostId : (window.BroBro && BroBro.cachedUser && (BroBro.cachedUser() || {}).id) || ((window.SoilGuest && SoilGuest.me()) || {}).id;
    if (seen && seenGame === c.id) {
      Object.keys(now).forEach(function (id) { if (!seen[id] && id !== myId) toast(now[id] + (everIn[id] ? " is back" : " joined")); });
      Object.keys(seen).forEach(function (id) { if (!now[id] && id !== myId) toast(seen[id] + " left"); });
    }
    Object.keys(now).forEach(function (id) { everIn[id] = 1; });
    seen = now; seenGame = c.id;
  }
  var everIn = {};
  function toast(text) {
    if (!document.body) return;
    var box = document.getElementById("soil-toasts");
    if (!box) {
      box = document.createElement("div"); box.id = "soil-toasts";
      box.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:max(16px,env(safe-area-inset-bottom,0px));z-index:3050;display:grid;gap:6px;justify-items:center;pointer-events:none";
      document.body.appendChild(box);
    }
    var t = document.createElement("div"); t.textContent = text; t.setAttribute("role", "status");
    t.style.cssText = "padding:8px 14px;border-radius:999px;background:#1d2238;color:#fff;font:600 14px system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.35)";
    box.appendChild(t);
    setTimeout(function () { t.remove(); }, 4000);
  }

  // ---------- helpers ----------
  // a BroBro picture's address, as BroBro sends it (anything else a player's browser says is dropped)
  function picture(a) { return typeof a === "string" && a.length < 300 && /^(https:\/\/brobro\.druvce\.pro)?\/(?!\/)[A-Za-z0-9_\-\/.?=&%]+$/.test(a) ? a : null; }
  function roomOf(partyId) { return "soilguessr-" + String(partyId).replace(/[^A-Za-z0-9]/g, "").slice(0, 48); }
  // PeerJS, and the relay logins (TURN) it needs for players whose network can't connect browser to browser (most phone
  // networks): Soilguessr's Cloudflare Worker (tools/turn-worker.js) hands them out to soilguessr.com, valid an hour.
  // Browsers try a direct connection first and only use the relay when that fails. No relay (the Worker unreachable,
  // or a local copy of the site): PeerJS's defaults.
  var TURN_URL = "https://soilguessr-turn.soilguessr.workers.dev/ice", ice = { servers: null, at: 0, p: null };
  function loadIce() {
    if (ice.servers && Date.now() - ice.at < 45 * 60000) return Promise.resolve(ice.servers);
    if (ice.p) return ice.p;
    return (ice.p = fetch(TURN_URL, { cache: "no-store", signal: window.AbortSignal && AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      var s = d && d.iceServers; s = s ? (Array.isArray(s) ? s : [s]) : null;
      if (s) { ice.servers = [{ urls: "stun:stun.l.google.com:19302" }].concat(s); ice.at = Date.now(); }
      ice.p = null; return ice.servers;
    }, function () { ice.p = null; return ice.servers; }));
  }
  // every peer is made through here, so it gets the relay logins
  function makePeer(id) {
    var opts = ice.servers ? { config: { iceServers: ice.servers } } : {};
    return id ? new window.Peer(id, opts) : new window.Peer(opts);
  }
  // PeerJS's script. A page swap (js/route.js) while it loads takes the tag and its onload away, and everyone waiting for it
  // would wait for ever: the clock (wake) sees that and loads it again for them
  function loadPeer() {
    if (!window.Peer && !loadPeer.p) loadPeer.p = new Promise(function (ok, no) { loadPeer.ok = ok; loadPeer.no = no; peerTag(); });
    return Promise.all([window.Peer ? null : loadPeer.p, loadIce().catch(function () { return null; })]).then(function () {});
  }
  function peerTag() {
    var s = loadPeer.tag = document.createElement("script"); s.src = PEERJS;
    s.onload = function () { loadPeer.ok(); };
    s.onerror = function () { if (loadPeer.tag !== s) return; loadPeer.p = null; loadPeer.no(new Error("Couldn't load the party connection.")); };
    document.head.appendChild(s);
  }
  function peerTick() {
    if (!loadPeer.p || loadPeer.done) return;
    if (window.Peer) { loadPeer.done = true; loadPeer.ok(); } else if (!loadPeer.tag.isConnected) peerTag();
  }
  // ---------- BroBro's relay inside the party (docs/brobro-requests.md item 5) ----------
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
  // The map's places: BroBro's for that map when BroBro sends them (GET /api/maps/<id>), otherwise Soilguessr's own
  // generic map (maps/world.json, "Around the World": 500 random towns with Street View), so a game always starts and
  // runs here without BroBro. A spot whose soil isn't in the file yet gets it from SoilGrids when it comes up (soilFor).
  var OWN_MAP = "soilguessr:world";
  // the maps are this site's own files (maps/). The soil modes (Soil Classic, Satellite Soil) play on the map of
  // places where the ground shows (maps/world-natural.json, from tools/natural_spots.py) once it's there; everything
  // else, and the soil modes until then, on the towns map (maps/world.json)
  var NATURAL_KINDS = { "soil-classic": 1, "soil-satellite": 1 };
  function mapJson(path) { return fetch(path, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  function ownSpots(kind) {
    var natural = NATURAL_KINDS[kind] ? mapJson("maps/world-natural.json").then(function (m) { if (!m.spots || m.spots.length < 50) throw new Error("not ready"); return m; }) : Promise.reject();
    return natural.catch(function () { return mapJson("maps/world.json"); }).then(function (m) {
      return { id: OWN_MAP, name: m.name || "Around the World", spots: m.spots.filter(function (s) { return isFinite(s.lat) && isFinite(s.lng); }) };
    });
  }
  // Soilguessr's 20 hand-picked soils, by its own id only
  function soilsOfTheWorld() {
    return mapJson("maps/starter.json").then(function (m) {
      return { id: "soilguessr:starter", name: "Soils of the World", spots: m.spots.filter(function (s) { return s.soil && s.soil.sand != null; }) };
    });
  }
  // kind: the game's type, which picks the pool: soil modes get the natural pool, the others the towns pool
  function loadSpots(mapId, kind) {
    if (mapId === "soilguessr:starter") return soilsOfTheWorld();
    // Soilguessr's own maps only: BroBro isn't asked for map lists or places any more
    return ownSpots(kind);
  }
  function loadBroBroSpots(mapId) {                     // (not used: kept for if BroBro sends places again)
    if (!mapId || mapId === OWN_MAP) return ownSpots();
    if (!window.SoilToolbar || !SoilToolbar.connected()) return ownSpots();
    return SoilToolbar.api("/api/maps/" + encodeURIComponent(mapId)).then(function (m) {
      var list = m && (m.locations || m.spots || (m.map && (m.map.locations || m.map.spots)));
      list = (list || []).map(function (s) { return { lat: Number(s.lat), lng: Number(s.lng != null ? s.lng : s.lon), panoId: s.panoId || s.pano || null, heading: s.heading || 0, label: s.label || s.name || null, soil: s.soil || null }; })
        .filter(function (s) { return isFinite(s.lat) && isFinite(s.lng); });
      if (list.length < 1) throw new Error("empty");
      return { id: mapId, name: (m.name || (m.map && m.map.name) || "BroBro map"), spots: list };
    }).catch(function () { return ownSpots(); });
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
            loadSpots(want, kind).then(function (mm) {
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
    // force: open it for the party code even without a BroBro party of two or more
    function openRoom(force) {
      var multi = !!(self.bb && self.bb.members.length >= 2);
      if (room) { if (multi) { room.attach(self.bb); st.room = roomOf(self.bb.id); st.bbPartyId = self.bb.id; } return; }
      if (!multi && !force) return;
      if (multi) { st.room = roomOf(self.bb.id); st.bbPartyId = self.bb.id; }
      room = new Room(multi ? self.bb : null, st.hostId, {
        joined: function (u) {
          if (!find(u.id)) st.members.push(member({ id: u.id, username: u.username, avatar: u.avatar }));
          if (u.guest) find(u.id).guest = true;
          if (u.viaCode) find(u.id).viaCode = true;
          self.roster();
        },
        emit: function (uid, ev, data) { return self.handle(uid, ev, data); },
        gone: function (uid) { if (find(uid) && session === self) self.handle(uid, "party:leave"); }
      });
    }
    self.invite = function (want) { openRoom(true); return room.openCode(want || st.code).then(function (c) { st.code = c; publish(); return c; }); };
    self.roster = function (bb) {
      if (bb) self.bb = bb;
      if (!self.bb) { publish(); return; }
      st.bbPartyId = self.bb.id; // the host's BroBro party: a BroBro player who joins with the code joins it too
      openRoom();
      var ids = self.bb.members.map(function (x) { return x.id; });
      // someone who left the BroBro party leaves the lobby too (players who came with the party code, or are still connected, stay)
      if (st.phase === "lobby") st.members = st.members.filter(function (m) { return m.id === st.hostId || m.guest || m.viaCode || ids.indexOf(m.id) !== -1 || (room && room.has(m.id)); });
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

  // the BroBro party's members who aren't in the game yet (their browser hasn't connected to the host); BroBro's bots
  // can't be. late: not here after 10 s, so they most likely only have BroBro open, and need the party's link
  var LATE = 10000, since = {};
  function invitedOf(bb, members) {
    var now = Date.now(), out = ((bb && bb.members) || []).filter(function (x) { return !x.bot && !members.some(function (m) { return m.id === x.id; }); })
      .map(function (x) { var at = since[x.id] || (since[x.id] = now); return { id: x.id, username: x.username || "Player", avatar: x.avatar || null, late: now - at > LATE }; });
    for (var id in since) if (!out.some(function (x) { return x.id === id; })) delete since[id];
    return out;
  }
  function lateTick() {
    if (!session || !session.roster || !session.invite || session.direct) return;
    var now = Date.now(), c = session.current();
    if (c && (c.invited || []).some(function (m) { return !m.late && since[m.id] && now - since[m.id] > LATE; })) session.roster();
  }

  // ---------- the host's room: the BroBro party's other members connect here (PeerJS) ----------
  // on.joined(user), on.emit(uid, ev, data) -> {ok, error}, on.gone(uid) (30 s after a connection drops, unless back)
  // bbParty may be null: a game opened only for players with its party code (Room.openCode)
  function Room(bbParty, hostId, on) {
    var self = this, peer = null, conns = {}, dead = false, viaRelay = {}, codePeer = null, code = null, lost = {};
    self.send = function (uid, msg) { var c = conns[uid]; if (c) try { c.send(msg); } catch (e) {} };
    self.each = function (fn) { for (var id in conns) fn(id, conns[id]); };
    self.has = function (uid) { return !!conns[uid]; };
    self.drop = function (uid) { var c = conns[uid]; if (c) { delete conns[uid]; try { c.close(); } catch (e) {} } };
    // a member's connection, through PeerJS or BroBro's relay: the same hello, emits and acks either way
    function accept(c) {
      c.on("data", function (msg) {
        if (!msg || typeof msg !== "object") return;
        c.heard = Date.now();
        if (msg.t === "pong") return;
        if (msg.t === "hello") {
          c.answers = !!msg.pong && !c.relay;
          var u = msg.user || {}, ok;
          if (c.guest) {
            // came in with the party code: anyone, under the name they gave (BroBro hasn't checked who they are)
            ok = typeof u.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(u.id);
            // viaCode: keeps them in the lobby whatever the BroBro party is; guest: no BroBro account (a "guest-" id)
            u = { id: u.id, username: String(u.username || "Guest").replace(/\s+/g, " ").trim().slice(0, 24) || "Guest", avatar: /^guest-/.test(u.id) ? null : picture(u.avatar), guest: /^guest-/.test(u.id), viaCode: true };
          } else {
            // only people in this BroBro party (its latest roster); through the relay, BroBro has already said who sent it
            var bb = !bbParty ? { members: [] } : roster && roster.id === bbParty.id ? roster : bbParty;
            ok = (bb.members || []).some(function (x) { return x.id === u.id; }) && !(c.relay && String(u.id) !== c.peer);
          }
          if (!ok || u.id === hostId) { c.send({ t: "no", error: u.id === hostId ? "This is your own game: send the link to a friend." : "You're not in this party." }); setTimeout(function () { c.close(); }, 200); return; }
          if (conns[u.id] && conns[u.id] !== c) try { conns[u.id].close(); } catch (e) {}
          conns[u.id] = c; c.userId = u.id; c.sent = {};
          on.joined(u);
          try { c.send({ t: "chatlog", log: chatLog.slice(-60) }); } catch (e) {}   // the chat so far
        } else if (msg.t === "emit" && c.userId) {
          c.send({ t: "ack", rid: msg.rid, res: on.emit(c.userId, String(msg.ev), msg.data) });
        } else if (msg.t === "chat" && c.userId) {
          // party chat: a player's message goes to everyone in the game (and into the host's own chat)
          var text = String(msg.text || "").replace(/\s+/g, " ").trim().slice(0, 300);
          if (!text) return;
          var cur = session && session.current && session.current();
          var who = cur && (cur.members || []).filter(function (x) { return x.id === c.userId; })[0];
          var cm = { id: c.userId, name: (who && who.username) || "Player", av: (who && who.avatar) || null, text: text, at: Date.now() };
          self.each(function (uid, cn) { try { cn.send({ t: "chat", m: cm }); } catch (e) {} });
          chatAdd(cm);
        }
      });
      c.on("close", function () {
        var uid = c.userId; if (!uid || conns[uid] !== c) return;
        delete conns[uid]; lost[uid] = Date.now();
      });
    }
    // once a second (wake): whoever hasn't come back after 30 s is out, which is time enough for a refresh. (Not a timer of
    // its own: a page swap stops those, and the player stayed on the list for good)
    var ticked = 0;
    self.tick = function () {
      // a phone put away or a tab that died says nothing, and the browser may never call its connection closed: no answer
      // to the host's pings for 15 s means it's gone. (Not while this computer itself was asleep)
      var now = Date.now(), slept = now - ticked > 5000; ticked = now;
      Object.keys(conns).forEach(function (uid) {
        var c = conns[uid], pc = !c.relay && c.peerConnection; if (slept) c.heard = now;
        if ((c.answers && now - c.heard > 15000) || (pc && pc.connectionState === "failed")) { delete conns[uid]; lost[uid] = now; try { c.close(); } catch (e) {} }
      });
      Object.keys(lost).forEach(function (uid) {
        if (conns[uid]) delete lost[uid];
        else if (Date.now() - lost[uid] > 30000) { delete lost[uid]; if (!dead) on.gone(uid); }
      });
    };
    function start() {
      if (!bbParty) return;
      loadPeer().then(function () {
        if (dead) return;
        peer = makePeer(roomOf(bbParty.id));
        peer.on("connection", accept);
        keepUp(peer);
        // an old tab still holds the room: try again shortly
        peer.on("error", function (e) { if (e && e.type === "unavailable-id" && !dead) setTimeout(function () { if (dead) return; try { peer.destroy(); } catch (x) {} start(); }, 4000); });
      }).catch(function () {});
    }
    start();
    // the BroBro party grew to two or more after the room opened for the party code: open its BroBro address too (and
    // move to the new address when the host's party is another one now)
    self.attach = function (bb) {
      if (!bb || (bbParty && bbParty.id === bb.id)) return;
      bbParty = bb;
      if (peer) { try { peer.destroy(); } catch (e) {} peer = null; }
      start();
    };
    // The party code: 3 letters (any case when typed; kept lower case), a second address for this room that anyone can
    // join with, no BroBro login needed. Taken by another game? Another code. `want`: the code to reopen after a refresh.
    self.openCode = function (want) {
      if (codePeer && !codePeer.destroyed && code) return Promise.resolve(code);
      var keep = /^[a-z]{3}$/.test(want || ""), t0 = Date.now();
      return loadPeer().then(function () {
        return new Promise(function (ok, no) {
          var tries = 0;
          (function attempt(c) {
            if (dead) { no(new Error("The game has ended.")); return; }
            var p = makePeer(CODE_PREFIX + c);
            p.on("open", function () { codePeer = p; code = c; ok(c); });
            p.on("connection", function (conn) { conn.guest = true; accept(conn); });
            keepUp(p);
            p.on("error", function (e) {
              if (codePeer === p) return;                 // a later network hiccup: keepUp reconnects it
              try { p.destroy(); } catch (x) {}
              // the same code after a refresh: PeerJS may still hold the old tab's address for a while, so keep
              // asking for it (every 3 s, up to 90 s) and the players' links keep working; a new code otherwise
              if (keep && c === want && Date.now() - t0 < 90000) { setTimeout(function () { attempt(c); }, 3000); return; }
              if (++tries > 12) { no(new Error("Couldn't make a party code. Try again.")); return; }
              attempt(e && e.type === "unavailable-id" || tries > 2 ? randomCode() : c);
            });
          })(keep ? want : randomCode());
        });
      });
    };
    self.code = function () { return code; };
    // back on the page (or back online): get both addresses back from the PeerJS server now, reopening the party
    // code if its peer went, so the players' browsers find the game again within seconds
    // the host switched away with players in the game: let go of both addresses (closing the players' connections
    // without ending their game) so the player holding the save can take the code; relink() takes them back
    self.release = function () {
      for (var id in conns) try { conns[id].close(); } catch (e) {}
      conns = {}; viaRelay = {};
      [peer, codePeer].forEach(function (p) { if (p) try { p.destroy(); } catch (e) {} });
      peer = null; codePeer = null;
    };
    self.relink = function () {
      if (dead) return;
      [peer, codePeer].forEach(function (p) { if (p && !p.destroyed && p.disconnected) try { p.reconnect(); } catch (e) {} });
      if (code && (!codePeer || codePeer.destroyed)) { var c = code; codePeer = null; code = null; self.openCode(c).catch(function () {}); }
      if (bbParty && (!peer || peer.destroyed)) start();
    };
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
      if (codePeer) try { codePeer.destroy(); } catch (e) {}
    };
  }
  var CODE_PREFIX = "soilguessr-code-";
  // ---------- party chat: through the game's room (the host passes each message on to everyone) ----------
  var chatLog = [], chatListeners = [];
  function chatAdd(m) {
    if (!m || typeof m.text !== "string") return;
    chatLog.push({ id: String(m.id || ""), name: String(m.name || "Player").slice(0, 24), av: typeof m.av === "string" ? m.av.slice(0, 300) : null, text: m.text.slice(0, 300), at: Number(m.at) || Date.now() });
    if (chatLog.length > 60) chatLog.shift();
    chatListeners.forEach(function (fn) { try { fn(m); } catch (e) {} });
  }
  function chatReset() { chatLog = []; chatListeners.forEach(function (fn) { try { fn(null); } catch (e) {} }); }
  function chatSend(text) {
    text = String(text || "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!text || !session) return false;
    if (session.invite && !session.direct) {             // this tab runs the game: pass it on from here
      var c = session.current(), who = (c.members || []).filter(function (x) { return x.id === c.hostId; })[0];
      var m = { id: c.hostId, name: (who && who.username) || "Host", av: (who && who.avatar) || null, text: text, at: Date.now() };
      if (activeRoom) activeRoom.each(function (uid, cn) { try { cn.send({ t: "chat", m: m }); } catch (e) {} });
      chatAdd(m); return true;
    }
    return session.sendChat ? session.sendChat(text) : false;   // a player: to the host, who passes it on
  }
  // a peer that lost the PeerJS server (a phone tab in the background, a network blip) asks for its address back a
  // second later, and again every few seconds until it has it; the players already connected stay connected meanwhile
  function keepUp(p) {
    p.on("disconnected", function again() {
      if (p.destroyed) return;
      setTimeout(function () { if (p.destroyed || !p.disconnected) return; try { p.reconnect(); } catch (e) {} setTimeout(function () { if (!p.destroyed && p.disconnected) again(); }, 4000); }, 1000);
    });
  }
  function randomCode() { var a = "abcdefghijklmnopqrstuvwxyz", s = ""; for (var i = 0; i < 3; i++) s += a.charAt(Math.floor(Math.random() * 26)); return s; }

  // ---------- Streetview Voice Memos, as docs/README-for-brobro.md "simultaneous chains" ----------
  // Every member starts a chain; each step has a speak phase (everyone records a take for the next player in
  // their chain) and a listen phase (everyone hears the memo sent to them and pins it). Each pin scores for its
  // distance to the place its memo described (the pin before it). Recordings go from browser to browser through the room (BroBro doesn't
  // store them yet): a memo travels as { ref } in the state, and its audio (a data: URL) is sent once to each
  // player who may hear it, just before the state that first shows it to them.
  var VM_MIN = 2, VM_MAX = 12, VM_PASSES = 4, SPEAK = [15, 30, 45, 60, 90, 120, 180], SEARCH = [15, 30, 45, 60, 90, 120, 180, 300], READY = 5000, UPLOAD = 10000;
  function VoiceGame(map, me, saved) {
    var self = this, listeners = [], room = null, audio = {}, nMemo = 0, door = {}, comeIn = function () {};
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
      // players who left are done at once (a listener whose speaker recorded nothing still searches: the memo is empty)
      order.forEach(function (uid) { if (gone[uid]) autoDone(uid); });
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
    // a speaker who recorded nothing still passes it on: an empty memo, and their listener still gets the search
    function emptyMemo() { return { ref: null, url: null, durMs: 0, transcript: [], transcribed: false, empty: true }; }
    // a round is over (everyone done, or its time up): a break, until the host presses Next round
    function next() {
      if (S.phase === "speak") C.forEach(function (ch, c) { var st = stepOf(c); if (st && !st.memo) st.memo = emptyMemo(); });
      S.after = S.phase; S.then = S.phase === "speak" ? "listen" : S.hop < S.hops ? "speak" : "results";
      S.phase = "break"; S.readyEndsAt = S.phaseEndsAt = null; S.done = [];
      publish();
    }
    function goOn() {
      var to = S.then; S.after = S.then = null;
      if (to === "listen") return beginPhase("listen");
      if (to === "speak") return beginSpeak();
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
          // one round: each starting place goes to everyone but the player who started it, up to 4 passes (so a party of
          // 2 passes each place once, one recording and one search; 3 twice; 5 or more 4 times; never back to its starter)
          S.hop = 0; S.hops = Math.min(order.length - 1, VM_PASSES); S.chains = null; sync();
          beginSpeak(); return { ok: true };
        case "party:devSeat":
          // solo dev mode (the sean account only): a second seat in the lobby that the host plays too, from the same page
          if (!host || S.phase !== "lobby" || !devOk()) return { ok: false, error: "Not available." };
          // { add: true } adds a dummy seat ("sean (2)", "sean (3)"...), { remove: true } takes the last one away, { on: false } all of them
          var devs = S.members.filter(function (x) { return x.dev; });
          if (data.add) {
            if (S.members.length >= VM_MAX) return { ok: false, error: "At most " + VM_MAX + " players." };
            var n = 2; while (find(devId(n))) n++;
            S.members.push({ id: devId(n), username: (me.username || "You") + " (" + n + ")", avatar: me.avatar || null, points: 0, dev: true });
          } else if (data.remove) {
            if (devs.length) S.members = S.members.filter(function (x) { return x !== devs[devs.length - 1]; });
          } else if (data.on === false) S.members = S.members.filter(function (x) { return !x.dev; });
          else if (data.on && !devs.length) S.members.push({ id: devId(2), username: (me.username || "You") + " (2)", avatar: me.avatar || null, points: 0, dev: true });
          sync(); publish(); return { ok: true };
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
          if (mm.empty === true) { stepOf(speakChain(from)).memo = emptyMemo(); finishedOne(from); return { ok: true }; }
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
          h.km = pin ? km(h.guess, h.target) : null;      // how close to the place the memo described (the pin before)
          h.points = pin ? Math.round(5000 * Math.exp(-h.km / 1492.7)) : 0;
          m.points += h.points;
          finishedOne(from); return { ok: true };
        case "party:next":
          if (!host || (S.phase !== "results" && S.phase !== "break")) return { ok: false, error: "Only the host moves the party on." };
          if (S.phase === "break") { goOn(); return { ok: true }; }
          S.phase = "final"; publish(); return { ok: true };
        case "party:toLobby":
          if (!host) return { ok: false, error: "Only the host." };
          S.phase = "lobby"; S.hop = 0; S.hops = 0; S.chains = null; S.done = []; S.readyEndsAt = S.phaseEndsAt = null;
          S.members = S.members.filter(function (x) { return !x.left; }); gone = {}; sync();
          S.members.forEach(function (x) { x.points = 0; });
          if (self.bb) S.invited = invitedOf(self.bb, S.members);
          publish();
          Object.keys(door).forEach(function (id) { var u = door[id]; delete door[id]; if (room && room.has(id)) comeIn(u); });   // whoever waited at the door
          return { ok: true };
        case "party:leave":
          if (host) { self.end(); return { ok: true }; }
          delete door[from];
          if (room) room.drop(from);
          if (S.phase === "lobby") { S.members = S.members.filter(function (x) { return x.id !== from; }); sync(); }
          // their name stays, for the chains they're in; the next lobby is without them
          else if (m) { m.left = true; if (idx(from) !== -1) { gone[from] = true; autoDoneNow(from); } }
          if (self.bb) S.invited = invitedOf(self.bb, S.members);
          publish(); return { ok: true };
      }
      return { ok: false, error: "Unknown move." };
    };
    function autoDoneNow(uid) { if (S.phase !== "speak" && S.phase !== "listen") return; autoDone(uid); if (S.done.length >= order.length) next(); }
    function devOk() { return String(me.username || "").toLowerCase() === "sean"; }
    function devId(n) { return me.id + "~dev" + (n || 2); }
    // solo dev mode: the page asks for the second seat's own view (its task, its memo) and plays its moves through handle()
    self.viewFor = function (uid) { S.serverNow = now(); return view(uid, true); };
    self.onState = function (fn) { listeners.push(fn); };
    self.current = function () { S.serverNow = now(); return view(me.id, true); };
    self.emit = function (ev, data) { return Promise.resolve(self.handle(me.id, ev, data)); };
    self.page = function () { return "voicememo"; };
    self.hostId = me.id;
    self.roomOpen = function () { return !!room; };
    self.open = function (bbParty) { if (bbParty && bbParty.id && bbParty.members) self.roster(bbParty); };
    function openRoom(force) {
      var multi = !!(self.bb && self.bb.members.length >= 2);
      if (room) { if (multi) { room.attach(self.bb); S.room = roomOf(self.bb.id); S.bbPartyId = self.bb.id; } return; }
      if (!multi && !force) return;
      if (multi) { S.room = roomOf(self.bb.id); S.bbPartyId = self.bb.id; }
      room = new Room(multi ? self.bb : null, S.hostId, {
        joined: comeIn = function (u) {
          // who describes what to whom is settled at Start, so nobody can come in halfway: they wait for the lobby
          if (!find(u.id)) { if (S.phase !== "lobby") { door[u.id] = u; room.send(u.id, { t: "wait", text: (find(S.hostId) || {}).username + "'s game has already started. You'll be in as soon as it's back in the lobby: keep this page open." }); return; } S.members.push({ id: u.id, username: u.username || "Player", avatar: u.avatar || null, points: 0, guest: !!u.guest, viaCode: !!u.viaCode }); sync(); }
          delete rec[u.id]; // back after a refresh mid-take: the take was lost with the page, so they may record again
          delete find(u.id).left; delete gone[u.id];     // back after leaving, or a long time without a connection: they play on
          self.roster();
        },
        emit: function (uid, ev, data) { return self.handle(uid, ev, data); },
        gone: function (uid) { if (find(uid) && session === self) self.handle(uid, "party:leave"); }
      });
    }
    self.invite = function (want) { openRoom(true); return room.openCode(want || S.code).then(function (c) { S.code = c; publish(); return c; }); };
    self.roster = function (bb) {
      if (bb) self.bb = bb;
      if (!self.bb) { publish(); return; }
      S.bbPartyId = self.bb.id; // the host's BroBro party: a BroBro player who joins with the code joins it too
      openRoom();
      var ids = self.bb.members.map(function (x) { return x.id; });
      if (S.phase === "lobby") { S.members = S.members.filter(function (x) { return x.id === S.hostId || x.guest || x.viaCode || x.dev || ids.indexOf(x.id) !== -1 || (room && room.has(x.id)); }); sync(); }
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
  var SHIP_SCALE = 300, SHIP_MAX = 5000, SHIP_PERFECT = 0.5; // km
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
        // pinpointable: within half a kilometre of the ship is a perfect 5,000
        var pts = d == null ? 0 : d <= SHIP_PERFECT ? SHIP_MAX : Math.round(SHIP_MAX * Math.exp(-(d - SHIP_PERFECT) / SHIP_SCALE));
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
    function openRoom(force) {
      var multi = !!(self.bb && self.bb.members.length >= 2);
      if (room) { if (multi) { room.attach(self.bb); st.room = roomOf(self.bb.id); st.bbPartyId = self.bb.id; } return; }
      if (!multi && !force) return;
      if (multi) { st.room = roomOf(self.bb.id); st.bbPartyId = self.bb.id; }
      room = new Room(multi ? self.bb : null, st.hostId, {
        joined: function (u) { if (!find(u.id)) st.members.push(member(u)); if (u.guest) find(u.id).guest = true; if (u.viaCode) find(u.id).viaCode = true; self.roster(); },
        emit: function (uid, ev, data) { return self.handle(uid, ev, data); },
        gone: function (uid) { if (find(uid) && session === self) self.handle(uid, "party:leave"); }
      });
    }
    self.invite = function (want) { openRoom(true); return room.openCode(want || st.code).then(function (c) { st.code = c; publish(); return c; }); };
    self.roster = function (bb) {
      if (bb) self.bb = bb;
      if (!self.bb) { publish(); return; }
      st.bbPartyId = self.bb.id; // the host's BroBro party: a BroBro player who joins with the code joins it too
      openRoom();
      var ids = self.bb.members.map(function (x) { return x.id; });
      if (st.phase === "lobby") st.members = st.members.filter(function (x) { return x.id === st.hostId || x.guest || x.viaCode || ids.indexOf(x.id) !== -1 || (room && room.has(x.id)); });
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
  var WIKI_STOPS = 5;        // Point to point: stops in a round, each one shown when the one before it is reached
  var WIKI_FINAL_MS = 15000; // after the first player reaches the end page, the others have this long
  var WIKI_MIN = 1, WIKI_TIMES = [0, 60, 120, 180, 300, 600], WIKI_ROUNDS = [1, 5]; // Page to Page: 1 run of 5 destinations; Rounds: 5 rounds (set by the mode, not chosen)
  function WikiGame(me, saved) {
    var self = this, listeners = [], room = null, used = {};
    var now = function () { return Date.now(); };
    var st = {
      id: "local-" + Math.random().toString(36).slice(2, 10), local: true, kind: "soil-wikirace", phase: "lobby", round: 0, totalRounds: 5,
      hostId: me.id, members: [], invited: [], settings: { timeLimit: 0, rounds: 5, mode: "race" }, options: { timeLimit: WIKI_TIMES, rounds: WIKI_ROUNDS, modes: ["race", "p2p"] },
      map: { id: "wikipedia:en", name: "English Wikipedia" }, location: null, startedAt: null, roundEndsAt: null, isLastRound: false, history: [], lastRound: null
    };
    // points = rounds won; score = clicks to the end page over the game (lowest wins); timeMs and totalClicks over the game
    function member(u) { return { id: u.id, username: u.username || "Player", avatar: u.avatar || null, points: 0, score: 0, timeMs: 0, totalClicks: 0, path: [], clicks: 0, finished: false, participating: st.phase === "lobby" }; }
    st.members.push(member(me)); st.members[0].participating = true;
    // A round's score, like golf: first to the end page scores their clicks; anyone else who got there in the countdown
    // scores their clicks plus 1; the rest score the clicks it would have taken them to finish (their clicks plus the
    // links still to go, 4 when it's 4 or more) plus 2
    var WIKI_PENALTY = 2, WIKI_LATE = 1, WIKI_FAR = 4, WIKI_PAR = 3; // par: a leg's fewest clicks plus WIKI_PAR, so it can be beaten
    // links a player still had to go: to the page they were heading for, plus (Point to point) the shortest ways for
    // the stops after it
    function toGoOf(p, lr) {
      if (p.finished) return 0;
      var n = p.away == null ? WIKI_FAR : p.away;
      if (lr.stops) for (var k = (p.leg || 0) + 1; k < lr.stops.length; k++) n += lr.legs && lr.legs[k] != null ? lr.legs[k] : WIKI_FAR;
      return n;
    }
    function scoreRound(lr) {
      if (lr.scored) return;
      lr.scored = true;
      lr.players.forEach(function (p) {
        var first = p.finished && p.userId === lr.winnerId;
        p.toGo = toGoOf(p, lr);
        p.extra = first ? 0 : p.finished ? WIKI_LATE : WIKI_PENALTY;
        p.score = p.clicks + p.toGo + p.extra;
        var m = find(p.userId); if (!m) return;
        m.score = (m.score || 0) + p.score;
        m.totalClicks = (m.totalClicks || 0) + p.clicks;
        m.timeMs = (m.timeMs || 0) + (p.timeMs != null ? p.timeMs : (lr.lengthMs || lr.timeMs)); // didn't get there: the whole round
      });
    }
    function find(id) { return st.members.find(function (m) { return m.id === id; }); }
    // what one player sees: during a round, only their own path (the others' click counts stay)
    function view(uid) {
      var v = JSON.parse(JSON.stringify(st));
      if (st.phase === "round") v.members.forEach(function (m) { if (m.id !== uid) { m.path = []; m.page = null; } });
      // Point to point: each player sees only the stops up to the one they're heading for
      if (st.phase === "round" && st.location && st.location.stops) {
        var mm = find(uid), L = st.location.stops.length, leg = Math.min(mm ? mm.leg || 0 : 0, L - 1);
        v.location.stops = st.location.stops.slice(0, leg + 1);
        v.location.target = st.location.stops[leg]; v.location.stop = leg + 1; v.location.stopsTotal = L;
        // this leg: from the stop before (the start, for the first) to this one, and its par (fewest clicks plus 3)
        v.location.from = leg > 0 ? st.location.stops[leg - 1] : st.location.start;
        v.location.legPar = st.legs && st.legs[leg] != null ? st.legs[leg] + WIKI_PAR : null;
        delete v.legs; delete v.par; delete v.parFar; // the whole round's par would hint at the stops to come
        // and nothing about the others: no clicks, stops or pages
        v.members.forEach(function (m) { if (m.id !== uid) { m.clicks = 0; m.leg = 0; } });
      }
      return v;
    }
    function publish() {
      st.serverNow = now();
      listeners.forEach(function (fn) { try { fn(view(me.id)); } catch (e) {} });
      if (room) room.each(function (uid, c) { try { c.send({ t: "state", state: view(uid) }); } catch (e) {} });
      persist(self);
    }
    function sameT(a, b) { return window.WikiRace ? WikiRace.same(a, b) : a === b; }
    // the page a player is heading for: in Point to point, the stop they're on; otherwise the end page
    function goalOf(m) { var L = st.location; return L.stops ? L.stops[Math.min(m.leg || 0, L.stops.length - 1)] : L.target; }
    function startRound(n) {
      // a player's pick for this round (either page may be left to chance), otherwise a random pair. In Point to point
      // the pick's end page is the last stop; the stops before it are random
      var P2P = st.settings.mode === "p2p";
      var pick = st.pick || {}, rnd = window.WikiRace ? WikiRace.pair(used) : { start: "Platypus", target: "Moon" };
      var p = { start: pick.start || rnd.start, target: pick.target || rnd.target };
      for (var i = 0; i < 20 && window.WikiRace && WikiRace.same(p.start, p.target); i++) { rnd = WikiRace.pair(used); if (pick.target) p.start = rnd.start; else p.target = rnd.target; }
      st.pick = null;
      used[p.start] = used[p.target] = 1;
      var stops = null;
      if (P2P) {
        stops = [];
        for (var g = 0; stops.length < WIKI_STOPS - 1 && g < 80; g++) {
          var e = window.WikiRace ? WikiRace.pair(used).target : "Stop " + (g + 1);
          if (sameT(e, p.start) || sameT(e, p.target) || stops.some(function (s) { return sameT(s, e); })) continue;
          stops.push(e); used[e] = 1;
        }
        stops.push(p.target);
      }
      st.phase = "round"; st.round = n; st.isLastRound = n >= st.totalRounds;
      st.location = stops ? { start: p.start, target: p.target, stops: stops } : { start: p.start, target: p.target };
      // the clock is for solo games only: a party race runs until someone gets there
      st.startedAt = now(); st.roundEndsAt = st.settings.timeLimit && st.members.length === 1 ? now() + st.settings.timeLimit * 1000 : null;
      st.members.forEach(function (m) { m.path = [p.start]; m.page = p.start; m.clicks = 0; m.leg = 0; m.finished = false; m.participating = true; m.surrender = false; });
      st.surrendered = null; st.firstId = null; st.finalEndsAt = null;
      // the fewest clicks for each leg (start -> stop 1 -> ... -> end; one leg outside Point to point), 4 when it's 4 or
      // more: par is each plus 3, added up, and Point to point scores the legs a player didn't get to
      st.par = null; st.parFar = false; st.legs = null;
      if ((st.members.length === 1 || stops) && window.WikiRace) {
        var at = st.startedAt, chain = [p.start].concat(stops || [p.target]), legs = [], far = false;
        (function leg(k) {
          if (st.startedAt !== at) return;            // a newer round has started
          if (k >= chain.length - 1) {
            st.legs = legs;
            // par: each leg's fewest clicks plus 3, added up (one leg outside Point to point)
            if (st.members.length === 1 || stops) { st.par = legs.reduce(function (s, x) { return s + x + WIKI_PAR; }, 0); st.parFar = far; }
            if (st.lastRound && st.lastRound.round === st.round && st.lastRound.legs == null) { // the round ended first
              st.lastRound.legs = legs; st.lastRound.par = st.par; st.lastRound.parFar = st.parFar;
            }
            publish(); return;
          }
          WikiRace.route(chain[k], chain[k + 1]).then(function (r) { legs.push(r ? r.length - 1 : WIKI_FAR); if (!r) far = true; leg(k + 1); });
        })(0);
      }
      publish();
    }
    function closeRound(winnerId) {
      if (st.phase !== "round") return;
      st.members.forEach(function (m) { m.surrender = false; });
      st.finalEndsAt = null; st.firstId = null;
      var target = st.location.target, w = winnerId ? find(winnerId) : null, ms = (w ? w.finishedAt : now()) - st.startedAt;
      var lr = { round: st.round, start: st.location.start, target: target, stops: st.location.stops || null, legs: st.legs || null,
        timeMs: ms, lengthMs: now() - st.startedAt, par: st.par, parFar: st.parFar, winnerId: w ? w.id : null, byTime: !w, computing: true,
        players: st.members.filter(function (m) { return m.participating; }).map(function (m) {
          return { userId: m.id, username: m.username, avatar: m.avatar, path: m.path.slice(), clicks: m.clicks, finished: m.finished, leg: m.leg || 0,
            goal: m.finished ? null : goalOf(m), timeMs: m.finished ? m.finishedAt - st.startedAt : null, away: m.finished ? 0 : null, route: m.finished ? [target] : null };
        }) };
      if (w) w.points += 1;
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
          // Point to point: wait (up to 30 s) for the stops' shortest ways, which the scores use
          if (lr.stops && !lr.legs && (lr.legWait = (lr.legWait || 0) + 1) < 60) { setTimeout(nextOne, 500); return; }
          lr.computing = false;
          if (!lr.winnerId && lr.players.length > 1) { // nobody got there: fewest clicks to the end in all wins, then fewest links to go (solo: no win)
            var far = function (p) { return toGoOf(p, lr); };
            var best = lr.players.slice().sort(function (a, b) { return ((a.clicks + far(a)) - (b.clicks + far(b))) || (far(a) - far(b)); })[0];
            lr.winnerId = best.userId; var bm = find(best.userId); if (bm) bm.points += 1;
          }
          scoreRound(lr);
          publish(); return;
        }
        var at = p.path[p.path.length - 1] || lr.start;
        (window.WikiRace ? WikiRace.route(at, p.goal || lr.target) : Promise.resolve(null)).then(function (r) {
          p.route = r; p.away = r ? r.length - 1 : null; p.measured = true; publish(); nextOne();
        });
      })();
    }
    function finish() { st.phase = "final"; st.location = null; st.roundEndsAt = null; publish(); }
    // everyone surrendered: no points, the round number goes back, and the party returns to the page before the round
    function giveUp() {
      if (st.phase !== "round") return;
      st.surrendered = { round: st.round, start: st.location.start, target: st.location.target, at: now() };
      st.round -= 1; st.location = null; st.roundEndsAt = null; st.startedAt = null; st.finalEndsAt = null; st.firstId = null;
      st.members.forEach(function (x) { x.surrender = false; x.path = []; x.page = null; x.clicks = 0; x.leg = 0; x.finished = false; });
      st.lastRound = st.history.length ? st.history[st.history.length - 1] : null;
      st.isLastRound = false;
      st.phase = st.round > 0 && st.lastRound ? "results" : "lobby";
      publish();
    }
    function reset() {
      st.round = 0; st.history = []; st.lastRound = null; st.location = null; st.isLastRound = false; used = {}; st.surrendered = null;
      st.totalRounds = st.settings.rounds;
      st.members.forEach(function (m) { m.points = 0; m.score = 0; m.timeMs = 0; m.totalClicks = 0; m.path = []; m.page = null; m.clicks = 0; m.finished = false; m.participating = true; });
    }
    function racingLeft() { return st.members.filter(function (x) { return x.participating && !x.finished; }); }
    self.tick = function () {
      if (st.phase !== "round") return;
      if (st.finalEndsAt && now() > st.finalEndsAt + 300) closeRound(st.firstId);   // the countdown ran out
      else if (st.roundEndsAt && now() > st.roundEndsAt + GRACE) closeRound(st.firstId || null);
    };
    self.handle = function (from, ev, data) {
      data = data || {};
      var m = find(from), host = from === st.hostId;
      if (!m && ev !== "party:leave") return { ok: false, error: "You're not in this party." };
      switch (ev) {
        case "party:create": return { ok: true };
        case "party:settings":
          if (!host || st.phase !== "lobby") return { ok: false, error: "Only the host can change that in the lobby." };
          if (data.timeLimit != null && WIKI_TIMES.indexOf(Number(data.timeLimit)) !== -1) st.settings.timeLimit = Number(data.timeLimit);
          // Page to Page (p2p) is one continuous run through 5 destinations; Rounds (race) is 5 races with results between
          if (data.mode === "race" || data.mode === "p2p") { st.settings.mode = data.mode; st.settings.rounds = st.totalRounds = data.mode === "p2p" ? 1 : 5; }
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
          // Point to point: a stop before the last one shows the next stop, and the race carries on from this page
          if (st.location.stops && m.leg < st.location.stops.length - 1 && sameT(t, goalOf(m))) { m.leg += 1; publish(); return { ok: true, stop: m.leg }; }
          if (sameT(t, goalOf(m))) {
            m.finished = true; m.finishedAt = now(); if (st.location.stops) m.leg = st.location.stops.length;
            // the first one there starts a 15 second countdown for everyone still racing; the round ends when it runs
            // out, or as soon as everyone has got there
            if (!st.firstId) { st.firstId = m.id; st.finalEndsAt = now() + WIKI_FINAL_MS; }
            if (!racingLeft().length) closeRound(st.firstId); else publish();
          }
          else publish();
          return { ok: true };
        case "party:endRound":
          if (!host) return { ok: false, error: "Only the host can end the round." };
          closeRound(null); return { ok: true };
        // Surrender: each player still racing presses it (again to take it back); once they all have, the round is
        // given up with no winner and the party goes back to where it was before the round (the lobby, or the last
        // round's results), so the same round can be played again with new pages
        case "party:surrender":
          if (st.phase !== "round" || !m.participating || m.finished) return { ok: false, error: "Not now." };
          m.surrender = data.on !== false;
          var racing = racingLeft();
          // during the countdown someone already got there: surrendering just ends the round now, with their win
          if (racing.length && racing.every(function (x) { return x.surrender; })) { if (st.firstId) closeRound(st.firstId); else giveUp(); } else publish();
          return { ok: true };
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
          var still = racingLeft();
          if (st.phase === "round" && !still.length) closeRound(st.firstId || null);
          else if (st.phase === "round" && still.every(function (x) { return x.surrender; })) { if (st.firstId) closeRound(st.firstId); else giveUp(); } // the ones left had all surrendered
          else publish();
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
    function openRoom(force) {
      var multi = !!(self.bb && self.bb.members.length >= 2);
      if (room) { if (multi) { room.attach(self.bb); st.room = roomOf(self.bb.id); st.bbPartyId = self.bb.id; } return; }
      if (!multi && !force) return;
      if (multi) { st.room = roomOf(self.bb.id); st.bbPartyId = self.bb.id; }
      room = new Room(multi ? self.bb : null, st.hostId, {
        joined: function (u) { if (!find(u.id)) st.members.push(member(u)); if (u.guest) find(u.id).guest = true; if (u.viaCode) find(u.id).viaCode = true; self.roster(); },
        emit: function (uid, ev, data) { return self.handle(uid, ev, data); },
        gone: function (uid) { if (find(uid) && session === self) self.handle(uid, "party:leave"); }
      });
    }
    self.invite = function (want) { openRoom(true); return room.openCode(want || st.code).then(function (c) { st.code = c; publish(); return c; }); };
    self.roster = function (bb) {
      if (bb) self.bb = bb;
      if (!self.bb) { publish(); return; }
      st.bbPartyId = self.bb.id; // the host's BroBro party: a BroBro player who joins with the code joins it too
      openRoom();
      var ids = self.bb.members.map(function (x) { return x.id; });
      if (st.phase === "lobby") st.members = st.members.filter(function (x) { return x.id === st.hostId || x.guest || x.viaCode || ids.indexOf(x.id) !== -1 || (room && room.has(x.id)); });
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
      st.settings.mode = st.settings.mode || "race"; st.options.modes = st.options.modes || ["race", "p2p"]; // saves from before the two modes
      st.options.rounds = WIKI_ROUNDS; if (st.phase === "lobby") st.settings.rounds = st.totalRounds = st.settings.mode === "p2p" ? 1 : 5;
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
  // peerId: join straight to that address (the party code's), not the BroBro party's room
  function Remote(bbParty, me, peerId) {
    var self = this, listeners = [], st = null, conn = null, peer = null, rid = 0, waiting = {}, closed = false, memos = {}, relayTries = 0, born = Date.now();
    self.room = peerId || roomOf(bbParty.id);
    self.direct = !!peerId;
    self.refused = null;
    self.misses = 0;                                     // how often nobody answered at the game's address
    // the host's browser has picked up, and the two are working out their connection
    self.near = function () { var c = conn && !conn.relay && conn.peerConnection; return !!(c && c.remoteDescription); };
    self.note = "";                                      // what the host says while you wait to come in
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
      self.heard = Date.now();                           // anything from the host (its heartbeat included)
      // the host switched away and let go of the game: whoever holds its save carries it on now, no waiting
      if (msg.t === "away") { self.hostAway = Date.now(); if (self.heirSave) self.lostAt = Date.now() - 16000; return; }
      self.hostAway = null;
      if (msg.t === "ping") { try { if (!conn.relay) conn.send({ t: "pong" }); } catch (e) {} return; }   // still here
      if (msg.t === "wait") { self.note = String(msg.text || "").slice(0, 200); return; }
      if (msg.t === "chat") { chatAdd(msg.m); return; }
      if (msg.t === "chatlog") { chatLog = (Array.isArray(msg.log) ? msg.log : []).slice(-60); chatListeners.forEach(function (fn) { try { fn(null); } catch (e) {} }); return; }
      if (msg.t === "memo") { if (msg.id && typeof msg.data === "string" && /^data:audio\//.test(msg.data)) memos[msg.id] = msg.data; return; }
      if (msg.t === "state") {
        st = fillMemos(msg.state, memos);
        self.lostAt = null; self.note = "";
        listeners.forEach(function (fn) { try { fn(st); } catch (e) {} });
        if (!st) {
          session = session === self ? null : session;
          // the host closed the game: nothing to take over, and nothing to reconnect to with its code
          self.heirSave = null;
          if (self.direct) self.stop();
        }
        else {
          session = self; follow(st);
          // a BroBro player who came with the party code joins the host's BroBro party too, so everyone is in the same
          // party on both sites: asked once (unless they're in a party with others), then the code goes on without it
          if (self.direct && st.bbPartyId && !self.bbAsked && window.SoilToolbar && SoilToolbar.connected() && st.hostId !== me.id) {
            var bbp = SoilToolbar.party();
            self.bbAsked = true;
            if (!bbp || (bbp.id !== st.bbPartyId && (bbp.members || []).length < 2)) SoilToolbar.emit("party:join", { partyId: st.bbPartyId }).catch(function () {});
          }
        }
      } else if (msg.t === "heir") {
        self.heirSave = msg.save && typeof msg.save === "object" ? msg.save : null;
      }
      else if (msg.t === "ack" && waiting[msg.rid]) { var f = waiting[msg.rid]; delete waiting[msg.rid]; f(msg.res || { ok: false }); }
      else if (msg.t === "no") { self.refused = msg.error || "The host didn't let you in."; self.stop(); }
    }
    // pong: this page answers the host's pings (one from before that didn't)
    var hello = function () { return { t: "hello", pong: 1, user: { id: me.id, username: me.username, avatar: me.avatar || null } }; };
    // the host's messages through BroBro's relay
    self.relayIn = function (msg) { if (closed || !conn || !conn.relay) return; conn.heard = true; relayTries = 0; onData(msg); };
    self.try = function () { // look for the host's room; nothing there yet is normal (BroBro may be running the game)
      if (closed) return;
      var up = conn && conn.open && (!conn.relay || conn.heard);
      // open, but nothing from the host for 12 s (it pings every 3 s): its tab is gone; drop the dead connection
      if (up && !conn.relay && self.heard && Date.now() - self.heard > 12000) { try { conn.close(); } catch (e) {} up = false; }
      // the host has been gone 15 s: the player holding the host's last save carries the game on
      if (!up && st && (self.heirSave || self.direct)) {
        if (!self.lostAt) self.lostAt = Date.now();
        else if (self.heirSave && Date.now() - self.lostAt > 15000 && takeOver(self, me)) return;
      }
      if (up) return;
      // a host who's there picks up within a second or so, and then a slow network may take a few more to connect: no new
      // try meanwhile (each one drops the one before it). A call made just before the host opened the game is lost, so
      // without an answer it calls again: at once for the first 20 seconds, every 5 s for the first minute, and less and
      // less after that (nobody has that code, or the BroBro party's host isn't on Soilguessr at all)
      if (self.dialing && Date.now() - self.dialing < (self.near() ? 10000 : 2500)) return;
      if (self.dialing && !self.near()) { self.dialing = 0; self.misses++; }
      var age = Date.now() - (st ? self.lostAt || Date.now() : born);
      if (Date.now() - (self.last || 0) < (age < 20000 ? 1500 : age < 60000 || self.direct || st ? 5000 : age < 300000 ? 8000 : 20000)) return;
      self.last = Date.now();
      // BroBro relays inside the party: say hello through it (a host whose page can't take the relay never answers, so
      // after three tries this falls back to PeerJS)
      if (relay.ok === true && relayTries < 3 && !self.direct) {
        relayTries++;
        if (!conn || !conn.relay) conn = { open: true, relay: true, heard: false, send: function (m) { relaySend(null, m); }, close: function () { conn.open = false; relaySend(null, { t: "bye" }); } };
        conn.send(hello());
        return;
      }
      if (conn && conn.relay && !conn.heard) conn = null;
      if (!self.direct) relayPing();
      loadPeer().then(function () {
        if (closed) return;
        var fresh = function () { peer = makePeer(); peer.on("error", function (e) { if (self.near()) return; if (self.dialing && e && e.type === "peer-unavailable") self.misses++; self.dialing = 0; }); };
        if (!peer || peer.destroyed) fresh();
        else if (peer.disconnected) { try { peer.reconnect(); } catch (e) { try { peer.destroy(); } catch (x) {} fresh(); } }
        var go = function () {
          if (closed) return;
          if (conn) try { conn.close(); } catch (e) {}   // the old, dead connection
          var c = conn = peer.connect(self.room, { reliable: true });
          self.dialing = Date.now();
          c.on("open", function () { self.heard = Date.now(); self.dialing = 0; self.misses = 0; c.send(hello()); });
          c.on("data", onData);
          c.on("error", function () { if (conn === c) self.dialing = 0; });
          c.on("close", function () { if (conn === c) self.dialing = 0; if (closed && peer) try { peer.destroy(); } catch (e) {} });
        };
        if (peer.open) go();
        else if (self.opening !== peer) { self.opening = peer; peer.once("open", function () { self.opening = null; go(); }); }   // one call when it opens, however often this comes by
      }).catch(function () {});
    };
    // leaving for good: the host hears it, and this browser stops looking for the game (it used to come back by itself)
    self.leave = function () {
      closed = true;
      if (session === self) session = null; if (watching === self) watching = null;
      try { if (conn && conn.open) conn.send({ t: "emit", rid: ++rid, ev: "party:leave", data: {} }); } catch (e) {}
      setTimeout(self.stop, 1500);                       // time for the message to go (the host closes it before that)
    };
    self.stop = function () { closed = true; try { if (conn) conn.close(); if (peer) peer.destroy(); } catch (e) {} if (session === self) session = null; };
    self.sendChat = function (text) { if (!conn || !conn.open) return false; try { conn.send({ t: "chat", text: text }); return true; } catch (e) { return false; } };
    // taken over: the page stops drawing this connection (and picks up the new game a moment later)
    self.handover = function () { listeners.forEach(function (fn) { try { fn(null); } catch (e) {} }); listeners = []; };
  }
  // a member's browser goes to the game page when the host's game starts, the way BroBro's soil party:state does
  // (and to its lobby once, the way BroBro takes a party's members to the lobby when the host picks a game)
  var lobbied = {};
  function follow(st) {
    var page = KINDS[st.kind];
    if (!page || !window.SoilRoute || SoilRoute.current() === page || st.phase === "final") return;
    if (st.phase === "lobby") { if (lobbied[st.id]) return; lobbied[st.id] = 1; }
    SoilRoute.go(page);
  }

  function wake() {
    if (ticker) clearInterval(ticker);
    if (relay.queue.length) relayPump();                 // messages still waiting when a page swap stopped the timers
    ticker = setInterval(function () {
      if (session && session.tick) session.tick();
      // a code typed on the join page is looked for only while that page is open
      if (watching && watching.asked && !watching.current() && window.SoilRoute && SoilRoute.current() !== "join") { watching.stop(); watching = null; }
      if (watching && !(session && session !== watching)) watching.try();
      try { peerTick(); if (activeRoom && activeRoom.tick) activeRoom.tick(); lateTick(); partyRefresh(); } catch (e) {}
      try { heirTick(); } catch (e) {}
      // the host's heartbeat: every 3 s each player hears from it, so a host whose tab vanished is noticed in seconds
      if (activeRoom && session && session.invite && !session.direct && Date.now() - (wake.pinged || 0) > 3000) {
        wake.pinged = Date.now();
        try { activeRoom.each(function (uid, c) { try { c.send({ t: "ping" }); } catch (x) {} }); } catch (e) {}
      }
    }, 1000);
  }

  restore();

  // ---------- switching away and back (a phone going to Messages, say) ----------
  // The host's tab hidden with players in the game: the game doesn't wait for the host. The host's browser sends one
  // player the latest save, says it's away and lets go of the code; that player's browser carries the game on at
  // once under the same code (anyone can still join while any player is in). With nobody else in, it stays as it is.
  // Back on the page (or back online): if someone carried the game on, the host rejoins it as a player (everyone sees
  // they're back); otherwise the host's game takes its addresses back at once. A player's browser tries again at once.
  // (On window: it outlasts the page swaps.)
  if (!window.__soilAwayHooked) {
    window.__soilAwayHooked = true;
    var hostRoom = function () { return session && session.invite && !session.direct ? activeRoom : null; };
    var back = function () {
      if (document.visibilityState === "hidden") return;
      var s = session;
      if (s && s.handedOver) rejoinAfterAway(s);
      else { var r = hostRoom(); if (r && r.relink) r.relink(); }
      if (watching) { watching.last = 0; watching.dialing = 0; try { watching.try(); } catch (e) {} }
      wake();
    };
    window.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "hidden") { back(); return; }
      var r = hostRoom(), c = session && session.current && session.current();
      if (!r || !c || c.phase === "final" || c.kind === "soil-voicememo") return;
      var others = 0; r.each(function () { others++; });
      if (!others) return;                                // nobody else in: the game just waits here
      heirSent = 0; try { heirTick(); } catch (e) {}      // the freshest save, right now
      if (session && !session.handedOver) handOff(session, c, true);
    });
    window.addEventListener("pageshow", back);
    window.addEventListener("focus", back);
    window.addEventListener("online", back);
  }
  // the host back after handing the game over: join it as a player under its code; if nobody took it over (no answer
  // in 8 s), take the host's own game back up instead
  function rejoinAfterAway(old, waitMs) {
    var h = old.handedOver; old.handedOver = null;
    waitMs = waitMs || 8000;
    if (!h || !h.code || !h.me) { if (activeRoom && activeRoom.relink) activeRoom.relink(); return; }
    var w = new Remote({ id: "code-" + h.code, hostId: null }, { id: h.me.id, username: h.me.username, avatar: h.me.avatar || null }, CODE_PREFIX + h.code);
    w.code = h.code;
    var prev = watching; watching = w; w.try();
    var t0 = Date.now();
    (function look() {
      if (w.current()) {                                 // someone carries it on: the host is a player now
        if (prev && prev !== w) prev.stop();
        if (old.end && session !== old) { var keep = session; old.end(); session = keep; }
        forget();                                        // the old game isn't brought back by a reload
        return;
      }
      if (Date.now() - t0 > waitMs) {                    // nobody took it: the host's own game again
        w.stop(); if (watching === w) watching = prev || null;
        session = old; if (activeRoom && activeRoom.relink) activeRoom.relink();
        return;
      }
      setTimeout(look, 300);
    })();
  }
  // a guest's tab refreshed in a game they joined with its party code: join it again
  (function () {
    var g = window.SoilGuest && SoilGuest.me();
    if (!g || !g.code || session || (window.SoilRoute && SoilRoute.current() === "join")) return;   // (the join page asks for its own code)
    setTimeout(function () { if (window.SoilHost && !window.SoilHost.session()) window.SoilHost.joinCode(g.code, { id: g.id, username: g.username, avatar: null }).catch(function () {}); }, 0);
  })();

  return {
    // host: run the game here (called by js/soil-party.js when BroBro didn't start it)
    host: function (kind, mapId, me, bbParty) {
      if (session && session.end) session.end();
      chatReset();                                       // a new game, a new chat
      if (watching) { watching.stop(); watching = null; }
      if (kind === "soil-sentinel") return fetch("maps/ship-rounds.json").then(function (r) { return r.json(); }).then(function (d) {
        if (!d || !d.rounds || !d.rounds.length) throw new Error("Couldn't load the ships.");
        var g = new SentinelGame(d.rounds, me);
        session = g; g.open(bbParty); persist(g); wake();
        return g;
      });
      if (kind === "soil-wikirace") { var w = new WikiGame(me); session = w; w.open(bbParty); persist(w); wake(); return Promise.resolve(w); }
      return loadSpots(mapId, kind).then(function (map) {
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
      // BroBro's last news of a party you've just left can still arrive after that: it doesn't bring you back
      if (bbParty && bbParty.id === leftId) return;
      leftId = null;
      if (watching && watching.direct && !watching.refused) { wake(); return; } // in a game joined with its party code
      // in the middle of the host's game: it goes on when BroBro drops the party (a restart) or passes it to someone else
      if (watching && watching.current() && (!bbParty || bbParty.id === watching.partyId)) { wake(); return; }
      if (!bbParty || !me || !bbParty.members || bbParty.members.length < 2 || bbParty.hostId === me.id) {
        if (watching) { watching.stop(); watching = null; }
        return;
      }
      if (watching && watching.partyId === bbParty.id) { wake(); return; }
      if (watching) watching.stop();
      watching = new Remote(bbParty, me); watching.try(); wake();
    },
    roster: function (bbParty) { if (bbParty) { roster = bbParty; hostRoster(bbParty); } },
    // the host: the party code for the game running here (opens it the first time)
    invite: function () { return session && session.invite ? session.invite() : Promise.reject(new Error("Start a game first.")); },
    // leaving the game's page (its Leave and Home, the toolbar's x): a host with other players in it, or on their way,
    // keeps it running in this tab; a host alone ends it; a player is out for good, and out of the BroBro party the game
    // runs for too, unless the game is over (the party may go on to another one). Returns true when the game goes on.
    leaveGame: function () {
      var s = session; if (!s) return false;
      var c = s.current && s.current();
      if (s.invite && !s.direct) {
        if (c && c.phase !== "final" && (here(c).length > 1 || (c.invited || []).length)) return true;
        if (s.end) s.end();
        return false;
      }
      if (!s.leave) return false;
      var bb = window.SoilToolbar && SoilToolbar.party(), out = bb && c && c.phase !== "final" && (bb.id === s.partyId || bb.id === c.bbPartyId);
      s.leave();
      var g = window.SoilGuest && SoilGuest.me(); if (g) SoilGuest.set({ id: g.id, username: g.username });   // no code: a refresh doesn't bring them back
      if (out) { leftId = bb.id; SoilToolbar.emit("party:leave").catch(function () { leftId = null; }); }
      return false;
    },
    // the friend's game this tab is looking for: how often nobody answered, and what its host says meanwhile
    looking: function () { return watching && !watching.current() ? { misses: watching.misses, near: watching.near(), note: watching.note } : null; },
    toast: toast,
    // anyone, logged in or not: join the game with that party code. Resolves with the first state, or rejects; onNews
    // hears { misses, note } while it's still looking
    joinCode: function (code, me, onNews) {
      code = String(code || "").trim().toLowerCase();
      if (!/^[a-z]{3}$/.test(code)) return Promise.reject(new Error("A party code is 3 letters."));
      if (session && session.end && !session.direct) session.end();
      if (watching) watching.stop();
      chatReset();
      var w = watching = new Remote({ id: "code-" + code, hostId: null }, me, CODE_PREFIX + code);
      w.code = code; w.asked = !!window.SoilRoute && SoilRoute.current() === "join";
      w.try(); wake();
      // no time limit: until the host's game answers (their tab may be reconnecting), it keeps trying
      return new Promise(function (ok, no) {
        (function look() {
          if (watching !== w) { no(new Error("Stopped.")); return; }
          if (w.current()) { ok(w.current()); return; }
          if (w.refused) { no(new Error(w.refused)); return; }
          if (onNews) onNews({ misses: w.misses, note: w.note });
          setTimeout(look, 300);
        })();
      });
    },
    codeGame: function () { return watching && watching.direct ? watching.code : null; },
    closeParty: closeParty,
    // party chat (the toolbar's party box): send a message, the messages so far, and hear new ones (null: the list changed)
    chat: chatSend,
    chatLog: function () { return chatLog.slice(); },
    onChat: function (fn) { chatListeners.push(fn); return function () { chatListeners = chatListeners.filter(function (f) { return f !== fn; }); }; },
    session: function () { return session; },
    wake: wake,
    relayIn: relayIn,                                    // BroBro's party:relay messages (from js/toolbar.js)
    relayState: function () { return relay.ok; },
    isSoilKind: function (k) { return !!KINDS[k]; },
    _texture: texture, _soilScore: soilScore, _placeScore: placeScore
  };
})();
