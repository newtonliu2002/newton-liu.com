/* Demographics Guesser: guess the U.S. place from who lives there.

   Two sets of places (SETS), both built by tools/build_data.py:
   - Metro areas (the default): data/metros.json, the 50 largest metro
     areas, each with the census's own 2020 shares for the whole metro.
   - City limits: data/cities.json, the 50 largest cities by city limits.
   Each place: name, state(s), region, population, coordinates (a metro's
   pin is its first-named city) and `d`, the eight shares of the 2020
   census race and ethnicity table, adding to 100.

   Two modes: Daily (one place a day, the same for everyone, by the
   visitor's own date) and Practice (a fresh place each time). Six guesses.
   A wrong guess shows its distance, the direction to the answer and how
   alike the two places' makeup is; hints unlock as guesses run out.
   Everything a visitor does stays in their browser (localStorage). */
(() => {
  'use strict';

  const CATS = [
    ['white', 'White'],
    ['hispanic', 'Hispanic or Latino'],
    ['black', 'Black'],
    ['asian', 'Asian'],
    ['multi', 'Two or more races'],
    ['native', 'Native American'],
    ['pacific', 'Pacific Islander'],
    ['other', 'Other race'],
  ];
  const MAX_GUESSES = 6;
  // The two sets of places. `served`: days already played keep their place
  // when the set's places change: day 1, 2, ... in order, then the shuffle
  // carries on with the rest. Before adding or removing places, list here
  // every day served so far.
  const SETS = {
    metro: {
      key: 'metro', file: 'data/metros.json', label: 'Metro areas',
      noun: 'metro area', nouns: 'metro areas', mystery: 'Mystery metro area',
      served: [],
      popLabel: 'Population, 2025 estimate', pop: c => c.pop2025,
      popLine: c => `About ${c.pop2025.toLocaleString('en-US')} people (2025 estimate)`,
      sub: c => c.states.join('–'),
      title: c => `${c.name} metro area`,
      stateLabel: c => (c.states.length > 1 ? 'States' : 'State'),
    },
    city: {
      key: 'city', file: 'data/cities.json', label: 'City limits',
      noun: 'city', nouns: 'cities', mystery: 'Mystery city',
      served: ['indianapolis-in'],
      popLabel: 'Population, 2020', pop: c => c.pop2020,
      popLine: c => `${c.pop2020.toLocaleString('en-US')} people at the 2020 census`,
      sub: c => c.state,
      title: c => `${c.name}, ${c.state}`,
      stateLabel: () => 'State',
    },
  };
  // A hint shows once this many guesses have missed.
  const hints = () => [
    { after: 2, label: set.popLabel, value: c => set.pop(c).toLocaleString('en-US') },
    { after: 4, label: 'Region', value: c => c.region },
    { after: 5, label: set.stateLabel(byId[game.target]), value: c => c.state },
  ];
  // Daily puzzle #1 is 28 November 2026. The order of the places is a fixed
  // shuffle, so everyone gets the same place on the same date.
  const DAY_ONE = Date.UTC(2026, 10, 28);
  const ORDER_SEED = 20261128;
  const STORE = 'demoguess_v1';
  const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const COMPASS_EMOJI = ['⬆️', '↗️', '➡️', '↘️', '⬇️', '↙️', '⬅️', '↖️'];
  const TILES = {
    dark: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    light: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  };
  const TILE_CREDIT = 'Tiles &copy; <a href="https://www.esri.com/">Esri</a> &mdash; Esri, HERE, Garmin, ' +
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, and the GIS user community';
  const LOWER_48 = [[24.4, -125.0], [49.4, -66.9]];

  const $ = sel => document.querySelector(sel);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  // ---------------------------------------------------------------- state

  let set = SETS.metro;   // the set being played
  let sets = {};          // per set: { cities, byId }
  let cities = [], byId = {};
  let store = load();
  // This set's own results: { daily, practice, stats, pstats }.
  const S = () => store.by[set.key];
  let game = null;        // { mode, day, target, guesses: [id], done, won }
  let shown = null;       // the guess whose shares are ticked on the chart
  let picked = null;      // a city chosen in the list, not yet guessed
  let map, tiles, pins = [];

  function fresh() {
    return { daily: {}, practice: null,
      stats: { played: 0, won: 0, streak: 0, best: 0, lastWon: null }, pstats: { played: 0, won: 0 } };
  }
  function load() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { /* unreadable: start over */ }
    // Before the two sets, results were kept at the top level, for cities.
    if (!s.by) {
      s.by = { city: Object.assign(fresh(), { daily: s.daily || {}, practice: s.practice || null,
        stats: s.stats || fresh().stats, pstats: s.pstats || fresh().pstats }) };
      delete s.daily; delete s.practice; delete s.stats; delete s.pstats;
    }
    for (const k of Object.keys(SETS)) if (!s.by[k]) s.by[k] = fresh();
    return Object.assign({ units: 'mi', mode: 'daily', set: 'metro' }, s);
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(store)); } catch (e) { /* private mode */ }
  }

  // ------------------------------------------------------------ geometry

  const rad = d => d * Math.PI / 180;

  function distanceKm(a, b) {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371.0088 * Math.asin(Math.sqrt(h));
  }

  // The direction from a to b along a line of constant bearing: on this
  // (Mercator) map that is the straight line between them, so the arrow
  // points where the eye looks.
  function bearing(a, b) {
    const p1 = rad(a.lat), p2 = rad(b.lat);
    let dLon = rad(b.lon - a.lon);
    if (Math.abs(dLon) > Math.PI) dLon -= Math.sign(dLon) * 2 * Math.PI;
    const dPsi = Math.log(Math.tan(Math.PI / 4 + p2 / 2) / Math.tan(Math.PI / 4 + p1 / 2));
    return (Math.atan2(dLon, dPsi) * 180 / Math.PI + 360) % 360;
  }
  const compassIndex = deg => Math.round(deg / 45) % 8;

  function fmtDistance(km) {
    const v = store.units === 'km' ? km : km / 1.609344;
    return Math.round(v).toLocaleString('en-US') + ' ' + store.units;
  }

  // How alike two cities' makeup is: 100% minus half the summed gaps, i.e.
  // the share of residents that would not have to change group.
  function alike(a, b) {
    let gap = 0;
    for (const [k] of CATS) gap += Math.abs(a.d[k] - b.d[k]);
    return Math.max(0, Math.round(100 - gap / 2));
  }

  // ------------------------------------------------------------ the days

  function today() {
    const n = new Date();
    return Math.floor((Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) - DAY_ONE) / 864e5) + 1;
  }
  function dayDate(day) {
    return new Date(DAY_ONE + (day - 1) * 864e5)
      .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  }
  function seeded(seed) {
    return () => {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function shuffle(list, rand) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function dailyCity(day) {
    const served = set.served.filter(id => byId[id]);
    const order = served.concat(shuffle(cities.map(c => c.id).sort(), seeded(ORDER_SEED)).filter(id => !served.includes(id)));
    return order[((day - 1) % order.length + order.length) % order.length];
  }

  // ------------------------------------------------------------ the game

  function startDaily() {
    const day = today();
    const saved = S().daily[day];
    game = { mode: 'daily', day, target: dailyCity(day),
      guesses: saved ? saved.guesses.filter(id => byId[id]) : [], done: false, won: false };
    settle(false);
    draw();
  }

  function startPractice(fresh) {
    const p = S().practice;
    if (!fresh && p && byId[p.target]) {
      game = { mode: 'practice', target: p.target, guesses: p.guesses.filter(id => byId[id]), done: false, won: false };
      settle(false);
    } else {
      // A bag of every city in a random order, so none repeats until all have come.
      let bag = (p && p.bag || []).filter(id => byId[id]);
      if (!bag.length) bag = shuffle(cities.map(c => c.id), Math.random);
      if (p && bag[0] === p.target && bag.length > 1) bag.push(bag.shift());
      const target = bag.shift();
      S().practice = { target, guesses: [], bag };
      save();
      game = { mode: 'practice', target, guesses: [], done: false, won: false };
    }
    draw();
  }

  // Is the game over? `counting`: this call ends it now, so count it.
  function settle(counting) {
    game.won = game.guesses.includes(game.target);
    game.done = game.won || game.guesses.length >= MAX_GUESSES;
    if (game.mode === 'daily') {
      S().daily[game.day] = { guesses: game.guesses, done: game.done, won: game.won };
      if (counting && game.done) {
        const s = S().stats;
        s.played++;
        if (game.won) {
          s.won++;
          s.streak = s.lastWon === game.day - 1 ? s.streak + 1 : 1;
          s.best = Math.max(s.best, s.streak);
          s.lastWon = game.day;
        } else {
          s.streak = 0;
        }
      }
    } else {
      S().practice.guesses = game.guesses;
      if (counting && game.done) {
        S().pstats.played++;
        if (game.won) S().pstats.won++;
      }
    }
    save();
  }

  function guess(id) {
    if (!game || game.done) return;
    const msg = $('#form-msg');
    if (!byId[id]) { msg.textContent = `Pick a ${set.noun} from the list.`; return; }
    if (game.guesses.includes(id)) { msg.textContent = `You've already guessed ${byId[id].name}.`; return; }
    msg.textContent = '';
    game.guesses.push(id);
    shown = id === game.target ? null : id;
    picked = null;
    settle(true);
    $('#guess').value = '';
    closeSuggest();
    draw(true);
  }

  // ----------------------------------------------------------- drawing

  function draw(justGuessed) {
    const target = byId[game.target];
    if (shown && !game.guesses.includes(shown)) shown = null;
    if (!shown && !game.done) shown = game.guesses.filter(id => id !== game.target).slice(-1)[0] || null;

    document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === game.mode)));
    document.querySelectorAll('[data-set]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.set === set.key)));
    $('#mystery-label').textContent = set.mystery;
    $('#legend-mystery').textContent = set.mystery;
    $('#guess').placeholder = `Type a ${set.noun === 'metro area' ? 'city or metro area' : 'city'}`;
    $('#pool-note').textContent = `For now: the ${cities.length} largest ${set.nouns}.`;
    document.querySelectorAll('[data-note]').forEach(n => { n.hidden = n.dataset.note !== set.key; });
    document.querySelectorAll('[data-units]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.units === store.units)));
    $('#round-label').textContent = game.mode === 'daily' ? `· #${game.day} · ${dayDate(game.day)}` : '· Practice';

    drawChart(target, shown ? byId[shown] : null);
    drawHints(target);
    drawGuesses(target);
    drawResult(target);
    drawMap(target, justGuessed);
    drawStats();

    const left = MAX_GUESSES - game.guesses.length;
    $('#guess-count').textContent = game.done ? '' : `· ${left} of ${MAX_GUESSES} left`;
    $('#guess-form').hidden = game.done;
  }

  function drawChart(target, other) {
    const list = $('#chart');
    if (!list.children.length) {
      for (const [k, name] of CATS) {
        const li = el('li', 'row');
        li.dataset.k = k;
        li.tabIndex = 0;
        li.append(el('span', 'row-name', name));
        const plot = el('span', 'row-plot');
        plot.append(el('span', 'row-track'), el('span', 'row-bar'), el('span', 'row-guess'), el('span', 'row-val'), el('span', 'row-tip'));
        li.append(plot);
        list.append(li);
      }
    }
    for (const li of list.children) {
      const k = li.dataset.k, v = target.d[k];
      const name = CATS.find(c => c[0] === k)[1];
      const bar = li.querySelector('.row-bar'), val = li.querySelector('.row-val');
      bar.style.width = v + '%';
      bar.hidden = v <= 0;
      val.textContent = v.toFixed(1) + '%';
      // A long bar keeps its value inside its end, so the label never runs off.
      const inside = v > 76;
      val.classList.toggle('is-inside', inside);
      val.style.left = inside ? `calc(${v}% - 4.4em)` : v + '%';
      const tick = li.querySelector('.row-guess'), tip = li.querySelector('.row-tip');
      tip.textContent = '';
      tip.append(`${name}: `, Object.assign(el('b'), { textContent: v.toFixed(1) + '%' }));
      if (other) {
        tick.hidden = false;
        tick.style.width = other.d[k] + '%';
        tick.hidden = other.d[k] <= 0;
        tip.append(` · ${other.name}: `, Object.assign(el('b'), { textContent: other.d[k].toFixed(1) + '%' }));
      } else {
        tick.hidden = true;
      }
      li.setAttribute('aria-label', `${name}: ${v.toFixed(1)}%` + (other ? `; ${other.name}: ${other.d[k].toFixed(1)}%` : ''));
    }
    $('#legend').hidden = !other;
    if (other) $('#legend-guess').textContent = `${other.name}, ${set.key === 'metro' ? other.states.join('–') : other.st}`;
  }

  function drawHints(target) {
    const ul = $('#hints');
    ul.textContent = '';
    const misses = game.guesses.filter(id => id !== game.target).length;
    for (const h of hints()) {
      const open = misses >= h.after || game.done;
      const li = el('li', open ? '' : 'locked');
      li.append(el('span', '', h.label));
      const left = h.after - misses;
      li.append(el('b', '', open ? h.value(target) : `after ${left} more miss${left === 1 ? '' : 'es'}`));
      ul.append(li);
    }
  }

  function arrowSvg(deg, size) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 64 64');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.transform = `rotate(${deg}deg)`;
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', size === 'small' ? 'M32 1 L38 11 L26 11 Z' : 'M32 2 L40 15 L24 15 Z');
    svg.append(path);
    return svg;
  }

  function drawGuesses(target) {
    const ol = $('#guesses');
    ol.textContent = '';
    game.guesses.forEach((id, i) => {
      const c = byId[id], right = id === game.target;
      const li = el('li');
      const b = el('button', 'g' + (right ? ' is-right' : ''));
      b.type = 'button';
      b.append(el('span', 'g-num', String(i + 1)));
      const city = el('span', 'g-city', c.name);
      city.append(el('small', '', set.sub(c)));
      b.append(city);
      const dist = el('span', 'g-dist');
      const dir = el('span', 'g-dir');
      if (right) {
        dist.append('Found it');
        dir.textContent = '✓';
        b.setAttribute('aria-label', `Guess ${i + 1}: ${c.name}, ${c.state}. Correct.`);
      } else {
        const km = distanceKm(c, target), deg = bearing(c, target), ci = compassIndex(deg);
        dist.append(fmtDistance(km));
        dist.append(el('small', '', `${alike(c, target)}% alike`));
        dir.append(arrowSvg(deg, 'small'), document.createTextNode(COMPASS[ci]));
        b.setAttribute('aria-label', `Guess ${i + 1}: ${c.name}, ${c.state}. ${fmtDistance(km)} away; the ${set.noun} is to the ${COMPASS[ci]}. Makeup ${alike(c, target)}% alike. Show its shares on the chart.`);
        b.setAttribute('aria-pressed', String(shown === id));
        b.title = 'Compare on the chart';
        b.addEventListener('click', () => { shown = shown === id ? null : id; draw(); });
      }
      b.append(dist, dir);
      li.append(b);
      ol.append(li);
    });
    if (!game.done) {
      for (let i = game.guesses.length; i < MAX_GUESSES; i++) {
        const li = el('li');
        const d = el('div', 'g g-empty');
        d.append(el('span', 'g-num', String(i + 1)));
        li.append(d);
        ol.append(li);
      }
    }
  }

  function drawResult(target) {
    const box = $('#result');
    box.textContent = '';
    box.hidden = !game.done;
    if (!game.done) return;
    const n = game.guesses.length;
    box.append(el('p', 'label', game.won ? (n === 1 ? 'First try' : `Found in ${n} of ${MAX_GUESSES}`) : 'Out of guesses'));
    box.append(el('h3', '', set.title(target)));
    const where = set.key === 'metro' ? ` It covers parts of ${target.state.replace(/ · /g, ', ').replace(/, ([^,]*)$/, ' and $1')}.` : '';
    box.append(el('p', '', `${set.popLine(target)}; the ${ordinal(target.rank)} largest ${set.noun} in the game.` + (target.states && target.states.length > 1 ? where : '')));
    const actions = el('div', 'actions');
    const wiki = el('a', 'btn', `${target.name} on Wikipedia ↗`);
    wiki.href = 'https://en.wikipedia.org/wiki/' + encodeURIComponent(target.src.replace(/ /g, '_'));
    wiki.target = '_blank';
    wiki.rel = 'noopener';
    if (game.mode === 'practice') {
      const next = el('button', 'btn primary', `Next ${set.noun}`);
      next.type = 'button';
      next.addEventListener('click', () => { shown = null; startPractice(true); $('#guess').focus(); });
      actions.append(next, wiki);
    } else {
      const share = el('button', 'btn primary', 'Copy result');
      share.type = 'button';
      share.addEventListener('click', () => copyResult(share));
      const prac = el('button', 'btn', 'Practice');
      prac.type = 'button';
      prac.addEventListener('click', () => setMode('practice'));
      actions.append(share, prac, wiki);
    }
    box.append(actions);
    if (game.mode === 'daily') box.append(el('p', 'note', nextDailyText()));
  }

  function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  function nextDailyText() {
    const now = new Date(), next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const mins = Math.max(1, Math.round((next - now) / 6e4));
    return `Next daily ${set.noun} in ${Math.floor(mins / 60)} h ${mins % 60} min.`;
  }

  function copyResult(btn) {
    const target = byId[game.target];
    const lines = [`Demographics Guesser #${game.day} · ${set.label} · ${game.won ? game.guesses.length : 'X'}/${MAX_GUESSES}`];
    for (const id of game.guesses) {
      if (id === game.target) { lines.push('🎯'); continue; }
      const c = byId[id];
      lines.push(`${COMPASS_EMOJI[compassIndex(bearing(c, target))]} ${fmtDistance(distanceKm(c, target))}`);
    }
    lines.push('https://newton-liu.com/demographics-guesser/');
    const text = lines.join('\n');
    const done = () => { btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy result'; }, 1800); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => window.prompt('Copy your result:', text));
    } else {
      window.prompt('Copy your result:', text);
    }
  }

  function drawStats() {
    const s = S().stats, p = S().pstats;
    const parts = [];
    if (s.played) parts.push(`Daily: ${s.won} of ${s.played} found · streak ${s.streak}`);
    if (p.played) parts.push(`Practice: ${p.won} of ${p.played} found`);
    $('#stats').textContent = parts.join(' · ');
    $('#stats').hidden = !parts.length;
  }

  // --------------------------------------------------------------- the map

  function isLight() { return document.documentElement.dataset.theme === 'light'; }

  function initMap() {
    map = L.map('map', { zoomControl: false, attributionControl: true, minZoom: 3, maxZoom: 9,
      zoomSnap: 0.25, worldCopyJump: false, maxBounds: [[5, -175], [72, -40]], maxBoundsViscosity: 0.8 });
    L.control.zoom({ position: 'topright' }).addTo(map);
    setTiles();
    map.invalidateSize();
    // A map laid out before it has a size (a background tab) would open at
    // its closest zoom; frame the country once it has one.
    let framed = false;
    const frame = () => {
      map.invalidateSize();
      const size = map.getSize();
      if (!framed && size.x > 0 && size.y > 0) {
        framed = true;
        map.fitBounds(LOWER_48, { padding: [16, 16] });
      }
    };
    frame();
    // No marks for the cities themselves (Newton, 2026-11-28): a pin appears
    // only where the player has guessed.
    // Follow the map's own size (a window resize, a phone turned sideways).
    if (window.ResizeObserver) new ResizeObserver(frame).observe(document.getElementById('map'));
    else window.addEventListener('resize', frame);
    map.on('moveend zoomend resize', edgeLabels);
  }

  function setTiles() {
    if (tiles) tiles.remove();
    tiles = L.tileLayer(isLight() ? TILES.light : TILES.dark, { maxZoom: 16, attribution: TILE_CREDIT }).addTo(map);
  }

  function drawMap(target, justGuessed) {
    if (!map) return;
    pins.forEach(p => p.remove());
    pins = [];
    const last = game.guesses[game.guesses.length - 1];
    game.guesses.forEach(id => {
      if (id === game.target) return;
      const c = byId[id];
      const deg = bearing(c, target);
      const html = document.createElement('div');
      // The label goes on the side away from the arrow, so the two never meet.
      html.className = 'guess-pin' + (id === last && !game.done ? ' is-latest' : '') + (deg > 100 && deg < 260 ? ' label-up' : '');
      const arrow = el('span', 'gp-arrow');
      arrow.append(arrowSvg(deg));
      const label = el('span', 'gp-label');
      label.append(Object.assign(el('b'), { textContent: c.name }), ` · ${fmtDistance(distanceKm(c, target))} ${COMPASS[compassIndex(deg)]}`);
      html.append(el('span', 'gp-dot'), arrow, label);
      pins.push(L.marker([c.lat, c.lon], { icon: L.divIcon({ className: '', html, iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(map));
    });
    if (game.done) {
      const html = document.createElement('div');
      html.className = 'guess-pin answer-pin';
      const label = el('span', 'gp-label');
      label.append(Object.assign(el('b'), { textContent: target.name }));
      html.append(el('span', 'gp-dot'), label);
      pins.push(L.marker([target.lat, target.lon], { icon: L.divIcon({ className: '', html, iconSize: [0, 0] }), interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(map));
      const color = getComputedStyle(document.documentElement).getPropertyValue('--text-faint').trim() || '#8a8a87';
      game.guesses.filter(id => id !== game.target).forEach(id => {
        const c = byId[id];
        pins.push(L.polyline([[c.lat, c.lon], [target.lat, target.lon]], { color, weight: 1.5, dashArray: '4 5', interactive: false }).addTo(map));
      });
      if (justGuessed) {
        const pts = game.guesses.map(id => [byId[id].lat, byId[id].lon]).concat([[target.lat, target.lon]]);
        // Room round the edge for the pins' labels, the longest names included.
        map.flyToBounds(L.latLngBounds(pts), { padding: [130, 60], maxZoom: 6, duration: 0.8 });
      }
    } else if (!game.guesses.length && justGuessed !== undefined) {
      map.fitBounds(LOWER_48, { padding: [16, 16] });
    }
    edgeLabels();
  }

  // A label that would run off the map's side sits inward of its pin.
  function edgeLabels() {
    if (!map) return;
    const width = map.getSize().x;
    for (const p of pins) {
      if (!p.getElement || !p.getElement()) continue;
      const pin = p.getElement().querySelector('.guess-pin');
      const label = pin && pin.querySelector('.gp-label');
      if (!label) continue;
      const x = map.latLngToContainerPoint(p.getLatLng()).x, half = label.offsetWidth / 2;
      pin.classList.toggle('edge-left', x - half < 6);
      pin.classList.toggle('edge-right', x + half > width - 6);
    }
  }

  // ------------------------------------------------------- the guess box

  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  let options = [], active = -1;

  function matches(q) {
    const n = norm(q);
    if (!n) return [];
    const scored = [];
    for (const c of cities) {
      const name = norm(c.name), full = norm(`${c.name} ${c.st}`), state = norm(c.state);
      const aliases = (c.aliases || []).map(norm);
      const states = (c.states || [c.st]).map(s => s.toLowerCase());
      let score = -1;
      if (name.startsWith(n) || full.startsWith(n)) score = 0;
      else if (name.split(' ').some(w => w.startsWith(n)) || aliases.some(a => a.startsWith(n))) score = 1;
      else if (aliases.some(a => a.split(' ').some(w => w.startsWith(n)))) score = 2;
      else if (state.split(' ').some(w => w.startsWith(n)) || states.includes(n)) score = 3;
      if (score >= 0) scored.push([score, c]);
    }
    return scored.sort((a, b) => a[0] - b[0] || a[1].rank - b[1].rank).map(s => s[1]).slice(0, 8);
  }

  function openSuggest() {
    const q = $('#guess').value;
    options = matches(q);
    const ul = $('#suggest');
    ul.textContent = '';
    active = options.findIndex(c => !game.guesses.includes(c.id));
    options.forEach((c, i) => {
      const li = el('li');
      li.id = 'opt-' + c.id;
      li.setAttribute('role', 'option');
      const used = game.guesses.includes(c.id);
      if (used) { li.classList.add('is-used'); li.setAttribute('aria-disabled', 'true'); }
      li.append(c.name, el('span', '', set.sub(c)));
      li.addEventListener('mousedown', e => { e.preventDefault(); if (!used) choose(c.id); });
      ul.append(li);
    });
    ul.hidden = !options.length;
    $('#guess').setAttribute('aria-expanded', String(!!options.length));
    markActive();
  }
  function closeSuggest() {
    $('#suggest').hidden = true;
    $('#guess').setAttribute('aria-expanded', 'false');
    $('#guess').removeAttribute('aria-activedescendant');
    options = [];
    active = -1;
  }
  function markActive() {
    [...$('#suggest').children].forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    if (active >= 0 && options[active]) {
      $('#guess').setAttribute('aria-activedescendant', 'opt-' + options[active].id);
      const li = $('#suggest').children[active];
      if (li) li.scrollIntoView({ block: 'nearest' });
    }
  }
  function choose(id) {
    const c = byId[id];
    picked = id;
    $('#guess').value = `${c.name}, ${c.st}`;
    closeSuggest();
  }
  function resolveInput() {
    if (picked) {
      const c = byId[picked];
      if (norm($('#guess').value) === norm(`${c.name} ${c.st}`) || norm($('#guess').value) === norm(c.name)) return picked;
    }
    const q = norm($('#guess').value);
    const exact = cities.filter(c => norm(c.name) === q || norm(`${c.name} ${c.st}`) === q || norm(`${c.name} ${c.state}`) === q
      || (c.aliases || []).some(a => norm(a) === q));
    if (exact.length === 1) return exact[0].id;
    const m = matches($('#guess').value).filter(c => !game.guesses.includes(c.id));
    return m.length === 1 ? m[0].id : null;
  }

  function wireForm() {
    const input = $('#guess');
    input.addEventListener('input', () => { picked = null; $('#form-msg').textContent = ''; openSuggest(); });
    input.addEventListener('focus', () => { if (input.value && !picked) openSuggest(); });
    input.addEventListener('blur', () => setTimeout(closeSuggest, 120));
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if ($('#suggest').hidden) openSuggest();
        if (!options.length) return;
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        for (let i = 0; i < options.length; i++) {
          active = (active + step + options.length) % options.length;
          if (!game.guesses.includes(options[active].id)) break;
        }
        markActive();
      } else if (e.key === 'Enter' && !$('#suggest').hidden && options[active]) {
        e.preventDefault();
        const id = options[active].id;
        choose(id);
        guess(id);
      } else if (e.key === 'Escape') {
        closeSuggest();
      }
    });
    $('#guess-form').addEventListener('submit', e => {
      e.preventDefault();
      const id = resolveInput();
      if (!id) {
        const typed = $('#guess').value.trim();
        $('#form-msg').textContent = !typed ? `Type a ${set.noun}.`
          : matches(typed).length ? `Pick a ${set.noun} from the list.`
          : `That isn't one of the ${cities.length} ${set.nouns} in the game.`;
        return;
      }
      guess(id);
    });
  }

  // ------------------------------------------------------- the switches

  function setMode(mode) {
    store.mode = mode;
    save();
    shown = null;
    picked = null;
    $('#guess').value = '';
    $('#form-msg').textContent = '';
    if (mode === 'daily') startDaily(); else startPractice(false);
    if (map) map.fitBounds(LOWER_48, { padding: [16, 16] });
  }

  function useSet(key) {
    set = SETS[key] || SETS.metro;
    ({ cities, byId } = sets[set.key]);
  }

  function setSet(key) {
    store.set = key;
    save();
    useSet(key);
    setMode(store.mode);
  }

  function wireSwitches() {
    document.querySelectorAll('[data-set]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.set !== set.key) setSet(b.dataset.set);
    }));
    document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.mode !== game.mode) setMode(b.dataset.mode);
    }));
    document.querySelectorAll('[data-units]').forEach(b => b.addEventListener('click', () => {
      store.units = b.dataset.units;
      save();
      draw();
    }));
    const theme = $('#theme');
    const mark = () => theme.setAttribute('aria-pressed', String(isLight()));
    mark();
    theme.addEventListener('click', () => {
      const light = !isLight();
      if (light) document.documentElement.dataset.theme = 'light';
      else delete document.documentElement.dataset.theme;
      // The same key the rest of the site reads, so the choice carries over.
      try { localStorage.setItem('theme', light ? 'white' : 'black'); } catch (e) { /* private mode */ }
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.content = light ? '#ffffff' : '#121212';
      mark();
      if (map) { setTiles(); draw(); }
    });
  }

  // ---------------------------------------------------------------- start

  async function start() {
    try {
      await Promise.all(Object.values(SETS).map(async def => {
        const res = await fetch(def.file, { cache: 'no-cache' });
        const list = (await res.json()).cities;
        sets[def.key] = { cities: list, byId: Object.fromEntries(list.map(c => [c.id, c])) };
      }));
    } catch (e) {
      $('#chart').replaceWith(el('p', 'form-msg', "Couldn't load the places. Try reloading the page."));
      return;
    }
    useSet(store.set);
    wireForm();
    wireSwitches();
    if (window.L) initMap();
    if (store.mode === 'practice') startPractice(false); else startDaily();
  }

  start();
})();
