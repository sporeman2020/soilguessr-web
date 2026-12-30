// Soilguessr's maps on Google Maps (Soilguessr's own key from js/config.js), with Leaflet as the backup when Google
// can't load or refuses the key. One loader for every page, so the Maps script is only ever added once.
//
//   SoilMap.load()            -> Promise of google.maps (rejects with no key, a refusal or a failed load; a slow
//                                load just takes longer: every map has its own fallback meanwhile)
//   SoilMap.onRefuse(fn)      -> fn runs if Google refuses the key after a map is already up
//   SoilMap.view(box, opts)   -> a results map: v.draw(function (d) { d.dot(); d.line(); d.fit(); }) replaces what's
//                                on it; Google when it's there, Leaflet (OpenStreetMap) otherwise
//
// Billing: each new google.maps.Map is one map load. Views are made once per page and redrawn, never remade.
(function () {
  if (window.SoilMap) return;
  var KEY = (window.SOILGUESSR_CONFIG || {}).googleMapsKey || "";
  var loading = null, refused = false, refuseFns = [];

  function load() {
    if (loading) return loading;
    loading = new Promise(function (ok, bad) {
      if (!KEY) { bad(new Error("no key")); return; }
      if (window.google && google.maps && google.maps.Map) { ok(google.maps); return; }
      var prev = window.gm_authFailure;
      // Google refused the key (or the Maps JavaScript API isn't on for it): every map goes back to Leaflet
      window.gm_authFailure = function () {
        refused = true; bad(new Error("refused"));
        refuseFns.slice().forEach(function (fn) { try { fn(); } catch (e) {} });
        if (prev) prev();
      };
      window.__soilMaps = function () {
        Promise.all([google.maps.importLibrary("maps"), google.maps.importLibrary("marker")]).then(function () { ok(google.maps); }, bad);
      };
      var s = document.createElement("script"); s.async = true;
      s.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(KEY) + "&v=weekly&loading=async&callback=__soilMaps";
      s.onerror = function () { bad(new Error("load")); };
      document.head.appendChild(s);
    });
    return loading;
  }
  function onRefuse(fn) { refuseFns.push(fn); if (refused) setTimeout(fn, 0); }

  // labels on Google's markers get a white halo, like Leaflet's tooltips, so they read over roads and towns
  var styled = false;
  function style() {
    if (styled) return; styled = true;
    var s = document.createElement("style");
    s.textContent = ".sg-label{text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 2px #fff,0 0 2px #fff}.sg-num{text-shadow:none}"
      + ".sg-pane{position:absolute;inset:0}";
    document.head.appendChild(s);
  }

  // Leaflet's bounds .pad(): each side pushed out by that share of the box
  function padded(pts, pad) {
    var s = 90, n = -90, w = 180, e = -180;
    pts.forEach(function (p) { s = Math.min(s, p[0]); n = Math.max(n, p[0]); w = Math.min(w, p[1]); e = Math.max(e, p[1]); });
    var dy = (n - s) * (pad || 0), dx = (e - w) * (pad || 0);
    return { south: Math.max(-85, s - dy), north: Math.min(85, n + dy), west: Math.max(-180, w - dx), east: Math.min(180, e + dx) };
  }

  // ----- the Google side of a results map -----
  function googleDraw(g, m, items) {
    return {
      // a round dot: o.fill, o.r (radius, px), o.stroke, o.weight, o.label (always shown above it), o.num (a number in
      // it), o.title (on hover), o.z (higher on top)
      dot: function (lat, lng, o) {
        o = o || {};
        var r = o.r || (o.num ? 12 : 9), label = null;
        if (o.num != null) label = { text: String(o.num), color: "#fff", fontSize: "12px", fontWeight: "800", className: "sg-num" };
        else if (o.label) label = { text: String(o.label), color: "#0b1147", fontSize: "12px", fontWeight: "700", className: "sg-label" };
        var mk = new g.Marker({ map: m, position: { lat: lat, lng: lng }, title: o.title || o.label || "", zIndex: o.z || 0, label: label, clickable: !!(o.title || o.label),
          icon: { path: g.SymbolPath.CIRCLE, scale: r, fillColor: o.fill || "#2f6fd6", fillOpacity: 1, strokeColor: o.stroke || "#fff", strokeWeight: o.weight != null ? o.weight : (o.num ? 2 : 3),
            labelOrigin: o.num != null ? new g.Point(0, 0) : new g.Point(0, -(r + 11) / r) } });
        items.push(mk); return mk;
      },
      // an arrow tip pointing along o.heading (degrees from north), like a ship on its course: o.fill, o.title
      arrow: function (lat, lng, o) {
        o = o || {};
        var mk = new g.Marker({ map: m, position: { lat: lat, lng: lng }, title: o.title || "", zIndex: o.z || 0, clickable: !!o.title,
          icon: { path: "M 0,-14 12,13 0,6 -12,13 z", rotation: o.heading || 0, scale: 1, fillColor: o.fill || "#ffd166", fillOpacity: 1, strokeColor: "#04202c", strokeWeight: 2, anchor: new g.Point(0, 0) } });
        items.push(mk); return mk;
      },
      // a straight line through the points: o.color, o.weight, o.opacity, o.dash (dashed)
      line: function (pts, o) {
        o = o || {};
        var path = pts.map(function (p) { return { lat: p[0], lng: p[1] }; }), wgt = o.weight || 2, op = o.opacity != null ? o.opacity : 1;
        var opts = { map: m, path: path, geodesic: false, clickable: false, strokeColor: o.color || "#0b1147", strokeWeight: wgt, strokeOpacity: op };
        if (o.dash) { opts.strokeOpacity = 0; opts.icons = [{ icon: { path: "M 0,-1 0,1", strokeOpacity: op, strokeColor: o.color || "#0b1147", strokeWeight: wgt, scale: 3 }, offset: "0", repeat: "11px" }]; }
        var l = new g.Polyline(opts); items.push(l); return l;
      },
      // show all the points (o.pad: extra room as a share, o.maxZoom), one point at o.zoom (5), none: the world
      fit: function (pts, o) {
        o = o || {};
        if (!pts.length) { m.setCenter({ lat: 20, lng: 10 }); m.setZoom(o.worldZoom || 2); return; }
        if (pts.length === 1) { m.setCenter({ lat: pts[0][0], lng: pts[0][1] }); m.setZoom(o.zoom || 5); return; }
        m.fitBounds(padded(pts, o.pad), 0);
        if (o.maxZoom != null) g.event.addListenerOnce(m, "idle", function () { if (m.getZoom() > o.maxZoom) m.setZoom(o.maxZoom); });
      }
    };
  }

  // ----- the Leaflet side (OpenStreetMap, or Esri's imagery for a satellite view) -----
  function leafDot(o) {
    var r = o.r || (o.num ? 12 : 9), w = o.weight != null ? o.weight : (o.num ? 2 : 3);
    var inner = o.num != null ? '<div style="width:' + 2 * r + 'px;height:' + 2 * r + 'px;box-sizing:border-box;border-radius:50%;background:' + (o.fill || "#2f9e44") + ';border:' + w + 'px solid ' + (o.stroke || "#fff") + ';color:#fff;font:800 12px system-ui,sans-serif;display:grid;place-items:center;box-shadow:0 1px 4px rgba(0,0,0,.5)">' + o.num + "</div>"
      : '<div style="width:' + 2 * r + 'px;height:' + 2 * r + 'px;box-sizing:border-box;border-radius:50%;background:' + (o.fill || "#2f6fd6") + ';border:' + w + 'px solid ' + (o.stroke || "#fff") + ';box-shadow:0 1px 4px rgba(0,0,0,.5)"></div>';
    return L.divIcon({ className: "", html: inner, iconSize: [2 * r, 2 * r], iconAnchor: [r, r] });
  }
  function leafletDraw(m, group) {
    return {
      dot: function (lat, lng, o) {
        o = o || {};
        var mk = L.marker([lat, lng], { icon: leafDot(o), title: o.title || "", zIndexOffset: o.z || 0 });
        if (o.label) mk.bindTooltip(String(o.label), { permanent: true, direction: "top", offset: [0, -(o.r || 9)] });
        mk.addTo(group); return mk;
      },
      arrow: function (lat, lng, o) {
        o = o || {};
        var icon = L.divIcon({ className: "", iconSize: [34, 34], iconAnchor: [17, 17],
          html: '<svg viewBox="0 0 34 34" width="34" height="34" style="transform:rotate(' + (o.heading || 0) + 'deg)"><path d="M17 3 L29 30 L17 23 L5 30 Z" fill="' + (o.fill || "#ffd166") + '" stroke="#04202c" stroke-width="2" stroke-linejoin="round"/></svg>' });
        return L.marker([lat, lng], { icon: icon, title: o.title || "", zIndexOffset: o.z || 0, keyboard: false }).addTo(group);
      },
      line: function (pts, o) {
        o = o || {};
        return L.polyline(pts, { color: o.color || "#0b1147", weight: o.weight || 2, opacity: o.opacity != null ? o.opacity : 1, dashArray: o.dash ? "6 5" : null }).addTo(group);
      },
      fit: function (pts, o) {
        o = o || {};
        if (!pts.length) { m.setView([20, 10], o.worldZoom || 2); return; }
        if (pts.length === 1) { m.setView(pts[0], o.zoom || 5); return; }
        m.fitBounds(L.latLngBounds(pts).pad(o.pad || 0), { maxZoom: o.maxZoom != null ? o.maxZoom : 18 });
      }
    };
  }

  // a results map in box (an element or its id). opts.type: "roadmap" (default) or "hybrid" (satellite with labels)
  function view(box, opts) {
    opts = opts || {};
    style();
    var host = typeof box === "string" ? document.getElementById(box) : box;
    // the map fills the nearest positioned box: that has to be this one, or it covers the whole results screen
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    host.style.overflow = "hidden";                      // ...and its corners stay round
    var kind = null, gm = null, gDiv = null, gItems = [], lm = null, lDiv = null, lGroup = null, last = null, timer = 0;
    function useLeaflet() {
      kind = "leaflet";
      if (gDiv) { gDiv.remove(); gDiv = null; gm = null; gItems = []; }
      if (last) render();
    }
    // Google gets 4 s to come up the first time; after that it's Leaflet for this map
    var wait = setTimeout(function () { if (!kind) useLeaflet(); }, 4000);
    load().then(function () { if (!kind && !refused) { clearTimeout(wait); kind = "google"; if (last) render(); } }, function () { clearTimeout(wait); if (!kind) useLeaflet(); });
    onRefuse(function () { if (kind === "google") useLeaflet(); });
    function render() {
      clearTimeout(timer);
      // drawn a moment later, once the page has shown the map's box (a hidden box has no size to fit to)
      timer = setTimeout(function () {
        if (kind === "google") {
          var g = google.maps;
          if (!gm) {
            gDiv = document.createElement("div"); gDiv.className = "sg-pane"; host.appendChild(gDiv);
            gm = new g.Map(gDiv, { center: { lat: 20, lng: 10 }, zoom: 2, minZoom: 1, mapTypeId: opts.type || "roadmap", disableDefaultUI: true, zoomControl: true,
              gestureHandling: "greedy", clickableIcons: false, keyboardShortcuts: false });
          }
          gItems.forEach(function (x) { x.setMap(null); }); gItems = [];
          last(googleDraw(g, gm, gItems));
        } else if (kind === "leaflet") {
          if (!lm) {
            lDiv = document.createElement("div"); lDiv.className = "sg-pane"; host.appendChild(lDiv);
            lm = L.map(lDiv, { worldCopyJump: true, minZoom: 1 }).setView([20, 10], 2);
            if (opts.type === "hybrid") {
              L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { attribution: "Imagery &copy; Esri", maxZoom: 18 }).addTo(lm);
              L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18 }).addTo(lm);
            } else L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', maxZoom: 19 }).addTo(lm);
            lGroup = L.layerGroup().addTo(lm);
          }
          lm.invalidateSize(); lGroup.clearLayers();
          last(leafletDraw(lm, lGroup));
        }
      }, 60);
    }
    return {
      draw: function (fn) { last = fn; if (kind) render(); },
      resize: function () { if (lm) lm.invalidateSize(); if (last && kind) render(); },
      kind: function () { return kind; }
    };
  }

  // for a page that keeps its own map (one that's also the guess map): the same drawing calls on it.
  // googleDraw(google.maps, map, items): what it draws goes into items, to take off later with setMap(null)
  // leafletDraw(map, layerGroup): what it draws goes into the group
  window.SoilMap = { load: load, onRefuse: onRefuse, view: view, refused: function () { return refused; },
    googleDraw: function (g, m, items) { style(); return googleDraw(g, m, items); }, leafletDraw: leafletDraw };
})();
