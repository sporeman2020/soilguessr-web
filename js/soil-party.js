// Soil games are BroBro parties first: BroBro's server holds the party and moves it through
// lobby -> round -> results -> final, keeps the answer until the round closes, runs the clock, scores and
// stores the game (an earlier BroBro request, since withdrawn; see the git history of docs/brobro-requests.md). The game page draws BroBro's `party:state` and sends
// BroBro's events (party:create, party:settings, party:start, party:guess, party:endRound, party:next,
// party:toLobby, party:leave) over the toolbar's socket, each answered { ok, error }.
//
// Fallback: if BroBro doesn't start the soil game (it refuses the kind, isn't reachable, or no soil party:state
// arrives), js/soil-host.js runs the same game in the host's browser for the same BroBro party, and the page
// can't tell the difference: the same events, answers and party:state.
window.SoilParty = (function () {
  "use strict";
  var MAX = 2500;
  var KINDS = { "soil-classic": "Soil Classic", "soil-satellite": "Satellite Soil", "soil-voicememo": "Streetview Voice Memos", "soil-sentinel": "Sentinel", "soil-wikirace": "Wikipedia Duels" };
  // the fallback plays all three (Voice Memos sends its recordings browser to browser while BroBro can't store them)
  // Every Soilguessr game now runs here (the host's browser), without asking BroBro to hold the party first; the map's
  // places come from BroBro when it sends them, else from Soilguessr's own map (js/soil-host.js loadSpots)
  var LOCAL = {};
  var ONLY_HERE = { "soil-classic": 1, "soil-satellite": 1, "soil-voicememo": 1, "soil-sentinel": 1, "soil-wikirace": 1 };
  var START_WAIT = 6000; // BroBro has this long after Start to begin the game before Soilguessr's host takes over

  function me() {
    var u = window.BroBro && BroBro.cachedUser && BroBro.cachedUser();
    var g = !u && window.SoilGuest && SoilGuest.me(); // a guest who joined with a party code
    return u ? { id: u.id, username: u.username, avatar: u.avatarUrl || u.avatar || null } : g ? { id: g.id, username: g.username, avatar: null } : { id: "guest", username: "You" };
  }

  // kind: the page's own mode. A game of another mode still running in this tab (Wikipedia Duels, say, before you
  // opened Soil Classic) isn't this page's: the page starts its own, which ends that one.
  function connect(onState, kind) {
    var local = null;
    function mine(s) { var c = s && s.current && s.current(); return !kind || !c || c.kind === kind; }
    function useLocal(s) {
      local = s;
      s.onState(function (p) { if (local === s) { if (!p) local = null; onState(p); } });
      var c = s.current(); if (c) onState(c);
    }
    // a member whose browser already joined the host's fallback game (from the toolbar) keeps playing it here
    if (window.SoilHost && SoilHost.session() && mine(SoilHost.session())) useLocal(SoilHost.session());
    // ...or joins it while this page is open
    var look = setInterval(function () { if (!local && window.SoilHost && SoilHost.session() && mine(SoilHost.session())) useLocal(SoilHost.session()); }, 1000);
    window.addEventListener("pagehide", function () { clearInterval(look); });
    var ready = new Promise(function (done) {
      var waited = 0;
      (function hook() {
        if (window.SoilToolbar && SoilToolbar.onParty) {
          if (!hook.on) {
            hook.on = true;
            SoilToolbar.onParty(function (p) { if (window.SoilHost) SoilHost.roster(p); if (!local) onState(p); });
            var p = SoilToolbar.party(); if (p && !local) onState(p);
          }
          // connected, or nothing to wait for: no BroBro login means no connection is coming (play goes on here alone)
          var noLogin = !(window.BroBro && BroBro.hasToken && BroBro.hasToken());
          if (SoilToolbar.connected() || noLogin || waited > 10000) { done(); return; }
        }
        waited += 100; setTimeout(hook, 100);
      })();
    });
    function bro(event, data) {
      if (!window.SoilToolbar) return Promise.resolve({ ok: false, error: "not_connected" });
      return SoilToolbar.emit(event, data || {}).then(function (r) { return r || { ok: true }; },
        function (e) { return { ok: false, error: e && e.message === "not_connected" ? "not_connected" : (e && e.message) || "BroBro said no." }; });
    }
    // BroBro said yes: does a party:state of that soil kind actually come? (An older BroBro may make a plain party.)
    function soilArrives(kind, ms) {
      return new Promise(function (ok) {
        var t0 = Date.now();
        (function look() {
          var p = window.SoilToolbar && SoilToolbar.party();
          if (p && p.kind === kind) { ok(true); return; }
          if (Date.now() - t0 > ms) { ok(false); return; }
          setTimeout(look, 200);
        })();
      });
    }
    function everyoneIn(ms) {
      return new Promise(function (ok) {
        var t0 = Date.now();
        (function look() {
          var c = local && local.current();
          if (!c || !(c.invited || []).length || Date.now() - t0 > ms) { ok(); return; }
          setTimeout(look, 300);
        })();
      });
    }
    function leftLobby(id, ms) {
      return new Promise(function (ok) {
        var t0 = Date.now();
        (function look() {
          var p = window.SoilToolbar && SoilToolbar.party();
          if (!p || p.id !== id || p.phase !== "lobby") { ok(!!p && p.id === id); return; }
          if (Date.now() - t0 > ms) { ok(false); return; }
          setTimeout(look, 200);
        })();
      });
    }
    function startLocal(data) {
      if (!window.SoilHost) return Promise.resolve({ ok: false, error: "BroBro couldn't start the game." });
      var bb = window.SoilToolbar && SoilToolbar.party();
      // only the BroBro party's host runs it for the party (anyone else plays it alone)
      if (bb && bb.hostId !== me().id) bb = null;
      return SoilHost.host(data.kind, data.mapId, me(), bb).then(function (s) { useLocal(s); return { ok: true, local: true }; },
        function (e) { return { ok: false, error: (e && e.message) || "Couldn't start the game." }; });
    }
    return {
      emit: function (event, data) {
        if (local) return local.emit(event, data);
        // games BroBro has no kind for (Sentinel): Soilguessr's host runs them for your BroBro party straight away
        if (event === "party:create" && data && ONLY_HERE[data.kind]) return startLocal(data);
        if (event === "party:create" && data && LOCAL[data.kind]) {
          return bro(event, data).then(function (r) {
            if (!r.ok) return startLocal(data);
            return soilArrives(data.kind, 4000).then(function (yes) { return yes ? r : startLocal(data); });
          });
        }
        // BroBro holds the soil party but may not run its rounds yet: if Start doesn't move it out of the lobby,
        // Soilguessr's host takes the same party, map and settings and starts it (the members' browsers follow)
        var bb = window.SoilToolbar && SoilToolbar.party();
        if (event === "party:start" && bb && LOCAL[bb.kind] && bb.phase === "lobby") {
          var was = bb;
          return bro(event, data).then(function (r) {
            return leftLobby(was.id, START_WAIT).then(function (moved) {
              if (moved) return r;
              var s = was.settings || {};
              return startLocal({ kind: was.kind, mapId: (was.map && was.map.id) || null }).then(function (lr) {
                if (!lr.ok || !local) return lr;
                var keep = {};
                ["timeLimit", "vs", "vsRush", "speakTime", "searchTime"].forEach(function (k) { if (s[k] != null) keep[k] = s[k]; });
                // the members' browsers find the new room within a few seconds: wait for them (15 s at most)
                return local.emit("party:settings", keep).then(function () { return everyoneIn(15000); }).then(function () { return local.emit("party:start", data); });
              });
            });
          });
        }
        return bro(event, data);
      },
      // leaving the game's page: a host with other players in the game keeps it running (in this tab) for them and can
      // come back to it; anyone else, or a host on their own, leaves it
      leave: function () {
        if (local && window.SoilHost && SoilHost.leaveGame) {
          var kept = SoilHost.leaveGame();
          if (!kept) local = null;
          return Promise.resolve({ ok: true, kept: kept });
        }
        return local || !window.SoilToolbar || !SoilToolbar.party() ? Promise.resolve({ ok: true }) : this.emit("party:leave");
      },
      current: function () { return local ? local.current() : window.SoilToolbar ? SoilToolbar.party() : null; },
      connected: function () { return !!local || !!(window.SoilToolbar && SoilToolbar.connected()); },
      isLocal: function () { return !!local; },
      ready: ready
    };
  }
  return { connect: connect, MAX: MAX, KINDS: KINDS, isSoil: function (p) { return !!(p && KINDS[p.kind]); } };
})();
