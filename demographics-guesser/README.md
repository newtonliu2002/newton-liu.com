# Demographics Guesser

A map game on newton-liu.com: the page shows the racial and ethnic makeup
of a U.S. place at the 2020 census, and the player guesses the place. The
places are the 50 largest metro areas. A switch at the top of the panel
(Newton, 2026-11-28) shows the same place two ways: **Metro areas** (the
default), the whole metro, and **City limits**, its first-named city alone
(Dallas–Fort Worth ↔ Dallas). Switching keeps the game: the same mystery
place and the same guesses. Each wrong guess shows how far away the answer
is and how alike the two places' makeup is ("% alike" = 100% minus half the
summed gaps). No direction and no arrows: Newton found direction made it
too easy. Hints unlock as guesses miss: population after 2, region after
4, state after 5. Six guesses.

Live at https://newton-liu.com/demographics-guesser/ (noindex while under
construction).

## Files

- `index.html`, `style.css`, `app.js`: the page. No build step. The map
  marks no city until it is guessed (Newton, 2026-11-28). Leaflet
  1.9.4 from unpkg (SRI-pinned) for the map; Esri's World Dark / Light
  Gray Base tiles (keyless, no city names), which follow the site's
  Black / White ground (localStorage `theme`, the site's own key).
- `data/metros.json`: the places, each metro with `city`, its first-named
  city's own numbers. Built, never hand-edited. `data/census-metros-p2.json`
  and `data/census-p2.json` keep the census counts they were built from.
- After changing `app.js` or `style.css`, restamp its `?v=` in index.html
  (the first 8 hex of `shasum -a 256 <file>`), or browsers keep the old one.
- `tools/build_data.py`: builds it from Wikipedia.

## The data

Run in this order (keep `<cache-dir>` and the census folder outside the repo):

```bash
python3 -I demographics-guesser/tools/build_data.py fetch <cache-dir>
python3 -I demographics-guesser/tools/build_data.py census <census-folder>
python3 -I demographics-guesser/tools/build_data.py census-metros <census-folder> <cache-dir>
python3 -I demographics-guesser/tools/build_data.py metros <cache-dir> 50
```

`fetch` downloads Wikipedia's metro list and its list of cities with every
city's article (about 10 requests). `metros` writes `data/metros.json` and
stops if a metro's first-named city has no complete table.

### The City limits view

Each metro's first-named city: its shares come from its 2020 census race
and ethnicity table on Wikipedia (the census's table P2: every race counts
only non-Hispanic people, and Hispanic or Latino is its own group, so the
eight shares add up to 100%). When the city's own article has no complete
table, the builder tries "Demographics of <city>", then the Census Bureau's
own table P2 in `data/census-p2.json` (`"via": "census"`). Nothing is filled
in by guesswork. Its 2020 population comes from Wikipedia's "List of United
States cities by population".

**From the Census Bureau (2026-11-28, Newton's OK):** cities whose Wikipedia
tables leave groups out or mix definitions (no earlier revision had a
complete one either): Phoenix, San Antonio, Fort Worth, Austin, Portland,
Milwaukee, Mesa, Miami, Minneapolis, Pittsburgh, Providence and Grand
Rapids. One plain request per city to data.census.gov (it refuses Python's
own client; don't work around that), saved as `p2_<geoid>.json`:

```bash
curl -sS -A "DemographicsGuesserDataBuild/1.0 (static game data)" -o p2_0455000.json \
  "https://data.census.gov/api/access/data/table?id=DECENNIALPL2020.P2&g=160XX00US0455000"
```

The place codes are `GEOIDS` in build_data.py; `census` checks that each
table's groups add up to its total. Houston's table, fetched the same way,
matched Wikipedia's to the decimal. A metro's city missing a table: add its
code to GEOIDS, fetch its file, rerun `census`, then `metros`.

### The Metro areas view

The list, its order and the 2025 estimates (the population hint) come from
Wikipedia's "Metropolitan statistical area" (2023 delineations, each row's
code in an HTML comment). Every metro's shares and 2020 total come from the
Census Bureau's 2020 table P2 for the metro as it was drawn in 2020: the
census was tabulated on those, so a few metros are slightly smaller or
larger than today's (Cleveland's code changed in 2023: 17410, looked up as
17460; `CODE_2020`). A metro is called by the first city in its official
name, or by a short name in `METRO_NAMES` (Dallas–Fort Worth, Washington,
D.C. ...); the other cities in its name and a few nicknames (Inland Empire,
Twin Cities, Bay Area ...) are `aliases` a player can type. Its pin is its
first-named city, from the city list (San Francisco's is moved from out at
sea to downtown: `COORD_FIX`).

```bash
# one plain request per metro, its code from msa.json, saved as m_<code>.json
curl -sS -A "DemographicsGuesserDataBuild/1.0 (static game data)" -o m_35620.json \
  "https://data.census.gov/api/access/data/table?id=DECENNIALPL2020.P2&g=310XX00US35620"
```

## Modes

- **Daily**: one place a day by the visitor's own date, the same for
  everyone; #1 is 28 November 2026. The order is a fixed shuffle of the
  ids (`ORDER_SEED`) after the days already served (`SERVED` in app.js).
  Changing the places reshuffles the days to come, so before publishing
  that, list every day served so far in `SERVED`.
- **Practice**: a random place, none repeated until all have come.

Results, the streak, the view and the mi/km choice stay in the visitor's
browser (localStorage `demoguess_v1`; the game under `by.metro`, one game for
both views; `by.city` holds results from before the views were joined).
