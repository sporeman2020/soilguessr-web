// Soil games are BroBro parties: BroBro's server holds the party and moves it through
// lobby -> round -> results -> final, keeps the answer until the round closes, runs the clock, scores and
// stores the game (docs/brobro-requests.md, item 11). Soilguessr has no party system of its own: the game
// page only draws BroBro's `party:state` and sends BroBro's events (party:create, party:settings,
// party:start, party:guess, party:endRound, party:next, party:toLobby, party:leave) over the toolbar's
// socket, each answered { ok, error }.
window.SoilParty = (function () {
  "use strict";
  var MAX = 2500;
  var KINDS = { "soil-classic": "Soil Classic", "soil-satellite": "Satellite Soil", "soil-voicememo": "Streetview Voice Memos" };

  function connect(onState) {
    // wait for the toolbar's BroBro socket (up to 10 s), then hear every party:state
    var ready = new Promise(function (done) {
      var waited = 0;
      (function hook() {
        if (window.SoilToolbar && SoilToolbar.onParty) {
          if (!hook.on) { SoilToolbar.onParty(onState); hook.on = true; var p = SoilToolbar.party(); if (p) onState(p); }
          if (SoilToolbar.connected() || waited > 10000) { done(); return; }
        }
        waited += 100; setTimeout(hook, 100);
      })();
    });
    return {
      emit: function (event, data) {
        return SoilToolbar.emit(event, data || {}).then(function (r) { return r || { ok: true }; },
          function (e) { return { ok: false, error: e && e.message === "not_connected" ? "not_connected" : (e && e.message) || "BroBro said no." }; });
      },
      current: function () { return window.SoilToolbar ? SoilToolbar.party() : null; },
      connected: function () { return !!(window.SoilToolbar && SoilToolbar.connected()); },
      ready: ready
    };
  }
  return { connect: connect, MAX: MAX, KINDS: KINDS, isSoil: function (p) { return !!(p && KINDS[p.kind]); } };
})();
