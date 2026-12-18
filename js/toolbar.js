// The toolbar on every page, like brobro.druvce.pro's: a floating pill at the top right with full screen,
// light/dark and the account menu, and under it the party + friends sidebar fed by brobro's own live
// connection (socket.io), so a Soilguessr tab and a BroBro tab are the same player in the same party.
//
// Load after js/brobro.js:  <script src="js/toolbar.js"></script>
//   data-dark-tokens  on the tag: also supply dark colours for pages that have none of their own
//   data-guest        on the tag: the login page (not logged in yet): no account menu or sidebar
//
// Every other page needs the BroBro login (js/route.js); its token is what connects to BroBro's party
// server. Until BroBro accepts it, the sidebar says so and everything else still works.
(function () {
  var BROBRO = "https://brobro.druvce.pro";
  var me_script = document.currentScript;
  var GUEST = me_script && me_script.hasAttribute("data-guest");
  var DARK_TOKENS = me_script && me_script.hasAttribute("data-dark-tokens");
  var SIDE_KEY = "soilguessr-sidebar";
  var INGAME = document.documentElement.hasAttribute("data-soil-ingame"); // a game, or the profile: the floating pill, no top bar
  // the home and profile pages dock the party and friends sidebar like BroBro: always open, no hide button, and the page stops at
  // its left edge. Narrow screens keep the slide-out sidebar.
  var DOCK = /^(landing|profile)$/.test(document.documentElement.getAttribute("data-soil-page") || "") && !!(window.matchMedia && matchMedia("(min-width: 900px)").matches);
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  // ---------- styles ----------
  var css = '' +
    '.tb{position:fixed;top:max(8px,env(safe-area-inset-top,0px));right:max(12px,env(safe-area-inset-right,0px));z-index:40;display:flex;align-items:center;gap:4px;padding:5px 8px;background:#11174a;color:#fff;border-radius:14px;box-shadow:0 6px 18px rgba(0,0,0,.28);font:600 14px/1 system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.tb button{display:grid;place-items:center;min-width:32px;height:32px;padding:0 6px;border:0;border-radius:9px;background:none;color:inherit;font:inherit;cursor:pointer}' +
    '.tb button:hover{background:rgba(255,255,255,.12)}' +
    '.tb button:focus-visible{outline:2px solid #ffb24a;outline-offset:1px}' +
    '.tb svg{width:17px;height:17px;display:block}' +
    '.tb .who{display:flex;align-items:center;gap:8px;padding:0 6px 0 4px}' +
    '.tb .who img,.tb .who .ph{width:28px;height:28px;border-radius:50%;object-fit:cover;background:#2a3170;border:2px solid #f4ad34}' +
    '.tb .who .ph{display:grid;place-items:center;font-size:12px;color:#fff}' +
    '.tb .who .nm{max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.tb .caret{width:12px;height:12px;opacity:.8}' +
    '.tb-menu{position:fixed;top:calc(max(8px,env(safe-area-inset-top,0px)) + 50px);right:max(12px,env(safe-area-inset-right,0px));z-index:41;min-width:220px;padding:6px;background:#11174a;color:#fff;border-radius:14px;box-shadow:0 12px 30px rgba(0,0,0,.35);font:15px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.tb-menu a,.tb-menu button{display:block;width:100%;padding:10px 12px;border:0;border-radius:9px;background:none;color:inherit;font:inherit;text-align:left;text-decoration:none;cursor:pointer}' +
    '.tb-menu a:hover,.tb-menu button:hover,.tb-menu a:focus-visible,.tb-menu button:focus-visible{background:rgba(255,255,255,.12);outline:none}' +
    '.tb-menu hr{border:0;border-top:1px solid rgba(255,255,255,.15);margin:6px 4px}' +
    '.tb-menu .danger{color:#ff8a80}' +
    '.tb-tab{position:fixed;top:calc(max(8px,env(safe-area-inset-top,0px)) + 54px);right:max(12px,env(safe-area-inset-right,0px));z-index:39;width:28px;height:28px;border:0;border-radius:50%;background:#11174a;color:#fff;display:grid;place-items:center;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.25)}' +
    '.tb-tab svg{width:14px;height:14px}' +
    '.tb-side{position:fixed;top:0;right:0;bottom:0;z-index:38;width:min(280px,86vw);padding:calc(max(8px,env(safe-area-inset-top,0px)) + 92px) 14px 16px;background:#0b1147;color:#fff;box-shadow:-8px 0 24px rgba(0,0,0,.3);overflow-y:auto;font:14px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.tb-side .box{background:#141b5a;border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:12px 12px 10px;margin-bottom:14px}' +
    '.tb-side h4{margin:0 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#aab1d9}' +
    '.tb-side .row{display:flex;align-items:center;gap:9px;padding:5px 2px}' +
    '.tb-side .row img,.tb-side .row .ph{width:30px;height:30px;border-radius:50%;object-fit:cover;background:#2a3170;border:2px solid #f4ad34;flex:none;display:grid;place-items:center;font-size:12px}' +
    '.tb-side .row.off img,.tb-side .row.off .ph{border-color:#5b6290;opacity:.7}' +
    '.tb-side .row .t{min-width:0;flex:1}' +
    '.tb-side .row .n{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.tb-side .row .n small{font-weight:400;color:#aab1d9}' +
    '.tb-side .row .s{font-size:12px;color:#aab1d9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.tb-side .chip{font-size:11px;padding:2px 7px;border-radius:999px;background:#3a3410;color:#ffd75e;font-weight:700}' +
    '.tb-side .chip.g{background:#252c66;color:#c9cff0}' +
    '.tb-side .leave{width:100%;margin-top:8px;padding:8px;border:1px solid rgba(255,255,255,.15);border-radius:10px;background:#0b1147;color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer}' +
    '.tb-side .find{position:relative;margin-bottom:14px}' +
    '.tb-side .find input{width:100%;padding:9px 12px 9px 32px;border:1px solid rgba(255,255,255,.15);border-radius:999px;background:#141b5a;color:#fff;font:inherit}' +
    '.tb-side .find svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);width:14px;height:14px;color:#aab1d9}' +
    '.tb-side .off-t{display:flex;align-items:center;gap:6px;width:100%;margin-top:6px;padding:6px 2px;border:0;background:none;color:#aab1d9;font:700 12px system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;cursor:pointer}' +
    '.tb-side .msg{margin:0;color:#aab1d9;font-size:13px}' +
    'header.bar{padding-right:calc(max(16px,env(safe-area-inset-right,0px)) + 250px)!important}' +
    '.mark{display:none!important}' +
    (INGAME ? 'header.bar{display:none!important}' : '') +
    '.theme-toggle{display:none!important}' +
    '@media (max-width:600px){.tb .who .nm{display:none}header.bar{padding-right:calc(max(16px,env(safe-area-inset-right,0px)) + 150px)!important}}';
  // Outside a game the tools sit in a full-width navy top bar, like brobro's: brand on the left, the
  // page's search (or a game's chips) in the middle, theme and account on the right. In a game
  // (<html data-soil-ingame>) they float as the pill instead.
  if (!INGAME && !GUEST) css +=
    '.tb-top{position:fixed;top:0;left:0;right:0;z-index:40;height:48px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;padding:env(safe-area-inset-top,0px) max(14px,env(safe-area-inset-right,0px)) 0 max(14px,env(safe-area-inset-left,0px));background:#0b1147;color:#fff;box-shadow:0 1px 0 rgba(255,255,255,.06)}' +
    '.tb-top .brand{display:flex;align-items:center;gap:8px;justify-self:start;color:inherit;text-decoration:none;font:800 17px/1 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:-.01em}' +
    '.tb-top .brand img{height:30px;width:auto;display:block}' +
    '.tb-top .mid{min-width:0;display:flex;justify-content:center}' +
    '.tb-top .mid .search{flex:none!important;width:min(340px,38vw);margin:0!important}' +
    '.tb-top .mid .search input{background:#141b5a!important;border-color:rgba(255,255,255,.14)!important;color:#fff!important;padding:6px 12px 6px 32px!important;font-size:.85rem!important}' +
    '.tb-top .mid .search input::placeholder{color:#aab1d9!important}' +
    '.tb-top .mid .search svg{color:#aab1d9!important}' +
    '.tb-top .tb button:hover{background:rgba(255,255,255,.12)}' +
    
    
    ':root[data-theme="dark"] .tb-top{background:#2a3046;color:#fff;box-shadow:0 1px 0 rgba(255,255,255,.06)}' +
    ':root[data-theme="dark"] .tb-top .mid .search input{background:#343b55!important;border-color:rgba(255,255,255,.14)!important;color:#fff!important}' +
    ':root[data-theme="dark"] .tb-top .mid .search input::placeholder,:root[data-theme="dark"] .tb-top .mid .search svg{color:#aab1d9!important}' +
    ':root[data-theme="dark"] .tb-top .tb button:hover{background:rgba(255,255,255,.12)}' +
    ':root[data-theme="dark"] .tb-top .chip{background:#343b55;border-color:rgba(255,255,255,.18);color:#fff}' +
    '@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) .tb-top{background:#0b1147;color:#fff;box-shadow:0 1px 0 rgba(255,255,255,.06)}' +
    ':root:not([data-theme="light"]) .tb-top .mid .search input{background:#141b5a!important;border-color:rgba(255,255,255,.14)!important;color:#fff!important}' +
    ':root:not([data-theme="light"]) .tb-top .mid .search input::placeholder,:root:not([data-theme="light"]) .tb-top .mid .search svg{color:#aab1d9!important}' +
    ':root:not([data-theme="light"]) .tb-top .tb button:hover{background:rgba(255,255,255,.12)}' +
    ':root:not([data-theme="light"]) .tb-top .chip{background:#141b5a;border-color:rgba(255,255,255,.18);color:#fff}}' +
    '.tb-top .mid .search svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);width:14px;height:14px}' +
    '.tb-top .mid .search input{width:100%;border:1px solid;border-radius:999px;font:inherit}' +
    '.tb-top .chips{display:flex;gap:8px;flex-wrap:nowrap;overflow:hidden}' +
    '.tb-top .chip{padding:5px 12px;border:1px solid rgba(255,255,255,.18);border-radius:999px;background:#141b5a;color:#fff;font:700 13px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;white-space:nowrap}' +
    '.tb-top .tb{position:static;justify-self:end;background:none;box-shadow:none;padding:0;color:inherit}' +
    '.tb-top .tb .fs{display:none}' +
    '.tb-top~.tb-menu{top:calc(env(safe-area-inset-top,0px) + 52px)}' +
    '.tb-top~.tb-tab{top:calc(env(safe-area-inset-top,0px) + 58px)}' +
    '.tb-top~.tb-side{padding-top:calc(env(safe-area-inset-top,0px) + 96px)}' +
    'body.has-tb-top{padding-top:calc(48px + env(safe-area-inset-top,0px))}' +
    'html.tb-docked,html.tb-docked body{overflow:hidden}html.tb-docked body{position:fixed;top:0;left:0;bottom:0;right:280px;overflow-y:auto;overflow-x:hidden}html.tb-docked .tb-side{width:280px;box-shadow:none;border-left:1px solid rgba(255,255,255,.08)}html.tb-docked .tb-tab{display:none}' +
    'body.has-tb-top>.bar,body.has-tb-top header.bar{display:none!important}' +
    '@media (max-width:600px){.tb-top .brand span{display:none}.tb-top .mid .search{width:46vw}}';
  if (DARK_TOKENS) css +=
    ':root[data-theme="dark"]{--card:#2a3046;--ink:#eef1f8;--muted:#a9b0c6;--line:rgba(255,255,255,.14);--field:#343b55;color-scheme:dark}' +
    ':root[data-theme="dark"] .tb-side,:root[data-theme="dark"] .tb-menu,:root[data-theme="dark"] .tb,:root[data-theme="dark"] .tb-tab{background:#2a3046}' +
    ':root[data-theme="dark"] .map{background:#161b2c}';
  var st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  // ---------- helpers ----------
  var NS = "http://www.w3.org/2000/svg";
  function icon(d, extra) {
    var s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
    s.innerHTML = d; // fixed markup from this file only
    if (extra) s.setAttribute("class", extra);
    return s;
  }
  var I = {
    full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    sun: '<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" fill="currentColor"/>',
    caret: '<path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
    left: '<path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    right: '<path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    search: '<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16.5 16.5L21 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
  };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function avatarUrl(a) {
    if (!a) return null;
    if (/^https:\/\//.test(a)) return a;
    if (/^\/avatars\//.test(a)) return BROBRO + "/connect/pictures/" + a.slice(9); // public copy of the same picture
    if (/^\/[A-Za-z0-9_\-\/.?=&]+$/.test(a)) return BROBRO + a;
    return null;
  }
  function face(user) {
    var src = avatarUrl(user && (user.avatarUrl || user.avatar));
    var name = (user && user.username) || "?";
    var ph = el("span", "ph", name.charAt(0).toUpperCase());
    if (!src) return ph;
    var img = document.createElement("img"); img.alt = ""; img.src = src;
    img.onerror = function () { img.replaceWith(ph); };
    return img;
  }

  // ---------- the pill ----------
  var bar = el("div", "tb"); bar.setAttribute("role", "toolbar"); bar.setAttribute("aria-label", "Page tools");
  // In a game (and on the profile, which looks like one) an escape button leads back out, left of full screen.
  if (INGAME && !GUEST) {
    var escBtn = el("button", "esc"); escBtn.type = "button"; escBtn.title = "Back (Esc)"; escBtn.setAttribute("aria-label", "Back");
    escBtn.appendChild(icon('<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'));
    var leaveGame = function () {
      if (window.SoilRoute) SoilRoute.go("landing"); else location.href = "/";
    };
    escBtn.addEventListener("click", leaveGame);
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape" || e.defaultPrevented || document.fullscreenElement) return;
      if (document.querySelector("dialog[open]") || (menu && !menu.hidden)) return;
      var t = e.target; if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.value) return;
      leaveGame();
    });
    bar.appendChild(escBtn);
  }
  var fsBtn = el("button", "fs"); fsBtn.type = "button"; fsBtn.title = "Full screen"; fsBtn.setAttribute("aria-label", "Full screen");
  fsBtn.appendChild(icon(I.full));
  fsBtn.addEventListener("click", function () {
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
    } catch (e) {}
  });
  if (!document.documentElement.requestFullscreen) fsBtn.hidden = true;

  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function isDark() { var t = root.getAttribute("data-theme"); return t ? t === "dark" : !!(mq && mq.matches); }
  var themeBtn = el("button"); themeBtn.type = "button";
  function paintTheme() {
    themeBtn.textContent = "";
    var dark = isDark();
    themeBtn.appendChild(icon(dark ? I.moon : I.sun));
    themeBtn.title = dark ? "Switch to light mode" : "Switch to dark mode";
    themeBtn.setAttribute("aria-label", themeBtn.title);
  }
  themeBtn.addEventListener("click", function () {
    var next = isDark() ? "light" : "dark";
    root.setAttribute("data-theme", next);
    store.set("soilguessr-theme", next);
    paintTheme();
  });
  if (mq && mq.addEventListener) mq.addEventListener("change", function () { if (!root.getAttribute("data-theme")) paintTheme(); });
  paintTheme();
  bar.appendChild(fsBtn); bar.appendChild(themeBtn);

  var who = null, menu = null, nameEl = null, faceSlot = null;
  if (!GUEST) {
    who = el("button", "who"); who.type = "button"; who.setAttribute("aria-haspopup", "menu"); who.setAttribute("aria-expanded", "false");
    faceSlot = el("span"); faceSlot.appendChild(face(null));
    nameEl = el("span", "nm", "You");
    who.appendChild(faceSlot); who.appendChild(nameEl); who.appendChild(icon(I.caret, "caret"));
    bar.appendChild(who);

    menu = el("div", "tb-menu"); menu.setAttribute("role", "menu"); menu.hidden = true;
    // every page but the login needs a BroBro login (js/route.js), so this is always the account menu;
    // Log out goes back to the login page
    var items = [["a", "Your profile", "profile.html"], ["button", "Change picture"], ["a", "Password and email on BroBro", BROBRO + "/"], ["hr"], ["a", "Log out", "login.html", "danger"]];
    items.forEach(function (it) {
      if (it[0] === "hr") { menu.appendChild(el("hr")); return; }
      var x = el(it[0], it[3] || "", it[1]); x.setAttribute("role", "menuitem");
      if (it[0] === "a") { x.href = it[2]; if (/^https:/.test(it[2])) { x.target = "_blank"; x.rel = "noopener"; } } else x.type = "button";
      if (it[1] === "Log out") x.addEventListener("click", function (e) {
        if (!window.BroBro) return;
        e.preventDefault();
        BroBro.logOut().then(function () { location.href = "/"; });
      });
      if (it[1] === "Change picture") x.addEventListener("click", function () { setMenu(false); pictureDialog(); });
      menu.appendChild(x);
    });
    function setMenu(open) { menu.hidden = !open; who.setAttribute("aria-expanded", String(open)); }
    who.addEventListener("click", function (e) { e.stopPropagation(); setMenu(menu.hidden); });
    document.addEventListener("click", function (e) { if (!menu.hidden && !menu.contains(e.target) && !who.contains(e.target)) setMenu(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !menu.hidden) { setMenu(false); who.focus(); } });
  }

  // ---------- account changes, saved in BroBro's database (docs/brobro-requests.md, item C) ----------
  function token() { try { return localStorage.getItem("soilguessr-token"); } catch (e) { return null; } }
  function account(path, method, body) {
    return fetch(BROBRO + path, {
      method: method,
      headers: Object.assign({ Authorization: "Bearer " + token() }, body ? { "Content-Type": "application/json" } : {}),
      body: body ? JSON.stringify(body) : undefined
    }).catch(function () { throw new Error("BroBro doesn't accept this from Soilguessr yet."); })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (b) {
          if (r.status === 401 && window.BroBro && BroBro.again(r.status, b.error)) throw new Error(b.error);
          if (r.status === 401 || r.status === 404) throw new Error("BroBro doesn't accept this from Soilguessr yet.");
          if (!r.ok) throw new Error(b.error || "That didn't work. Try again.");
          return b;
        });
      });
  }
  css = '' +
    '.tb-dlg{border:0;border-radius:16px;padding:20px;width:min(360px,92vw);background:#11174a;color:#fff;box-shadow:0 20px 50px rgba(0,0,0,.45);font:15px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.tb-dlg::backdrop{background:rgba(5,8,30,.55)}' +
    '.tb-dlg h3{margin:0 0 12px;font-size:1.1rem}' +
    '.tb-dlg label{display:block;margin:10px 0 4px;font-size:.85rem;color:#c9cff0}' +
    '.tb-dlg input[type=password],.tb-dlg input[type=email]{width:100%;padding:9px 12px;border:1px solid rgba(255,255,255,.18);border-radius:10px;background:#0b1147;color:#fff;font:inherit}' +
    '.tb-dlg .acts{display:flex;gap:8px;justify-content:flex-end;margin-top:16px;flex-wrap:wrap}' +
    '.tb-dlg .acts button{padding:8px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:none;color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer}' +
    '.tb-dlg .acts .go{background:#f2690d;border-color:#f2690d}' +
    '.tb-dlg .err{margin:10px 0 0;color:#ff8a80;font-size:.9rem;min-height:1em}' +
    '.tb-dlg canvas{display:block;width:200px;height:200px;margin:8px auto;border-radius:50%;background:#0b1147;cursor:grab;touch-action:none}' +
    '.tb-dlg input[type=range]{width:100%}';
  var st2 = document.createElement("style"); st2.textContent = css; document.head.appendChild(st2);

  function dialog(title, build, save) {
    var d = el("dialog", "tb-dlg"); var f = el("form"); f.method = "dialog";
    f.appendChild(el("h3", "", title));
    var body = el("div"); f.appendChild(body);
    var err = el("p", "err"); err.setAttribute("role", "alert");
    var acts = el("div", "acts");
    var cancel = el("button", "", "Cancel"); cancel.type = "button"; cancel.addEventListener("click", function () { d.close(); });
    var ok = el("button", "go", "Save"); ok.type = "submit";
    acts.appendChild(cancel); acts.appendChild(ok);
    f.appendChild(err); f.appendChild(acts); d.appendChild(f);
    var extra = build(body, acts) || {};
    f.addEventListener("submit", function (e) {
      e.preventDefault(); err.textContent = ""; ok.disabled = true;
      Promise.resolve().then(function () { return save(extra); }).then(function (done) { if (done !== false) d.close(); })
        .catch(function (x) { err.textContent = x.message; }).then(function () { ok.disabled = false; });
    });
    d.addEventListener("close", function () { d.remove(); });
    document.body.appendChild(d); d.showModal();
    return { dialog: d, error: err };
  }
  function pictureDialog() {
    var crop = { img: null, x: 0, y: 0, z: 1, drag: null };
    var SIZE = 256;
    dialog("Change picture", function (b, acts) {
      var file = el("input"); file.type = "file"; file.accept = "image/*";
      var cv = el("canvas"); cv.width = SIZE; cv.height = SIZE;
      var zoom = el("input"); zoom.type = "range"; zoom.min = "1"; zoom.max = "4"; zoom.step = "0.01"; zoom.value = "1"; zoom.setAttribute("aria-label", "Zoom");
      var rm = el("button", "", "Remove picture"); rm.type = "button";
      acts.insertBefore(rm, acts.firstChild);
      b.appendChild(file); b.appendChild(cv); b.appendChild(zoom);
      var ctx = cv.getContext("2d");
      function paint() {
        ctx.fillStyle = "#0b1147"; ctx.fillRect(0, 0, SIZE, SIZE);
        if (!crop.img) return;
        var base = SIZE / Math.min(crop.img.width, crop.img.height), s = base * crop.z;
        var w = crop.img.width * s, h = crop.img.height * s;
        crop.x = Math.min(0, Math.max(SIZE - w, crop.x)); crop.y = Math.min(0, Math.max(SIZE - h, crop.y));
        ctx.drawImage(crop.img, crop.x, crop.y, w, h);
      }
      file.addEventListener("change", function () {
        var f = file.files && file.files[0]; if (!f) return;
        var url = URL.createObjectURL(f), img = new Image();
        img.onload = function () {
          crop.img = img; crop.z = 1; zoom.value = "1";
          var s = SIZE / Math.min(img.width, img.height);
          crop.x = (SIZE - img.width * s) / 2; crop.y = (SIZE - img.height * s) / 2; paint();
        };
        img.src = url;
      });
      zoom.addEventListener("input", function () {
        if (!crop.img) return;
        var old = crop.z; crop.z = Number(zoom.value);
        var k = crop.z / old; crop.x = SIZE / 2 - (SIZE / 2 - crop.x) * k; crop.y = SIZE / 2 - (SIZE / 2 - crop.y) * k; paint();
      });
      cv.addEventListener("pointerdown", function (e) { crop.drag = { px: e.clientX, py: e.clientY, x: crop.x, y: crop.y }; cv.setPointerCapture(e.pointerId); });
      cv.addEventListener("pointermove", function (e) {
        if (!crop.drag) return;
        var r = SIZE / cv.clientWidth;
        crop.x = crop.drag.x + (e.clientX - crop.drag.px) * r; crop.y = crop.drag.y + (e.clientY - crop.drag.py) * r; paint();
      });
      cv.addEventListener("pointerup", function () { crop.drag = null; });
      rm.addEventListener("click", function () {
        account("/api/me/avatar", "DELETE").then(function () {
          var u = Object.assign({}, state.me || {}, { avatarUrl: null, avatar: null }); setUser(u);
          rm.closest("dialog").close();
        }).catch(function (x) { rm.closest("form").querySelector(".err").textContent = x.message; });
      });
      paint();
      return { canvas: cv };
    }, function (x) {
      if (!crop.img) throw new Error("Pick a picture first.");
      return account("/api/me/avatar", "POST", { image: x.canvas.toDataURL("image/jpeg", 0.86) }).then(function (res) {
        var u = Object.assign({}, state.me || {}, { avatarUrl: res.avatarUrl || res.avatar || null });
        setUser(u);
        if (window.BroBro) BroBro.currentUser().then(function (v) { if (v) setUser(v); }).catch(function () {});
      });
    });
  }

  function setUser(u) {
    if (!u || GUEST) return;
    nameEl.textContent = u.username || "You";
    faceSlot.textContent = ""; faceSlot.appendChild(face(u));
  }

  // ---------- the sidebar: your party and friends, from brobro ----------
  var side = null, tab = null, partyBox, findIn, onList, offBtn, offList, msg;
  var state = { me: null, party: null, presence: [], friends: null, showOff: false, query: "", socket: null };
  if (!GUEST) {
    side = el("aside", "tb-side"); side.setAttribute("aria-label", "Party and friends");
    partyBox = el("div", "box");
    var find = el("div", "find"); find.appendChild(icon(I.search));
    findIn = el("input"); findIn.type = "search"; findIn.placeholder = "Find players"; findIn.setAttribute("aria-label", "Find players");
    find.appendChild(findIn);
    var onHead = el("h4"); onList = el("div");
    offBtn = el("button", "off-t"); offBtn.type = "button"; offList = el("div"); offList.hidden = true;
    msg = el("p", "msg");
    side.appendChild(partyBox); side.appendChild(find); side.appendChild(onHead); side.appendChild(onList); side.appendChild(offBtn); side.appendChild(offList); side.appendChild(msg);
    findIn.addEventListener("input", function () { state.query = findIn.value.trim().toLowerCase(); renderPeople(); });
    offBtn.addEventListener("click", function () { state.showOff = !state.showOff; renderPeople(); });

    tab = el("button", "tb-tab"); tab.type = "button";
    function setSide(open) {
      side.hidden = !open; tab.textContent = ""; tab.appendChild(icon(open ? I.right : I.left));
      tab.setAttribute("aria-label", open ? "Hide party and friends" : "Show party and friends");
      tab.setAttribute("aria-expanded", String(open));
      tab.style.right = open ? "calc(min(280px,86vw) + 6px)" : "";
      store.set(SIDE_KEY, open ? "open" : "closed");
    }
    tab.addEventListener("click", function () { setSide(side.hidden); });
    if (DOCK) { side.hidden = false; tab.hidden = true; document.documentElement.classList.add("tb-docked"); }
    else { document.documentElement.classList.remove("tb-docked"); setSide(store.get(SIDE_KEY) === "open"); }

    function row(u, sub, off, extra) {
      var r = el("div", "row" + (off ? " off" : ""));
      if (u.id && window.SoilRoute) { r.tabIndex = 0; r.setAttribute("role", "link"); r.title = "Open " + (u.username || "") + "'s profile"; r.style.cursor = "pointer";
        var open = function () { SoilRoute.player(u.id); };
        r.addEventListener("click", open); r.addEventListener("keydown", function (e) { if (e.key === "Enter") open(); }); }
      r.appendChild(face(u));
      var t = el("div", "t"); var n = el("div", "n", u.username || "?");
      if (state.me && u.id === state.me.id) n.appendChild(el("small", "", " (you)"));
      t.appendChild(n); if (sub) t.appendChild(el("div", "s", sub));
      r.appendChild(t);
      (extra || []).forEach(function (x) { r.appendChild(x); });
      return r;
    }
    function gameText(g) {
      if (!g) return "";
      var parts = [];
      // a soil party says it's a Soilguessr game, the way BroBro names its own modes
      if (soilName(g.kind)) parts.push("Soilguessr: " + soilName(g.kind));
      else if (g.map || g.mapName) parts.push(g.map && g.map.name ? g.map.name : (g.mapName || g.map));
      if (g.round) parts.push("Round " + g.round + (g.rounds ? "/" + g.rounds : ""));
      return parts.filter(function (x) { return typeof x === "string"; }).join(" · ");
    }
    window.__tbRenderParty = function () {
      partyBox.textContent = "";
      var p = state.party;
      if (!p) { partyBox.hidden = true; return; }
      partyBox.hidden = false;
      partyBox.appendChild(el("h4", "", "Your party"));
      (p.members || []).forEach(function (m) {
        var chips = [];
        if (m.id === p.hostId) chips.push(el("span", "chip", "host"));
        if (p.phase === "round") chips.push(el("span", "chip g", m.guessed ? "guessed" : "guessing…"));
        partyBox.appendChild(row(m, "", false, chips));
      });
      var leave = el("button", "leave", "Leave party"); leave.type = "button";
      leave.addEventListener("click", function () { if (state.socket) state.socket.emit("party:leave"); });
      partyBox.appendChild(leave);
    };
    // BroBro's `presence` list can hold players who aren't your friends. Show only the ones BroBro marks as a
    // friend, and as online only the ones it marks online: anything not marked is left out, never assumed.
    // TODO: replace with BroBro's own rule from its app.js (docs/brobro-requests.md, item J).
    // a friends list from BroBro (if it sends one), by id: friends not in `presence` are offline
    function friendIds() { var o = {}; (state.friends || []).forEach(function (f) { var id = f && (f.id != null ? f.id : f.userId != null ? f.userId : f); if (id != null) o[id] = 1; }); return o; }
    function isFriend(u) {
      if (state.friends && u && !(state.me && u.id === state.me.id)) return !!friendIds()[u.id];
      if (!u || (state.me && u.id === state.me.id)) return false;
      return u.friend === true || u.isFriend === true || u.friends === true || u.relation === "friend" || u.status === "friend" || u.friendship === "accepted";
    }
    function isOnline(u) { return u.online === true || u.status === "online" || !!u.game; }
    function renderPeople() {
      var q = state.query;
      var match = function (u) { return !q || (u.username || "").toLowerCase().indexOf(q) !== -1; };
      var friends = state.presence.filter(isFriend);
      // friends BroBro lists but who aren't in presence: offline, as BroBro's "N offline"
      if (state.friends) {
        var seen = {}; friends.forEach(function (u) { seen[u.id] = 1; });
        state.friends.forEach(function (f) { if (f && typeof f === "object" && f.id != null && !seen[f.id]) friends.push({ id: f.id, username: f.username || f.name, avatar: f.avatar, avatarUrl: f.avatarUrl, online: false }); });
      }
      var on = friends.filter(function (u) { return isOnline(u) && match(u); });
      var off = friends.filter(function (u) { return !isOnline(u) && match(u); });
      onHead.textContent = "Friends · " + on.length + " online";
      onList.textContent = ""; offList.textContent = "";
      on.forEach(function (u) { onList.appendChild(row(u, gameText(u.game), false)); });
      off.forEach(function (u) { offList.appendChild(row(u, "", true)); });
      offBtn.hidden = !off.length;
      offBtn.textContent = (state.showOff ? "▾ " : "▸ ") + off.length + " offline";
      offList.hidden = !state.showOff;
    }
    window.__tbRenderPeople = renderPeople;
    partyBox.hidden = true;
    onHead.textContent = "Friends";
  }

  // A diagnostic, off unless switched on in the browser console with localStorage.setItem("soilguessr-debug", "1"):
  // logs only the FIELD NAMES of what BroBro sends (no names, ids or other values), to match BroBro's friends rule.
  function debugShape(ev, data) {
    if (store.get("soilguessr-debug") !== "1") return;
    var first = Array.isArray(data) ? data[0] : data && Array.isArray(data.friends) ? data.friends[0] : data;
    var shape = function (o) { return o && typeof o === "object" ? Object.keys(o).map(function (k) { var v = o[k]; return k + ":" + (v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "object" ? "{" + Object.keys(v).join(",") + "}" : typeof v); }).join(" ") : typeof o; };
    try { console.info("[soilguessr] " + ev + (Array.isArray(data) ? " (" + data.length + " entries)" : "") + ": " + shape(first)); } catch (e) {}
  }
  // ---------- connect to brobro's live server with the Soilguessr login token ----------
  function connect() {
    if (GUEST || !window.BroBro || !BroBro.hasToken()) { if (msg) msg.textContent = "Log in with BroBro to see your party and friends."; return; }
    var token = null;
    try { token = localStorage.getItem("soilguessr-token"); } catch (e) {}
    msg.textContent = "Connecting to BroBro…";
    function start() {
      if (!window.io) { msg.textContent = "Couldn't reach BroBro."; return; }
      // one connection for the whole visit: pages are written in place, so the last page's socket is still open
      var sock = window.__tbSocket;
      // route.js clears every timer when it writes a page in, which can leave the kept socket's reconnect stopped:
      // wake it here. Keep retrying (BroBro may be restarting) rather than giving up after three tries.
      if (sock) { sock.off(); if (sock.connected) msg.textContent = ""; else { try { sock.connect(); } catch (e) {} } }
      else sock = window.__tbSocket = window.io(BROBRO, { auth: { token: token, client: "soilguessr" }, transports: ["websocket", "polling"], reconnectionDelayMax: 10000 });
      state.socket = sock;
      if (window.__tbLast) { state.presence = window.__tbLast.presence || []; state.party = window.__tbLast.party || null; window.__tbRenderPeople(); window.__tbRenderParty(); renderMid(state.party); }
      window.__tbLast = state;
      sock.on("connect", function () { msg.textContent = ""; });
      sock.on("connect_error", function (err) {
        // BroBro answers an expired or old login with "unauthorized" on the socket: log in again once, like the REST 401
        if (err && window.BroBro && BroBro.again(401, err.message === "unauthorized" ? "Log in with BroBro again to use this" : err.message)) return;
        msg.textContent = err && err.message === "unauthorized"
          ? "BroBro didn't accept the connection, so your party and friends aren't shown here."
          : "Couldn't connect to BroBro.";
      });
      sock.on("presence", function (list) { state.presence = Array.isArray(list) ? list : []; debugShape("presence", list); window.__tbRenderPeople(); });
      // BroBro's friends list, if it sends one under any of these names (with offline friends in it)
      ["friends", "friends:list", "friends:state", "friend:list"].forEach(function (ev) {
        sock.on(ev, function (list) {
          var l = Array.isArray(list) ? list : list && Array.isArray(list.friends) ? list.friends : null;
          debugShape(ev, list); if (!l) return; state.friends = l; window.__tbRenderPeople();
        });
      });
      sock.on("party:state", function (p) {
        state.party = p || null; window.__tbRenderParty();
        renderMid(p);
        partyListeners.forEach(function (fn) { try { fn(p || null); } catch (e) {} });
        // a soil game plays on Soilguessr's own game page; any other party game is BroBro's
        var soil = window.SoilParty && SoilParty.isSoil(p);
        var page = soil && (p.kind === "soil-satellite" ? "satsoil" : p.kind === "soil-voicememo" ? "voicememo" : "game");
        if (soil && p.phase !== "lobby" && window.SoilRoute && SoilRoute.current() !== page) SoilRoute.go(page);
        // with BroBro's embed on, a party game opens BroBro's own round screen inside Soilguessr
        else if (!soil && p && p.phase && p.phase !== "lobby" && (window.SOILGUESSR_CONFIG || {}).brobroEmbed && window.SoilRoute && SoilRoute.current() !== "bb") SoilRoute.brobro("");
        // the party's game is the same one on both sites: say what it's playing
        msg.textContent = p && p.phase && p.phase !== "lobby"
          ? (soilName(p.kind) ? "Your party is in a Soilguessr game: " + soilName(p.kind) : "Your party is playing " + ((p.map && p.map.name) || "a game")) + (p.round ? " · round " + p.round : "") + "."
          : "";
      });
    }
    if (window.io) { start(); return; }
    var s = document.createElement("script");
    s.src = BROBRO + "/socket.io/socket.io.js";
    s.onload = start;
    s.onerror = function () { msg.textContent = "Couldn't reach BroBro."; };
    document.head.appendChild(s);
  }

  // The top bar's middle: brobro's game chips (map, mode, round) while the party plays, else the search bar.
  function renderMid(p) {
    var m = window.__tbMid;
    if (!m) return;
    var playing = !!(p && p.phase && p.phase !== "lobby");
    m.search.hidden = playing; m.chips.hidden = !playing;
    if (!playing) return;
    m.chips.textContent = "";
    var mode = p.lock || p.mode || (p.settings && (p.settings.lock || p.settings.mode));
    var MODES = { move: "Moving", nomove: "No move", nmpz: "NMPZ" };
    var total = p.rounds || p.totalRounds || (p.settings && p.settings.rounds);
    var soil = soilName(p.kind);
    [soil ? "Soilguessr: " + soil : p.map && p.map.name, soil ? null : mode ? (MODES[mode] || String(mode)) : null, p.round ? "Round " + p.round + (total ? " / " + total : "") : null]
      .forEach(function (t) { if (t && typeof t === "string") m.chips.appendChild(el("span", "chip", t)); });
  }
  // Soilguessr's games inside BroBro parties ("kind" on the party and on a friend's presence game)
  function soilName(kind) { return { "soil-classic": "Soil Classic", "soil-satellite": "Satellite Soil", "soil-voicememo": "Streetview Voice Memos" }[kind] || null; }

  // Start a party on BroBro's server: the same party BroBro shows, joinable from either site.
  // pages that draw the party themselves (the soil game page) hear every party:state (a fresh list for each page)
  var partyListeners = [];
  function emitAck(event, data) {
    return new Promise(function (ok, no) {
      var sock = window.__tbSocket;
      if (!sock || !sock.connected) { no(new Error("not_connected")); return; }
      sock.timeout(8000).emit(event, data, function (err, res) { if (err) no(err); else ok(res); });
    });
  }

  function mount() {
    if (!INGAME && !GUEST) {
      var top = el("header", "tb-top");
      var brand = el("a", "brand"); brand.href = "https://soilguessr.com"; brand.setAttribute("aria-label", "Soilguessr home page");
      var logo = document.createElement("img"); logo.src = "images/soilguessr-logo.svg"; logo.alt = "";
      brand.appendChild(logo);
      var mid = el("div", "mid");
      // the middle: a search bar, or the game's chips while the party is in a game
      var search = document.querySelector(".bar .search");
      if (!search) {
        search = el("form", "search"); search.setAttribute("role", "search"); search.action = "soil.html"; search.method = "get";
        search.appendChild(icon(I.search));
        var q = el("input"); q.type = "search"; q.name = "q"; q.placeholder = "Search for Maps and Satellite Data"; q.setAttribute("aria-label", q.placeholder);
        search.appendChild(q);
      }
      search.style.position = "relative";
      var chips = el("div", "chips"); chips.hidden = true;
      mid.appendChild(search); mid.appendChild(chips);
      window.__tbMid = { search: search, chips: chips };
      top.appendChild(brand); top.appendChild(mid); top.appendChild(bar);
      document.body.insertBefore(top, document.body.firstChild);
      document.body.classList.add("has-tb-top");
    } else {
      document.body.appendChild(bar);
    }
    if (menu) document.body.appendChild(menu);
    if (side) { document.body.appendChild(side); document.body.appendChild(tab); }
    if (!GUEST && window.BroBro) {
      var cached = BroBro.cachedUser(); if (cached) { setUser(cached); state.me = cached; }
      if (BroBro.hasToken()) BroBro.currentUser().then(function (u) { if (u) { setUser(u); state.me = u; } }).catch(function () {});
    }
    connect();
  }
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);

  window.SoilToolbar = {
    setUser: setUser,
    connected: function () { return !!(window.__tbSocket && window.__tbSocket.connected); },
    createParty: function (mapId) { return emitAck("party:create", { mapId: mapId }); },
    // Any of brobro's own socket events, answered like brobro's page expects: { ok, error }.
    emit: function (event, payload) {
      return emitAck(event, payload || {}).then(function (res) {
        if (res && res.ok === false) throw new Error(res.error || "BroBro said no.");
        return res;
      });
    },
    // BroBro's REST API with the Soilguessr token (e.g. /api/maps for the map list)
    api: function (path) {
      return fetch(BROBRO + path, { headers: { Authorization: "Bearer " + token() } }).then(function (r) {
        if (r.ok) return r.json();
        return r.json().catch(function () { return {}; }).then(function (b) {
          if (window.BroBro) BroBro.again(r.status, b.error);
          throw new Error(r.status === 401 ? (b.error || "BroBro didn't accept the Soilguessr login here.") : "BroBro said " + r.status);
        });
      });
    },
    party: function () { return state.party; },
    onParty: function (fn) { partyListeners.push(fn); }
  };
})();
