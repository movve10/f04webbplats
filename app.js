(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const COLORS = ['#c8102e', '#1f6feb', '#1f9d55', '#e8710a', '#8250df', '#0aa2b5', '#d63384', '#7a6400', '#3d3d3d', '#b35900'];
  const MAX_PLAYERS = 100;
  const MIN_TEAM = 2;
  const MAX_NAME = 24;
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
    'va-kanda': { region: 'varlden', label: 'Kända städer i världen', short: 'Kända städer', filter: (t) => t.known, hint: 'från New York till Sydney. Bra start!' },
    'va-huvud': { region: 'varlden', label: 'Världens huvudstäder', short: 'Huvudstäder', filter: (t) => t.cap, hint: 'huvudstäderna i världens länder.' },
    'va-alla': { region: 'varlden', label: 'Hela världen', short: 'Allihop', filter: () => true, hint: 'huvudstäder och kända städer. Svårt!' },
  };
  // scale: hur snabbt poängen sjunker med avståndet (km)
  // detail: vid den zoomen är bakgrundskartan noggrannare än våra egna gränser, som då göms
  const REGIONS = {
    skane: {
      name: 'Skåne', towns: TOWNS, sets: ['kommun', 'stor', 'alla'], scale: 18,
      bounds: L.latLngBounds([55.32, 12.42], [56.57, 14.62]), maxBounds: L.latLngBounds([53.9, 11.1], [57.32, 15.94]), minZoom: 7, revealZoom: 9, detail: 12,
    },
    sverige: {
      name: 'Sverige', towns: TOWNS_SE, sets: ['se-stora', 'se-fler', 'se-alla'], scale: 150,
      bounds: L.latLngBounds([55.25, 10.9], [69.1, 24.2]), maxBounds: L.latLngBounds([28, -44], [80, 74]), minZoom: 3, revealZoom: 7, detail: 10,
    },
    europa: {
      name: 'Europa', scale: 500,
      bounds: L.latLngBounds([35.5, -11], [70.5, 40]), minZoom: 0, revealZoom: 7, detail: 7,
    },
    varlden: {
      name: 'Världen', towns: TOWNS_VARLDEN, sets: ['va-kanda', 'va-huvud', 'va-alla'], scale: 1500,
      bounds: L.latLngBounds([-55, -125], [71, 155]), minZoom: 0, revealZoom: 6, detail: 7,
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
  const pointsFor = (km, area) => Math.round(1000 * Math.exp(-km / REGIONS[area].scale));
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
  function cleanName(s) { return s.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME); }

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
    minZoom: 0,
    maxZoom: 17,
    doubleClickZoom: false,
    maxBoundsViscosity: 0.8,
  });
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('Kartdata: Natural Earth · Orter: GeoNames');

  // Länder och namn ligger under spelets prickar och streck
  map.createPane('land').style.zIndex = 300;
  map.createPane('names').style.zIndex = 350;
  map.getPane('names').style.pointerEvents = 'none';
  const landStyle = { interactive: false, pane: 'land' };

  // Ländernas kanter är sparade var för sig, så att en gräns mellan två länder bara finns en gång
  const edges = VARLDEN.kanter.map((a) => {
    const pts = [];
    for (let i = 0, x = 0, y = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; pts.push([y / 100, x / 100]); }
    return pts;
  });
  function ringPoints(ids) {
    const out = [];
    for (const id of ids) {
      const e = id >= 0 ? edges[id] : edges[~id].slice().reverse();
      for (let i = out.length ? 1 : 0; i < e.length; i++) {
        let lng = e[i][1];
        // Följ kusten förbi datumgränsen i stället för att hoppa tvärs över kartan
        const prev = out.length ? out[out.length - 1][1] : lng;
        lng += Math.round((prev - lng) / 360) * 360;
        out.push([e[i][0], lng]);
      }
    }
    return out;
  }
  const shiftLng = (poly, d) => poly.map((ring) => ring.map(([lat, lng]) => [lat, lng + d]));
  function countryLayer([code, , , , , color, polys]) {
    const shapes = polys.map((p) => p.map(ringPoints));
    // Det som sticker ut förbi kartans kant ritas även på andra sidan
    for (const p of shapes.slice()) {
      const lngs = p[0].map((q) => q[1]);
      if (Math.max(...lngs) > 180) shapes.push(shiftLng(p, -360));
      if (Math.min(...lngs) < -180) shapes.push(shiftLng(p, 360));
    }
    return L.polygon(shapes, { ...landStyle, smoothFactor: 0.7, code, tint: LAND_COLORS[color] });
  }
  const LAND_COLORS = ['#f7e7bf', '#d9e6bd', '#f6d5c0', '#e3d6ea', '#f3dfd9', '#cfe3d3', '#ebe0c4'];
  const countries = VARLDEN.lander.map(countryLayer);
  const stateLines = L.polyline(VARLDEN.delstatsgranser.map((id) => edges[id]), { ...landStyle, smoothFactor: 0.7, weight: 0.8, color: '#a3967c', dashArray: '3 3' });

  const mapLayers = {
    skane: {
      others: L.geoJSON([GEO.sweden, GEO.denmark], landStyle),
      focus: L.geoJSON(GEO.skane, landStyle),
    },
    sverige: {
      others: L.featureGroup(countries.filter((c) => c.options.code !== 'SE')),
      focus: L.geoJSON(GEO.sverige, landStyle),
    },
    varlden: { others: L.featureGroup([stateLines]), focus: L.featureGroup(countries) },
  };
  mapLayers.europa = mapLayers.varlden;
  // Bakgrundskartan kan inte visas så här utzoomad, då räcker våra egna länder
  const WORLD_TILE_ZOOM = 5;
  const isWorld = () => region === 'varlden' || region === 'europa';
  let region = null;

  // Namn på länder och delstater. Visas när de får plats, störst först.
  const NAMES = [
    ...VARLDEN.lander.filter((c) => c[1]).map(([code, name, lat, lng, size]) => ({ code, name, lat, lng, size })),
    ...VARLDEN.delstater.map(([name, lat, lng, size]) => ({ name, lat, lng, size, state: true })),
  ].sort((a, b) => !!a.state - !!b.state || b.size - a.size);
  const measure = document.createElement('canvas').getContext('2d');
  const nameLayer = L.layerGroup().addTo(map);
  function drawNames() {
    const zoom = map.getZoom();
    // På en riktigt utzoomad mobil finns det bara plats för de allra största
    const wanted = region !== 'skane' && !(labels && settingsTilesVisible());
    const boxes = [];
    const keep = new Set();
    if (wanted) {
      const scale = 256 * 2 ** zoom;
      for (const c of NAMES) {
        if ((region === 'sverige' && (c.code === 'SE' || c.state)) || (c.state && zoom < 3)) continue;
        const px = c.size * scale; // ungefärlig bredd på landet i pixlar
        const font = c.state ? 10 : Math.round(Math.max(zoom < 2 ? 9 : 10, Math.min(16, 8 + px / 45)));
        if (px < font * 1.3) continue;
        measure.font = `600 ${font}px system-ui, sans-serif`;
        const w = measure.measureText(c.name).width + 4, h = font + 3;
        if (px * (c.state ? 1.5 : 2.1) < w) continue;
        const { x, y } = map.project([c.lat, c.lng], zoom);
        const box = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
        if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
        boxes.push(box);
        keep.add(c);
        if (!c.marker) {
          c.marker = L.marker([c.lat, c.lng], {
            pane: 'names', interactive: false, keyboard: false,
            icon: L.divIcon({ className: 'land-name' + (c.state ? ' state' : ''), html: `<span>${esc(c.name)}</span>`, iconSize: [0, 0] }),
          });
        }
        c.marker.addTo(nameLayer);
        c.marker.getElement().style.fontSize = font + 'px';
      }
    }
    for (const c of NAMES) if (c.marker && !keep.has(c)) nameLayer.removeLayer(c.marker);
  }
  const gameLayer = L.layerGroup().addTo(map);

  // Bakgrundskarta med vägar: OpenFreeMap (gratis vektorkarta utan API-nyckel) där alla
  // ortnamn och etiketter göms så att man inte kan fuska. Den enkla kartan visas tills den har laddat.
  // Går den inte att ladda (eller saknas WebGL) används Esris grå karta utan namn i stället.
  const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  let baseLayer = null;
  let baseLoading = null;
  let baseReady = false;
  let labels = false; // ortnamn på kartan, bara när man gör egna frågor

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
    for (const l of style.layers) if (l.type === 'symbol') l.layout = { ...l.layout, visibility: 'none' };
    return L.maplibreGL({ style, attributionControl: { customAttribution: '<a href="https://openfreemap.org">OpenFreeMap</a> ' + OSM_ATTR } });
  }
  function rasterBase() {
    return L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Bakgrund © Esri',
      maxNativeZoom: 16,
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

  const tilesWanted = () => (settings.tiles || labels) && baseReady;
  const settingsTilesVisible = () => tilesWanted() && (!isWorld() || map.getZoom() >= WORLD_TILE_ZOOM);
  function styleMap() {
    const { others, focus } = mapLayers[region];
    const world = isWorld();
    const zoom = map.getZoom();
    const tiles = settingsTilesVisible();
    const detail = tiles && (labels ? zoom >= 8 : zoom >= REGIONS[region].detail);
    if (baseLayer && map.hasLayer(baseLayer)) baseLayer.getContainer().style.visibility = world && !tiles ? 'hidden' : '';
    drawNames();
    if (world) {
      const fillOpacity = detail || (tiles && labels) ? 0 : tiles ? 0.45 : 1;
      for (const c of countries) c.setStyle({ color: '#8d8067', weight: zoom < 2 ? 0.6 : 1, opacity: detail ? 0 : 1, fillColor: c.options.tint, fillOpacity });
      stateLines.setStyle({ opacity: detail || zoom < 2.5 ? 0 : 1 });
      stateLines.bringToFront();
      return;
    }
    others.setStyle({ color: '#b9b09c', weight: 1, opacity: detail ? 0 : 1, fillColor: '#e2ddd0', fillOpacity: detail || labels ? 0 : tiles ? 0.55 : 1 });
    focus.setStyle(tiles
      ? { color: '#c8102e', weight: region === 'skane' ? 2 : 1.2, opacity: detail ? 0 : 1, fillOpacity: 0 }
      : { color: '#8f8571', weight: region === 'skane' ? 1.5 : 1, opacity: 1, fillColor: '#f6f1e4', fillOpacity: 1 });
  }
  // Visar ortnamn på bakgrundskartan medan man placerar egna frågor
  let labelLayer = null;
  async function setLabels(on) {
    if (labels === on) return;
    labels = on;
    applyTiles();
    if (on) await getBaseLayer();
    if (labels !== on || !baseLayer) return;
    if (!baseLayer.getMaplibreMap) {
      labelLayer = labelLayer || L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16 });
      if (on) labelLayer.addTo(map); else map.removeLayer(labelLayer);
      return;
    }
    const gl = baseLayer.getMaplibreMap();
    if (!gl) return;
    const apply = () => {
      if (!map.hasLayer(baseLayer)) return;
      for (const l of gl.getStyle().layers) if (l.type === 'symbol') gl.setLayoutProperty(l.id, 'visibility', labels ? 'visible' : 'none');
    };
    if (gl.isStyleLoaded()) apply(); else gl.once('load', apply);
  }
  async function applyTiles() {
    if (!settings.tiles && !labels) {
      if (baseLayer) map.removeLayer(baseLayer);
      baseReady = false;
      styleMap();
      return;
    }
    const layer = await getBaseLayer();
    if ((!settings.tiles && !labels) || map.hasLayer(layer)) { styleMap(); return; }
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
    map.setMinZoom(0);
    map.fitBounds(r.bounds, { animate: false });
    map.setMinZoom(r.minZoom);
    if (r.maxBounds) map.setMaxBounds(r.maxBounds);
    mapLayers[name].others.addTo(map).bringToBack();
    mapLayers[name].focus.addTo(map);
    styleMap();
  }
  setRegion(regionOf(settings.set));
  applyTiles();

  let onMapClick = null;
  map.on('click', (e) => { if (onMapClick) onMapClick(e.latlng.wrap()); });
  map.on('zoomend', styleMap);
  // Världskartan har inga hårda stopp (då går det inte att visa svaret ovanför rutan), men man ska hitta tillbaka
  map.on('dragend', () => {
    if (!isWorld()) return;
    const c = map.getCenter();
    const lat = Math.max(-75, Math.min(80, c.lat)), lng = Math.max(-179, Math.min(179, c.lng));
    if (lat !== c.lat || lng !== c.lng) map.panTo([lat, lng]);
  });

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
  function fitPoints(latlngs, maxZoom = REGIONS[region].revealZoom) {
    map.invalidateSize();
    map.flyToBounds(L.latLngBounds(latlngs).pad(0.25), { ...mapPadding(), maxZoom, duration: 0.6 });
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
    // long: egna frågor får ta flera rader
    set({ label, town, round, score, long = false }) {
      if (town !== undefined) $('hud-town').classList.toggle('long', long);
      if (label !== undefined) $('hud-label').textContent = label;
      if (town !== undefined) $('hud-town').textContent = town;
      if (round !== undefined) $('hud-round').textContent = round;
      if (score !== undefined) $('hud-score').textContent = score;
      this.measure();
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
    renderResume();
    show('screen-home');
    setRegion(regionOf(settings.set));
    fitRegion();
  }

  $('hud-quit').addEventListener('click', () => {
    if (game && game.quitTo) { game.quitTo(); return; }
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
  function roundTable(rows, meId, best = rows.find((r) => r.d != null)) {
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

  // ---------- gemensamt: rundor ----------
  // En runda är antingen en ort eller en egen fråga: vad som frågas, var svaret är och ev. kommentar
  const QUIZ_ZOOM = 14;
  function makeRounds(set, quiz, count) {
    if (quiz) return quiz.questions.map((q) => ({ ask: q.q, n: q.place || 'Här!', lat: q.lat, lon: q.lon, note: q.note }));
    return shuffle(townsFor(set)).slice(0, count).map((t) => ({ ask: t.n, n: t.n, lat: t.lat, lon: t.lon }));
  }
  const areaFor = (set, quiz) => (quiz ? quiz.area : regionOf(set));
  const noteHtml = (note) => (note ? `<div class="note">${esc(note)}</div>` : '');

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
  function startGuess(quiz) {
    stopGame();
    const area = areaFor(settings.set, quiz);
    const towns = makeRounds(settings.set, quiz, 10);
    const rounds = towns.length;
    setRegion(area);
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
      hud.set({ label: quiz ? quiz.title : 'Var ligger', town: t.ask, long: !!quiz, round: `${g.r + 1}/${towns.length}`, score: fmtPts(g.total) });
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
      const pts = pointsFor(d, area);
      g.total += pts;
      g.km += d;
      g.rows.push({ t, d, pts });
      guessLine(ll, [t.lat, t.lon], '#1f6feb').addTo(gameLayer);
      answerMarker(t).addTo(gameLayer);
      hud.set({ score: fmtPts(g.total) });
      hud.info(`<div class="big">${fmtKm(d)} bort</div>+${pts} poäng${noteHtml(t.note)}`);
      hud.action(g.r === towns.length - 1 ? 'Se resultat' : 'Nästa', true, next);
      fitPoints([ll, [t.lat, t.lon]], quiz ? QUIZ_ZOOM : undefined);
    }
    function finish() {
      showResults({
        title: fmtPts(g.total),
        sub: `av max ${fmtPts(rounds * 1000)} · snittavstånd ${fmtKm(g.km / rounds)}`,
        rows: g.rows.map((r, i) => ({ pos: i + 1, name: r.t.n, value: fmtKm(r.d), detail: `+${r.pts} p` })),
        again: () => startGuess(quiz),
      });
    }
  }

  // ---------- Tävla: samma enhet ----------
  const local = { quiz: null, players: store.get('localPlayers', []).slice(0, MAX_PLAYERS) };

  function renderLocalSetup() {
    $('local-quiz').textContent = local.quiz ? `${local.quiz.title} · ${local.quiz.questions.length} frågor` : '';
    $('local-quiz').classList.toggle('hidden', !local.quiz);
    $('local-rounds').classList.toggle('hidden', !!local.quiz);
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
    const quiz = local.quiz;
    const area = areaFor(settings.set, quiz);
    const towns = makeRounds(settings.set, quiz, settings.localRounds);
    setRegion(area);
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
        hud.set({ label: quiz ? p.name : `${p.name}, var ligger`, town: towns[g.r].ask, long: !!quiz, round: `${g.r + 1}/${towns.length}`, score: fmtPts(p.total) });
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
        const pts = pointsFor(d, area);
        p.total += pts; p.km += d; p.guesses++;
        return { name: p.name, color: p.color, lat: ll.lat, lon: ll.lng, d, pts, total: p.total };
      }).sort((a, b) => a.d - b.d);
      hud.set({ label: 'Rätt svar', town: t.n, score: '' });
      hud.info(roundTable(rows) + noteHtml(t.note));
      drawReveal(t, rows, null, !!quiz);
      hud.action(g.r === towns.length - 1 ? 'Se resultat' : 'Nästa runda', true, nextRound);
    }
    function finish() {
      const rows = standings(players);
      showResults({ title: winnerTitle(rows), sub: quiz ? quiz.title : `${towns.length} rundor · ${SETS[settings.set].label}`, rows, again: startLocal });
    }
  }

  function drawReveal(town, rows, meId, isQuiz) {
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
    fitPoints(pts, isQuiz ? QUIZ_ZOOM : undefined);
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
  const HOST_TIMEOUT_MS = 5 * 60000; // värden ska hinna öppna sidan igen om den råkat stängas
  const HOST_QUIET_MS = 16000;
  const randCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  const randId = () => Math.random().toString(36).slice(2, 10);
  const settingsText = (s) => [
    ...(s.quiz ? [s.quiz.title, `${s.quiz.count} frågor`] : [SETS[s.set].label, `${s.rounds} rundor`]),
    s.time ? `${s.time} s per ${s.quiz ? 'fråga' : 'runda'}` : 'ingen tidsgräns',
    ...(s.teams ? ['lag'] : []),
  ].join(' · ');
  const topics = (code) => {
    const base = `skanekoll/v4/${code}`;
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
      if (n.role === 'host') { publish(n.t.all, { t: 'bye' }); forgetHost(); }
      else publish(n.t.host, { t: 'leave', id: n.myId });
    }
    if (n.unlock) n.unlock();
    const clients = n.clients;
    setTimeout(() => clients.forEach((c) => c.end(true)), 300);
    net = null;
    document.body.classList.remove('stage');
    keepAwake();
  }

  // Låt inte skärmen släckas mitt i ett spel – då tappar mobilen anslutningen
  let wakeLock = null;
  async function keepAwake() {
    try {
      if (net && document.visibilityState === 'visible') {
        const lock = await navigator.wakeLock.request('screen');
        if (wakeLock) wakeLock.release();
        wakeLock = lock;
        if (!net) keepAwake();
      } else if (!net && wakeLock) { const old = wakeLock; wakeLock = null; await old.release(); }
    } catch { /* stöds inte överallt */ }
  }
  document.addEventListener('visibilitychange', () => { if (net) keepAwake(); });
  // Rummet finns bara på värdens enhet, så varna innan sidan stängs eller laddas om
  window.addEventListener('beforeunload', (e) => { if (net && net.role === 'host') { e.preventDefault(); e.returnValue = ''; } });

  function joinUrl() {
    const url = new URL(location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('rum', net.code);
    const custom = new URLSearchParams(location.search).get('mqtt');
    if (custom) url.searchParams.set('mqtt', custom);
    return url.toString();
  }
  let qrLoading = null;
  async function renderQr() {
    const code = net.code;
    try {
      await (qrLoading = qrLoading || loadScript('vendor/qrcode.js?v=8'));
    } catch { qrLoading = null; return; }
    if (!net || net.code !== code) return;
    const qr = qrcode(0, 'M');
    qr.addData(joinUrl());
    qr.make();
    setHtml('lobby-qr', qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true }));
  }

  function onlineGame(confirmText) {
    return {
      confirmQuit: confirmText && net && net.role === 'host' ? 'Avsluta spelet för alla?' : confirmText,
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
    const leader = isHost && s.leader;
    $('lobby-code').textContent = net.code;
    $('lobby-title').textContent = s.quiz ? s.quiz.title : '';
    $('lobby-title').classList.toggle('hidden', !s.quiz);
    $('lobby-invite').classList.toggle('hidden', !isHost);
    if (isHost) renderQr();
    $('lobby-newteam').classList.toggle('hidden', leader);
    $('lobby-orter').classList.toggle('hidden', !!s.quiz);
    $('lobby-rounds').classList.toggle('hidden', !!s.quiz);
    $('lobby-count').textContent = `(${players.length}/${MAX_PLAYERS})`;
    $('lobby-teambox').classList.toggle('hidden', !s.teams);
    $('lobby-teamhost').classList.toggle('hidden', !isHost);
    setHtml('lobby-teams', !s.teams ? '' : teams.map((t) => {
      const members = players.filter((p) => p.team === t.id);
      return `<div class="team${t.id === mine ? ' mine' : ''}" style="border-left-color:${esc(t.color)}">
        <div class="team-info"><b>${esc(t.name)}</b> <span class="muted">${members.length} st${members.length < MIN_TEAM ? ` – minst ${MIN_TEAM} behövs` : ''}</span>
        <div class="team-members">${members.map((p) => esc(p.name) + (tagFor(p) ? ` (${tagFor(p)})` : '')).join(', ')}</div></div>
        ${leader ? '' : `<button class="btn small" data-team="${t.id === mine ? '' : esc(t.id)}">${t.id === mine ? 'Lämna' : 'Gå med'}</button>`}</div>`;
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
    $('lobby-status').textContent = s.teams && !mine && !leader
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
    setRegion(areaFor(s.set, s.quiz));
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
    if (players.length < (s.leader ? 1 : 2)) return 'Väntar på spelare… Dela koden eller länken!';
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
    if (net.inRound && net.round === msg.r) {
      renderWaiting(msg.locked || []);
      // Gissningen kan ha gått förlorad om värden var borta just då
      if (net.sent && net.sent.r === msg.r && !(msg.locked || []).includes(net.myId)) publish(net.t.host, { ...net.sent, id: net.myId });
      return;
    }
    net.sent = null;
    stopGame();
    game = onlineGame('Lämna spelet?');
    net.inRound = true;
    net.round = msg.r;
    net.locked = false;
    const me = msg.players.find((p) => p.id === net.myId);
    const team = me && msg.teams.find((t) => t.id === me.team);
    setRegion(msg.area);
    show(null);
    hud.show(true);
    hud.bottom(true);
    hud.set({
      label: msg.title ? (team ? `${team.name} · ${msg.title}` : msg.title) : team ? `${team.name}: var ligger` : 'Var ligger',
      town: msg.ask, long: !!msg.title, round: `${msg.r + 1}/${msg.total}`, score: net.leader ? '' : myScore(),
    });
    renderWaiting(msg.locked || []);
    if (net.leader) {
      // Spelledaren gissar inte utan bestämmer när svaret ska visas
      net.locked = true;
      leaderAction();
      fitRegion();
      if (msg.ms != null) hud.startTimer(msg.ms, () => {});
      return;
    }
    hud.action('Klicka på kartan', false, lockOnline);
    fitRegion();
    const pin = pinPlacer(me ? me.color : COLORS[0], () => { if (!net.locked) hud.action('Lås gissning', true); });
    net.getPin = pin.get;
    if ((msg.locked || []).includes(net.myId)) {
      net.locked = true;
      onMapClick = null;
      hud.action('Väntar på de andra…', false);
      if (net.role === 'host' && msg.ms == null) hud.action('Visa svaret nu', true, hostEndRound);
    }
    if (msg.ms == null) return;
    hud.startTimer(msg.ms, () => {
      if (!net || net.locked) return;
      if (pin.get()) lockOnline(); else {
        net.locked = true;
        onMapClick = null;
        hud.action('Tiden är ute!', false);
      }
    });
  }

  // Knappen hos spelledaren. Har inte alla gissat krävs ett tryck till.
  function leaderAction(sure) {
    const left = net.all.filter((p) => p.connected && !net.guesses[p.id]).length;
    const ready = !left || net.closed;
    const text = !left ? 'Alla har gissat – visa svaret' : net.closed ? 'Tiden är ute – visa svaret'
      : sure ? `Säker? ${left} har inte gissat än` : 'Visa svaret';
    net.sure = !!sure && !ready;
    hud.action(text, true, () => { if (ready || net.sure) hostEndRound(); else leaderAction(true); });
  }

  function lockOnline() {
    if (!net || net.locked) return;
    const ll = net.getPin();
    if (!ll) return;
    net.locked = true;
    onMapClick = null;
    hud.action('Väntar på de andra…', false);
    // Utan tidsgräns måste värden kunna gå vidare om någon inte svarar
    if (net.role === 'host' && !net.settings.time) hud.action('Visa svaret nu', true, hostEndRound);
    const guess = { t: 'guess', r: net.round, lat: ll.lat, lon: ll.lng };
    if (net.role === 'host') hostGuess('host', guess); else { net.sent = guess; publish(net.t.host, { ...guess, id: net.myId }); }
  }

  function onReveal(msg) {
    if (!game) game = onlineGame('Lämna spelet?');
    net.inRound = false;
    hud.stopTimer();
    onMapClick = null;
    setRegion(msg.area);
    show(null);
    hud.show(true);
    const me = msg.rows.find((r) => r.id === net.myId);
    const team = msg.teamRows && me && msg.teamRows.find((r) => r.id === me.team);
    hud.set({
      label: msg.title ? msg.ask : 'Rätt svar', town: msg.town.n, long: !!msg.title, round: `${msg.r + 1}/${msg.total}`,
      score: net.leader ? '' : fmtPts(+(team || me || { total: 0 }).total),
    });
    net.reveal = msg;
    renderRevealInfo(false);
    if (net.role === 'host') {
      // Kort paus så att ett dubbeltryck inte hoppar över svaret
      const next = msg.title ? 'Nästa fråga' : 'Nästa runda';
      hud.action(msg.last ? 'Se resultat' : next, false, msg.last ? hostFinal : hostNextRound);
      setTimeout(() => { if (net && net.reveal === msg && net.phase === 'reveal') hud.action(msg.last ? 'Se resultat' : next, true); }, 700);
    } else hud.action(msg.last ? 'Väntar på slutresultatet…' : 'Väntar på värden…', false, null);
    drawReveal(msg.town, msg.rows, net.myId, !!msg.title);
  }
  // Rundans resultat, eller ställningen totalt
  function renderRevealInfo(totals) {
    const msg = net.reveal;
    const me = msg.rows.find((r) => r.id === net.myId);
    const list = msg.teamRows || msg.rows;
    const mine = msg.teamRows ? me && me.team : net.myId;
    const sorted = totals ? list.slice().sort((a, b) => b.total - a.total) : list;
    const best = msg.rows[0];
    const hint = msg.teamRows && !totals ? [
      best && best.d != null && `Närmast: ${esc(best.name)}, ${fmtKm(+best.d)}`,
      me && (me.d == null ? 'Du gissade inte' : `Du: ${fmtKm(+me.d)}, +${+me.pts} p`),
    ].filter(Boolean).join(' · ') : '';
    hud.info((totals ? '' : noteHtml(msg.note))
      + roundTable(sorted, mine, totals ? sorted[0] : undefined)
      + (hint ? `<div class="hint">${hint}</div>` : '')
      + (msg.r > 0 ? `<button class="link" data-totals="${totals ? '' : '1'}">${totals ? 'Visa den här frågan' : 'Visa ställningen'}</button>` : ''));
  }
  $('hud-info').addEventListener('click', (e) => {
    const b = e.target.closest('[data-totals]');
    if (b && net && net.reveal) renderRevealInfo(!!b.dataset.totals);
  });

  function onFinal(msg) {
    net.inRound = false;
    const me = msg.players.find((p) => p.id === net.myId);
    const players = standings(msg.players, net.myId);
    const rows = msg.settings.teams ? standings(msg.teams, me && me.team) : players;
    game = onlineGame(null);
    setRegion(areaFor(msg.settings.set, msg.settings.quiz));
    showResults({
      title: winnerTitle(rows),
      sub: settingsText(msg.settings) + (net.role === 'host' ? '' : ' · Värden kan starta en ny omgång.'),
      rows,
      extra: msg.settings.teams ? players : null,
      again: net.role === 'host' ? hostBackToLobby : null,
    });
  }

  // ----- värd -----
  // quiz: eget quiz i stället för orter. leader: värden är spelledare och gissar inte själv.
  async function hostCreate(name, { quiz = null, leader = false } = {}) {
    netCleanup();
    const code = randCode();
    const self = {
      quiz, leader, role: 'host', code, t: topics(code), myId: 'host', phase: 'lobby', clients: [], state: null,
      players: [], teams: [], squads: [], teamCount: 2, lastTeam: {}, // squads: värdens egna lag, teams: det som visas
      settings: { set: settings.set, rounds: store.get('onlineRounds', 10), time: quiz ? store.get('quizTime', 30) : store.get('onlineTime', 15), teams: false, leader,
        quiz: quiz && { title: quiz.title, area: quiz.area, count: quiz.questions.length } },
      all: leader ? [] : [{ id: 'host', name, color: COLORS[0], total: 0, km: 0, guesses: 0, connected: true }],
    };
    const ok = await hostConnect(self, $('host-go'), 'Skapar…', $('host-error'));
    if (ok) hostBroadcastLobby();
  }

  // Ansluter värden och öppnar rummet. Används både för nya rum och för att fortsätta ett sparat.
  async function hostConnect(self, button, busyText, errorEl) {
    const buttonText = button.textContent;
    const resetButton = () => { button.disabled = false; button.textContent = buttonText; };
    const fail = (text) => {
      if (self.unlock) self.unlock();
      if (net === self) net = null;
      resetButton();
      errorEl.textContent = text;
      errorEl.classList.remove('hidden');
      return false;
    };
    net = self;
    errorEl.classList.add('hidden');
    button.disabled = true;
    button.textContent = busyText;
    if (!await lockRoom(self)) return fail('Spelet är redan öppet i en annan flik.');

    let failed = 0;
    const ok = await new Promise((resolve) => {
      for (const url of BROKERS) {
        connectBroker(url, 'sk-host-' + randId()).then((client) => {
          if (net !== self) { client.end(true); return; }
          self.clients.push(client);
          client.subscribe(self.t.host, { qos: 1 });
          listen(client, (topic, msg) => { if (net === self && self.open && topic === self.t.host) hostOnMsg(msg); });
          client.on('connect', () => { if (net === self) client.subscribe(self.t.host, { qos: 1 }); });
          // En server som blir klar efter de andra: berätta läget för dem som väntar där
          if (self.open && self.resumed) client.publish(self.t.all, JSON.stringify(hostCurrentState()), { qos: 1 });
          resolve(true);
        }, () => { if (++failed === BROKERS.length) resolve(false); });
      }
    });
    if (net !== self) { if (self.unlock) self.unlock(); resetButton(); return false; }
    if (!ok) return fail('Kunde inte nå spelservern. Kolla internet och försök igen.');
    self.open = true;
    self.pinger = setInterval(() => {
      if (net !== self) return;
      publish(self.t.all, { t: 'ping' });
      const now = Date.now();
      for (const p of self.all) {
        if (p.id !== 'host' && p.connected && now - p.seen > GUEST_TIMEOUT_MS) hostDrop(p.id);
      }
    }, PING_MS);
    resetButton();
    document.body.classList.toggle('stage', self.leader);
    keepAwake();
    return true;
  }

  // Samma rum får bara vara öppet i en flik. Låset släpps av webbläsaren om fliken stängs.
  async function lockRoom(self) {
    if (!navigator.locks) return true;
    return new Promise((resolve) => {
      navigator.locks.request('skanekoll.rum.' + self.code, { signal: AbortSignal.timeout(3000) }, () => {
        resolve(true);
        return new Promise((release) => { self.unlock = release; });
      }).catch(() => resolve(false));
    });
  }

  // ----- fortsätt spelet om värdens sida stängts -----
  // Hela spelet sparas i webbläsaren vid varje ändring
  const HOST_KEEP_MS = 12 * 3600000;
  const HOST_FIELDS = ['code', 'quiz', 'leader', 'phase', 'squads', 'teamCount', 'lastTeam', 'settings', 'all', 'towns', 'area', 'r', 'guesses', 'roundEnds', 'state'];
  function saveHost() {
    if (!net || net.role !== 'host') return;
    store.set('varden', { at: Date.now(), ...Object.fromEntries(HOST_FIELDS.map((k) => [k, net[k]])) });
  }
  const forgetHost = () => store.set('varden', null);
  function savedHost() {
    const h = store.get('varden', null);
    return h && h.code && h.settings && Array.isArray(h.all) && Date.now() - h.at < HOST_KEEP_MS ? h : null;
  }
  function renderResume() {
    const h = savedHost();
    $('resume').classList.toggle('hidden', !h);
    if (!h) return;
    const players = h.all.filter((p) => p.id !== 'host').length;
    const where = h.phase === 'lobby' ? 'inte startat' : h.phase === 'final' ? 'färdigspelat' : `${h.settings.quiz ? 'fråga' : 'runda'} ${h.r + 1} av ${h.towns.length}`;
    $('resume-text').textContent = `${h.settings.quiz ? h.settings.quiz.title + ' · ' : ''}Rum ${h.code} · ${players} ${h.leader ? 'spelare' : 'andra spelare'} · ${where}`;
    $('resume-error').classList.add('hidden');
  }
  async function resumeHost() {
    const h = savedHost();
    if (!h) { renderResume(); return; }
    const { at, ...saved } = h;
    const self = { ...saved, role: 'host', t: topics(h.code), myId: 'host', clients: [], players: [], teams: [], resumed: true };
    if (!await hostConnect(self, $('resume-go'), 'Ansluter…', $('resume-error'))) return;
    // Telefonerna får en stund på sig att höra av sig igen
    for (const p of self.all) p.seen = Date.now();
    if (self.phase === 'lobby') { hostBroadcastLobby(); return; }
    if (self.phase === 'round') {
      // Minst några sekunder, så att gissningar som gjordes under tiden hinner komma fram
      if (self.settings.time) self.roundEnds = Math.max(self.roundEnds, Date.now() + 6000);
      self.closed = false;
      const msg = hostCurrentState();
      publish(self.t.all, msg);
      onRound(msg);
      hostRoundTimer(msg.ms);
      hostProgress();
      return;
    }
    publish(self.t.all, self.state);
    applyState(self.state);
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
    saveHost();
  }
  const lobbyState = () => ({ t: 'lobby', players: publicPlayers(), teams: publicTeams(), settings: net.settings });
  function hostCurrentState() {
    if (net.phase === 'lobby') return lobbyState();
    if (net.phase === 'round') {
      return { ...net.state, ms: net.settings.time ? Math.max(0, net.roundEnds - Date.now()) : null, locked: Object.keys(net.guesses), players: publicPlayers() };
    }
    return net.state;
  }
  // Med upp till 100 spelare samlas ändringar ihop, i stället för att allt skickas till alla varje gång
  function hostBroadcastLobby() {
    renderLobby(lobbyState());
    saveHost();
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
  function smallestSquad() {
    const size = (t) => net.all.filter((p) => p.team === t.id).length;
    return net.squads.reduce((a, b) => (size(b) < size(a) ? b : a));
  }
  function hostFillTeams() {
    for (const p of shuffle(net.all.filter((x) => !x.team))) p.team = smallestSquad().id;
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
      if (net.all.length >= MAX_PLAYERS) return reject(`Rummet är fullt (max ${MAX_PLAYERS} spelare).`);
      let name = cleanName(String(msg.name || '')) || 'Spelare';
      const base = name;
      for (let n = 2; net.all.some((x) => x.name.toLowerCase() === name.toLowerCase()); n++) name = `${base.slice(0, MAX_NAME - 3)} ${n}`;
      const used = new Set(net.all.map((x) => x.color));
      let color;
      for (let i = 0; !color; i++) if (!used.has(colorFor(i))) color = colorFor(i);
      // Den som tappade nätet i lobbyn hamnar i sitt gamla lag igen
      let team = net.squads.some((t) => t.id === net.lastTeam[id]) ? net.lastTeam[id] : null;
      // Den som kommer sent får vara med på resten, i det minsta laget om det är lagspel
      if (net.phase !== 'lobby' && net.settings.teams) team = smallestSquad().id;
      net.all.push({ id, name, color, team, total: 0, km: 0, guesses: 0, connected: true, seen: Date.now() });
      if (net.phase === 'lobby') hostBroadcastLobby(); else if (net.phase === 'round') hostProgress();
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
    net.area = areaFor(net.settings.set, net.quiz);
    net.towns = makeRounds(net.settings.set, net.quiz, net.settings.rounds);
    resetTotals();
    net.r = -1;
    hostNextRound();
  }

  function hostNextRound() {
    net.r++;
    if (net.r >= net.towns.length) return hostFinal();
    net.phase = 'round';
    net.guesses = {};
    net.closed = false;
    const ms = net.settings.time ? net.settings.time * 1000 : null;
    net.roundEnds = Date.now() + ms;
    const msg = { t: 'round', r: net.r, total: net.towns.length, ask: net.towns[net.r].ask, title: net.quiz && net.quiz.title, ms, area: net.area, players: publicPlayers(), teams: publicTeams() };
    hostBroadcast(msg);
    onRound(msg);
    hostRoundTimer(ms);
  }

  function hostRoundTimer(ms) {
    clearTimeout(net.roundTimer);
    if (ms == null) return;
    net.roundTimer = setTimeout(() => {
      if (!net.leader) { hostEndRound(); return; }
      net.closed = true;
      leaderAction();
    }, ms + 1500);
  }

  function hostGuess(id, msg) {
    if (net.phase !== 'round' || net.closed || msg.r !== net.r || net.guesses[id]) return;
    const lat = +msg.lat, lon = +msg.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    net.guesses[id] = { lat, lon };
    hostProgress();
  }

  function hostProgress() {
    net.players = publicPlayers();
    saveHost();
    renderWaiting(Object.keys(net.guesses));
    if (net.leader) leaderAction(net.sure);
    else if (net.all.every((p) => !p.connected || net.guesses[p.id])) { hostEndRound(); return; }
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
        pts = pointsFor(d, net.area);
        p.total += pts; p.km += d; p.guesses++;
      }
      return { ...look[p.id], lat: g ? +g.lat.toFixed(4) : null, lon: g ? +g.lon.toFixed(4) : null, d: g ? +d.toFixed(3) : null, pts, total: p.total };
    }).sort((a, b) => (a.d ?? Infinity) - (b.d ?? Infinity));
    const msg = { area: net.area, title: net.quiz && net.quiz.title, ask: t.ask, note: t.note, teamRows: net.settings.teams ? hostScoreTeams(rows) : null, t: 'reveal', r: net.r, total: net.towns.length, town: { n: t.n, lat: t.lat, lon: t.lon }, rows, last: net.r === net.towns.length - 1 };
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
    // Samma id om sidan laddas om, så att man får tillbaka sin plats och sina poäng
    let id = randId();
    try {
      id = sessionStorage.getItem('skanekoll.id.' + code) || id;
      sessionStorage.setItem('skanekoll.id.' + code, id);
    } catch { /* ignoreras */ }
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
    keepAwake();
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
      const quiet = Date.now() - self.lastHost;
      if (quiet > HOST_QUIET_MS) {
        self.hostGone = true;
        toast('Värden är borta en stund. Stanna kvar, så fortsätter spelet strax…', PING_MS + 1000);
      }
      if (quiet > HOST_TIMEOUT_MS) {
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
    if (net.hostGone) { net.hostGone = false; toast('Värden är tillbaka!'); }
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
    const area = regionOf(set);
    setSeg('region-seg', regionOf(set));
    fillSetSeg('set-seg', set);
    $('set-hint').textContent = `${townsFor(set).length} orter – ${SETS[set].hint}`;
    $('brand-sub').textContent = `Hörru, har du koll på ${{ skane: 'Skåne', sverige: 'Sverige', varlden: 'världen' }[area]}?`;
    $('brand-flag').className = 'flag ' + area;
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
  bindSeg('lobby-time-seg', (v) => { if (net && net.role === 'host') { net.settings.time = +v; store.set(net.quiz ? 'quizTime' : 'onlineTime', +v); hostBroadcastLobby(); } });

  $('opt-tiles').checked = settings.tiles;
  $('opt-tiles').addEventListener('change', (e) => { settings.tiles = e.target.checked; store.set('bakgrund', settings.tiles); applyTiles(); });

  $('go-find').addEventListener('click', startFind);
  $('go-guess').addEventListener('click', () => startGuess());
  $('go-local').addEventListener('click', () => { local.quiz = null; renderLocalSetup(); show('screen-local'); });
  let hostSetup = { quiz: null, leader: false };
  function openHost(quiz) {
    hostSetup = { quiz, leader: !!quiz };
    $('host-quiz').textContent = quiz ? quiz.title : '';
    $('host-name').value = store.get('name', '');
    $('host-error').classList.add('hidden');
    renderHostRole();
    show('screen-hostname');
    if (!hostSetup.leader) $('host-name').focus();
  }
  function renderHostRole() {
    setSeg('host-role-seg', hostSetup.leader ? 'leder' : 'spelar');
    $('host-namefield').classList.toggle('hidden', hostSetup.leader);
    $('host-role-hint').textContent = hostSetup.leader
      ? 'Du gissar inte, utan bestämmer när svaren visas. Bra på storskärm.'
      : hostSetup.quiz ? 'Du gissar som alla andra. Tänk på att den som gjort frågorna kan svaren!' : 'Du gissar som alla andra.';
  }
  bindSeg('host-role-seg', (v) => { hostSetup.leader = v === 'leder'; renderHostRole(); });
  $('go-host').addEventListener('click', () => openHost(null));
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
    if (!name && !hostSetup.leader) { $('host-name').focus(); return; }
    if (name) store.set('name', name);
    hostCreate(name, hostSetup);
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
  $('lobby-leave').addEventListener('click', () => {
    if (net && net.role === 'host' && net.all.some((p) => p.id !== 'host') && !confirm('Stänga rummet för alla?')) return;
    netCleanup();
    goHome();
  });
  $('resume-go').addEventListener('click', resumeHost);
  $('resume-drop').addEventListener('click', () => {
    if (!confirm('Avsluta spelet? Det går inte att fortsätta det sen.')) return;
    forgetHost();
    renderResume();
  });
  async function shareLink(title, text, url) {
    if (navigator.share) {
      try { await navigator.share({ title, text, url }); return; } catch (err) { if (err.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast('Länken är kopierad!');
    } catch {
      prompt('Kopiera länken:', url);
    }
  }
  $('lobby-share').addEventListener('click', () => {
    if (!net) return;
    const title = net.settings && net.settings.quiz ? net.settings.quiz.title : 'Skånekoll';
    shareLink(title, `Var med och spela ${title}! Rumskod: ${net.code}`, joinUrl());
  });

  // ---------- egna quiz ----------
  // Sparas i webbläsaren: { id, title, area, questions: [{ q, place, note, lat, lon }] }
  const MAX_QUESTIONS = 50;
  const LIMITS = { title: 60, q: 160, place: 60, note: 240 };
  const clip = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
  function cleanQuiz(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const questions = (Array.isArray(raw.questions) ? raw.questions : []).slice(0, MAX_QUESTIONS).map((q) => ({
      q: clip(q && q.q, LIMITS.q), place: clip(q && q.place, LIMITS.place), note: clip(q && q.note, LIMITS.note),
      lat: q && q.lat != null ? +q.lat : NaN, lon: q && q.lon != null ? +q.lon : NaN,
    })).filter((q) => q.q && Math.abs(q.lat) <= 90 && Math.abs(q.lon) <= 180);
    return { id: String(raw.id || randId()), title: clip(raw.title, LIMITS.title), area: Object.hasOwn(REGIONS, raw.area) ? raw.area : 'sverige', questions };
  }
  const savedQuizzes = store.get('quizzes', []);
  let quizzes = (Array.isArray(savedQuizzes) ? savedQuizzes : []).map(cleanQuiz).filter(Boolean);
  let quiz = null; // det som redigeras
  let draft = null; // frågan som redigeras
  let draftIndex = -1;

  function saveQuizzes() {
    store.set('quizzes', quizzes);
    if (JSON.stringify(store.get('quizzes', null)) !== JSON.stringify(quizzes)) {
      toast('Kunde inte spara i webbläsaren. Använd "Spara som länk" så att du inte blir av med quizet.', 6000);
    }
  }
  const inArea = (q, area) => area === 'varlden' || REGIONS[area].bounds.pad(0.15).contains([q.lat, q.lon]);
  function quizProblem(z) {
    if (!z.title) return 'Ge quizet ett namn.';
    if (!z.questions.length) return 'Lägg till minst en fråga.';
    const outside = z.questions.findIndex((q) => !inArea(q, z.area));
    return outside < 0 ? null : `Svaret på fråga ${outside + 1} ligger utanför kartan. Välj en större karta.`;
  }

  function openQuizzes() {
    $('quiz-list').innerHTML = quizzes.map((z) => `
      <button class="mode" data-id="${esc(z.id)}"><span class="mode-title">${esc(z.title || 'Utan namn')}</span>
      <span class="mode-desc">${z.questions.length} frågor · ${REGIONS[z.area].name}</span></button>`).join('')
      || '<p class="sub">Du har inga egna quiz än.</p>';
    show('screen-quizzes');
  }
  $('go-quiz').addEventListener('click', openQuizzes);
  $('quiz-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]');
    if (b) openQuiz(quizzes.find((z) => z.id === b.dataset.id));
  });
  $('quiz-new').addEventListener('click', () => {
    const z = { id: randId(), title: '', area: 'sverige', questions: [] };
    quizzes.push(z);
    openQuiz(z);
    $('quiz-title').focus();
  });

  function openQuiz(z) {
    quiz = z;
    $('quiz-title').value = z.title;
    renderQuiz();
    show('screen-quiz');
    setRegion(z.area);
    fitRegion();
  }
  function renderQuiz() {
    setSeg('quiz-area-seg', quiz.area);
    $('quiz-count').textContent = `(${quiz.questions.length})`;
    $('quiz-questions').innerHTML = quiz.questions.map((q, i) => `
      <li><button class="q-main" data-edit="${i}"><b>${i + 1}. ${esc(q.q)}</b><span class="muted">${esc(q.place || 'Plats på kartan')}</span></button>
      <button class="q-btn" data-up="${i}" aria-label="Flytta upp"${i ? '' : ' disabled'}>↑</button>
      <button class="q-btn" data-del="${i}" aria-label="Ta bort">✕</button></li>`).join('');
    $('quiz-add').disabled = quiz.questions.length >= MAX_QUESTIONS;
    const problem = quizProblem(quiz);
    $('quiz-problem').textContent = problem || '';
    $('quiz-problem').classList.toggle('hidden', !problem);
    for (const id of ['quiz-host', 'quiz-solo', 'quiz-local']) $(id).disabled = !!problem;
    $('quiz-link').disabled = !quiz.questions.length;
  }
  $('quiz-title').addEventListener('input', () => { quiz.title = clip($('quiz-title').value, LIMITS.title); renderQuiz(); });
  $('quiz-title').addEventListener('change', saveQuizzes);
  bindSeg('quiz-area-seg', (v) => { quiz.area = v; saveQuizzes(); renderQuiz(); setRegion(v); fitRegion(); });
  $('quiz-questions').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const qs = quiz.questions;
    if (b.dataset.edit) { openQuestion(+b.dataset.edit); return; }
    if (b.dataset.up) { const i = +b.dataset.up; [qs[i - 1], qs[i]] = [qs[i], qs[i - 1]]; }
    if (b.dataset.del) {
      if (!confirm('Ta bort frågan?')) return;
      qs.splice(+b.dataset.del, 1);
    }
    saveQuizzes();
    renderQuiz();
  });
  $('quiz-add').addEventListener('click', () => openQuestion(-1));
  $('quiz-back').addEventListener('click', () => {
    // Spara inte helt tomma quiz
    quizzes = quizzes.filter((z) => z.title || z.questions.length);
    saveQuizzes();
    openQuizzes();
  });
  $('quiz-delete').addEventListener('click', () => {
    if (!confirm(`Ta bort "${quiz.title || 'Utan namn'}" och alla frågor? Det går inte att ångra.`)) return;
    quizzes = quizzes.filter((z) => z !== quiz);
    saveQuizzes();
    openQuizzes();
  });
  const playable = () => JSON.parse(JSON.stringify(quiz));
  $('quiz-host').addEventListener('click', () => { saveQuizzes(); openHost(playable()); });
  $('quiz-solo').addEventListener('click', () => { saveQuizzes(); startGuess(playable()); });
  $('quiz-local').addEventListener('click', () => { saveQuizzes(); local.quiz = playable(); renderLocalSetup(); show('screen-local'); });

  // Hela quizet i en länk. Ligger efter # så att det aldrig skickas till webbservern.
  $('quiz-link').addEventListener('click', () => {
    const { title, area, questions } = quiz;
    const bytes = new TextEncoder().encode(JSON.stringify({ title, area, questions }));
    const data = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    shareLink(title, `Quizet ${title} (med alla svar!)`, `${location.origin}${location.pathname}#quiz=${data}`);
  });
  function importFromLink() {
    const m = location.hash.match(/^#quiz=([\w-]+)/);
    if (!m) return false;
    history.replaceState(null, '', location.pathname + location.search);
    let z = null;
    try {
      const raw = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
      z = cleanQuiz(JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)))));
    } catch { /* trasig länk */ }
    if (!z || !z.questions.length) { toast('Quizlänken är trasig eller avklippt.', 5000); return false; }
    z.id = randId();
    const same = (a) => JSON.stringify({ ...a, id: 0 }) === JSON.stringify({ ...z, id: 0 });
    const old = quizzes.find(same);
    if (!old) { quizzes.push(z); saveQuizzes(); }
    openQuiz(old || z);
    toast(old ? 'Du har redan det här quizet.' : 'Quizet är sparat här!');
    return true;
  }
  window.addEventListener('hashchange', () => { if (!net && !game) importFromLink(); });

  // ----- en fråga -----
  function openQuestion(i) {
    draftIndex = i;
    draft = i < 0 ? { q: '', place: '', note: '', lat: null, lon: null } : { ...quiz.questions[i] };
    $('question-head').textContent = i < 0 ? `Fråga ${quiz.questions.length + 1}` : `Fråga ${i + 1}`;
    $('question-search').value = '';
    showQuestion();
    if (i < 0) $('question-text').focus();
  }
  function showQuestion() {
    $('question-text').value = draft.q;
    $('question-place').value = draft.place;
    $('question-note').value = draft.note;
    $('question-hits').innerHTML = '';
    $('question-error').classList.add('hidden');
    $('question-map').textContent = draft.lat == null ? 'Välj på kartan' : 'Visa eller flytta på kartan';
    $('question-pos').textContent = draft.lat == null ? 'Ingen plats vald än.' : `✓ Plats vald (${draft.lat.toFixed(3)}, ${draft.lon.toFixed(3)})`;
    show('screen-question');
    loadPlaces();
  }
  function readDraft() {
    draft.q = clip($('question-text').value, LIMITS.q);
    draft.place = clip($('question-place').value, LIMITS.place);
    draft.note = clip($('question-note').value, LIMITS.note);
  }
  $('question-save').addEventListener('click', () => {
    readDraft();
    const error = !draft.q ? 'Skriv en fråga.' : draft.lat == null ? 'Välj var svaret ligger.' : '';
    $('question-error').textContent = error;
    $('question-error').classList.toggle('hidden', !error);
    if (error) return;
    if (draftIndex < 0) quiz.questions.push(draft); else quiz.questions[draftIndex] = draft;
    saveQuizzes();
    openQuiz(quiz);
  });
  $('question-cancel').addEventListener('click', () => openQuiz(quiz));

  // Ortregistret är rätt stort och laddas bara när det behövs
  let places = null;
  let placesLoading = null;
  const plain = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  function loadPlaces() {
    placesLoading = placesLoading || loadScript('data-platser.js?v=8').then(() => {
      let country = (cc) => cc;
      try { const names = new Intl.DisplayNames(['sv'], { type: 'region' }); country = (cc) => names.of(cc); } catch { /* visar landskoden */ }
      places = PLATSER.split('\n').map((line) => {
        const [n, cc, lat, lon, lan, alias] = line.split('|');
        return { n, lat: +lat, lon: +lon, where: [lan, country(cc)].filter(Boolean).join(', '), key: plain(n), key2: alias ? plain(alias) : '' };
      });
      renderHits();
    }).catch(() => { placesLoading = null; });
  }
  let hits = [];
  function renderHits() {
    const text = $('question-search').value.trim();
    // Koordinater eller en länk från t.ex. Google Maps går också bra
    const pos = text.match(/^(-?\d{1,2}[.,]\d+)\s*[,; ]\s*(-?\d{1,3}[.,]\d+)$/) || text.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
    const key = plain(text);
    hits = [];
    if (pos) {
      const lat = +pos[1].replace(',', '.'), lon = +pos[2].replace(',', '.');
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) hits = [{ n: 'Använd koordinaterna', where: `${lat}, ${lon}`, lat, lon, raw: true }];
    } else if (key.length >= 2 && places) {
      const starts = places.filter((p) => p.key.startsWith(key) || p.key2.startsWith(key));
      hits = starts.sort((a, b) => (b.key === key || b.key2 === key) - (a.key === key || a.key2 === key)).slice(0, 7);
    }
    $('question-hits').innerHTML = hits.map((h, i) => `<button data-hit="${i}"><b>${esc(h.n)}</b> <span class="muted">${esc(h.where)}</span></button>`).join('')
      || (key.length >= 2 && places ? '<div class="hint">Hittar ingen sådan ort. Välj på kartan i stället!</div>' : '');
  }
  $('question-search').addEventListener('input', renderHits);
  $('question-hits').addEventListener('click', (e) => {
    const b = e.target.closest('[data-hit]');
    if (!b) return;
    const h = hits[+b.dataset.hit];
    readDraft();
    Object.assign(draft, { lat: h.lat, lon: h.lon, place: h.raw ? draft.place : h.n });
    $('question-search').value = '';
    showQuestion();
  });

  $('question-map').addEventListener('click', () => {
    readDraft();
    stopGame();
    const back = () => { setLabels(false); stopGame(); hud.show(false); showQuestion(); };
    game = { quitTo: back };
    setRegion(quiz.area);
    setLabels(true);
    show(null);
    hud.show(true);
    hud.bottom(true);
    hud.set({ label: 'Var ligger svaret?', town: draft.q || 'Ny fråga', long: true, round: '', score: '' });
    hud.info('<div class="hint">Zooma in och tryck där svaret ligger.</div>');
    let pos = null;
    let pin = null;
    const put = (lat, lon) => {
      pos = { lat, lon };
      if (pin) pin.setLatLng([lat, lon]); else pin = guessMarker(lat, lon, '#c8102e').addTo(gameLayer);
      hud.action('Klar', true);
    };
    hud.action('Klar', false, () => {
      const moved = pos.lat !== draft.lat || pos.lon !== draft.lon;
      if (moved && !draft.place && places) {
        // Föreslå närmaste ort som namn
        const near = places.map((p) => ({ p, d: distanceKm(pos.lat, pos.lon, p.lat, p.lon) })).reduce((a, b) => (b.d < a.d ? b : a));
        if (near.d < 10) draft.place = near.p.n;
      }
      draft.lat = +pos.lat.toFixed(5);
      draft.lon = +pos.lon.toFixed(5);
      back();
    });
    if (draft.lat != null) {
      put(draft.lat, draft.lon);
      map.setView([draft.lat, draft.lon], Math.max(map.getMinZoom(), 10), { animate: false });
    } else fitRegion();
    onMapClick = (ll) => put(ll.lat, ll.lng);
  });

  chooseSet(settings.set);
  renderResume();

  // Starta: öppna "gå med" direkt om länken har en rumskod
  const roomParam = (new URLSearchParams(location.search).get('rum') || '').toUpperCase();
  if (/^[A-Z]{4}$/.test(roomParam)) openJoin(roomParam);
  else if (!importFromLink()) show('screen-home');
})();
