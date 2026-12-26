// Random soil spots anywhere in the world with Street View. window.SpotFinder.
// Not used by any page yet: soil games take their spots from BroBro's maps (an earlier BroBro request, since withdrawn).
// soilAt() is the fast soil lookup BroBro is asked to copy; find()/pipeline() need Google billing (below).
//   SpotFinder.find({signal, onProgress})  -> Promise<spot>, one random spot (usually a few seconds)
//   SpotFinder.pipeline(total)             -> { next(), ready(), stop() }: keeps one spot ready ahead of time,
//       so the lobby finds spot 1 before the game starts and each round finds the next one while it plays.
//
// A spot: { lat, lng, panoId, heading, label, soil: {texture, sand, silt, clay, wrb, nearKm: 0} }
//   - Street View: Soilguessr's own Google key (SOILGUESSR_CONFIG.googleMapsKey) through the Maps JavaScript
//     API's StreetViewService, Google's own photos only (no user photospheres). Needs billing switched on
//     in the key's Google Cloud project and the Maps JavaScript API allowed for the key; the metadata
//     lookups themselves cost nothing.
//   - Soil: SoilGrids' WCS (maps.isric.org), the service Satellite Soil's map layer uses: about 0.4 s per
//     property and no 5-a-minute limit. Soil group (wrb) comes from the REST API, and is left out if that is busy.
window.SpotFinder = (function () {
  "use strict";
  var KEY = (window.SOILGUESSR_CONFIG || {}).googleMapsKey || "";
  var WCS = "https://maps.isric.org/mapserv?map=/map/";
  var REST = "https://rest.isric.org/soilgrids/v2.0";
  var SEARCH_M = 50000;   // look for Street View up to 50 km from a random land point
  var TRIES = 40;         // give up on one spot after this many random points

  function load(src, test) {
    if (test()) return Promise.resolve();
    return new Promise(function (ok, bad) {
      var s = document.createElement("script"); s.src = src; s.async = true;
      s.onload = function () { test() ? ok() : bad(new Error("load_failed")); }; s.onerror = function () { bad(new Error("load_failed")); };
      document.head.appendChild(s);
    });
  }
  var geotiff = null, streetView = null;
  function needGeoTIFF() {
    return geotiff || (geotiff = load("https://cdn.jsdelivr.net/npm/geotiff@2.1.3/dist-browser/geotiff.js", function () { return !!window.GeoTIFF; }));
  }
  function needStreetView() {
    if (streetView) return streetView;
    // the page's shared loader (js/soil-gmap.js) when it has one, so the Maps script only goes in once
    if (window.SoilMap) streetView = SoilMap.load().then(function () { return google.maps.importLibrary("streetView"); })
      .then(function (lib) { return new lib.StreetViewService(); }, function (e) { throw new Error(/refused/.test(e && e.message) ? "google_refused" : "no_google_key"); });
    else streetView = new Promise(function (ok, bad) {
      if (!KEY) { bad(new Error("no_google_key")); return; }
      window.gm_authFailure = function () { bad(new Error("google_refused")); }; // key, billing or API not allowed
      var cb = "__spotFinderMaps";
      window[cb] = function () {
        google.maps.importLibrary("streetView").then(function (lib) { ok(new lib.StreetViewService()); }, bad);
      };
      load("https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(KEY) + "&v=weekly&loading=async&callback=" + cb,
        function () { return true; }).catch(bad);
    });
    streetView.catch(function () { streetView = null; });
    return streetView;
  }

  // one SoilGrids property (top 5 cm mean, g/kg) for a ~5 km tile around a point
  function wcsTile(prop, lat, lng, signal) {
    var d = 0.025;
    var url = WCS + prop + ".map&SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=" + prop + "_0-5cm_mean&FORMAT=image/tiff"
      + "&SUBSET=long(" + (lng - d).toFixed(4) + "," + (lng + d).toFixed(4) + ")&SUBSET=lat(" + (lat - d).toFixed(4) + "," + (lat + d).toFixed(4) + ")"
      + "&SUBSETTINGCRS=http://www.opengis.net/def/crs/EPSG/0/4326&OUTPUTCRS=http://www.opengis.net/def/crs/EPSG/0/4326";
    return fetch(url, { signal: signal })
      .then(function (r) { if (!r.ok) throw new Error("soilgrids_" + r.status); return r.arrayBuffer(); })
      .then(function (buf) { return GeoTIFF.fromArrayBuffer(buf); })
      .then(function (t) { return t.getImage(); })
      .then(function (img) {
        return img.readRasters().then(function (r) { return { v: r[0], w: img.getWidth(), h: img.getHeight() }; });
      });
  }
  // The cell at the point, or (SoilGrids leaves holes, even in farmland) the nearest cell with soil
  // within about 2.5 km. Negative or 0 means no soil there: water, ice, rock, city.
  function soilAt(lat, lng, signal) {
    return needGeoTIFF().then(function () {
      return Promise.all(["sand", "silt", "clay"].map(function (p) { return wcsTile(p, lat, lng, signal); }));
    }).then(function (g) {
      var w = g[0].w, h = g[0].h, cx = (w - 1) / 2, cy = (h - 1) / 2, best = -1, bestD = Infinity;
      for (var k = 0; k < w * h; k++) {
        if (!(g[0].v[k] > 0 && g[1].v[k] > 0 && g[2].v[k] > 0)) continue;
        var dx = k % w - cx, dy = Math.floor(k / w) - cy, dd = dx * dx + dy * dy;
        if (dd < bestD) { bestD = dd; best = k; }
      }
      if (best < 0) return null;
      var a = g[0].v[best], b = g[1].v[best], c = g[2].v[best], t = a + b + c;
      var sand = Math.round(a * 1000 / t) / 10, clay = Math.round(c * 1000 / t) / 10, silt = Math.round((100 - sand - clay) * 10) / 10;
      var cellKm = 0.05 * 111 / w; // the tile is 0.05 degrees across
      return { sand: sand, silt: silt, clay: clay, texture: window.Soil ? Soil.texture(sand, silt, clay) : null,
        nearKm: Math.round(Math.sqrt(bestD) * cellKm * 10) / 10 };
    });
  }
  function wrbAt(lat, lng, signal) {
    return fetch(REST + "/classification/query?lon=" + lng + "&lat=" + lat + "&number_classes=1", { signal: signal })
      .then(function (r) { return r.ok ? r.json() : null; }).then(function (c) { return (c && c.wrb_class_name) || null; }, function () { return null; });
  }

  // a random point on land, spread evenly over the globe's surface (most of Earth is sea, so check for soil)
  function randomPoint() {
    var lat = Math.asin(2 * Math.random() - 1) * 180 / Math.PI, lng = Math.random() * 360 - 180;
    return { lat: Math.max(-60, Math.min(72, lat)), lng: lng }; // no Antarctica, no high Arctic
  }
  function panoNear(sv, p) {
    return sv.getPanorama({ location: { lat: p.lat, lng: p.lng }, radius: SEARCH_M, preference: "nearest", sources: ["google"] })
      .then(function (r) { return r && r.data && r.data.location ? r.data.location : null; }, function () { return null; });
  }

  function find(opts) {
    opts = opts || {};
    var signal = opts.signal, say = opts.onProgress || function () {};
    return Promise.all([needStreetView(), needGeoTIFF()]).then(function (got) {
      var sv = got[0], n = 0;
      function attempt() {
        if (signal && signal.aborted) throw new DOMException("Aborted", "AbortError");
        if (++n > TRIES) throw new Error("no_spot_found");
        say("Looking for a spot (" + n + ")…");
        var p = randomPoint();
        return panoNear(sv, p).then(function (loc) {
          if (!loc) return attempt();
          var lat = loc.latLng.lat(), lng = loc.latLng.lng();
          return soilAt(lat, lng, signal).then(function (soil) {
            if (!soil || !soil.texture) return attempt(); // Street View in a city or on rock: no soil to guess
            return wrbAt(lat, lng, signal).then(function (wrb) {
              soil.wrb = wrb;
              return { lat: lat, lng: lng, panoId: loc.pano, heading: Math.round(Math.random() * 360), label: loc.description || null, soil: soil };
            });
          });
        });
      }
      return attempt();
    });
  }

  // Keep one spot ready ahead: call when the lobby opens (finds spot 1), then next() at each round change.
  function pipeline(total) {
    var ctl = new AbortController(), given = 0, ahead = null;
    function fetchAhead() { ahead = given < total ? find({ signal: ctl.signal }) : null; if (ahead) ahead.catch(function () {}); }
    fetchAhead();
    return {
      ready: function () { return ahead; },                       // the spot that will be handed out next
      next: function () {                                          // hand it out and start finding the one after
        if (!ahead) return Promise.reject(new Error("no_more_spots"));
        var p = ahead; given++; p.then(fetchAhead, fetchAhead);
        return p;
      },
      stop: function () { ctl.abort(); }
    };
  }

  return { find: find, pipeline: pipeline, soilAt: soilAt };
})();
