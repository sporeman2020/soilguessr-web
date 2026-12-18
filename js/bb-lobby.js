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
    var src = m && (m.avatarUrl || m.avatar);
    if (src && /^(https:\/\/|\/)/.test(src)) { var img = el("img"); img.alt = ""; img.src = src.charAt(0) === "/" ? BROBRO + src : src; f.appendChild(img); }
    else f.textContent = ((m && m.username) || "?").charAt(0).toUpperCase();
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
  return { face: face, pills: pills, board: board, el: el };
})();
