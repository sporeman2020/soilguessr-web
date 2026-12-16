"""Fill in the soil for every spot in a Soilguessr map file, from ISRIC SoilGrids 2.0.

    python -I tools/soil_for_map.py maps/starter.json            # only spots with no soil yet
    python -I tools/soil_for_map.py maps/starter.json --all      # ask again for every spot
    python -I tools/soil_for_map.py --at 42.03 -93.63            # just print one place

A map file is {"name": ..., "spots": [{"lat", "lng", "panoId"?, "heading"?, "pitch"?, "label"?, "soil"?}]},
the same shape of spot that brobro's server hands its players. Soil is worked out here, ahead of time,
because SoilGrids takes about 10 s per place and asks for no more than 5 requests a minute.
The texture names match js/soil.js and the 12 soils of the login background. Standard library only.
"""
import json
import math
import sys
import time
import urllib.error
import urllib.request

API = "https://rest.isric.org/soilgrids/v2.0"
PAUSE = 13  # seconds between places: two requests each, under SoilGrids' 5 a minute


def texture(sand, silt, clay):
    """USDA soil texture triangle. Same rules, same order as js/soil.js."""
    if None in (sand, silt, clay):
        return None
    t = sand + silt + clay
    if t <= 0:
        return None
    sand, silt, clay = sand * 100 / t, silt * 100 / t, clay * 100 / t
    if silt + 1.5 * clay < 15: return "sand"
    if silt + 2 * clay < 30: return "loamy sand"
    if clay >= 40 and silt >= 40: return "silty clay"
    if clay >= 40 and sand <= 45: return "clay"
    if clay >= 35 and sand > 45: return "sandy clay"
    if 27 <= clay < 40 and sand <= 20: return "silty clay loam"
    if 27 <= clay < 40 and 20 < sand <= 45: return "clay loam"
    if 20 <= clay < 35 and silt < 28 and sand > 45: return "sandy clay loam"
    if silt >= 80 and clay < 12: return "silt"
    if (silt >= 50 and 12 <= clay < 27) or (50 <= silt < 80 and clay < 12): return "silt loam"
    if 7 <= clay < 27 and 28 <= silt < 50 and sand <= 52: return "loam"
    return "sandy loam"


def get(url, tries=4):
    for n in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "soilguessr-map-tool"})
            with urllib.request.urlopen(req, timeout=90) as r:
                body = r.read()
            if body.strip():
                return json.loads(body)
            time.sleep(10 * (n + 1))  # SoilGrids sometimes answers 200 with an empty body
            continue
        except urllib.error.HTTPError as e:
            if e.code == 429 or e.code >= 500:
                time.sleep(30 * (n + 1))
                continue
            raise
        except (urllib.error.URLError, TimeoutError):
            time.sleep(10 * (n + 1))
    raise RuntimeError("SoilGrids didn't answer: " + url)


PROPS = "&".join("property=" + p for p in ("sand", "silt", "clay", "cfvo", "soc", "phh2o"))
# SoilGrids leaves holes in its texture map, even in farmland. Around a hole, try these offsets
# (degrees north, degrees east at the equator; about 2-5 km) and keep the nearest one with data.
RING = [(0.02, 0), (0, 0.03), (-0.02, 0), (0, -0.03), (0.045, 0.06), (-0.045, -0.06)]


def properties(lat, lng):
    p = get(f"{API}/properties/query?lon={lng}&lat={lat}&{PROPS}&depth=0-5cm&value=mean")
    v = {}
    for layer in p.get("properties", {}).get("layers", []):
        m = layer["depths"][0]["values"].get("mean")
        v[layer["name"]] = None if m is None else round(m / (layer["unit_measure"].get("d_factor") or 1), 1)
    return {
        "texture": texture(v.get("sand"), v.get("silt"), v.get("clay")),
        "sand": v.get("sand"), "silt": v.get("silt"), "clay": v.get("clay"),
        "gravel": v.get("cfvo"), "organicCarbon": v.get("soc"), "ph": v.get("phh2o"),
    }


def soil_at(lat, lng):
    here = properties(lat, lng)
    try:
        c = get(f"{API}/classification/query?lon={lng}&lat={lat}&number_classes=3")
    except Exception:
        c = {}
    near_km = 0
    if here["texture"] is None and c.get("wrb_class_name"):  # a soil group but no texture: a hole
        kx = max(0.2, math.cos(math.radians(lat)))
        for dy, dx in RING:
            time.sleep(PAUSE)
            try:
                near = properties(lat + dy, lng + dx / kx)
            except Exception:
                continue
            if near["texture"]:
                here = near
                near_km = round(math.hypot(dy * 111, dx / kx * 111 * kx), 1)
                break
    return {**here, "nearKm": near_km,
            "wrb": c.get("wrb_class_name"), "wrbTop": c.get("wrb_class_probability") or []}


def main(argv):
    if len(argv) >= 3 and argv[0] == "--at":
        print(json.dumps(soil_at(float(argv[1]), float(argv[2])), indent=2))
        return 0
    if not argv:
        print(__doc__)
        return 1
    path, redo = argv[0], "--all" in argv
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    # also redo spots that got a soil group but no texture (from before the hole search)
    todo = [s for s in data["spots"] if redo or "soil" not in s
            or (s["soil"].get("texture") is None and s["soil"].get("wrb") and "nearKm" not in s["soil"])]
    print(f"{len(todo)} of {len(data['spots'])} spots to look up", flush=True)
    for i, spot in enumerate(todo, 1):
        if i > 1:
            time.sleep(PAUSE)
        try:
            spot["soil"] = soil_at(spot["lat"], spot["lng"])
        except Exception as e:  # keep going; this spot is tried again next run
            print(f"[{i}/{len(todo)}] {spot.get('label', '')}: failed ({e})", flush=True)
            continue
        s = spot["soil"]
        near = f", {s['nearKm']} km away" if s.get("nearKm") else ""
        print(f"[{i}/{len(todo)}] {spot.get('label', '')}: {s['texture']} · {s['wrb']}"
              f"  (sand {s['sand']} silt {s['silt']} clay {s['clay']}{near})", flush=True)
        with open(path, "w", encoding="utf-8") as f:  # save as we go
            json.dump(data, f, indent=1, ensure_ascii=False)
            f.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
