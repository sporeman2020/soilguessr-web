// Wikipedia Duels: everything that talks to Wikipedia (the free public API, no key; origin=* lets a browser read it).
// window.WikiRace: pair() picks a start and an end page, article(title) loads a page to read, thumbs(titles) gets
// the little pictures for the route previews, route(from, to) finds a short chain of links between two pages.
window.WikiRace = window.WikiRace || (function () {
  "use strict";
  var API = "https://en.wikipedia.org/w/api.php";
  // start pages: specific, but each with plenty of links out
  var STARTS = ["Platypus", "Rubik's Cube", "Lighthouse of Alexandria", "Sourdough", "Tardigrade", "Bagpipes", "Origami", "Velcro", "Stonehenge", "Coffee",
    "Penicillin", "Haiku", "Chess", "Tsunami", "Saffron", "Venus flytrap", "Hot air balloon", "Morse code", "Komodo dragon", "Terracotta Army",
    "Kimchi", "Banjo", "Aurora", "Sundial", "Lego", "Monopoly (game)", "Pizza", "Giant panda", "Glacier", "Typewriter",
    "Avocado", "Samurai", "Phonograph record", "Honey bee", "Coral reef", "Easter Island", "Sushi", "Trampoline", "Narwhal", "Fortune cookie",
    "Sahara", "Volcano", "Tea", "Bicycle", "Paper", "Lightning", "Octopus", "Chocolate", "Cactus", "Marathon"];
  // end pages: well known, so there's always a way in
  var ENDS = ["Albert Einstein", "World War II", "Roman Empire", "Moon", "Japan", "Leonardo da Vinci", "Mount Everest", "Amazon River", "William Shakespeare", "Ancient Egypt",
    "Isaac Newton", "Napoleon", "The Beatles", "Olympic Games", "Mars", "Australia", "Charles Darwin", "Great Wall of China", "Internet", "Dinosaur",
    "Brazil", "Electricity", "Football", "Christopher Columbus", "Pacific Ocean", "Renaissance", "Antarctica", "Wolfgang Amadeus Mozart", "DNA", "Titanic",
    "India", "Black hole", "Cleopatra", "Vikings", "Sun", "Mexico", "Abraham Lincoln", "Pyramid", "Iceland", "Photosynthesis"];
  var NS = /^(file|image|category|help|wikipedia|wp|template|special|portal|talk|user|module|draft|mediawiki|book|timedtext|education program|gadget|topic|media)( talk)?:/i;

  function q(params) {
    var u = API + "?format=json&formatversion=2&origin=*";
    for (var k in params) u += "&" + k + "=" + encodeURIComponent(params[k]);
    return fetch(u).then(function (r) { if (!r.ok) throw new Error("Wikipedia said " + r.status); return r.json(); });
  }
  function norm(t) { return String(t || "").replace(/_/g, " ").trim().toLowerCase(); }
  function same(a, b) { return norm(a) === norm(b); }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  // a fresh pair (not one used this game)
  function pair(used) {
    used = used || {};
    for (var i = 0; i < 200; i++) {
      var s = pick(STARTS), e = pick(ENDS);
      if (!used[s] && !used[e]) return { start: s, target: e };
    }
    return { start: pick(STARTS), target: pick(ENDS) };
  }
  // a page to read: its real title (after redirects) and its HTML
  function article(title) {
    return q({ action: "parse", page: title, prop: "text|displaytitle", redirects: 1, disableeditsection: 1, disabletoc: 1, disablelimitreport: 1 }).then(function (d) {
      if (!d.parse) throw new Error((d.error && d.error.info) || "That page doesn't exist.");
      return { title: d.parse.title, html: d.parse.text };
    });
  }
  // which wiki article a link goes to, or null for anything else (files, categories, red links, other sites)
  function linkTitle(a) {
    var h = a.getAttribute("href") || "";
    if (a.classList.contains("new") || !/^\/wiki\//.test(h)) return null;
    var t = h.slice(6).split("#")[0];
    try { t = decodeURIComponent(t); } catch (e) {}
    t = t.replace(/_/g, " ");
    return !t || NS.test(t) ? null : t;
  }
  // the little picture (and short text) for each page, 50 at a time
  var thumbCache = {};
  function thumbs(titles) {
    var need = titles.filter(function (t) { return t && !(norm(t) in thumbCache); }), jobs = [];
    for (var i = 0; i < need.length; i += 50) (function (part) {
      jobs.push(q({ action: "query", prop: "pageimages|description", piprop: "thumbnail", pithumbsize: 240, pilimit: 50, redirects: 1, titles: part.join("|") }).then(function (d) {
        var back = {};
        ((d.query && d.query.redirects) || []).concat((d.query && d.query.normalized) || []).forEach(function (r) { back[norm(r.to)] = (back[norm(r.to)] || []).concat(norm(r.from)); });
        ((d.query && d.query.pages) || []).forEach(function (p) {
          var v = { title: p.title, img: p.thumbnail ? p.thumbnail.source : null, desc: p.description || "" };
          thumbCache[norm(p.title)] = v; (back[norm(p.title)] || []).forEach(function (f) { thumbCache[f] = v; });
        });
        part.forEach(function (t) { if (!(norm(t) in thumbCache)) thumbCache[norm(t)] = { title: t, img: null, desc: "" }; });
      }).catch(function () {}));
    })(need.slice(i, i + 50));
    return Promise.all(jobs).then(function () { var o = {}; titles.forEach(function (t) { o[t] = thumbCache[norm(t)] || { title: t, img: null, desc: "" }; }); return o; });
  }

  // ---- the shortest route (up to 3 links; further is "4 or more") ----
  // links out of a page, redirects followed (up to `cap`)
  function outLinks(title, cap) {
    var out = [], cont = {};
    function step(n) {
      var p = { action: "query", generator: "links", titles: title, gplnamespace: 0, gpllimit: "max", redirects: 1 };
      for (var k in cont) p[k] = cont[k];
      return q(p).then(function (d) {
        ((d.query && d.query.pages) || []).forEach(function (pg) { if (!pg.missing) out.push(pg.title); });
        if (d["continue"] && out.length < cap && n < 8) { cont = d["continue"]; return step(n + 1); }
        return out;
      });
    }
    return step(0);
  }
  // pages that link to a page, also through its redirects (up to `cap`)
  var inCache = {};
  function inLinks(title, cap) {
    if (inCache[norm(title)]) return inCache[norm(title)];
    var out = [], cont = {};
    function step(n) {
      var p = { action: "query", list: "backlinks", bltitle: title, blnamespace: 0, bllimit: "max", blredirect: 1 };
      for (var k in cont) p[k] = cont[k];
      return q(p).then(function (d) {
        ((d.query && d.query.backlinks) || []).forEach(function (b) {
          if (!b.redirect) out.push(b.title);
          (b.redirlinks || []).forEach(function (r) { out.push(r.title); });
        });
        if (d["continue"] && out.length < cap && n < 8) { cont = d["continue"]; return step(n + 1); }
        return out;
      });
    }
    return (inCache[norm(title)] = step(0).catch(function (e) { delete inCache[norm(title)]; throw e; }));
  }
  // which of `froms` link to which of `tos` (50 x 50 a request): the first [from, to] found, or null
  function anyLink(froms, tos, budget) {
    var jobs = [];
    for (var i = 0; i < froms.length; i += 50) for (var j = 0; j < tos.length; j += 50) jobs.push([froms.slice(i, i + 50), tos.slice(j, j + 50)]);
    jobs = jobs.slice(0, budget);
    var found = null, at = 0;
    function worker() {
      if (found || at >= jobs.length) return Promise.resolve();
      var job = jobs[at++];
      return q({ action: "query", prop: "links", titles: job[0].join("|"), pltitles: job[1].join("|"), pllimit: "max", plnamespace: 0 }).then(function (d) {
        ((d.query && d.query.pages) || []).some(function (pg) { if (pg.links && pg.links.length) { found = [pg.title, pg.links[0].title]; return true; } return false; });
      }, function () {}).then(worker);
    }
    var w = []; for (var k = 0; k < 4; k++) w.push(worker());
    return Promise.all(w).then(function () { return found; });
  }
  // the route from one page to another: [from, ..., to], or null when it's 4 or more links (or Wikipedia didn't answer)
  function route(from, to) {
    if (same(from, to)) return Promise.resolve([to]);
    return outLinks(from, 1500).then(function (F) {
      if (F.some(function (t) { return same(t, to); })) return [from, to];
      return inLinks(to, 3000).then(function (B) {
        var bset = {}; B.forEach(function (t) { bset[norm(t)] = t; });
        for (var i = 0; i < F.length; i++) if (bset[norm(F[i])]) return [from, F[i], to];
        // three links: a page out of `from` that links to a page into `to`
        return anyLink(F.slice(0, 400), B.slice(0, 600), 60).then(function (hit) { return hit ? [from, hit[0], hit[1], to] : null; });
      });
    }).catch(function () { return null; });
  }

  // what a player typed, as a real article title: the exact page (redirects followed), else Wikipedia's best match.
  // Disambiguation pages are refused (they're lists of other pages)
  function exact(t) {
    return q({ action: "query", titles: t, redirects: 1, prop: "pageprops", ppprop: "disambiguation" }).then(function (d) {
      var p = d.query && d.query.pages && d.query.pages[0];
      if (!p || p.missing || p.invalid || p.ns !== 0) return null;
      if (p.pageprops && "disambiguation" in p.pageprops) throw new Error('"' + p.title + '" is a disambiguation page. Pick one of the pages it lists.');
      return p.title;
    });
  }
  function suggest(text, n) {
    text = String(text || "").trim();
    if (!text) return Promise.resolve([]);
    return q({ action: "opensearch", search: text, limit: n || 8, namespace: 0, redirects: "resolve" }).then(function (o) { return (o && o[1]) || []; }, function () { return []; });
  }
  function resolve(text) {
    text = String(text || "").trim();
    if (!text) return Promise.resolve(null);
    return exact(text).then(function (t) {
      if (t) return t;
      return suggest(text, 1).then(function (s) {
        if (!s.length) throw new Error('Wikipedia has no page called "' + text + '".');
        return exact(s[0]).then(function (t2) { if (!t2) throw new Error('Wikipedia has no page called "' + text + '".'); return t2; });
      });
    });
  }

  return { resolve: resolve, suggest: suggest, pair: pair, article: article, linkTitle: linkTitle, thumbs: thumbs, route: route, same: same, norm: norm };
})();
