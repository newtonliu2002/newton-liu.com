/*
 * Sound-change map (v2: two modes, "By sound change" and "By Latin word")
 *
 * Every piece of linguistic content (varieties, changes, categories, words)
 * comes from the CSV files in data/. This file names no language, change,
 * category, variety id or word: add rows or columns to the CSVs and the map follows.
 */
(function () {
  'use strict';

  const DATA_DIR = 'data/';
  const EMPTY = '—'; // what an empty cell displays as

  // The four status values the spec allows, and how each one reads and looks.
  const STATUS = {
    yes:     { text: 'Underwent this change',       short: 'underwent', style: 'yes' },
    no:      { text: 'Did not undergo this change', short: 'did not',   style: 'no' },
    unclear: { text: 'Unclear',                     short: 'unclear',   style: 'unclear' },
    '':      { text: 'No data',                     short: 'no data',   style: 'none' },
  };

  const MARKER_STYLE = {
    yes:     { radius: 9, weight: 2, color: '#FFFFFF', fillColor: '#23395B', fillOpacity: 1, dashArray: null },
    no:      { radius: 9, weight: 2, color: '#23395B', fillColor: '#DCE3EA', fillOpacity: 1, dashArray: null },
    unclear: { radius: 9, weight: 2, color: '#23395B', fillColor: '#FFFFFF', fillOpacity: 1, dashArray: '4 3' },
    none:    { radius: 6, weight: 2, color: '#9AA5B1', fillColor: '#FFFFFF', fillOpacity: 0, dashArray: null },
    neutral: { radius: 8, weight: 2, color: '#8C97A3', fillColor: '#C4CBD2', fillOpacity: 1, dashArray: null },
  };

  // Phones: the same breakpoint as the CSS's bottom panel.
  const NARROW = window.matchMedia('(max-width: 699px)');
  const PHONE_EDGE = 14;     // px kept clear between the points and the map's edges on a phone
  const PHONE_MAX_ZOOM = 9;  // how close a phone's first view may come in
  const PHONE_CLEAR_RANGE = 1.5; // zoom levels a phone may step out to keep labels off each other
  const POINT_GAP = 28;      // px: never zoom out so far that two points' centres come closer than this
  const PHONE_MIN_FIT = 200; // px: a shorter map (the panel open on a short screen) keeps its view
  // A phone held sideways (or any narrow, short window): the bottom panel would leave the map a sliver,
  // so it starts closed there.
  const SHORT = window.matchMedia('(max-width: 699px) and (max-height: 499px)');

  const state = {
    viewTouched: false,    // the reader has panned or zoomed the map themself
    holdView: false,       // a mode switch is under way: lay the labels out but don't re-zoom
    fitting: false,        // the code is moving the map (not the reader)
    points: [],            // points.csv rows, in file order
    categories: new Map(), // category_id -> category
    changes: new Map(),    // change_id -> change
    groups: [],            // menu groups, in display order
    words: new Map(),      // change_id -> words.csv rows, in file order
    mode: 'change',        // 'change' (By sound change) or 'word' (By Latin word)
    selected: null,        // the selected change, or null
    wordIndex: new Map(),  // trimmed latin -> { latin, first (row), rows }
    wordList: [],          // the same words, in list order
    selectedWord: null,    // the selected word, or null
    wordChange: null,      // word mode: the change that colours the map (one of the word's changes)
    wordCategory: null,    // word mode: the category the list is filtered to, or null for all
    sounds: new Map(),     // IPA symbol (NFC) -> { symbol, name, audio, credit, filePage }, from sounds.csv
    soundKeys: [],         // the symbols that can be matched, longest first
    steps: new Map(),      // latin + point id -> derivation steps in order, from derivation_steps.csv
    map: null,
    markers: [],           // { point, marker }
  };

  // ---------------------------------------------------------------- helpers

  const $ = (selector) => document.querySelector(selector);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /** A cell's value as a trimmed string ('' when missing). */
  function cell(row, key) {
    const value = row ? row[key] : undefined;
    return value == null ? '' : String(value).trim();
  }

  const shown = (value) => value || EMPTY;

  const plural = (n, one, many) => (n === 1 ? one : many);

  function orderKey(value) {
    const n = Number(value);
    return value !== '' && Number.isFinite(n) ? n : Infinity;
  }

  const byOrder = (a, b) => (a.orderKey - b.orderKey) || (a.index - b.index);

  function parseCoord(value, limit) {
    if (value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
  }

  function statusKey(raw) {
    const key = raw.toLowerCase();
    return Object.prototype.hasOwnProperty.call(STATUS, key) ? key : null;
  }

  /** The selected change's status for one point, or null when nothing is selected. */
  function statusFor(point) {
    const change = activeChange();
    if (!change) return null;
    const raw = cell(change.row, point.id);
    const key = statusKey(raw);
    if (key !== null) return Object.assign({ key }, STATUS[key]);
    return { key: 'invalid', text: `Unrecognised status “${raw}”`, short: `“${raw}”?`, style: 'none' };
  }

  /**
   * The change that colours the map: the selected change in sound-change mode; in word mode,
   * the change the selected word is listed under (its first row's, or the one picked in the panel).
   */
  const activeChange = () => (state.mode === 'word' ? state.wordChange : state.selected);

  /** The known changes a word is listed under, in words.csv row order, each once. */
  function changesOfWord(word) {
    const out = [];
    word.rows.forEach((row) => {
      const change = state.changes.get(cell(row, 'change_id'));
      if (change && !out.includes(change)) out.push(change);
    });
    return out;
  }

  const placeLabel = (point) => `${shown(point.language)} (${shown(point.city)})`;

  /**
   * Text folded for sorting and matching: no case, no diacritics (macrons, breves, accents),
   * œ/æ spelled out, and nothing but letters and digits. FACTU(M) -> factum, ŎCULU(M) -> oculum.
   */
  function fold(text) {
    return String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
      .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^\p{L}\p{N}]/gu, '');
  }

  /** One point's form, IPA and dictionary link in a words.csv row. */
  function formOf(row, point) {
    return {
      form: cell(row, `${point.id}_form`),
      ipa: cell(row, `${point.id}_ipa`),
      link: cell(row, `${point.id}_link`),
    };
  }

  const bracketed = (ipa) => (/^[[/]/.test(ipa) ? ipa : `[${ipa}]`);

  /** A dictionary link opening in a new tab, or the raw text if it isn't a web address. */
  function dictLink(link, form, className) {
    const url = safeUrl(link);
    if (!url) return el('span', className, link);
    const a = el('a', className, `${url.hostname.replace(/^www\./, '')} ↗`);
    a.href = url.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.setAttribute('aria-label', `Dictionary entry for ${shown(form)} on ${url.hostname} (opens in a new tab)`);
    return a;
  }

  const wordHash = (latin) => '#word=' + encodeURIComponent(latin);
  const changeHash = (id) => '#change=' + encodeURIComponent(id);

  function safeUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
    } catch (err) {
      return null;
    }
  }

  // ---------------------------------------------------------------- sounds
  //
  // Clickable IPA. data/sounds.csv (optional) maps an IPA symbol to a name and a recording.
  // Without it, IPA stays plain text. Phase 2 (recordings of whole words) is meant to reuse
  // playAudio() below with its own trigger elements.

  // Never part of a clickable symbol: stress, length, the syllable dot, parentheses.
  const IPA_PLAIN = /[ˈˌː:.()]/u;
  // An IPA group: /…/ or […] with no space, comma or semicolon inside.
  const IPA_GROUP = /\/([^/\s,;]+)\/|\[([^\]\s,;]+)\]/gu;

  const player = { audio: null, url: '', trigger: null };

  function markPlaying(trigger, on) {
    if (!trigger) return;
    trigger.classList.toggle('is-playing', on);
  }

  /**
   * Play one recording, stopping whatever else is playing. Pressing the same trigger again
   * restarts it. `trigger` (optional) shows the playing state until the sound ends.
   * One <audio> element, created on first use, without preloading; play() runs inside the
   * click, which Safari on iPhone requires.
   */
  function playAudio(url, trigger) {
    if (!player.audio) {
      const audio = new Audio();
      audio.preload = 'none';
      // A pause that a restart follows (the next sound, or the same one again) arrives after
      // play() has been called again; by then the element is no longer paused, so it is ignored.
      const done = () => { if (audio.paused) markPlaying(player.trigger, false); };
      audio.addEventListener('ended', done);
      audio.addEventListener('pause', done);
      audio.addEventListener('error', () => {
        done();
        if (audio.getAttribute('src')) console.warn(`[sound] Could not play ${audio.getAttribute('src')}`);
      });
      player.audio = audio;
    }
    const audio = player.audio;
    audio.pause();
    markPlaying(player.trigger, false);
    if (player.url !== url) {
      audio.src = url;
      player.url = url;
    }
    try { audio.currentTime = 0; } catch (err) { /* not loaded yet: it starts at 0 anyway */ }
    player.trigger = trigger || null;
    markPlaying(player.trigger, true);
    const playing = audio.play();
    if (playing && playing.catch) {
      playing.catch((err) => {
        if (err && err.name === 'AbortError') return; // stopped by the next sound
        markPlaying(trigger, false);
        console.warn(`[sound] Could not play ${url}: ${err && err.message ? err.message : err}`);
      });
    }
  }

  function soundButton(sound) {
    const button = el('button', 'ipa-sound', sound.symbol);
    button.type = 'button';
    if (sound.name) button.title = sound.name;
    button.setAttribute('aria-label', `Play ${sound.symbol}${sound.name ? `, ${sound.name}` : ''}`);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation(); // e.g. inside a popup or a list item
      playAudio(sound.audio, button);
    });
    return button;
  }

  /** Split one IPA group (without its delimiters) into plain text and sound buttons. */
  function appendIpaGroup(parent, group) {
    let plain = '';
    const flush = () => { if (plain) { parent.append(plain); plain = ''; } };
    let i = 0;
    while (i < group.length) {
      // Longest symbol first, so affricates (tʃ) and symbol + diacritic (s̪) stay whole.
      const sound = IPA_PLAIN.test(group[i]) ? null
        : state.soundKeys.map((key) => (group.startsWith(key, i) ? state.sounds.get(key) : null)).find(Boolean);
      if (sound) {
        flush();
        parent.append(soundButton(sound));
        i += sound.symbol.length;
      } else {
        const ch = String.fromCodePoint(group.codePointAt(i));
        plain += ch;
        i += ch.length;
      }
    }
    flush();
  }

  /**
   * Text with every IPA symbol inside /…/ or […] that sounds.csv knows made a play button.
   * Everything else (and all of it, without sounds.csv) stays plain text.
   */
  function ipaText(text) {
    const value = String(text == null ? '' : text);
    if (!state.sounds.size) return document.createTextNode(value);
    const out = document.createDocumentFragment();
    const source = value.normalize('NFC');
    let last = 0;
    source.replace(IPA_GROUP, (match, slashed, bracketedGroup, offset) => {
      const group = slashed != null ? slashed : bracketedGroup;
      const open = match[0];
      out.append(source.slice(last, offset) + open);
      appendIpaGroup(out, group);
      out.append(match[match.length - 1]);
      last = offset + match.length;
      return match;
    });
    out.append(source.slice(last));
    out.normalize();
    return out;
  }

  /** el(), with the text's IPA made playable. */
  function ipaEl(tag, className, text) {
    const node = el(tag, className);
    node.append(ipaText(text));
    return node;
  }

  /** sounds.csv -> state.sounds; returns the rows that fail the data check. */
  function buildSounds(file) {
    const bad = [];
    file.rows.forEach((row, i) => {
      const symbol = cell(row, 'symbol').normalize('NFC');
      const audio = cell(row, 'audio');
      const where = `sounds.csv row ${i + 2}`;
      if (!symbol) { bad.push(`${where}: no symbol`); return; }
      if (!/^https:\/\//i.test(audio)) bad.push(`${where} (${symbol}): audio is not an https:// URL`);
      if (!audio) return;
      if (state.sounds.has(symbol)) {
        console.warn(`[data] sounds.csv: "${symbol}" appears more than once; only the first row is used.`);
        return;
      }
      state.sounds.set(symbol, {
        symbol,
        name: cell(row, 'name'),
        audio, // used exactly as given
        credit: cell(row, 'credit'),
        filePage: cell(row, 'file_page'),
      });
    });
    // Symbols with stress, length or syllable marks would make those marks clickable: left out.
    state.soundKeys = [...state.sounds.keys()].filter((key) => !IPA_PLAIN.test(key))
      .sort((a, b) => b.length - a.length);
    return bad;
  }

  /** "Sound credits" at the foot of the sidebar: every sounds.csv row. Hidden without the file. */
  function renderSoundCredits() {
    const box = $('#sound-credits');
    if (!box) return;
    const list = box.querySelector('ul');
    list.replaceChildren();
    state.sounds.forEach((sound) => {
      const li = el('li');
      li.append(el('strong', 'sc-symbol', sound.symbol));
      li.append(` — ${shown(sound.name)} — ${shown(sound.credit)}`);
      const url = safeUrl(sound.filePage);
      if (url) {
        const a = el('a', null, 'file page ↗');
        a.href = url.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.setAttribute('aria-label', `Recording of ${sound.symbol} on ${url.hostname} (opens in a new tab)`);
        li.append(' (', a, ')');
      }
      list.append(li);
    });
    box.hidden = !state.sounds.size;
  }

  // ---------------------------------------------------------------- derivation steps
  //
  // data/derivation_steps.csv (optional): one row per step from Latin to a language's form,
  // keyed by the exact latin value of words.csv and a point id. A word and language with no
  // rows shows no steps at all.

  const stepKey = (latin, lang) => `${latin}\u0000${lang}`;

  /** derivation_steps.csv -> state.steps; returns its data-check problems. */
  function buildSteps(file) {
    const problems = { stepLatin: [], stepLang: [], stepChange: [], stepNumber: [], stepChain: [] };
    const pointIds = new Set(state.points.map((p) => p.id).filter(Boolean));
    file.rows.forEach((row, i) => {
      const latin = cell(row, 'latin');
      const lang = cell(row, 'lang');
      const where = `derivation_steps.csv row ${i + 2}`;
      if (!state.wordIndex.has(latin)) problems.stepLatin.push(`${where}: "${latin}"`);
      if (!pointIds.has(lang)) problems.stepLang.push(`${where}: "${lang}"`);
      const changeId = cell(row, 'change_id');
      if (changeId && !state.changes.has(changeId)) problems.stepChange.push(`${where}: "${changeId}"`);
      const rawStep = cell(row, 'step');
      const n = rawStep === '' ? NaN : Number(rawStep);
      if (!Number.isFinite(n)) problems.stepNumber.push(`${where} (${latin}, ${lang}): step "${rawStep}" is not a number`);
      const step = {
        n: Number.isFinite(n) ? n : null,
        index: i,
        from: cell(row, 'from'),
        to: cell(row, 'to'),
        rule: cell(row, 'rule'),
        change: changeId ? state.changes.get(changeId) || null : null,
        period: cell(row, 'period'),
        source: cell(row, 'source'),
        note: cell(row, 'note'),
      };
      const key = stepKey(latin, lang);
      if (!state.steps.has(key)) state.steps.set(key, []);
      state.steps.get(key).push(step);
    });
    state.steps.forEach((steps, key) => {
      const [latin, lang] = key.split('\u0000');
      // Chronological by step number; a step without one goes last, in file order.
      steps.sort((a, b) => ((a.n == null ? Infinity : a.n) - (b.n == null ? Infinity : b.n)) || (a.index - b.index));
      steps.forEach((step, i) => {
        if (i && step.n != null && step.n === steps[i - 1].n) {
          problems.stepNumber.push(`${latin}, ${lang}: step ${step.n} appears more than once`);
        }
        const next = steps[i + 1];
        if (next && step.to !== next.from) {
          problems.stepChain.push(`${latin}, ${lang}: step ${shown(String(step.n ?? '?'))} ends “${step.to}”, the next starts “${next.from}”`);
        }
      });
    });
    return problems;
  }

  const stepsFor = (latin, lang) => state.steps.get(stepKey(latin, lang)) || [];

  const stepsLabel = (n) => `${n} ${plural(n, 'step', 'steps')}`;

  /**
   * One form in a step: IPA when the whole of it is /…/ or […] (playable when sounds.csv knows
   * its symbols), the Latin word as Latin, anything else a spelled form in italics.
   */
  function stepForm(text, latin) {
    if (!text) return el('span', 'st-form', EMPTY);
    if (/^(\/[^/]*\/|\[[^\]]*\])$/u.test(text)) return ipaEl('span', 'st-form st-ipa', text);
    if (text === latin) return el('span', 'st-form st-latin', text);
    return ipaEl('em', 'st-form st-spelled', text);
  }

  /**
   * An ordered list of steps: "2. [haˈrina] → [aˈrina] · [h] > Ø · 16th c. · Penny 2002: 94",
   * its note below. A rule tied to one of the map's changes links to it; steps of `highlight`
   * (a change) are marked.
   */
  function stepsList(steps, latin, options) {
    const opts = options || {};
    const list = el('ol', 'steps' + (opts.compact ? ' is-compact' : ''));
    steps.forEach((step) => {
      const li = el('li', 'step');
      const hit = !!(opts.highlight && step.change === opts.highlight);
      if (hit) li.classList.add('is-hit');
      const line = el('div', 'st-line');
      line.append(el('span', 'st-n', `${step.n == null ? '?' : step.n}.`), ' ');
      line.append(stepForm(step.from, latin), ' → ', stepForm(step.to, latin));
      if (step.rule || step.change) {
        line.append(' · ');
        if (step.change) {
          // A link can't hold sound buttons, so a linked rule is plain text.
          const a = el('a', 'st-rule', step.rule || shown(step.change.name));
          a.href = changeHash(step.change.id);
          a.title = `Show ${shown(step.change.name)} on the map`;
          line.append(a);
        } else {
          line.append(ipaEl('span', 'st-rule', step.rule));
        }
      }
      if (hit) line.append(' ', el('span', 'visually-hidden', '(the selected change)'));
      if (step.period) line.append(' · ', el('span', 'st-period', step.period));
      if (step.source) line.append(' · ', el('cite', 'st-source', step.source));
      li.append(line);
      if (step.note) li.append(ipaEl('div', 'st-note', step.note));
      list.append(li);
    });
    return list;
  }

  /** A closed <details> holding the steps, for the forms table and the popups. */
  function stepsDisclosure(steps, latin, summaryText, options) {
    const details = el('details', 'steps-box' + (options && options.compact ? ' is-compact' : ''));
    details.append(el('summary', null, summaryText));
    details.append(stepsList(steps, latin, options));
    return details;
  }

  // ---------------------------------------------------------------- notices

  function addNotice(title, items) {
    const box = el('div', 'notice');
    box.append(el('strong', null, title));
    if (items && items.length) {
      const list = el('ul');
      items.forEach((item) => {
        const li = el('li');
        if (typeof item === 'string') li.textContent = item;
        else {
          li.append(document.createTextNode(item.text));
          if (item.examples) li.append(el('span', 'examples', item.examples));
        }
        list.append(li);
      });
      box.append(list);
    }
    $('#notices').append(box);
  }

  // ---------------------------------------------------------------- loading

  async function loadCsv(name, options) {
    const optional = !!(options && options.optional);
    try {
      const res = await fetch(DATA_DIR + name, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const parsed = Papa.parse(text, {
        header: true,
        skipEmptyLines: 'greedy',
        transformHeader: (h) => h.replace(/^﻿/, '').trim(),
      });
      parsed.errors.forEach((e) =>
        console.warn(`[data] ${name}: ${e.message}` + (e.row != null ? ` (data row ${e.row + 1})` : '')));
      return { name, rows: parsed.data, fields: parsed.meta.fields || [], error: null };
    } catch (err) {
      if (optional) console.info(`[data] No ${DATA_DIR}${name} (${err.message}); carrying on without it.`);
      else console.warn(`[data] Could not load ${DATA_DIR}${name}: ${err.message}`);
      return { name, rows: [], fields: [], error: err.message };
    }
  }

  // ---------------------------------------------------------------- model

  function buildModel(files) {
    const problems = { unknownChange: [], unknownCategory: [], badStatus: [], noCoords: [], wordMismatch: [] };

    // Varieties (points.csv)
    state.points = files.points.rows.map((row, i) => {
      const point = { id: cell(row, 'id'), language: cell(row, 'language'), city: cell(row, 'city'), line: i + 2 };
      const lat = parseCoord(cell(row, 'lat'), 90);
      const lng = parseCoord(cell(row, 'lng'), 180);
      point.latlng = lat !== null && lng !== null ? [lat, lng] : null;
      if (!point.latlng) problems.noCoords.push(point.id || point.language || `row ${point.line}`);
      return point;
    });
    const varieties = state.points.filter((p) => p.id);

    // Columns a variety needs in the other files (console only: helps when adding a variety).
    varieties.forEach((p) => {
      if (!files.changes.error && !files.changes.fields.includes(p.id)) {
        console.warn(`[data] changes.csv has no "${p.id}" column, so ${p.id} shows as No data.`);
      }
      ['form', 'ipa', 'link'].forEach((suffix) => {
        if (!files.words.error && !files.words.fields.includes(`${p.id}_${suffix}`)) {
          console.warn(`[data] words.csv has no "${p.id}_${suffix}" column.`);
        }
      });
    });

    // Menu groups (categories.csv)
    const categories = files.categories.rows
      .map((row, i) => ({
        id: cell(row, 'category_id'),
        label: cell(row, 'label'),
        orderKey: orderKey(cell(row, 'order')),
        index: i,
      }))
      .filter((c) => c.id)
      .sort(byOrder);
    categories.forEach((c) => { if (!state.categories.has(c.id)) state.categories.set(c.id, c); });

    // Layers (changes.csv)
    const changes = [];
    files.changes.rows.forEach((row, i) => {
      const id = cell(row, 'change_id');
      if (!id) {
        console.warn(`[data] changes.csv row ${i + 2} has no change_id and was skipped.`);
        return;
      }
      if (state.changes.has(id)) {
        console.warn(`[data] changes.csv: change_id "${id}" appears more than once; only the first row is used.`);
        return;
      }
      const change = {
        id,
        row,
        name: cell(row, 'name'),
        detail: cell(row, 'detail'),
        unit: cell(row, 'unit'),
        categoryId: cell(row, 'category_id'),
        period: cell(row, 'period'),
        description: cell(row, 'description'),
        source: cell(row, 'source'),
        note: cell(row, 'note'),
        orderKey: orderKey(cell(row, 'order')),
        index: i,
      };
      state.changes.set(id, change);
      changes.push(change);

      if (!files.categories.error && !state.categories.has(change.categoryId)) {
        problems.unknownCategory.push(`${id} → ${change.categoryId || '(blank)'}`);
      }
      varieties.forEach((p) => {
        const raw = cell(row, p.id);
        if (statusKey(raw) === null) problems.badStatus.push(`${id} / ${p.id}: “${raw}”`);
      });
    });

    changes.sort(byOrder);
    state.groups = [];
    categories.forEach((c) => {
      if (state.categories.get(c.id) !== c) return; // duplicate category_id
      const list = changes.filter((ch) => ch.categoryId === c.id);
      if (list.length) state.groups.push({ label: shown(c.label), changes: list });
    });
    const orphans = changes.filter((ch) => !state.categories.has(ch.categoryId));
    if (orphans.length) state.groups.push({ label: 'Uncategorised', changes: orphans });

    // Example words (words.csv)
    files.words.rows.forEach((row, i) => {
      const id = cell(row, 'change_id');
      if (!state.changes.has(id)) {
        if (!files.changes.error) {
          problems.unknownChange.push(`${cell(row, 'latin') || `row ${i + 2}`} → ${id || '(blank)'}`);
        }
        return;
      }
      if (!state.words.has(id)) state.words.set(id, []);
      state.words.get(id).push(row);
    });

    // Latin words (word mode): the rows are (change, word) pairs, so group them by the exact,
    // trimmed latin value. The first row's gloss, forms, IPA and links stand for the word.
    files.words.rows.forEach((row) => {
      const latin = cell(row, 'latin');
      if (!latin) return;
      if (!state.wordIndex.has(latin)) state.wordIndex.set(latin, { latin, first: row, rows: [] });
      state.wordIndex.get(latin).rows.push(row);
    });
    const shared = ['gloss'];
    varieties.forEach((p) => ['form', 'ipa', 'link'].forEach((s) => shared.push(`${p.id}_${s}`)));
    state.wordIndex.forEach((word) => {
      const differing = shared.filter((key) => word.rows.some((row) => cell(row, key) !== cell(word.first, key)));
      if (!differing.length) return;
      problems.wordMismatch.push(`${word.latin} (${differing.join(', ')})`);
      differing.forEach((key) => console.warn(`[data check] ${word.latin}: rows disagree on ${key}; using "${cell(word.first, key)}". Values:`,
        word.rows.map((row) => `${cell(row, 'change_id')}: "${cell(row, key)}"`)));
    });
    state.wordList = [...state.wordIndex.values()]
      .map((word) => ({ word, key: fold(word.latin) }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.word.latin.localeCompare(b.word.latin)))
      .map((x) => x.word);
    // What the filter box matches: the Latin, the gloss and every form, folded.
    state.wordList.forEach((word) => {
      word.haystack = [word.latin, cell(word.first, 'gloss'), ...varieties.map((p) => formOf(word.first, p).form)]
        .map(fold).filter(Boolean);
    });

    return problems;
  }

  function reportProblems(problems) {
    const checks = [
      ['unknownChange', (n) => `${n} ${plural(n, 'row', 'rows')} in words.csv ${plural(n, 'uses a change_id that is', 'use change_ids that are')} not in changes.csv`],
      ['unknownCategory', (n) => `${n} ${plural(n, 'change', 'changes')} in changes.csv ${plural(n, 'uses a category_id that is', 'use category_ids that are')} not in categories.csv`],
      ['badStatus', (n) => `${n} status ${plural(n, 'value is', 'values are')} not yes / no / unclear / blank`],
      ['noCoords', (n) => `${n} ${plural(n, 'point is', 'points are')} missing coordinates in points.csv`],
      ['badSound', (n) => `${n} ${plural(n, 'row', 'rows')} in sounds.csv ${plural(n, 'has', 'have')} an empty symbol or an audio value that is not an https:// URL`],
      ['stepLatin', (n) => `${n} ${plural(n, 'row', 'rows')} in derivation_steps.csv ${plural(n, 'has a latin value', 'have latin values')} not in words.csv`],
      ['stepLang', (n) => `${n} ${plural(n, 'row', 'rows')} in derivation_steps.csv ${plural(n, 'has a lang that is', 'have langs that are')} not a point id in points.csv`],
      ['stepChange', (n) => `${n} ${plural(n, 'row', 'rows')} in derivation_steps.csv ${plural(n, 'uses a change_id that is', 'use change_ids that are')} not in changes.csv`],
      ['stepNumber', (n) => `${n} ${plural(n, 'step is', 'steps are')} missing a number, not a number, or repeated in derivation_steps.csv`],
      ['stepChain', (n) => `${n} ${plural(n, 'place', 'places')} in derivation_steps.csv where a step's “to” is not the next step's “from” (shown anyway)`],
      ['wordMismatch', (n) => `${n} Latin ${plural(n, 'word has rows', 'words have rows')} in words.csv that disagree on the gloss, a form, IPA or link (the first row is used)`],
    ];
    const items = [];
    checks.forEach(([key, describe]) => {
      const list = problems[key];
      if (!list || !list.length) return;
      const text = describe(list.length);
      console.warn(`[data check] ${text}:`, list);
      const first = list.slice(0, 3).join('; ') + (list.length > 3 ? '; …' : '');
      items.push({ text, examples: `e.g. ${first}` });
    });
    if (items.length) {
      const total = items.length;
      addNotice(`Data check: ${total} ${plural(total, 'problem', 'problems')} found`, items);
    }
  }

  // ---------------------------------------------------------------- sidebar

  /**
   * One example under a change in the list (Newton, 2026-12-04): its first word in words.csv,
   * "LŪNA → lluna", with the forms of the languages that underwent the change (each form once,
   * in points.csv order). Nothing when the word has no such form.
   */
  function exampleOf(change) {
    const row = (state.words.get(change.id) || [])[0];
    const latin = cell(row, 'latin');
    if (!row || !latin) return null;
    const forms = [];
    state.points.filter((p) => p.id).forEach((point) => {
      if (statusKey(cell(change.row, point.id)) !== 'yes') return;
      const form = cell(row, `${point.id}_form`);
      if (form && !forms.includes(form)) forms.push(form);
    });
    if (!forms.length) return null;
    const node = el('span', 'item-example');
    node.append(`${latin} → `, el('em', null, forms.join(' / ')));
    return node;
  }

  function renderMenu() {
    const form = $('#change-menu');
    form.replaceChildren();
    if (!state.groups.length) {
      form.append(el('p', 'prompt', 'No sound changes found in data/changes.csv.'));
      return;
    }
    state.groups.forEach((group) => {
      const fieldset = el('fieldset', 'menu-group');
      fieldset.append(el('legend', 'menu-heading', group.label));
      group.changes.forEach((change) => {
        const label = el('label', 'menu-item');
        const input = el('input');
        input.type = 'radio';
        input.name = 'change';
        input.value = change.id;
        const body = el('span', 'item-body');
        body.append(el('span', 'item-name', shown(change.name)));
        if (change.unit) body.append(el('span', 'item-unit', change.unit));
        const example = exampleOf(change);
        if (example) body.append(example);
        label.append(input, body);
        fieldset.append(label);
      });
      form.append(fieldset);
    });
    form.addEventListener('change', (event) => {
      if (event.target.name === 'change') { select(event.target.value); revealPanel(); }
    });
    form.addEventListener('submit', (event) => event.preventDefault());
  }

  /** Word mode's list: one radio per Latin word, LATIN ‘gloss’, filtered by the box above it. */
  function renderWordMenu() {
    const list = $('#word-list');
    const form = $('#word-menu');
    list.replaceChildren();
    if (!state.wordList.length) {
      list.append(el('p', 'prompt', 'No Latin words found in data/words.csv.'));
      return;
    }
    state.wordList.forEach((word) => {
      const label = el('label', 'menu-item');
      const input = el('input');
      input.type = 'radio';
      input.name = 'word';
      input.value = word.latin;
      const body = el('span', 'item-body');
      body.append(el('span', 'item-name', word.latin));
      const gloss = cell(word.first, 'gloss');
      body.append(' ', el('span', 'item-gloss', gloss ? `‘${gloss}’` : EMPTY));
      label.append(input, body);
      word.item = label;
      list.append(label);
    });
    const none = el('p', 'word-list-empty', 'No Latin word matches.');
    none.hidden = true;
    list.append(none);

    // Category filter: each word belongs to the categories of the changes it is listed under
    // (a word under two changes can be in two). The options come from categories.csv, in order.
    state.wordList.forEach((word) => {
      word.categoryIds = new Set(changesOfWord(word).map((change) => change.categoryId));
    });
    const select = $('#word-category');
    const option = (value, text) => { const o = el('option', null, text); o.value = value; return o; };
    select.replaceChildren(option('', `All categories (${state.wordList.length})`));
    const groups = [...state.categories.values()];
    groups.forEach((category) => {
      const count = state.wordList.filter((word) => word.categoryIds.has(category.id)).length;
      if (count) select.append(option(category.id, `${shown(category.label)} (${count})`));
    });

    const filter = $('#word-filter');
    const applyFilters = () => {
      const needle = fold(filter.value);
      const category = select.value;
      state.wordCategory = category || null;
      let shownCount = 0;
      state.wordList.forEach((word) => {
        const match = (!needle || word.haystack.some((text) => text.includes(needle))) &&
          (!category || word.categoryIds.has(category));
        word.item.hidden = !match;
        if (match) shownCount++;
      });
      none.hidden = shownCount > 0;
    };
    filter.addEventListener('input', applyFilters);
    select.addEventListener('change', () => {
      applyFilters();
      // The open word, if it is listed under the chosen category, recolours by that change.
      const word = state.selectedWord;
      const match = word && changesOfWord(word).find((change) => change.categoryId === state.wordCategory);
      if (match && match !== state.wordChange) {
        state.wordChange = match;
        renderPanel();
        refreshMarkers();
      }
    });
    form.addEventListener('change', (event) => {
      if (event.target.name === 'word') { selectWord(event.target.value); revealPanel(); }
    });
    form.addEventListener('submit', (event) => event.preventDefault());
  }

  function renderPanel() {
    if (state.mode === 'word') { renderWordPanel(); return; }
    const panel = $('#change-panel');
    panel.replaceChildren();
    const change = state.selected;
    if (!change) {
      panel.append(el('p', 'prompt', 'Choose a sound change.'));
      return;
    }

    panel.append(ipaEl('h2', 'panel-name', shown(change.name)));
    if (change.detail) panel.append(ipaEl('p', 'panel-detail', change.detail));

    const category = state.categories.get(change.categoryId);
    const categoryLabel = category ? category.label : change.categoryId;
    const meta = [['Category', categoryLabel], ['Unit', change.unit], ['Period', change.period]];
    appendFields(panel, 'panel-meta', meta);
    appendFields(panel, 'panel-fields', [
      ['Description', change.description, true],
      ['Source', change.source],
      ['Note', change.note, true],
    ]);
  }

  /** Word mode's panel: the word, each language's form, and the sound changes it illustrates. */
  function renderWordPanel() {
    const panel = $('#change-panel');
    panel.replaceChildren();
    const word = state.selectedWord;
    if (!word) {
      panel.append(el('p', 'prompt', 'Choose a Latin word.'));
      return;
    }
    // At the top: the change that colours the map, under its category.
    const active = state.wordChange;
    if (active) {
      const category = state.categories.get(active.categoryId);
      const head = el('div', 'word-change-head');
      head.append(el('span', 'wch-category', category ? shown(category.label) : shown(active.categoryId)));
      head.append(el('span', 'wch-name', shown(active.name)));
      panel.append(head);
    }
    const gloss = cell(word.first, 'gloss');
    panel.append(el('h2', 'panel-name', `${word.latin} ${gloss ? `‘${gloss}’` : EMPTY}`));

    // A word listed under more than one change: one button per change; the pressed one colours the map.
    const changes = changesOfWord(word);
    if (changes.length > 1) {
      const group = el('div', 'word-change-switch');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', 'Colour the map by');
      changes.forEach((change) => {
        const button = el('button', 'wcs-button', shown(change.name));
        button.type = 'button';
        button.setAttribute('aria-pressed', String(change === active));
        button.addEventListener('click', () => {
          if (state.wordChange === change) return;
          state.wordChange = change;
          renderPanel();
          refreshMarkers();
          const again = [...document.querySelectorAll('.wcs-button')].find((b) => b.textContent === button.textContent);
          if (again) again.focus(); // keep keyboard focus on the button after the panel redraws
        });
        group.append(button);
      });
      panel.append(group);
    }

    const table = el('table', 'forms-table');
    table.append(el('caption', 'visually-hidden', `Forms of ${word.latin}`));
    state.points.filter((p) => p.id).forEach((point) => {
      const { form, ipa, link } = formOf(word.first, point);
      const tr = el('tr');
      const th = el('th', null, placeLabel(point));
      th.scope = 'row';
      const tdForm = el('td', 'f-form', shown(form));
      if (form && ipa) tdForm.append(' ', ipaEl('span', 'f-ipa', bracketed(ipa)));
      const tdLink = el('td', 'f-link');
      if (form && link) tdLink.append(dictLink(link, form));
      tr.append(th, tdForm, tdLink);
      table.append(tr);
      // "How it got here": the language's steps from Latin, when derivation_steps.csv has any.
      const steps = stepsFor(word.latin, point.id);
      if (steps.length) {
        tr.classList.add('has-steps');
        const stepsRow = el('tr', 'f-steps-row');
        const td = el('td', 'f-steps');
        td.colSpan = 3;
        td.append(stepsDisclosure(steps, word.latin, `How it got here (${stepsLabel(steps.length)})`));
        stepsRow.append(td);
        table.append(stepsRow);
      }
    });
    panel.append(table);

    panel.append(el('h3', 'panel-subhead', 'Sound changes this word illustrates'));
    const list = el('ul', 'word-changes');
    const notesShown = new Set();
    word.rows.forEach((row) => {
      const id = cell(row, 'change_id');
      const change = state.changes.get(id);
      const li = el('li');
      if (change) {
        // The name links to sound-change mode. When its IPA is playable, a link can't hold the
        // sound buttons, so the name is text and a small arrow after it is the link.
        const name = ipaEl('span', 'wc-name', shown(change.name));
        const a = el('a');
        a.href = changeHash(change.id);
        if (name.querySelector('.ipa-sound')) {
          a.className = 'wc-go';
          a.textContent = '→';
          a.title = 'Show this sound change on the map';
          a.setAttribute('aria-label', `Show ${shown(change.name)} on the map`);
          li.append(name, ' ', a);
        } else {
          a.textContent = shown(change.name);
          li.append(a);
        }
        const category = state.categories.get(change.categoryId);
        const meta = [category ? category.label : change.categoryId, change.unit].filter(Boolean).join(' · ');
        if (meta) li.append(el('span', 'wc-meta', meta));
      } else {
        li.append(el('span', null, shown(id)));
      }
      const derivation = cell(row, 'derivation');
      const note = cell(row, 'note');
      if (derivation) li.append(ipaEl('div', 'wc-text', derivation));
      if (note && !notesShown.has(note)) {
        notesShown.add(note);
        li.append(ipaEl('div', 'wc-text wc-note', note));
      }
      list.append(li);
    });
    panel.append(list);
  }

  function appendFields(parent, className, pairs) {
    const present = pairs.filter(([, value]) => value);
    if (!present.length) return;
    const dl = el('dl', className);
    // A third item, true, makes the value's IPA playable.
    present.forEach(([term, value, ipa]) => dl.append(el('dt', null, term), ipa ? ipaEl('dd', null, value) : el('dd', null, value)));
    parent.append(dl);
  }

  function initPanelToggle() {
    const button = $('#panel-toggle');
    const sidebar = $('#sidebar');
    if (SHORT.matches) { // start closed, before the map measures itself
      sidebar.classList.add('collapsed');
      button.setAttribute('aria-expanded', 'false');
    }
    button.addEventListener('click', () => {
      const collapsed = sidebar.classList.toggle('collapsed');
      button.setAttribute('aria-expanded', String(!collapsed));
      requestAnimationFrame(() => { if (state.map) state.map.invalidateSize(); });
    });
  }

  function updateToggleLabel() {
    $('#toggle-label').textContent = state.mode === 'word'
      ? (state.selectedWord ? state.selectedWord.latin : 'Choose a Latin word.')
      : (state.selected ? shown(state.selected.name) : 'Choose a sound change.');
  }

  // ---------------------------------------------------------------- map

  function initMap() {
    // Tenth-of-a-level zoom steps on a phone, so the first view can fill the small map.
    const map = L.map('map', { zoomControl: false, zoomSnap: NARROW.matches ? 0.1 : 1 });
    map.on('dragstart', () => { state.viewTouched = true; });
    map.on('zoomstart', () => { if (!state.fitting) state.viewTouched = true; });
    // Arrow keys pan a focused map (Leaflet's keyboard handler); that is the reader moving it too.
    map.getContainer().addEventListener('keydown', (event) => {
      if (event.target === map.getContainer() && /^Arrow/.test(event.key)) state.viewTouched = true;
    });
    L.control.zoom({ position: 'topright' }).addTo(map);
    // Esri World Light Gray Canvas: light and muted, free, no API key.
    // (CARTO Positron now needs an API key and serves a watermark without one.)
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16,
      attribution: 'Tiles &copy; <a href="https://www.esri.com/">Esri</a> &mdash; Esri, HERE, Garmin, ' +
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, and the GIS user community',
    }).addTo(map);
    state.map = map;
  }

  function addMarkers() {
    const map = state.map;
    const placed = state.points.filter((p) => p.latlng);
    // Set the view first: Leaflet only draws layers (and gives them elements) once the map has one.
    quietly(() => fitToPoints(placed));

    placed.forEach((point) => {
      const marker = L.circleMarker(point.latlng, Object.assign({ className: 'pt-marker' }, MARKER_STYLE.neutral));
      marker.bindTooltip(labelNode(point, null), {
        permanent: true,
        direction: 'right',
        offset: [10, 0],
        opacity: 1,
        className: 'pt-label',
      });
      marker.bindPopup(() => popupNode(point), {
        className: 'pt-popup',
        minWidth: 220,
        maxWidth: 320,
        maxHeight: Math.max(220, Math.round(window.innerHeight * 0.6)),
        autoPanPadding: [24, 24],
      });
      marker.addTo(map);

      // Clicking the label opens the popup too (a bigger target on phones).
      const label = marker.getTooltip().getElement();
      if (label) {
        label.classList.add('is-clickable');
        L.DomEvent.on(label, 'click', (event) => {
          L.DomEvent.stop(event); // keep the map from treating it as a click on empty map
          marker.openPopup();
        });
      }

      // Keyboard: markers can be tabbed to and opened with Enter or Space.
      const node = marker.getElement();
      if (node) {
        node.setAttribute('tabindex', '0');
        node.setAttribute('role', 'button');
        node.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            marker.openPopup();
          }
        });
      }
      state.markers.push({ point, marker });
    });

    relayout();
    map.on('zoomend', () => { placeLabels(); });
    map.on('resize', relayout);
    NARROW.addEventListener('change', onBreakpoint);
  }

  /** Move the map from code, so it doesn't count as the reader moving it. */
  function quietly(move) {
    state.fitting = true;
    try { move(); } finally { state.fitting = false; }
  }

  function fitToPoints(placed) {
    const map = state.map;
    if (placed.length > 1) {
      const width = map.getSize().x;
      map.fitBounds(L.latLngBounds(placed.map((p) => p.latlng)), {
        paddingTopLeft: [40, 40],
        paddingBottomRight: [Math.min(160, Math.round(width * 0.3)), 40], // room for labels on the right
        maxZoom: 8,
        animate: false,
      });
    } else if (placed.length === 1) {
      map.setView(placed[0].latlng, 6, { animate: false });
    } else {
      map.setView([20, 0], 2, { animate: false });
    }
  }

  /**
   * After the map, its size or its labels change. On a phone the view is fitted again
   * (as tight as the labels allow) until the reader pans or zooms it themself, and never
   * under an open popup. Wider screens keep their view; only the labels are placed again.
   */
  function relayout() {
    const popupOpen = state.markers.some(({ marker }) => marker.isPopupOpen());
    // A sliver of map under an open panel (a short screen): leave it exactly as it is, a map
    // partly covered, and lay it out again when the panel closes.
    const panelOpen = !$('#sidebar').classList.contains('collapsed');
    if (NARROW.matches && panelOpen && state.map.getSize().y < PHONE_MIN_FIT) return;
    if (NARROW.matches && !state.viewTouched && !popupOpen && !state.holdView) fitNarrow();
    else placeLabels();
  }

  /** Crossing 700px wide: the labels gain or lose the city, and the view is fitted for the new layout. */
  function onBreakpoint() {
    const map = state.map;
    map.options.zoomSnap = NARROW.matches ? 0.1 : 1;
    map.invalidateSize(); // the layout just changed: take the new size now, keeping the view's centre
    if (!NARROW.matches) {
      if (!state.viewTouched) quietly(() => fitToPoints(state.points.filter((p) => p.latlng)));
      // A view the reader moved on a phone may sit between zoom levels; wider screens use whole
      // levels only (and have no seam fix), so round it, keeping the centre.
      else if (map.getZoom() % 1) quietly(() => map.setView(map.getCenter(), Math.round(map.getZoom()), { animate: false }));
    }
    refreshMarkers(); // relabels, then relays out
  }

  /**
   * Phones: the tightest view, in tenth-of-a-level zoom steps, in which every label has a clear spot.
   * It starts from a fit of the points alone and steps out until the labels fit.
   */
  function fitNarrow() {
    const map = state.map;
    const latlngs = state.markers.map(({ marker }) => marker.getLatLng());
    if (latlngs.length < 2) { placeLabels(); return; }
    const size = map.getSize();
    const credit = map.attributionControl ? map.attributionControl.getContainer().offsetHeight : 0;
    // A label beside a point reaches half its height above and below it: leave that much
    // room at the top and bottom, so the top and bottom points can keep theirs beside them.
    const tallest = Math.max(0, ...state.markers.map(({ marker }) => {
      const node = marker.getTooltip() && marker.getTooltip().getElement();
      return node ? node.offsetHeight : 0;
    }));
    const vertical = Math.max(PHONE_EDGE, Math.ceil(tallest / 2) + 4);
    const padTopLeft = L.point(PHONE_EDGE, vertical);
    const padBottomRight = L.point(PHONE_EDGE, vertical + credit); // and keep everything off the credit line
    const bounds = L.latLngBounds(latlngs);
    const tight = Math.min(map.getBoundsZoom(bounds, false, padTopLeft.add(padBottomRight)), PHONE_MAX_ZOOM);
    const shift = padBottomRight.subtract(padTopLeft).divideBy(2);
    const half = size.divideBy(2);
    const step = map.options.zoomSnap || 0.1;
    const lowest = Math.max(map.getMinZoom(), tight - 4);
    // What matters, in order: no label on another point; every label inside the map and clear of
    // its controls; then labels clear of each other. Stepping out shrinks the gaps between points
    // without shrinking the labels, so it is only worth it for the first two, or (within
    // PHONE_CLEAR_RANGE) for all three. On a map too short for that, labels may touch each other.
    let clear = null, inside = null, safe = null, least = null;
    for (let i = 0; tight - i * step >= lowest; i++) {
      const z = Math.round((tight - i * step) / step) * step; // whole steps, no drift
      const mid = map.project(bounds.getSouthWest(), z).add(map.project(bounds.getNorthEast(), z)).divideBy(2).add(shift);
      const layout = layoutLabels((latlng) => map.project(latlng, z).subtract(mid).add(half));
      const view = { z, mid, layout };
      // Stepping out only brings the points closer: stop before any two run together.
      if (i > 0 && closestPair(latlngs.map((latlng) => map.project(latlng, z))) < POINT_GAP) break;
      const near = tight - z <= PHONE_CLEAR_RANGE + 1e-9;
      if (near && layout.cover === 0 && layout.edges === 0 && layout.crowd === 0) { clear = view; break; }
      if (!inside && layout.cover === 0 && layout.edges === 0) inside = view;
      if (!safe && layout.cover === 0) safe = view;
      if (!least || layout.cover < least.layout.cover) least = view;
      if (!near && inside) break;
    }
    const pick = clear || inside || safe || least;
    if (!pick) { placeLabels(); return; } // nothing could be tried (a degenerate map): keep the view
    quietly(() => map.setView(map.unproject(pick.mid, pick.z), pick.z, { animate: false }));
    placeLabels();
  }

  /** The shortest distance between any two of these pixel points. */
  function closestPair(pts) {
    let best = Infinity;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) best = Math.min(best, pts[i].distanceTo(pts[j]));
    }
    return best;
  }

  // Where a label may sit, in order of preference: beside its point, then beside it but
  // raised or lowered a little, then to a corner, then straight above or below it.
  function labelSides(h) {
    const sides = [{ direction: 'right', offset: [10, 0] }, { direction: 'left', offset: [-10, 0] }];
    [Math.round(h / 4), Math.round(h / 2) + 2].forEach((lift) => {
      sides.push(
        { direction: 'right', offset: [10, -lift] }, { direction: 'right', offset: [10, lift] },
        { direction: 'left', offset: [-10, -lift] }, { direction: 'left', offset: [-10, lift] });
    });
    sides.push({ direction: 'top', offset: [0, -10] }, { direction: 'bottom', offset: [0, 10] });
    return sides;
  }

  // leaflet.css moves a tooltip 6px further out on the side it opens (room for an arrow
  // this map hides); the layout has to count it.
  const TIP_MARGIN = { right: [6, 0], left: [-6, 0], top: [0, -6], bottom: [0, 6] };

  /** A label's box for a side, placed exactly as Leaflet 1.9 places a tooltip on a circle marker. */
  function labelBox(side, p, w, h) {
    const sub = { top: [w / 2, h], bottom: [w / 2, 0], left: [w, h / 2], right: [0, h / 2] }[side.direction];
    const margin = TIP_MARGIN[side.direction];
    const x = p.x - Math.round(sub[0]) + side.offset[0] + margin[0];
    const y = p.y - Math.round(sub[1]) + side.offset[1] + margin[1];
    return [x, y, x + w, y + h];
  }

  /** A box grown by `by` px on every side: labels keep a small gap from what they avoid. */
  function grow(box, by) {
    return [box[0] - by, box[1] - by, box[2] + by, box[3] + by];
  }

  function overlap(a, b) {
    const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
    const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    return w > 0 && h > 0 ? w * h : 0;
  }

  /** The zoom buttons and the credit line, in the map's own pixels. */
  function controlBoxes() {
    const container = state.map.getContainer();
    const origin = container.getBoundingClientRect();
    return Array.from(container.querySelectorAll('.leaflet-control'))
      .map((c) => {
        const r = c.getBoundingClientRect();
        return [r.left - origin.left, r.top - origin.top, r.right - origin.left, r.bottom - origin.top];
      })
      .filter((b) => b[2] > b[0] && b[3] > b[1]);
  }

  /**
   * Choose a side for every label, keeping it off the other points (above all), inside the map
   * and clear of its controls, and off the other labels. Tries the points in four orders and
   * keeps the best. `toPoint` maps a latlng to map pixels (the current view, or one being tried).
   * Returns the choice and what is still wrong, in px²: `cover` (a label on another point, or a
   * point off the map or under a control), `edges` (a label cut off or under a control) and
   * `crowd` (labels on each other); `overlap` is their sum (0 = all clear). Moves nothing.
   */
  function layoutLabels(toPoint) {
    const size = state.map.getSize();
    const view = [0, 0, size.x, size.y];
    const controls = controlBoxes();
    const items = state.markers.map(({ marker }) => {
      const tooltip = marker.getTooltip();
      const node = tooltip && tooltip.getElement();
      const p = toPoint(marker.getLatLng());
      const r = marker.getRadius() + 3;
      return {
        tooltip, node, p,
        w: node ? node.offsetWidth : 0,
        h: node ? node.offsetHeight : 0,
        dot: [p.x - r, p.y - r, p.x + r, p.y + r],
      };
    });

    let points = 0; // a point itself off the map or under a control
    items.forEach((it) => {
      const area = (it.dot[2] - it.dot[0]) * (it.dot[3] - it.dot[1]);
      points += area - overlap(it.dot, view);
      controls.forEach((c) => { points += overlap(it.dot, c); });
    });

    const labelled = items.filter((it) => it.node);

    // What is wrong with one label on one side, given the other labels' boxes; `score` weighs it.
    const scoreAt = (it, side, otherLabels) => {
      const box = labelBox(side, it.p, it.w, it.h);
      const near = grow(box, 2);
      const area = (near[2] - near[0]) * (near[3] - near[1]);
      let cover = 0;
      let edges = area - overlap(near, view);
      let crowd = 0;
      items.forEach((o) => { if (o !== it) cover += overlap(near, o.dot); });
      controls.forEach((c) => { edges += overlap(near, c); });
      otherLabels.forEach((t) => { crowd += overlap(near, t); });
      return { side, box, near, cover, edges, crowd, score: cover * 40 + edges * 8 + crowd * 3 };
    };

    // A label's clean spots: on no other point, inside the map, clear of the controls. Whether a
    // spot is clean doesn't depend on the other labels.
    const clean = new Map(labelled.map((it) => [it,
      labelSides(it.h).map((side) => scoreAt(it, side, [])).filter((s) => s.cover === 0 && s.edges === 0)]));
    const allClean = labelled.every((it) => clean.get(it).length > 0);

    // 1. If every label has clean spots, search them exhaustively (within a budget) for a layout in
    //    which no two labels touch either. Fewest choices first; preferred spots first.
    if (allClean) {
      const order = labelled.slice().sort((a, b) => clean.get(a).length - clean.get(b).length);
      const chosen = new Map();
      let steps = 0;
      const search = (k) => {
        if (k === order.length) return true;
        const it = order[k];
        for (const spot of clean.get(it)) {
          if (++steps > 20000) return false;
          let free = true;
          for (let j = 0; j < k && free; j++) free = overlap(spot.near, chosen.get(order[j]).box) === 0;
          if (free) {
            chosen.set(it, spot);
            if (search(k + 1)) return true;
          }
        }
        return false;
      };
      if (search(0)) {
        return { cover: points, edges: 0, crowd: 0, overlap: points, choice: labelled.map((it) => [it, chosen.get(it).side]) };
      }
    }

    // 2. Otherwise do the best possible: if every label has clean spots, choose only among those
    //    (so labels may touch each other but never a point or an edge); else among all spots.
    const spotsOf = (it) => (allClean ? clean.get(it).map((s) => s.side) : labelSides(it.h));
    const bestSide = (it, otherLabels, current) => {
      let pick = current || null;
      for (const side of spotsOf(it)) {
        if (pick && pick.score === 0) break;
        const s = scoreAt(it, side, otherLabels);
        if (!pick || s.score < pick.score) pick = s;
      }
      return pick;
    };

    // Start greedily in four orders; then repair: any label still overlapping something moves
    // to its best spot given all the others, until nothing improves. Keep the best result.
    const orders = [
      (a, b) => b.p.x - a.p.x, // east first
      (a, b) => a.p.x - b.p.x, // west first
      (a, b) => a.p.y - b.p.y, // north first
      (a, b) => b.p.y - a.p.y, // south first
    ];
    let best = null;
    for (const order of orders) {
      const placed = new Map(); // item -> { side, box, score }
      labelled.slice().sort(order).forEach((it) => {
        placed.set(it, bestSide(it, [...placed.values()].map((p) => p.box)));
      });
      const othersOf = (it) => labelled.filter((o) => o !== it).map((o) => placed.get(o).box);
      for (let pass = 0; pass < 10; pass++) {
        let improved = false;
        labelled.forEach((it) => {
          const others = othersOf(it);
          const current = scoreAt(it, placed.get(it).side, others);
          if (current.score === 0) return;
          const pick = bestSide(it, others, current);
          if (pick.score < current.score) { placed.set(it, pick); improved = true; }
        });
        if (!improved) break;
      }
      const sum = { score: 0, cover: 0, edges: 0, crowd: 0 };
      labelled.forEach((it, i) => {
        // Each pair of labels is counted once.
        const s = scoreAt(it, placed.get(it).side, labelled.slice(i + 1).map((o) => placed.get(o).box));
        sum.score += s.score; sum.cover += s.cover; sum.edges += s.edges; sum.crowd += s.crowd;
      });
      if (!best || sum.score < best.sum.score) best = { sum, choice: labelled.map((it) => [it, placed.get(it).side]) };
      if (sum.score === 0) break;
    }
    const sum = best ? best.sum : { cover: 0, edges: 0, crowd: 0 };
    const cover = points + sum.cover;
    return { cover, edges: sum.edges, crowd: sum.crowd, overlap: cover + sum.edges + sum.crowd, choice: best ? best.choice : [] };
  }

  /** Lay the labels out for the current view; returns what still overlaps (0 = all clear). */
  function placeLabels() {
    const map = state.map;
    if (!map || !state.markers.length) return 0;
    const layout = layoutLabels((latlng) => map.latLngToContainerPoint(latlng));
    layout.choice.forEach(([it, side]) => {
      const options = it.tooltip.options;
      const now = L.point(options.offset);
      if (options.direction !== side.direction || now.x !== side.offset[0] || now.y !== side.offset[1]) {
        options.direction = side.direction;
        options.offset = side.offset;
        it.tooltip.update();
      }
    });
    return layout.overlap;
  }

  function labelNode(point, status) {
    const wrap = el('span', 'lbl');
    // Phones show the language alone; the city stays in the popup and the marker's spoken name.
    wrap.append(el('span', 'lbl-name', NARROW.matches ? shown(point.language) : placeLabel(point)));
    if (state.mode === 'word' && state.selectedWord) {
      // Word mode: the selected word's form in italics, with its IPA if there is one.
      const { form, ipa } = formOf(state.selectedWord.first, point);
      const line = el('span', 'lbl-form', shown(form));
      if (form && ipa) line.append(' ', el('span', 'lbl-ipa', bracketed(ipa)));
      wrap.append(line);
      // The sound change right under the word (Newton, 2026-12-04), so the label says it
      // without opening the popup.
      if (state.wordChange) wrap.append(el('span', 'lbl-change', shown(state.wordChange.name)));
    }
    // Word mode leaves the status to the colours (Newton, 2026-12-04); the marker's spoken
    // name still says it.
    if (status && state.mode !== 'word') wrap.append(el('span', `lbl-status is-${status.key}`, status.short));
    return wrap;
  }

  function refreshMarkers() {
    state.markers.forEach(({ point, marker }) => {
      const status = statusFor(point);
      marker.setStyle(MARKER_STYLE[status ? status.style : 'neutral']);
      marker.setTooltipContent(labelNode(point, status));
      const node = marker.getElement();
      let spoken = placeLabel(point) + (status ? `: ${status.text}` : '');
      if (state.mode === 'word' && state.selectedWord) spoken += `; ${shown(formOf(state.selectedWord.first, point).form)}`;
      if (node) node.setAttribute('aria-label', spoken);
      if (status && status.key === 'yes') marker.bringToFront();
      if (marker.isPopupOpen()) marker.getPopup().update();
    });
    relayout(); // label sizes change with the status line
  }

  const markerOf = (point) => {
    const found = state.markers.find((m) => m.point === point);
    return found ? found.marker : null;
  };

  function popupNode(point) {
    const root = el('div', 'pop');
    root.append(el('h3', 'pop-title', placeLabel(point)));

    if (state.mode === 'word') {
      const word = state.selectedWord;
      if (!word) return root; // header only
      const status = statusFor(point);
      const { form, ipa, link } = formOf(word.first, point);
      const line = el('p', 'pop-form');
      line.append(el('span', 'w-form', shown(form)));
      if (form && ipa) line.append(' ', ipaEl('span', 'w-ipa', bracketed(ipa)));
      root.append(line);
      // Right under the word: the sound change it illustrates (Newton, 2026-12-04). The status
      // is left to the colours on screen and read out to screen readers.
      if (state.wordChange) {
        const changeLine = el('p', 'pop-change');
        if (status) changeLine.append(el('span', 'visually-hidden', `${status.text}: `));
        changeLine.append(ipaText(shown(state.wordChange.name)));
        root.append(changeLine);
      }
      if (form && link) root.append(dictLink(link, form, 'w-link'));
      const steps = stepsFor(word.latin, point.id);
      if (steps.length) root.append(stepsList(steps, word.latin, { compact: true }));
      return root;
    }

    const change = state.selected;
    if (!change) return root; // header only

    root.append(el('p', 'pop-status', statusFor(point).text));

    const words = state.words.get(change.id) || [];
    if (!words.length) {
      root.append(el('p', 'pop-empty', 'No example words for this change in words.csv.'));
      return root;
    }

    const list = el('ul', 'words');
    words.forEach((row) => {
      const form = cell(row, `${point.id}_form`);
      const ipa = cell(row, `${point.id}_ipa`);
      const link = cell(row, `${point.id}_link`);
      const gloss = cell(row, 'gloss');
      const derivation = cell(row, 'derivation');
      const note = cell(row, 'note');

      const li = el('li', 'word');
      const line = el('div', 'w-line');
      const latin = cell(row, 'latin');
      if (latin) {
        // The Latin word opens word mode with it selected.
        const a = el('a', 'w-latin', latin);
        a.href = wordHash(latin);
        a.title = 'Show this word in word mode';
        line.append(a, ' ');
      } else {
        line.append(el('span', 'w-latin', EMPTY), ' ');
      }
      line.append(el('span', 'w-gloss', gloss ? `‘${gloss}’` : EMPTY), ' → ');
      line.append(el('span', 'w-form', shown(form)));
      if (ipa) line.append(' ', ipaEl('span', 'w-ipa', bracketed(ipa)));
      li.append(line);

      if (link) li.append(dictLink(link, form, 'w-link'));
      if (derivation) li.append(ipaEl('div', 'w-deriv', derivation));
      if (note) li.append(ipaEl('div', 'w-note', note));
      // "steps": this language's path from Latin, the selected change's own step(s) marked.
      const steps = latin ? stepsFor(latin, point.id) : [];
      if (steps.length) {
        const box = stepsDisclosure(steps, latin, `steps (${steps.length})`, { compact: true, highlight: change });
        box.addEventListener('toggle', () => { const p = markerOf(point); if (p) p.getPopup().update(); });
        li.append(box);
      }
      list.append(li);
    });
    root.append(list);
    return root;
  }

  // ---------------------------------------------------------------- selection + URL

  /**
   * Record a choice in the address bar as a new history entry, so Back returns to the one before.
   * '' means no hash at all (sound-change mode with nothing selected).
   */
  function pushHash(hash) {
    if ((location.hash || '') === hash) return;
    history.pushState(null, '', hash || location.pathname + location.search);
  }

  /**
   * Switch between 'change' and 'word' mode. The map view stays where it is; the selection of
   * the mode being left is cleared. Selecting something afterwards is up to the caller.
   */
  function setMode(mode) {
    if (mode !== 'word') mode = 'change';
    document.querySelectorAll('input[name="mode"]').forEach((input) => { input.checked = input.value === mode; });
    if (state.mode === mode) return;
    state.mode = mode;
    if (mode === 'word') {
      state.selected = null;
      document.querySelectorAll('#change-menu input[name="change"]').forEach((input) => { input.checked = false; });
    } else {
      state.selectedWord = null;
      state.wordChange = null;
      document.querySelectorAll('#word-menu input[name="word"]').forEach((input) => { input.checked = false; });
    }
    $('#change-menu').hidden = mode === 'word';
    $('#word-menu').hidden = mode !== 'word';
    $('.legend-word').hidden = mode !== 'word';
    $('#change-panel').setAttribute('aria-label', mode === 'word' ? 'Selected Latin word' : 'Selected sound change');
    renderPanel();
    state.holdView = true; // a mode switch never re-zooms, even on a phone
    try { refreshMarkers(); } finally { state.holdView = false; }
    updateToggleLabel();
  }

  /** Sound-change mode: select a change by id (null for none). */
  function select(id, options) {
    const updateHash = !options || options.updateHash !== false;
    if (state.mode !== 'change') setMode('change');
    const change = state.changes.get(id) || null;
    state.selected = change;
    document.querySelectorAll('#change-menu input[name="change"]').forEach((input) => {
      input.checked = !!change && input.value === change.id;
    });
    renderPanel();
    refreshMarkers();
    updateToggleLabel();
    if (change && updateHash) pushHash(changeHash(change.id));
  }

  /** Word mode: select a Latin word by its exact latin value (null for none). */
  function selectWord(latin, options) {
    const updateHash = !options || options.updateHash !== false;
    if (state.mode !== 'word') setMode('word');
    const word = state.wordIndex.get(latin) || null;
    state.selectedWord = word;
    // Its first row's change colours the map, or, while the list shows one category, its change in that category.
    const changes = word ? changesOfWord(word) : [];
    state.wordChange = changes.find((change) => change.categoryId === state.wordCategory) || changes[0] || null;
    document.querySelectorAll('#word-menu input[name="word"]').forEach((input) => {
      input.checked = !!word && input.value === word.latin;
    });
    renderPanel();
    refreshMarkers();
    updateToggleLabel();
    if (word && updateHash) pushHash(wordHash(word.latin));
  }

  /** #change=<id> or #word=<latin>, with the value decoded ('' when absent or malformed). */
  function readHash() {
    const raw = location.hash.replace(/^#/, '');
    const eq = raw.indexOf('=');
    const key = eq < 0 ? raw : raw.slice(0, eq);
    let value = eq < 0 ? '' : raw.slice(eq + 1);
    try { value = decodeURIComponent(value); } catch (err) { value = ''; }
    return { key, value: value.trim() };
  }

  /** Open the mode and selection the address asks for; anything unknown selects nothing. */
  /** Scroll a list's selected item into view inside its own scrolling box (not the page). */
  function revealSelected(boxSelector) {
    const box = $(boxSelector);
    const input = box && box.querySelector('input:checked');
    const item = input && input.closest('.menu-item');
    if (!item || item.hidden) return;
    const boxRect = box.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.top >= boxRect.top && itemRect.bottom <= boxRect.bottom) return; // already in view
    box.scrollTop += itemRect.top - boxRect.top - (box.clientHeight - itemRect.height) / 2;
  }

  /**
   * When the details of a new selection start below what the sidebar shows (a phone's bottom
   * panel), scroll the sidebar so they start about a third of the way down; the end of the
   * list stays in view above them. Where they are already in view, nothing moves.
   */
  function revealPanel() {
    const body = $('#sidebar-body');
    const panel = $('#change-panel');
    if (!body || !panel || !body.clientHeight) return; // the panel is collapsed
    const bodyRect = body.getBoundingClientRect();
    const bottom = Math.min(bodyRect.bottom, window.innerHeight);
    const top = panel.getBoundingClientRect().top;
    if (top <= bottom - 80) return;
    body.scrollTop += top - (bodyRect.top + (bottom - bodyRect.top) * 0.35);
  }

  function applyHash() {
    const { key, value } = readHash();
    if (key === 'word') {
      if (value && !state.wordIndex.has(value)) console.warn(`[url] #word=${value} is not a latin value in words.csv.`);
      selectWord(state.wordIndex.has(value) ? value : null, { updateHash: false });
    } else {
      if (key === 'change' && value && !state.changes.has(value)) console.warn(`[url] #change=${value} is not a change_id in changes.csv.`);
      select(key === 'change' && state.changes.has(value) ? value : null, { updateHash: false });
    }
    // An address that names a change or a word (on arrival, Back, a link): show it in the list.
    revealSelected(state.mode === 'word' ? '#word-list' : '#change-menu');
    if (key === 'word' || key === 'change') revealPanel();
  }

  function initModeSwitch() {
    document.querySelectorAll('input[name="mode"]').forEach((input) => {
      input.addEventListener('change', () => {
        if (!input.checked) return;
        setMode(input.value);
        pushHash(input.value === 'word' ? '#word=' : '');
      });
    });
  }

  // ---------------------------------------------------------------- start

  async function start() {
    if (location.protocol === 'file:') {
      addNotice('Open this page through a local web server.', [
        'Browsers block CSV loading from file://. In this folder run: python3 -m http.server — then open http://localhost:8000',
      ]);
    }
    if (typeof L === 'undefined' || typeof Papa === 'undefined') {
      addNotice('The map libraries did not load.', ['Leaflet and PapaParse come from a CDN; check the internet connection and reload.']);
      $('#change-menu').replaceChildren();
      return;
    }

    initPanelToggle();
    initMap();

    const [points, categories, changes, words] = await Promise.all(
      ['points.csv', 'categories.csv', 'changes.csv', 'words.csv'].map(loadCsv));
    const failed = [points, categories, changes, words].filter((f) => f.error);
    if (failed.length) {
      addNotice('Some data files could not be loaded.', failed.map((f) => `${DATA_DIR}${f.name} (${f.error})`));
    }

    // sounds.csv is optional: without it the IPA is plain text and nothing is reported.
    const sounds = await loadCsv('sounds.csv', { optional: true });
    const badSounds = buildSounds(sounds);
    renderSoundCredits();

    const problems = buildModel({ points, categories, changes, words });
    problems.badSound = badSounds;
    // derivation_steps.csv is optional too: without it no steps are shown anywhere.
    const steps = await loadCsv('derivation_steps.csv', { optional: true });
    Object.assign(problems, buildSteps(steps));
    renderMenu();
    renderWordMenu();
    initModeSwitch();
    addMarkers();
    reportProblems(problems);

    applyHash();
    window.addEventListener('hashchange', applyHash);
  }

  start().catch((err) => {
    console.error(err);
    addNotice('Something went wrong while building the map.', [String(err && err.message ? err.message : err)]);
  });
})();
