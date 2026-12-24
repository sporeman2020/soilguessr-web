"""Soilguessr's generic world map, made of places where you can see the ground: country roads through farmland,
meadows, woods, scrub, heath, bare rock and sand, past ditches and dirt tracks; not town centres or concrete.

    python -I tools/natural_spots.py cities15000.txt countryInfo.txt maps/world.json [count] [seed]

The inputs are GeoNames' free dumps (CC BY 4.0, https://download.geonames.org/export/dump/), as for
tools/world_map.py: the towns are only where to start looking. For each town (at most 25 a country, in countries with
Google Street View), it looks 4 to 12 km out, takes a few points on the minor roads there (the kind Street View
covers), and asks OpenStreetMap (the free Overpass API) what is mapped within 250 m of each:

    for:     natural=wood/scrub/grassland/heath/bare_rock/scree/sand/wetland/fell/beach/shingle,
             landuse=farmland/meadow/grass/forest/orchard/vineyard, waterway=ditch/drain,
             highway=track, unpaved surfaces (dirt, ground, gravel, earth, sand, grass, compacted, mud)
    against: buildings, landuse=residential/commercial/industrial/retail/construction

The best point is kept if it's mostly nature (few buildings, no built-up land). It saves as it goes and starts again
where it left off. Overpass is asked politely: one question at a time, a pause between, a longer one when it's busy.
Then fill in the soil:  python -I tools/soil_for_map.py maps/world.json
Standard library only.
"""
import json
import math
import os
import random
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

# public Overpass servers, tried in turn: a busy one (or one that refuses) hands the question to the next
APIS = ["https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass-api.de/api/interpreter"]
api_at = [0]
UA = "Soilguessr map maker (soilguessr.com; one query at a time)"
PAUSE = 4.0   # seconds between questions: gentle on the public servers (well under their fair-use limits)
PER_COUNTRY = 25
STREETVIEW = set("""
US CA MX GT CR PA DO PR BR AR CL CO PE UY EC BO
GB IE FR ES PT IT NL BE LU CH AT DE DK NO SE FI IS PL CZ SK HU RO BG GR HR SI RS MK ME AL EE LV LT UA TR MT CY AD
IL JO AE QA IN BD LK TH MY SG ID PH KH LA TW JP KR MN KG KZ BT
AU NZ ZA BW LS SZ NA KE UG NG GH SN TN RW
""".split())

NAT = "wood|scrub|grassland|heath|bare_rock|scree|sand|wetland|fell|beach|shingle"
LAND = "farmland|meadow|grass|forest|orchard|vineyard|allotments"
URBAN = "residential|commercial|industrial|retail|construction"
UNPAVED = "unpaved|dirt|ground|gravel|earth|sand|grass|compacted|fine_gravel|mud"


def ask(query, tries=6):
    data = urllib.parse.urlencode({"data": query}).encode()
    for i in range(tries):
        api = APIS[api_at[0] % len(APIS)]
        try:
            req = urllib.request.Request(api, data=data, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            api_at[0] += 1                          # busy or refusing: the next server, after a pause
            time.sleep(5 * (i + 1))
        except Exception:
            api_at[0] += 1
            time.sleep(5 * (i + 1))
    return None


def offset(lat, lng, km, bearing):
    r = km / 6371.0
    la, lo, b = math.radians(lat), math.radians(lng), math.radians(bearing)
    la2 = math.asin(math.sin(la) * math.cos(r) + math.cos(la) * math.sin(r) * math.cos(b))
    lo2 = lo + math.atan2(math.sin(b) * math.sin(r) * math.cos(la), math.cos(r) - math.sin(la) * math.sin(la2))
    return math.degrees(la2), (math.degrees(lo2) + 540) % 360 - 180


def road_points(lat, lng, rnd):
    """points on minor roads within 2.5 km (tracks too, but fewer of them: Street View rarely drives those)"""
    q = '[out:json][timeout:25];way(around:2500,%f,%f)[highway~"^(secondary|tertiary|unclassified|track)$"];out geom 60;' % (lat, lng)
    d = ask(q)
    time.sleep(PAUSE)
    pts = []
    for w in (d or {}).get("elements", []):
        g = w.get("geometry") or []
        if len(g) < 2:
            continue
        hw = (w.get("tags") or {}).get("highway")
        if hw == "track" and rnd.random() < 0.7:
            continue
        p = g[rnd.randrange(len(g))]
        pts.append((p["lat"], p["lon"], hw))
    rnd.shuffle(pts)
    return pts[:3]


def nature_at(lat, lng):
    a = "(around:250,%f,%f)" % (lat, lng)
    b = "(around:400,%f,%f)" % (lat, lng)
    q = ("[out:json][timeout:25];"
         '(way%s[natural~"^(%s)$"];way%s[landuse~"^(%s)$"];relation%s[natural~"^(%s)$"];relation%s[landuse~"^(%s)$"];)->.nat;'
         'way%s[waterway~"^(ditch|drain)$"]->.ditch;'
         "way%s[highway=track]->.track;"
         'way%s[surface~"^(%s)$"]->.unpaved;'
         "way%s[building]->.bld;"
         '(way%s[landuse~"^(%s)$"];relation%s[landuse~"^(%s)$"];)->.urban;'
         ".nat out count;.ditch out count;.track out count;.unpaved out count;.bld out count;.urban out count;"
         ) % (a, NAT, a, LAND, a, NAT, a, LAND, a, b, b, UNPAVED, a, a, URBAN, a, URBAN)
    d = ask(q)
    time.sleep(PAUSE)
    if not d:
        return None
    counts = [int((e.get("tags") or {}).get("total", 0)) for e in d.get("elements", []) if e.get("type") == "count"]
    if len(counts) != 6:
        return None
    keys = ["nature", "ditch", "track", "unpaved", "buildings", "urban"]
    return dict(zip(keys, counts))


def score(n):
    return 2 * n["nature"] + 3 * n["ditch"] + 2 * n["track"] + 2 * n["unpaved"] - 0.5 * n["buildings"] - 4 * n["urban"]


def good(n):
    # mostly nature: at most one patch of built-up land nearby, few buildings, and clearly more ground than concrete
    return n["urban"] <= 1 and n["buildings"] <= 10 and (n["nature"] + n["ditch"] + n["track"] + n["unpaved"]) >= 2 and score(n) > 4


def main(cities_path, countries_path, out_path, count=500, seed=11):
    names = {}
    with open(countries_path, encoding="utf-8") as f:
        for line in f:
            if line.startswith("#") or not line.strip():
                continue
            p = line.rstrip("\n").split("\t")
            if len(p) > 4:
                names[p[0]] = p[4]
    towns = {}
    with open(cities_path, encoding="utf-8") as f:
        for line in f:
            p = line.rstrip("\n").split("\t")
            if len(p) < 15 or p[8] not in STREETVIEW:
                continue
            try:
                towns.setdefault(p[8], []).append((p[1], names.get(p[8], p[8]), float(p[4]), float(p[5])))
            except ValueError:
                continue
    rnd = random.Random(seed)
    pool = []
    for cc in sorted(towns):
        t = towns[cc][:]
        rnd.shuffle(t)
        pool.extend(t[:PER_COUNTRY])
    rnd.shuffle(pool)

    # carry on where a run left off
    spots, tried = [], set()
    state_path = out_path + ".progress.json"
    if os.path.exists(state_path):
        with open(state_path, encoding="utf-8") as f:
            st = json.load(f)
        spots, tried = st.get("spots", []), set(st.get("tried", []))
        print(len(spots), "spots so far,", len(tried), "towns tried", flush=True)

    def save():
        with open(state_path, "w", encoding="utf-8") as f:
            json.dump({"spots": spots, "tried": sorted(tried)}, f, ensure_ascii=False)
        out = {
            "name": "Around the World",
            "about": str(len(spots)) + " country roads through farmland, woods, meadows, scrub and bare ground, chosen with "
                     "OpenStreetMap (ODbL) near towns from GeoNames (CC BY 4.0) in countries with Street View. "
                     "Soil from tools/soil_for_map.py.",
            "spots": spots,
        }
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)

    for town, country, lat, lng in pool:
        if len(spots) >= count:
            break
        key = town + "|" + country
        if key in tried:
            continue
        tried.add(key)
        best = None
        for _ in range(2):                              # two places 4-12 km out from the town
            plat, plng = offset(lat, lng, rnd.uniform(4, 12), rnd.uniform(0, 360))
            for (qlat, qlng, hw) in road_points(plat, plng, rnd):
                n = nature_at(qlat, qlng)
                if not n:
                    continue
                if good(n) and (not best or score(n) > best[0]):
                    best = (score(n), qlat, qlng, hw, n)
            if best:
                break
        if best:
            s, qlat, qlng, hw, n = best
            spots.append({"label": "Near " + town + ", " + country, "lat": round(qlat, 6), "lng": round(qlng, 6), "road": hw, "ground": n})
            print("[%d/%d] near %s, %s  score %.1f  %s" % (len(spots), count, town, country, s, n), flush=True)
        else:
            print("  (nothing natural enough near %s, %s)" % (town, country), flush=True)
        save()
    save()
    print("done:", len(spots), "spots ->", out_path, flush=True)


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) < 3:
        print(__doc__)
        sys.exit(1)
    main(a[0], a[1], a[2], int(a[3]) if len(a) > 3 else 500, int(a[4]) if len(a) > 4 else 11)
