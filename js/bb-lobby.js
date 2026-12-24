// Pieces of the BroBro-style lobby (css/bb-lobby.css), shared by game.html and voicememo.html. The party
// itself is BroBro's (party:state); this only draws it. window.SoilLobby.
//   SoilLobby.face(member, hostId)      -> the round player picture (BroBro's avatar, else the first letter)
//   SoilLobby.pills(map)                -> ["1,234 spots", "Played 17 times", "Record 25,000"], whichever BroBro sends
//   SoilLobby.board(rows, tbody, wrap, max) -> "Best on this map" rows; hides the table when BroBro sends none
window.SoilLobby = (function () {
  "use strict";
  var BROBRO = "https://brobro.druvce.pro";
  var fmt = function (n) { return Math.round(n || 0).toLocaleString(); };
  var clock = function (ms) { if (ms == null) return ""; var s = Math.round(ms / 1000); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function face(m, hostId) {
    var f = el("span", "bbl-face" + (m && hostId && m.id === hostId ? " host" : ""));
    // BroBro's picture: its public copy (/connect/pictures/…, like the toolbar) for an /avatars/ path; the initial if
    // there's none or it doesn't load
    var src = m && (m.avatarUrl || m.avatar), letter = ((m && m.username) || "?").charAt(0).toUpperCase();
    if (src && /^\/avatars\//.test(src)) src = BROBRO + "/connect/pictures/" + src.slice(9);
    else if (src && /^\/[A-Za-z0-9_\-\/.?=&]+$/.test(src)) src = BROBRO + src;
    else if (!(src && /^https:\/\//.test(src))) src = null;
    if (src) { var img = el("img"); img.alt = ""; img.src = src; img.onerror = function () { img.remove(); f.textContent = letter; }; f.appendChild(img); }
    else f.textContent = letter;
    f.title = (m && m.username) || "";
    return f;
  }
  function pills(map) {
    if (!map) return [];
    var out = [], spots = map.locationCount != null ? map.locationCount : map.spots;
    var played = map.plays != null ? map.plays : map.timesPlayed != null ? map.timesPlayed : map.played;
    var record = map.record && typeof map.record === "object" ? map.record.points : map.record;
    if (spots != null) out.push(fmt(spots) + " spots");
    if (played != null) out.push("Played " + fmt(played) + (played === 1 ? " time" : " times"));
    if (record != null) out.push("Record " + fmt(record));
    return out;
  }
  // rows: [{ userId, username, avatar, best, bestTimeMs, avg, games }], best first
  function board(rows, tbody, wrap, max) {
    tbody.textContent = "";
    wrap.hidden = !(rows && rows.length);
    if (!rows || !rows.length) return;
    rows.forEach(function (r, i) {
      var tr = el("tr");
      tr.appendChild(el("td", "", i < 3 ? ["\u{1F947}", "\u{1F948}", "\u{1F949}"][i] : String(i + 1)));
      var who = el("td"), w = el("div", "who"); w.appendChild(face({ username: r.username, avatar: r.avatar })); w.appendChild(el("span", "", r.username)); who.appendChild(w); tr.appendChild(who);
      var best = el("td", "num best"), b = el("b", "", fmt(r.best)); best.appendChild(b); best.appendChild(document.createTextNode(" / " + fmt(max)));
      if (r.bestTimeMs != null) best.appendChild(el("small", "", clock(r.bestTimeMs)));
      tr.appendChild(best);
      tr.appendChild(el("td", "num", fmt(r.avg)));
      tr.appendChild(el("td", "num", fmt(r.games)));
      tbody.appendChild(tr);
    });
  }
  // BroBro's Leaderboards look, for end-of-game screens: the top three on a podium (2nd, 1st, 3rd), everyone
  // else as rows with a bar. rows: [{ username, avatar, me, score, outOf, where, share (0-1), stats: [[value, label]] }]
  function podium(pod, list, rows) {
    pod.textContent = ""; list.textContent = "";
    rows = rows || [];
    pod.className = "lb-podium" + (rows.length === 2 ? " two" : rows.length === 1 ? " one" : "");
    [1, 0, 2].forEach(function (i) {
      var p = rows[i]; if (!p) return;
      var d = el("div", "lbp lbp-" + (i + 1) + (p.me ? " me" : ""));
      var av = el("span", "lbp-av"); av.appendChild(face(p)); av.appendChild(el("span", "lbp-medal", String(i + 1))); d.appendChild(av);
      d.appendChild(el("span", "lbp-name", p.username));
      d.appendChild(el("span", "lbp-score", p.score));
      d.appendChild(el("span", "lbp-max", p.outOf || ""));
      d.appendChild(el("span", "lbp-where", p.where || ""));
      var blk = el("span", "lbp-block");
      (p.stats || []).forEach(function (s) { var x = el("span"); x.appendChild(el("b", null, s[0])); x.appendChild(document.createTextNode(" " + s[1])); blk.appendChild(x); });
      d.appendChild(blk); pod.appendChild(d);
    });
    rows.slice(3).forEach(function (p, k) {
      var li = el("li", "lb-row" + (p.me ? " me" : ""));
      li.appendChild(el("span", "lb-rank", String(k + 4)));
      li.appendChild(face(p));
      var who = el("span", "lb-who"); who.appendChild(el("span", "lb-name", p.username)); who.appendChild(el("small", null, p.where || "")); li.appendChild(who);
      var bar = el("span", "lb-bar"), bi = el("i"); bi.style.width = Math.max(0, Math.min(100, (p.share || 0) * 100)).toFixed(1) + "%"; bar.appendChild(bi); li.appendChild(bar);
      var best = el("span", "lb-best"); best.appendChild(el("b", null, p.score)); best.appendChild(el("small", null, p.outOf || "")); li.appendChild(best);
      list.appendChild(li);
    });
    pod.hidden = !rows.length; list.hidden = rows.length < 4;
  }
  return { face: face, pills: pills, board: board, podium: podium, el: el };
})();
