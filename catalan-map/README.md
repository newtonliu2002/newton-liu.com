# Catalan–Castilian sound-change map (v2: two modes)

A static interactive map. Five points stand for five Romance languages. A switch under the title picks one of two modes:

- **By sound change.** Pick a change from the menu (each change shows one example under it: its first word in `words.csv` and the forms of the languages that underwent it), and each point is coloured by whether that language underwent it. Click a point (or its label) to see example words with dictionary links. Each word's Latin form links to word mode.
- **By Latin word.** Pick a Latin word from the list (alphabetical, with a filter box that matches the Latin, the meaning or any form, and a category menu that shows only the words listed under a change of that category, from `categories.csv`; a word under two changes can be in two categories). Each point's label shows that language's form and its IPA, with the sound change under it (no "underwent / did not": the colours carry it; the popup shows the form with the sound change right under it), and the points are coloured like sound-change mode, by the status in `changes.csv` of the sound change the word is listed under, with the same legend and "underwent / did not" text. A word listed under two changes (two rows in `words.csv`) gets a button for each in the panel; the first row's change colours the map until you press the other, or, while the category menu shows one category, the word's change in that category. The panel opens with that change's category and name, then a table of the forms and the word's sound changes, each linking to sound-change mode.

**All linguistic content lives in the CSV files in `data/`, exported from the Google Sheet "Catalan Word Changes".** The code holds none and assumes no number of words, changes or varieties.

## Update the data from the sheet

The sheet is the master copy. After it changes, run one command:

```bash
sh ~/newton-liu.com/catalan-map/update-data.sh
```

It downloads the five tabs (changes, words, categories, points, lexical) into `data/<tab>.csv`, UTF-8, in the sheet's own column order. It prints each tab's row count. The sheet must stay readable by anyone with the link. The script never changes the sheet. Then reload the page and check the yellow data-check notice (below). `lexical.csv` is exported but not shown yet.

It is part of newton-liu.com: it lives in the website's repository at `~/newton-liu.com/catalan-map/`, is published at <https://newton-liu.com/catalan-map/>, and is listed on the Projects page. **This folder is the one to edit.**

```
index.html   page structure; the title and subtitle are near the top of <body>
             (an empty subtitle is hidden); the title is repeated in <head>,
             in <title> and og:title (the name link previews show)
style.css    look and layout
app.js       reads data/*.csv and draws the menu, panel and map
data/        points.csv, categories.csv, changes.csv, words.csv, lexical.csv
update-data.sh  re-exports data/ from the Google Sheet
SPEC.md      the build spec (v1, Explore mode): the rules the code follows
```

Leaflet 1.9 and PapaParse 5 load from a CDN, so the page needs an internet connection. There is no build step.

## Run it locally

Browsers refuse to load the CSV files when you double-click `index.html` (a `file://` page), so serve the folder instead. In Terminal:

```bash
cd ~/newton-liu.com/catalan-map
python3 -m http.server
```

Then open <http://localhost:8000>. Press Ctrl-C in Terminal to stop the server. After you edit a CSV, reload the page to see the change. (The whole website's preview, `python3 tools/serve.py` from `~/newton-liu.com`, shows it too, at <http://localhost:8137/catalan-map/>.)

## Edit the CSVs

Edit the Google Sheet, then run `update-data.sh`; a CSV edited by hand is overwritten by the next export. If you ever edit a CSV directly, you can use Excel, Numbers, Google Sheets or a text editor. **Always save as CSV in UTF-8** so characters like ĕ, ʎ and ñ survive:

- **Excel:** File ▸ Save As ▸ *CSV UTF-8 (Comma delimited) (.csv)*. Plain "CSV" turns ĕ, ʎ and ñ into `?`.
- **Numbers:** File ▸ Export To ▸ CSV…, then under Advanced Options choose Text Encoding *Unicode (UTF-8)*.
- **Google Sheets:** File ▸ Download ▸ *Comma-separated values (.csv)* (always UTF-8).

Rules:

- **Keep the columns.** Don't rename, reorder or delete them. You can add your own extra columns; the map ignores them.
- **Empty cells are fine.** An empty cell shows as "—" (or is hidden in the selected-change panel).
- **Status cells** in `changes.csv` must be `yes`, `no`, `unclear` or blank (blank = no data). Capitals are fine (`Yes`).
- **`order`** in `categories.csv` and `changes.csv` is a number that sets the menu order. Changes are sorted within their category.
- **A cell that contains a comma** must be wrapped in double quotes. Spreadsheet apps do this for you when they save.
- `old_cas_form` and `old_cat_form` in `words.csv` are loaded but not shown yet. They are reserved for a later feature.

### What each file holds

| File | One row per | Columns |
|---|---|---|
| `points.csv` | variety | `id, language, city, lat, lng`. The `id` (e.g. `cat`) is the prefix of that variety's columns in the other files. `lat` and `lng` are decimal degrees (west and south are negative). |
| `categories.csv` | menu group | `order, category_id, label, description` |
| `changes.csv` | sound change (one map layer) | `order, change_id, name, detail, unit, category_id, period, description, source, note`, then one status column per variety id |
| `words.csv` | example word of one change | `change_id, latin, gloss, derivation, note, old_cas_form, old_cat_form`, then `<id>_form, <id>_ipa, <id>_link` per variety |

## Add a change

1. In `changes.csv`, add a row with a new, unique `change_id` (short, no spaces, e.g. `au_o`).
2. Set `category_id` to one of the ids in `categories.csv`, and give it an `order`.
3. Fill in a status (`yes` / `no` / `unclear` / blank) under each variety column.
4. Add its example words to `words.csv` (next section).

The new change appears in the menu on reload. A link straight to it is `…/#change=<change_id>`.

To add a menu group, add a row to `categories.csv` with a new `category_id`, a `label` and an `order`.

## Add a word

Add a row to `words.csv`:

- `change_id`: the change it illustrates (must match a `change_id` in `changes.csv`).
- `latin`, `gloss`, and optionally `derivation` and `note`.
- For each variety: `<id>_form`, `<id>_ipa` (written without brackets, e.g. `aˈɾina`; the map adds `[ ]`) and `<id>_link` (a full `https://` dictionary URL).

A word that illustrates several changes gets one row per change. In sound-change mode's popup it shows as `LATIN ‘gloss’ → form [ipa]`, with the link, derivation and note below.

Word mode groups the rows by their exact `latin` value (spaces at the ends ignored), so all the rows of one word must spell it identically. They must also agree on the gloss and every form, IPA and link; if they don't, the first row wins and the data check says so. A new Latin word appears in word mode's list on reload. Links: `…/#word=<latin>` (URL-encoded, e.g. `#word=F%C5%8ELIA`) and `…/#change=<change_id>`; Back steps through earlier selections.

## Add a variety (a sixth point)

1. `points.csv`: add a row with a new `id` (e.g. `ast`), `language`, `city`, `lat`, `lng`.
2. `changes.csv`: add a column named exactly that id (`ast`) and fill in its statuses.
3. `words.csv`: add three columns, `ast_form`, `ast_ipa` and `ast_link`.

Add the new columns at the end of each file, so the existing columns keep their places. No code changes are needed. If a column is missing, the browser console says which one.

## Clickable IPA sounds (data/sounds.csv, optional)

Every IPA symbol written between slashes or square brackets (`/ʒ/`, `[ˈbakə]`, with no space, comma or semicolon inside) becomes a small play button when `data/sounds.csv` lists it. The file comes from the sheet's `sounds` tab: put that tab's gid in `SOUNDS_GID` in `update-data.sh` once the tab exists. Its columns are `symbol`, `name`, `audio` (a full `https://` URL, used exactly as given), `credit` and `file_page`; extra columns are ignored.

- **Where:** the sound-change panel (name, detail, description, note), word mode's panel (the change names under "Sound changes this word illustrates", derivations, notes, the IPA column), and the popups (IPA, derivation, note). Not in the menus or the map labels, where a click selects or opens instead. A change name with a playable symbol is plain text there, and the → after it opens the change.
- **Splitting:** left to right, longest symbol first, so `tʃ` and `s̪` stay whole when listed. A combining mark not listed with its letter stays plain text. Stress (`ˈ ˌ`), length (`ː :`), the syllable dot and parentheses are never part of a button. Symbols not in the file and the delimiters stay plain text.
- **Playing:** one sound at a time; clicking the same symbol restarts it; the button shows its playing state until the end. A file that fails to load is a console warning. `playAudio(url, trigger)` in app.js is meant to be reused for recordings of whole words later.
- **Credits:** "Sound credits" (collapsed) at the foot of the sidebar lists every row; hidden without the file.
- **Check:** the data notice warns about a row with an empty `symbol` or an `audio` that isn't `https://`.
- Without `sounds.csv` the map is exactly as before: IPA is plain text and there is no credits section.

## Step-by-step derivations (data/derivation_steps.csv, optional)

The sheet's `derivation_steps` tab (put its gid in `DERIVATION_STEPS_GID` in `update-data.sh` once it exists): one row per step from Latin to one language's form. Columns `latin` (exactly as in `words.csv`), `lang` (a point id), `step` (1, 2, 3 … in order), `from`, `to`, `rule`, and the optional `change_id` (one of the map's changes), `period`, `source`, `note`.

- **Word mode:** in the forms table, a language with steps gets "How it got here (n steps)", which opens the list: "2. [haˈrina] → [aˈrina] · [h] > Ø · 16th c. · *Penny 2002: 94*", with the note below. A rule with a `change_id` links to that change. The language's popup shows the same list, smaller.
- **Sound-change mode:** in a popup, each example word with steps for that language gets a "steps (n)" toggle; the steps whose `change_id` is the selected change are highlighted.
- **Forms:** a form that is all `[…]` or `/…/` is IPA (and plays where `sounds.csv` knows its symbols); the Latin word as Latin; anything else a spelled form in italics.
- A word and language with no rows shows nothing; without the file the map is as before.
- **Checks** (the yellow notice, details in the console): a `latin` not in `words.csv`, a `lang` that isn't a point id, an unknown `change_id`, a step number missing, not a number or repeated, and a step whose `to` isn't the next step's `from` (shown anyway).

## Data checks

On load, the page checks the CSVs. If something is wrong, it shows a yellow notice in the sidebar and logs the full list in the browser console (View ▸ Developer ▸ JavaScript Console). It checks for:

- a `change_id` in `words.csv` that isn't in `changes.csv`
- a `category_id` in `changes.csv` that isn't in `categories.csv` (such changes are listed under "Uncategorised")
- a status other than yes / no / unclear / blank (the point is drawn as No data)
- a point without valid coordinates (it is not drawn)
- rows of the same Latin word that disagree on the gloss or any form, IPA or link (the first row's values are used)

## Publish a change

The map goes live with the rest of newton-liu.com (GitHub Pages, from the `main` branch of the website's repository). After editing, commit and push from `~/newton-liu.com`, or ask Claude to publish it:

```bash
cd ~/newton-liu.com
git add catalan-map
git commit -m "Sound-change map: <what changed>"
git push
```

The live page updates a minute or two later. The repository is public, so everything in `data/` is readable by anyone, drafts included.

The page is marked `noindex` (in `index.html`'s `<head>`) so search engines leave it alone while it is under construction. Delete that line when the content is final.
