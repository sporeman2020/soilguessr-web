"""Make Sentinel's ship-tracking rounds from open AIS ship positions.

    python -I tools/ship_rounds.py --suez boat-positions.csv --noaa AIS_2023_06_15.zip --dma aisdk-2025-06-15.zip -o maps/ship-rounds.json

Each round is one ship at one moment T, picked while it is under way. The player gets its name, type and flag
and the Sentinel-2 picture around its position at T, with the ship drawn as an arrow on its heading and the path it
came along; no written clues (no place, date, speed or heading). They guess where it was at T.
Only ships with a real name, type and flag make rounds, so Suez (anonymised ids) is left out unless --suez is given. The track around T is kept (one point per 10 minutes) for the reveal.

Sources (both public):
  --suez  MovingPandas' Suez Canal positions, 20-24 March 2021 (the Ever Given blockage), anonymised ship ids:
          https://raw.githubusercontent.com/movingpandas/movingpandas-examples/main/data/boat-positions.csv
          Ships get placeholder names.
  --noaa  NOAA MarineCadastre daily AIS files (US waters, public domain), e.g.
          https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2023/AIS_2023_06_15.zip
          Only cargo ships and tankers of 100 m or more, in the port areas listed in NOAA_AREAS.
  --dma   Danish Maritime Authority daily AIS files (free, no login; about 600 MB zipped each), e.g.
          http://aisdata.ais.dk/aisdk-2025-06-15.zip  (older years under http://aisdata.ais.dk/2023/ etc.)
          Same filter (Class A cargo ships and tankers of 100 m or more), in the areas listed in DMA_AREAS.

Not used: Norway's Kystverket has no direct-download file (its historic AIS is an interactive map service), and the
free Singapore data found (Mendeley "AIS Data from 11 ports") sits behind a browser challenge, so no plain download.
"""
import argparse, csv, io, json, math, random, zipfile, zlib
from datetime import datetime, timezone

# ---------------------------------------------------------------- places named in the clues
SUEZ_PLACES = [
    ("the Port Said anchorage", 31.42, 32.36), ("Port Said", 31.26, 32.31), ("the canal at El Kantara", 30.85, 32.31),
    ("the Ballah bypass", 30.75, 32.32), ("Lake Timsah, Ismailia", 30.58, 32.29), ("the Great Bitter Lake", 30.35, 32.38),
    ("the Little Bitter Lake", 30.20, 32.50), ("the canal at Shallufa", 30.07, 32.55), ("Port Tewfik, Suez", 29.95, 32.56),
    ("the Suez anchorage", 29.85, 32.55), ("the Gulf of Suez", 29.55, 32.62),
]
NOAA_AREAS = {  # name: (south, west, north, east), and the places named in clues there
    "Los Angeles and Long Beach": ((33.30, -118.70, 34.00, -117.80), [
        ("the Port of Los Angeles", 33.73, -118.26), ("the Port of Long Beach", 33.75, -118.21), ("Angels Gate", 33.71, -118.25),
        ("the San Pedro Bay anchorage", 33.70, -118.15), ("the Catalina Channel", 33.45, -118.40), ("Point Vicente", 33.74, -118.41),
        ("Huntington Beach", 33.60, -118.05)]),
    "Houston and Galveston": ((28.80, -95.40, 29.85, -94.30), [
        ("the Port of Houston", 29.73, -95.27), ("the Houston Ship Channel at Morgans Point", 29.68, -94.99),
        ("Texas City", 29.38, -94.89), ("Bolivar Roads, Galveston", 29.34, -94.75), ("the Galveston anchorage", 29.15, -94.60),
        ("the Galveston fairway", 29.00, -94.45)]),
    "New York": ((40.20, -74.30, 40.80, -73.60), [
        ("the Ambrose Channel", 40.46, -73.83), ("the Verrazzano Narrows", 40.60, -74.04), ("Port Newark", 40.68, -74.14),
        ("the Kill Van Kull", 40.64, -74.10), ("Sandy Hook", 40.47, -74.01), ("the Rockaway shore", 40.53, -73.80)]),
    "Puget Sound and Juan de Fuca": ((47.00, -125.00, 48.70, -122.20), [
        ("the mouth of the Strait of Juan de Fuca", 48.45, -124.70), ("Port Angeles", 48.15, -123.43),
        ("Admiralty Inlet", 48.10, -122.65), ("Seattle", 47.60, -122.35), ("Tacoma", 47.27, -122.42), ("Haro Strait", 48.50, -123.20)]),
    "Chesapeake and Hampton Roads": ((36.70, -76.50, 37.40, -75.70), [
        ("Cape Henry", 36.93, -76.00), ("Hampton Roads", 36.98, -76.32), ("Norfolk", 36.90, -76.33),
        ("the Chesapeake Bay Bridge-Tunnel", 37.03, -76.08), ("the Thimble Shoal Channel", 36.96, -76.15)]),
    "Lower Mississippi": ((28.80, -90.30, 30.10, -88.90), [
        ("Southwest Pass", 28.95, -89.43), ("Head of Passes", 29.15, -89.25), ("Venice, Louisiana", 29.27, -89.35),
        ("New Orleans", 29.95, -90.06), ("the river at Pointe a la Hache", 29.58, -89.80)]),
    "Savannah": ((31.85, -81.25, 32.20, -80.60), [
        ("the Savannah River entrance", 32.03, -80.85), ("the Port of Savannah", 32.12, -81.14), ("Tybee Roads", 32.02, -80.90)]),
}
DMA_AREAS = {  # Danish waters, same layout as NOAA_AREAS
    "Oresund": ((55.30, 12.40, 56.20, 13.05), [
        ("Helsingor and Helsingborg", 56.04, 12.65), ("Copenhagen", 55.69, 12.60), ("the Drogden channel", 55.53, 12.72),
        ("the Oresund Bridge", 55.57, 12.85), ("Malmo", 55.61, 12.98), ("Ven island", 55.91, 12.69)]),
    "Great Belt": ((54.75, 10.55, 55.95, 11.40), [
        ("the Great Belt Bridge", 55.34, 11.03), ("Nyborg", 55.31, 10.80), ("Korsor", 55.33, 11.14), ("Sprogo", 55.33, 10.97),
        ("the south tip of Langeland", 54.73, 10.73), ("Kalundborg Fjord", 55.68, 11.00), ("Rosnaes", 55.73, 10.87)]),
    "Skagen and the north Kattegat": ((57.00, 9.80, 58.10, 11.30), [
        ("Grenen, Skagen", 57.75, 10.64), ("Skagen harbour", 57.72, 10.59), ("Hirtshals", 57.59, 9.96),
        ("Frederikshavn", 57.44, 10.55), ("Laeso", 57.27, 11.00), ("the Skagen anchorage", 57.65, 10.75)]),
    "Kattegat": ((55.95, 10.60, 57.00, 12.30), [
        ("Anholt", 56.70, 11.55), ("Hjelm island", 56.13, 10.80), ("Kullen", 56.30, 12.45), ("Grenaa", 56.41, 10.93),
        ("Sjaellands Odde", 55.98, 11.28), ("the Aarhus Bay entrance", 56.10, 10.45)]),
    "Fehmarn Belt and Kadet Channel": ((54.25, 10.80, 54.85, 12.70), [
        ("Fehmarn", 54.45, 11.15), ("Rodby", 54.65, 11.35), ("Gedser", 54.57, 11.93), ("the Kadet Channel", 54.45, 12.15),
        ("Darsser Ort", 54.48, 12.50), ("Kiel Bight", 54.50, 10.60)]),
    "Bornholm": ((54.75, 14.20, 55.60, 15.50), [
        ("Ronne", 55.10, 14.69), ("Hammer Odde", 55.30, 14.77), ("Christianso", 55.32, 15.19), ("Bornholmsgat", 55.30, 14.40),
        ("Dueodde", 54.99, 15.07), ("Nexo", 55.06, 15.13)]),
}
NAMES = ["Kestrel Bay", "Amber Coast", "Nordic Harrier", "Silver Tern", "Ocean Lark", "Cape Marlin", "Blue Heron", "Iron Gull",
         "Coral Dawn", "Atlas Ridge", "Morning Swift", "Granite Sound", "Polar Wren", "Saffron Tide", "Copper Bay", "Jade Horizon",
         "Delta Plover", "Saltmarsh", "Harbour Finch", "Ember Strait", "Tidewater Rose", "North Cormorant", "Basalt Star", "Linen Cape"]
TYPES = {range(70, 80): "cargo ship", range(80, 90): "tanker"}  # no ferries: they shuttle back and forth instead of following a route

def km(a, b, c, d):
    r = math.pi / 180
    x = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))

def bearing(a, b, c, d):
    r = math.pi / 180
    y = math.sin((d - b) * r) * math.cos(c * r)
    x = math.cos(a * r) * math.sin(c * r) - math.sin(a * r) * math.cos(c * r) * math.cos((d - b) * r)
    return (math.degrees(math.atan2(y, x)) + 360) % 360

def compass(deg):
    return ["north", "north-northeast", "northeast", "east-northeast", "east", "east-southeast", "southeast", "south-southeast",
            "south", "south-southwest", "southwest", "west-southwest", "west", "west-northwest", "northwest", "north-northwest"][round(deg / 22.5) % 16]

def near(places, lat, lng):
    name, plat, plng = min(places, key=lambda p: km(lat, lng, p[1], p[2]))
    d = km(lat, lng, plat, plng)
    return ("near " + name) if d < 6 else "about %d km from %s" % (round(d), name)

def when(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%d %b %Y, %H:%M UTC").lstrip("0")

# Flag state from the first three digits of the MMSI (the ITU Maritime Identification Digits)
MID = {
    "201": "Albania", "205": "Belgium", "209": "Cyprus", "210": "Cyprus", "211": "Germany", "212": "Cyprus", "215": "Malta",
    "218": "Germany", "219": "Denmark", "220": "Denmark", "224": "Spain", "225": "Spain", "226": "France", "227": "France",
    "228": "France", "229": "Malta", "230": "Finland", "231": "Faroe Islands", "232": "United Kingdom", "233": "United Kingdom",
    "234": "United Kingdom", "235": "United Kingdom", "236": "Gibraltar", "237": "Greece", "238": "Croatia", "239": "Greece",
    "240": "Greece", "241": "Greece", "242": "Morocco", "244": "Netherlands", "245": "Netherlands", "246": "Netherlands",
    "247": "Italy", "248": "Malta", "249": "Malta", "250": "Ireland", "251": "Iceland", "253": "Luxembourg", "255": "Portugal (Madeira)",
    "256": "Malta", "257": "Norway", "258": "Norway", "259": "Norway", "261": "Poland", "263": "Portugal", "265": "Sweden",
    "266": "Sweden", "271": "Turkey", "273": "Russia", "275": "Latvia", "276": "Estonia", "277": "Lithuania",
    "303": "United States (Alaska)", "304": "Antigua and Barbuda", "305": "Antigua and Barbuda", "308": "Bahamas", "309": "Bahamas",
    "311": "Bahamas", "314": "Barbados", "316": "Canada", "319": "Cayman Islands", "338": "United States", "341": "Saint Kitts and Nevis",
    "351": "Panama", "352": "Panama", "353": "Panama", "354": "Panama", "355": "Panama", "356": "Panama", "357": "Panama",
    "366": "United States", "367": "United States", "368": "United States", "369": "United States", "370": "Panama", "371": "Panama",
    "372": "Panama", "373": "Panama", "374": "Panama", "375": "Saint Vincent and the Grenadines", "376": "Saint Vincent and the Grenadines",
    "377": "Saint Vincent and the Grenadines", "412": "China", "413": "China", "414": "China", "416": "Taiwan", "419": "India",
    "431": "Japan", "432": "Japan", "440": "South Korea", "441": "South Korea", "470": "United Arab Emirates", "477": "Hong Kong",
    "503": "Australia", "518": "Cook Islands", "525": "Indonesia", "533": "Malaysia", "538": "Marshall Islands", "548": "Philippines",
    "563": "Singapore", "564": "Singapore", "565": "Singapore", "566": "Singapore", "567": "Thailand", "572": "Tuvalu", "574": "Vietnam",
    "576": "Vanuatu", "577": "Vanuatu", "613": "Cameroon", "620": "Comoros", "636": "Liberia", "637": "Liberia", "657": "Nigeria",
    "664": "Seychelles", "667": "Sierra Leone", "671": "Togo", "710": "Brazil", "725": "Chile"}
def flag_of(key):
    """'noaa-366123456' -> 'United States'; None when the source has no MMSI (Suez) or the code isn't listed."""
    mmsi = key.split("-", 1)[1] if "-" in key else ""
    return MID.get(mmsi[:3]) if len(mmsi) == 9 and mmsi.isdigit() else None

# ---------------------------------------------------------------- reading
def read_suez(path):
    tracks = {}
    with open(path, encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            t = datetime.strptime(r["ais_pos_timestamp"], "%d/%m/%Y %H:%M").replace(tzinfo=timezone.utc).timestamp()
            tracks.setdefault("suez-" + r["ID"], []).append([t, float(r["latitude"]), float(r["longitude"]), None, None])
    meta = {k: {"name": None, "type": None, "length": None, "area": "Suez Canal", "places": SUEZ_PLACES, "source": "suez"} for k in tracks}
    return tracks, meta

def read_noaa(path):
    tracks, meta = {}, {}
    boxes = [(name, box, places) for name, (box, places) in NOAA_AREAS.items()]
    with zipfile.ZipFile(path) as z:
        with z.open(z.namelist()[0]) as raw:
            for r in csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8", errors="replace")):
                try:
                    vt = int(float(r["VesselType"] or 0)); ln = float(r["Length"] or 0)
                    if ln < 100 or not any(vt in k for k in TYPES): continue
                    lat, lng = float(r["LAT"]), float(r["LON"])
                except ValueError:
                    continue
                area = next((b for b in boxes if b[1][0] <= lat <= b[1][2] and b[1][1] <= lng <= b[1][3]), None)
                if not area: continue
                k = "noaa-" + r["MMSI"]
                t = datetime.strptime(r["BaseDateTime"], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).timestamp()
                tracks.setdefault(k, []).append([t, lat, lng, float(r["SOG"] or 0), float(r["COG"] or 0)])
                if k not in meta:
                    meta[k] = {"name": (r["VesselName"] or "").strip().title() or None, "type": next(v for kk, v in TYPES.items() if vt in kk),
                               "length": round(ln), "area": area[0], "places": area[2], "source": "noaa"}
    return tracks, meta

def read_dma(path):
    """Danish Maritime Authority daily file (aisdk-YYYY-MM-DD.zip): one big CSV, decimal points, text ship types."""
    # The whole track in Danish waters is kept (ships pass through several areas); the area is the one the ship is in
    # at T (see rounds_for), and clues name the nearest place in any area.
    tracks, meta, last = {}, {}, {}
    S, W, N, E = 54.2, 7.5, 58.3, 15.6
    places = [p for _, ps in DMA_AREAS.values() for p in ps]
    kinds = {"Cargo": "cargo ship", "Tanker": "tanker"}
    with zipfile.ZipFile(path) as z:
        with z.open(z.namelist()[0]) as raw:
            rows = csv.reader(io.TextIOWrapper(raw, encoding="utf-8", errors="replace"))
            next(rows)
            for r in rows:
                if len(r) < 17 or r[13] not in kinds or r[1] != "Class A": continue
                try:
                    ln = float(r[16] or 0)
                    if ln < 100: continue
                    lat, lng = float(r[3]), float(r[4])
                except ValueError:
                    continue
                if not (S <= lat <= N and W <= lng <= E): continue
                k = "dma-" + r[2]
                t = datetime.strptime(r[0], "%d/%m/%Y %H:%M:%S").replace(tzinfo=timezone.utc).timestamp()
                if t - last.get(k, -1e9) < 60: continue  # the file has a ping every few seconds; one a minute is plenty
                last[k] = t
                try: sog, cog = float(r[7]), float(r[8])
                except ValueError: sog = cog = None
                tracks.setdefault(k, []).append([t, lat, lng, sog, cog])
                if k not in meta:
                    nm = (r[12] or "").strip()
                    meta[k] = {"name": nm.title() if nm and nm.lower() != "unknown" else None, "type": kinds[r[13]], "length": round(ln),
                               "area": None, "areas": DMA_AREAS, "places": places, "source": "dma"}
    return tracks, meta

# ---------------------------------------------------------------- rounds
def rounds_for(tracks, meta, per_area, rng):
    out, by_area = [], {}
    for k, pts in tracks.items():
        pts.sort(key=lambda p: p[0])
        # speed and course from the positions where the file has none (or between pings)
        for i in range(1, len(pts)):
            a, b = pts[i - 1], pts[i]
            dt = (b[0] - a[0]) / 3600
            if pts[i][3] is None and dt > 0: pts[i][3] = km(a[1], a[2], b[1], b[2]) / 1.852 / dt
            if pts[i][4] is None or pts[i][3] < 0.5: pts[i][4] = bearing(a[1], a[2], b[1], b[2])
        if len(pts) < 20 or pts[-1][0] - pts[0][0] < 4 * 3600: continue
        travelled = sum(km(pts[i - 1][1], pts[i - 1][2], pts[i][1], pts[i][2]) for i in range(1, len(pts)))
        if travelled < 25: continue
        # T: under way (5-25 kn), at least 2 h after the track starts and 30 min before it ends
        # and with an earlier sighting 2-4 h before it
        cand, j = [], 0
        for i, p in enumerate(pts):
            while pts[j][0] < p[0] - 4 * 3600: j += 1
            if p[3] and 5 <= p[3] <= 25 and pts[-1][0] - p[0] >= 1800 and p[0] - pts[j][0] >= 2 * 3600:
                cand.append(i)
        area = meta[k]["area"]
        if area is None and cand:  # tracks over several areas: the area holding most of the candidate moments
            def area_of(p):
                return next((a for a, (b, _) in meta[k]["areas"].items() if b[0] <= p[1] <= b[2] and b[1] <= p[2] <= b[3]), None)
            names = [area_of(pts[i]) for i in cand]
            counts = {a: names.count(a) for a in set(names) if a}
            if not counts: continue
            area = max(sorted(counts), key=counts.get)
            cand = [i for i, a in zip(cand, names) if a == area]
        if not cand: continue
        by_area.setdefault(area, []).append((k, pts, cand))
    for area, ships in by_area.items():
        rng.shuffle(ships)
        for k, pts, cand in ships[:per_area]:
            m, i = meta[k], rng.choice(cand)
            T = pts[i]
            # an earlier sighting 2-4 h before T, as far back as the track allows
            back = [j for j in range(i) if 2 * 3600 <= T[0] - pts[j][0] <= 4 * 3600] or [0]
            e = pts[rng.choice(back)]
            name = m["name"] or NAMES[zlib.crc32(k.encode()) % len(NAMES)]
            track, last = [], None
            for p in pts:
                if abs(p[0] - T[0]) <= 8 * 3600 and (last is None or p[0] - last >= 600):
                    track.append([round(p[1], 4), round(p[2], 4), int((p[0] - T[0]) // 60)]); last = p[0]
            out.append({
                "id": k, "name": name, "placeholderName": not m["name"], "type": m["type"], "flag": flag_of(k), "length": m["length"],
                "area": area, "source": m["source"], "time": when(T[0]), "year": datetime.fromtimestamp(T[0], timezone.utc).year,
                "answer": {"lat": round(T[1], 5), "lng": round(T[2], 5), "heading": round(T[4]), "knots": round(T[3], 1)},
                "track": track})
    return out

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--suez"); ap.add_argument("--noaa", action="append", default=[]); ap.add_argument("--dma", action="append", default=[])
    ap.add_argument("--per-area", type=int, default=10, help="rounds per Danish area (Suez gets twice this)")
    ap.add_argument("--per-area-us", type=int, default=8, help="rounds per US area, kept lower so the US does not dominate")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("-o", "--out", default="maps/ship-rounds.json")
    a = ap.parse_args()
    rng, rounds = random.Random(a.seed), []
    if a.suez: rounds += rounds_for(*read_suez(a.suez), a.per_area * 2, rng)
    for f in a.noaa: rounds += rounds_for(*read_noaa(f), a.per_area_us, rng)
    for f in a.dma: rounds += rounds_for(*read_dma(f), a.per_area, rng)
    sources = {
        "suez": "MovingPandas example data (VesselsValue AIS), Suez Canal, March 2021; ship names are placeholders",
        "noaa": "NOAA Office for Coastal Management, MarineCadastre.gov AIS (public domain)",
        "dma": "Danish Maritime Authority historical AIS data (aisdata.ais.dk)"}
    json.dump({"about": "Sentinel ship-tracking rounds, made by tools/ship_rounds.py", "sources": sources, "rounds": rounds},
              open(a.out, "w", encoding="utf-8"), separators=(",", ":"))
    from collections import Counter
    print(len(rounds), "rounds:", dict(Counter(r["area"] for r in rounds)))
