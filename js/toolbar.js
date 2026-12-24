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
  // someone in a game they joined with its party code, without a BroBro login: the pill, and a sidebar with just the
  // party (the host and the others in the game) and a Join button that signs them up with BroBro
  var GPARTY = false;
  try { GPARTY = !GUEST && !localStorage.getItem("soilguessr-token") && !!(window.SoilGuest && SoilGuest.me()); } catch (e) {}
  if (GPARTY) GUEST = true;
  var DARK_TOKENS = me_script && me_script.hasAttribute("data-dark-tokens");
  var SIDE_KEY = "soilguessr-sidebar";
  var INGAME = document.documentElement.hasAttribute("data-soil-ingame"); // a game, or the profile: the floating pill, no top bar
  // the home and profile pages dock the party and friends sidebar like BroBro: always open, no hide button, and the page stops at
  // its left edge. Narrow screens keep the slide-out sidebar.
  var DOCK = /^(landing|profile)$/.test(document.documentElement.getAttribute("data-soil-page") || "") && !!(window.matchMedia && matchMedia("(min-width: 821px)").matches);
  // BroBro's phone layout (its 820px breakpoint): the sidebar hides and a Players button in the bar opens it over the page
  var NARROW = window.matchMedia ? matchMedia("(max-width: 820px)") : { matches: false };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  // ---------- styles ----------
  var css = '' +
    // theme tokens for the bar, menu, sidebar, chat and texts: light like BroBro's light mode, dark #2a3046
    ':root{--tb-bg:#ffffff;--tb-fg:#00073a;--tb-muted:#5d6180;--tb-field:#fff4ee;--tb-line:#f0e0d6;--tb-hover:rgba(0,7,58,.06);--tb-bubble:#f3e9e2;--tb-scroll:#e3c9bb}' +
    ':root[data-theme="dark"]{--tb-bg:#2a3046;--tb-fg:#ffffff;--tb-muted:#aab1d9;--tb-field:#343b55;--tb-line:rgba(255,255,255,.12);--tb-hover:rgba(255,255,255,.12);--tb-bubble:#343b55;--tb-scroll:rgba(255,255,255,.22)}' +
    // thin scrollbars, as on BroBro (its main area and sidebar: scrollbar-width thin, line colour on a clear track)
    'html,body,.tb-side,.tb-chat .ch-m{scrollbar-width:thin;scrollbar-color:var(--tb-scroll) transparent}' +
    '.tb{position:fixed;top:max(8px,env(safe-area-inset-top,0px));right:max(12px,env(safe-area-inset-right,0px));z-index:40;display:flex;align-items:center;gap:4px;padding:5px 8px;background:var(--tb-bg);color:var(--tb-fg);border-radius:14px;box-shadow:0 6px 18px rgba(0,0,0,.28);font:600 14px/1 system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.tb button{display:grid;place-items:center;min-width:32px;height:32px;padding:0 6px;border:0;border-radius:9px;background:none;color:inherit;font:inherit;cursor:pointer}' +
    '.tb button:hover{background:var(--tb-hover)}' +
    '.tb button:focus-visible{outline:2px solid #ffb24a;outline-offset:1px}' +
    '.tb svg{width:17px;height:17px;display:block}' +
    '.tb .who{display:flex;align-items:center;gap:8px;padding:0 6px 0 4px}' +
    '.tb .who img,.tb .who .ph{width:28px;height:28px;border-radius:50%;object-fit:cover;background:#2a3170;border:2px solid #f4ad34}' +
    '.tb .who .ph{display:grid;place-items:center;font-size:12px;color:#fff}' +
    '.tb .who .nm{max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.tb .caret{width:12px;height:12px;opacity:.8}' +
    '.tb-menu{position:fixed;top:calc(max(8px,env(safe-area-inset-top,0px)) + 50px);right:max(12px,env(safe-area-inset-right,0px));z-index:41;min-width:220px;padding:6px;background:var(--tb-bg);color:var(--tb-fg);border-radius:14px;box-shadow:0 12px 30px rgba(0,0,0,.35);font:15px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.tb-menu a,.tb-menu button{display:block;width:100%;padding:10px 12px;border:0;border-radius:9px;background:none;color:inherit;font:inherit;text-align:left;text-decoration:none;cursor:pointer}' +
    '.tb-menu a:hover,.tb-menu button:hover,.tb-menu a:focus-visible,.tb-menu button:focus-visible{background:var(--tb-hover);outline:none}' +
    '.tb-menu hr{border:0;border-top:1px solid var(--tb-line);margin:6px 4px}' +
    '.tb-menu .danger{color:#ff8a80}' +
    '.tb-tab{position:fixed;top:calc(max(8px,env(safe-area-inset-top,0px)) + 54px);right:max(12px,env(safe-area-inset-right,0px));z-index:39;width:28px;height:28px;border:0;border-radius:50%;background:var(--tb-bg);color:var(--tb-fg);display:grid;place-items:center;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.25)}' +
    '.tb-tab svg{width:14px;height:14px}' +
    '.tb-side{position:fixed;top:0;right:0;bottom:0;z-index:38;width:min(280px,86vw);padding:calc(max(8px,env(safe-area-inset-top,0px)) + 92px) 14px 16px;background:var(--tb-bg);color:var(--tb-fg);box-shadow:-8px 0 24px rgba(0,0,0,.3);overflow-y:auto;font:14px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.tb-side .box{background:var(--tb-field);border:1px solid var(--tb-line);border-radius:14px;padding:12px 12px 10px;margin-bottom:14px}' +
    '.tb-side h4{margin:0 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--tb-muted)}' +
    '.tb-side .row{display:flex;align-items:center;gap:9px;padding:5px 2px}' +
    '.tb-side .row img,.tb-side .row .ph{width:30px;height:30px;border-radius:50%;object-fit:cover;background:#2a3170;border:2px solid #f4ad34;flex:none;display:grid;place-items:center;font-size:12px}' +
    '.tb-side .row.off img,.tb-side .row.off .ph{border-color:#5b6290;opacity:.7}' +
    '.tb-side .row .t{min-width:0;flex:1}' +
    '.tb-side .row .n{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.tb-side .row .n small{font-weight:400;color:var(--tb-muted)}' +
    '.tb-side .row .s{font-size:12px;color:var(--tb-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.tb-side .chip{font-size:11px;padding:2px 7px;border-radius:999px;background:#3a3410;color:#ffd75e;font-weight:700}' +
    '.tb-side .chip.g{background:var(--tb-field);color:var(--tb-muted)}' +
    '.tb-side .chat-b{position:relative;flex:none;width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:var(--tb-muted);display:grid;place-items:center;cursor:pointer}.tb-side .chat-b:hover,.tb-side .chat-b.on{background:var(--tb-hover);color:var(--tb-fg)}' +
    '.tb-side .chat-b .n,.tb-tab[data-unread]:not([data-unread=""])::after{position:absolute;top:-4px;right:-4px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:#e5484d;color:#fff;font:700 10px/16px system-ui,sans-serif;text-align:center}' +
    '.tb-tab[data-unread]:not([data-unread=""])::after{content:attr(data-unread)}' +
    '.tb-chat{margin:0 0 12px;border:1px solid var(--tb-line);border-radius:12px;background:var(--tb-field);display:flex;flex-direction:column;overflow:hidden}' +
    '.tb-chat[hidden]{display:none!important}' + // BroBro's friend chat only while a conversation is open (some pages have no [hidden] rule)
    '.tb-chat .ch-h{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--tb-line)}' +
    '.tb-chat .ch-t{display:flex;align-items:center;gap:8px;flex:1;min-width:0}.tb-chat .ch-t img,.tb-chat .ch-t .ph{width:24px;height:24px;border-radius:50%;flex:none;display:grid;place-items:center;font-size:11px;background:#2a3170}' +
    '.tb-chat .ch-s{font-size:11px;color:var(--tb-muted)}.tb-chat .ch-s.on{color:#46c46e}' +
    '.tb-chat .ch-x{border:0;background:none;color:var(--tb-muted);font-size:20px;line-height:1;cursor:pointer;padding:0 4px}' +
    '.tb-chat .ch-m{height:220px;overflow-y:auto;padding:8px 10px;display:flex;flex-direction:column;gap:4px}' +
    '.tb-chat .ch-e{color:var(--tb-muted);font-size:13px;margin:auto;text-align:center}.tb-chat .ch-d{align-self:center;font-size:11px;color:var(--tb-muted);margin:6px 0 2px}' +
    '.tb-chat .ch-r{display:flex;flex-direction:column;max-width:85%}.tb-chat .ch-r.mine{align-self:flex-end;align-items:flex-end}' +
    '.tb-chat .ch-r .b{padding:6px 10px;border-radius:14px;background:var(--tb-bubble);font-size:13px;overflow-wrap:anywhere;white-space:pre-wrap}.tb-chat .ch-r.mine .b{background:#f4ad34;color:#1a1d33}' +
    '.tb-chat .ch-r time{font-size:10px;color:var(--tb-muted);margin:1px 4px}' +
    '.tb-chat .ch-f{display:flex;gap:6px;padding:8px;border-top:1px solid var(--tb-line)}.tb-chat .ch-f input{flex:1;min-width:0;padding:7px 10px;border-radius:8px;border:1px solid var(--tb-line);background:var(--tb-field);color:var(--tb-fg);font:14px system-ui,sans-serif}' +
    '.tb-chat .ch-f button{padding:7px 12px;border:0;border-radius:8px;background:#f4ad34;color:#1a1d33;font:700 13px system-ui,sans-serif;cursor:pointer}' +
    '.tb-tiles{position:fixed;left:max(12px,env(safe-area-inset-left,0px));bottom:max(12px,env(safe-area-inset-bottom,0px));z-index:60;display:flex;flex-direction:column;gap:6px;max-width:min(320px,calc(100vw - 24px))}' +
    '.tb-tile{display:flex;align-items:center;gap:8px;padding:8px 12px;border:0;border-radius:12px;background:var(--tb-bg);color:var(--tb-fg);box-shadow:0 6px 18px rgba(0,0,0,.3);text-align:left;cursor:pointer;font:13px system-ui,sans-serif}' +
    '.tb-tile img,.tb-tile .ph{width:32px;height:32px;border-radius:50%;flex:none;display:grid;place-items:center;background:#2a3170}.tb-tile span{display:flex;flex-direction:column;min-width:0}.tb-tile span span{color:var(--tb-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.tb-side .join{flex:none;padding:4px 10px;border:0;border-radius:8px;background:#f4ad34;color:#1a1d33;font:700 12px system-ui,sans-serif;cursor:pointer}' +
    '.tb-side .invite{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px;padding-top:10px;border-top:1px solid var(--tb-line)}' +
    '.tb-side .invite .code{display:flex;gap:8px;align-items:baseline;margin-right:auto}.tb-side .invite .code span{color:var(--tb-muted);font-size:12px}' +
    '.tb-side .invite .code b{font:800 18px ui-monospace,Consolas,monospace;letter-spacing:.14em}' +
    '.tb-side .invite .msg{flex-basis:100%;margin:0;font-size:12px}.tb-side .invite .msg:empty{display:none}' +
    // the party chat
    '.tb-side .pchat{flex-basis:100%;width:100%;margin-top:10px;padding-top:10px;border-top:1px solid var(--tb-line)}' +
    // a set height (it never grows), and the text fades out at the top as it scrolls
    '.tb-side .pc-list{height:150px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;margin-bottom:8px;padding-top:14px;font-size:13px;line-height:1.35;overflow-wrap:anywhere;' +
      '-webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 26px);mask-image:linear-gradient(to bottom,transparent 0,#000 26px)}' +
    '.tb-side .pc-list>:first-child{margin-top:auto}' +
    '.tb-side .pc-list .msg{margin:0;font-size:12px}.tb-side .pc-m b{color:var(--tb-muted);font-weight:700}.tb-side .pc-m.me b{color:#f4ad34}' +
    '.tb-side .pc-m{display:flex;align-items:flex-start;gap:7px}.tb-side .pc-t{flex:1;min-width:0}' +
    '.tb-side .pc-m img,.tb-side .pc-m .ph{width:22px;height:22px;flex:none;border-radius:50%;object-fit:cover;background:#2a3170;display:grid;place-items:center;font-size:10px;color:#fff}' +
    '.tb-side .pc-at{flex:none;margin-left:4px;color:var(--tb-muted);font-size:11px;font-variant-numeric:tabular-nums;white-space:nowrap}' +
    '.tb-side .pc-form{display:flex;gap:6px}.tb-side .pc-form input{flex:1;min-width:0;padding:7px 11px;border:1px solid var(--tb-line);border-radius:999px;background:var(--tb-field);color:var(--tb-fg);font:inherit;font-size:13px}' +
    '.tb-side .leave{width:100%;margin-top:8px;padding:8px;border:1px solid var(--tb-line);border-radius:10px;background:var(--tb-bg);color:var(--tb-fg);font:700 14px system-ui,sans-serif;cursor:pointer}' +
    '.tb-side .find{position:relative;margin-bottom:14px}' +
    '.tb-side .find input{width:100%;padding:9px 12px 9px 32px;border:1px solid var(--tb-line);border-radius:999px;background:var(--tb-field);color:var(--tb-fg);font:inherit}' +
    '.tb-side .find svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);width:14px;height:14px;color:var(--tb-muted)}' +
    '.tb-side .off-t{display:flex;align-items:center;gap:6px;width:100%;margin-top:6px;padding:6px 2px;border:0;background:none;color:var(--tb-muted);font:700 12px system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;cursor:pointer}' +
    '.tb-side .msg{margin:0;color:var(--tb-muted);font-size:13px}' +
    'header.bar{padding-right:calc(max(16px,env(safe-area-inset-right,0px)) + 250px)!important}' +
    '.mark{display:none!important}' +
    (INGAME ? 'header.bar{display:none!important}' : '') +
    // in a game the pill and the sidebar sit above the game's own bars (Wikipedia Duels' top bar leaves room: --tb-w)
    'html[data-soil-ingame] .tb,html[data-soil-ingame] .tb-menu{z-index:130}html[data-soil-ingame] .tb-side{z-index:125}html[data-soil-ingame] .tb-tab{z-index:126}' +
    '.theme-toggle{display:none!important}' +
    '@media (max-width:600px){.tb .who .nm{display:none}header.bar{padding-right:calc(max(16px,env(safe-area-inset-right,0px)) + 150px)!important}}' +
    // phones, as BroBro does it at 820px: no edge tab, a Players button opens the sidebar over the page; the name hides
    '.tb .pl{display:none}' +
    '@media (max-width:820px){' +
      '.tb .pl{display:grid;position:relative;margin-left:2px;padding:0 12px;border:1px solid var(--tb-line);border-radius:9px;font:700 14px/1 system-ui,-apple-system,"Segoe UI",sans-serif}' +
      '.tb .pl[aria-expanded="true"]{background:var(--tb-hover)}' +
      '.tb .pl[data-unread]:not([data-unread=""])::after{content:attr(data-unread);position:absolute;top:-6px;right:-6px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:#e5484d;color:#fff;font:700 10px/16px system-ui,sans-serif;text-align:center}' +
      '.tb-tab{display:none!important}' +
      '.tb .who .nm{display:none}' +
      '.tb-side{width:min(300px,100vw)}' +
      // in a game the pill is all there is: drop full screen and the theme (BroBro hides its theme button while playing)
      'html[data-soil-ingame] .tb .fs,html[data-soil-ingame] .tb .th{display:none}' +
      // the game's chips move left of the pill and wrap, instead of sitting under it in the middle
      'html[data-soil-ingame] .chips{left:max(10px,env(safe-area-inset-left,0px))!important;right:auto!important;transform:none!important;max-width:calc(100vw - 210px)!important;flex-wrap:wrap!important;justify-content:flex-start!important;gap:4px!important}' +
      'html[data-soil-ingame] .chips .chip{font-size:12px;padding:4px 9px}' +
    '}';
  // Outside a game the tools sit in a full-width navy top bar, like brobro's: brand on the left, the
  // page's search (or a game's chips) in the middle, theme and account on the right. In a game
  // (<html data-soil-ingame>) they float as the pill instead.
  if (!INGAME && !GUEST) css +=
    '.tb-top{position:fixed;top:0;left:0;right:0;z-index:40;height:48px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;padding:env(safe-area-inset-top,0px) max(14px,env(safe-area-inset-right,0px)) 0 max(14px,env(safe-area-inset-left,0px));background:var(--tb-bg);color:var(--tb-fg);box-shadow:0 1px 0 var(--tb-line)}' +
    '.tb-top .brand{display:flex;align-items:center;gap:8px;justify-self:start;color:inherit;text-decoration:none;font:800 17px/1 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:-.01em}' +
    '.tb-top .brand img{height:30px;width:auto;display:block}' +
    '.tb-top .brand .round{display:none}' +
    '.tb-top .mid{min-width:0;display:flex;justify-content:center}' +
    '.tb-top .mid .search{flex:none!important;width:min(340px,38vw);margin:0!important}' +
    '.tb-top .mid .search input{background:var(--tb-field)!important;border-color:var(--tb-line)!important;color:var(--tb-fg)!important;padding:6px 12px 6px 32px!important;font-size:.85rem!important}' +
    '.tb-top .mid .search input::placeholder{color:var(--tb-muted)!important}' +
    '.tb-top .mid .search svg{color:var(--tb-muted)!important}' +
    '.tb-top .tb button:hover{background:var(--tb-hover)}' +
    
    
    '.tb-top .mid .search svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);width:14px;height:14px}' +
    '.tb-top .mid .search input{width:100%;border:1px solid;border-radius:999px;font:inherit}' +
    '.tb-top .chips{display:flex;gap:8px;flex-wrap:nowrap;overflow:hidden}' +
    '.tb-top .chip{padding:5px 12px;border:1px solid var(--tb-line);border-radius:999px;background:var(--tb-field);color:var(--tb-fg);font:700 13px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;white-space:nowrap}' +
    '.tb-top .tb{position:static;justify-self:end;background:none;box-shadow:none;padding:0;color:inherit}' +
    '.tb-top .tb .fs{display:none}' +
    '.tb-top~.tb-menu{top:calc(env(safe-area-inset-top,0px) + 52px)}' +
    '.tb-top~.tb-tab{top:calc(env(safe-area-inset-top,0px) + 58px)}' +
    '.tb-top~.tb-side{padding-top:calc(env(safe-area-inset-top,0px) + 96px)}' +
    'body.has-tb-top{padding-top:calc(48px + env(safe-area-inset-top,0px))}' +
    'html.tb-docked,html.tb-docked body{overflow:hidden}html.tb-docked body{position:fixed;top:0;left:0;bottom:0;right:280px;overflow-y:auto;overflow-x:hidden}html.tb-docked .tb-side{width:280px;box-shadow:none;border-left:1px solid var(--tb-line)}html.tb-docked .tb-tab{display:none}' +
    'body.has-tb-top>.bar,body.has-tb-top header.bar{display:none!important}' +
    // a BroBro game framed in Soilguessr (bb.html, e.g. the daily map): no Soilguessr bar round it, just the icon pill
    // at the top right and the game's chips (mode, round, score) floating over the game, like the soil game pages
    'html.bb-ingame .tb-top{background:none;box-shadow:none;pointer-events:none}' +
    'html.bb-ingame .tb-top .brand{visibility:hidden}' +
    'html.bb-ingame .tb-top .mid,html.bb-ingame .tb-top .tb{pointer-events:auto}' +
    'html.bb-ingame .tb-top .tb{background:var(--tb-bg);border-radius:14px;box-shadow:0 6px 18px rgba(0,0,0,.28);padding:5px 8px}' +
    'html.bb-ingame .tb-top .chip{box-shadow:0 2px 8px rgba(0,0,0,.25)}' +
    'html.bb-ingame body.has-tb-top{padding-top:0}' +
    // phones: the logo crops to its pin (BroBro shows just its round mark), the search takes the room that's left,
    // and the sidebar opens under the bar like BroBro's
    '@media (max-width:820px){' +
      '.tb-top{grid-template-columns:auto minmax(0,1fr) auto;gap:8px;padding-left:max(10px,env(safe-area-inset-left,0px));padding-right:max(10px,env(safe-area-inset-right,0px))}' +
      // phones: the site icon in a circle with a white border, instead of the full logo
      '.tb-top .brand img.full{display:none}' +
      // the ring: thin and light, a shade off the search bar's outline
      // zoomed in on the icon's pin, the pin's middle (63.5, 58.5 of the 128px icon) at the circle's centre
      '.tb-top .brand .round{display:block;width:34px;height:34px;border-radius:50%;background:url(favicon.png) calc(16px - 42.24px * 63.5 / 128) calc(16px - 42.24px * 58.5 / 128)/132% no-repeat;border:1px solid #e8d6cb;box-sizing:border-box}' +
      ':root[data-theme="dark"] .tb-top .brand .round{border-color:rgba(255,255,255,.2)}' +
      '.tb-top .mid{justify-content:stretch}.tb-top .mid .search{width:100%}' +
      '.tb-top .tb{gap:2px}' +
      '.tb-top~.tb-side{top:calc(48px + env(safe-area-inset-top,0px));padding-top:14px;z-index:45}' +
    '}';
  if (DARK_TOKENS) css +=
    ':root[data-theme="dark"]{--card:#2a3046;--ink:#eef1f8;--muted:#a9b0c6;--line:var(--tb-line);--field:#343b55;color-scheme:dark}' +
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
  if (!root.getAttribute("data-theme")) root.setAttribute("data-theme", store.get("soilguessr-theme") || "dark"); // dark by default
  var mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function isDark() { var t = root.getAttribute("data-theme"); return t ? t === "dark" : !!(mq && mq.matches); }
  var themeBtn = el("button", "th"); themeBtn.type = "button";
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
  // a guest: their name in the corner; pressing it joins BroBro (BroBro's sign-up, then back to Soilguessr)
  function joinBroBro() { if (window.BroBro && BroBro.logIn) BroBro.logIn(); }
  if (GPARTY) {
    var gme = SoilGuest.me();
    who = el("button", "who"); who.type = "button"; who.title = "Join BroBro to keep your games"; who.setAttribute("aria-label", who.title);
    faceSlot = el("span"); faceSlot.appendChild(face({ username: gme.username }));
    nameEl = el("span", "nm", gme.username);
    who.appendChild(faceSlot); who.appendChild(nameEl);
    who.addEventListener("click", joinBroBro);
    bar.appendChild(who);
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
    '.tb-dlg{border:0;border-radius:16px;padding:20px;width:min(360px,92vw);background:var(--tb-bg);color:var(--tb-fg);box-shadow:0 20px 50px rgba(0,0,0,.45);font:15px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.tb-dlg::backdrop{background:rgba(5,8,30,.55)}' +
    '.tb-dlg h3{margin:0 0 12px;font-size:1.1rem}' +
    '.tb-dlg label{display:block;margin:10px 0 4px;font-size:.85rem;color:#c9cff0}' +
    '.tb-dlg input[type=password],.tb-dlg input[type=email]{width:100%;padding:9px 12px;border:1px solid var(--tb-line);border-radius:10px;background:var(--tb-field);color:var(--tb-fg);font:inherit}' +
    '.tb-dlg .acts{display:flex;gap:8px;justify-content:flex-end;margin-top:16px;flex-wrap:wrap}' +
    '.tb-dlg .acts button{padding:8px 14px;border-radius:10px;border:1px solid var(--tb-line);background:none;color:var(--tb-fg);font:700 14px system-ui,sans-serif;cursor:pointer}' +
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
  // done(): called after the picture is changed or removed (the profile page redraws with it)
  function pictureDialog(done) {
    done = typeof done === "function" ? done : function () {};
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
          rm.closest("dialog").close(); done();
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
        done();
      });
    });
  }

  function setUser(u) {
    if (!u || GUEST) return;
    nameEl.textContent = u.username || "You";
    faceSlot.textContent = ""; faceSlot.appendChild(face(u));
  }

  // ---------- the sidebar: your party and friends, from brobro ----------
  var side = null, tab = null, plBtn = null, partyBox, findIn, onList, offBtn, offList, msg, chatDock;
  var state = { me: null, party: null, presence: [], showOff: false, query: "", socket: null };

  // ---------- chat with friends: BroBro's own chat (same server events as its app.js), so a
  // conversation is the same one on both sites. Kept on window so it survives route.js page swaps. ----------
  var chat = window.__tbChat || (window.__tbChat = { open: false, with: null, unread: {}, threads: {} });
  var chatEls = {};
  function ack(ev, payload) {
    return new Promise(function (resolve) {
      if (!state.socket) { resolve(null); return; }
      var done = false, t = setTimeout(function () { if (!done) { done = true; resolve(null); } }, 8000);
      state.socket.emit(ev, payload || {}, function (res) { if (done) return; done = true; clearTimeout(t); resolve(res && res.ok ? res : null); });
    });
  }
  function friendById(id) { for (var i = 0; i < state.presence.length; i++) { var p = state.presence[i]; if (p.id === id && p.rel === "friend") return p; } return null; }
  function buildChat() {
    var d = el("div", "tb-chat"); d.hidden = true;
    var head = el("div", "ch-h"); var title = el("div", "ch-t");
    var x = el("button", "ch-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Close chat");
    x.addEventListener("click", function () { closeChat(); });
    head.appendChild(title); head.appendChild(x);
    var msgs = el("div", "ch-m");
    var form = el("form", "ch-f"); var inp = el("input"); inp.type = "text"; inp.maxLength = 500; inp.placeholder = "Message"; inp.setAttribute("aria-label", "Message");
    var send = el("button", "", "Send"); send.type = "submit";
    form.appendChild(inp); form.appendChild(send);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = inp.value.trim(); if (!text || !chat.with) return;
      inp.value = "";
      ack("chat:send", { userId: chat.with, text: text }).then(function (r) { if (!r) inp.value = text; }); // keep it to try again
    });
    inp.addEventListener("keydown", function (e) { if (e.key === "Escape") closeChat(); });
    d.appendChild(head); d.appendChild(msgs); d.appendChild(form);
    chatEls = { dock: d, title: title, msgs: msgs, input: inp };
    return d;
  }
  function renderChatMsgs() {
    var box = chatEls.msgs; if (!box) return;
    var list = chat.threads[chat.with]; box.textContent = "";
    if (!list) { box.appendChild(el("p", "ch-e", "Loading…")); return; }
    if (!list.length) { box.appendChild(el("p", "ch-e", "No messages yet. Say hi!")); return; }
    var lastDay = "";
    list.forEach(function (m) {
      var d = new Date(m.at), day = d.toDateString();
      if (day !== lastDay) { box.appendChild(el("div", "ch-d", day === new Date().toDateString() ? "Today" : d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))); lastDay = day; }
      var mine = state.me && m.from === state.me.id;
      var row = el("div", "ch-r " + (mine ? "mine" : "theirs"));
      row.appendChild(el("span", "b", m.text)); row.appendChild(el("time", "", d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })));
      box.appendChild(row);
    });
    box.scrollTop = box.scrollHeight;
  }
  function renderChat() {
    if (!chatEls.dock) return;
    var total = 0; for (var k in chat.unread) total += chat.unread[k] || 0;
    var badge = total ? (total > 99 ? "99+" : String(total)) : "";
    if (tab) tab.setAttribute("data-unread", badge);
    if (plBtn) plBtn.setAttribute("data-unread", badge);
    var f = chat.with && friendById(chat.with);
    if (chat.open && !f && state.presence.length) { chat.open = false; chat.with = null; }
    chatEls.dock.hidden = !(chat.open && f);
    if (chatEls.dock.hidden) return;
    chatEls.title.textContent = ""; chatEls.title.appendChild(face(f));
    chatEls.title.appendChild(el("b", "", f.username));
    chatEls.title.appendChild(el("span", "ch-s " + (f.status === "offline" ? "off" : "on"), f.status === "offline" ? "offline" : "online"));
    renderChatMsgs();
  }
  function openChat(id) {
    if (!id) return;
    chat.open = true; chat.with = id; delete chat.unread[id];
    if (side && side.hidden && tab) tab.click(); // small screens: the chat is in the pop-out
    if (window.__tbRenderPeople) window.__tbRenderPeople();
    renderChat();
    ack("chat:open", { userId: id }).then(function (r) {
      if (r && chat.with === id) { chat.threads[id] = r.messages || []; renderChatMsgs(); }
      else if (!r && chat.with === id && !chat.threads[id]) { chat.threads[id] = []; renderChatMsgs(); }
      if (chat.with === id && chatEls.input) chatEls.input.focus();
    });
  }
  function closeChat() { chat.open = false; chat.with = null; renderChat(); if (window.__tbRenderPeople) window.__tbRenderPeople(); }
  function chatGotMessage(data) {
    if (!data || !data.message) return;
    var other = data["with"], m = data.message, list = chat.threads[other];
    if (list && !list.some(function (x) { return x.at === m.at && x.from === m.from; })) list.push(m);
    var isOpen = chat.open && chat.with === other;
    if (!(state.me && m.from === state.me.id)) {
      if (isOpen && !document.hidden) { if (state.socket) state.socket.emit("chat:read", { userId: other }); }
      else {
        chat.unread[other] = (chat.unread[other] || 0) + 1;
        if (!isOpen) showText(other, data.username, m.text);
        if (window.__tbRenderPeople) window.__tbRenderPeople();
      }
    }
    renderChat();
  }
  // a text on screen for a few seconds (three at most), like BroBro's: click it to answer
  function showText(id, username, text) {
    var box = document.querySelector(".tb-tiles");
    if (!box) { box = el("div", "tb-tiles"); document.body.appendChild(box); }
    var t = el("button", "tb-tile"); t.type = "button";
    t.appendChild(face(friendById(id) || { username: username }));
    var s = el("span"); s.appendChild(el("b", "", username || "A friend")); s.appendChild(el("span", "", text)); t.appendChild(s);
    t.addEventListener("click", function () { t.remove(); openChat(id); });
    box.appendChild(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(function () { t.remove(); }, 7000);
  }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && chat.open && chat.with && state.socket) state.socket.emit("chat:read", { userId: chat.with });
  });
  if (!GUEST || GPARTY) {
    side = el("aside", "tb-side"); side.setAttribute("aria-label", "Party and friends");
    partyBox = el("div", "box");
    var find = el("div", "find"); find.appendChild(icon(I.search));
    findIn = el("input"); findIn.type = "search"; findIn.placeholder = "Find players"; findIn.setAttribute("aria-label", "Find players");
    find.appendChild(findIn);
    var onHead = el("h4"); onList = el("div");
    offBtn = el("button", "off-t"); offBtn.type = "button"; offList = el("div"); offList.hidden = true;
    msg = el("p", "msg");
    if (GPARTY) side.appendChild(partyBox); // a guest: the party only (no friends or chat without a BroBro account)
    else {
      chatDock = buildChat();
      side.appendChild(partyBox); side.appendChild(chatDock); side.appendChild(find); side.appendChild(onHead); side.appendChild(onList); side.appendChild(offBtn); side.appendChild(offList); side.appendChild(msg);
    }
    findIn.addEventListener("input", function () { state.query = findIn.value.trim().toLowerCase(); renderPeople(); });
    offBtn.addEventListener("click", function () { state.showOff = !state.showOff; renderPeople(); });

    tab = el("button", "tb-tab"); tab.type = "button";
    function setSide(open) {
      side.hidden = !open; tab.textContent = ""; tab.appendChild(icon(open ? I.right : I.left));
      tab.setAttribute("aria-label", open ? "Hide party and friends" : "Show party and friends");
      tab.setAttribute("aria-expanded", String(open));
      tab.style.right = open ? "calc(min(280px,86vw) + 6px)" : "";
      if (plBtn) plBtn.setAttribute("aria-expanded", String(open));
      // a phone's Players toggle doesn't change what a wide screen remembers
      if (!NARROW.matches) store.set(SIDE_KEY, open ? "open" : "closed");
    }
    tab.addEventListener("click", function () { setSide(side.hidden); });
    plBtn = el("button", "pl", "Players"); plBtn.type = "button"; plBtn.setAttribute("aria-label", "Party and friends");
    plBtn.addEventListener("click", function () { setSide(side.hidden); });
    bar.appendChild(plBtn);
    // a tap on the page outside the sidebar closes it on a phone, like a menu
    document.addEventListener("pointerdown", function (e) {
      if (!NARROW.matches || side.hidden || DOCK) return;
      if (side.contains(e.target) || plBtn.contains(e.target) || (menu && menu.contains(e.target))) return;
      if (e.target.closest && e.target.closest(".tb-tiles,.tb-dlg,dialog")) return;
      setSide(false);
    });
    if (DOCK) { side.hidden = false; tab.hidden = true; document.documentElement.classList.add("tb-docked"); }
    else { document.documentElement.classList.remove("tb-docked"); setSide(!NARROW.matches && (GPARTY || store.get(SIDE_KEY) === "open")); }

    function row(u, sub, off, extra) {
      var r = el("div", "row" + (off ? " off" : ""));
      if (u.id && window.SoilRoute && !u.guest && !GPARTY) { r.tabIndex = 0; r.setAttribute("role", "link"); r.title = "Open " + (u.username || "") + "'s profile"; r.style.cursor = "pointer";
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
      if (soilName(g.kind, g.settings)) parts.push("Soilguessr: " + soilName(g.kind, g.settings));
      else if (g.map || g.mapName) parts.push(g.map && g.map.name ? g.map.name : (g.mapName || g.map));
      if (g.round) parts.push("Round " + g.round + (g.rounds ? "/" + g.rounds : ""));
      return parts.filter(function (x) { return typeof x === "string"; }).join(" · ");
    }
    // ----- party chat: the game's players talk through its room (js/soil-host.js); a chime for others' messages -----
    var pchat = null;
    function myChatId() { var g = soilGame(); return state.me ? state.me.id : GPARTY && SoilGuest.me() ? SoilGuest.me().id : g ? g.c.hostId : null; }
    function chatList() {
      if (!pchat || !window.SoilHost || !SoilHost.chatLog) return;
      var list = pchat.firstChild, log = SoilHost.chatLog(), mine = myChatId();
      list.textContent = "";
      // each message: the sender's name and words, and the time it was sent on the right
      log.forEach(function (m) {
        var r = el("div", "pc-m" + (m.id === mine ? " me" : ""));
        var body = el("div", "pc-t"); body.appendChild(el("b", "", m.name + " ")); body.appendChild(el("span", "", m.text)); r.appendChild(body);
        var d = new Date(m.at || Date.now());
        r.appendChild(el("time", "pc-at", d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })));
        list.appendChild(r);
      });
      list.scrollTop = list.scrollHeight;
    }
    function partyChat() {
      if (!pchat) {
        pchat = el("div", "pchat");
        var list = el("div", "pc-list"), form = el("form", "pc-form"), inp = el("input"), sendB = el("button", "join", "Send");
        inp.type = "text"; inp.maxLength = 300; inp.placeholder = "Message the party"; inp.setAttribute("aria-label", "Message the party"); sendB.type = "submit";
        form.appendChild(inp); form.appendChild(sendB); pchat.appendChild(list); pchat.appendChild(form);
        form.addEventListener("submit", function (e) { e.preventDefault(); if (window.SoilHost && SoilHost.chat && SoilHost.chat(inp.value)) inp.value = ""; });
      }
      // hear new messages (once per page: the last page's listener is dropped)
      if (window.SoilHost && SoilHost.onChat && !pchat.hooked) {
        pchat.hooked = true;
        if (window.__tbChatOff) try { window.__tbChatOff(); } catch (e) {}
        window.__tbChatOff = SoilHost.onChat(function (m) { chatList(); if (m && m.id !== myChatId()) chime(); });
      }
      chatList();
      return pchat;
    }
    function chime() {
      try {
        var A = window.__tbAudio || (window.__tbAudio = new (window.AudioContext || window.webkitAudioContext)());
        if (A.state === "suspended") A.resume();
        var o = A.createOscillator(), gn = A.createGain(), t0 = A.currentTime;
        o.type = "sine"; o.frequency.setValueAtTime(880, t0); o.frequency.setValueAtTime(1320, t0 + 0.09);
        gn.gain.setValueAtTime(0.0001, t0); gn.gain.exponentialRampToValueAtTime(0.22, t0 + 0.02); gn.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
        o.connect(gn); gn.connect(A.destination); o.start(t0); o.stop(t0 + 0.4);
      } catch (e) {}
    }
    // browsers only play sound after a tap: get the audio ready on the first one
    document.addEventListener("pointerdown", function () { try { var A = window.__tbAudio || (window.__tbAudio = new (window.AudioContext || window.webkitAudioContext)()); if (A.state === "suspended") A.resume(); } catch (e) {} }, { once: true });
    // the Soilguessr game running in this tab (hosted here, or joined), for the players who came with its party code
    function soilGame() { var s = window.SoilHost && SoilHost.session(); var c = s && s.current && s.current(); return c ? { s: s, c: c, hosting: !!(s.invite && !s.direct) } : null; }
    function chipBtn(text, fn) { var b = el("button", "join", text); b.type = "button"; b.addEventListener("click", function (e) { e.stopPropagation(); fn(b); }); return b; }
    window.__tbRenderParty = function () {
      partyBox.textContent = "";
      var p = state.party, g = soilGame(), you = state.me || (GPARTY ? SoilGuest.me() : null);
      // a guest: the game's players, the host first; their own row's Join signs them up with BroBro and comes back here
      if (GPARTY) {
        partyBox.hidden = false;
        partyBox.appendChild(el("h4", "", "Party"));
        var gm = g ? g.c.members || [] : [];
        if (!gm.length) partyBox.appendChild(el("p", "msg", "Connecting to the host…"));
        gm.slice().sort(function (a, b) { return (b.id === g.c.hostId) - (a.id === g.c.hostId); }).forEach(function (m) {
          var chips = [], mine = you && m.id === you.id;
          if (m.id === g.c.hostId) chips.push(el("span", "chip", "host"));
          else if (m.guest && !mine) chips.push(el("span", "chip", "guest"));
          if (mine) chips.push(chipBtn("Join", joinBroBro)); // BroBro's sign up, then back to Soilguessr
          var r = row(m, mine ? "Guest: join BroBro to keep your games" : "", false, chips);
          if (mine) {
            r.querySelector(".n").appendChild(el("small", "", " (you)"));
            // your own name joins BroBro too
            r.tabIndex = 0; r.setAttribute("role", "button"); r.style.cursor = "pointer"; r.title = "Join BroBro";
            r.addEventListener("click", joinBroBro); r.addEventListener("keydown", function (e) { if (e.key === "Enter") joinBroBro(); });
          }
          partyBox.appendChild(r);
        });
        if (g && g.c.code) partyBox.appendChild(partyChat());   // the party chat, once the game has a party code
        var out = el("button", "leave", "Leave game"); out.type = "button";
        out.addEventListener("click", function () { if (g) g.s.emit("party:leave"); if (window.SoilHost && g && g.s.stop) g.s.stop(); SoilGuest.clear(); location.href = "/"; });
        partyBox.appendChild(out);
        return;
      }
      partyBox.hidden = false;
      partyBox.appendChild(el("h4", "", "Your party"));
      (p ? p.members || [] : you ? [you] : []).forEach(function (m) {
        var chips = [];
        if (p && m.id === p.hostId) chips.push(el("span", "chip", "host"));
        if (p && p.phase === "round") chips.push(el("span", "chip g", m.guessed ? "guessed" : "guessing…"));
        partyBox.appendChild(row(m, "", false, chips));
      });
      // players in this tab's Soilguessr game who came with its party code
      if (g) (g.c.members || []).forEach(function (m) {
        if (!(m.guest || m.viaCode) || (p && (p.members || []).some(function (x) { return x.id === m.id; }))) return;
        if (state.me && m.id === state.me.id) return;
        partyBox.appendChild(row(m, "", false, m.id === g.c.hostId ? [el("span", "chip", "host")] : m.guest ? [el("span", "chip", "guest")] : []));
      });
      // Invite friends: the party code for the Soilguessr game this tab hosts (anyone can join with it, no BroBro needed)
      var mayInvite = !p || !state.me || p.hostId === state.me.id;
      if (mayInvite) {
        var inv = el("div", "invite");
        if (g && g.hosting && g.c.code) {
          var code = el("div", "code"); code.appendChild(el("span", "", "Party code")); code.appendChild(el("b", "", g.c.code.toUpperCase()));
          inv.appendChild(code);
          inv.appendChild(chipBtn("Copy link", function (b) {
            // the game's preview page (p/<game>.html): texted into a chat, the link shows the game's picture and name,
            // and opening it goes on to the join page with the code
            var game = g.c.kind === "soil-classic" && g.c.settings && g.c.settings.vs ? "soil-duel" : g.c.kind;
            var link = /^soil-[a-z]+$/.test(game || "") ? location.origin + "/p/" + game + ".html#" + g.c.code : location.origin + "/#join/" + g.c.code;
            var done = function () { b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy link"; }, 1500); };
            try { navigator.clipboard.writeText(link).then(done, function () { window.prompt("Party link", link); }); } catch (x) { window.prompt("Party link", link); }
          }));
        } else {
          inv.appendChild(chipBtn("Invite friends", function (b) {
            if (!(g && g.hosting)) { inviteMsg.textContent = "Open a Soilguessr game (Wikipedia Duels, Soil Classic…) first: its lobby makes the code."; return; }
            b.disabled = true; b.textContent = "Making a code…";
            SoilHost.invite().then(function () { window.__tbRenderParty(); }, function (e) { b.disabled = false; b.textContent = "Invite friends"; inviteMsg.textContent = e.message || "Couldn't make a code."; });
          }));
        }
        if (g && g.c.code) inv.appendChild(partyChat()); // the party chat, once a code is made, above Close party
        // Close party: ends this tab's game for everyone in it (leaving the page keeps it going for the others)
        if (g && g.hosting && ((g.c.members || []).length > 1 || g.c.code)) {
          var closeB = el("button", "leave", "Close party"); closeB.type = "button";
          closeB.addEventListener("click", function () {
            if (!SoilHost.closeParty()) return;
            var here = (window.SoilRoute && SoilRoute.current()) || document.documentElement.getAttribute("data-soil-page");
            if (here !== "landing") { if (window.SoilRoute) SoilRoute.go("landing"); else location.href = "/"; } else window.__tbRenderParty();
          });
          inv.appendChild(closeB);
        }
        var inviteMsg = el("p", "msg"); inv.appendChild(inviteMsg);
        partyBox.appendChild(inv);
      }
      if (g && g.c.code && !mayInvite) partyBox.appendChild(partyChat());   // a player in someone else's code game: the chat too
      if (!p) return;
      var leave = el("button", "leave", "Leave party"); leave.type = "button";
      // like BroBro: leaving the party takes you back to the home screen (and out of a fallback game run by Soilguessr)
      leave.addEventListener("click", function () {
        if (window.SoilHost && SoilHost.session()) SoilHost.session().emit("party:leave");
        if (state.socket) state.socket.emit("party:leave");
        var here = (window.SoilRoute && SoilRoute.current()) || document.documentElement.getAttribute("data-soil-page");
        if (here !== "landing") { if (window.SoilRoute) SoilRoute.go("landing"); else location.href = "/"; }
      });
      partyBox.appendChild(leave);
    };
    // BroBro's own rule (its app.js, renderPlayers): every `presence` entry has `rel` (me, friend, incoming,
    // outgoing, none) and `status` (playing, online, offline, or hidden for anyone who isn't a friend, though
    // people in your party still show). A row is shown when status isn't "hidden"; "offline" ones fold under "N offline".
    function isFriend(u) { return !!u && u.status !== "hidden" && !(state.me && u.id === state.me.id); }
    function isOnline(u) { return u.status === "playing" || u.status === "online"; }
    var ORDER = { playing: 0, online: 1, offline: 2 };
    function joinBtn(u) {
      // BroBro's Join: a friend in a party that isn't yours (daily challenges and streaks are played alone)
      var g = u.game || {};
      if (!u.partyId || (state.party && state.party.id === u.partyId) || g.daily || g.kind === "streak") return [];
      var b = el("button", "join", "Join"); b.type = "button";
      b.addEventListener("click", function (e) { e.stopPropagation(); if (state.socket) state.socket.emit("party:join", { partyId: u.partyId }); });
      return [b];
    }
    // BroBro's chat button on a friend's row, with the unread count
    function chatBtn(u) {
      if (u.rel !== "friend") return [];
      var n = chat.unread[u.id] || 0;
      var b = el("button", "chat-b" + (chat.open && chat.with === u.id ? " on" : "")); b.type = "button";
      b.title = "Chat with " + (u.username || ""); b.setAttribute("aria-label", b.title);
      b.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>';
      if (n) b.appendChild(el("span", "n", n > 99 ? "99+" : String(n)));
      b.addEventListener("click", function (e) { e.stopPropagation(); if (chat.open && chat.with === u.id) closeChat(); else openChat(u.id); });
      return [b];
    }
    function renderPeople() {
      var q = state.query;
      var match = function (u) { return !q || (u.username || "").toLowerCase().indexOf(q) !== -1; };
      var friends = state.presence.filter(isFriend).sort(function (a, b) { return (ORDER[a.status] - ORDER[b.status]) || (a.username || "").localeCompare(b.username || ""); });
      var on = friends.filter(function (u) { return isOnline(u) && match(u); });
      var off = friends.filter(function (u) { return !isOnline(u) && match(u); });
      onHead.textContent = "Friends · " + on.length + " online";
      onList.textContent = ""; offList.textContent = "";
      on.forEach(function (u) { onList.appendChild(row(u, u.status === "playing" ? (gameText(u.game) || u.detail || "Playing") : "Online", false, joinBtn(u).concat(chatBtn(u)))); });
      off.forEach(function (u) { offList.appendChild(row(u, "Offline", true, chatBtn(u))); });
      renderChat();
      offBtn.hidden = !off.length;
      offBtn.textContent = (state.showOff ? "▾ " : "▸ ") + off.length + " offline";
      offList.hidden = !state.showOff;
    }
    window.__tbRenderPeople = GPARTY ? function () {} : renderPeople;
    window.__tbRenderParty();
    onHead.textContent = "Friends";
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
      sock.on("presence", function (list) { state.presence = Array.isArray(list) ? list : []; window.__tbRenderPeople(); });
      // BroBro's chat, the same conversations as on brobro.druvce.pro
      sock.on("chat:unread", function (u) { chat.unread = u || {}; window.__tbRenderPeople(); });
      sock.on("chat:message", chatGotMessage);
      // item L of docs/brobro-requests.md: BroBro's start signal for a Soilguessr party (item 21) and its message relay
      // inside the party (item 24). Both are only used once BroBro sends them; until then the party state and PeerJS do the work.
      sock.on("party:launch", function (l) { launch(l); });
      sock.on("party:relay", function (m) {
        if (!m || typeof m !== "object") return;
        var go = function () { if (window.SoilHost && SoilHost.relayIn) SoilHost.relayIn(m); };
        if (window.SoilHost) go(); else loadHost(go);
      });
      sock.on("party:state", function (p) {
        state.party = p || null; window.__tbRenderParty();
        renderMid(p);
        partyListeners.forEach(function (fn) { try { fn(p || null); } catch (e) {} });
        watchFallback(p);
        // a soil game plays on Soilguessr's own game page; any other party game is BroBro's
        var page = p && soilPage(p.kind);
        var soil = !!page;
        if (soil && p.phase !== "lobby" && window.SoilRoute && SoilRoute.current() !== page) SoilRoute.go(page);
        // with BroBro's embed on, a party game opens BroBro's own round screen inside Soilguessr
        else if (!soil && p && p.phase && p.phase !== "lobby" && (window.SOILGUESSR_CONFIG || {}).brobroEmbed && window.SoilRoute && SoilRoute.current() !== "bb") SoilRoute.brobro("");
        // the party's game is the same one on both sites: say what it's playing
        msg.textContent = p && p.phase && p.phase !== "lobby"
          ? (soilName(p.kind, p.settings) ? "Your party is in a Soilguessr game: " + soilName(p.kind, p.settings) : "Your party is playing " + ((p.map && p.map.name) || "a game")) + (p.round ? " · round " + p.round : "") + "."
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

  // The top bar's middle: the game's chips (mode, round, your score) while the party plays, else the search bar.
  // On the BroBro frame (bb.html) a game also drops the bar itself: the chips and the icon pill float over the game.
  function renderMid(p) {
    var m = window.__tbMid;
    if (!m) return;
    var playing = !!(p && p.phase && p.phase !== "lobby");
    document.documentElement.classList.toggle("bb-ingame", playing && document.documentElement.getAttribute("data-soil-page") === "bb");
    m.search.hidden = playing; m.chips.hidden = !playing;
    if (!playing) return;
    m.chips.textContent = "";
    var mode = p.lock || p.mode || (p.settings && (p.settings.lock || p.settings.mode));
    var MODES = { move: "Moving", nomove: "No move", nmpz: "NMPZ" };
    var total = p.rounds || p.totalRounds || (p.settings && p.settings.rounds);
    var soil = soilName(p.kind, p.settings);
    var mine = state.me && (p.members || []).find(function (x) { return x.id === state.me.id; });
    var pts = mine && typeof mine.points === "number" ? mine.points.toLocaleString("en-US") + " points" : null;
    [soil || (mode ? (MODES[mode] || String(mode)) : null), p.round ? "Round " + p.round + (total ? " / " + total : "") : null, pts]
      .forEach(function (t) { if (t && typeof t === "string") m.chips.appendChild(el("span", "chip", t)); });
  }
  // If BroBro didn't start a soil game, the party's host runs it in their browser (js/soil-host.js): while you're in
  // a BroBro party someone else hosts, look for that game, and go to it when it starts
  function watchFallback(p) {
    if (GUEST || !state.me) return;
    var need = p && p.members && p.members.length > 1 && p.hostId !== state.me.id;
    if (!need && !window.SoilHost) return;
    var go = function () { SoilHost.watch(p, { id: state.me.id, username: state.me.username, avatar: state.me.avatar || null }); };
    if (window.SoilHost) { go(); return; }
    loadHost(go);
  }
  var hostWaiters = null;
  function loadHost(done) {                              // js/soil-host.js, loaded once even when several callers ask at the same time
    if (window.SoilHost) { done(); return; }
    if (hostWaiters) { hostWaiters.push(done); return; }
    hostWaiters = [done];
    var s = document.createElement("script"); s.src = "js/soil-host.js";
    s.onload = function () { var w = hostWaiters || []; hostWaiters = null; w.forEach(function (f) { try { f(); } catch (e) {} }); };
    s.onerror = function () { hostWaiters = null; };
    document.head.appendChild(s);
  }
  if (window.SoilHost) SoilHost.wake(); // page swaps stop timers: restart the fallback's clock
  // Soilguessr's games inside BroBro parties ("kind" on the party and on a friend's presence game). The names and pages
  // below are built in; modes.json (the list BroBro reads, item 26) adds any mode this copy of the page doesn't know yet.
  var SOIL_MODES = {
    "soil-classic": { name: "Soil Classic", page: "game" }, "soil-satellite": { name: "Satellite Soil", page: "satsoil" },
    "soil-voicememo": { name: "Streetview Voice Memos", page: "voicememo" }, "soil-sentinel": { name: "Sentinel", page: "sentinel" },
    "soil-wikirace": { name: "Wikipedia Duels", page: "wikirace" }
  };
  var PAGES_OK = { game: 1, satsoil: 1, voicememo: 1, sentinel: 1, wikirace: 1 };
  (function loadModes() {
    var cached = window.__tbModes;
    var use = function (list) {
      (list || []).forEach(function (m) {
        if (!m || typeof m.kind !== "string" || !/^soil-[a-z0-9-]{1,40}$/.test(m.kind) || m.variant || SOIL_MODES[m.kind]) return;
        var page = String(m.page || "").match(/^https:\/\/soilguessr\.com\/#([a-z]+)$/);
        if (page && PAGES_OK[page[1]]) SOIL_MODES[m.kind] = { name: String(m.name || m.kind).slice(0, 60), page: page[1] };
      });
    };
    if (cached) { use(cached); return; }
    fetch("modes.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d && Array.isArray(d.modes)) { window.__tbModes = d.modes; use(d.modes); } }).catch(function () {});
  })();
  function soilName(kind, settings) {
    var m = SOIL_MODES[kind]; if (!m) return null;
    return kind === "soil-classic" && settings && settings.vs ? "Soil Duels" : m.name;
  }
  function soilPage(kind) { var m = SOIL_MODES[kind]; return m ? m.page : null; }
  // party:launch { partyId, kind, url, hostId } (item 21): the host started a Soilguessr game; go to its page. Only
  // Soilguessr's own kinds and pages: anything else, or a url off soilguessr.com, is ignored.
  function launch(l) {
    if (!l || typeof l.kind !== "string" || l.kind.indexOf("soil-") !== 0) return;
    var page = soilPage(l.kind), want = String(l.url || "").match(/^https:\/\/(?:www\.)?soilguessr\.com\/#([a-z]+)$/);
    if (want && PAGES_OK[want[1]]) page = want[1];
    if (!page || !window.SoilRoute) return;
    if (state.party && l.partyId && state.party.id !== l.partyId) return;   // not the party this tab is in
    try { sessionStorage.setItem("soilguessr-launch", JSON.stringify({ partyId: l.partyId || null, kind: l.kind, hostId: l.hostId || null, at: Date.now() })); } catch (e) {}
    if (SoilRoute.current() !== page) SoilRoute.go(page);
  }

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
      var logo = document.createElement("img"); logo.src = "images/soilguessr-logo.svg"; logo.alt = ""; logo.className = "full";
      var round = el("span", "round"); round.setAttribute("aria-hidden", "true"); // phones: the icon's pin in a circle
      brand.appendChild(logo); brand.appendChild(round);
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
    // the pill's width, for a game's top bar to leave room for it (Wikipedia Duels)
    if (INGAME) {
      var tbw = function () { if (bar.isConnected) document.documentElement.style.setProperty("--tb-w", Math.ceil(bar.getBoundingClientRect().width) + "px"); };
      tbw(); setTimeout(tbw, 500); setTimeout(tbw, 2000);
      window.addEventListener("resize", tbw);
      if (window.ResizeObserver) new ResizeObserver(tbw).observe(bar);
    }
  }
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);

  window.SoilToolbar = {
    setUser: setUser,
    // BroBro's picture change (the same dialog as the account menu's "Change picture")
    changePicture: function (done) { if (!GUEST) pictureDialog(done); },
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
