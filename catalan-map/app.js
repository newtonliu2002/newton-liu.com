/*
 * Sound-change map (v1, Explore mode)
 *
 * Every piece of linguistic content (varieties, changes, categories, words)
 * comes from the CSV files in data/. This file names no language, change,
 * category or variety id: add rows or columns to the CSVs and the map follows.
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

  const state = {
    points: [],            // points.csv rows, in file order
    categories: new Map(), // category_id -> category
    changes: new Map(),    // change_id -> change
    groups: [],            // menu groups, in display order
    words: new Map(),      // change_id -> words.csv rows, in file order
    selected: null,        // the selected change, or null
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
    if (!state.selected) return null;
    const raw = cell(state.selected.row, point.id);
    const key = statusKey(raw);
    if (key !== null) return Object.assign({ key }, STATUS[key]);
    return { key: 'invalid', text: `Unrecognised status “${raw}”`, short: `“${raw}”?`, style: 'none' };
  }

  const placeLabel = (point) => `${shown(point.language)} (${shown(point.city)})`;

  function safeUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
    } catch (err) {
      return null;
    }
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

  async function loadCsv(name) {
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
      console.warn(`[data] Could not load ${DATA_DIR}${name}: ${err.message}`);
      return { name, rows: [], fields: [], error: err.message };
    }
  }

  // ---------------------------------------------------------------- model

  function buildModel(files) {
    const problems = { unknownChange: [], unknownCategory: [], badStatus: [], noCoords: [] };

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

    return problems;
  }

  function reportProblems(problems) {
    const checks = [
      ['unknownChange', (n) => `${n} ${plural(n, 'row', 'rows')} in words.csv ${plural(n, 'uses a change_id that is', 'use change_ids that are')} not in changes.csv`],
      ['unknownCategory', (n) => `${n} ${plural(n, 'change', 'changes')} in changes.csv ${plural(n, 'uses a category_id that is', 'use category_ids that are')} not in categories.csv`],
      ['badStatus', (n) => `${n} status ${plural(n, 'value is', 'values are')} not yes / no / unclear / blank`],
      ['noCoords', (n) => `${n} ${plural(n, 'point is', 'points are')} missing coordinates in points.csv`],
    ];
    const items = [];
    checks.forEach(([key, describe]) => {
      const list = problems[key];
      if (!list.length) return;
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
        label.append(input, body);
        fieldset.append(label);
      });
      form.append(fieldset);
    });
    form.addEventListener('change', (event) => {
      if (event.target.name === 'change') select(event.target.value);
    });
    form.addEventListener('submit', (event) => event.preventDefault());
  }

  function renderPanel() {
    const panel = $('#change-panel');
    panel.replaceChildren();
    const change = state.selected;
    if (!change) {
      panel.append(el('p', 'prompt', 'Choose a sound change.'));
      return;
    }

    panel.append(el('h2', 'panel-name', shown(change.name)));
    if (change.detail) panel.append(el('p', 'panel-detail', change.detail));

    const category = state.categories.get(change.categoryId);
    const categoryLabel = category ? category.label : change.categoryId;
    const meta = [['Category', categoryLabel], ['Unit', change.unit], ['Period', change.period]];
    appendFields(panel, 'panel-meta', meta);
    appendFields(panel, 'panel-fields', [
      ['Description', change.description],
      ['Source', change.source],
      ['Note', change.note],
    ]);
  }

  function appendFields(parent, className, pairs) {
    const present = pairs.filter(([, value]) => value);
    if (!present.length) return;
    const dl = el('dl', className);
    present.forEach(([term, value]) => dl.append(el('dt', null, term), el('dd', null, value)));
    parent.append(dl);
  }

  function initPanelToggle() {
    const button = $('#panel-toggle');
    const sidebar = $('#sidebar');
    button.addEventListener('click', () => {
      const collapsed = sidebar.classList.toggle('collapsed');
      button.setAttribute('aria-expanded', String(!collapsed));
      requestAnimationFrame(() => { if (state.map) state.map.invalidateSize(); });
    });
  }

  function updateToggleLabel() {
    $('#toggle-label').textContent = state.selected ? shown(state.selected.name) : 'Choose a sound change.';
  }

  // ---------------------------------------------------------------- map

  function initMap() {
    const map = L.map('map', { zoomControl: false });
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
    fitToPoints(placed);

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

    placeLabels();
    map.on('zoomend resize', placeLabels);
  }

  function fitToPoints(placed) {
    const map = state.map;
    if (placed.length > 1) {
      const width = map.getSize().x;
      map.fitBounds(L.latLngBounds(placed.map((p) => p.latlng)), {
        paddingTopLeft: [40, 40],
        paddingBottomRight: [Math.min(160, Math.round(width * 0.3)), 40], // room for labels on the right
        maxZoom: 8,
      });
    } else if (placed.length === 1) {
      map.setView(placed[0].latlng, 6);
    } else {
      map.setView([20, 0], 2);
    }
  }

  // Labels go to the right of their point unless that hits another point or label
  // (likely on a phone, or when points are close); then the first free side wins.
  const LABEL_SIDES = [
    { direction: 'right',  offset: [10, 0] },
    { direction: 'left',   offset: [-10, 0] },
    { direction: 'top',    offset: [0, -10] },
    { direction: 'bottom', offset: [0, 10] },
  ];

  function labelBox(direction, p, w, h) {
    switch (direction) {
      case 'left':   return [p.x - 10 - w, p.y - h / 2, p.x - 10, p.y + h / 2];
      case 'top':    return [p.x - w / 2, p.y - 10 - h, p.x + w / 2, p.y - 10];
      case 'bottom': return [p.x - w / 2, p.y + 10, p.x + w / 2, p.y + 10 + h];
      default:       return [p.x + 10, p.y - h / 2, p.x + 10 + w, p.y + h / 2];
    }
  }

  function overlap(a, b) {
    const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
    const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    return w > 0 && h > 0 ? w * h : 0;
  }

  function placeLabels() {
    const map = state.map;
    if (!map || !state.markers.length) return;
    const size = map.getSize();
    const view = [0, 0, size.x, size.y];
    const items = state.markers.map(({ marker }) => {
      const p = map.latLngToContainerPoint(marker.getLatLng());
      const r = marker.getRadius() + 3;
      return { marker, p, dot: [p.x - r, p.y - r, p.x + r, p.y + r] };
    });
    const taken = [];
    items.slice().sort((a, b) => b.p.x - a.p.x).forEach((item) => {
      const tooltip = item.marker.getTooltip();
      const node = tooltip && tooltip.getElement();
      if (!node) return;
      const w = node.offsetWidth;
      const h = node.offsetHeight;
      let best = null;
      LABEL_SIDES.forEach((side) => {
        if (best && best.score === 0) return;
        const box = labelBox(side.direction, item.p, w, h);
        let score = (w * h - overlap(box, view)) * 2; // off the edge of the map
        items.forEach((other) => { if (other !== item) score += overlap(box, other.dot) * 4; });
        taken.forEach((t) => { score += overlap(box, t); });
        if (!best || score < best.score) best = { side, box, score };
      });
      taken.push(best.box);
      if (tooltip.options.direction !== best.side.direction) {
        tooltip.options.direction = best.side.direction;
        tooltip.options.offset = best.side.offset;
        tooltip.update();
      }
    });
  }

  function labelNode(point, status) {
    const wrap = el('span', 'lbl');
    wrap.append(el('span', 'lbl-name', placeLabel(point)));
    if (status) wrap.append(el('span', `lbl-status is-${status.key}`, status.short));
    return wrap;
  }

  function refreshMarkers() {
    state.markers.forEach(({ point, marker }) => {
      const status = statusFor(point);
      marker.setStyle(MARKER_STYLE[status ? status.style : 'neutral']);
      marker.setTooltipContent(labelNode(point, status));
      const node = marker.getElement();
      if (node) node.setAttribute('aria-label', placeLabel(point) + (status ? `: ${status.text}` : ''));
      if (status && status.key === 'yes') marker.bringToFront();
      if (marker.isPopupOpen()) marker.getPopup().update();
    });
    placeLabels(); // label widths change with the status line
  }

  function popupNode(point) {
    const root = el('div', 'pop');
    root.append(el('h3', 'pop-title', placeLabel(point)));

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
      line.append(el('span', 'w-latin', shown(cell(row, 'latin'))), ' ');
      line.append(el('span', 'w-gloss', gloss ? `‘${gloss}’` : EMPTY), ' → ');
      line.append(el('span', 'w-form', shown(form)));
      if (ipa) {
        const bracketed = /^[[/]/.test(ipa) ? ipa : `[${ipa}]`;
        line.append(' ', el('span', 'w-ipa', bracketed));
      }
      li.append(line);

      if (link) {
        const url = safeUrl(link);
        if (url) {
          const a = el('a', 'w-link', `${url.hostname.replace(/^www\./, '')} ↗`);
          a.href = url.href;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.setAttribute('aria-label', `Dictionary entry for ${shown(form)} on ${url.hostname} (opens in a new tab)`);
          li.append(a);
        } else {
          li.append(el('div', 'w-link', link));
        }
      }
      if (derivation) li.append(el('div', 'w-deriv', derivation));
      if (note) li.append(el('div', 'w-note', note));
      list.append(li);
    });
    root.append(list);
    return root;
  }

  // ---------------------------------------------------------------- selection + URL

  function select(id, options) {
    const updateHash = !options || options.updateHash !== false;
    const change = state.changes.get(id) || null;
    state.selected = change;
    document.querySelectorAll('#change-menu input[name="change"]').forEach((input) => {
      input.checked = !!change && input.value === change.id;
    });
    renderPanel();
    refreshMarkers();
    updateToggleLabel();
    if (change && updateHash) {
      const hash = '#change=' + encodeURIComponent(change.id);
      if (location.hash !== hash) history.replaceState(null, '', hash);
    }
  }

  function changeIdFromHash() {
    return new URLSearchParams(location.hash.replace(/^#/, '')).get('change');
  }

  function applyHash() {
    const id = changeIdFromHash();
    if (id && state.changes.has(id)) {
      select(id, { updateHash: false });
      return true;
    }
    if (id) console.warn(`[url] #change=${id} is not a change_id in changes.csv.`);
    return false;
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

    const problems = buildModel({ points, categories, changes, words });
    renderMenu();
    addMarkers();
    reportProblems(problems);

    if (!applyHash()) select(null, { updateHash: false });
    window.addEventListener('hashchange', applyHash);
  }

  start().catch((err) => {
    console.error(err);
    addNotice('Something went wrong while building the map.', [String(err && err.message ? err.message : err)]);
  });
})();
