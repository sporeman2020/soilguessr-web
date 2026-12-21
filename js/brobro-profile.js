// Profiles exactly as brobro.druvce.pro makes them: its own profile script (/js/profile.js, loaded live)
// draws the page from GET /api/players/<id>; this file only hands it what brobro's app.js would.
// Everything on it comes from BroBro, Soilguessr's games too (BroBro stores them: POST /api/soil/games).
(function () {
  var BROBRO = "https://brobro.druvce.pro";
  var $ = function (id) { return document.getElementById(id); };
  var body = $("ppBody");
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var fmt = function (n) { return Math.round(n || 0).toLocaleString(); };
  var plural = function (n, w) { return n + " " + w + (n === 1 ? "" : "s"); };
  // brobro's /avatars/… needs its cookie; /connect/pictures/… is the same picture, public (its connect API)
  var abs = function (u) {
    if (!u) return null;
    if (/^https:\/\//.test(u)) return u;
    if (/^\/avatars\//.test(u)) return BROBRO + "/connect/pictures/" + u.slice("/avatars/".length);
    return /^\/[^\/]/.test(u) ? BROBRO + u : null;
  };
  var people = new Map(), maps = [], profilePage = null, current = null;

  function say(html) { body.innerHTML = '<p class="muted">' + html + "</p>"; }

  // ---- what brobro's app.js passes to createProfile ----
  function avatarHtml(user, size, ring) {
    size = size || 28;
    var style = "width:" + size + "px;height:" + size + "px;" + (ring ? "box-shadow:0 0 0 2px #fff,0 0 0 4px " + ring + ";" : "");
    var src = user && abs(user.avatar);
    if (src) return '<img class="avatar" src="' + esc(src) + '" alt="" style="' + style + '">';
    var name = (user && user.username) || "?";
    var hue = Array.prototype.reduce.call(name, function (h, c) { return (h * 31 + c.charCodeAt(0)) % 360; }, 11);
    return '<span class="avatar" style="' + style + "background:hsl(" + hue + ' 55% 52%);font-size:' + Math.round(size * 0.45) + 'px">' + esc(name[0].toUpperCase()) + "</span>";
  }
  var playerLinkHtml = function (id, name) { return '<span class="plink" role="link" tabindex="0" data-player="' + esc(id) + '">' + esc(name) + "</span>"; };
  var userLite = function (p) { return people.get(p.userId) || { username: p.username }; };
  var quizImageUrl = function (src) { return !src ? "" : /^https:/i.test(src) ? src : BROBRO + "/quiz-files/" + src; };
  var isCountryMap = function (m) { return /-pinpointable$/.test(m.id); };
  var shortName = function (m) { return m.name.replace(/\s*-\s*Pinpointable$|\s+Pinpointable$/i, ""); };
  var artN = 0;
  function modeArtHtml(g) {
    var key = g.kind === "strategy" ? "strategy" : g.kind === "telephone" ? "telephone" : g.kind === "streak" ? (g.streak && g.streak.level === "passport" ? "passport" : "streak") : g.kind === "satellite" ? "satellite"
      : g.kind === "wikipedia" ? "wikipedia" : g.kind === "quiz" ? null : g.vs ? "duel" : "classic";
    var svg = key && window.BROBRO_MODE_ART && BROBRO_MODE_ART[key];
    if (!svg) return "";
    artN += 1;
    return svg.replace(/mcArt-/g, "gcArt" + artN + "-").replace("xMidYMid slice", "xMaxYMid slice").replace("<svg", '<svg class="gc-art" aria-hidden="true"');
  }
  var shapesP = null;
  function worldShapes() { // brobro's own outlines (regions/world.json, a copy of brobro's)
    if (!shapesP) shapesP = fetch("regions/world.json").then(function (r) { if (!r.ok) throw new Error("Could not load the country outlines"); return r.json(); })
      .then(function (topo) {
        var by = new Map();
        topojson.feature(topo, topo.objects.countries).features.forEach(function (f) { if (!by.has(f.properties.c)) by.set(f.properties.c, []); by.get(f.properties.c).push(f.geometry); });
        return by;
      });
    return shapesP;
  }

  // after you change your picture, its URL stays the same: a new query makes the browser fetch the new one
  var bust = "";
  function withAbsolutePictures(u) {
    if (!u) return u;
    var c = Object.assign({}, u), me = window.BroBro && BroBro.cachedUser();
    if (c.avatar) c.avatar = abs(c.avatar);
    if (c.avatar && bust && me && me.id === c.id) c.avatar += (c.avatar.indexOf("?") === -1 ? "?" : "&") + bust;
    return c;
  }

  // ---- Soilguessr's numbers, from BroBro too (p.soil, once BroBro stores Soilguessr games) ----
  function soilSection(p, isMe) {
    var sg = p.soil;
    var waiting = 0; // games are stored by BroBro's server now, nothing waits in the browser
    if (!sg && !waiting) return "";
    var facts = sg ? '<div class="pw-box pw-facts">'
      + '<div><b>' + fmt(sg.games || 0) + '</b><span>soil ' + (sg.games === 1 ? "game" : "games") + '</span></div>'
      + '<div><b>' + fmt(sg.best || 0) + '</b><span>best soil game, of 25,000</span></div>'
      + '<div><b>' + fmt(sg.soilPerRound || 0) + '</b><span>soil points per round, of 2,500</span></div>'
      + '<div><b>' + fmt(sg.exact || 0) + " / " + fmt(sg.rounds || 0) + '</b><span>textures named exactly</span></div></div>'
      + (sg.bestTextures && sg.bestTextures.length ? '<p class="muted">Soils ' + (isMe ? "you read" : "they read") + " best: " + sg.bestTextures.slice(0, 3).map(function (t) { return esc(t.texture) + " (" + fmt(t.avg) + ")"; }).join(", ") + "</p>" : "")
      : "";
    var note = waiting ? '<p class="muted small-note">' + plural(waiting, "Soilguessr game") + " waiting to be saved on BroBro.</p>" : "";
    return '<section class="pw-made soil-made"><h3>Soilguessr</h3>' + facts + note + "</section>";
  }

  function render(p) {
    current = p;
    var me = window.BroBro && BroBro.cachedUser();
    var isMe = !!(me && me.id === p.id) || p.relation === "me";
    profilePage.render(withAbsolutePictures(p), withAbsolutePictures(people.get(p.id) || p)); // BroBro's numbers, as BroBro has them
    body.insertAdjacentHTML("beforeend", soilSection(p, isMe));
    document.title = p.username + " · Soilguessr";
  }

  function load() {
    var other = window.SoilRoute && SoilRoute.playerId();
    var me = window.BroBro && BroBro.cachedUser();
    var id = other || (me && me.id);
    if (!id || !(window.BroBro && BroBro.hasToken())) { say('Profiles live on BroBro. <a href="' + BROBRO + '/" target="_blank" rel="noopener">Open BroBro →</a>'); return; }
    say("Loading…");
    Promise.all([
      SoilToolbar.api("/api/players/" + encodeURIComponent(id)),
      SoilToolbar.api("/api/users").catch(function () { return []; }),
      SoilToolbar.api("/api/maps").catch(function () { return []; })
    ]).then(function (r) {
      (r[1] || []).forEach(function (u) { people.set(u.id, withAbsolutePictures(u)); });
      maps = Array.isArray(r[2]) ? r[2] : [];
      render(r[0]);
    }).catch(function () {
      say("Profiles live on BroBro."
        + (other ? ' <a href="' + BROBRO + "/#player/" + encodeURIComponent(other) + '" target="_blank" rel="noopener">See it on BroBro →</a>' : ""));
    });
  }

  // ---- buttons on the page, as brobro handles them ----
  body.addEventListener("click", function (e) {
    if (profilePage && profilePage.click(e)) return;
    // your own profile: change your BroBro picture here (BroBro takes it with the Soilguessr login), then redraw
    if (e.target.closest("#ppAvatar")) {
      if (window.SoilToolbar && SoilToolbar.changePicture) SoilToolbar.changePicture(function () { bust = "v=" + Date.now(); setTimeout(load, 300); });
      return;
    }
    // making and editing maps happens on BroBro itself
    var made = e.target.closest('a[href^="#map-new"],a[href^="#map-edit/"],a[href^="#quiz-edit/"]');
    if (made) { e.preventDefault(); window.open(BROBRO + "/" + made.getAttribute("href"), "_blank", "noopener"); return; }
    var link = e.target.closest("[data-player]");
    if (link) { SoilRoute.player(link.getAttribute("data-player")); return; }
    var emit = function (ev, data) { return SoilToolbar.emit(ev, data).catch(function (x) { alertLine(x.message === "not_connected" ? "That needs the live BroBro connection." : x.message); }); };
    var join = e.target.closest("[data-pp-join]"); if (join) { emit("party:join", { partyId: join.dataset.ppJoin }); return; }
    var play = e.target.closest("[data-pp-play]"); if (play) { emit("party:create", { mapId: "quiz:" + play.dataset.ppPlay }); return; }
    var map = e.target.closest("[data-pp-map]"); if (map) { emit("party:create", { mapId: map.dataset.ppMap }); return; }
    if (e.target.closest("[data-pp-chat],[data-pp-ask]")) { window.open(BROBRO + "/#player/" + encodeURIComponent(current.id), "_blank", "noopener"); return; }
    var fr = e.target.closest("[data-pp-friend]");
    if (fr && current) { fr.disabled = true; emit("friend:" + fr.dataset.ppFriend, { userId: current.id }).then(function () { setTimeout(load, 150); }); }
  });
  // A picture BroBro won't serve without its cookie: brobro's letter avatar instead, or no map picture.
  body.addEventListener("error", function (e) {
    var img = e.target;
    if (!img || img.tagName !== "IMG") return;
    if (img.classList.contains("avatar")) {
      var name = img.alt || (img.closest("[data-player]") && img.closest("[data-player]").textContent) || "?";
      var tmp = document.createElement("span"); tmp.innerHTML = avatarHtml({ username: name }, parseInt(img.style.width, 10) || 28);
      img.replaceWith(tmp.firstChild);
    } else img.style.visibility = "hidden";
  }, true);
  body.addEventListener("keydown", function (e) { var l = e.target.closest && e.target.closest("[data-player]"); if (l && e.key === "Enter") SoilRoute.player(l.getAttribute("data-player")); });
  function alertLine(text) { var p = body.querySelector(".pp-note") || body.insertBefore(Object.assign(document.createElement("p"), { className: "muted pp-note" }), body.firstChild); p.textContent = text; }

  // ---- brobro's profile script, live ----
  var s = document.createElement("script");
  s.src = BROBRO + "/js/profile.js";
  s.onload = function () {
    if (!window.createProfile) { say("Couldn't load BroBro's profile page."); return; }
    profilePage = window.createProfile({ $: $, esc: esc, fmt: fmt, plural: plural, avatarHtml: avatarHtml, playerLinkHtml: playerLinkHtml, userLite: userLite,
      modeArtHtml: modeArtHtml, quizImageUrl: quizImageUrl, worldShapes: worldShapes,
      canEditQuiz: function () { return false; }, canEditMap: function () { return false; },
      maps: function () { return maps; }, isCountryMap: isCountryMap, shortName: shortName,
      mapPic: function (id) { var m = maps.find(function (x) { return x.id === id; }); return m ? abs(m.image) : null; },
      joinable: function () { return null; } });
    load();
  };
  s.onerror = function () { say("Couldn't reach BroBro."); };
  document.head.appendChild(s);
})();
