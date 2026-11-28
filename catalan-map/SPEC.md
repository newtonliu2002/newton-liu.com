# Build spec: Catalan–Castilian sound-change map (v1, Explore mode)

## What this is

A static interactive map for a linguistics paper. Five points stand for five Romance languages. The user picks a sound change from a menu. Each point is then colored by whether that language underwent the change. Clicking a point shows example words with dictionary links.

**All linguistic content lives in the CSV files in `data/`. The code contains none.** The author will fill in and correct the content later by editing those files only.

## Hard rules

1. **Never invent linguistic content.** Do not write, guess, complete or "improve" any of the following, in the code or in the CSVs:
   - word forms
   - glosses
   - derivations
   - IPA
   - etymologies
   - categories
   - statuses
   - sources
   - notes

   An empty cell displays as "—".
2. **Data-driven.** Hard-code no language names, change names, categories or variety ids in the JavaScript. Derive everything from the CSVs.
   - The varieties come from `points.csv`.
   - Adding a row there, plus the matching columns in the other files, must add a sixth point with no code change.
3. **Static only.** Plain HTML, CSS and JavaScript. No framework, build step, backend, database, accounts or analytics.
4. **Build only what this spec lists.** No story mode, time slider, audio, animations or extra data fields. See "Later" at the end.
5. **Keep the CSV columns as they are.** Don't rename, reorder or delete them. Ignore unknown extra columns without errors.

## Stack and files

- **Files:** `index.html`, `style.css`, `app.js`, `README.md`, plus the provided `data/` folder.
- **Libraries:** Leaflet 1.9 and PapaParse 5, loaded from a CDN (unpkg or cdnjs).
- **Running and deploying:** run locally with `python3 -m http.server`; CSV loading fails from `file://`. The deploy target is GitHub Pages.
- **`README.md`** explains:
  - how to run the site locally
  - how to edit the CSVs, saving as **CSV UTF-8** so characters like ĕ, ʎ and ñ survive
  - how to add a change, a word or a variety

## Data (provided in `data/`, seeded with 8 changes)

**`points.csv`** has one row per variety: `id, language, city, lat, lng`. The `id` (e.g. `cat`) is the column prefix used in the other files.

**`categories.csv`** holds `order, category_id, label, description`. It sets the menu groups and their order.

**`changes.csv`** has one row per sound change, and each row is one map layer.
- Columns: `order, change_id, name, detail, unit, category_id, period, description, source, note`, plus one column per variety id (`cat, cas, por, occ, fra`).
- Each variety column answers *did this variety undergo this change?*
- Allowed values: `yes`, `no`, `unclear`, or blank (= no data).

**`words.csv`** has one row per example word of a change. A word appears in several rows if it illustrates several changes.
- Columns: `change_id, latin, gloss, derivation, note, old_cas_form, old_cat_form`, plus `<id>_form, <id>_ipa, <id>_link` for each variety id.
- `old_cas_form` and `old_cat_form` are reserved for a later feature. Load them but don't display them.

## Interface

**Layout.** The map fills the window. The sidebar sits on the left (~340 px) on wide screens. Under 700 px it becomes a collapsible bottom panel.

**Sidebar, top to bottom**

1. **Title and subtitle.** Placeholders `[Project title]` and `[Subtitle]` in `index.html`, for the author to edit.
2. **Change menu.**
   - Changes are grouped under category labels, in `categories.csv` order, and listed in `order` within each group.
   - Each item shows `name`, with `unit` in small text.
   - One change is selected at a time. The menu is keyboard-accessible.
3. **Selected-change panel.** Shows name, detail, category label, unit, period, description, source and note. Empty fields are hidden.
4. **Legend (fixed).** Underwent this change / Did not / Unclear / No data.
5. **Caption.** "Points mark reference varieties, not where a change began or how far it spread."

**Map**

- **Basemap and view.** Use a light, muted basemap (e.g. CARTO Positron) with its required attribution. The initial view fits all points with padding.
- **Markers.** One circle marker per point, with a permanent label "Language (City)".
- **Marker style** follows the selected change's value for that variety:
  - `yes`: fill #23395B, white border
  - `no`: fill #DCE3EA, border #23395B
  - `unclear`: white fill, dashed border #23395B
  - blank: no fill, border #9AA5B1, smaller marker
- **No change selected:** all markers neutral grey, and the sidebar prompts "Choose a sound change."
- **Not by color alone:** status must also appear as text, in the tooltip and the popup.

**Popup on marker click** (for the selected change)

- The header shows Language (City), with the status in words.
- Each example word for that change from `words.csv` is listed as `LATIN ‘gloss’ → form`, followed by:
  - the IPA in [brackets], if present
  - the dictionary link, opening in a new tab, if present
  - the derivation and note, if present
- With no change selected, the popup shows the header only.

**URL.** Selecting a change sets `#change=<change_id>`. Loading a URL with that hash selects the change.

## Data checks

On load, check for the following problems:

- a `change_id` in `words.csv` that isn't in `changes.csv`
- a `category_id` that isn't in `categories.csv`
- a status value other than yes / no / unclear / blank
- a point missing coordinates

For each problem, log a console warning and show a small sidebar notice giving the count and the first few examples. Never crash on missing or empty data.

## Acceptance test

1. Five labeled points (Madrid, Barcelona, Lisbon, Toulouse, Paris) appear, framed together.
2. The menu shows 8 changes under 5 category headings.
3. Selecting "F- > h- > Ø" makes only Madrid dark.
4. Clicking Madrid then lists FARĪNA → harina, FŎLIA → hoja and FACTU(M) → hecho, each with a working RAE link.
5. Editing a form in `words.csv` and reloading shows the edit, with no code touched.
6. Adding a row to `changes.csv` adds a layer to the menu.
7. The site is usable at phone width.

## Later (don't build now, but don't block)

- **Story mode,** with `data/story.csv` driving the selected layer.
- **A c. 1250 / today toggle,** using `old_cas_form` and `old_cat_form`.
- **A word-differences tab,** using `data/lexical.csv`.
- **User-submitted audio.**
