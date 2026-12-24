// BroBro's home on Soilguessr: the daily tiles, the map grid (Country Maps, Quizzes, Player Maps),
// Past games and Leaderboards, all from brobro.druvce.pro's own API with the Soilguessr login token
// (SoilToolbar.api), drawn like brobro's home page. Picking a map starts the selected game on brobro.
(function () {
  var BROBRO = "https://brobro.druvce.pro";
  var $ = function (id) { return document.getElementById(id); };
  var FLAG_OF = {"albania":"al","american-samoa":"as","andorra":"ad","argentina":"ar","australia":"au","austria":"at","bangladesh":"bd","belgium":"be","belize":"bz","bermuda":"bm","bhutan":"bt","bolivia":"bo","bosnia-and-herzegovina":"ba","botswana":"bw","brazil":"br","brunei":"bn","bulgaria":"bg","cambodia":"kh","canada":"ca","chile":"cl","colombia":"co","costa-rica":"cr","croatia":"hr","curacao":"cw","cyprus":"cy","czechia":"cz","denmark":"dk","dominican-republic":"do","ecuador":"ec","estonia":"ee","eswatini":"sz","faroe-islands":"fo","finland":"fi","france":"fr","germany":"de","ghana":"gh","gibraltar":"gi","greece":"gr","greenland":"gl","guam":"gu","guatemala":"gt","hong-kong":"hk","hungary":"hu","iceland":"is","india":"in","indonesia":"id","ireland":"ie","isle-of-man":"im","israel":"il","italy":"it","japan":"jp","jersey":"je","jordan":"jo","kazakhstan":"kz","kenya":"ke","kosovo":"xk","kyrgyzstan":"kg","laos":"la","latvia":"lv","lebanon":"lb","lesotho":"ls","liechtenstein":"li","lithuania":"lt","luxembourg":"lu","macau":"mo","malaysia":"my","malta":"mt","mexico":"mx","monaco":"mc","mongolia":"mn","montenegro":"me","namibia":"na","nepal":"np","netherlands":"nl","new-zealand":"nz","nigeria":"ng","north-macedonia":"mk","northern-mariana-islands":"mp","norway":"no","oman":"om","palestine":"ps","panama":"pa","paraguay":"py","peru":"pe","philippines":"ph","poland":"pl","portugal":"pt","puerto-rico":"pr","qatar":"qa","reunion":"re","romania":"ro","russia":"ru","rwanda":"rw","san-marino":"sm","sao-tome-and-principe":"st","senegal":"sn","serbia":"rs","singapore":"sg","slovakia":"sk","slovenia":"si","south-africa":"za","south-korea":"kr","spain":"es","sri-lanka":"lk","sweden":"se","switzerland":"ch","taiwan":"tw","thailand":"th","tunisia":"tn","turkey":"tr","uganda":"ug","ukraine":"ua","united-arab-emirates":"ae","united-kingdom":"gb","united-states":"us","uruguay":"uy","us-virgin-islands":"vi","vietnam":"vn","georgia":"ge","alaska":"us","hawaii":"us","canary-islands":"es","egypt":"eg","pakistan":"pk","tanzania":"tz","madagascar":"mg","mali":"ml","belarus":"by","vanuatu":"vu","christmas-island":"cx","cocos-keeling-islands":"cc","falkland-islands":"fk","south-georgia":"gs","pitcairn-islands":"pn","midway-and-hawaiian-atolls":"us","chagos-islands":"io","martinique":"mq","saint-pierre-and-miquelon":"pm","antarctica":"aq","fernando-de-noronha":"br","galapagos":"ec","cocos-island":"cr","gorgona":"co","sable-island":"ca","svalbard":"sj","ogasawara":"jp","lakshadweep":"in","andaman-and-nicobar":"in","san-andres-and-providencia":"co"};
  var CONTINENT_OF = {};
  var CONT_LIST = {
      Europe: 'ALB AND AUT BEL BGR BIH BLR CHE CYP CZE DEU DNK ESP EST FIN FRA FRO GBR GGY GIB GRC HRV HUN IMN IRL ISL ITA JEY KOS LIE LTU LUX LVA MCO MDA MKD MLT MNE NLD NOR POL PRT ROU RUS SMR SRB SVK SVN SWE UKR VAT ALA SJM',
      Asia: 'ARE BGD BHR BTN CHN GEO HKG IDN IND IRN IRQ ISR JOR JPN KAZ KGZ KHM KOR KWT LAO LBN LKA MAC MDV MMR MNG MYS NPL OMN PAK PHL PSE PSX QAT SAU SGP SYR THA TJK TKM TLS TUR TWN UZB VNM YEM ARM AZE AFG BRN CXR CCK IOT',
      Africa: 'AGO BEN BFA BWA CIV CMR COD COG CPV DZA EGY ETH GHA GIN KEN LSO MAR MDG MLI MOZ MRT MUS MWI NAM NER NGA REU RWA SEN SLE SOM STP SWZ TCD TGO TUN TZA UGA ZAF ZMB ZWE',
      'North America': 'ABW BHS BLZ BMU BRB CAN CRI CUB CUW DMA DOM GRD GRL GTM HND HTI JAM KNA LCA MEX MTQ NIC PAN PRI SLV SPM TTO USA VCT VGB VIR GLP CYM TCA',
      'South America': 'ARG BOL BRA CHL COL ECU FLK GUF GUY PER PRY SUR URY VEN SGS',
      Oceania: 'ASM AUS COK FJI FSM GUM KIR MHL MNP NCL NRU NZL PLW PNG PYF SLB TON TUV VUT WSM UMI PCN',
    };
  Object.keys(CONT_LIST).forEach(function (c) { CONT_LIST[c].split(" ").forEach(function (code) { CONTINENT_OF[code] = c; }); });
  var CONTINENTS = ["Europe", "Asia", "Africa", "North America", "South America", "Oceania"];
  var QUIZ_KINDS = [["", "All"], ["list", "List"], ["choice", "Choice"], ["text", "Type it"], ["pin", "Pin"], ["picture", "Pictures"], ["mixed", "Mixed"]];
  var MODES = { move: "Moving", nomove: "No move", nmpz: "NMPZ", classic: "Classic", duel: "Duels", vs: "Duels" };

  var data = { maps: [], quizzes: [], home: null, people: {} };
  var filter = { cont: "", sort: "name", qtype: "" };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fmt(n) { return Number(n || 0).toLocaleString(); }
  function plural(n, w) { return fmt(n) + " " + w + (n === 1 ? "" : "s"); }
  function shortNum(n) { return n >= 10000 ? Math.round(n / 1000) + "k" : fmt(n); }
  function asset(u) { return !u ? null : /^https:\/\//.test(u) ? u : /^\/[^\/]/.test(u) ? BROBRO + u : null; }
  var isCountryMap = function (m) { return /-pinpointable$/.test(m.id); };
  var flagOf = function (m) { return FLAG_OF[m.id.replace(/-pinpointable$/, "")] || null; };
  var hue = function (s) { return Array.prototype.reduce.call(s, function (h, c) { return (h * 31 + c.charCodeAt(0)) % 360; }, 7); };
  var quizKind = function (q) { return q.types && q.types.length > 1 ? "mixed" : (q.types && q.types[0]) || "mixed"; };
  function statsOf(id) { return (data.home && data.home.mapStats && data.home.mapStats[id]) || { games: 0, records: {}, myBest: {} }; }
  function modeName(m) { return MODES[m] || (m ? m.charAt(0).toUpperCase() + m.slice(1) : ""); }

  // ---------- the map grid ----------
  function picture(m, quiz) {
    var raw = quiz ? m.cover && (/^https:/i.test(m.cover) ? m.cover : "/quiz-files/" + m.cover) : m.image;
    var src = asset(raw);
    if (src) {
      var i = el("img", "pic"); i.src = src; i.alt = ""; i.loading = "lazy"; i.decoding = "async";
      i.onerror = function () { i.replaceWith(fallback()); };
      return i;
    }
    return fallback();
    function fallback() {
      var p = el("span", quiz ? "pic quiz-pic" : "pic", quiz ? "?" : "");
      if (!quiz) p.style.background = "linear-gradient(120deg,hsl(" + hue(m.id) + " 65% 48%),hsl(" + ((hue(m.id) + 40) % 360) + " 70% 58%))";
      return p;
    }
  }
  function mapCard(m) {
    var st = statsOf(m.id);
    var best = Object.keys(st.records || {}).map(function (k) { return [k, st.records[k]]; }).filter(function (x) { return x[1]; })
      .sort(function (a, b) { return b[1].points - a[1].points; })[0];
    var slot = el("div", "card-slot");
    slot.dataset.cont = isCountryMap(m) ? (CONTINENT_OF[m.country] || "Other") : "";
    slot.dataset.mine = Object.keys(st.myBest || {}).length ? "1" : "";
    slot.dataset.games = st.games; slot.dataset.name = m.name;
    var b = el("button", "map-card"); b.type = "button"; b.dataset.map = m.id;
    b.title = m.description || m.name;
    b.appendChild(picture(m));
    var f = isCountryMap(m) && flagOf(m);
    if (f) { var fl = el("img", "card-flag"); fl.src = BROBRO + "/img/flags/" + f + ".svg"; fl.alt = ""; fl.loading = "lazy"; b.appendChild(fl); }
    var main = el("span", "card-main");
    main.appendChild(el("span", "title", m.name.replace(/\s*-\s*Pinpointable$|\s+Pinpointable$/i, "")));
    var meta = el("span", "card-meta");
    meta.appendChild(el("span", "", shortNum(m.locationCount) + " spots"));
    var maker = m.createdBy && data.people[m.createdBy];
    meta.appendChild(el("span", "", maker ? "by " + maker.username : st.games ? plural(st.games, "game") : "New"));
    main.appendChild(meta);
    if (best) { var r = el("span", "card-record", "\u{1F3C6} " + fmt(best[1].points)); r.title = "Record: " + fmt(best[1].points) + " by " + best[1].username + " (" + modeName(best[0]) + ")"; main.appendChild(r); }
    b.appendChild(main); slot.appendChild(b);
    return slot;
  }
  function quizCard(q) {
    var st = statsOf("quiz:" + q.id);
    var slot = el("div", "card-slot"); slot.dataset.games = st.games; slot.dataset.name = q.name; slot.dataset.qtype = quizKind(q);
    var b = el("button", "map-card quiz-card"); b.type = "button"; b.dataset.quiz = q.id; b.title = q.description || q.name;
    b.appendChild(picture(q, true));
    b.appendChild(el("span", "kind-tag", "Quiz"));
    var main = el("span", "card-main"); main.appendChild(el("span", "title", q.name));
    var meta = el("span", "card-meta");
    meta.appendChild(el("span", "", (q.types || []).length > 1 ? "Mixed" : ({ choice: "Multiple choice", text: "Type the answer", pin: "Pin on the map", picture: "Pictures", list: "Name them all" }[quizKind(q)] || "Quiz")));
    if (q.questionCount > 1) meta.appendChild(el("span", "", plural(q.questionCount, "question")));
    if (st.games) meta.appendChild(el("span", "", plural(st.games, "game")));
    main.appendChild(meta); b.appendChild(main); slot.appendChild(b);
    return slot;
  }
  function group(key, title, note, cards, tools) {
    var sec = el("section", "grid-group gg-" + key);
    var head = el("header", "gg-head");
    head.appendChild(el("h3", "", title)); head.appendChild(el("span", "gg-count", String(cards.length))); head.appendChild(el("span", "gg-note", note));
    sec.appendChild(head);
    if (tools) sec.appendChild(tools);
    var grid = el("div", "map-grid"); cards.forEach(function (c) { grid.appendChild(c); }); sec.appendChild(grid);
    if (!cards.length) sec.appendChild(el("p", "muted", key === "custom" ? "Nobody has made a map yet." : "None yet."));
    return sec;
  }
  // the map lists share one box: a tab for each, World selected and open on every visit. Clicking the open tab folds
  // its list away but keeps it selected; there's always one selected (it stays as it is while the grid redraws)
  var browse = { open: true, tab: "world" }, pickHead = null;
  function browseBox(tabs) {
    var sec = el("section", "grid-group gg-browse");
    var head = el("header", "gg-head gg-tabs"), bar = el("div", "gg-tabbar"), panels = [];
    bar.setAttribute("role", "tablist");
    function sync() {
      sec.dataset.gtab = browse.tab; sec.dataset.open = browse.open ? "1" : "0";
      panels.forEach(function (p) { p.hidden = p.dataset.gtab !== browse.tab; });
      bar.querySelectorAll(".gg-tab").forEach(function (b) { var on = b.dataset.gtab === browse.tab; b.setAttribute("aria-selected", String(on)); b.setAttribute("aria-expanded", String(on && browse.open)); b.classList.toggle("on", on); });
    }
    tabs.forEach(function (t) {
      var b = el("button", "gg-tab gg-tab-" + t[0]); b.type = "button"; b.dataset.gtab = t[0]; b.setAttribute("role", "tab");
      b.appendChild(el("span", "gg-tab-name", t[1])); b.appendChild(el("span", "gg-count", String(t[3].length)));
      b.addEventListener("click", function () {
        if (browse.tab === t[0]) browse.open = !browse.open; else { browse.tab = t[0]; browse.open = true; }
        sync();
      });
      bar.appendChild(b);
      var p = group(t[0], t[1], t[2], t[3], t[4]); p.className = "gg-panel gg-" + t[0]; p.dataset.gtab = t[0]; p.setAttribute("role", "tabpanel");
      panels.push(p);
    });
    // the page's "Pick a map" heading (its text follows the picked game) sits at the top of the box
    pickHead = pickHead || document.querySelector(".pick-head");
    if (pickHead) sec.appendChild(pickHead);
    head.appendChild(bar); sec.appendChild(head);
    panels.forEach(function (p) { sec.appendChild(p); });
    sync();
    return sec;
  }
  function chipRow(list, current, attr, onPick) {
    var row = el("div", "gg-tools"); row.setAttribute("role", "toolbar");
    list.forEach(function (x) {
      var b = el("button", "chip-btn" + (current === x[0] ? " on" : ""), x[1]); b.type = "button"; b.setAttribute("aria-pressed", String(current === x[0]));
      b.addEventListener("click", function () { onPick(x[0]); });
      row.appendChild(b);
    });
    return row;
  }
  function applyFilters(root) {
    root.querySelectorAll(".gg-country .card-slot").forEach(function (s) {
      var ok = !filter.cont || (filter.cont === "mine" ? s.dataset.mine === "1" : s.dataset.cont === filter.cont);
      s.hidden = !ok;
    });
    var cg = root.querySelector(".gg-country .map-grid");
    if (cg) Array.prototype.slice.call(cg.children).sort(function (a, b) {
      return filter.sort === "games" ? (b.dataset.games - a.dataset.games) || a.dataset.name.localeCompare(b.dataset.name) : a.dataset.name.localeCompare(b.dataset.name, undefined, { sensitivity: "base" });
    }).forEach(function (s) { cg.appendChild(s); });
    root.querySelectorAll(".gg-quiz .card-slot").forEach(function (s) { s.hidden = !!filter.qtype && s.dataset.qtype !== filter.qtype; });
  }
  function renderGrid() {
    var root = $("bb-grid"); if (!root) return;
    root.textContent = "";
    var byName = function (a, b) { return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }); };
    var country = data.maps.filter(isCountryMap).sort(byName);
    var have = {}; country.forEach(function (m) { have[CONTINENT_OF[m.country] || "Other"] = true; });
    var contChips = [["", "All"]].concat(CONTINENTS.filter(function (c) { return have[c]; }).map(function (c) { return [c, c]; })).concat([["mine", "Played by me"]]);
    var tools = chipRow(contChips, filter.cont, "cont", function (v) { filter.cont = v; renderGrid(); });
    var sort = el("select", "gg-sort"); sort.setAttribute("aria-label", "Sort country maps");
    [["name", "A–Z"], ["games", "Most played"]].forEach(function (o) { var op = el("option", "", o[1]); op.value = o[0]; if (filter.sort === o[0]) op.selected = true; sort.appendChild(op); });
    sort.addEventListener("change", function () { filter.sort = sort.value; applyFilters(root); });
    tools.appendChild(sort);
    // World Maps: every map with "world" in its name, from both lists (they stay in their own lists too),
    // the Entire world maps first; the first tab of the map box
    var world = data.maps.filter(function (m) { return /\bworld\b/i.test(m.name || ""); }).sort(function (a, b) {
      var ea = /^\s*entire\s+world\b/i.test(a.name), eb = /^\s*entire\s+world\b/i.test(b.name);
      return (eb - ea) || byName(a, b);
    });
    var players = data.maps.filter(function (m) { return !isCountryMap(m); }).sort(byName);
    root.appendChild(browseBox([
      ["world", "World Maps", "Maps that cover the world, from the country and player lists.", world.map(mapCard)],
      ["country", "Country Maps", "One for every country, made by BroBro.", country.map(mapCard), tools],
      ["custom", "Player Maps", "Made by players, for a place, a theme or a challenge.", players.map(mapCard)]
    ]));
    var qtools = chipRow(QUIZ_KINDS, filter.qtype, "qtype", function (v) { filter.qtype = v; renderGrid(); });
    root.appendChild(group("quiz", "Quizzes", "Name them all, pick the answer, or pin it on the map.", data.quizzes.slice().sort(byName).map(quizCard), qtools));
    applyFilters(root);
    root.querySelectorAll("[data-map],[data-quiz]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (window.BBGames) BBGames.pickMap(b.dataset.quiz ? "quiz:" + b.dataset.quiz : b.dataset.map, b.querySelector(".title").textContent, !!b.dataset.quiz);
      });
    });
  }

  // ---------- daily ----------
  function renderDaily(day) {
    var box = $("bb-daily"); if (!box || !day) return;
    box.textContent = ""; box.hidden = false;
    [["map", "Daily map"]].forEach(function (k) {
      var d = day[k[0]]; if (!d) return;
      var t = el("section", "daily-tile"), h = el("h4", "", k[1]), sub = el("p", "muted");
      t.appendChild(h);
      t.appendChild(el("p", "big", d.name));
      t.appendChild(sub);
      var acts = el("div", "daily-acts"), b = el("button", "small", ""); b.type = "button";
      acts.appendChild(b);
      // Soil mode turns the tile into the Soil Classic version of the map of the day (BroBro's daily spots stay
      // BroBro's); nothing starts until you press Start, the way BroBro's own daily tile works
      var mapId = k[0] === "map" && (d.mapId || (data.maps.filter(function (m) { return m.name === d.name; })[0] || {}).id);
      var soil = false, sb = null;
      function draw() {
        t.classList.toggle("soil", soil);
        h.textContent = soil ? k[1] + " · Soil Classic" : k[1];
        sub.textContent = soil ? plural(d.rounds || 5, "round") + " · place each spot's soil and pin where it is"
          : plural(d.rounds, "round") + " · " + plural(d.playersToday || 0, "player") + " today" + (d.played ? " · you played" : "");
        b.textContent = soil ? "Start" : d.played ? "See the board" : "Play";
        if (sb) { sb.setAttribute("aria-pressed", String(soil)); sb.title = soil ? "Back to BroBro's daily map" : "Switch to the Soil Classic version of " + d.name; }
      }
      b.addEventListener("click", function () {
        if (!window.BBGames) return;
        if (soil) BBGames.soilDaily(mapId, d.name); else BBGames.daily(k[0]);
      });
      if (mapId && window.BBGames && BBGames.soilDaily) {
        sb = el("button", "small soil-daily", "Soil mode"); sb.type = "button";
        sb.addEventListener("click", function () { soil = !soil; draw(); });
        acts.appendChild(sb);
      }
      draw();
      t.appendChild(acts);
      box.appendChild(t);
    });
  }

  // ---------- past games ----------
  var gamesState = { who: 0, before: null };
  function gameLine(g) {
    var li = el("li", "game-row");
    var when = new Date(g.endedAt || g.startedAt);
    var left = el("div");
    left.appendChild(el("b", "", g.mapName || g.mapId));
    left.appendChild(el("div", "muted", [g.kind === "streak" ? "Streaks" : g.kind === "quiz" ? "Quiz" : modeName(g.mode), plural(g.rounds || 0, "round"), when.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })].filter(Boolean).join(" · ")));
    li.appendChild(left);
    var who = el("div", "players");
    (g.players || []).slice().sort(function (a, b) { return (b.points || b.score || 0) - (a.points || a.score || 0); }).slice(0, 4).forEach(function (p) {
      var pid = p.id || p.userId, nm = p.username || (data.people[pid] || {}).username || "?";
      var span = el("span"); span.appendChild(pid ? playerLink(pid, nm) : document.createTextNode(nm)); span.appendChild(document.createTextNode(" " + fmt(p.points || p.score || 0)));
      who.appendChild(span);
    });
    li.appendChild(who);
    return li;
  }
  function loadGames(more) {
    var list = $("bb-games-list"); if (!list) return;
    var q = new URLSearchParams(); if (gamesState.who) q.set("mine", "1"); if (more && gamesState.before) q.set("before", gamesState.before);
    if (!more) list.textContent = "";
    SoilToolbar.api("/api/games?" + q.toString()).then(function (res) {
      var games = (res && res.games) || [];
      games.forEach(function (g) { list.appendChild(gameLine(g)); });
      if (games.length) gamesState.before = games[games.length - 1].startedAt;
      $("bb-games-more").hidden = !(res && res.more);
      if (!list.children.length) list.appendChild(el("li", "muted", "No games yet."));
    }).catch(function (e) { list.textContent = ""; list.appendChild(el("li", "muted", e.message)); });
  }

  // ---------- leaderboards ----------
  function playerLink(id, text) {
    var a = el("a", "player-link", text); a.href = "/#player/" + encodeURIComponent(id);
    a.addEventListener("click", function (e) { if (window.SoilRoute) { e.preventDefault(); SoilRoute.player(id); } });
    return a;
  }
  function cellLink(c) { var td = el("td"); td.appendChild(playerLink(c.player, c.text)); return td; }
  function table(cols, rows) {
    var t = el("table", "score-table"); var tr = el("tr");
    // the rank column is narrow; the numbers after the player line up on the right
    var cls = function (i) { return i === 0 ? "rank" : i >= 2 ? "num" : ""; };
    cols.forEach(function (c, i) { tr.appendChild(el("th", cls(i), c)); });
    var th = el("thead"); th.appendChild(tr); t.appendChild(th);
    var tb = el("tbody");
    rows.forEach(function (r) { var row = el("tr"); r.forEach(function (c, i) { row.appendChild(c && c.player ? cellLink(c) : el("td", cls(i), c)); }); tb.appendChild(row); });
    t.appendChild(tb);
    var wrap = el("div", "table-scroll"); wrap.appendChild(t); return wrap;
  }
  function renderBoards() {
    var box = $("bb-boards"); if (!box) return;
    box.textContent = "";
    var hof = (data.home && data.home.hallOfFame) || [];
    // each part in its own box, like the map grid's groups, so it reads on the page's background in both themes
    var part = function (cls, title, note) {
      var sec = el("section", "grid-group lb-box " + cls), head = el("header", "gg-head");
      head.appendChild(el("h3", "", title)); if (note) head.appendChild(el("span", "gg-note", note));
      sec.appendChild(head); box.appendChild(sec); return sec;
    };
    var fame = part("lb-fame", "Hall of fame", "The best players across every map.");
    fame.appendChild(hof.length ? table(["#", "Player", "Games", "Wins", "Best game", "Per round"], hof.map(function (p, i) { return [String(i + 1), { player: p.userId, text: p.username }, fmt(p.games), fmt(p.wins), fmt(p.best), fmt(p.avgPerRound)]; })) : el("p", "muted", "No games yet."));
    var byMap = part("lb-map", "By map", "The best scores on one map, for each mode.");
    var pick = el("div", "board-pick");
    var sel = el("select"); sel.setAttribute("aria-label", "Map");
    sel.appendChild(el("option", "", "Pick a map…")).value = "";
    data.maps.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (m) { var o = el("option", "", m.name); o.value = m.id; sel.appendChild(o); });
    pick.appendChild(sel); byMap.appendChild(pick);
    var out = el("div", "lb-out"); byMap.appendChild(out);
    sel.addEventListener("change", function () {
      out.textContent = ""; if (!sel.value) return;
      out.appendChild(el("p", "muted", "Loading…"));
      SoilToolbar.api("/api/leaderboard/" + encodeURIComponent(sel.value)).then(function (boards) {
        out.textContent = "";
        (boards || []).forEach(function (b) {
          out.appendChild(el("h4", "", modeName(b.mode)));
          out.appendChild(table(["#", "Player", "Best", "Games"], (b.players || []).map(function (p, i) { return [String(i + 1), { player: p.userId, text: p.username }, fmt(p.best) + (p.bestMax ? " / " + fmt(p.bestMax) : ""), fmt(p.games)]; })));
        });
        if (!out.children.length) out.appendChild(el("p", "muted", "Nobody has played this map yet."));
      }).catch(function (e) { out.textContent = ""; out.appendChild(el("p", "muted", e.message)); });
    });
  }

  // ---------- load ----------
  function failed(msg) {
    ["bb-grid", "bb-boards"].forEach(function (id) {
      var b = $(id); if (!b) return; b.textContent = "";
      var p = el("p", "muted", msg + " ");
      var a = el("a", "", "Open BroBro →"); a.href = BROBRO + "/"; a.target = "_blank"; a.rel = "noopener"; p.appendChild(a);
      b.appendChild(p);
    });
    var gl = $("bb-games-list"); if (gl) { gl.textContent = ""; gl.appendChild(el("li", "muted", msg)); }
  }
  function load() {
    if (!window.SoilToolbar || !SoilToolbar.api) return;
    if (!window.BroBro || !BroBro.hasToken()) { failed("BroBro's maps, quizzes and boards are on BroBro."); return; } // not logged in (a local copy): nothing to ask BroBro for
    Promise.all([SoilToolbar.api("/api/maps"), SoilToolbar.api("/api/quizzes").catch(function () { return []; }), SoilToolbar.api("/api/home").catch(function () { return null; }), SoilToolbar.api("/api/users").catch(function () { return []; }), SoilToolbar.api("/api/daily").catch(function () { return null; })])
      .then(function (r) {
        data.maps = Array.isArray(r[0]) ? r[0] : []; data.quizzes = Array.isArray(r[1]) ? r[1] : []; data.home = r[2];
        (r[3] || []).forEach(function (u) { data.people[u.id] = u; });
        renderDaily(r[4]); renderGrid(); renderBoards(); loadGames(false);
      })
      .catch(function () { failed("BroBro's maps, quizzes and boards are on BroBro."); });
  }

  // tabs on the main page, like BroBro's: Street View (everything), Maps, Quizzes and Custom (one group of the
  // map grid each), Past games and Leaderboards (their own panes)
  function showTab(name) {
    var pane = name === "games" || name === "boards" ? name : "home", home = document.querySelector(".home");
    document.querySelectorAll("[data-tab]").forEach(function (a) { a.setAttribute("aria-current", a.dataset.tab === name ? "page" : "false"); });
    document.querySelectorAll("[data-pane]").forEach(function (p) { p.hidden = p.dataset.pane !== pane; });
    if (home) home.dataset.view = name;
  }
  document.querySelectorAll("[data-tab]").forEach(function (a) {
    a.addEventListener("click", function (e) { e.preventDefault(); showTab(a.dataset.tab); });
  });
  var who = $("bb-games-who");
  if (who) who.querySelectorAll("button").forEach(function (b, i) {
    b.addEventListener("click", function () {
      gamesState.who = i; gamesState.before = null;
      who.querySelectorAll("button").forEach(function (x, j) { x.classList.toggle("on", j === i); x.setAttribute("aria-pressed", String(j === i)); });
      loadGames(false);
    });
  });
  var more = $("bb-games-more"); if (more) more.addEventListener("click", function () { loadGames(true); });
  load();
})();
