# Demographics Guesser

A map game on newton-liu.com: the page shows the racial and ethnic makeup
of a U.S. city at the 2020 census, and the player guesses the city. Each
wrong guess shows its distance, the direction to the answer and how alike
the two cities' makeup is ("% alike" = 100% minus half the summed gaps).
Hints unlock as guesses miss: population after 2, region after 4, state
after 5. Six guesses.

Live at https://newton-liu.com/demographics-guesser/ (noindex while under
construction).

## Files

- `index.html`, `style.css`, `app.js`: the page. No build step. The map
  marks no city until it is guessed (Newton, 2026-11-28). Leaflet
  1.9.4 from unpkg (SRI-pinned) for the map; Esri's World Dark / Light
  Gray Base tiles (keyless, no city names), which follow the site's
  Black / White ground (localStorage `theme`, the site's own key).
- `data/cities.json`: the cities. Built, never hand-edited.
- After changing `app.js` or `style.css`, restamp its `?v=` in index.html
  (the first 8 hex of `shasum -a 256 <file>`), or browsers keep the old one.
- `tools/build_data.py`: builds it from Wikipedia.

## The data

Each city's shares come from its 2020 census race and ethnicity table on
Wikipedia (the census's table P2: every race counts only non-Hispanic
people, and Hispanic or Latino is its own group, so the eight shares add up
to 100%). When the city's own article has no complete table, the builder
tries "Demographics of <city>", then the Census Bureau's own table P2 in
`data/census-p2.json` (`"via": "census"` on the city). A city with neither
is left out, never filled in by guesswork. The city list, 2020 populations,
coordinates and the size order come from Wikipedia's "List of United
States cities by population".

```bash
python3 -I demographics-guesser/tools/build_data.py fetch <cache-dir>
python3 -I demographics-guesser/tools/build_data.py build <cache-dir> 30
```

Keep `<cache-dir>` outside the repo. `fetch` downloads the list and every
city's article (about 10 requests); `build` writes `data/cities.json` with
the N largest cities whose table reads in full (50 now) and prints the
ones it skipped.

**From the Census Bureau (2026-11-28, Newton's OK):** Phoenix, San Antonio,
Fort Worth, Austin and Portland; with the top 50, Milwaukee, Mesa, Miami and
Minneapolis. Their Wikipedia tables leave groups out or
mix definitions, and no earlier revision had a complete one. Their table P2
came from data.census.gov, one plain request per city (it refuses Python's
own client; don't work around that), saved as `p2_<geoid>.json`:

```bash
curl -sS -A "DemographicsGuesserDataBuild/1.0 (static game data)" -o p2_0455000.json \
  "https://data.census.gov/api/access/data/table?id=DECENNIALPL2020.P2&g=160XX00US0455000"
python3 -I demographics-guesser/tools/build_data.py census <folder-with-the-p2-files>
```

The place codes are `GEOIDS` in build_data.py; `census` checks that each
table's groups add up to its total. Houston's table, fetched the same way,
matched Wikipedia's to the decimal. A new city missing from Wikipedia: add
its code to GEOIDS, fetch its file, rerun `census`, then `build`.

## Modes

- **Daily**: one city a day by the visitor's own date, the same for
  everyone; #1 is 28 November 2026. The order is a fixed shuffle of the
  city ids (`ORDER_SEED`) after the days already served (`SERVED` in
  app.js). A different set of cities reshuffles the days to come, so before
  publishing one, list every day served so far in `SERVED`.
- **Practice**: a random city, none repeated until all have come.

Results, the streak and the mi/km choice stay in the visitor's browser
(localStorage `demoguess_v1`).
