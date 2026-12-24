// A downloadable GIF of one Voice Memos chain, start to finish: where it began, then each step's pin in order with
// an arrow for the way it moved, who described it (their picture), what they said (the transcript), how far the
// pin landed from where the chain began and its points. Then a last frame with the totals. window.ChainGif.
//   ChainGif.make(chain, who, title) -> Promise<Blob>   chain: party.chains[i]; who(id) -> {username, avatar}
// The map is BroBro's own outlines (regions/world.json); frames are encoded with gifenc (MIT), loaded on demand.
window.ChainGif = (function () {
  "use strict";
  var W = 640, H = 480, MAPH = 330, BROBRO = "https://brobro.druvce.pro";
  var GIFENC = "https://cdn.jsdelivr.net/npm/gifenc@1.0.3/dist/gifenc.esm.js";
  var TOPO = "js/vendor/topojson-client.min.js";
  var land = null;

  function script(src, ok) {
    return new Promise(function (res, rej) {
      if (ok()) { res(); return; }
      var s = document.createElement("script"); s.src = src; s.onload = function () { ok() ? res() : rej(new Error("load")); }; s.onerror = rej;
      document.head.appendChild(s);
    });
  }
  function world() {
    if (land) return land;
    land = script(TOPO, function () { return !!window.topojson; })
      .then(function () { return fetch("regions/world.json"); }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (t) { return topojson.feature(t, t.objects.countries).features; })
      .catch(function (e) { land = null; throw e; });   // a failed load is tried again next time, not kept
    return land;
  }
  function picture(u) {
    var src = !u ? null : /^https:\/\//.test(u) ? u : /^\/[^\/]/.test(u) ? BROBRO + u : null;
    if (!src) return Promise.resolve(null);
    return new Promise(function (res) {
      var i = new Image(); i.crossOrigin = "anonymous"; // without CORS it fails, and the first letter is drawn instead
      i.onload = function () { res(i); }; i.onerror = function () { res(null); }; i.src = src;
      setTimeout(function () { res(null); }, 4000);
    });
  }
  function km(a, b) {
    var r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(x));
  }
  var fmt = function (n) { return Math.round(n || 0).toLocaleString(); };
  var fmtKm = function (d) { return d == null ? "no pin" : d < 1 ? Math.round(d * 1000) + " m" : fmt(d) + " km"; };

  function wrap(g, text, maxW, lines) {
    var words = String(text || "").split(/\s+/), out = [], cur = "";
    words.forEach(function (w) { var t = cur ? cur + " " + w : w; if (g.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t; });
    if (cur) out.push(cur);
    if (out.length > lines) { out = out.slice(0, lines); out[lines - 1] = out[lines - 1].replace(/\s*\S*$/, "") + "…"; }
    return out;
  }
  function face(g, img, name, x, y, r, colour) {
    g.save(); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.closePath();
    if (img) { g.clip(); g.drawImage(img, x - r, y - r, r * 2, r * 2); }
    else { g.fillStyle = colour; g.fill(); g.fillStyle = "#fff"; g.font = "800 " + Math.round(r) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText((name || "?").charAt(0).toUpperCase(), x, y + 1); }
    g.restore();
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke();
  }
  function arrow(g, a, b, colour) {
    var ang = Math.atan2(b[1] - a[1], b[0] - a[0]), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 14) return;
    g.strokeStyle = colour; g.fillStyle = colour; g.lineWidth = 3;
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0] - Math.cos(ang) * 10, b[1] - Math.sin(ang) * 10); g.stroke();
    g.beginPath(); g.moveTo(b[0], b[1]); g.lineTo(b[0] - Math.cos(ang - 0.45) * 14, b[1] - Math.sin(ang - 0.45) * 14); g.lineTo(b[0] - Math.cos(ang + 0.45) * 14, b[1] - Math.sin(ang + 0.45) * 14); g.closePath(); g.fill();
  }

  function make(chain, who, title) {
    var hops = chain.hops || [], origin = chain.origin;
    var people = {}; hops.forEach(function (h) { people[h.speakerId] = 1; people[h.listenerId] = 1; });
    var ids = Object.keys(people);
    return Promise.all([world(), import(GIFENC)].concat(ids.map(function (id) { var u = who(id) || {}; return picture(u.avatarUrl || u.avatar); }))).then(function (got) {
      var feats = got[0], G = got[1], pics = {}; ids.forEach(function (id, i) { pics[id] = got[i + 2]; });
      // the view: the start and every pin, padded, at least 6 degrees tall
      var pts = [origin].concat(hops.filter(function (h) { return h.guess; }).map(function (h) { return h.guess; }));
      var la = pts.map(function (p) { return p.lat; }), lo = pts.map(function (p) { return p.lng; });
      var s = Math.max.apply(null, la), n0 = Math.min.apply(null, la), e = Math.max.apply(null, lo), w0 = Math.min.apply(null, lo);
      var cy = (s + n0) / 2, cx = (e + w0) / 2, k = Math.cos(cy * Math.PI / 180);
      var spanY = Math.max(6, (s - n0) * 1.5), spanX = Math.max(spanY * (W / MAPH) / Math.max(0.3, k), (e - w0) * 1.5);
      spanY = Math.max(spanY, spanX * Math.max(0.3, k) * MAPH / W);
      var P = function (lat, lng) { return [(lng - cx) / spanX * W + W / 2, MAPH / 2 - (lat - cy) / spanY * MAPH]; };
      var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
      var g = cv.getContext("2d", { willReadFrequently: true });
      function base() {
        g.fillStyle = "#cfe3f1"; g.fillRect(0, 0, W, MAPH);
        g.fillStyle = "#f4efe1"; g.strokeStyle = "#c9bfa3"; g.lineWidth = 0.8;
        feats.forEach(function (f) {
          if (!f.geometry) return; // a few outlines are empty
          var polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [];
          polys.forEach(function (poly) {
            g.beginPath();
            poly.forEach(function (ring) { ring.forEach(function (c, i) { var q = P(c[1], c[0]); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }); g.closePath(); });
            g.fill("evenodd"); g.stroke();
          });
        });
        g.fillStyle = "#0b1147"; g.fillRect(0, MAPH, W, H - MAPH);
        g.fillStyle = "rgba(11,17,71,.82)"; g.fillRect(0, 0, W, 30);
        g.fillStyle = "#fff"; g.font = "800 15px system-ui, sans-serif"; g.textAlign = "left"; g.textBaseline = "middle";
        g.fillText(title, 12, 15);
        g.textAlign = "right"; g.font = "600 12px system-ui, sans-serif"; g.fillStyle = "#c9cff0"; g.fillText("soilguessr.com", W - 12, 15);
      }
      function pins(upto) {
        var o = P(origin.lat, origin.lng), prev = o, line = [o];
        for (var i = 0; i < upto; i++) { var h = hops[i]; if (h.guess) line.push(P(h.guess.lat, h.guess.lng)); }
        g.setLineDash([6, 6]); g.strokeStyle = "#2f6fd6"; g.lineWidth = 2; g.beginPath(); line.forEach(function (q, i) { if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }); g.stroke(); g.setLineDash([]);
        for (var j = 0; j < upto; j++) {
          var hh = hops[j]; if (!hh.guess) continue;
          var q = P(hh.guess.lat, hh.guess.lng);
          if (j === upto - 1) arrow(g, prev, q, "#e0393e"); // the latest move: which way the chain drifted
          g.beginPath(); g.arc(q[0], q[1], 9, 0, Math.PI * 2); g.fillStyle = j === upto - 1 ? "#e0393e" : "#2f6fd6"; g.fill(); g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke();
          g.fillStyle = "#fff"; g.font = "800 10px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(j + 1), q[0], q[1] + 0.5);
          prev = q;
        }
        g.beginPath(); g.arc(o[0], o[1], 10, 0, Math.PI * 2); g.fillStyle = "#2f9e44"; g.fill(); g.lineWidth = 3; g.strokeStyle = "#fff"; g.stroke();
      }
      function caption(id, head, sub, text) {
        var u = who(id) || {};
        face(g, pics[id], u.username, 44, MAPH + 40, 24, "#e0393e");
        g.textAlign = "left"; g.textBaseline = "alphabetic";
        g.fillStyle = "#fff"; g.font = "800 16px system-ui, sans-serif"; g.fillText(head, 80, MAPH + 34);
        g.fillStyle = "#c9cff0"; g.font = "600 13px system-ui, sans-serif"; g.fillText(sub, 80, MAPH + 54);
        g.fillStyle = "#eef1f8"; g.font = "italic 14px Georgia, serif";
        wrap(g, text, W - 40, 3).forEach(function (l, i) { g.fillText(l, 20, MAPH + 88 + i * 19); });
      }
      var gif = G.GIFEncoder(), frames = 0;
      function frame(delay) {
        var d = g.getImageData(0, 0, W, H).data, pal = G.quantize(d, 128);
        gif.writeFrame(G.applyPalette(d, pal), W, H, { palette: pal, delay: delay }); frames++;
      }
      var said = function (m) { return m && m.transcript && m.transcript.length ? "“" + m.transcript.map(function (t) { return t.text; }).join(" ") + "”" : "(no transcript)"; };
      // 1. where it began
      base(); pins(0);
      var st = who(chain.starter || (hops[0] && hops[0].speakerId)) || {};
      caption(chain.starter || (hops[0] && hops[0].speakerId), "It began here, with " + (st.username || "?"), origin.label || "", hops[0] ? said(hops[0].memo) : "");
      frame(2600);
      // 2. each step in order
      hops.forEach(function (h, i) {
        base(); pins(i + 1);
        var sp = who(h.speakerId) || {}, ls = who(h.listenerId) || {};
        var prev = i ? hops[i - 1].km : null, trend = prev == null || h.km == null ? "" : h.km < prev ? " · closer" : " · drifted";
        caption(h.speakerId, (i + 1) + ". " + (sp.username || "?") + " described it, " + (ls.username || "?") + " pinned it",
          (h.guess ? fmtKm(h.km) + " from the place before" : "no pin") + trend + " · +" + fmt(h.points) + " points", said(h.memo));
        frame(2800);
      });
      // 3. the damage
      base(); pins(hops.length);
      var total = hops.reduce(function (a, h) { return a + (h.points || 0); }, 0), last = hops[hops.length - 1];
      caption(chain.starter || (hops[0] && hops[0].speakerId), "Round the circle", (last ? "Last pin " + fmtKm(last.km) + " from the place before" : "") + " · " + fmt(total) + " points in all", "How well did you do as a group?");
      frame(4500);
      gif.finish();
      return new Blob([gif.bytes()], { type: "image/gif" });
    });
  }
  return { make: make };
})();
