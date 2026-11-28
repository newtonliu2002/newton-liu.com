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

- `index.html`, `style.css`, `app.js`: the page. No build step. Leaflet
  1.9.4 from unpkg (SRI-pinned) for the map; Esri's World Dark / Light
  Gray Base tiles (keyless, no city names), which follow the site's
  Black / White ground (localStorage `theme`, the site's own key).
- `data/cities.json`: the cities. Built, never hand-edited.
- `tools/build_data.py`: builds it from Wikipedia.

## The data

Each city's shares come from its 2020 census race and ethnicity table on
Wikipedia (the census's table P2: every race counts only non-Hispanic
people, and Hispanic or Latino is its own group, so the eight shares add up
to 100%). When the city's own article has no complete table, the builder
tries "Demographics of <city>". A city whose table can't be read in full is
left out, never filled in by guesswork. The city list, 2020 populations,
coordinates and the size order come from Wikipedia's "List of United
States cities by population".

```bash
python3 -I demographics-guesser/tools/build_data.py fetch <cache-dir>
python3 -I demographics-guesser/tools/build_data.py build <cache-dir> 30
```

Keep `<cache-dir>` outside the repo. `fetch` downloads the list and every
city's article (about 10 requests); `build` writes `data/cities.json` with
the N largest cities whose table reads in full (30 for now) and prints the
ones it skipped.

**Skipped from the top 30 (2026-11-28):** Phoenix, San Antonio, Fort Worth,
Austin and Portland. Their Wikipedia tables leave groups out or mix
definitions, and no earlier revision had a complete one, so the 30 are the
next-largest complete cities instead (Albuquerque, Fresno, Tucson,
Sacramento, Atlanta).

## Modes

- **Daily**: one city a day by the visitor's own date, the same for
  everyone; #1 is 28 November 2026. The order is a fixed shuffle of the
  city ids (`ORDER_SEED`), so rebuilding with a different set of cities
  changes which city falls on which day.
- **Practice**: a random city, none repeated until all have come.

Results, the streak and the mi/km choice stay in the visitor's browser
(localStorage `demoguess_v1`).
