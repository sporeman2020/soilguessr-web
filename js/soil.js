// Soil at a place: ISRIC SoilGrids 2.0 (250 m grid, worldwide). window.Soil.
//   Soil.lookup(lat, lng)    -> Promise<reading>, live from SoilGrids (slow: ~10 s, about 5 a minute per visitor)
//   Soil.forSpot(spot)       -> the reading stored with a map spot, else a live lookup
//   Soil.texture(sand, silt, clay) -> one of the 12 USDA texture classes (the same names as the login background)
//   Soil.parsePlace(text)    -> {lat, lng} or {panoId} from "lat, lng" or a Google Maps / GeoGuessr link
//
// A reading: { lat, lng, texture, sand, silt, clay, gravel, organicCarbon, ph, wrb, wrbTop: [[name, %], …], source }
//   sand/silt/clay/gravel in %, organicCarbon in g/kg, ph in pH units, all for the top 0–5 cm.
//   texture is null where SoilGrids has no soil: open water, ice, bare rock, the middle of some cities.
(function () {
  const API = "https://rest.isric.org/soilgrids/v2.0";
  const CACHE = "soilguessr-soil-cache"; // rounded to ~100 m, so a spot is only asked about once
  const DEPTH = "0-5cm";

  // USDA soil texture triangle (percentages of the fine earth, adding up to 100)
  function texture(sand, silt, clay) {
    if ([sand, silt, clay].some((v) => v == null || !Number.isFinite(v))) return null;
    const t = sand + silt + clay;
    if (t <= 0) return null;
    sand = (sand * 100) / t; silt = (silt * 100) / t; clay = (clay * 100) / t;
    if (silt + 1.5 * clay < 15) return "sand";
    if (silt + 2 * clay < 30) return "loamy sand";
    if (clay >= 40 && silt >= 40) return "silty clay";
    if (clay >= 40 && sand <= 45) return "clay";
    if (clay >= 35 && sand > 45) return "sandy clay";
    if (clay >= 27 && clay < 40 && sand <= 20) return "silty clay loam";
    if (clay >= 27 && clay < 40 && sand > 20 && sand <= 45) return "clay loam";
    if (clay >= 20 && clay < 35 && silt < 28 && sand > 45) return "sandy clay loam";
    if (silt >= 80 && clay < 12) return "silt";
    if ((silt >= 50 && clay >= 12 && clay < 27) || (silt >= 50 && silt < 80 && clay < 12)) return "silt loam";
    if (clay >= 7 && clay < 27 && silt >= 28 && silt < 50 && sand <= 52) return "loam";
    return "sandy loam";
  }

  const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE) || "{}"); } catch (e) { return {}; } };
  const keyOf = (lat, lng) => `${lat.toFixed(3)},${lng.toFixed(3)}`;
  function saveCache(k, v) {
    try {
      const c = readCache();
      c[k] = v;
      const keys = Object.keys(c);
      if (keys.length > 300) keys.slice(0, keys.length - 300).forEach((x) => delete c[x]); // keep it small
      localStorage.setItem(CACHE, JSON.stringify(c));
    } catch (e) {}
  }

  async function getJSON(url, signal) {
    for (let n = 0; ; n++) {
      const r = await fetch(url, { signal });
      if (r.status === 429) throw new Error("rate_limited");
      if (r.ok) {
        const body = await r.json().catch(() => null); // SoilGrids sometimes answers 200 with an empty body
        if (body) return body;
      }
      if (n >= 1 || (r.status && r.status < 500 && r.ok === false)) throw new Error(`soilgrids_${r.status}`);
      await new Promise((ok) => setTimeout(ok, 3000)); // one retry after a server hiccup
    }
  }

  // One property's top-layer mean, in its real units (SoilGrids stores whole numbers times d_factor)
  function value(layers, name) {
    const l = layers.find((x) => x.name === name);
    const v = l && l.depths && l.depths[0] && l.depths[0].values && l.depths[0].values.mean;
    return v == null ? null : v / (l.unit_measure.d_factor || 1);
  }

  const PROPS = ["sand", "silt", "clay", "cfvo", "soc", "phh2o"].map((p) => `property=${p}`).join("&");
  async function properties(lat, lng, signal) {
    const p = await getJSON(`${API}/properties/query?lon=${lng}&lat=${lat}&${PROPS}&depth=${DEPTH}&value=mean`, signal);
    const L = (p.properties && p.properties.layers) || [];
    const sand = value(L, "sand"), silt = value(L, "silt"), clay = value(L, "clay");
    return { sand, silt, clay, texture: texture(sand, silt, clay), gravel: value(L, "cfvo"), organicCarbon: value(L, "soc"), ph: value(L, "phh2o") };
  }

  // SoilGrids leaves holes in its texture map, even in farmland (Poltava, Punjab, Saskatchewan).
  // When the spot itself is a hole, try a few points around it and keep the nearest one with data.
  const RING = [[0.02, 0], [0, 0.03], [-0.02, 0], [0, -0.03], [0.045, 0.06], [-0.045, -0.06]]; // about 2–5 km
  async function lookup(lat, lng, { signal, onProgress } = {}) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error("bad_place");
    const k = keyOf(lat, lng);
    const hit = readCache()[k];
    if (hit) return { ...hit, source: "cache" };
    const [here, c] = await Promise.all([
      properties(lat, lng, signal),
      getJSON(`${API}/classification/query?lon=${lng}&lat=${lat}&number_classes=3`, signal).catch(() => null),
    ]);
    let props = here, nearKm = 0;
    if (!here.texture && c && c.wrb_class_name) { // a soil group but no texture: a hole, not water or rock
      for (const [dy, dx] of RING) {
        if (onProgress) onProgress("Nothing exactly here. Looking a few km around…");
        const y = lat + dy, x = lng + dx / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
        const near = await properties(y, x, signal).catch((e) => { if (e.name === "AbortError") throw e; return null; });
        if (near && near.texture) {
          props = near;
          nearKm = Math.round(Math.hypot(dy * 111, (x - lng) * 111 * Math.cos((lat * Math.PI) / 180)) * 10) / 10;
          break;
        }
      }
    }
    const reading = {
      lat, lng, ...props,
      nearKm,                          // 0: measured at the spot; else how far away the texture came from
      wrb: c && c.wrb_class_name || null,
      wrbTop: c && c.wrb_class_probability || [],
    };
    saveCache(k, reading);
    return { ...reading, source: "soilgrids" };
  }

  async function forSpot(spot, opts) {
    if (spot.soil && spot.soil.texture !== undefined) return { lat: spot.lat, lng: spot.lng, ...spot.soil, source: "map" };
    return lookup(spot.lat, spot.lng, opts);
  }

  // "41.9, -93.6", a Google Maps link (…/@lat,lng,… or ?q=/ll=/viewpoint=lat,lng, or !1s<pano>),
  // or a GeoGuessr result link that carries one of those.
  function parsePlace(text) {
    const s = String(text || "").trim();
    if (!s) return null;
    let str = s;
    try { str = decodeURIComponent(s); } catch (e) {}
    const num = "(-?\\d{1,3}(?:\\.\\d+)?)";
    const pats = [
      new RegExp(`@${num},${num}`),
      new RegExp(`[?&](?:q|ll|viewpoint|location|query|cbll)=${num},\\s*${num}`),
      new RegExp(`^${num}\\s*[, ]\\s*${num}$`),
    ];
    for (const re of pats) {
      const m = str.match(re);
      if (m) {
        const lat = parseFloat(m[1]), lng = parseFloat(m[2]);
        if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
      }
    }
    const pano = str.match(/!1s([A-Za-z0-9_-]{20,})/) || str.match(/[?&]pano=([A-Za-z0-9_-]{20,})/);
    if (pano) return { panoId: pano[1] };
    return null;
  }

  // Short, readable summary: "silt loam · Chernozems"
  function summary(r) {
    if (!r || !r.texture) return "No soil here (water, ice, rock or city)";
    return r.wrb ? `${r.texture} · ${r.wrb}` : r.texture;
  }

  window.Soil = { lookup, forSpot, texture, parsePlace, summary };
})();
