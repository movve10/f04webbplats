(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const COLORS = ['#c8102e', '#1f6feb', '#1f9d55', '#e8710a', '#8250df', '#0aa2b5', '#d63384', '#7a6400', '#3d3d3d', '#b35900'];
  const MAX_PLAYERS = 100;
  const MIN_TEAM = 2;
  // De första färgerna är handplockade, resten sprids ut runt färgcirkeln
  const colorFor = (i) => COLORS[i] || `hsl(${Math.round(i * 137.5) % 360}, 65%, ${30 + (i % 3) * 8}%)`;
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const SETS = {
    kommun: { region: 'skane', label: 'Kommunhuvudorter', short: 'Kommunhuvudorter', filter: (t) => t.k === 1, hint: 'centralorten i varje skånsk kommun. Bra start!' },
    stor: { region: 'skane', label: 'Större orter', short: 'Större orter', filter: (t) => t.k === 1 || t.pop >= 2000, hint: 'kommunhuvudorter plus orter med minst 2 000 invånare.' },
    alla: { region: 'skane', label: 'Alla orter', short: 'Alla orter', filter: () => true, hint: 'ända ner till byar med ett par hundra invånare. För riktiga skåningar.' },
    'se-stora': { region: 'sverige', label: 'Stora städer i Sverige', short: 'Stora städer', filter: (t) => t.lvl === 1, hint: 'residensstäderna och andra stora städer. Bra start!' },
    'se-fler': { region: 'sverige', label: 'Fler städer i Sverige', short: 'Fler städer', filter: (t) => t.lvl <= 2, hint: 'från Ystad till Kiruna, utspritt över hela landet.' },
    'se-alla': { region: 'sverige', label: 'Alla kommuner i Sverige', short: 'Alla kommuner', filter: () => true, hint: 'centralorten i varje svensk kommun. Svårt!' },
  };
  // scale: hur snabbt poängen sjunker med avståndet (km)
  const REGIONS = {
    skane: {
      name: 'Skåne', towns: TOWNS, sets: ['kommun', 'stor', 'alla'], scale: 18,
      bounds: L.latLngBounds([55.32, 12.42], [56.57, 14.62]), maxBounds: L.latLngBounds([53.9, 11.1], [57.32, 15.94]), minZoom: 7, revealZoom: 9,
    },
    sverige: {
      name: 'Hela Sverige', towns: TOWNS_SE, sets: ['se-stora', 'se-fler', 'se-alla'], scale: 150,
      bounds: L.latLngBounds([55.25, 10.9], [69.1, 24.2]), maxBounds: L.latLngBounds([28, -44], [80, 74]), minZoom: 3, revealZoom: 7,
    },
  };
  const regionOf = (set) => SETS[set].region;

  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem('skanekoll.' + key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem('skanekoll.' + key, JSON.stringify(value)); } catch { /* ignoreras */ }
    },
  };

  const settings = {
    set: store.get('set', 'kommun'),
    localRounds: store.get('localRounds', 10),
    tiles: store.get('bakgrund', true),
  };
  if (!SETS[settings.set]) settings.set = 'kommun';

  // ---------- hjälpfunktioner ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const townsFor = (set) => REGIONS[regionOf(set)].towns.filter(SETS[set].filter);
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function distanceKm(lat1, lon1, lat2, lon2) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  const pointsFor = (km, set) => Math.round(1000 * Math.exp(-km / REGIONS[regionOf(set)].scale));
  function fmtKm(km) {
    if (km == null) return '–';
    if (km < 1) return Math.round(km * 1000) + ' m';
    return km.toLocaleString('sv-SE', { maximumFractionDigits: km < 10 ? 1 : 0 }) + ' km';
  }
  const fmtPts = (p) => p.toLocaleString('sv-SE') + ' p';
  function fmtTime(ms) {
    const s = Math.round(ms / 1000);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  const dot = (color) => `<span class="dot" style="background:${esc(color)}"></span>`;
  function cleanName(s) { return s.trim().replace(/\s+/g, ' ').slice(0, 16); }

  let toastTimer = null;
  function toast(text, ms = 2600) {
    const el = $('toast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
  }

  // ---------- karta ----------
  const map = L.map('map', {
    zoomControl: false,
    zoomSnap: 0.25,
    maxZoom: 13,
    doubleClickZoom: false,
    maxBoundsViscosity: 0.8,
  });
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('Kartdata: Natural Earth · Orter: GeoNames');

  const mapLayers = {
    skane: {
      others: L.geoJSON([GEO.sweden, GEO.denmark], { interactive: false }),
      focus: L.geoJSON(GEO.skane, { interactive: false }),
    },
    sverige: {
      others: L.geoJSON(GEO.grannar, { interactive: false }),
      focus: L.geoJSON(GEO.sverige, { interactive: false }),
    },
  };
  let region = null;
  const gameLayer = L.layerGroup().addTo(map);

  // Bakgrundskarta med vägar: OpenFreeMap (gratis vektorkarta utan API-nyckel) där alla
  // ortnamn och etiketter tas bort så att man inte kan fuska. Den enkla kartan visas tills den har laddat.
  // Går den inte att ladda (eller saknas WebGL) används Esris grå karta utan namn i stället.
  const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  let baseLayer = null;
  let baseLoading = null;
  let baseReady = false;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Kunde inte ladda ' + src));
      document.head.appendChild(s);
    });
  }
  function hasWebGL() {
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch { return false; }
  }
  async function vectorBase() {
    if (!hasWebGL()) throw new Error('WebGL saknas');
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'vendor/maplibre/maplibre-gl.css';
    document.head.appendChild(css);
    await loadScript('vendor/maplibre/maplibre-gl.js');
    await loadScript('vendor/maplibre/leaflet-maplibre-gl.js');
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 8000);
    const res = await fetch('https://tiles.openfreemap.org/styles/positron', { signal: abort.signal }).finally(() => clearTimeout(timer));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const style = await res.json();
    style.layers = style.layers.filter((l) => l.type !== 'symbol');
    return L.maplibreGL({ style, attributionControl: { customAttribution: '<a href="https://openfreemap.org">OpenFreeMap</a> ' + OSM_ATTR } });
  }
  function rasterBase() {
    return L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Bakgrund © Esri',
      maxZoom: 16,
    });
  }
  function getBaseLayer() {
    if (!baseLoading) {
      baseLoading = vectorBase()
        .catch((err) => {
          console.warn('Vektorkartan gick inte att ladda, använder Esri:', err);
          return rasterBase();
        })
        .then((layer) => (baseLayer = layer));
    }
    return baseLoading;
  }

  function styleMap() {
    const { others, focus } = mapLayers[region];
    const tiles = settings.tiles && baseReady;
    others.setStyle({ color: '#cbc4b4', weight: 1, fillColor: '#e2ddd0', fillOpacity: tiles ? 0.55 : 1 });
    focus.setStyle(tiles
      ? { color: '#c8102e', weight: region === 'skane' ? 2 : 1.2, fillOpacity: 0 }
      : { color: '#8f8571', weight: region === 'skane' ? 1.5 : 1, fillColor: '#f6f1e4', fillOpacity: 1 });
  }
  async function applyTiles() {
    if (!settings.tiles) {
      if (baseLayer) map.removeLayer(baseLayer);
      baseReady = false;
      styleMap();
      return;
    }
    const layer = await getBaseLayer();
    if (!settings.tiles || map.hasLayer(layer)) return;
    layer.addTo(map);
    const ready = () => { if (map.hasLayer(layer)) { baseReady = true; styleMap(); } };
    if (layer.getMaplibreMap) layer.getMaplibreMap().once('load', ready); else layer.once('tileload', ready);
  }

  function setRegion(name) {
    if (region === name) return;
    if (region) Object.values(mapLayers[region]).forEach((l) => map.removeLayer(l));
    region = name;
    const r = REGIONS[name];
    map.setMaxBounds(null);
    map.setMinZoom(3);
    map.fitBounds(r.bounds, { animate: false });
    map.setMinZoom(r.minZoom);
    map.setMaxBounds(r.maxBounds);
    mapLayers[name].others.addTo(map).bringToBack();
    mapLayers[name].focus.addTo(map);
    styleMap();
  }
  setRegion(regionOf(settings.set));
  applyTiles();

  let onMapClick = null;
  map.on('click', (e) => { if (onMapClick) onMapClick(e.latlng); });

  function mapPadding() {
    const top = $('hud').classList.contains('hidden') ? 10 : document.querySelector('.hud-top').offsetHeight + 12;
    const bottomEl = $('hud-bottom');
    const bottom = $('hud').classList.contains('hidden') || bottomEl.classList.contains('hidden') ? document.querySelector('.leaflet-control-attribution').offsetHeight + 10 : bottomEl.offsetHeight + 24;
    return { paddingTopLeft: [10, top], paddingBottomRight: [10, bottom] };
  }
  function fitRegion() {
    map.invalidateSize();
    map.fitBounds(REGIONS[region].bounds, { ...mapPadding(), animate: false });
  }
  function fitPoints(latlngs) {
    map.invalidateSize();
    map.flyToBounds(L.latLngBounds(latlngs).pad(0.25), { ...mapPadding(), maxZoom: REGIONS[region].revealZoom, duration: 0.6 });
  }

  function answerMarker(town) {
    const m = L.circleMarker([town.lat, town.lon], {
      radius: 8, color: '#c8102e', weight: 3, fillColor: '#ffcd00', fillOpacity: 1, interactive: false,
    });
    m.bindTooltip(esc(town.n), { permanent: true, direction: 'top', offset: [0, -8], className: 'town-label answer' });
    return m;
  }
  function guessMarker(lat, lon, color, label) {
    const m = L.circleMarker([lat, lon], {
      radius: 7, color: '#fff', weight: 2.5, fillColor: color, fillOpacity: 1, interactive: false,
    });
    if (label) {
      m.bindTooltip(esc(label), { permanent: true, direction: 'bottom', offset: [0, 6], className: 'player-label' });
    }
    return m;
  }
  function guessLine(a, b, color) {
    return L.polyline([a, b], { color, weight: 2, dashArray: '5 6', opacity: 0.9, interactive: false });
  }

  // ---------- skärmar & HUD ----------
  function show(screenId) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('hidden', s.id !== screenId));
    $('overlay').classList.toggle('empty', !screenId);
  }

  const hud = {
    show(on) {
      $('hud').classList.toggle('hidden', !on);
      if (on) this.measure();
    },
    measure() {
      document.documentElement.style.setProperty('--hud-h', document.querySelector('.hud-top').offsetHeight + 'px');
    },
    set({ label, town, round, score }) {
      if (label !== undefined) $('hud-label').textContent = label;
      if (town !== undefined) $('hud-town').textContent = town;
      if (round !== undefined) $('hud-round').textContent = round;
      if (score !== undefined) $('hud-score').textContent = score;
    },
    msgTimer: null,
    msg(text, cls = '', ms = 1600) {
      const el = $('hud-msg');
      el.textContent = text;
      el.className = 'hud-msg ' + cls;
      clearTimeout(this.msgTimer);
      if (ms) this.msgTimer = setTimeout(() => el.classList.add('hidden'), ms);
    },
    clearMsg() { clearTimeout(this.msgTimer); $('hud-msg').classList.add('hidden'); },
    bottom(on) { $('hud-bottom').classList.toggle('hidden', !on); },
    info(html) { $('hud-info').innerHTML = html; },
    actionHandler: null,
    action(text, enabled, handler) {
      const b = $('hud-action');
      b.classList.toggle('hidden', text == null);
      if (text != null) b.textContent = text;
      b.disabled = !enabled;
      if (handler !== undefined) this.actionHandler = handler;
    },
    timerEnd: null,
    timerTick: null,
    startTimer(ms, onDone) {
      this.stopTimer();
      const wrap = $('hud-timer'), bar = $('hud-timer-bar');
      wrap.classList.remove('hidden');
      bar.classList.remove('low');
      bar.style.transition = 'none';
      bar.style.width = '100%';
      void bar.offsetWidth;
      bar.style.transition = `width ${ms}ms linear`;
      bar.style.width = '0%';
      this.timerEnd = Date.now() + ms;
      this.timerTick = setInterval(() => {
        const left = this.timerEnd - Date.now();
        if (left <= 5000) bar.classList.add('low');
        if (left <= 0) {
          this.stopTimer(true);
          onDone();
        }
      }, 100);
    },
    stopTimer(keepVisible) {
      clearInterval(this.timerTick);
      this.timerTick = null;
      if (!keepVisible) $('hud-timer').classList.add('hidden');
    },
  };
  $('hud-action').addEventListener('click', () => { if (hud.actionHandler) hud.actionHandler(); });
  window.addEventListener('resize', () => { if (!$('hud').classList.contains('hidden')) hud.measure(); });

  // Nuvarande spel – har en stop()-funktion för att städa upp
  let game = null;
  let againFn = null;

  function stopGame() {
    if (game && game.stop) game.stop();
    game = null;
    onMapClick = null;
    hud.stopTimer();
    hud.clearMsg();
    gameLayer.clearLayers();
  }

  function goHome() {
    stopGame();
    hud.show(false);
    show('screen-home');
    setRegion(regionOf(settings.set));
    fitRegion();
  }

  $('hud-quit').addEventListener('click', () => {
    if (game && game.confirmQuit && !confirm(game.confirmQuit)) return;
    if (game && game.onQuit) game.onQuit();
    goHome();
  });

  function resultRows(rows) {
    return rows.map((r, i) => `
      <li class="${r.first ? 'first' : ''}${r.me ? ' me' : ''}">
        <span class="pos">${r.pos ?? i + 1}</span>
        <span class="who">${r.color ? dot(r.color) : ''}<span>${esc(r.name)}</span></span>
        <span class="pts">${esc(r.value)}${r.detail ? `<small>${esc(r.detail)}</small>` : ''}</span>
      </li>`).join('');
  }
  // extra: spelarlistan som visas under lagen i lagläget
  function showResults({ title, sub, rows, extra, again }) {
    hud.stopTimer();
    hud.show(false);
    onMapClick = null;
    fitRegion();
    $('results-title').textContent = title;
    $('results-sub').textContent = sub || '';
    $('results-list').innerHTML = resultRows(rows);
    $('results-list').classList.toggle('hidden', rows.length === 0);
    $('results-extra').innerHTML = extra ? resultRows(extra) : '';
    $('results-extra-wrap').classList.toggle('hidden', !extra);
    againFn = again;
    $('results-again').classList.toggle('hidden', !again);
    show('screen-results');
    $('overlay').scrollTop = 0;
  }
  $('results-home').addEventListener('click', () => {
    if (game && game.onResultsHome) game.onResultsHome();
    goHome();
  });
  $('results-again').addEventListener('click', () => { if (againFn) againFn(); });

  // Visar de bästa raderna, plus den egna om den hamnar längre ner
  const TABLE_ROWS = 6;
  function roundTable(rows, meId) {
    const best = rows.find((r) => r.d != null);
    const many = rows.length > TABLE_ROWS;
    const shown = rows.map((r, i) => ({ ...r, i })).filter((r) => r.i < TABLE_ROWS || (meId && r.id === meId));
    return `<table class="round-table">${shown.map((r) => `
      <tr class="${rows[r.i] === best ? 'best' : ''}${meId && r.id === meId ? ' me' : ''}">
        <td class="n">${many ? `<span class="muted">${r.i + 1}</span>` : ''}${dot(r.color)}<span>${esc(r.name)}</span></td>
        <td class="r ${r.d == null ? 'muted' : ''}">${r.d == null ? 'ingen gissning' : (r.members ? 'snitt ' : '') + fmtKm(+r.d)}</td>
        <td class="r">+${+r.pts}</td>
        <td class="r muted">${fmtPts(+r.total)}</td>
      </tr>`).join('')}</table>`;
  }

  function standings(players, meId) {
    const sorted = players.slice().sort((a, b) => b.total - a.total || a.km - b.km);
    let pos = 0;
    return sorted.map((p, i) => {
      if (i === 0 || p.total !== sorted[i - 1].total) pos = i + 1;
      return {
        pos, first: pos === 1, me: !!meId && p.id === meId, name: p.name, color: p.color, value: fmtPts(p.total),
        detail: p.guesses ? 'snitt ' + fmtKm(p.km / p.guesses) : 'inga gissningar',
      };
    });
  }
  function winnerTitle(rows) {
    const winners = rows.filter((r) => r.first);
    return winners.length > 1 ? `Oavgjort: ${winners.map((r) => r.name).join(' & ')}!` : `${rows[0].name} vinner! 🏆`;
  }

  // ---------- Öva: Hitta orten (Seterra-stil) ----------
  function startFind() {
    stopGame();
    const all = townsFor(settings.set);
    const queue = shuffle(all);
    const g = { idx: 0, wrong: 0, firstTry: 0, misses: [], start: Date.now(), done: new Set(), markers: new Map(), clock: null };
    game = g;
    g.confirmQuit = 'Avsluta övningen?';
    g.stop = () => clearInterval(g.clock);
    againFn = null;

    show(null);
    hud.show(true);
    hud.bottom(false);
    hud.set({ label: 'Klicka på', town: queue[0].n, round: `1/${queue.length}`, score: '0:00' });
    fitRegion();

    const radius = all.length > 200 ? 4 : all.length > 100 ? 4.5 : all.length > 40 ? 5.5 : 7;
    for (const t of all) {
      const m = L.circleMarker([t.lat, t.lon], {
        radius, color: '#1d1d1f', weight: 1.5, fillColor: '#ffffff', fillOpacity: 1, bubblingMouseEvents: false,
      });
      m.on('click', () => clickTown(t));
      m.addTo(gameLayer);
      g.markers.set(t, m);
    }
    g.clock = setInterval(() => hud.set({ score: fmtTime(Date.now() - g.start) }), 500);

    function clickTown(t) {
      const target = queue[g.idx];
      if (!target) return;
      const m = g.markers.get(t);
      if (g.done.has(t)) {
        hud.msg(`Det där är ${t.n}`, '', 1200);
        return;
      }
      if (t === target) {
        const color = ['#1f9d55', '#e0a100', '#e8710a'][g.wrong] || '#d1242f';
        m.setStyle({ fillColor: color, color: '#fff', weight: 2 });
        m.getElement()?.classList.remove('pulse');
        m.bindTooltip(esc(t.n), { direction: 'top', className: 'town-label' });
        g.done.add(t);
        if (g.wrong === 0) { g.firstTry++; hud.msg('Rätt!', 'good', 700); } else {
          g.misses.push({ t, wrong: g.wrong });
          hud.clearMsg();
        }
        g.wrong = 0;
        g.idx++;
        if (g.idx >= queue.length) return finishFind();
        hud.set({ town: queue[g.idx].n, round: `${g.idx + 1}/${queue.length}` });
      } else {
        g.wrong++;
        m.setStyle({ fillColor: '#d1242f' });
        setTimeout(() => { if (!g.done.has(t)) m.setStyle({ fillColor: '#ffffff' }); }, 500);
        if (g.wrong >= 3) {
          const tm = g.markers.get(target);
          tm.setStyle({ fillColor: '#d1242f' });
          tm.getElement()?.classList.add('pulse');
          tm.bringToFront();
          hud.msg(`Nä, det där är ${t.n}. Rätt svar blinkar!`, 'bad', 2400);
        } else {
          hud.msg(`Nä, det där är ${t.n}`, 'bad', 1400);
        }
      }
    }

    function finishFind() {
      clearInterval(g.clock);
      const pct = Math.round((g.firstTry / queue.length) * 100);
      const time = fmtTime(Date.now() - g.start);
      const rows = g.misses.sort((a, b) => b.wrong - a.wrong).slice(0, 12).map((m) => ({
        pos: '✗', name: m.t.n, value: m.wrong === 1 ? '1 fel' : `${m.wrong} fel`,
      }));
      setTimeout(() => showResults({
        title: pct === 100 ? 'Fläckfritt! 🎉' : `${pct} % rätt`,
        sub: `${g.firstTry} av ${queue.length} rätt på första försöket · tid ${time}` + (rows.length ? ' · Orter att öva mer på:' : ''),
        rows,
        again: startFind,
      }), 600);
    }
  }

  // ---------- gemensamt: placera en gissning ----------
  function pinPlacer(color, onChange) {
    let pin = null;
    onMapClick = (ll) => {
      if (pin) pin.setLatLng(ll); else pin = guessMarker(ll.lat, ll.lng, color).addTo(gameLayer);
      onChange(ll);
    };
    return { get: () => (pin ? pin.getLatLng() : null) };
  }

  // ---------- Öva: Gissa var ----------
  function startGuess() {
    stopGame();
    const rounds = 10;
    const towns = shuffle(townsFor(settings.set)).slice(0, rounds);
    const g = { r: -1, total: 0, km: 0, rows: [] };
    game = g;
    g.confirmQuit = 'Avsluta övningen?';
    show(null);
    hud.show(true);
    hud.bottom(true);
    next();

    function next() {
      g.r++;
      if (g.r >= towns.length) return finish();
      const t = towns[g.r];
      gameLayer.clearLayers();
      hud.set({ label: 'Var ligger', town: t.n, round: `${g.r + 1}/${towns.length}`, score: fmtPts(g.total) });
      hud.info('');
      hud.action('Klicka på kartan', false, lock);
      fitRegion();
      g.pin = pinPlacer('#1f6feb', () => hud.action('Lås gissning', true));
    }
    function lock() {
      const t = towns[g.r];
      const ll = g.pin.get();
      if (!ll) return;
      onMapClick = null;
      const d = distanceKm(ll.lat, ll.lng, t.lat, t.lon);
      const pts = pointsFor(d, settings.set);
      g.total += pts;
      g.km += d;
      g.rows.push({ t, d, pts });
      guessLine(ll, [t.lat, t.lon], '#1f6feb').addTo(gameLayer);
      answerMarker(t).addTo(gameLayer);
      hud.set({ score: fmtPts(g.total) });
      hud.info(`<div class="big">${fmtKm(d)} bort</div>+${pts} poäng`);
      hud.action(g.r === towns.length - 1 ? 'Se resultat' : 'Nästa', true, next);
      fitPoints([ll, [t.lat, t.lon]]);
    }
    function finish() {
      showResults({
        title: fmtPts(g.total),
        sub: `av max ${fmtPts(rounds * 1000)} · snittavstånd ${fmtKm(g.km / rounds)}`,
        rows: g.rows.map((r, i) => ({ pos: i + 1, name: r.t.n, value: fmtKm(r.d), detail: `+${r.pts} p` })),
        again: startGuess,
      });
    }
  }

  // ---------- Tävla: samma enhet ----------
  const local = { players: store.get('localPlayers', []).slice(0, MAX_PLAYERS) };

  function renderLocalSetup() {
    $('local-players').innerHTML = local.players.map((p, i) => `
      <div class="p">${dot(colorFor(i))}${esc(p)}
      <button class="rm" data-i="${i}" aria-label="Ta bort">✕</button></div>`).join('');
    $('local-start').disabled = local.players.length < 2;
    $('local-add').disabled = local.players.length >= MAX_PLAYERS;
    $('local-name').placeholder = local.players.length >= MAX_PLAYERS ? `Max ${MAX_PLAYERS} spelare` : `Spelare ${local.players.length + 1}`;
    store.set('localPlayers', local.players);
  }
  function addLocalPlayer() {
    const name = cleanName($('local-name').value);
    if (!name || local.players.length >= MAX_PLAYERS) return;
    if (local.players.some((p) => p.toLowerCase() === name.toLowerCase())) { toast('Det namnet finns redan'); return; }
    local.players.push(name);
    $('local-name').value = '';
    renderLocalSetup();
    $('local-name').focus();
  }
  $('local-add').addEventListener('click', addLocalPlayer);
  $('local-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') addLocalPlayer(); });
  $('local-players').addEventListener('click', (e) => {
    const b = e.target.closest('.rm');
    if (!b) return;
    local.players.splice(+b.dataset.i, 1);
    renderLocalSetup();
  });
  $('local-start').addEventListener('click', startLocal);

  function startLocal() {
    stopGame();
    const towns = shuffle(townsFor(settings.set)).slice(0, settings.localRounds);
    const players = local.players.map((name, i) => ({ name, color: colorFor(i), total: 0, km: 0, guesses: 0 }));
    const g = { r: -1, turn: 0, guesses: [] };
    game = g;
    g.confirmQuit = 'Avsluta spelet?';
    nextRound();

    function nextRound() {
      g.r++;
      if (g.r >= towns.length) return finish();
      g.turn = 0;
      g.guesses = [];
      nextTurn();
    }
    function nextTurn() {
      gameLayer.clearLayers();
      onMapClick = null;
      if (g.turn >= players.length) return reveal();
      const p = players[g.turn];
      hud.show(false);
      $('handover-name').textContent = p.name;
      $('handover-name').style.color = p.color;
      show('screen-handover');
      $('handover-go').onclick = () => {
        show(null);
        hud.show(true);
        hud.bottom(true);
        hud.set({ label: `${p.name}, var ligger`, town: towns[g.r].n, round: `${g.r + 1}/${towns.length}`, score: fmtPts(p.total) });
        hud.info('');
        hud.action('Klicka på kartan', false, lock);
        fitRegion();
        g.pin = pinPlacer(p.color, () => hud.action('Lås gissning', true));
      };
    }
    function lock() {
      const ll = g.pin.get();
      if (!ll) return;
      g.guesses[g.turn] = ll;
      g.turn++;
      nextTurn();
    }
    function reveal() {
      const t = towns[g.r];
      show(null);
      hud.show(true);
      const rows = players.map((p, i) => {
        const ll = g.guesses[i];
        const d = distanceKm(ll.lat, ll.lng, t.lat, t.lon);
        const pts = pointsFor(d, settings.set);
        p.total += pts; p.km += d; p.guesses++;
        return { name: p.name, color: p.color, lat: ll.lat, lon: ll.lng, d, pts, total: p.total };
      }).sort((a, b) => a.d - b.d);
      hud.set({ label: 'Rätt svar', town: t.n, score: '' });
      hud.info(roundTable(rows));
      drawReveal(t, rows);
      hud.action(g.r === towns.length - 1 ? 'Se resultat' : 'Nästa runda', true, nextRound);
    }
    function finish() {
      const rows = standings(players);
      showResults({ title: winnerTitle(rows), sub: `${towns.length} rundor · ${SETS[settings.set].label}`, rows, again: startLocal });
    }
  }

  function drawReveal(town, rows, meId) {
    gameLayer.clearLayers();
    const pts = [[town.lat, town.lon]];
    const guessed = rows.filter((r) => r.lat != null);
    // Med många spelare får bara den bästa och en själv namnskylt, annars blir det gröt
    const labelled = (r, i) => rows.length > 1 && (rows.length <= 10 || i === 0 || r.id === meId);
    for (const r of guessed) guessLine([r.lat, r.lon], [town.lat, town.lon], r.color).addTo(gameLayer);
    guessed.forEach((r, i) => {
      guessMarker(r.lat, r.lon, r.color, labelled(r, i) ? r.name : null).addTo(gameLayer);
      pts.push([r.lat, r.lon]);
    });
    answerMarker(town).addTo(gameLayer);
    hud.bottom(true);
    fitPoints(pts);
  }

  // ---------- Tävla online ----------
  // Alla meddelanden går via en publik MQTT-server över WebSocket (samma sorts trafik som en
  // vanlig webbsida), så det funkar även på mobilnät och nät där direktkopplingar blockeras.
  // Värden äger spelet: gästerna skickar till värdens inkorg, värden sänder till alla.
  const BROKERS = (() => {
    const custom = new URLSearchParams(location.search).get('mqtt');
    if (custom) return [custom];
    return ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
  })();
  const PING_MS = 5000;
  const GUEST_TIMEOUT_MS = 18000;
  const HOST_TIMEOUT_MS = 45000;
  const randCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  const randId = () => Math.random().toString(36).slice(2, 10);
  const settingsText = (s) => `${SETS[s.set].label} · ${s.rounds} rundor · ${s.time} s per runda${s.teams ? ' · lag' : ''}`;
  const topics = (code) => {
    const base = `skanekoll/v3/${code}`;
    return { host: `${base}/h`, all: `${base}/a`, guest: (id) => `${base}/g/${id}` };
  };

  // Ansluter till en server; ger upp efter några sekunder så att nästa kan provas.
  function connectBroker(url, clientId) {
    return new Promise((resolve, reject) => {
      const client = mqtt.connect(url, { clientId, clean: true, keepalive: 20, connectTimeout: 6000, reconnectPeriod: 2000 });
      const timer = setTimeout(() => { client.end(true); reject(new Error('timeout')); }, 7000);
      client.once('connect', () => { clearTimeout(timer); resolve(client); });
    });
  }
  // Värden är ansluten till alla servrar samtidigt, så gästen hittar rummet oavsett vilken
  // server som funkar på gästens nät. En gäst använder bara en server.
  function publish(topic, msg) {
    if (!net) return;
    const payload = JSON.stringify(msg);
    for (const c of net.clients) c.publish(topic, payload, { qos: 1 });
  }
  function listen(client, handler) {
    client.on('message', (topic, payload) => {
      let msg;
      try { msg = JSON.parse(payload.toString()); } catch { return; }
      if (msg && typeof msg === 'object') handler(topic, msg);
    });
  }

  // Tillståndet för online-spel. Värden (host) bestämmer allt, gästerna visar bara.
  let net = null;

  function netCleanup() {
    if (!net) return;
    const n = net;
    n.leaving = true;
    clearTimeout(n.roundTimer);
    clearTimeout(n.lobbyTimer);
    clearTimeout(n.progressTimer);
    clearInterval(n.pinger);
    // Säg hejdå så att de andra inte behöver vänta på en timeout
    if (n.myId) {
      if (n.role === 'host') publish(n.t.all, { t: 'bye' });
      else publish(n.t.host, { t: 'leave', id: n.myId });
    }
    const clients = n.clients;
    setTimeout(() => clients.forEach((c) => c.end(true)), 300);
    net = null;
  }

  function onlineGame(confirmText) {
    return {
      confirmQuit: confirmText,
      onQuit: netCleanup,
      onResultsHome: netCleanup,
    };
  }

  // ----- gemensam online-UI -----
  function setHtml(id, html) {
    // Rör inte sidan i onödan – annars kan ett tryck missas när listan ritas om
    const el = $(id);
    if (el.lastHtml !== html) { el.innerHTML = html; el.lastHtml = html; }
  }
  const tagFor = (p) => [p.id === 'host' && 'värd', p.id === net.myId && 'du'].filter(Boolean).join(' · ');

  function renderLobby({ players, teams, settings: s }) {
    const isHost = net.role === 'host';
    net.players = players;
    net.teams = teams;
    net.inRound = false;
    const loose = s.teams ? players.filter((p) => !p.team) : players;
    const mine = (players.find((p) => p.id === net.myId) || {}).team;
    $('lobby-code').textContent = net.code;
    $('lobby-count').textContent = `(${players.length}/${MAX_PLAYERS})`;
    $('lobby-teambox').classList.toggle('hidden', !s.teams);
    $('lobby-teamhost').classList.toggle('hidden', !isHost);
    setHtml('lobby-teams', !s.teams ? '' : teams.map((t) => {
      const members = players.filter((p) => p.team === t.id);
      return `<div class="team${t.id === mine ? ' mine' : ''}" style="border-left-color:${esc(t.color)}">
        <div class="team-info"><b>${esc(t.name)}</b> <span class="muted">${members.length} st${members.length < MIN_TEAM ? ` – minst ${MIN_TEAM} behövs` : ''}</span>
        <div class="team-members">${members.map((p) => esc(p.name) + (tagFor(p) ? ` (${tagFor(p)})` : '')).join(', ')}</div></div>
        <button class="btn small" data-team="${t.id === mine ? '' : esc(t.id)}">${t.id === mine ? 'Lämna' : 'Gå med'}</button></div>`;
    }).join(''));
    $('lobby-loose-title').classList.toggle('hidden', !s.teams || !loose.length);
    $('lobby-loose-title').textContent = `Utan lag (${loose.length})`;
    setHtml('lobby-players', loose.map((p) => `
      <li>${dot(p.color)}<span class="name">${esc(p.name)}</span><span class="tag">${tagFor(p)}</span></li>`).join(''));
    $('lobby-settings').classList.toggle('hidden', !isHost);
    $('lobby-guest-settings').classList.toggle('hidden', isHost);
    $('lobby-guest-settings').textContent = settingsText(s);
    $('lobby-start').classList.toggle('hidden', !isHost);
    const problem = startProblem(players, teams, s);
    $('lobby-start').disabled = !!problem;
    $('lobby-status').textContent = s.teams && !mine
      ? 'Välj ett lag nedan eller skapa ett eget!'
      : isHost ? problem || 'Starta när alla är med.' : 'Väntar på att värden startar spelet…';
    if (isHost) {
      setSeg('lobby-region-seg', regionOf(s.set));
      fillSetSeg('lobby-set-seg', s.set);
      setSeg('lobby-teams-seg', s.teams ? 'lag' : 'alla');
      setSeg('lobby-rounds-seg', String(s.rounds));
      setSeg('lobby-time-seg', String(s.time));
      renderTeamCount();
    }
    stopGame();
    game = onlineGame('Lämna rummet?');
    hud.show(false);
    show('screen-lobby');
    setRegion(regionOf(s.set));
  }

  function renderTeamCount() {
    const max = Math.max(2, Math.floor(net.players.length / MIN_TEAM));
    net.teamCount = Math.min(max, Math.max(2, net.teamCount));
    $('team-count').textContent = `${net.teamCount} lag`;
    $('team-fewer').disabled = net.teamCount <= 2;
    $('team-more').disabled = net.teamCount >= max;
    $('team-shuffle').disabled = net.players.length < 2 * MIN_TEAM;
    $('team-fill').disabled = !net.teams.length || net.players.every((p) => p.team);
  }

  // Varför spelet inte kan starta än, eller null om allt är klart
  function startProblem(players, teams, s) {
    if (players.length < 2) return 'Väntar på spelare… Dela koden eller länken!';
    if (!s.teams) return null;
    if (teams.length < 2) return `Det behövs minst två lag med minst ${MIN_TEAM} spelare i varje.`;
    const small = teams.find((t) => players.filter((p) => p.team === t.id).length < MIN_TEAM);
    if (small) return `${small.name} behöver minst ${MIN_TEAM} spelare.`;
    const loose = players.filter((p) => !p.team).length;
    return loose ? `${loose} spelare saknar lag.` : null;
  }

  function renderWaiting(locked) {
    const active = net.players.filter((p) => p.connected !== false);
    const done = active.filter((p) => locked.includes(p.id)).length;
    // Namnbrickor för små grupper, annars bara en räknare
    hud.info(active.length > 12
      ? `<div class="waiting-count"><b>${done} av ${active.length}</b> har gissat</div>`
      : `<div class="waiting">${active.map((p) => `
      <span class="${locked.includes(p.id) ? 'locked' : ''}">${dot(p.color)}${esc(p.name)}${locked.includes(p.id) ? ' ✓' : ''}</span>`).join('')}</div>`);
  }

  // Egen poäng, eller lagets i lagläget
  function myScore() {
    const me = net.players.find((p) => p.id === net.myId);
    const team = me && net.teams.find((t) => t.id === me.team);
    return fmtPts(+(team || me || { total: 0 }).total);
  }

  function onRound(msg) {
    net.players = msg.players;
    net.teams = msg.teams;
    // Kort nätglapp mitt i rundan: behåll nålen som redan är satt
    if (net.inRound && net.round === msg.r) { renderWaiting(msg.locked || []); return; }
    stopGame();
    game = onlineGame('Lämna spelet?');
    net.inRound = true;
    net.round = msg.r;
    net.locked = false;
    const me = msg.players.find((p) => p.id === net.myId);
    const team = me && msg.teams.find((t) => t.id === me.team);
    setRegion(regionOf(msg.set));
    show(null);
    hud.show(true);
    hud.bottom(true);
    hud.set({ label: team ? `${team.name}: var ligger` : 'Var ligger', town: msg.town, round: `${msg.r + 1}/${msg.total}`, score: myScore() });
    renderWaiting(msg.locked || []);
    hud.action('Klicka på kartan', false, lockOnline);
    fitRegion();
    const pin = pinPlacer(me ? me.color : COLORS[0], () => { if (!net.locked) hud.action('Lås gissning', true); });
    net.getPin = pin.get;
    if ((msg.locked || []).includes(net.myId)) {
      net.locked = true;
      onMapClick = null;
      hud.action('Väntar på de andra…', false);
    }
    hud.startTimer(msg.ms, () => {
      if (!net || net.locked) return;
      if (pin.get()) lockOnline(); else {
        net.locked = true;
        onMapClick = null;
        hud.action('Tiden är ute!', false);
      }
    });
  }

  function lockOnline() {
    if (!net || net.locked) return;
    const ll = net.getPin();
    if (!ll) return;
    net.locked = true;
    onMapClick = null;
    hud.action('Väntar på de andra…', false);
    const guess = { t: 'guess', r: net.round, lat: ll.lat, lon: ll.lng };
    if (net.role === 'host') hostGuess('host', guess); else publish(net.t.host, { ...guess, id: net.myId });
  }

  function onReveal(msg) {
    if (!game) game = onlineGame('Lämna spelet?');
    net.inRound = false;
    hud.stopTimer();
    onMapClick = null;
    setRegion(regionOf(msg.set));
    show(null);
    hud.show(true);
    const me = msg.rows.find((r) => r.id === net.myId);
    const team = msg.teamRows && me && msg.teamRows.find((r) => r.id === me.team);
    hud.set({ label: 'Rätt svar', town: msg.town.n, round: `${msg.r + 1}/${msg.total}`, score: fmtPts(+(team || me || { total: 0 }).total) });
    if (msg.teamRows) {
      const best = msg.rows[0];
      hud.info(roundTable(msg.teamRows, team && team.id) + `<div class="hint">${[
        best && best.d != null && `Närmast: ${esc(best.name)}, ${fmtKm(+best.d)}`,
        me && (me.d == null ? 'Du gissade inte' : `Du: ${fmtKm(+me.d)}, +${+me.pts} p`),
      ].filter(Boolean).join(' · ')}</div>`);
    } else hud.info(roundTable(msg.rows, net.myId));
    if (net.role === 'host') hud.action(msg.last ? 'Se resultat' : 'Nästa runda', true, msg.last ? hostFinal : hostNextRound);
    else hud.action(msg.last ? 'Väntar på slutresultatet…' : 'Väntar på värden…', false, null);
    drawReveal(msg.town, msg.rows, net.myId);
  }

  function onFinal(msg) {
    net.inRound = false;
    const me = msg.players.find((p) => p.id === net.myId);
    const players = standings(msg.players, net.myId);
    const rows = msg.settings.teams ? standings(msg.teams, me && me.team) : players;
    game = onlineGame(null);
    setRegion(regionOf(msg.settings.set));
    showResults({
      title: winnerTitle(rows),
      sub: settingsText(msg.settings) + (net.role === 'host' ? '' : ' · Värden kan starta en ny omgång.'),
      rows,
      extra: msg.settings.teams ? players : null,
      again: net.role === 'host' ? hostBackToLobby : null,
    });
  }

  // ----- värd -----
  async function hostCreate(name) {
    netCleanup();
    const code = randCode();
    const self = {
      role: 'host', code, t: topics(code), myId: 'host', phase: 'lobby', clients: [], state: null,
      players: [], teams: [], squads: [], teamCount: 2, lastTeam: {}, // squads: värdens egna lag, teams: det som visas
      settings: { set: settings.set, rounds: store.get('onlineRounds', 10), time: store.get('onlineTime', 15), teams: false },
      all: [{ id: 'host', name, color: COLORS[0], total: 0, km: 0, guesses: 0, connected: true }],
    };
    net = self;
    const resetButton = () => { $('host-go').disabled = false; $('host-go').textContent = 'Skapa'; };
    $('host-error').classList.add('hidden');
    $('host-go').disabled = true;
    $('host-go').textContent = 'Skapar…';

    let failed = 0;
    const ready = new Promise((resolve) => {
      for (const url of BROKERS) {
        connectBroker(url, 'sk-host-' + randId()).then((client) => {
          if (net !== self) { client.end(true); return; }
          self.clients.push(client);
          client.subscribe(self.t.host, { qos: 1 });
          listen(client, (topic, msg) => { if (net === self && topic === self.t.host) hostOnMsg(msg); });
          client.on('connect', () => { if (net === self) client.subscribe(self.t.host, { qos: 1 }); });
          resolve(true);
        }, () => { if (++failed === BROKERS.length) resolve(false); });
      }
    });
    const ok = await ready;
    if (net !== self) return;
    if (!ok) {
      resetButton();
      $('host-error').textContent = 'Kunde inte nå spelservern. Kolla internet och försök igen.';
      $('host-error').classList.remove('hidden');
      net = null;
      return;
    }
    self.pinger = setInterval(() => {
      if (net !== self) return;
      publish(self.t.all, { t: 'ping' });
      const now = Date.now();
      for (const p of self.all) {
        if (p.id !== 'host' && p.connected && now - p.seen > GUEST_TIMEOUT_MS) hostDrop(p.id);
      }
    }, PING_MS);
    resetButton();
    hostBroadcastLobby();
  }

  // I lagläget har alla i laget samma färg
  const publicPlayers = () => net.all.map(({ id, name, color, team, total, km, guesses, connected }) => {
    const t = net.settings.teams && net.squads.find((x) => x.id === team);
    return { id, name, color: t ? t.color : color, team: t ? team : null, total, km: +km.toFixed(1), guesses, connected };
  });
  const publicTeams = () => (net.settings.teams ? net.squads : []);

  // Det senaste läget sparas så att den som återansluter direkt hamnar rätt.
  function hostBroadcast(msg) {
    net.state = msg;
    publish(net.t.all, msg);
  }
  const lobbyState = () => ({ t: 'lobby', players: publicPlayers(), teams: publicTeams(), settings: net.settings });
  function hostCurrentState() {
    if (net.phase === 'lobby') return lobbyState();
    if (net.phase === 'round') {
      return { ...net.state, ms: Math.max(0, net.roundEnds - Date.now()), locked: Object.keys(net.guesses), players: publicPlayers() };
    }
    return net.state;
  }
  // Med upp till 100 spelare samlas ändringar ihop, i stället för att allt skickas till alla varje gång
  function hostBroadcastLobby() {
    renderLobby(lobbyState());
    const self = net;
    if (!self.lobbyTimer) {
      self.lobbyTimer = setTimeout(() => {
        self.lobbyTimer = null;
        if (net === self && self.phase === 'lobby') publish(self.t.all, lobbyState());
      }, 250);
    }
  }

  // ----- lag (värden) -----
  function hostNewTeam(name) {
    const used = new Set(net.squads.map((t) => t.color));
    let color;
    for (let i = 0; !color; i++) if (!used.has(colorFor(i))) color = colorFor(i);
    const team = { id: randId(), name, color, total: 0, km: 0, guesses: 0 };
    net.squads.push(team);
    return team;
  }
  function pruneTeams() {
    net.squads = net.squads.filter((t) => net.all.some((p) => p.team === t.id));
  }
  function hostTeamMsg(id, msg) {
    const p = net.all.find((x) => x.id === id);
    if (!p || net.phase !== 'lobby' || !net.settings.teams) return;
    if (msg.t === 'newteam') {
      const name = cleanName(String(msg.name || ''));
      if (!name) return;
      // Finns laget redan går man med i det
      const same = net.squads.find((t) => t.name.toLowerCase() === name.toLowerCase());
      p.team = (same || hostNewTeam(name)).id;
    } else {
      p.team = net.squads.some((t) => t.id === msg.team) ? msg.team : null;
    }
    pruneTeams();
    hostBroadcastLobby();
  }
  function hostShuffleTeams() {
    net.squads = [];
    const teams = Array.from({ length: net.teamCount }, (_, i) => hostNewTeam(`Lag ${i + 1}`));
    shuffle(net.all).forEach((p, i) => { p.team = teams[i % teams.length].id; });
    hostBroadcastLobby();
  }
  function hostFillTeams() {
    const size = (t) => net.all.filter((p) => p.team === t.id).length;
    for (const p of shuffle(net.all.filter((x) => !x.team))) {
      p.team = net.squads.reduce((a, b) => (size(b) < size(a) ? b : a)).id;
    }
    hostBroadcastLobby();
  }

  function hostOnMsg(msg) {
    const id = typeof msg.id === 'string' ? msg.id.slice(0, 20) : null;
    if (!id || id === 'host') return;
    const p = net.all.find((x) => x.id === id);
    if (p) p.seen = Date.now();
    if (msg.t === 'join') {
      if (p) {
        // Känd spelare som tappade anslutningen (t.ex. låst mobil) – släpp in igen
        publish(net.t.guest(id), { t: 'welcome', id, state: hostCurrentState() });
        if (!p.connected) {
          p.connected = true;
          toast(`${p.name} är tillbaka`);
          if (net.phase === 'round') hostProgress();
        }
        return;
      }
      const reject = (reason) => publish(net.t.guest(id), { t: 'reject', reason });
      if (net.phase !== 'lobby') return reject('Spelet har redan börjat. Vänta tills omgången är slut.');
      if (net.all.length >= MAX_PLAYERS) return reject(`Rummet är fullt (max ${MAX_PLAYERS} spelare).`);
      let name = cleanName(String(msg.name || '')) || 'Spelare';
      const base = name;
      for (let n = 2; net.all.some((x) => x.name.toLowerCase() === name.toLowerCase()); n++) name = `${base.slice(0, 13)} ${n}`;
      const used = new Set(net.all.map((x) => x.color));
      let color;
      for (let i = 0; !color; i++) if (!used.has(colorFor(i))) color = colorFor(i);
      // Den som tappade nätet i lobbyn hamnar i sitt gamla lag igen
      const team = net.squads.some((t) => t.id === net.lastTeam[id]) ? net.lastTeam[id] : null;
      net.all.push({ id, name, color, team, total: 0, km: 0, guesses: 0, connected: true, seen: Date.now() });
      hostBroadcastLobby();
      publish(net.t.guest(id), { t: 'welcome', id, state: hostCurrentState() });
      if (net.all.length <= 12) toast(`${name} gick med`);
    } else if (!p) {
      publish(net.t.guest(id), { t: 'rejoin' });
    } else if (msg.t === 'ping') {
      if (!p.connected) publish(net.t.guest(id), { t: 'rejoin' });
    } else if (msg.t === 'guess') {
      hostGuess(id, msg);
    } else if (msg.t === 'team' || msg.t === 'newteam') {
      hostTeamMsg(id, msg);
    } else if (msg.t === 'leave') {
      hostDrop(id);
    }
  }

  function hostDrop(id) {
    const p = net.all.find((x) => x.id === id);
    if (!p || !p.connected) return;
    toast(`${p.name} tappade anslutningen`);
    if (net.phase === 'lobby') {
      net.lastTeam[id] = p.team;
      net.all = net.all.filter((x) => x.id !== id);
      pruneTeams();
      hostBroadcastLobby();
    } else {
      p.connected = false;
      if (net.phase === 'round') hostProgress();
    }
  }

  const resetTotals = () => { for (const x of [...net.all, ...net.squads]) Object.assign(x, { total: 0, km: 0, guesses: 0 }); };

  function hostStart() {
    if (startProblem(publicPlayers(), publicTeams(), net.settings)) return;
    net.towns = shuffle(townsFor(net.settings.set)).slice(0, net.settings.rounds);
    resetTotals();
    net.r = -1;
    hostNextRound();
  }

  function hostNextRound() {
    net.r++;
    if (net.r >= net.towns.length) return hostFinal();
    net.phase = 'round';
    net.guesses = {};
    const ms = net.settings.time * 1000;
    net.roundEnds = Date.now() + ms;
    const msg = { t: 'round', r: net.r, total: net.towns.length, town: net.towns[net.r].n, ms, set: net.settings.set, players: publicPlayers(), teams: publicTeams() };
    hostBroadcast(msg);
    onRound(msg);
    clearTimeout(net.roundTimer);
    net.roundTimer = setTimeout(hostEndRound, ms + 1500);
  }

  function hostGuess(id, msg) {
    if (net.phase !== 'round' || msg.r !== net.r || net.guesses[id]) return;
    const lat = +msg.lat, lon = +msg.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    net.guesses[id] = { lat, lon };
    hostProgress();
  }

  function hostProgress() {
    net.players = publicPlayers();
    renderWaiting(Object.keys(net.guesses));
    if (net.all.every((p) => !p.connected || net.guesses[p.id])) { hostEndRound(); return; }
    const self = net;
    if (self.progressTimer) return;
    self.progressTimer = setTimeout(() => {
      self.progressTimer = null;
      if (net !== self || self.phase !== 'round') return;
      publish(self.t.all, { t: 'progress', r: self.r, locked: Object.keys(self.guesses), gone: self.all.filter((p) => !p.connected).map((p) => p.id) });
    }, 500);
  }

  // Lagets poäng är snittet av medlemmarnas, så att stora och små lag har samma chans.
  // Den som inte gissar drar ner snittet, men den som tappat nätet räknas inte.
  function hostScoreTeams(rows) {
    return net.squads.map((t) => {
      const members = rows.filter((r) => r.team === t.id);
      const guessed = members.filter((r) => r.d != null);
      const pts = members.length ? Math.round(members.reduce((sum, r) => sum + r.pts, 0) / members.length) : 0;
      const d = guessed.length ? guessed.reduce((sum, r) => sum + r.d, 0) / guessed.length : null;
      t.total += pts;
      if (d != null) { t.km += d; t.guesses++; }
      return { id: t.id, name: t.name, color: t.color, members: members.length, d, pts, total: t.total };
    }).sort((a, b) => b.pts - a.pts || (a.d ?? Infinity) - (b.d ?? Infinity));
  }

  function hostEndRound() {
    if (net.phase !== 'round') return;
    clearTimeout(net.roundTimer);
    net.phase = 'reveal';
    const t = net.towns[net.r];
    const look = Object.fromEntries(publicPlayers().map(({ id, name, color, team }) => [id, { id, name, color, team }]));
    const rows = net.all.filter((p) => p.connected || net.guesses[p.id]).map((p) => {
      const g = net.guesses[p.id];
      let d = null, pts = 0;
      if (g) {
        d = distanceKm(g.lat, g.lon, t.lat, t.lon);
        pts = pointsFor(d, net.settings.set);
        p.total += pts; p.km += d; p.guesses++;
      }
      return { ...look[p.id], lat: g ? +g.lat.toFixed(4) : null, lon: g ? +g.lon.toFixed(4) : null, d: g ? +d.toFixed(3) : null, pts, total: p.total };
    }).sort((a, b) => (a.d ?? Infinity) - (b.d ?? Infinity));
    const msg = { set: net.settings.set, teamRows: net.settings.teams ? hostScoreTeams(rows) : null, t: 'reveal', r: net.r, total: net.towns.length, town: { n: t.n, lat: t.lat, lon: t.lon }, rows, last: net.r === net.towns.length - 1 };
    hostBroadcast(msg);
    onReveal(msg);
  }

  function hostFinal() {
    net.phase = 'final';
    const msg = { t: 'final', players: publicPlayers(), teams: publicTeams(), settings: net.settings };
    hostBroadcast(msg);
    onFinal(msg);
  }

  function hostBackToLobby() {
    net.phase = 'lobby';
    net.all = net.all.filter((p) => p.connected);
    pruneTeams();
    resetTotals();
    hostBroadcastLobby();
  }

  // ----- gäst -----
  async function joinRoom(code, name) {
    netCleanup();
    const id = randId();
    const self = { role: 'guest', code, name, t: topics(code), myId: null, clients: [], players: [], teams: [], lastHost: Date.now() };
    net = self;
    const fail = (text) => {
      if (net !== self) return;
      netCleanup();
      $('join-go').disabled = false;
      $('join-go').textContent = 'Gå med';
      $('join-error').textContent = text;
      $('join-error').classList.remove('hidden');
      hud.show(false);
      stopGame();
      show('screen-join');
    };
    $('join-error').classList.add('hidden');
    $('join-go').disabled = true;
    $('join-go').textContent = 'Ansluter…';

    // Prova alla servrar samtidigt; den första där värden svarar används.
    let reached = 0, settled = 0, finished = false;
    const pending = [];
    const result = await new Promise((resolve) => {
      const done = (r) => { finished = true; clearTimeout(timer); resolve(r); };
      let timer = setTimeout(() => done(null), 14000);
      // När alla servrar har svarat räcker det att vänta lite till på värden
      const allSettled = () => {
        if (++settled < BROKERS.length || finished) return;
        if (reached === 0) return done(null);
        clearTimeout(timer);
        timer = setTimeout(() => done(null), 5000);
      };
      for (const url of BROKERS) {
        connectBroker(url, 'sk-' + id + '-' + randId()).then((client) => {
          if (finished || net !== self) { client.end(true); allSettled(); return; }
          pending.push(client);
          reached++;
          listen(client, (topic, msg) => {
            if (topic === self.t.guest(id) && (msg.t === 'welcome' || msg.t === 'reject')) done({ client, answer: msg });
          });
          client.subscribe([self.t.guest(id), self.t.all], { qos: 1 }, () => {
            client.publish(self.t.host, JSON.stringify({ t: 'join', id, name }), { qos: 1 });
          });
          allSettled();
        }, allSettled);
      }
    });
    for (const c of pending) if (!result || c !== result.client) c.end(true);
    if (net !== self) { if (result) result.client.end(true); return; }
    if (!result) {
      return fail(reached
        ? `Hittade inget rum med koden ${code}. Kolla att koden stämmer och att värden har rummet öppet.`
        : 'Kunde inte nå spelservern. Kolla internet (testa att byta mellan wifi och mobildata) och försök igen.');
    }
    const { client, answer } = result;
    if (answer.t === 'reject') { client.end(true); return fail(answer.reason); }
    // Insläppt!
    self.clients = [client];
    self.myId = id;
    self.lastHost = Date.now();
    $('join-go').disabled = false;
    $('join-go').textContent = 'Gå med';
    client.removeAllListeners('message');
    listen(client, (topic, msg) => { if (net === self) guestOnMsg(msg); });
    client.on('connect', () => {
      // Återansluten efter t.ex. låst skärm – säg till värden att vi är tillbaka
      if (net !== self) return;
      self.lastHost = Date.now();
      client.subscribe([self.t.guest(id), self.t.all], { qos: 1 });
      publish(self.t.host, { t: 'join', id, name });
    });
    self.pinger = setInterval(() => {
      if (net !== self || !client.connected) return;
      publish(self.t.host, { t: 'ping', id });
      if (Date.now() - self.lastHost > HOST_TIMEOUT_MS) {
        netCleanup();
        toast('Tappade kontakten med värden.', 4000);
        goHome();
      }
    }, PING_MS);
    applyState(answer.state);
  }

  function applyState(st) {
    if (!st) return;
    if (st.t === 'lobby') renderLobby(st);
    else if (st.t === 'round') onRound(st);
    else if (st.t === 'reveal') onReveal(st);
    else if (st.t === 'final') onFinal(st);
  }

  function guestOnMsg(msg) {
    net.lastHost = Date.now();
    switch (msg.t) {
      case 'welcome':
        applyState(msg.state);
        break;
      case 'rejoin':
        publish(net.t.host, { t: 'join', id: net.myId, name: net.name });
        break;
      case 'bye':
        netCleanup();
        toast('Värden stängde rummet.', 4000);
        goHome();
        break;
      case 'lobby':
      case 'round':
      case 'reveal':
      case 'final':
        applyState(msg);
        break;
      case 'progress':
        if (!net.inRound || msg.r !== net.round) break;
        for (const p of net.players) p.connected = !msg.gone.includes(p.id);
        renderWaiting(msg.locked);
        break;
    }
  }

  // ---------- menyer ----------
  function setSeg(id, value) {
    document.querySelectorAll(`#${id} button`).forEach((b) => b.classList.toggle('on', b.dataset.v === value));
  }
  function bindSeg(id, onPick) {
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      setSeg(id, b.dataset.v);
      onPick(b.dataset.v);
    });
  }
  function fillSetSeg(id, set) {
    setHtml(id, REGIONS[regionOf(set)].sets.map((k) => `<button data-v="${k}">${SETS[k].short}</button>`).join(''));
    setSeg(id, set);
  }
  // Varje region minns vilken nivå man valde senast
  function setForRegion(name) {
    const saved = store.get('set.' + name, null);
    return REGIONS[name].sets.includes(saved) ? saved : REGIONS[name].sets[0];
  }
  function chooseSet(set) {
    settings.set = set;
    store.set('set', set);
    store.set('set.' + regionOf(set), set);
    const sverige = regionOf(set) === 'sverige';
    setSeg('region-seg', regionOf(set));
    fillSetSeg('set-seg', set);
    $('set-hint').textContent = `${townsFor(set).length} orter – ${SETS[set].hint}`;
    $('brand-sub').textContent = `Hörru, har du koll på ${sverige ? 'Sverige' : 'Skåne'}?`;
    $('brand-flag').classList.toggle('sverige', sverige);
    setRegion(regionOf(set));
    fitRegion();
  }
  bindSeg('region-seg', (v) => chooseSet(setForRegion(v)));
  bindSeg('set-seg', chooseSet);
  setSeg('local-rounds-seg', String(settings.localRounds));
  bindSeg('local-rounds-seg', (v) => { settings.localRounds = +v; store.set('localRounds', +v); });
  bindSeg('lobby-region-seg', (v) => { if (net && net.role === 'host') { net.settings.set = setForRegion(v); hostBroadcastLobby(); } });
  bindSeg('lobby-set-seg', (v) => { if (net && net.role === 'host') { net.settings.set = v; store.set('set.' + regionOf(v), v); hostBroadcastLobby(); } });
  bindSeg('lobby-teams-seg', (v) => { if (net && net.role === 'host') { net.settings.teams = v === 'lag'; hostBroadcastLobby(); } });
  bindSeg('lobby-rounds-seg', (v) => { if (net && net.role === 'host') { net.settings.rounds = +v; store.set('onlineRounds', +v); hostBroadcastLobby(); } });
  bindSeg('lobby-time-seg', (v) => { if (net && net.role === 'host') { net.settings.time = +v; store.set('onlineTime', +v); hostBroadcastLobby(); } });

  $('opt-tiles').checked = settings.tiles;
  $('opt-tiles').addEventListener('change', (e) => { settings.tiles = e.target.checked; store.set('bakgrund', settings.tiles); applyTiles(); });

  $('go-find').addEventListener('click', startFind);
  $('go-guess').addEventListener('click', startGuess);
  $('go-local').addEventListener('click', () => { renderLocalSetup(); show('screen-local'); });
  $('go-host').addEventListener('click', () => {
    $('host-name').value = store.get('name', '');
    $('host-error').classList.add('hidden');
    show('screen-hostname');
    $('host-name').focus();
  });
  $('go-join').addEventListener('click', () => openJoin(''));
  document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => { netCleanup(); goHome(); }));

  function openJoin(code) {
    $('join-code').value = code;
    $('join-name').value = store.get('name', '');
    $('join-error').classList.add('hidden');
    show('screen-join');
    (code ? $('join-name') : $('join-code')).focus();
  }

  function submitHost() {
    const name = cleanName($('host-name').value);
    if (!name) { $('host-name').focus(); return; }
    store.set('name', name);
    hostCreate(name);
  }
  function submitJoin() {
    const code = $('join-code').value.trim().toUpperCase();
    const name = cleanName($('join-name').value);
    if (!/^[A-Z]{4}$/.test(code)) {
      $('join-error').textContent = 'Koden är fyra bokstäver.';
      $('join-error').classList.remove('hidden');
      $('join-code').focus();
      return;
    }
    if (!name) { $('join-name').focus(); return; }
    store.set('name', name);
    joinRoom(code, name);
  }
  $('host-go').addEventListener('click', submitHost);
  $('host-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitHost(); });
  $('join-go').addEventListener('click', submitJoin);
  $('join-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitJoin(); });
  $('join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('join-name').focus(); });
  $('join-code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); });

  // Lag i lobbyn: gäster ber värden, värden ändrar direkt
  function teamRequest(msg) {
    if (!net) return;
    if (net.role === 'host') hostTeamMsg('host', msg); else publish(net.t.host, { ...msg, id: net.myId });
  }
  $('lobby-teams').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-team]');
    if (b) teamRequest({ t: 'team', team: b.dataset.team || null });
  });
  function submitTeam() {
    const name = cleanName($('team-name').value);
    if (!name) { $('team-name').focus(); return; }
    $('team-name').value = '';
    teamRequest({ t: 'newteam', name });
  }
  $('team-add').addEventListener('click', submitTeam);
  $('team-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitTeam(); });
  $('team-fewer').addEventListener('click', () => { if (net) { net.teamCount--; renderTeamCount(); } });
  $('team-more').addEventListener('click', () => { if (net) { net.teamCount++; renderTeamCount(); } });
  $('team-shuffle').addEventListener('click', () => { if (net && net.role === 'host') hostShuffleTeams(); });
  $('team-fill').addEventListener('click', () => { if (net && net.role === 'host') hostFillTeams(); });

  $('lobby-start').addEventListener('click', () => { if (net && net.role === 'host') hostStart(); });
  $('lobby-leave').addEventListener('click', () => { netCleanup(); goHome(); });
  $('lobby-share').addEventListener('click', async () => {
    if (!net) return;
    const url = new URL(location.href);
    url.search = '';
    url.searchParams.set('rum', net.code);
    for (const k of ['mqtt']) {
      const v = new URLSearchParams(location.search).get(k);
      if (v) url.searchParams.set(k, v);
    }
    const text = `Kör Skånekoll med mig! Rumskod: ${net.code}`;
    try {
      if (navigator.share) { await navigator.share({ title: 'Skånekoll', text, url: url.toString() }); return; }
    } catch { /* avbruten delning */ }
    try {
      await navigator.clipboard.writeText(url.toString());
      toast('Länken är kopierad!');
    } catch {
      prompt('Kopiera länken:', url.toString());
    }
  });

  chooseSet(settings.set);

  // Starta: öppna "gå med" direkt om länken har en rumskod
  const roomParam = (new URLSearchParams(location.search).get('rum') || '').toUpperCase();
  if (/^[A-Z]{4}$/.test(roomParam)) openJoin(roomParam); else show('screen-home');
})();
