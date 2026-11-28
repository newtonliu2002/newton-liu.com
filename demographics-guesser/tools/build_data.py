"""Build data/cities.json, the game's cities, from Wikipedia.

    python3 -I demographics-guesser/tools/build_data.py fetch <cache-dir>
    python3 -I demographics-guesser/tools/build_data.py census <p2-dir>
    python3 -I demographics-guesser/tools/build_data.py build <cache-dir> [50]
    python3 -I demographics-guesser/tools/build_data.py census-metros <p2-dir> <cache-dir>
    python3 -I demographics-guesser/tools/build_data.py metros <cache-dir> [50]

The game has two sets: metro areas (the default, data/metros.json) and
city limits (data/cities.json). The city commands come first below, the
metro ones after.

fetch  downloads into <cache-dir> (keep it outside the repo):
         list.json      "List of United States cities by population"
         articles.json  every city on that list, redirects followed
         demog.json     the "Demographics of <city>" articles the city
                        articles point to, for cities whose own article has
                        no 2020 race table (New York, Houston, D.C. ...)
         msa.json       "Metropolitan statistical area" (its table of the
                        metro areas, largest first, with their codes)
census reads census table P2 files downloaded by hand (see README.md:
       one curl per city in GEOIDS into <p2-dir>/p2_<geoid>.json) and
       writes data/census-p2.json, for the cities Wikipedia lacks.
build  reads them and writes demographics-guesser/data/cities.json: the 50
       (or the number given) largest cities whose table reads in full.
census-metros  reads each metro's table P2, downloaded by hand into
       <p2-dir>/m_<code>.json (README.md), and writes data/census-metros-p2.json.
metros writes data/metros.json: the 50 (or the number given) largest metro
       areas on Wikipedia's list, each with the census's own 2020 shares.

Where the numbers come from: each city's 2020 census race and ethnicity
table on Wikipedia (the census's table P2, "Hispanic or Latino, and not
Hispanic or Latino by race"). Every race is non-Hispanic and Hispanic or
Latino is its own group, so the eight shares add up to 100%. A city whose
table can't be read that way takes the Census Bureau's own table P2 from
data/census-p2.json if it is there (Newton's OK, 2026-11-28: Phoenix, San
Antonio, Fort Worth, Austin, Portland), and is otherwise left out and
listed at the end, never guessed at. Plain client name, no contact
details, a pause between requests.
"""
import json, math, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

API = "https://en.wikipedia.org/w/api.php"
UA = "DemographicsGuesserDataBuild/1.0 (static game data)"
OUT = Path(__file__).resolve().parent.parent / "data" / "cities.json"
CENSUS = OUT.parent / "census-p2.json"

# Census place codes (state + place FIPS) of the cities whose Wikipedia
# table is incomplete, keyed by the game's city id. Checked on reading by
# the place's name and its 2020 total.
GEOIDS = {
    "phoenix-az": "0455000", "san-antonio-tx": "4865000", "fort-worth-tx": "4827000",
    "austin-tx": "4805000", "portland-or": "4159000",
    # Added with the top 50 (2026-11-28):
    "milwaukee-wi": "5553000", "mesa-az": "0446000", "miami-fl": "1245000",
    "minneapolis-mn": "2743000",
}
P2 = {"total": "P2_001N", "hispanic": "P2_002N", "white": "P2_005N", "black": "P2_006N",
      "native": "P2_007N", "asian": "P2_008N", "pacific": "P2_009N", "other": "P2_010N",
      "multi": "P2_011N"}

CATS = ["white", "hispanic", "black", "asian", "multi", "native", "pacific", "other"]

STATES = {
    "AL": ("Alabama", "South"), "AK": ("Alaska", "West"), "AZ": ("Arizona", "West"),
    "AR": ("Arkansas", "South"), "CA": ("California", "West"), "CO": ("Colorado", "West"),
    "CT": ("Connecticut", "Northeast"), "DE": ("Delaware", "South"),
    "DC": ("District of Columbia", "South"), "FL": ("Florida", "South"),
    "GA": ("Georgia", "South"), "HI": ("Hawaii", "West"), "ID": ("Idaho", "West"),
    "IL": ("Illinois", "Midwest"), "IN": ("Indiana", "Midwest"), "IA": ("Iowa", "Midwest"),
    "KS": ("Kansas", "Midwest"), "KY": ("Kentucky", "South"), "LA": ("Louisiana", "South"),
    "ME": ("Maine", "Northeast"), "MD": ("Maryland", "South"),
    "MA": ("Massachusetts", "Northeast"), "MI": ("Michigan", "Midwest"),
    "MN": ("Minnesota", "Midwest"), "MS": ("Mississippi", "South"),
    "MO": ("Missouri", "Midwest"), "MT": ("Montana", "West"), "NE": ("Nebraska", "Midwest"),
    "NV": ("Nevada", "West"), "NH": ("New Hampshire", "Northeast"),
    "NJ": ("New Jersey", "Northeast"), "NM": ("New Mexico", "West"),
    "NY": ("New York", "Northeast"), "NC": ("North Carolina", "South"),
    "ND": ("North Dakota", "Midwest"), "OH": ("Ohio", "Midwest"), "OK": ("Oklahoma", "South"),
    "OR": ("Oregon", "West"), "PA": ("Pennsylvania", "Northeast"),
    "RI": ("Rhode Island", "Northeast"), "SC": ("South Carolina", "South"),
    "SD": ("South Dakota", "Midwest"), "TN": ("Tennessee", "South"), "TX": ("Texas", "South"),
    "UT": ("Utah", "West"), "VT": ("Vermont", "Northeast"), "VA": ("Virginia", "South"),
    "WA": ("Washington", "West"), "WV": ("West Virginia", "South"),
    "WI": ("Wisconsin", "Midwest"), "WY": ("Wyoming", "West"),
}


# ---------------------------------------------------------------- fetching

def api(params):
    url = API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def fetch_pages(titles):
    """{asked title: {title, revid, timestamp, wikitext}}, 40 per request."""
    got = {}
    for i in range(0, len(titles), 40):
        chunk = titles[i:i + 40]
        q = api({"action": "query", "prop": "revisions", "rvprop": "content|ids|timestamp",
                 "rvslots": "main", "titles": "|".join(chunk), "redirects": 1,
                 "format": "json", "formatversion": 2})["query"]
        normal = {n["from"]: n["to"] for n in q.get("normalized", [])}
        redirect = {r["from"]: r["to"] for r in q.get("redirects", [])}
        pages = {p["title"]: p for p in q["pages"]}
        for t in chunk:
            t2 = redirect.get(normal.get(t, t), normal.get(t, t))
            p = pages.get(t2)
            if not p or "revisions" not in p:
                print("  missing:", t)
                continue
            rev = p["revisions"][0]
            got[t] = {"title": t2, "revid": rev["revid"], "timestamp": rev["timestamp"],
                      "wikitext": rev["slots"]["main"]["content"]}
        print(f"  {len(got)} of {len(titles)}")
        time.sleep(1)
    return got


def fetch(cache):
    cache = Path(cache)
    msa = api({"action": "parse", "page": "Metropolitan statistical area",
               "prop": "wikitext|revid", "format": "json", "formatversion": 2})
    (cache / "msa.json").write_text(json.dumps(msa))
    lst = api({"action": "parse", "page": "List of United States cities by population",
               "prop": "wikitext|revid", "format": "json", "formatversion": 2})
    (cache / "list.json").write_text(json.dumps(lst))
    rows = list_rows(lst["parse"]["wikitext"])
    print(len(rows), "cities on the list")
    articles = fetch_pages([r["link"] for r in rows])
    (cache / "articles.json").write_text(json.dumps(articles))
    wanted = []
    for r in rows:
        a = articles.get(r["link"])
        got = a and read_demographics(a["wikitext"])
        if a and not (got and got["complete"]):
            wanted += demog_titles(r, a)
    print(len(set(wanted)), "'Demographics of' articles to try")
    (cache / "demog.json").write_text(json.dumps(fetch_pages(sorted(set(wanted)))))


def demog_titles(r, a):
    """Where a city's 2020 table may be instead: "Demographics of <city>"."""
    out = ["Demographics of " + a["title"], "Demographics of " + r["name"]]
    m = re.search(r"\[\[(Demographics of [^\]|#]+)|\{\{(?:Main|Further)\|(Demographics of [^}|]+)", a["wikitext"])
    if m:
        out.append((m.group(1) or m.group(2)).strip())
    return out


# ---------------------------------------------------------- wikitext tools

def strip_nested(text, open_, close):
    """Remove every {{...}}-style span, nested ones included."""
    out, depth, i = [], 0, 0
    while i < len(text):
        if text.startswith(open_, i):
            depth += 1
            i += len(open_)
        elif depth and text.startswith(close, i):
            depth -= 1
            i += len(close)
        else:
            if not depth:
                out.append(text[i])
            i += 1
    return "".join(out)


def clean(text):
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    text = re.sub(r"<ref[^>]*/>", "", text)
    text = re.sub(r"<ref[^>]*>.*?</ref>", "", text, flags=re.S)
    text = re.sub(r"\{\{\s*(?:partial|nowrap|small|nobold|abbr)\s*\|([^{}|]*)[^{}]*\}\}", r"\1", text, flags=re.I)
    text = strip_nested(text, "{{", "}}")
    text = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = text.replace("'''", "").replace("''", "").replace("&nbsp;", " ")
    return re.sub(r"\s+", " ", text).strip()


def split_cells(line, sep):
    """Split a table line on || or !! outside [[ ]] and {{ }}."""
    cells, depth, cur, i = [], 0, "", 0
    while i < len(line):
        two = line[i:i + 2]
        if two in ("[[", "{{"):
            depth += 1; cur += two; i += 2; continue
        if two in ("]]", "}}"):
            depth = max(0, depth - 1); cur += two; i += 2; continue
        if depth == 0 and two == sep:
            cells.append(cur); cur = ""; i += 2; continue
        cur += line[i]; i += 1
    cells.append(cur)
    return cells


def cell_parts(raw):
    """(attributes, content) of one cell: 'style=x | 12' -> ('style=x', '12')."""
    raw = re.sub(r"<ref[^>]*/>", "", raw)
    raw = re.sub(r"<ref[^>]*>.*?</ref>", "", raw, flags=re.S)
    depth = 0
    for i, ch in enumerate(raw):
        if raw[i:i + 2] in ("[[", "{{"):
            depth += 1
        elif raw[i:i + 2] in ("]]", "}}"):
            depth -= 1
        elif ch == "|" and depth == 0 and raw[i:i + 2] != "||":
            attrs = raw[:i]
            if "=" in attrs or attrs.strip().startswith("style"):
                return attrs, raw[i + 1:]
            break
    return "", raw


def tables(wikitext):
    """Each {| ... |} table as a list of rows, a row = [(is_header, attrs, text)]."""
    lines = wikitext.split("\n")
    i = 0
    while i < len(lines):
        if not lines[i].lstrip().startswith("{|"):
            i += 1
            continue
        # Every table, nested ones too (San Francisco's sits inside a layout
        # table): the scan goes on from the line after this one's start.
        depth, body, caption = 1, [], ""
        start = i
        i += 1
        while i < len(lines) and depth:
            s = lines[i].lstrip()
            if s.startswith("{|"):
                depth += 1
            elif s.startswith("|}"):
                depth -= 1
            if depth:
                body.append(lines[i])
            i += 1
        i = start + 1
        rows, row = [], []
        for line in body:
            s = line.strip()
            if s.startswith("|+"):
                caption += " " + clean(s[2:])
            elif s.startswith("|-"):
                if row:
                    rows.append(row)
                row = []
            elif s.startswith("!"):
                for c in split_cells(s[1:], "!!"):
                    for c2 in split_cells(c, "||"):
                        a, t = cell_parts(c2)
                        row.append((True, a, t))
            elif s.startswith("|"):
                for c in split_cells(s[1:], "||"):
                    a, t = cell_parts(c)
                    row.append((False, a, t))
            elif row:
                h, a, t = row[-1]
                row[-1] = (h, a, t + " " + s)
        if row:
            rows.append(row)
        yield caption, rows


def number(text):
    t = clean(text).replace(",", "").replace("%", "").strip()
    m = re.match(r"^-?\d+(?:\.\d+)?$", t)
    return float(t) if m else None


def category(label, nh_table):
    l = label.lower()
    nh = nh_table or "(nh)" in l or "non-hispanic" in l or "non hispanic" in l or "not hispanic" in l
    if l.startswith("total") or l == "population" or l.startswith("total population"):
        return "total"
    if ("hispanic" in l or "latino" in l) and not ("non-hispanic" in l or "(nh)" in l or "not hispanic" in l or "non hispanic" in l):
        return "hispanic"
    if not nh:
        return None
    if "pacific" in l or "hawaiian" in l:
        return "pacific"
    if "american indian" in l or "alaska" in l or "native american" in l or "indigenous" in l:
        return "native"
    if "two or more" in l or "multiracial" in l or "mixed" in l or "multi-racial" in l:
        return "multi"
    if "other" in l:
        return "other"
    if "white" in l:
        return "white"
    if "black" in l or "african" in l:
        return "black"
    if "asian" in l:
        return "asian"
    return None


def expand(row):
    """Row cells with colspans repeated, so column indexes line up."""
    out = []
    for h, a, t in row:
        m = re.search(r"colspan\s*=\s*\"?(\d+)", a)
        out.extend([(h, a, t)] * (int(m.group(1)) if m else 1))
    return out


def read_table(caption, rows, lenient=False):
    """The 2020 shares in one table, or None if it isn't a 2020 NH table.

    lenient: treat race rows without "non-Hispanic" in their label as
    non-Hispanic. Only used for a table that has all eight groups and adds
    up to 100% (within 0.6): if its races counted Hispanic people too,
    they would be counted twice and the total would be far over 100.
    """
    if len(rows) < 5:
        return None
    head_rows = [expand(r) for i, r in enumerate(rows)
                 if all(c[0] for c in r) or (i < 2 and any("2020" in clean(t) for _, _, t in r))]
    flat = " ".join(clean(t) for r in rows[:3] for _, _, t in r)
    nh_table = lenient or bool(re.search(r"NH = Non-Hispanic|excludes Latinos from the racial", caption + " " + flat, re.I))
    # Which column holds 2020: a count ("Pop 2020") beats a percentage.
    pop_col = pct_col = None
    for r in head_rows:
        for j, (_, _, t) in enumerate(r):
            ct = clean(t)
            if "2020" not in ct:
                continue
            if re.search(r"pop", ct, re.I) and pop_col is None:
                pop_col = j
            elif "%" in ct and pct_col is None:
                pct_col = j
            elif pct_col is None and pop_col is None and re.fullmatch(r"\D*2020\D*", ct):
                pct_col = j
    if pop_col is None and pct_col is None:
        return None
    counts, pcts = {}, {}
    for r in rows:
        r = expand(r)
        if r in head_rows:
            continue
        label = clean(r[0][2]) if r else ""
        cat = category(label, nh_table)
        if not cat:
            continue
        def at(col):
            return number(r[col][2]) if col is not None and col < len(r) else None
        c, p = at(pop_col), at(pct_col)
        if c is not None and cat not in counts:
            counts[cat] = c
        if p is not None and cat not in pcts:
            pcts[cat] = p
    shares = None
    if counts.get("total") and all(k in counts for k in ("white", "hispanic", "black", "asian")):
        total = counts["total"]
        shares = {k: counts[k] / total * 100 for k in CATS if k in counts}
        source = "count"
    elif all(k in pcts for k in ("white", "hispanic", "black", "asian")):
        shares = {k: pcts[k] for k in CATS if k in pcts}
        source = "percent"
    if not shares:
        return None
    s = sum(shares.values())
    complete = all(k in shares for k in CATS)
    if not 98.0 <= s <= 102.0:
        return None
    return {"shares": shares, "complete": complete, "sum": s, "how": source,
            "total": counts.get("total"), "caption": caption.strip()[:120]}


def read_demographics(wikitext):
    best = None
    for lenient in (False, True):
        for caption, rows in tables(wikitext):
            try:
                got = read_table(caption, rows, lenient)
            except Exception:
                got = None
            if lenient and got and not (got["complete"] and abs(got["sum"] - 100) <= 0.6):
                got = None
            if got and (best is None or (got["complete"] and not best["complete"])):
                best = got
        if best and best["complete"]:
            return best
    return best


# ---------------------------------------------------------------- the list

# Wikipedia's coordinate for San Francisco is the middle of the whole city
# and county, out at sea because of the Farallon Islands: use downtown.
COORD_FIX = {("San Francisco", "CA"): (37.7793, -122.4193)}


def list_rows(wikitext):
    start = wikitext.find("! rowspan=2 | Municipality")
    end = wikitext.find("\n|}", start)
    out = []
    for rank, row in enumerate([r for r in wikitext[start:end].split("\n|-")[1:] if "{{coord" in r], 1):
        link = re.search(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", row)
        state = re.search(r"\n\|\s*\[\[[^\]|]+\|([A-Z]{2})\]\]", row)
        pops = re.search(r"\{\{change\|invert=on\|(\d+)\|(\d+)\}\}", row)
        coord = re.search(r"\{\{coord\|([\d.]+)\|([NS])\|([\d.]+)\|([EW])", row)
        lat = float(coord.group(1)) * (1 if coord.group(2) == "N" else -1)
        lon = float(coord.group(3)) * (1 if coord.group(4) == "E" else -1)
        name = (link.group(2) or link.group(1)).strip()
        lat, lon = COORD_FIX.get((name, state.group(1) if state else None), (lat, lon))
        out.append({"rank": rank, "link": link.group(1).strip(),
                    "name": (link.group(2) or link.group(1)).strip(),
                    "st": state.group(1) if state else None,
                    "pop2025": int(pops.group(1)), "pop2020": int(pops.group(2)),
                    "lat": lat, "lon": lon})
    return out


def census_p2(folder):
    """data/census-p2.json from the P2 files saved in `folder`."""
    out = {}
    lst = None
    for cid, geo in GEOIDS.items():
        f = Path(folder, f"p2_{geo}.json")
        head, vals = json.loads(f.read_text())["response"]["data"][:2]
        row = dict(zip(head, vals))
        counts = {k: int(row[v]) for k, v in P2.items()}
        if sum(counts[k] for k in CATS) != counts["total"]:
            sys.exit(f"{cid}: the groups don't add up to the total")
        out[cid] = {"geoid": geo, "name": row["NAME"], "counts": counts}
        print(f"  {cid}: {row['NAME']}, {counts['total']:,}")
    CENSUS.write_text(json.dumps({
        "source": "U.S. Census Bureau, 2020 Census Redistricting Data (P.L. 94-171), table P2, "
                  "via data.census.gov/api/access/data/table?id=DECENNIALPL2020.P2&g=160XX00US<geoid>",
        "fetched": time.strftime("%Y-%m-%d"),
        "cities": out}, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(out)} cities written to {CENSUS}")


def round_shares(shares):
    """One decimal each, adjusted (largest remainder) so they total 100.0."""
    tenths = {k: shares.get(k, 0.0) * 10 for k in CATS}
    total = sum(tenths.values())
    tenths = {k: v * 1000 / total for k, v in tenths.items()}
    floor = {k: math.floor(v) for k, v in tenths.items()}
    left = 1000 - sum(floor.values())
    for k in sorted(CATS, key=lambda k: tenths[k] - floor[k], reverse=True)[:left]:
        floor[k] += 1
    return {k: floor[k] / 10 for k in CATS}


def build(cache, top=50):
    """The `top` largest cities whose 2020 table can be read in full."""
    cache, top = Path(cache), int(top)
    lst = json.loads((cache / "list.json").read_text())
    articles = json.loads((cache / "articles.json").read_text())
    demog = json.loads((cache / "demog.json").read_text()) if (cache / "demog.json").exists() else {}
    rows = list_rows(lst["parse"]["wikitext"])
    census = json.loads(CENSUS.read_text())["cities"] if CENSUS.exists() else {}
    cities, skipped, partial = [], [], []
    for r in rows:
        a = articles.get(r["link"])
        if not a:
            skipped.append((r["name"], "article missing"))
            continue
        got, page = read_demographics(a["wikitext"]), a
        for t in demog_titles(r, a):
            d = demog.get(t)
            if got and got["complete"]:
                break
            if d and d["title"] != a["title"]:
                got2 = read_demographics(d["wikitext"])
                if got2 and (not got or (got2["complete"] and not got["complete"])):
                    got, page = got2, d
        cid = re.sub(r"[^a-z0-9]+", "-", f'{r["name"]} {r["st"]}'.lower()).strip("-")
        via = "wikipedia"
        if not (got and got["complete"]) and cid in census:
            n = census[cid]["counts"]
            got = {"shares": {k: n[k] / n["total"] * 100 for k in CATS}, "complete": True}
            via = "census"
        if not got:
            skipped.append((r["name"], "no 2020 table read"))
            continue
        if not got["complete"]:
            partial.append((r["name"], sorted(set(CATS) - set(got["shares"]))))
            skipped.append((r["name"], "table lacks " + ", ".join(sorted(set(CATS) - set(got["shares"])))))
            continue
        if not r["st"] or r["st"] not in STATES:
            skipped.append((r["name"], "state?"))
            continue
        state, region = STATES[r["st"]]
        cities.append({
            "id": cid,
            "name": r["name"], "st": r["st"], "state": state, "region": region,
            "rank": r["rank"], "pop2020": r["pop2020"], "pop2025": r["pop2025"],
            "lat": r["lat"], "lon": r["lon"],
            "d": round_shares(got["shares"]),
            "wiki": a["title"], "src": page["title"] if via == "wikipedia" else a["title"],
            "rev": page["revid"] if via == "wikipedia" else None, "via": via,
        })
    cities.sort(key=lambda c: c["rank"])
    left_out = [n for n, _ in skipped]
    last_rank = cities[top - 1]["rank"] if len(cities) >= top else None
    cities = cities[:top]
    # Rank among the cities kept, so "the 30 largest" means 30 cities.
    for i, c in enumerate(cities, 1):
        c["rank"] = i
    meta = {
        "built": time.strftime("%Y-%m-%d"),
        "list_revid": lst["parse"].get("revid"),
        "source": "Wikipedia: each city's 2020 census race and ethnicity table (census table P2); "
                  "where Wikipedia's is incomplete (via: census), the Census Bureau's own table P2 "
                  "(data.census.gov, DECENNIALPL2020.P2); city list, populations and coordinates "
                  "from 'List of United States cities by population'",
        "cats": CATS,
    }
    OUT.write_text(json.dumps({"meta": meta, "cities": cities}, ensure_ascii=False, separators=(",", ":")))
    print(f"{len(cities)} cities written to {OUT}")
    print("from the Census Bureau's table:", ", ".join(c["name"] for c in cities if c["via"] == "census") or "none")
    print(f"left out of the {top} (no complete 2020 table on Wikipedia):")
    for r in rows:
        if last_rank and r["rank"] > last_rank:
            break
        for name, why in skipped:
            if name == r["name"]:
                print(f"   #{r['rank']} {name} — {why}")


# ------------------------------------------------------------------ metros

CENSUS_METROS = OUT.parent / "census-metros-p2.json"
METROS_OUT = OUT.parent / "metros.json"

# The 2020 census was tabulated on the 2020 metro areas. A metro whose code
# changed in the 2023 redrawing (Wikipedia's list uses those) is looked up
# under its 2020 code.
CODE_2020 = {"17410": "17460"}   # Cleveland (2023) = Cleveland–Elyria (2020)

# Short names. Without an entry, a metro is called by the first city in
# its official name. `aliases` are other names a player may type for it.
METRO_NAMES = {
    "19100": "Dallas–Fort Worth", "40140": "Riverside–San Bernardino",
    "41860": "San Francisco–Oakland", "33460": "Minneapolis–St. Paul",
    "45300": "Tampa–St. Petersburg", "47260": "Virginia Beach–Norfolk",
    "47900": "Washington, D.C.", "34980": "Nashville", "31140": "Louisville",
}
DROP_ALIASES = {"Wyoming"}   # Grand Rapids' suburb reads as the state
METRO_ALIASES = {
    "40140": ["Inland Empire"], "41860": ["Bay Area"], "33460": ["Twin Cities", "Saint Paul"],
    "45300": ["Tampa Bay"], "47260": ["Hampton Roads"], "19100": ["Metroplex"],
    "47900": ["DC"], "35620": ["NYC"], "31080": ["LA"],
}


def msa_rows(wikitext):
    """The metro areas in the article's table, largest (2025 estimate) first."""
    start = wikitext.find("The 387 metropolitan statistical areas")
    end = wikitext.find("\n|}", start)
    out = []
    for chunk in wikitext[start:end].split("\n|-")[1:]:
        m = re.search(r"<!--\s*(\d{5})\s*-->\s*\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", chunk)
        p = re.search(r"\{\{change\|invert=on\|(\d+)\|(\d+)\}\}", chunk)
        if not (m and p):
            continue
        title = (m.group(3) or m.group(2)).strip()
        names, st = re.match(r"^(.*?),\s*([A-Z]{2}(?:-[A-Z]{2})*),?\s*MSA$", title).groups()
        out.append({"code": m.group(1), "article": m.group(2).split("#")[0].strip(),
                    "title": title, "cities": [c.strip() for c in names.split("–")],
                    "states": st.split("-"), "pop2025": int(p.group(1)), "pop2020adj": int(p.group(2))})
    return out


def census_metros(folder, cache):
    """data/census-metros-p2.json from the m_<code>.json files in `folder`."""
    rows = msa_rows(json.loads(Path(cache, "msa.json").read_text())["parse"]["wikitext"])
    out = {}
    for r in rows:
        code = CODE_2020.get(r["code"], r["code"])
        f = Path(folder, f"m_{code}.json")
        if not f.exists():
            continue
        head, vals = json.loads(f.read_text())["response"]["data"][:2]
        row = dict(zip(head, vals))
        counts = {k: int(row[v]) for k, v in P2.items()}
        if sum(counts[k] for k in CATS) != counts["total"]:
            sys.exit(f"{code}: the groups don't add up to the total")
        out[r["code"]] = {"code2020": code, "name": row["NAME"], "counts": counts}
    CENSUS_METROS.write_text(json.dumps({
        "source": "U.S. Census Bureau, 2020 Census Redistricting Data (P.L. 94-171), table P2, "
                  "for each metropolitan statistical area as delineated in 2020, via "
                  "data.census.gov/api/access/data/table?id=DECENNIALPL2020.P2&g=310XX00US<code>",
        "fetched": time.strftime("%Y-%m-%d"),
        "metros": out}, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(out)} metro areas written to {CENSUS_METROS}")


def metros(cache, top=50):
    cache, top = Path(cache), int(top)
    msa = json.loads((cache / "msa.json").read_text())["parse"]
    lst = json.loads((cache / "list.json").read_text())["parse"]["wikitext"]
    places = {(r["name"], r["st"]): r for r in list_rows(lst)}
    census = json.loads(CENSUS_METROS.read_text())["metros"]
    out, missing = [], []
    for rank, r in enumerate(msa_rows(msa["wikitext"])[:top], 1):
        c = census.get(r["code"])
        if not c:
            missing.append(r["title"])
            continue
        lead = r["cities"][0].split("/")[0].replace("Nashville-Davidson", "Nashville")
        st = r["states"][0]
        place = places.get((lead, st))
        if not place:
            sys.exit(f"no coordinates for {lead}, {st}")
        n = c["counts"]
        names = [x.split("/")[0] for x in r["cities"]]
        out.append({
            "id": "m" + r["code"], "name": METRO_NAMES.get(r["code"], lead),
            "st": st, "states": r["states"],
            "state": " · ".join(STATES[s][0] for s in r["states"]),
            "region": STATES[st][1], "rank": rank,
            "pop2025": r["pop2025"], "pop2020": n["total"],
            "lat": place["lat"], "lon": place["lon"],
            "d": round_shares({k: n[k] / n["total"] * 100 for k in CATS}),
            "aliases": [x for x in names + METRO_ALIASES.get(r["code"], [])
                        if x != METRO_NAMES.get(r["code"], lead) and x not in DROP_ALIASES
                        and x != "Nashville-Davidson"],
            "official": r["title"], "wiki": r["article"], "src": r["article"], "via": "census",
        })
    meta = {
        "built": time.strftime("%Y-%m-%d"), "msa_revid": msa.get("revid"),
        "source": "Metro areas, their order and 2025 estimates: Wikipedia, 'Metropolitan "
                  "statistical area' (2023 delineations). Shares and 2020 totals: the Census "
                  "Bureau's 2020 table P2 for each metro as delineated in 2020. Pins: the first "
                  "city in each metro's name, from 'List of United States cities by population'.",
        "cats": CATS,
    }
    METROS_OUT.write_text(json.dumps({"meta": meta, "cities": out}, ensure_ascii=False, separators=(",", ":")))
    print(f"{len(out)} metro areas written to {METROS_OUT}")
    if missing:
        print("no census table for:", "; ".join(missing))


if __name__ == "__main__":
    {"fetch": fetch, "census": census_p2, "build": build, "census-metros": census_metros,
     "metros": metros}[sys.argv[1]](*sys.argv[2:])
