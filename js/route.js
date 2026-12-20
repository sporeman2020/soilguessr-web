// Keeps file names out of the address bar, the way brobro.druvce.pro does: the site always sits at "/"
// (the login page, or the main page once logged in with BroBro), and other pages show as "/#profile" or "/#soil".
// Each page is fetched and written into the document in place, so the URL never names a .html file.
// Load first in every page's <head>:  <script src="js/route.js"></script>
// Dark mode unless you've picked light (the toolbar's sun/moon button saves the choice). Set here, before the
// page paints, on the pages that don't set it themselves.
(function () {
  var t = null; try { t = localStorage.getItem("soilguessr-theme"); } catch (e) {}
  if (!document.documentElement.getAttribute("data-theme")) document.documentElement.setAttribute("data-theme", t || "dark");
})();
(function () {
  var PAGES = { login: "login.html", landing: "landing.html", profile: "profile.html", soil: "soil.html", game: "game.html", satsoil: "game.html", sentinel: "sentinel.html", voicememo: "voicememo.html", wikirace: "wikirace.html", bb: "bb.html" };
  var ARGS = "soilguessr-route-args";
  var FILE = /^(?:\.?\/)?(login|landing|profile|soil|game|satsoil|sentinel|voicememo|wikirace|index)\.html(\?[^#]*)?(#.*)?$/;

  var fromBroBro = function () { return /[?&](code|error)=/.test(location.search); }; // the login coming back from BroBro
  // Every page needs a BroBro login on soilguessr.com (BroBro's login only works there, so a local copy skips it)
  var live = /^(www\.)?soilguessr\.com$/.test(location.hostname);
  var loggedIn = function () { try { return !!localStorage.getItem("soilguessr-token"); } catch (e) { return false; } };
  var mustLogIn = function () { return live && !loggedIn(); };

  // which page "/" + this hash means: the login page until you're logged in
  function pick() {
    var h = location.hash.replace(/^#/, "");
    if (fromBroBro() || h === "admin" || mustLogIn()) return "login";
    if (h === "profile" || h === "soil" || h === "game" || h === "satsoil" || h === "sentinel" || h === "voicememo" || h === "wikirace" || /^bb\//.test(h) || /^player\/[A-Za-z0-9_-]{1,64}$/.test(h)) return h.indexOf("player/") === 0 ? (window.SOILGUESSR_BB ? "bb" : "profile") : h.indexOf("bb/") === 0 ? "bb" : h;
    return "landing";
  }
  // what the address bar shows for a page
  function urlFor(name) { return "/" + (name === "profile" || name === "soil" || name === "game" || name === "satsoil" || name === "sentinel" || name === "voicememo" || name === "wikirace" ? "#" + name : ""); }

  function stopTimers() { // the last page's timers and animation loops, which writing a new document doesn't clear
    var id = setTimeout(function () {}, 0);
    for (var i = id; i > 0 && i > id - 5000; i--) { clearTimeout(i); clearInterval(i); }
    if (window.requestAnimationFrame) {
      var f = requestAnimationFrame(function () {});
      for (var j = f; j > 0 && j > f - 5000; j--) cancelAnimationFrame(j);
    }
  }

  // Two quick navigations (a double click, back then forward) put two fetches in flight, and the slower one used
  // to write its page over the newer one. Each load takes a ticket; only the latest ticket may write the document.
  // The counter lives on window, which survives document.open(), so the next page's copy of this script shares it.
  function load(name) {
    var file = PAGES[name] || PAGES.login;
    var ticket = window.__soilRouteNav = (window.__soilRouteNav || 0) + 1;
    var latest = function () { return ticket === window.__soilRouteNav; };
    return fetch(file, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.text();
    }).then(function (html) {
      if (!latest()) return; // a newer navigation has started: let it write
      stopTimers();
      window.__soilRoute = name;
      document.open();
      document.write(html);
      document.close();
    }).catch(function () { if (latest()) location.href = "/" + file; }); // last resort: the page itself
  }

  // Go to a page. opts.args: query string for the page ("q=…"), opts.replace: no new history entry.
  function go(name, opts) {
    opts = opts || {};
    if (name !== "login" && mustLogIn()) { name = "login"; opts = { replace: true }; } // logged out: only the login page
    if (opts.hash) { // e.g. "player/<id>": a profile anyone can open, like brobro's #player/<id>
      var u = "/#" + opts.hash;
      if (opts.replace) history.replaceState(null, "", u); else history.pushState(null, "", u);
      return load(name);
    }
    try { if (opts.args) sessionStorage.setItem(ARGS, opts.args); else sessionStorage.removeItem(ARGS); } catch (e) {}
    var url = urlFor(name);
    if (opts.replace) history.replaceState(null, "", url); else history.pushState(null, "", url);
    return load(name);
  }
  // The page's own arguments (what used to be ?q=… in its address), read once.
  function args() {
    var a = null;
    try { a = sessionStorage.getItem(ARGS); sessionStorage.removeItem(ARGS); } catch (e) {}
    return new URLSearchParams(a || "");
  }

  // any BroBro page, framed whole (bb.html): SoilRoute.brobro("maps"), ("games"), ("player/<id>")…
  window.SoilRoute = {
    brobro: function (r) { return go("bb", { hash: "bb/" + r }); },
    go: go, args: args, current: function () { return window.__soilRoute || null; },
    player: function (id) { return go("profile", { hash: "player/" + encodeURIComponent(id) }); },
    playerId: function () { var m = location.hash.match(/^#player\/([A-Za-z0-9_-]{1,64})$/); return m ? m[1] : null; }
  };

  // ---- this run: the shell at "/" (index.html, no data-soil-page), or a page ----
  var m = location.pathname.match(/\/(login|landing|profile|soil|game|sentinel|voicememo|wikirace|index)\.html$/);
  var keepQuery = fromBroBro() ? location.search : "";
  if (m && location.search && !fromBroBro()) { try { sessionStorage.setItem(ARGS, location.search.slice(1)); } catch (e) {} }
  if (!document.documentElement.hasAttribute("data-soil-page")) {
    var want = pick();
    var deep = want !== "login" && /^#(bb\/|player\/)/.test(location.hash); // keep /#bb/… and /#player/… as they are
    history.replaceState(null, "", (deep ? "/" + location.hash : urlFor(want)) + keepQuery);
    load(want);
    return;
  }
  if (m && m[1] !== "login" && mustLogIn()) { location.replace("/"); return; } // e.g. /profile.html while logged out
  if (m) { // a page file opened directly, e.g. /profile.html: same page, clean address
    history.replaceState(null, "", urlFor(m[1]) + keepQuery);
    window.__soilRoute = m[1];
  }

  // ---- links, forms and back/forward on the page that's showing ----
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a || a.target === "_blank") return;
    var f = a.getAttribute("href").match(FILE);
    if (!f) return;
    e.preventDefault();
    go(f[1] === "index" ? "landing" : f[1], { args: f[2] ? f[2].slice(1) : "" });
  });
  document.addEventListener("submit", function (e) {
    var form = e.target, act = form.getAttribute && form.getAttribute("action");
    var f = act && act.match(FILE);
    if (!f || (form.method || "get").toLowerCase() !== "get") return;
    e.preventDefault();
    go(f[1], { args: new URLSearchParams(new FormData(form)).toString() });
  });
  window.addEventListener("popstate", function () { load(pick()); });
})();
