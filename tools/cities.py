#!/usr/bin/env python3
"""Writes data/cities.json, the City Ranking's list (city-ranking.html).

Every city of 15,000 people or more, from GeoNames (geonames.org, CC BY 4.0;
the page credits it), biggest first. Districts of a bigger city and places
that are gone are left out. A row's id is the GeoNames id, which is permanent.
The page keeps a copy of each rated city with its rating, so a new list never
changes or drops a rating.

    python3 tools/cities.py <folder>

<folder> holds cities15000.txt, admin1CodesASCII.txt and countryInfo.txt from
https://download.geonames.org/export/dump/ (keep them out of the repo).
"""

import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Part of a bigger city, historical, abandoned, destroyed; and the numbered
# districts filed as places of their own ("Paris 15 Vaugirard", "Marseille 08").
SKIP = {"PPLX", "PPLH", "PPLQ", "PPLW"}
NUMBERED = re.compile(r"^(Paris|Marseille|Lyon) \d\d")
# Other names people type, by GeoNames id.
ALSO = {
    5128581: "nyc manhattan brooklyn", 6325494: "quebec city", 1566083: "saigon hcmc",
    1275339: "bombay", 1275004: "calcutta", 1264527: "madras", 1277333: "bangalore",
    1816670: "peking", 1809858: "canton", 4140963: "washington dc d.c.", 703448: "kiev",
    1298824: "rangoon", 2542997: "marrakech", 2548885: "fez", 5368361: "la",
    5391959: "sf", 4560349: "philly", 1821274: "macao", 3522507: "oaxaca de juarez",
    745044: "constantinople", 498817: "leningrad", 1581130: "ha noi", 3530597: "cdmx",
}


def rows_of(path):
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            if line.strip() and not line.startswith("#"):
                yield line.rstrip("\n").split("\t")


def main(src):
    countries = {r[0]: [r[4], r[8]] for r in rows_of(os.path.join(src, "countryInfo.txt"))}
    admin = {r[0]: r[1] for r in rows_of(os.path.join(src, "admin1CodesASCII.txt"))}
    found = []
    for r in rows_of(os.path.join(src, "cities15000.txt")):
        if r[7] in SKIP or r[8] not in countries or NUMBERED.match(r[1]):
            continue
        found.append((int(r[14] or 0), int(r[0]), r[1], r[2], r[8], admin.get(r[8] + "." + r[10], ""),
                      round(float(r[4]), 3), round(float(r[5]), 3)))
    found.sort(key=lambda c: (-c[0], c[1]))
    regions, at, rows = [""], {"": 0}, []
    for _, gid, name, plain, cc, region, lat, lng in found:
        if region not in at:
            at[region] = len(regions)
            regions.append(region)
        row = [gid, name, at[region], cc, lat, lng]
        # The plain spelling, where stripping accents alone doesn't give it (Łódź, Ærø).
        also = " ".join(x for x in (plain if needs_plain(name, plain) else "", ALSO.get(gid, "")) if x)
        if also:
            row.append(also)
        rows.append(row)
    used = {r[3] for r in rows}
    out = {
        "_about": "The City Ranking's list (city-ranking.html, assets/cities.js), written by tools/cities.py "
                  "from GeoNames (geonames.org, CC BY 4.0). rows: GeoNames id, name, index into regions, "
                  "country code, lat, lng, other names to search by; biggest city first.",
        "countries": {k: v for k, v in sorted(countries.items()) if k in used},
        "regions": regions,
        "rows": rows,
    }
    path = os.path.join(ROOT, "data", "cities.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    print("{} cities in {} countries, {:.0f} KB".format(len(rows), len(used), os.path.getsize(path) / 1024))


def needs_plain(name, plain):
    import unicodedata
    bare = "".join(c for c in unicodedata.normalize("NFD", name) if not unicodedata.combining(c))
    keep = lambda t: "".join(c for c in t.lower() if c.isalnum())
    return keep(bare) != keep(plain)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
