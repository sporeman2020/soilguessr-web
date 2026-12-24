"""Make Soilguessr's generic world map: random towns in countries with Google Street View, as a map file.

    python -I tools/world_map.py cities15000.txt countryInfo.txt maps/world.json [count] [seed]

The two inputs are GeoNames' free dumps (CC BY 4.0, https://download.geonames.org/export/dump/):
cities15000.txt (every place with 15,000+ people) and countryInfo.txt (country names). Town centres sit on
roads, so Street View has a view there. At most 25 towns a country, so no one country fills the map.
Then fill in the soil with:  python -I tools/soil_for_map.py maps/world.json   (about 13 s a place)
Standard library only.
"""
import json
import random
import sys

# countries where Google Street View covers the roads well (official coverage)
STREETVIEW = set("""
US CA MX GT CR PA DO PR BR AR CL CO PE UY EC BO
GB IE FR ES PT IT NL BE LU CH AT DE DK NO SE FI IS PL CZ SK HU RO BG GR HR SI RS MK ME AL EE LV LT UA TR MT CY AD
IL JO AE QA IN BD LK TH MY SG ID PH KH LA TW JP KR MN KG KZ BT
AU NZ ZA BW LS SZ NA KE UG NG GH SN TN RW
""".split())
PER_COUNTRY = 25


def main(cities_path, countries_path, out_path, count=500, seed=7):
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
            if len(p) < 15:
                continue
            cc = p[8]
            if cc not in STREETVIEW:
                continue
            try:
                lat, lng = float(p[4]), float(p[5])
            except ValueError:
                continue
            towns.setdefault(cc, []).append({"label": p[1] + ", " + names.get(cc, cc), "lat": round(lat, 5), "lng": round(lng, 5)})
    rnd = random.Random(seed)
    pool = []
    for cc in sorted(towns):
        t = towns[cc][:]
        rnd.shuffle(t)
        pool.extend(t[:PER_COUNTRY])
    rnd.shuffle(pool)
    spots = pool[:count]
    out = {
        "name": "Around the World",
        "about": str(len(spots)) + " random towns in countries with Street View (GeoNames, CC BY 4.0). Soil from tools/soil_for_map.py.",
        "spots": spots,
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(len(spots), "spots from", len(towns), "countries ->", out_path)


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) < 3:
        print(__doc__)
        sys.exit(1)
    main(a[0], a[1], a[2], int(a[3]) if len(a) > 3 else 500, int(a[4]) if len(a) > 4 else 7)
