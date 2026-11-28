// Visor y planificador de restauración tras un incendio (común a todos los incendios)
// Los textos propios de cada incendio están en su fire.js (junto a su index.html). Todos los cálculos por píxel se hacen sobre la rejilla de 25 m de
// scripts/build_data.py (data/grid.bin.gz, o capa a capa en data/grid/, ver needLayers). Ver la pestaña "Fuentes" para el método.

const $ = (s, el = document) => el.querySelector(s);
const eur = (n) => n >= 1e6 ? `${fmt(n / 1e6, 2)} M€` : `${fmt(n / 1e3, 0)} k€`;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// ------------------------------------------------------------------ recuento anónimo de visitas
// Cloudflare Web Analytics: sin cookies, sin huella del navegador ni seguimiento entre webs. Pegar aquí el token del
// sitio (panel de Cloudflare → Analytics & Logs → Web Analytics → jgarnie.github.io → "Manage site" → fragmento JS,
// valor de "token"). Vacío = no se carga nada. Solo cuenta en la web publicada, no en local.
const CF_BEACON_TOKEN = '795219b6cc0a4a8d8c92f99b30958ec1';
if (CF_BEACON_TOKEN && location.hostname === 'jgarnie.github.io') {
  const s = document.createElement('script');
  s.defer = true;
  s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  s.dataset.cfBeacon = JSON.stringify({ token: CF_BEACON_TOKEN });
  document.head.appendChild(s);
}

// ------------------------------------------------------------------ desplegables propios (sobre un <select>)
// Mejora progresiva: el <select> nativo sigue en el DOM (oculto e inert) y guarda el valor, así que el resto del
// código lo lee y escucha su 'change' como siempre. Se añade un botón y una lista (role=listbox) en <body> con
// position: fixed, para que ni el panel ni el mapa la recorten; fundido de entrada y salida en CSS.
// Cada <option> puede llevar data-a (texto principal) y data-b (secundario); los <optgroup> son secciones.
const SEL_REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const CHEVRON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SEL_VALUE = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
const selMenus = {};
let selOpen = null; // el desplegable abierto (solo uno a la vez)
document.addEventListener('pointerdown', (e) => { if (selOpen && !selOpen.menu.contains(e.target) && !selOpen.btn.contains(e.target)) selOpen.close(false); });
addEventListener('resize', () => selOpen?.close(false));
addEventListener('pageshow', () => selOpen?.close(false));
document.addEventListener('scroll', (e) => { if (selOpen && e.target !== selOpen.menu) selOpen.place(); }, true);
document.addEventListener('transitionend', (e) => { if (selOpen && e.target.id === 'panel') selOpen.place(); }); // hoja inferior del móvil
function enhanceSelect(sel, { cls = '', label = null, alignTo = () => null } = {}) {
  const id = sel.id;
  if (selMenus[id]) { if (selOpen?.menu === selMenus[id]) selOpen = null; selMenus[id].remove(); } // la tabla del plan se rehace
  if (label && !label.id) label.id = `${id}-lbl`;
  sel.classList.add('sel-native');
  sel.inert = true;
  sel.tabIndex = -1;
  const btn = document.createElement('button');
  Object.assign(btn, { type: 'button', id: `${id}-btn`, className: `sel-btn ${cls}`, innerHTML: `<span></span>${CHEVRON}` });
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', `${id}-menu`);
  if (label) btn.setAttribute('aria-labelledby', `${label.id} ${btn.id}`);
  sel.after(btn);
  // tabIndex 0: si la lista es larga y se desplaza, también se puede recorrer con el teclado (solo existe abierta)
  const menu = Object.assign(document.createElement('div'), { id: `${id}-menu`, className: `sel-menu ${cls}`, tabIndex: 0, hidden: true });
  menu.setAttribute('role', 'listbox');
  if (label) menu.setAttribute('aria-labelledby', label.id);
  // las listas van en <body> (position: fixed, por encima del mapa y de la hoja inferior), dentro de una región
  // con nombre para que todo el contenido esté en un punto de referencia (landmark)
  const layer = $('#sel-layer') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'sel-layer' }));
  if (!layer.hasAttribute('role')) { layer.setAttribute('role', 'region'); layer.setAttribute('aria-label', 'Opciones de los desplegables'); }
  layer.append(menu);
  selMenus[id] = menu;

  let opts = [], sig = null, hideTimer = 0;
  const optHtml = (o, i) => `<div role="option" id="${id}-o${i}" tabindex="-1" aria-selected="false"><b>${esc(o.dataset.a || o.text)}</b>${o.dataset.b ? `<small>${esc(o.dataset.b)}</small>` : ''}</div>`;
  const build = () => {
    const s = [...sel.options].map((o) => `${o.value}|${o.text}|${o.parentElement.label || ''}`).join('\n');
    if (s === sig) return;
    sig = s;
    let html = '', i = 0;
    for (const node of sel.children) {
      if (node.tagName === 'OPTGROUP') {
        const g = `${id}-g${i}`;
        html += `<div role="group" aria-labelledby="${g}"><div class="sel-grp" id="${g}">${esc(node.label)}</div>${[...node.children].map((o) => optHtml(o, i++)).join('')}</div>`;
      } else if (node.tagName === 'OPTION') html += optHtml(node, i++);
    }
    menu.innerHTML = html;
    opts = [...menu.querySelectorAll('[role=option]')];
    opts.forEach((o, j) => {
      o.addEventListener('click', () => choose(j));
      o.addEventListener('mousemove', () => { if (document.activeElement !== o) o.focus({ preventScroll: true }); });
    });
  };
  const sync = () => {
    build();
    const i = sel.selectedIndex;
    opts.forEach((o, j) => o.setAttribute('aria-selected', j === i));
    btn.firstChild.textContent = sel.options[i]?.text ?? '';
  };
  // el código que cambia el valor (preajustes, zoom a ortofoto…) o las opciones mantiene el botón al día
  Object.defineProperty(sel, 'value', { configurable: true, get() { return SEL_VALUE.get.call(this); }, set(v) { SEL_VALUE.set.call(this, v); sync(); } });
  new MutationObserver(sync).observe(sel, { childList: true, subtree: true, characterData: true, attributes: true });
  sel.addEventListener('change', sync);

  const isOpen = () => btn.getAttribute('aria-expanded') === 'true';
  const place = () => {
    const r = btn.getBoundingClientRect();
    const a = (alignTo() || btn).getBoundingClientRect();
    menu.style.minWidth = `${a.width}px`;
    menu.style.maxHeight = '';
    const h = menu.scrollHeight + 2;
    const below = innerHeight - r.bottom - 14, above = r.top - 14;
    const up = h > below && above > below; // sin sitio debajo: hacia arriba
    const room = Math.max(140, up ? above : below);
    menu.style.maxHeight = `${room}px`;
    menu.classList.toggle('up', up);
    menu.style.top = `${up ? Math.max(8, r.top - Math.min(h, room) - 6) : r.bottom + 6}px`;
    menu.style.left = `${Math.max(8, Math.min(a.left, innerWidth - menu.offsetWidth - 8))}px`;
  };
  const focusOpt = (i) => opts[(i + opts.length) % opts.length]?.focus();
  const close = (refocus = true) => {
    if (!isOpen()) return;
    btn.setAttribute('aria-expanded', 'false');
    menu.classList.remove('open');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { menu.hidden = true; }, SEL_REDUCED.matches ? 0 : 180);
    if (selOpen?.menu === menu) selOpen = null;
    if (refocus) btn.focus();
  };
  const open = () => {
    if (isOpen()) return;
    selOpen?.close(false);
    sync();
    clearTimeout(hideTimer);
    menu.hidden = false;
    place();
    btn.setAttribute('aria-expanded', 'true');
    selOpen = { menu, btn, close, place };
    requestAnimationFrame(() => menu.classList.add('open'));
    focusOpt(Math.max(0, sel.selectedIndex));
  };
  const choose = (i) => {
    const v = sel.options[i].value;
    close();
    if (v !== sel.value) { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); }
  };
  btn.addEventListener('click', () => (isOpen() ? close() : open()));
  btn.addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) return;
    e.preventDefault();
    open();
    if (e.key === 'ArrowUp') focusOpt(opts.length - 1);
  });
  // clic en el rótulo (p. ej. "Izquierda"): enfoca el botón, como haría con el <select>
  sel.closest('label')?.addEventListener('click', (e) => { if (!btn.contains(e.target)) { e.preventDefault(); btn.focus(); } });
  let typed = '', typedAt = 0;
  const norm = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  menu.addEventListener('keydown', (e) => {
    const i = opts.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') focusOpt(i + 1);
    else if (e.key === 'ArrowUp') focusOpt(i - 1);
    else if (e.key === 'Home') focusOpt(0);
    else if (e.key === 'End') focusOpt(opts.length - 1);
    else if (e.key === 'Enter' || e.key === ' ') { if (i >= 0) choose(i); }
    else if (e.key === 'Escape') close();
    else if (e.key === 'Tab') {
      // el menú vive al final de <body>: cerrar y seguir el orden de tabulación desde el botón, no desde el menú
      close();
      const f = [...document.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])')]
        .filter((x) => !x.closest('[hidden], [inert], #sel-layer') && x.getClientRects().length);
      const k = f.indexOf(btn);
      f[k + (e.shiftKey ? -1 : 1)]?.focus();
    }
    else if (e.key.length === 1) { // búsqueda por las primeras letras
      typed = (Date.now() - typedAt > 700 ? '' : typed) + norm(e.key);
      typedAt = Date.now();
      const j = opts.findIndex((o) => norm(o.textContent).startsWith(typed));
      if (j >= 0) focusOpt(j);
    } else return;
    e.preventDefault();
  });
  sync();
  return { sync, btn, menu, close, place };
}

// ------------------------------------------------------------------ carga de datos con progreso
// El index.html de cada incendio empieza a descargar los datos antes de que llegue este fichero (window.FENIX_PRE,
// por URL absoluta) y muestra la pantalla de carga (window.fenixLoading). loadData() reutiliza esas descargas (si la URL
// no coincide o la descarga anticipada falló, descarga de nuevo), falla si alguna respuesta obligatoria no es 2xx
// (index.html muestra entonces «Reintentar»; las opcionales —{ f, optional: true }— devuelven null) e informa de cuántos
// ficheros han llegado y de los bytes de los ficheros binarios (capas de la rejilla).
// V: marca de versión del código (index.html, escrita por scripts/stamp_assets.mjs); la misma para app.js, fire.js,
// series.js y style.css, así el navegador los guarda en caché y una versión nueva los vuelve a pedir.
const V = window.FENIX_V || Date.now();
async function loadBytes(r, onBytes) {
  // Content-Length solo vale como total si el servidor no comprime al vuelo (GitHub Pages sirve el .gz tal cual)
  const size = r.headers.get('content-encoding') ? 0 : +r.headers.get('content-length') || 0;
  if (!r.body || !size) return new Uint8Array(await r.arrayBuffer());
  const reader = r.body.getReader();
  const parts = [];
  let n = 0;
  for (let c = await reader.read(); !c.done; c = await reader.read()) {
    parts.push(c.value); n += c.value.length; onBytes(Math.min(n, size), size);
  }
  const out = new Uint8Array(n);
  parts.reduce((o, p) => (out.set(p, o), o + p.length), 0);
  return out;
}
function loadData(base, files) {
  const ui = window.fenixLoading;
  const prog = { done: 0, total: files.length, loaded: 0, size: 0 };
  const got = {}, tot = {}; // bytes recibidos y totales de cada fichero binario
  ui?.update(prog);
  return Promise.all(files.map(async (x, j) => {
    const { f, optional } = typeof x === 'string' ? { f: x } : x;
    const url = new URL(f, new URL(base, location.href)).href; // f puede ser una URL absoluta (api/…)
    const pre = window.FENIX_PRE?.[url];
    if (pre) delete window.FENIX_PRE[url];
    let out = null;
    try {
      const r = await (pre ? pre.catch(() => fetch(url)) : fetch(url));
      if (!r.ok) throw new Error(`No se pudo cargar ${f} (HTTP ${r.status})`);
      out = /\.(geo)?json$/.test(f) ? await r.json() : await loadBytes(r, (n, size) => {
        got[j] = n; tot[j] = size;
        prog.loaded = Object.values(got).reduce((a, b) => a + b, 0); prog.size = Object.values(tot).reduce((a, b) => a + b, 0);
        ui?.update(prog);
      });
    } catch (e) { if (!optional) throw e; }
    prog.done++;
    ui?.update(prog);
    return out;
  }));
}
// .gz: si el servidor ya lo descomprime (Content-Encoding), llega sin la cabecera gzip 1f 8b
const gunzip = async (b) => (b[0] === 0x1f && b[1] === 0x8b
  ? new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : b);

// ------------------------------------------------------------------ datos
const [{ ACT_INFO, EMERG, FIRE: F }, { POT_INFO }, SUM] = await Promise.all([
  import(new URL(`fire.js?v=${V}`, location.href)),
  import(new URL(`series.js?v=${V}`, import.meta.url)),
  import(new URL(`summary.js?v=${V}`, import.meta.url)),
]);
// formato, paletas, Wikipedia y barras: comunes con el resumen prerenderizado (summary.js)
const { fmt, ha, esc, day, palette, CEAM_TAG, WIKI_ART, wikiParts, wikiLink, wikiLabel, wikiIcon, wikiNames, wikiSpecies, bars, byLabel } = SUM;
// publicada, los datos se sirven desde el repo fenix-data (sin historial); en local, desde la carpeta data/ de cada incendio
const DATA = location.hostname.endsWith('github.io') ? `${location.origin}/fenix-data/${F.dataDir}/data/` : 'data/';
// slug de la API (public/api/<slug>.*.json): la carpeta de datos, salvo Espadà
const API_SLUG = { vallduixo: 'espada' }[F.dataDir] || F.dataDir;
// Rejilla por capas (scripts/split_grid.py → data/grid/<capa>.bin.gz): al abrir solo se descarga la máscara del área
// quemada (inside); el resto de capas, cuando hacen falta (needLayers). Las cifras del resumen, el plan, la tabla de series
// y la tarjeta del municipio salen de la tabla de superficies (api/<slug>.superficies.json, scripts/build_cube.py), que da los
// mismos recuentos de píxeles. Si faltan las capas sueltas o no corresponden a meta.json, se usa grid.bin.gz entero (como
// antes); si falta la tabla o no cuadra con la máscara, se calcula de la rejilla.
// Todo en paralelo; la misma lista está en index.html (descarga anticipada).
const opt = (f) => ({ f, optional: true });
const CUBE_URL = new URL(`api/${API_SLUG}.superficies.json`, import.meta.url).href;
const [meta, gridIdx, insideGz, montes, perimetro, parque, incendios, municipios, ceamZonas, cube] = await loadData(DATA, [
  'meta.json', opt('grid/index.json'), opt('grid/inside.bin.gz'),
  ...['montes', 'perimetro', 'parque_natural', 'incendios_previos', 'municipios', 'ceam_zonas'].map((f) => `${f}.geojson`),
  opt(CUBE_URL)]);
const { width: W, height: H, stats: S } = meta;
const N = W * H;
const PIX_HA = meta.pixel_ha;
const G = {}; // capas de la rejilla ya descargadas (Uint8Array de N bytes cada una)
let SPLIT = !!(gridIdx && insideGz && gridIdx.version === meta.version && gridIdx.generated === meta.generated
  && gridIdx.width === W && gridIdx.height === H && String(gridIdx.layers) === String(meta.layers));
if (SPLIT) {
  G.inside = await gunzip(insideGz);
  if (G.inside.length !== N) { SPLIT = false; delete G.inside; }
}
let gridFull = null;
// respaldo: grid.bin.gz entero (todas las capas de una vez)
function loadFullGrid(progress = false) {
  gridFull ||= (progress ? loadData(DATA, ['grid.bin.gz']) : fetch(`${DATA}grid.bin.gz`).then(async (r) => {
    if (!r.ok) throw new Error(`No se pudo cargar grid.bin.gz (HTTP ${r.status})`);
    return [new Uint8Array(await r.arrayBuffer())];
  })).then(async ([b]) => {
    const buf = await gunzip(b);
    meta.layers.forEach((k, i) => { G[k] ||= buf.subarray(i * N, (i + 1) * N); });
  }).catch((e) => { gridFull = null; throw e; });
  return gridFull;
}
if (!SPLIT) await loadFullGrid(true);
const gridPending = {};
async function fetchLayer(k) {
  const r = await fetch(`${DATA}grid/${k}.bin.gz`);
  if (!r.ok) throw new Error(`No se pudo cargar la capa ${k} (HTTP ${r.status})`);
  const b = await gunzip(new Uint8Array(await r.arrayBuffer()));
  if (b.length !== N) throw new Error(`Capa ${k}: tamaño inesperado`);
  G[k] ||= b;
}
// capas que faltan → promesa (todas en paralelo; si alguna falla, grid.bin.gz entero); null si ya están todas
// onProgress(n, total): capas recibidas
function needLayers(keys, onProgress) {
  const miss = [...new Set(keys)].filter((k) => !G[k]);
  if (!miss.length) return null;
  if (!SPLIT) return loadFullGrid();
  let n = 0;
  onProgress?.(0, miss.length);
  return Promise.all(miss.map((k) => (gridPending[k] ||= fetchLayer(k).finally(() => delete gridPending[k]))
    .then(() => onProgress?.(++n, miss.length))))
    .catch((e) => { console.info(`Fénix: ${e.message}; se usa grid.bin.gz`); return loadFullGrid(); });
}
// Tabla de superficies: píxeles del área quemada por combinación de capas (columnas de códigos + nº de píxeles de cada
// fila). Del cubo de la API si su total coincide con la máscara; si no, una fila por píxel de la rejilla (n = null → 1).
const TABLE = { mun: 'municipio', sev: 'severidad', owner: 'propiedad', veg: 'vegetacion_antes', pot: 'serie_potencial', act: 'actuacion', eros: 'erosion' };
function tableFromCube(c) {
  if (!c?.filas || !Array.isArray(c.pixeles) || c.pixel_ha !== PIX_HA) return null;
  const cols = {};
  for (const [k, d] of Object.entries(TABLE)) { if (c.filas[d]?.length !== c.pixeles.length) return null; cols[k] = c.filas[d]; }
  let tot = 0, ins = 0;
  for (const n of c.pixeles) tot += n;
  for (let i = 0; i < N; i++) if (G.inside[i]) ins++;
  return tot === ins ? { cols, n: c.pixeles, len: c.pixeles.length } : null;
}
function tableFromGrid() {
  let len = 0;
  for (let i = 0; i < N; i++) if (G.inside[i]) len++;
  const cols = Object.fromEntries(Object.keys(TABLE).map((k) => [k, new Uint8Array(len)]));
  const src = Object.keys(TABLE).map((k) => [cols[k], G[k]]);
  for (let i = 0, j = 0; i < N; i++) if (G.inside[i]) { for (const [c, g] of src) c[j] = g[i]; j++; }
  return { cols, n: null, len };
}
let TB = tableFromCube(cube);
if (!TB) {
  console.info(`Fénix: ${cube ? 'la tabla de superficies no corresponde a la rejilla' : 'sin tabla de superficies'}; se calcula de la rejilla`);
  await needLayers(Object.keys(TABLE));
  TB = tableFromGrid();
}
const leg = meta.legends;
const PUBLIC = (o) => o >= 1 && o <= 3;
const FOREST = (v) => v !== 0 && v !== 10 && v !== 11 && v !== 12;
// fechas de las escenas Sentinel-2 (day: summary.js)
const month = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('es-ES', { month: 'short', timeZone: 'UTC' }).replace('sept', 'sep');
const span = (a, b) => (a.slice(0, 4) === b.slice(0, 4) ? `${day(a, false)} → ${day(b, false)}` : `${day(a)} → ${day(b)}`);
const SC = S.scenes;
const CEAM_DATE = SC[S.ceam_scene || 'ahora'];
const CEAM_YEARS = S.fire_year ? +CEAM_DATE.slice(0, 4) - S.fire_year : 0;  // años entre el incendio y la evaluación
const S2_YEARS = [...new Set(Object.values(SC).map((d) => d.slice(0, 4)))].join(', ');
const FIRES_TO = Math.max(...incendios.features.map((f) => f.properties.anyo));
const FIRES_RANGE = `${F.firesFrom}–${FIRES_TO}`;
const HAS_PN = S.pn_ha > 0;
const PARK_SHORT = F.parkShort || 'Parque Natural';     // etiqueta corta del espacio protegido
const ADMIN = F.admin || 'la Generalitat';             // administración forestal que actúa

// ------------------------------------------------------------------ paletas y textos
// paletas, enlaces a Wikipedia, barras y el HTML del resumen: summary.js (compartido con scripts/prerender_summary.mjs)
const C = palette(POT_INFO);

// ------------------------------------------------------------------ temas (capas raster)
const val = (k, i) => G[k][i];
const ndviDiff = (i) => (G.ndvi_n[i] - G.ndvi_a[i]) / 100;
const THEMES = {
  sev: { name: 'Severidad del fuego', desc: `dNBR Sentinel-2 (${span(SC.antes, SC.despues)})`, inside: true, layers: ['sev'],
    color: (i) => C.sev[val('sev', i)], legend: () => cats(C.sev, C.sevLbl) },
  owner: { name: '¿Es monte público?', desc: F.ownerDesc || 'Catálogo de montes de utilidad pública (GVA)', inside: false, layers: ['owner'],
    color: (i) => (val('owner', i) ? C.owner[val('owner', i)] : null), legend: () => cats(C.owner, leg.owner, [1, 2, 3, 4]) },
  veg: { name: 'Vegetación antes del incendio', desc: 'Mapa Forestal de España 1:50.000', inside: false, layers: ['veg'],
    color: (i) => C.veg[val('veg', i)], legend: () => cats(C.veg, Object.fromEntries(Object.entries(leg.veg).map(([k, v]) => [k, wikiLabel(v)])), used('veg')) },
  pot: { name: 'Vegetación que debería haber', desc: 'Mapa de Series de Vegetación de España (MITECO)', inside: false, layers: ['pot'],
    color: (i) => C.pot[val('pot', i)], legend: () => potLegend() },
  sub: { name: 'Tipo de suelo (roca madre)', desc: 'Mapa geológico GEODE 1:50.000 (IGME), simplificado', inside: false, layers: ['sub'],
    color: (i) => C.sub[val('sub', i)], legend: () => subLegend() },
  eros: { name: 'Riesgo de erosión', desc: 'Severidad × pendiente', inside: true, layers: ['eros'],
    color: (i) => C.eros[val('eros', i)], legend: () => cats(C.eros, leg.eros) },
  act: { name: 'Actuación recomendada', desc: 'Modelo de decisión (pestaña Cómo)', inside: true, layers: ['act'],
    color: (i) => C.act[val('act', i)], legend: () => cats(C.act, Object.fromEntries(Object.entries(ACT_INFO).map(([k, v]) => [k, v.corto]))) },
  feas: { name: 'Viabilidad de recuperar la vegetación potencial', desc: 'Índice 0–100 (≈30 años)', inside: true, layers: ['feas'],
    color: (i) => (G.feas[i] ? ramp(G.feas[i] / 100, ['#d73027', '#fc8d59', '#fee08b', '#91cf60', '#1a9850']) : null),
    legend: () => rampLegend(['#d73027', '#fc8d59', '#fee08b', '#91cf60', '#1a9850'], 'Baja', 'Alta') },
  regrow: { name: 'Recubrimiento observado', desc: `Cambio de NDVI ${span(SC.despues, SC.ahora)}`, inside: true, layers: ['ndvi_n', 'ndvi_a'],
    color: (i) => ramp((ndviDiff(i) + 0.15) / 0.3, ['#8c510a', '#d8b365', '#f6e8c3', '#c7eae5', '#5ab4ac', '#01665e']),
    legend: () => rampLegend(['#8c510a', '#d8b365', '#f6e8c3', '#c7eae5', '#5ab4ac', '#01665e'], 'Pierde verde', 'Gana verde') },
  recur: { name: `Incendios anteriores (${FIRES_RANGE})`, desc: 'Nº de veces que ya ardió', inside: false, layers: ['recur'],
    color: (i) => (val('recur', i) ? C.recur[Math.min(3, val('recur', i))] : null),
    legend: () => cats(C.recur, { 1: '1 incendio previo', 2: '2 incendios', 3: '3 o más' }) },
  dry: { name: 'Sequedad antes del incendio', desc: 'Pérdida de humedad (NDMI) de abril a julio, como el análisis del CEAM', inside: false, layers: ['dndmi'],
    color: (i) => (G.dndmi[i] ? ramp(((G.dndmi[i] - 100) / 100 + 0.2) / 0.25, DRY) : null),
    legend: () => rampLegend(DRY, 'Se secó mucho', 'Sin cambio') },
  ceam: { name: 'Criterio CEAM: ¿reforzar la regeneración?', desc: `Cobertura vegetal estimada el ${CEAM_DATE}; el CEAM lo evalúa a 1–2 años del incendio`, inside: true, layers: ['ceam'],
    color: (i) => C.ceam[G.ceam[i]],
    legend: () => `${cats(C.ceam, leg.ceam, [1, 2, 3])}<small class="muted">${CEAM_YEARS >= 1 ? `Medido ${CEAM_DATE}, ${CEAM_YEARS} años después del incendio, dentro del plazo en que lo evalúa el CEAM (1–2 años).` : `Medido ${CEAM_DATE}: aún es pronto. El CEAM evalúa entre 1 y 2 años después del incendio.`}</small>` },
};
// sin capa ni protocolo del CEAM (incendios fuera de su ámbito): fire.js → hideCeam
if (F.hideCeam) {
  delete THEMES.ceam;
  THEMES.dry.desc = 'Pérdida de humedad (NDMI) de primavera a julio';
}
const DRY = ['#8c510a', '#d8b365', '#f6e8c3', '#c7eae5', '#35978f'];
const NO_THEME = { name: 'Ninguna (solo imagen)', desc: 'Para comparar libremente las imágenes' };

// clases presentes dentro del área quemada (capas de la tabla de superficies: veg, pot…)
function used(k) {
  const s = new Set(TB.cols[k]);
  return [...s].filter(Boolean).sort((a, b) => a - b);
}
function ramp(t, stops) {
  t = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t));
  const a = hex(stops[i]), b = hex(stops[i + 1]), f = t - i;
  return a.map((v, j) => Math.round(v + (b[j] - v) * f));
}
function cats(colors, labels, keys) {
  return (keys || Object.keys(colors)).map((k) => `<div class="it"><span class="sw" style="background:${colors[k]}"></span><span>${labels[k]}</span></div>`).join('');
}
// superficie de cada serie potencial dentro del área quemada (stats.potential, por etiqueta de la leyenda)
const potHa = (k) => S.potential?.[leg.pot[k]] || 0;
// leyenda de la vegetación potencial: cada serie se despliega con su código, piso y especies
function potLegend() {
  return used('pot').map((k) => {
    const p = POT_INFO[k] || {};
    const det = [
      p.codigo ? `<p><b>Serie ${p.codigo}</b> · ${p.serie}</p>` : `<p>${p.serie || ''}</p>`,
      p.piso ? `<p>${p.piso}</p>` : '',
      p.especies ? `<p><span class="muted">Especies que la definen${p.especiesNota ? ` (${p.especiesNota})` : ''}:</span> <span class="species">${wikiSpecies(p.especies)}</span></p>` : '',
    ].join('');
    // el enlace a Wikipedia va fuera del botón (no se puede anidar un enlace en un botón) y no despliega la fila
    return `<div class="pot-it"><div class="pot-row"><button type="button" class="pot-tg" aria-expanded="false" aria-controls="potd-${k}">
      <span class="sw" style="background:${C.pot[k]}"></span><span class="pot-name">${p.corto || leg.pot[k]}</span>
      <span class="pot-ha">${potHa(k) ? ha(potHa(k)) : ''}</span>
      <svg class="pot-chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>${wikiIcon(p.corto)}</div>
      <div class="pot-det" id="potd-${k}" hidden><div>${det}</div></div></div>`;
  }).join('') + '<small class="muted pot-hint">Pulsa una serie para ver sus especies. Superficie dentro del área quemada.</small>';
}
// leyenda del sustrato: clases presentes en la rejilla (la etiqueta de la clase 1 cambia según el incendio: rodeno o
// granitos, de meta.legends) con su superficie dentro del área quemada, calculada de la propia rejilla
function subLegend() {
  const n = {}, all = new Set();
  for (let i = 0; i < N; i++) { const v = G.sub[i]; if (!v) continue; all.add(v); if (G.inside[i]) n[v] = (n[v] || 0) + 1; }
  return [...all].sort((a, b) => a - b).map((k) => `<div class="it"><span class="sw" style="background:${C.sub[k]}"></span><span class="pot-name">${leg.sub[k]}</span>
    <span class="pot-ha">${n[k] ? ha(n[k] * PIX_HA) : ''}</span></div>`).join('')
    + '<small class="muted pot-hint">Superficie dentro del área quemada. Compáralo con el original en el comparador («Mapa geológico IGME (original)»): allí el color indica la edad de la roca, no su tipo.</small>';
}
function togglePotRow(btn) {
  const det = document.getElementById(btn.getAttribute('aria-controls'));
  if (!det) return;
  const open = btn.getAttribute('aria-expanded') !== 'true';
  btn.setAttribute('aria-expanded', open);
  clearTimeout(det._t);
  if (open) {
    det.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => det.classList.add('open')));
  } else {
    det.classList.remove('open');
    det._t = setTimeout(() => { det.hidden = true; }, SEL_REDUCED.matches ? 0 : 200);
  }
}
function rampLegend(stops, a, b) {
  return `<div class="ramp" style="background:linear-gradient(90deg,${stops.join(',')})"></div><div class="ramp-lbl"><span>${a}</span><span>${b}</span></div>`;
}

// ------------------------------------------------------------------ mapa
const map = L.map('map', { zoomControl: false, attributionControl: true, minZoom: 9, maxZoom: 18 });
// llamada a pedir mapas: discreta, abajo a la derecha, entre los créditos de las fuentes y el zoom.
// El nombre y el email del autor solo están en la tarjeta "Autor" (pestaña Fuentes), a la que lleva el enlace.
L.Control.Credit = L.Control.extend({
  options: { position: 'bottomright' },
  onAdd() {
    const d = L.DomUtil.create('div', 'map-credit');
    d.innerHTML = `<a href="#autor" class="credit-author" title="Proyecto divulgativo, no oficial. Pide el mapa de otro incendio o de tu municipio"><span class="credit-long">¿Quieres el mapa de un incendio? Pídemelo</span><span class="credit-short">Pide un mapa</span></a>`;
    d.title = 'Proyecto divulgativo, no oficial';
    L.DomEvent.disableClickPropagation(d);
    // el enlace lleva a la tarjeta "Autor" (pestaña Fuentes); en móvil también despliega el panel
    d.querySelector('.credit-author').addEventListener('click', (e) => {
      e.preventDefault();
      document.querySelector('[data-tab=fuentes]').click();
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      requestAnimationFrame(() => setTimeout(() => {
        const a = document.getElementById('autor');
        a?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
        a?.querySelector('h2')?.setAttribute('tabindex', '-1');
        a?.querySelector('h2')?.focus({ preventScroll: true }); // el foco sigue al usuario (teclado y lectores)
      }, 300));
    });
    return d;
  },
});
new L.Control.Credit().addTo(map);
L.control.zoom({ position: 'bottomright' }).addTo(map);
// los créditos de las fuentes ocupan mucho sobre el mapa: se pliegan (en todos los tamaños) en un botón ⓘ
// que los despliega; las licencias completas están además en la pestaña Fuentes. El estado se recuerda por visitante.
// Leaflet vuelve a pintar el prefijo cada vez que cambian los créditos, así que el botón se genera con su estado.
const ATTR_KEY = 'fenix-creditos-abiertos';
let attrOpen = false;
try { attrOpen = localStorage.getItem(ATTR_KEY) === '1'; } catch { /* sin almacenamiento: plegado */ }
const attrPrefix = (open) => `<button type="button" class="attr-toggle" aria-label="${open ? 'Ocultar' : 'Mostrar'} créditos" aria-expanded="${open}">ⓘ</button><a href="https://leafletjs.com">Leaflet</a>`;
const attrBox = map.attributionControl.getContainer();
attrBox.classList.toggle('open', attrOpen);
map.attributionControl.setPrefix(attrPrefix(attrOpen));
attrBox.addEventListener('click', (e) => {
  if (!e.target.closest('.attr-toggle')) return;
  attrOpen = attrBox.classList.toggle('open');
  map.attributionControl.setPrefix(attrPrefix(attrOpen));
  attrBox.querySelector('.attr-toggle')?.focus(); // el botón se ha regenerado: devolverle el foco
  try { localStorage.setItem(ATTR_KEY, attrOpen ? '1' : '0'); } catch { /* sin almacenamiento */ }
});
const bounds = L.latLngBounds(meta.bounds);
const MOBILE = matchMedia('(max-width: 860px)');
// en móvil el panel tapa la parte inferior: centrar el incendio en la zona visible
map.fitBounds(bounds.pad(-0.05), MOBILE.matches ? { paddingTopLeft: [0, 60], paddingBottomRight: [0, innerHeight * 0.42] } : {});

for (const [name, z] of [['imgL', 300], ['imgR', 301], ['theme', 420], ['mask', 430], ['labels', 440], ['vec', 450]]) {
  map.createPane(name).style.zIndex = z;
}
map.getPane('mask').style.pointerEvents = 'none';
map.getPane('vec').style.pointerEvents = 'none';
map.getPane('labels').style.pointerEvents = 'none';

L.tileLayer('https://www.ign.es/wmts/ign-base?layer=IGNBaseTodo&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/png&TileMatrix={z}&TileCol={x}&TileRow={y}', {
  attribution: 'Base: <a href="https://www.scne.es">CC BY 4.0 scne.es</a>', maxZoom: 18,
}).addTo(map);
// nombres de pueblos, carreteras y ríos (capa transparente del IGN) por encima de las imágenes y capas temáticas
L.tileLayer('https://www.ign.es/wmts/ign-base?layer=IGNBaseOrto&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/png&TileMatrix={z}&TileCol={x}&TileRow={y}', {
  pane: 'labels', maxZoom: 18, bounds, // solo sobre la zona del incendio: fuera, el mapa base ya tiene los nombres
}).addTo(map);

// en pantallas estrechas los selectores del comparador usan etiquetas cortas ("23 ago 22"); la etiqueta
// completa se sigue viendo en las píldoras sobre el mapa (cmp-label)
const NARROW = matchMedia('(max-width: 480px)').matches;
const dayShort = (d) => `${day(d, false)} ${d.slice(2, 4)}`;
const IMAGES = {
  ...Object.fromEntries(F.images.map(([k, l]) => [k, { label: `${l} · ${day(SC[k])}`, short: `${l} · ${dayShort(SC[k])}`, a: l, b: day(SC[k]), src: `${DATA}s2_${k}.jpg` }])),
  ...Object.fromEntries(F.swir.map((k) => [`${k}_swir`, { label: `${F.images.find(([x]) => x === k)[1]} · falso color`, a: F.images.find(([x]) => x === k)[1], b: day(SC[k]), src: `${DATA}s2_${k}_swir.jpg` }])),
  pnoa: { label: F.pnoa, short: 'Ortofoto PNOA', a: F.pnoa.replace(/\s*\(.*$/, ''), b: (F.pnoa.match(/\((.*)\)/) || [])[1] || '', tiles: 'https://www.ign.es/wmts/pnoa-ma?layer=OI.OrthoimageCoverage&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/jpeg&TileMatrix={z}&TileCol={x}&TileRow={y}' },
  // ortofotos históricas del PNOA (25 cm): mucho más detalle que Sentinel-2 (10 m), pero una sola fecha por vuelo
  ...Object.fromEntries((F.ortos || []).map((o) => [`orto${o.year}`, { label: `Ortofoto ${o.year} · ${o.label}`, short: `Ortofoto ${o.year}`, a: `Ortofoto ${o.year}`, b: o.label, wms: `PNOA${o.year}`, pre: o.pre }])),
  // mapa geológico original del IGME (WMS): para comparar con las clases simplificadas de la capa «Tipo de suelo»
  igme: { label: 'Mapa geológico IGME (original)', short: 'Geológico IGME', a: 'Mapa geológico IGME', b: 'GEODE 1:50.000, original', geo: true },
  none: { label: 'Mapa base', a: 'Sin imagen', b: 'solo el mapa base' },
};
const IGME_WMS = 'https://mapas.igme.es/gis/services/Cartografia_Geologica/IGME_Geode_50/MapServer/WMSServer';
const S2_ATTR = `Contiene datos modificados de <a href="https://www.copernicus.eu">Copernicus Sentinel</a> (${S2_YEARS})`;
function makeImage(key, pane) {
  const d = IMAGES[key];
  if (d.tiles) return L.tileLayer(d.tiles, { pane, maxZoom: 19, attribution: 'PNOA: <a href="https://www.scne.es">CC BY 4.0 scne.es</a>' });
  // capas 1 y 2 del WMS GEODE: recintos geológicos y contactos
  if (d.geo) return L.tileLayer.wms(IGME_WMS, { layers: '1,2', format: 'image/png', transparent: true, pane, maxZoom: 19, attribution: 'Geología: <a href="https://www.igme.es">IGME-CSIC</a>, GEODE 1:50.000, CC BY 4.0' });
  if (d.wms) return L.tileLayer.wms('https://www.ign.es/wms/pnoa-historico', { layers: d.wms, format: 'image/jpeg', pane, maxZoom: 19, attribution: 'PNOA: <a href="https://www.scne.es">CC BY 4.0 scne.es</a>' });
  if (d.src) return L.imageOverlay(d.src, bounds, { pane, attribution: S2_ATTR });
  return null;
}

const cmp = { on: true, left: 'antes', right: 'despues', x: 0.5, layers: {}, shown: {}, manual: {} };
// Con mucho zoom, Sentinel-2 se ve borroso: si hay ortofoto de la misma época (antes o después del
// incendio), se muestra en su lugar; al alejarse vuelve la imagen elegida. Si con zoom alto se elige
// a mano una imagen en el selector, se respeta hasta que se vuelva a alejar.
const ORTO_ZOOM = 14;
function shownKey(side) {
  const k = cmp[side];
  const d = IMAGES[k];
  if (!d.src || cmp.manual[side] || map.getZoom() < ORTO_ZOOM) return k;
  const pre = SC[k.replace('_swir', '')] < SC.despues;
  return Object.keys(IMAGES).find((o) => IMAGES[o].wms && IMAGES[o].pre === pre) || k;
}
function setImage(side) {
  const pane = side === 'left' ? 'imgL' : 'imgR';
  if (cmp.layers[side]) map.removeLayer(cmp.layers[side]);
  cmp.shown[side] = shownKey(side);
  $(`#cmp-${side}`).value = cmp.shown[side]; // el selector muestra siempre la imagen que se ve
  cmp.layers[side] = makeImage(cmp.shown[side], pane);
  if (cmp.layers[side] && (side === 'right' || cmp.on)) cmp.layers[side].addTo(map);
  updateLabels();
}
const lblL = Object.assign(document.createElement('div'), { className: 'cmp-label' });
const lblR = Object.assign(document.createElement('div'), { className: 'cmp-label' });
$('#mapwrap').append(lblL, lblR);
function updateLabels() {
  const lbl = (side) => { const k = cmp.shown[side] || cmp[side]; return IMAGES[k].label + (k !== cmp[side] ? ' (zoom)' : ''); };
  lblL.textContent = lbl('left');
  lblR.textContent = lbl('right');
  lblL.style.display = cmp.on ? '' : 'none';
}
function clip() {
  const size = map.getSize();
  const nw = map.containerPointToLayerPoint([0, 0]);
  const se = map.containerPointToLayerPoint(size);
  const x = nw.x + size.x * cmp.x;
  map.getPane('imgL').style.clip = cmp.on ? `rect(${nw.y}px, ${x}px, ${se.y}px, ${nw.x}px)` : '';
  map.getPane('imgR').style.clip = cmp.on ? `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${x}px)` : '';
  $('#swipe').style.left = `${cmp.x * 100}%`;
  $('#swipe').classList.toggle('off', !cmp.on);
  lblL.style.left = '12px';
  lblL.style.right = 'auto';
  lblR.style.right = '60px';
  lblL.style.maxWidth = lblR.style.maxWidth = `${Math.max(80, size.x * 0.45)}px`;
}
map.on('move zoom resize viewreset', clip);
map.on('zoomend', () => {
  if (map.getZoom() < ORTO_ZOOM) cmp.manual = {};
  for (const side of ['left', 'right']) if (shownKey(side) !== cmp.shown[side]) setImage(side);
  clip();
});

// secciones del desplegable del comparador (las claves de IMAGES ya van en este orden)
const imgGroup = (k) => (k === 'none' ? 'Mapa base' : IMAGES[k].geo ? 'Cartografía' : IMAGES[k].tiles || IMAGES[k].wms ? 'Ortofotos' : k.endsWith('_swir') ? 'Falso color (recubrimiento)' : 'Imágenes de satélite');
for (const side of ['left', 'right']) {
  const sel = $(`#cmp-${side}`);
  const groups = {};
  for (const [k, v] of Object.entries(IMAGES)) {
    (groups[imgGroup(k)] ||= []).push(`<option value="${k}" data-a="${esc(v.a)}" data-b="${esc(v.b)}">${esc(NARROW && v.short ? v.short : v.label)}</option>`);
  }
  sel.innerHTML = Object.entries(groups).map(([g, o]) => `<optgroup label="${g}">${o.join('')}</optgroup>`).join('');
  sel.value = cmp[side];
  sel.onchange = () => { cmp[side] = sel.value; cmp.manual[side] = map.getZoom() >= ORTO_ZOOM; setImage(side); clip(); };
  // en móvil el menú ocupa el ancho de la barra del comparador
  enhanceSelect(sel, { cls: 'cmp', label: sel.closest('label').querySelector('.cmp-cap'), alignTo: () => (MOBILE.matches ? $('#compare-bar') : null) });
}
$('#cmp-toggle').onclick = (e) => {
  cmp.on = !cmp.on;
  e.target.setAttribute('aria-pressed', cmp.on);
  if (cmp.layers.left) cmp.on ? cmp.layers.left.addTo(map) : map.removeLayer(cmp.layers.left);
  updateLabels();
  clip();
};
{
  const handle = $('#swipe .handle');
  let drag = false;
  handle.addEventListener('pointerdown', (e) => { drag = true; handle.setPointerCapture(e.pointerId); map.dragging.disable(); });
  handle.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = $('#map').getBoundingClientRect();
    cmp.x = Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / r.width));
    clip();
  });
  const end = () => { drag = false; map.dragging.enable(); };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
  // con teclado: la barra es un control deslizante (←/→ mueven un 5 %, Inicio/Fin a los extremos)
  Object.assign(handle, { tabIndex: 0 });
  handle.setAttribute('role', 'slider');
  handle.setAttribute('aria-label', 'Posición de la barra del comparador');
  handle.setAttribute('aria-valuemin', 2);
  handle.setAttribute('aria-valuemax', 98);
  const sync = () => { handle.setAttribute('aria-valuenow', Math.round(cmp.x * 100)); handle.setAttribute('aria-valuetext', `${Math.round(cmp.x * 100)} % desde la izquierda`); };
  sync();
  map.on('move zoom resize', sync);
  handle.addEventListener('pointerup', sync);
  handle.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -0.05, ArrowDown: -0.05, ArrowRight: 0.05, ArrowUp: 0.05 }[e.key];
    if (step === undefined && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault(); e.stopPropagation();
    cmp.x = e.key === 'Home' ? 0.02 : e.key === 'End' ? 0.98 : Math.max(0.02, Math.min(0.98, cmp.x + step));
    clip(); sync();
  });
}
setImage('left');
setImage('right');
clip();

// --- capa temática
const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
const ctx = canvas.getContext('2d');
const theme = { key: 'none', opacity: 0.75, scope: 'all', insideOnly: true };
// filtro por municipio: índice (1-based) en meta.municipios, como la capa G.mun; 0 = todos
const munF = { idx: 0, name: null, layers: [] };
let themeLayer = null;
let themeSeq = 0; // la última capa pedida gana (si se cambia de capa mientras se descarga otra)
// capas de la rejilla que necesita el tema con los filtros actuales
const themeNeeds = (t) => [...t.layers, ...(t.inside || theme.insideOnly ? ['inside'] : []),
  ...(theme.scope === 'public' ? ['owner'] : []), ...(theme.scope === 'pn' ? ['pn'] : []), ...(munF.idx ? ['mun'] : [])];
// indicador de carga en la fila de la capa (lista de capas de la pestaña Mapa)
function layerBusy(key) {
  document.querySelectorAll('.layer-opt').forEach((x) => {
    const on = x.dataset.k === key;
    x.classList.toggle('loading', on);
    if (on) x.setAttribute('aria-busy', 'true'); else x.removeAttribute('aria-busy');
  });
}
function renderTheme() {
  const seq = ++themeSeq;
  // los parajes del CEAM y sus etiquetas solo se ven con la capa Criterio CEAM
  vecOn.ceam = theme.key === 'ceam';
  syncVec();
  if (themeLayer) { map.removeLayer(themeLayer); themeLayer = null; }
  const t = THEMES[theme.key];
  const wait = t && needLayers(themeNeeds(t));
  layerBusy(wait ? theme.key : null);
  if (!wait) return drawTheme(t);
  $('#legend').style.display = '';
  $('#legend').innerHTML = `<h3 class="lg-title">${t.name}</h3><p class="muted lg-loading" role="status">Cargando la capa…</p>`;
  return wait.then(() => { if (seq === themeSeq) { layerBusy(null); drawTheme(t); } }, (e) => {
    if (seq !== themeSeq) return;
    layerBusy(null);
    console.error(e);
    $('#legend').innerHTML = `<h3 class="lg-title">${t.name}</h3><p class="muted" role="alert">No se pudo cargar la capa. Comprueba la conexión.</p>
      <button type="button" class="chip lg-retry">Reintentar</button>`;
    $('#legend .lg-retry').onclick = () => renderTheme();
  });
}
function drawTheme(t) {
  renderLegend();
  if (!t) return;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const inside = t.inside || theme.insideOnly;
  for (let i = 0; i < N; i++) {
    if (inside && !G.inside[i]) continue;
    if (theme.scope === 'public' && !PUBLIC(G.owner[i])) continue;
    if (theme.scope === 'pn' && !G.pn[i]) continue;
    if (munF.idx && G.mun[i] !== munF.idx) continue;
    let c = t.color(i);
    if (!c) continue;
    if (typeof c === 'string') c = hex(c);
    d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  themeLayer = L.imageOverlay(canvas.toDataURL(), bounds, {
    pane: 'theme', opacity: theme.opacity, className: 'pixelated',
    attribution: F.attrib || '© Unión Europea, Copernicus EMS · ICV/GVA · IGME-CSIC · MITECO · Copernicus DEM',
  }).addTo(map);
}
function renderLegend() {
  const t = THEMES[theme.key];
  const el = $('#legend');
  el.style.display = t ? '' : 'none';
  if (t) el.innerHTML = `<h3 class="lg-title">${t.name}</h3>${t.legend()}`;
}

// --- vectores
const vec = {
  perimetro: L.geoJSON(perimetro, { pane: 'vec', style: { color: '#111', weight: 1.6, fill: false, dashArray: '1 0' } }),
  montes: L.geoJSON(montes, { pane: 'vec', style: (f) => ({ color: f.properties.owner === 4 ? '#e08214' : '#08519c', weight: 2, fillOpacity: 0, }) }),
  parque: L.geoJSON(parque, { pane: 'vec', style: { color: '#1b7837', weight: 2.2, dashArray: '6 5', fill: false } }),
  incendios: L.geoJSON(incendios, {
    pane: 'vec',
    style: (f) => ({ color: '#7f0000', weight: 1, fillColor: '#ef6548', fillOpacity: 0.12 + Math.min(0.3, (f.properties.anyo - 1993) / 100) }),
  }),
  municipios: L.geoJSON(municipios, {
    pane: 'vec',
    style: { color: '#5b5b5b', weight: 1.4, dashArray: '4 3', fill: false },
    // solo se etiquetan los municipios afectados; el mapa base ya nombra el resto
    onEachFeature: (f, l) => f.properties.ha_quemadas && l.bindTooltip(
      `${f.properties.nom_mun}<br><small>${fmt(f.properties.ha_quemadas)} ha quemadas</small>`,
      { permanent: true, direction: 'center', className: 'mun-label hit' }),
  }),
};
vec.ceam = L.geoJSON(ceamZonas, {
  pane: 'vec',
  pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 7, color: '#fff', weight: 2, fillColor: CEAM_TAG[f.properties.ceam][0], fillOpacity: 1 })
    .bindTooltip(`${f.properties.nombre}<br><small>CEAM: ${CEAM_TAG[f.properties.ceam][1]}</small>`,
      { permanent: true, direction: 'right', offset: [8, 0], className: 'ceam-label' }),
});
const vecOn = { perimetro: true, montes: true, parque: HAS_PN, incendios: false, municipios: false, ceam: false };
function syncVec() { for (const k in vec) vecOn[k] ? vec[k].addTo(map) : map.removeLayer(vec[k]); }
syncVec();

// ------------------------------------------------------------------ consulta por punto
function pip(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inFeature(pt, g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.some((p) => pip(pt, p[0]) && !p.slice(1).some((h) => pip(pt, h)));
}
const P0 = L.CRS.EPSG3857.project(bounds.getSouthWest());
const P1 = L.CRS.EPSG3857.project(bounds.getNorthEast());
function pixelAt(latlng) {
  const p = L.CRS.EPSG3857.project(latlng);
  const x = Math.floor(((p.x - P0.x) / (P1.x - P0.x)) * W);
  const y = Math.floor(((P1.y - p.y) / (P1.y - P0.y)) * H);
  return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x;
}
let marker = null;
function closeInfo() {
  const el = $('#info');
  const back = el.contains(document.activeElement);
  el.classList.add('hidden');
  document.body.classList.remove('info-open');
  if (marker) { map.removeLayer(marker); marker = null; }
  if (typeof seedClearSingle === 'function') seedClearSingle();   // «Ver en el mapa» (dónde recoger semilla)
  if (back) map.getContainer().focus();
}
function queryPoint(ll, byKeyboard = false) {
  const i = pixelAt(ll);
  if (i < 0) { // fuera de la zona cartografiada: se cierra la ficha anterior
    if (!$('#info').classList.contains('hidden')) closeInfo();
    announce('Punto fuera del área cartografiada de este incendio.');
    return;
  }
  if (marker) marker.setLatLng(ll); else marker = L.circleMarker(ll, { radius: 6, color: '#fff', weight: 2, fillColor: '#111', fillOpacity: 1, pane: 'vec' }).addTo(map);
  showInfo(i, ll, byKeyboard);
}
// móvil: el primer toque en el mapa con la hoja abierta solo la minimiza (no abre una ficha)
let swallowMapClick = false;
map.on('click', (e) => {
  if (swallowMapClick) { swallowMapClick = false; return; }
  queryPoint(e.latlng);
});
// accesibilidad: el mapa se maneja con teclado (flechas para moverse, + y − para el zoom) e Intro consulta el centro
{
  const mc = map.getContainer();
  mc.setAttribute('role', 'application');
  mc.setAttribute('aria-roledescription', 'mapa');
  mc.setAttribute('aria-label', `Mapa del incendio. Flechas para moverte, + y − para el zoom, Intro para consultar el punto central. Los mismos datos están en texto en las pestañas Resumen y Plan.`);
  mc.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target !== mc) return;
    e.preventDefault();
    queryPoint(map.getCenter(), true);
  });
}

// texto de las píldoras: negro o blanco, el que tenga más contraste con el fondo (WCAG)
const lum = (c) => c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, j) => a + v * [0.2126, 0.7152, 0.0722][j], 0);
function pill(color, text) {
  const c = typeof color === 'string' ? hex(color) : color;
  const L0 = lum(c);
  const dark = (L0 + 0.05) / (lum([17, 17, 17]) + 0.05) >= 1.05 / (L0 + 0.05);
  return `<span class="pill" style="background:rgb(${c});color:${dark ? '#111' : '#fff'}">${text}</span>`;
}
// capas que lee la ficha del punto (y la sección «Dónde recoger semilla»: pot, sub, elev)
const POINT_LAYERS = ['inside', 'sev', 'owner', 'veg', 'sub', 'pot', 'act', 'eros', 'feas', 'slope', 'elev', 'dnbr', 'ndvi_b', 'ndvi_a',
  'ndvi_n', 'dndmi', 'mun', ...(HAS_PN ? ['pn'] : []), ...(F.hideCeam ? [] : ['ceam', 'recov'])];
let infoSeq = 0;
function openInfo(html) {
  const el = $('#info');
  el.innerHTML = html;
  el.classList.remove('hidden');
  el.scrollTop = 0;
  document.body.classList.add('info-open');
  $('.close', el).onclick = closeInfo;
}
// la primera consulta descarga las capas que faltan (en paralelo) y después pinta la ficha
function showInfo(i, ll, byKeyboard = false) {
  const seq = ++infoSeq;
  const head = `<button type="button" class="close" aria-label="Cerrar la ficha del punto">×</button>`;
  const wait = needLayers(POINT_LAYERS, (n, tot) => {
    const p = $('#info .info-loading');
    if (p && seq === infoSeq) p.textContent = `Descargando los datos del punto (${n} de ${tot} capas)…`;
  });
  if (!wait) return renderInfo(i, ll, byKeyboard);
  openInfo(`${head}<h3 id="info-title" tabindex="-1">Punto consultado</h3><small>${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}</small>
    <p class="muted info-loading" role="status">Descargando los datos del punto…</p>`);
  if (byKeyboard) $('#info-title').focus();
  const live = () => seq === infoSeq && !$('#info').classList.contains('hidden');
  wait.then(() => { if (live()) renderInfo(i, ll, byKeyboard); }, (e) => {
    if (!live()) return;
    console.error(e);
    openInfo(`${head}<h3 id="info-title" tabindex="-1">Punto consultado</h3><p class="muted" role="alert">No se pudieron cargar los datos del punto. Comprueba la conexión y vuelve a pulsar el mapa.</p>`);
  });
}
function renderInfo(i, ll, byKeyboard) {
  const pt = [ll.lng, ll.lat];
  const monte = montes.features.find((f) => inFeature(pt, f.geometry));
  const fuegos = incendios.features.filter((f) => inFeature(pt, f.geometry)).map((f) => f.properties.anyo).sort();
  const inside = !!G.inside[i];
  const v = G.veg[i], p = G.pot[i], a = G.act[i], o = G.owner[i], s = G.sev[i], e = G.eros[i];
  const nd = (k) => fmt((G[k][i] - 100) / 100, 2);
  // fuera de la huella de las imágenes Sentinel-2 los tres NDVI valen exactamente 0 (código 100): sin datos
  const noImg = G.ndvi_b[i] === 100 && G.ndvi_a[i] === 100 && G.ndvi_n[i] === 100;
  const pi = POT_INFO[p] || POT_INFO[7];
  const ai = ACT_INFO[a];
  const rows = [
    ['Estado', inside ? `Dentro del área quemada · ${pill(C.sev[s] || '#999', 'Severidad ' + (C.sevLbl[s] || 's/d').toLowerCase())}` : `Fuera del área quemada (${F.ems})`],
    ['dNBR', noImg ? 'sin datos (fuera de las imágenes de satélite)' : `${fmt((G.dnbr[i] - 100) / 100, 2)}`],
    ['NDVI', noImg ? 'sin datos' : `${nd('ndvi_b')} antes → ${nd('ndvi_a')} después → ${nd('ndvi_n')} ahora`],
    ['Vegetación antes', v ? `${pill(C.veg[v], leg.veg[v])}${wikiParts(leg.veg[v]).length ? `<br><small>${wikiNames(leg.veg[v])}</small>` : ''}` : 's/d'],
    ['Propiedad', o ? `${pill(C.owner[o], leg.owner[o])}${monte ? `<br><small>${[String(monte.properties.denominacion || '').trim(), String(monte.properties.num_up || '').trim() && `nº ${String(monte.properties.num_up).trim()}`, monte.properties.municipio].filter(Boolean).join(' · ')}</small>` : ''}` : 'No catalogado como monte público (probablemente privado)'],
    ['Municipio', G.mun[i] ? meta.municipios[G.mun[i] - 1] : 's/d'],
    ...(HAS_PN ? [[PARK_SHORT, G.pn[i] ? `Sí · ${F.park}` : 'No']] : []),
    ['Tipo de suelo', leg.sub[G.sub[i]] || 's/d'],
    ['Altitud · pendiente', `${fmt(G.elev[i] * (meta.elev_step || 5) + (meta.elev_offset || 0))} m · ${fmt(G.slope[i])} %`],
    ['Incendios previos', fuegos.length ? fuegos.join(', ') : `Ninguno desde ${F.firesFrom}`],
    [`Sequedad ${month(SC.abril)} → ${month(SC.antes)}`, G.dndmi[i] ? `NDMI ${fmt((G.dndmi[i] - 100) / 100, 2)}` : 's/d'],
    ...(!F.hideCeam && G.ceam[i] ? [['Criterio CEAM', `${pill(C.ceam[G.ceam[i]], leg.ceam[G.ceam[i]])}<br><small>Cobertura vegetal estimada: ${fmt(G.recov[i])} % (${CEAM_DATE}). El CEAM lo evalúa a 1–2 años del incendio.</small>`]] : []),
  ];
  let html = `<button type="button" class="close" aria-label="Cerrar la ficha del punto">×</button><h3 id="info-title" tabindex="-1">${inside ? 'Punto afectado' : 'Punto consultado'}</h3><small>${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}</small>`;
  html += `<dl>${rows.map(([k, x]) => `<dt>${k}</dt><dd>${x}</dd>`).join('')}</dl>`;
  if (p) {
    html += `<div class="act"><b>Debería haber:</b> ${pill(C.pot[p], pi.corto)}${wikiParts(pi.corto).length ? ` <small>${wikiNames(pi.corto)}</small>` : ''}<br><small>${pi.codigo ? `Serie ${pi.codigo}: ` : ''}${pi.serie}</small>
      ${pi.especies ? `<p><b>Especies que la definen</b>${pi.especiesNota ? ` (${pi.especiesNota})` : ''}: <span class="species">${wikiSpecies(pi.especies)}</span></p>` : ''}
      <small class="muted">Mapa de Series de Vegetación (MITECO); especies según la memoria de 2011. Ver Fuentes.</small></div>`;
  }
  if (inside && FOREST(v)) {
    html += `<div class="act"><b>Viabilidad de recuperar la vegetación potencial:</b> <span class="score">${G.feas[i]}</span>/100</div>`;
    if (e >= 3) html += `<div class="act" style="border-left:3px solid ${C.eros[e]}"><b>⚠ ${EMERG.corto}</b> (riesgo ${leg.eros[e].toLowerCase()})<ul>${EMERG.como.map((x) => `<li>${x}</li>`).join('')}</ul></div>`;
    if (ai && a !== 5) html += `<div class="act" style="border-left:3px solid ${C.act[a]}"><b>${ai.corto}</b><p>${ai.que}</p><ul>${ai.como.map((x) => `<li>${x}</li>`).join('')}</ul></div>`;
  }
  openInfo(html);
  // lectores de pantalla: se anuncia la ficha; con teclado, el foco va a la ficha y al cerrarla vuelve al mapa
  announce(`Ficha del punto: ${inside ? 'dentro del área quemada' : 'fuera del área quemada'}${G.mun[i] ? `, ${meta.municipios[G.mun[i] - 1]}` : ''}.`);
  if (byKeyboard) $('#info-title').focus();
}
// región viva (oculta) para avisos a lectores de pantalla
function announce(msg) {
  let r = $('#sr-live');
  if (!r) document.body.insertAdjacentHTML('beforeend', '<div id="sr-live" class="sr-only" aria-live="polite"></div>'), r = $('#sr-live');
  r.textContent = '';
  setTimeout(() => (r.textContent = msg), 50);
}

// ------------------------------------------------------------------ pestañas
// patrón ARIA de pestañas: tablist/tab/tabpanel, foco itinerante y flechas ←/→, Inicio/Fin
{
  const tabs = [...document.querySelectorAll('.tabs [role=tab]')];
  $('.tabs').setAttribute('aria-label', 'Secciones');
  const select = (b, focus = false) => {
    for (const x of tabs) {
      const on = x === b;
      x.classList.toggle('active', on);
      x.setAttribute('aria-selected', on);
      x.tabIndex = on ? 0 : -1;
      $(`#tab-${x.dataset.tab}`).classList.toggle('active', on);
    }
    if (focus) b.focus();
  };
  for (const b of tabs) {
    const p = $(`#tab-${b.dataset.tab}`);
    b.id = `tabbtn-${b.dataset.tab}`;
    b.type = 'button';
    b.setAttribute('aria-controls', p.id);
    p.setAttribute('role', 'tabpanel');
    p.setAttribute('aria-labelledby', b.id);
    p.tabIndex = 0; // el panel tiene scroll propio: debe poder enfocarse para desplazarlo con teclado
    b.onclick = () => select(b);
    b.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(b);
      const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (j === undefined) return;
      e.preventDefault();
      select(tabs[(j + tabs.length) % tabs.length], true);
    });
  }
  select(tabs.find((b) => b.classList.contains('active')) || tabs[0]);
}
// enlace "saltar" al principio de la página (visible solo al enfocarlo con el teclado)
document.body.insertAdjacentHTML('afterbegin', '<a class="skip-link" href="#tabbtn-resumen">Saltar a los datos del incendio</a>');
$('.skip-link').addEventListener('click', (e) => { e.preventDefault(); $('.tabs [aria-selected=true]').focus(); });
// ficha del punto y leyenda: regiones con nombre; la ficha se cierra con Escape
{
  const info = $('#info');
  info.setAttribute('role', 'region');
  info.setAttribute('aria-labelledby', 'info-title');
  info.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('.close', info)?.click(); });
  const lg = $('#legend');
  lg.setAttribute('role', 'region');
  lg.setAttribute('aria-label', 'Leyenda de la capa');
  lg.tabIndex = 0;
  lg.addEventListener('click', (e) => {
    if (e.target.closest('a.wk')) { e.stopPropagation(); return; } // enlace a Wikipedia: no despliega ni filtra nada
    const b = e.target.closest('.pot-tg'); if (b) togglePotRow(b);
  });
  L.DomEvent.disableClickPropagation(lg);
  L.DomEvent.disableScrollPropagation(lg);
}

// --- Resumen (summary.js). Cada index.html ya lo trae prerenderizado (scripts/prerender_summary.mjs) con su huella en
// data-prerender: si coincide con la del HTML que sale de los datos y el código actuales, no se toca (sin parpadeo ni saltos);
// si no (datos o código nuevos sin volver a prerenderizar, o falta el prerenderizado), se pinta de nuevo.
{
  const el = $('#tab-resumen');
  const html = SUM.summaryHtml({ S, F, leg, POT_INFO, ceamZonas });
  if (el.dataset.prerender !== SUM.summaryHash(html)) {
    el.innerHTML = html;
    el.dataset.prerender = 'runtime';
  }
}

// --- Mapa (capas)
{
  const opts = { none: NO_THEME, ...THEMES };
  const munList = Object.entries(S.municipios || {}).filter(([, v]) => v.total > 0).sort((a, b) => b[1].total - a[1].total);
  $('#tab-capas').innerHTML = `
    <h2 id="mun-lbl">Municipio</h2>
    <select id="mun-sel">
      <option value="" data-a="Todos los municipios" data-b="${munList.length} municipios · ${ha(S.grid_ha)}">Todos los municipios</option>
      ${munList.map(([n, v]) => `<option value="${esc(n)}" data-a="${esc(n)}" data-b="${ha(v.total)}">${esc(n)} · ${ha(v.total)}</option>`).join('')}
    </select>
    <p id="mun-note" class="muted" role="status" hidden></p>
    <div id="mun-card"></div>
    <h2>Capa de análisis</h2>
    <div class="layer-list">${Object.entries(opts).map(([k, t]) => `
      <label class="layer-opt ${k === theme.key ? 'active' : ''}" data-k="${k}">
        <input type="radio" name="theme" value="${k}" ${k === theme.key ? 'checked' : ''}>
        <div><b>${t.name}</b><small class="muted">${t.desc}</small></div>
      </label>`).join('')}</div>
    <div class="row"><label>Opacidad <input type="range" id="op" min="0" max="1" step="0.05" value="${theme.opacity}"></label></div>
    <h3>Mostrar solo</h3>
    <div class="seg" id="scope">
      <button class="chip on" data-s="all">Todo</button>
      <button class="chip" data-s="public">Monte público</button>
      ${HAS_PN ? `<button class="chip" data-s="pn">${PARK_SHORT}</button>` : ''}
    </div>
    <div class="row"><label><input type="checkbox" id="insideOnly" checked> Solo dentro del área quemada</label></div>
    <h2>Límites</h2>
    <div class="row" style="flex-direction:column;align-items:flex-start;gap:6px">
      <label><input type="checkbox" data-v="perimetro" checked> Área quemada (Copernicus EMS)</label>
      <label><input type="checkbox" data-v="montes" checked> Montes de utilidad pública <span class="sw" style="background:#08519c"></span></label>
      ${HAS_PN ? `<label><input type="checkbox" data-v="parque" checked> ${PARK_SHORT} ${F.park} <span class="sw" style="background:#1b7837"></span></label>` : ''}
      <label><input type="checkbox" data-v="municipios"> Términos municipales <span class="sw" style="background:#5b5b5b"></span></label>
      <label><input type="checkbox" data-v="incendios"> Incendios ${FIRES_RANGE} <span class="sw" style="background:#ef6548"></span></label>
    </div>
    <h2>Imágenes</h2>
    <p class="muted">Usa los selectores de la parte superior del mapa y arrastra la barra central para comparar.
    El <b>falso color</b> (SWIR-NIR-rojo) muestra lo quemado en rojo oscuro y la vegetación viva en verde.</p>
    <div class="seg">
      ${F.presets.map(([p, l]) => `<button class="chip" data-p="${p}">${l}</button>`).join('')}
    </div>
  `;
  document.querySelectorAll('input[name=theme]').forEach((r) => (r.onchange = () => {
    theme.key = r.value;
    document.querySelectorAll('.layer-opt').forEach((x) => x.classList.toggle('active', x.dataset.k === r.value));
    renderTheme();
  }));
  $('#op').oninput = (e) => { theme.opacity = +e.target.value; themeLayer?.setOpacity(theme.opacity); };
  document.querySelectorAll('#scope .chip').forEach((b) => (b.onclick = () => {
    theme.scope = b.dataset.s;
    document.querySelectorAll('#scope .chip').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    renderTheme();
  }));
  $('#insideOnly').onchange = (e) => { theme.insideOnly = e.target.checked; renderTheme(); };
  document.querySelectorAll('[data-v]').forEach((c) => (c.onchange = () => { vecOn[c.dataset.v] = c.checked; syncVec(); }));
  document.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => {
    const [l, r] = b.dataset.p.split('|');
    Object.assign(cmp, { left: l, right: r, manual: map.getZoom() >= ORTO_ZOOM ? { left: true, right: true } : {} });
    $('#cmp-left').value = l; $('#cmp-right').value = r;
    if (!cmp.on) $('#cmp-toggle').click();
    setImage('left'); setImage('right'); clip();
  }));
}

// --- filtro por municipio: solo se pinta su término, se atenúa el resto y se resume lo que ardió en él
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
function munCard() {
  const el = $('#mun-card');
  if (!munF.idx) { el.innerHTML = ''; return; }
  let tot = 0, forest = 0, pub = 0;
  const sev = {}, veg = {}, act = {};
  const { mun: cm, veg: cv, owner: co, sev: cs, act: ca } = TB.cols;
  for (let j = 0; j < TB.len; j++) { // tabla de superficies (solo área quemada): n píxeles por fila
    if (cm[j] !== munF.idx) continue;
    const n = TB.n ? TB.n[j] : 1;
    tot += n;
    if (FOREST(cv[j])) forest += n;
    if (PUBLIC(co[j])) pub += n;
    sev[cs[j]] = (sev[cs[j]] || 0) + n;
    veg[cv[j]] = (veg[cv[j]] || 0) + n;
    act[ca[j]] = (act[ca[j]] || 0) + n;
  }
  const h = (n) => n * PIX_HA;
  const pct = (n) => (tot ? `${fmt((n / tot) * 100)} %` : '—');
  const obj = (o, lbl, keys = Object.keys(o)) => Object.fromEntries(keys.filter((k) => o[k] && lbl[k]).map((k) => [lbl[k], h(o[k])]));
  const vegTop = Object.keys(veg).filter((k) => +k).sort((a, b) => veg[b] - veg[a]).slice(0, 3);
  const actLbl = Object.fromEntries(Object.entries(ACT_INFO).map(([k, v]) => [k, v.corto]));
  const actKeys = Object.keys(act).filter((k) => +k && +k !== 5).sort((a, b) => act[b] - act[a]);
  const feat = municipios.features.find((f) => f.properties.nom_mun === munF.name);
  const where = feat?.properties.comarca;
  el.innerHTML = `<div class="mun-card">
    <div class="mun-head"><div><b>${esc(munF.name)}</b>${where ? `<small class="muted">${esc(where)}</small>` : ''}</div>
      <button type="button" class="chip" id="mun-clear">Quitar filtro</button></div>
    <div class="kpis">
      <div class="kpi accent"><b>${ha(h(tot))}</b><span>quemadas en el término</span></div>
      <div class="kpi"><b>${ha(h(forest))}</b><span>de ellas forestales (${pct(forest)})</span></div>
      <div class="kpi"><b>${ha(h(pub))}</b><span>monte público (${pct(pub)})</span></div>
      <div class="kpi"><b>${ha(h(tot - pub))}</b><span>sin catalogar, sobre todo privado (${pct(tot - pub)})</span></div>
    </div>
    <h3>Severidad</h3>${bars(obj(sev, C.sevLbl, ['1', '2', '3', '4', '5']), byLabel(C.sevLbl, C.sev))}
    <h3>Qué había antes</h3>${bars(obj(veg, leg.veg, vegTop), byLabel(leg.veg, C.veg))}
    ${actKeys.length ? `<h3>Actuación recomendada</h3>${bars(obj(act, actLbl, actKeys), byLabel(actLbl, C.act))}` : ''}
    <p class="muted">Superficie vista quemada por satélite dentro del término; el reparto oficial puede variar. Pulsa el mapa para ver la ficha de cada punto.</p>
  </div>`;
  $('#mun-clear').onclick = () => { setMun(null); $('#mun-sel-btn')?.focus(); };
}
function setMun(name, { fit = true } = {}) {
  const note = $('#mun-note');
  if (note) note.hidden = true;
  const idx = name ? meta.municipios.indexOf(name) + 1 : 0;
  munF.idx = idx; munF.name = idx ? name : null;
  munF.layers.forEach((l) => map.removeLayer(l));
  munF.layers = [];
  const feat = idx && municipios.features.find((f) => f.properties.nom_mun === name);
  if (feat) {
    const line = L.geoJSON(feat, { pane: 'vec', interactive: false, style: { color: '#111', weight: 3.2, fill: false } });
    const halo = L.geoJSON(feat, { pane: 'vec', interactive: false, style: { color: '#fff', weight: 6, opacity: 0.8, fill: false } });
    // máscara: el mundo con el término como agujero, para atenuar todo lo de fuera
    const polys = feat.geometry.type === 'Polygon' ? [feat.geometry.coordinates] : feat.geometry.coordinates;
    const holes = polys.map((p) => p[0].map(([x, y]) => [y, x]));
    const mask = L.polygon([[[-89, -179], [-89, 179], [89, 179], [89, -179]], ...holes],
      { pane: 'mask', interactive: false, stroke: false, fillColor: '#fff', fillOpacity: 0.45 });
    munF.layers = [mask, halo, line];
    munF.layers.forEach((l) => l.addTo(map));
    if (fit) map.fitBounds(line.getBounds().pad(0.05), MOBILE.matches ? { paddingTopLeft: [0, 60], paddingBottomRight: [0, innerHeight * 0.42] } : {});
  }
  const sel = $('#mun-sel');
  if (sel && sel.value !== (munF.name || '')) sel.value = munF.name || '';
  renderTheme();
  munCard();
  history.replaceState(null, '', munF.name ? `#municipio=${encodeURIComponent(munF.name)}` : location.pathname + location.search);
  announce(munF.name ? `Mapa filtrado: solo el término municipal de ${munF.name}.` : 'Mapa sin filtro de municipio: se muestran todos.');
}
$('#mun-sel').addEventListener('change', (e) => setMun(e.target.value || null));
enhanceSelect($('#mun-sel'), { cls: 'wide mun', label: $('#mun-lbl') });
// #municipio=… en la URL (enlace compartible); los demás anclajes (#autor, #tabbtn-…) no tocan el filtro
function munFromHash() {
  const m = location.hash.match(/(?:^#|&)municipio=([^&]*)/);
  if (!m) return null;
  let q;
  try { q = norm(decodeURIComponent(m[1].replace(/\+/g, ' '))); } catch { return null; }
  return Object.keys(S.municipios || {}).find((n) => norm(n) === q) || null;
}
// sincroniza con el ancla al cambiarla a mano o con atrás/adelante: sin #municipio= se quita el filtro; un nombre
// que no está en este incendio se avisa (sin cambiar el filtro)
function syncMunHash() {
  if (!/(?:^#|&)municipio=/.test(location.hash)) {
    if (munF.name && !/^#(autor|correcciones|series-incendio|tabbtn-)/.test(location.hash)) setMun(null, { fit: false });
    return;
  }
  const n = munFromHash();
  if (n) { if (n !== munF.name) setMun(n); return; }
  announce('Ese municipio no tiene superficie quemada en este incendio.');
  const box = $('#mun-note');
  if (box) { box.hidden = false; box.textContent = 'El municipio del enlace no aparece en este incendio: se muestran todos.'; }
}
addEventListener('hashchange', syncMunHash);

// --- Plan
// Precios unitarios: Tarifas forestales de la Junta de Extremadura, actualización 2024
// (precios de ejecución material). La Generalitat Valenciana no publica su tabla unitaria.
const TARIFA = 'Tarifas forestales Junta de Extremadura 2024';
const DESGLOSE = {
  emerg: [['C.4.06', 'Corta y apilado de árboles y restos formando fajinas cada 10 m', '1 ha', 2203.64]],
  1: [['G.2.09', 'Parcela de inventario con GPS (1 cada 10 ha, 3 campañas)', '0,3 ud', 0.3 * 55.64]],
  2: [
    ['C.1.01', 'Apertura de hoyo manual, pendiente <50 %, <700 hoyos/ha', '500 hoyos', 0.5 * 2239.42],
    ['C.2.21', 'Planta de Quercus en envase y plantación, con 20 % de reposición de marras', '500 ud', 500 * 2.24],
    ['C.3.87', 'Protector de malla rígida 90 mm × 60 cm colocado', '500 ud', 500 * 1.77],
  ],
  3: [
    ['C.1.02', 'Apertura de hoyo manual, pendiente <50 %, >700 hoyos/ha', '1.000 hoyos', 2035.60],
    ['C.2.21 / C.2.22', 'Planta de Quercus u otras frondosas y plantación, con 20 % de marras', '1.000 ud', 1000 * 2.24],
    ['C.3.87', 'Protector de malla rígida 90 mm × 60 cm colocado', '1.000 ud', 1000 * 1.77],
    ['C3.118', 'Un riego de apoyo el primer verano (distancia <3 km)', '1.000 plantas', 917.67],
  ],
  4: [],
};
const RECARGO = {
  pem: { f: 1, lbl: 'Ejecución material (solo tarifa)' },
  vaersa: { f: 1.0747, lbl: 'Encargo a VAERSA (+5,16 % GG +2,31 % CI, sin IVA)' },
  licita: { f: 1.19 * 1.21, lbl: 'Contrato licitado (+13 % GG +6 % BI, +21 % IVA)' },
};
const plan = {
  scope: 'mixto',
  cost: { emerg: EMERG.coste, 1: ACT_INFO[1].coste, 2: ACT_INFO[2].coste, 3: ACT_INFO[3].coste, 4: ACT_INFO[4].coste },
  budget: F.plan.budget,
  recargo: F.recargo || 'vaersa',
};
if (F.sinVaersa) delete RECARGO.vaersa;
function planAreas() {
  const r = { emerg: 0, 1: 0, 2: 0, 3: 0, 4: 0 }; // píxeles; al final, ha
  const { owner: co, eros: ce, act: ca } = TB.cols;
  for (let j = 0; j < TB.len; j++) { // tabla de superficies (solo área quemada)
    const n = TB.n ? TB.n[j] : 1;
    const pub = PUBLIC(co[j]);
    const longTerm = plan.scope === 'todo' || pub;
    const emerg = plan.scope !== 'publico' || pub;
    if (emerg && ce[j] >= 3) r.emerg += n;
    const a = ca[j];
    if (longTerm && a >= 1 && a <= 4) r[a] += n;
  }
  for (const k in r) r[k] *= PIX_HA;
  return r;
}
function renderPlan() {
  const A = planAreas();
  const rows = [['emerg', EMERG.corto], [1, ACT_INFO[1].corto], [2, ACT_INFO[2].corto], [3, ACT_INFO[3].corto], [4, ACT_INFO[4].corto]].map(([k, n]) => [k, n, F.plan.when[k]]);
  let total = 0;
  const body = rows.map(([k, name, when]) => {
    const t = A[k] * plan.cost[k] * RECARGO[plan.recargo].f;
    total += t;
    const sw = k === 'emerg' ? C.eros[4] : C.act[k];
    return `<tr><td><span class="sw" style="display:inline-block;background:${sw};vertical-align:-1px"></span> ${name}<br><small class="muted">${when}</small></td>
      <td>${fmt(A[k])}</td><td><input type="number" min="0" step="100" data-c="${k}" value="${plan.cost[k]}" aria-label="€/ha · ${name}"></td><td>${eur(t)}</td></tr>`;
  }).join('');
  const pct = Math.min(100, (plan.budget / total) * 100);
  // al recalcular se rehace la tabla: recordar qué control tenía el foco para devolvérselo (teclado)
  const ae = document.activeElement;
  const refocus = ae && $('#plan-table').contains(ae) ? (ae.dataset.c ? `[data-c="${ae.dataset.c}"]` : ae.id ? `#${ae.id}` : null) : null;
  $('#plan-table').innerHTML = `<table><thead><tr><th>Actuación</th><th>ha</th><th>€/ha</th><th>Coste</th></tr></thead>
    <tbody>${body}</tbody><tfoot><tr><td>Total</td><td></td><td></td><td>${eur(total)}</td></tr></tfoot></table>
    <div class="row"><label><span id="recargo-lbl">Forma de ejecución</span> <select id="recargo">${Object.entries(RECARGO).map(([k, r]) => `<option value="${k}" data-a="${esc(r.lbl.replace(/\s*\(.*$/, ''))}" data-b="${esc((r.lbl.match(/\((.*)\)/) || [])[1] || '')}" ${k === plan.recargo ? 'selected' : ''}>${r.lbl}</option>`).join('')}</select></label></div>
    <div class="budget"><p><label for="budget">Presupuesto de referencia:</label> <input type="number" id="budget" step="100000" min="0" value="${plan.budget}" style="width:110px"> €
    → cubre el <b>${fmt(pct)} %</b> de este escenario${total > plan.budget ? `; faltarían <b>${eur(total - plan.budget)}</b>` : ''}.</p>
    <div class="track" aria-hidden="true"><div class="fill" style="width:${pct}%"></div></div></div>`;
  enhanceSelect($('#recargo'), { cls: 'wide', label: $('#recargo-lbl') });
  if (refocus) $(refocus)?.focus();
  // se recalcula en el siguiente ciclo: así, si el cambio llega al salir con Tab, el foco ya está en el control siguiente y se conserva
  const later = () => setTimeout(renderPlan);
  // vacío o no numérico: se mantiene el valor anterior; negativos: 0
  const num = (v, prev) => (String(v).trim() === '' || !Number.isFinite(+v) ? prev : Math.max(0, +v));
  document.querySelectorAll('[data-c]').forEach((inp) => (inp.onchange = () => { plan.cost[inp.dataset.c] = num(inp.value, plan.cost[inp.dataset.c]); later(); }));
  $('#budget').onchange = (e) => { plan.budget = num(e.target.value, plan.budget); later(); };
  $('#recargo').onchange = (e) => { plan.recargo = e.target.value; later(); };
}
{
  const ac = S.actions;
  const k = (n) => ac[ACT_INFO[n] && leg.act[n]] || { total: 0, publico: 0, privado: 0 };
  $('#tab-plan').innerHTML = `
    <h2>¿Cuánto se puede hacer y cuánto cuesta?</h2>
    <p>Cada píxel quemado tiene asignada una actuación (capa <i>Actuación recomendada</i>). Los €/ha por defecto se han calculado con
    precios unitarios oficiales (${TARIFA}); puedes cambiarlos. Abajo tienes el desglose de cada uno.</p>
    <div class="seg" id="pscope">
      <button class="chip" data-s="publico">Solo monte público</button>
      <button class="chip on" data-s="mixto">Público + erosión urgente en privado</button>
      <button class="chip" data-s="todo">Todo el área quemada</button>
    </div>
    <div id="plan-table"></div>
    <p class="muted">${F.plan.ref}</p>
    <h2>De dónde salen los €/ha</h2>
    ${[['emerg', EMERG], [1, ACT_INFO[1]], [2, ACT_INFO[2]], [3, ACT_INFO[3]]].map(([key, a]) => {
      const d = DESGLOSE[key];
      const tot = d.reduce((x, r) => x + r[3], 0);
      return `<details><summary>${a.corto}: ${fmt(tot)} €/ha</summary><table><thead><tr><th>Partida</th><th>Cantidad/ha</th><th>€/ha</th></tr></thead><tbody>
        ${d.map(([cod, desc, q, v]) => `<tr><td><small class="muted">${cod}</small> ${desc}</td><td>${q}</td><td>${fmt(v)}</td></tr>`).join('')}
        </tbody></table></details>`;
    }).join('')}
    <p class="muted">Contraste con otras fuentes: el Colegio de Ingenieros de Montes da 1.500–4.000 €/ha para fajinas y albarradas y
    3.000–5.000 €/ha para reforestar; la Xunta de Galicia subvenciona 4.230 €/ha la plantación de frondosas a ≥1.000 pies/ha.
    No incluido: acolchado con paja, retirada de madera quemada (C.4/B.1.16: 1.987 €/ha), cerramientos frente al ganado ni clareos futuros del pinar (663–1.737 €/ha).
    ${F.jornalNota || 'Los jornales de Extremadura (peón 11,08 €/h) pueden ser algo más bajos que en Castellón.'}</p>
    <h2>Superficie por actuación y propiedad</h2>
    <table><thead><tr><th>Actuación</th><th>Público</th><th>Privado</th></tr></thead><tbody>
      ${[1, 2, 3, 4].map((n) => `<tr><td>${ACT_INFO[n].corto}</td><td>${fmt(k(n).publico)}</td><td>${fmt(k(n).privado)}</td></tr>`).join('')}
    </tbody></table>
    <div class="callout"><b>El reto es la propiedad.</b> Solo el ${fmt((S.public_ha / S.grid_ha) * 100, 1)} % del área quemada es monte público catalogado.
    Para actuar en el resto hacen falta herramientas para propietarios privados:
    <ul>
      <li><b>Declaración de zona de actuación urgente</b> para trabajos de emergencia (erosión) en cualquier propiedad.</li>
      <li><b>Convenios o consorcios</b> entre ${ADMIN} y los propietarios para ejecutar la restauración.</li>
      <li><b>Agrupaciones de propietarios</b> y <b>custodia del territorio</b> (asociaciones, fundaciones) para gestionar fincas pequeñas.</li>
      <li><b>Ayudas FEADER/PAC</b> a la reforestación y a la recuperación de cultivos de secano como mosaico cortafuegos.</li>
      <li><b>Mercado voluntario de carbono y patrocinio</b> (Registro de huella de carbono del MITECO) para financiar plantaciones.</li>
    </ul></div>
  `;
  document.querySelectorAll('#pscope .chip').forEach((b) => (b.onclick = () => {
    plan.scope = b.dataset.s;
    document.querySelectorAll('#pscope .chip').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    renderPlan();
  }));
  renderPlan();
}

// --- Cómo
// enlace de la tabla de series a "Correcciones propias" (pestaña Fuentes)
$('#tab-como').addEventListener('click', (e) => {
  if (!e.target.closest('.to-correcciones')) return;
  e.preventDefault();
  document.querySelector('[data-tab=fuentes]').click();
  const smooth = !SEL_REDUCED.matches;
  requestAnimationFrame(() => setTimeout(() => {
    const h = document.getElementById('correcciones');
    if (h) { h.tabIndex = -1; h.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' }); h.focus({ preventScroll: true }); }
  }, 300));
});
{
  const act = (a) => `<details><summary><span class="sw" style="display:inline-block;background:${a === EMERG ? C.eros[4] : C.act[Object.keys(ACT_INFO).find((k) => ACT_INFO[k] === a)]}"></span> ${a.corto}</summary><p>${a.que}</p><ul>${a.como.map((x) => `<li>${x}</li>`).join('')}</ul></details>`;
  $('#tab-como').innerHTML = `
    ${F.hideCeam ? `<div class="callout"><b>Primero el suelo, luego la vegetación.</b> Las actuaciones de emergencia para conservar el suelo
    y regular el agua se hacen en las primeras semanas o meses, antes de las lluvias fuertes de otoño. Plantar o sembrar se decide
    <b>uno o dos años después del incendio</b>, cuando se puede comprobar en campo qué ha rebrotado y cuánto pino ha nacido.
    ${typeof F.ceamNow === 'function' ? F.ceamNow(S, ha) : F.ceamNow}</div>` : `<div class="callout"><b>Protocolo de la Fundación CEAM</b> (manual Postfire-DSS). Las actuaciones de emergencia para conservar el suelo
    y regular el agua se hacen en las primeras semanas o meses, antes de las lluvias fuertes de otoño. El refuerzo de la regeneración se plantea
    generalmente <b>entre uno y dos años después del incendio</b>, cuando se puede comprobar cuánto suelo ha vuelto a cubrir la vegetación:
    <ul>
      <li>Si la vegetación (rebrotadora o germinadora) cubre <b>más del 60 %</b> del terreno, la regeneración es favorable y normalmente no hace falta reforzarla.</li>
      <li><b>Entre el 30 y el 60 %</b>, cada decisión se toma después de analizar la zona.</li>
      <li><b>Por debajo del 30 %</b>, puede estudiarse una plantación o siembra selectiva.</li>
      <li>Una regeneración natural de <b>1.000–3.000 pies por hectárea</b> puede considerarse suficiente.</li>
    </ul>
    La capa <i>Criterio CEAM</i> aproxima esa cobertura por satélite. Con la imagen del ${CEAM_DATE} da
    ${Object.entries(S.ceam).map(([k, x]) => `${ha(x.total)} en ${k.split(':')[0]}`).join(', ')}.
    ${typeof F.ceamNow === 'function' ? F.ceamNow(S, ha) : F.ceamNow}</div>`}
    <h2>Calendario</h2>
    <div class="timeline">${F.timeline}
    </div>
    <h2>Actuaciones</h2>
    ${act(EMERG)}${[1, 2, 3, 4].map((n) => act(ACT_INFO[n])).join('')}
    <h2 id="series-incendio">Series de vegetación de este incendio</h2>
    <p class="muted">Series del <i>Mapa de Series de Vegetación de España</i> (Rivas-Martínez, 1987; MITECO) presentes en el área quemada, con su
    superficie dentro de ella. Las especies son las que nombra la descripción oficial de cada serie (Rivas-Martínez y col., 2011). Indican hacia dónde
    evolucionaría el bosque; no son una lista de plantación, que debe decidir un técnico con planta de la región de procedencia local.
    ${F.correcciones ? ' En este incendio la serie se ha corregido según el sustrato (capa «Tipo de suelo (roca madre)») en parte del área: ver <a href="#correcciones" class="to-correcciones">Correcciones propias</a> en Fuentes.' : ''}</p>
    <table class="series-table">
      <thead><tr><th scope="col">Serie</th><th scope="col" class="num">Superficie</th><th scope="col">Especies que la definen</th></tr></thead>
      <tbody>${used('pot').filter((k) => k !== 7).map((k) => { const p = POT_INFO[k]; return `<tr>
        <td><span class="sname"><span class="sw" style="background:${C.pot[k]}"></span><span>${wikiLabel(p.corto)}${p.codigo ? ` · ${p.codigo}` : ''}<small>${p.piso || p.serie}</small></span></span></td>
        <td class="num">${potHa(k) ? ha(potHa(k)) : '—'}</td>
        <td class="spp">${p.especies ? `<span class="species">${wikiSpecies(p.especies)}</span>` : '<span class="muted">—</span>'}</td></tr>`; }).join('')}</tbody>
    </table>
    ${used('pot').some((k) => POT_INFO[k]?.revision) ? `<details><summary>Nombres oficiales y notas de la revisión de 2011</summary><ul>
      ${used('pot').filter((k) => k !== 7).map((k) => { const p = POT_INFO[k]; return `<li><b>${p.corto}</b> (serie ${p.codigo}): ${p.serie}.${p.revision ? ` <span class="muted">${p.revision}</span>` : ''}${p.especiesNota ? ` <span class="muted">Especies: ${p.especiesNota}.</span>` : ''}</li>`; }).join('')}
    </ul></details>` : ''}
    <h2>Lo que conviene evitar</h2>
    <ul>
      <li>Repoblar de forma masiva con pino antes de saber qué regenera solo.</li>
      <li>Sacar la madera con maquinaria pesada en pendientes fuertes: multiplica la erosión.</li>
      <li>Desbrozar o "limpiar" el monte quemado: elimina rebrotes y deja el suelo desnudo.</li>
      <li>Usar planta de origen desconocido: debe venir de la región de procedencia local.</li>
      <li>Voluntariado sin coordinación: cualquier plantación o recogida de semillas, siempre con ${ADMIN} o el ayuntamiento.</li>
    </ul>
    <h2>Cómo puede ayudar la ciudadanía</h2>
    <ul>
      <li>Registrar observaciones de rebrote con fotos geolocalizadas (p. ej. iNaturalist) para el seguimiento.</li>
      <li>Participar en jornadas de voluntariado oficiales de siembra y plantación (otoño-invierno).</li>
      <li>${F.ayuda}</li>
    </ul>
  `;
}

// --- Fuentes
// Correcciones propias: cambios hechos sobre los datos oficiales en este incendio (fire.js: correcciones) y errores
// propios ya corregidos (fire.js: erroresCorregidos, más la altitud, común, a partir de stats.correcciones)
function correccionesHtml() {
  const C = S.correcciones || {};
  const oficiales = F.correcciones ? F.correcciones(S, ha) : [];
  const errores = [...(F.erroresCorregidos ? F.erroresCorregidos(S, ha) : [])];
  if (C.elev_sobre_1275_ha > 0) {
    errores.push(`<b>Altitud (corregido en noviembre de 2026):</b> la rejilla guardaba la altitud (en pasos de 10 m) con un tope de 1.275 m,
      así que ${ha(C.elev_sobre_1275_ha)} del área quemada, que están más altas (hasta ${fmt(C.elev_max_m)} m), aparecían con 1.275 m en la ficha de cada punto y en el servidor MCP.
      Ahora se guarda desde la cota mínima de cada incendio, hasta 2.550 m por encima. No afectaba a la pendiente, la erosión ni la viabilidad, que se calculan con el modelo de elevaciones original.`);
  }
  return `<h2 id="correcciones">Correcciones propias sobre los datos oficiales</h2>
  <ul>${oficiales.length ? oficiales.map((x) => `<li>${x}</li>`).join('') : '<li>Ninguna en este incendio: los datos oficiales se usan tal cual, con las reglas de clasificación descritas en Método.</li>'}</ul>
  ${errores.length ? `<h3>Errores propios ya corregidos</h3><ul>${errores.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}`;
}
$('#tab-fuentes').innerHTML = `
  <h2>Datos</h2>
  <ul>
    ${F.fuentesDatos(S)}
    <li><b>Imágenes:</b> Sentinel-2 L2A (${Object.values(SC).filter((d) => d !== SC.abril).join(', ')}) vía <a href="https://earth-search.aws.element84.com/v1" target="_blank" rel="noopener">Earth Search</a>.</li>
    ${F.fuentesMontes || `<li><b>Monte público:</b> <a href="https://dadesobertes.gva.es/es/dataset/montes-gestionados-por-la-administracion-autonomica1" target="_blank" rel="noopener">Montes gestionados por la Generalitat (catálogo de utilidad pública)</a>, ICV/GVA.</li>
    <li><b>Vegetación previa:</b> Mapa Forestal de España 1:50.000 (MITECO), servido por el ICV.</li>`}
    <li><b>Vegetación potencial:</b> <a href="https://www.miteco.gob.es/es/biodiversidad/servicios/banco-datos-naturaleza/informacion-disponible/memoria_mapa_series_veg_descargas.html" target="_blank" rel="noopener">Mapa de Series de Vegetación de España</a> (S. Rivas-Martínez, 1987), Banco de Datos de la Naturaleza, MITECO.
    Especies y revisión: Rivas-Martínez, S. y col. (2007, 2011). <i>Mapa de series, geoseries y geopermaseries de vegetación de España.</i> Itinera Geobotanica 17: 5-436 y 18(1): 5-424.</li>
    <li><b>Geología:</b> <a href="https://mapas.igme.es/gis/rest/services/Cartografia_Geologica/IGME_Geode_50/MapServer" target="_blank" rel="noopener">IGME GEODE 1:50.000</a>.
    Simplificada en seis clases en la capa «Tipo de suelo (roca madre)»; el mapa original se puede ver en el comparador («Mapa geológico IGME (original)»).</li>
    <li><b>Relieve:</b> Copernicus DEM GLO-30.</li>
    ${F.fuentesOtras || `<li><b>Incendios ${FIRES_RANGE}</b>, <b>Parque Natural</b> y <b>términos municipales</b>: Generalitat Valenciana (ICV).</li>`}
    <li><b>Árboles:</b> <a href="https://www.miteco.gob.es/es/biodiversidad/servicios/banco-datos-naturaleza/informacion-disponible/ifn3_base_datos_1_25.html" target="_blank" rel="noopener">Tercer Inventario Forestal Nacional (IFN3), ${F.ifnProv}</a>, MITECO.</li>
    ${F.fuentesOficial}
  </ul>
  <h2>Método</h2>
  <ul>
    <li><b>Severidad:</b> dNBR = NBR(antes) − NBR(después), con NBR = (B8 − B12)/(B8 + B12). Umbrales de Key &amp; Benson (USGS): 0,10 · 0,27 · 0,44 · 0,66.</li>
    <li><b>Vegetación potencial:</b> serie de vegetación que asigna a cada punto el <i>Mapa de Series de Vegetación de España</i> (Rivas-Martínez, 1987), salvo riberas y usos no forestales, que salen del Mapa Forestal.
    El mapa es de escala nacional (originalmente 1:400.000), así que sus límites son muy generales: indica la serie dominante de la zona, no la de cada ladera. No incluye pinares naturales en estas zonas,
    aunque la revisión de 2011 sí reconoce series de pinar (por ejemplo, de pino laricio en el Sistema Ibérico).
    Se usa tal cual salvo donde este incendio indica una corrección (ver <a href="#correcciones">Correcciones propias</a>).</li>
    <li><b>Actuación:</b> ${F.metodoActuacion || `rebrotadoras → regeneración natural; pinar maduro poco dañado y sin incendios desde ${(S.fire_year || 2026) - 15} → natural; resto de pinar → asistida; pinar con daño alto donde debería haber alcornocal o zonas con ≥2 incendios previos → restauración activa.`}</li>
    <li><b>Árboles quemados:</b> densidad (árboles/ha con diámetro ≥ 7,5 cm) de las parcelas IFN3 dentro del área quemada, media por tipo de bosque
    × hectáreas quemadas de ese tipo; clases con menos de 3 parcelas se completan con las más cercanas, y en matorral y pastizal se cuentan 0.
    Mortalidad supuesta según la severidad: pinos 10 % (baja), 50 % (moderada-baja), 90 % (moderada-alta), 100 % (alta);
    frondosas 0–25 %, porque rebrotan. Intervalo del 90 % por remuestreo de parcelas. Los datos de campo son de 2006.</li>
    <li><b>Sequedad previa:</b> NDMI = (B8 − B11)/(B8 + B11), imágenes Sentinel-2 del ${F.fechasSequedad || `${day(SC.abril)} y del ${day(SC.antes)}`}${F.hideCeam ? '' : ', como el análisis de la Fundación CEAM'}. Se compara la media dentro del área quemada.</li>
    ${F.hideCeam ? '' : `<li><b>Criterio CEAM:</b> cobertura vegetal estimada = (NDVI ahora − NDVI de suelo quemado) / (NDVI de vegetación densa − NDVI de suelo quemado),
    con suelo quemado = ${fmt(S.soil_ndvi, 2)} (mediana tras el fuego en severidad alta) y vegetación densa = ${fmt(S.full_ndvi, 2)} (percentil 95 del bosque no quemado).
    Umbrales del CEAM: 30 % y 60 % de recubrimiento vegetal total (rebrotadoras o germinadoras); para frenar la erosión importa llegar al 30 % cuanto antes. El NDVI aproxima ese recubrimiento, pero también cuenta la hierba;
    el CEAM lo evalúa en campo.</li>`}
    <li><b>Erosión:</b> (clase de severidad − 1) × pendiente/25 %.</li>
    <li><b>Viabilidad:</b> base según la cercanía entre lo que había y lo que debería haber; ajustes por severidad, recurrencia (−12 por incendio previo), pendiente &gt;50 %, solanas secas sobre rodeno y recubrimiento observado (+10).</li>
  </ul>
${correccionesHtml()}
${F.fuentesCeam}
  <h2>Licencias y atribución</h2>
  <ul>
    <li>Copernicus EMS: © Unión Europea, Copernicus Emergency Management Service (${F.ems}). <a href="https://mapping.emergency.copernicus.eu/terms-and-conditions/" target="_blank" rel="noopener">Condiciones</a>.</li>
    <li>Contiene datos modificados de Copernicus Sentinel (${S2_YEARS}), procesados por el autor de este proyecto.</li>
    <li>Copernicus DEM GLO-30: © DLR e.V. 2010-2014 y © Airbus Defence and Space GmbH 2014-2018, suministrado bajo COPERNICUS por la Unión Europea y la ESA.</li>
    ${F.licencias || '<li>Montes, Mapa Forestal 1:50.000, Parque Natural e incendios históricos: Institut Cartogràfic Valencià / Generalitat Valenciana, CC BY 4.0. El Mapa Forestal de España es obra del MITECO.</li>'}
    <li>Geología: IGME-CSIC, GEODE 1:50.000, CC BY 4.0.</li>
    <li>Mapa de Series de Vegetación de España: MITECO, Banco de Datos de la Naturaleza.</li>
    <li>Mapa base y ortofoto PNOA: CC BY 4.0 scne.es (Instituto Geográfico Nacional).</li>
    <li>Leaflet: BSD-2-Clause. Código de esta aplicación: licencia MIT.</li>
  </ul>
  <p>Las capas derivadas (severidad, actuaciones, viabilidad, costes) son elaboración propia y ninguno de los organismos citados las ha revisado ni respaldado.</p>
  <h2>Aviso</h2>
  <p>Proyecto independiente con fines informativos y divulgativos. <b>No es una fuente oficial</b> y no tiene relación con ${F.organismos || 'la Generalitat Valenciana'}, el Ministerio ni ningún otro organismo.
  No debe usarse para tomar decisiones de emergencia, delimitar propiedades ni sustituir el criterio de técnicos forestales. Los datos se ofrecen tal cual, sin garantía.
  La propiedad indicada procede del catálogo público de montes y no identifica a propietarios particulares.</p>
  <p>La app no usa cookies. Las visitas se cuentan de forma anónima con
  <a href="https://www.cloudflare.com/web-analytics/" target="_blank" rel="noopener">Cloudflare Web Analytics</a>, que no usa cookies,
  no identifica a nadie ni sigue a las personas entre webs (<a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener">política de privacidad de Cloudflare</a>).
  El servidor para asistentes de IA cuenta igual las consultas (herramienta, incendio, municipio, tipo de aplicación y país),
  sin guardar preguntas, coordenadas ni direcciones IP
  (<a href="https://fenix-mcp.garcia-nieto-joaquin.workers.dev/privacidad" target="_blank" rel="noopener">detalles</a>).
  Las teselas del mapa base se cargan desde los servidores del IGN.</p>
  <h2>Limitaciones</h2>
  <ul>
    <li>El área de Copernicus (${ha(S.ems_ha)}) es lo que se ve quemado desde satélite; ${F.officialLimit}.</li>
    <li>${F.limitMontes || 'La capa de montes públicos solo incluye montes gestionados por la Generalitat; puede haber otras fincas públicas no catalogadas.'}</li>
    <li>Resolución de análisis: 25 m. Sirve para planificar, no para delimitar parcelas.</li>
    <li>La vegetación potencial procede de un mapa nacional muy general (1987). La revisión de 2011 cambia la serie asignada a algunas zonas, pero no se distribuye como capa SIG. Debe validarse con técnicos forestales y trabajo de campo.</li>
    <li>Costes: precios unitarios de las <a href="http://extremambiente.juntaex.es/files/2024/forestales/Tarifas%20SOGF_2024.pdf" target="_blank" rel="noopener">Tarifas forestales de la Junta de Extremadura 2024</a>${F.recargoNota ?? '; recargos de VAERSA según la <a href="https://dogv.gva.es/datos/2025/09/30/pdf/2025_41281_es.pdf" target="_blank" rel="noopener">Resolución de 25/9/2025 (DOGV)</a>'}. Las densidades de plantación (500 y 1.000 plantas/ha) son supuestos del modelo.</li>
  </ul>
`;

// --- autor: firma visible y contacto (los campos vacíos no se muestran)
const AUTHOR = {
  name: 'Joaquín García Nieto',
  github: 'https://github.com/jgarnie',
  linkedin: 'https://www.linkedin.com/in/jgarnie/',
  email: 'garcia.nieto.joaquin@gmail.com',
};
const authorLinks = [
  AUTHOR.linkedin && `<a href="${AUTHOR.linkedin}" target="_blank" rel="noopener">LinkedIn</a>`,
  AUTHOR.email && `<a href="mailto:${AUTHOR.email}">${AUTHOR.email}</a>`,
  `<a href="${AUTHOR.github}" target="_blank" rel="noopener">GitHub</a>`,
].filter(Boolean);
// petición de mapas: correo con asunto y plantilla ya rellenos
const MAP_REQUEST = `mailto:${AUTHOR.email}?subject=${encodeURIComponent('Petición de mapa – Fénix')}&body=${encodeURIComponent(
  'Hola, Joaquín:\n\nMe gustaría un mapa de Fénix de:\n\n- Incendio o zona (municipio, paraje): \n- Fecha aproximada del incendio: \n- Para qué lo necesito (ayuntamiento, asociación, prensa, propietario…): \n\nGracias.\n')}`;
$('#tab-fuentes').insertAdjacentHTML('beforeend', `<div class="author-card" id="autor">
  <h2>Autor</h2>
  <div class="author-cta">
    <h3>¿Necesitas el mapa de otro incendio (o de tu municipio)?</h3>
    <p>Hago mapas como estos para ayuntamientos, asociaciones, periodistas y propietarios: cualquier incendio de España,
    con la misma metodología (antes y después, severidad, monte público, vegetación, tipo de suelo, pendiente y riesgo de erosión, incendios previos y plan de restauración).</p>
    <a class="cta-btn" href="${MAP_REQUEST}">Pedir un mapa</a>
    <p class="muted">Proyecto divulgativo e independiente, no es una fuente oficial.</p>
  </div>
  <p>Proyecto independiente de <b>${AUTHOR.name}</b>, hecho con datos abiertos de satélite y cartografía pública.
  ¿Te interesa, quieres colaborar o usarlo en tu municipio o asociación? Escríbeme.</p>
  <p class="author-links">${authorLinks.join(' · ')}</p>
  <p class="muted">Código abierto en <a href="https://github.com/jgarnie/fenix" target="_blank" rel="noopener">github.com/jgarnie/fenix</a>.</p>
  <p class="muted" id="fenix-version"></p>
  <p class="muted"><b>Pregúntale a tu IA por estos incendios:</b> Fénix funciona con Claude y ChatGPT. <a href="https://github.com/jgarnie/fenix#%C3%BAsalo-con-tu-ia" target="_blank" rel="noopener">Cómo conectarlo</a> · <a href="https://github.com/jgarnie/fenix/releases/latest/download/fenix.mcpb">Descargar para Claude Desktop</a>.</p>
</div>`);

// versión del proyecto (única fuente: public/version.json, ver scripts/bump_version.mjs) y fecha de generación de los datos
fetch(new URL(`version.json?v=${Date.now()}`, import.meta.url)).then((r) => (r.ok ? r.json() : null)).then((v) => {
  if (!v) return;
  $('#fenix-version').innerHTML = `Fénix v${v.version}${meta.generated ? ` · datos generados el ${day(meta.generated)}` : ''}`
    + ` · <a href="${v.changelog}" target="_blank" rel="noopener">historial de cambios</a>`;
}).catch(() => {});

// --- selector de incendio: la lista vive aquí (una sola vez para todos); `dir` es la carpeta dentro de public/
// y `dataDir` el de cada fire.js, que sirve para marcar el incendio actual. Al añadir un incendio, añadirlo aquí.
const FIRE_LIST = [
  { dir: '', dataDir: 'vallduixo', label: "Espadà · Vall d'Uixó (2026)", name: 'Espadà', detail: "Vall d'Uixó · Castellón · julio 2026" },
  { dir: 'bejis/', dataDir: 'bejis', label: 'Bejís · Alto Palancia (2022)', name: 'Bejís', detail: 'Alto Palancia · Castellón y Valencia · agosto 2022' },
  { dir: 'tietar/', dataDir: 'tietar', label: 'Tiétar · Ávila y Madrid (2026)', name: 'Tiétar', detail: 'Alberche y valle del Tiétar · Ávila y Madrid · julio 2026' },
  { dir: 'villanueva-de-viver/', dataDir: 'villanueva-de-viver', label: 'Villanueva de Viver (2023)', name: 'Villanueva de Viver', detail: 'Alto Mijares · Castellón y Teruel · marzo 2023' },
];
// desplegable propio (enhanceSelect sobre un <select> con la URL de cada incendio)
{
  const root = new URL('./', import.meta.url); // app.js está en la raíz de public/
  const cur = Math.max(0, FIRE_LIST.findIndex((f) => f.dataDir === F.dataDir));
  const href = (f) => new URL(f.dir, root).href;
  $('.fire-switch-ph')?.remove(); // hueco reservado en index.html (sin salto de diseño)
  $('.brand').insertAdjacentHTML('beforeend', `<div class="fire-switch"><span id="fire-switch-lbl">Incendio:</span>
    <select id="fire-sel">${FIRE_LIST.map((f, i) => `<option value="${href(f)}" data-a="${esc(f.name)}" data-b="${esc(f.detail)}"${i === cur ? ' selected' : ''}>${esc(f.label)}</option>`).join('')}</select></div>`);
  const sel = $('#fire-sel');
  enhanceSelect(sel, { cls: 'fire', label: $('#fire-switch-lbl') });
  sel.addEventListener('change', () => { location.href = sel.value; });
  addEventListener('pageshow', () => { sel.value = href(FIRE_LIST[cur]); }); // al volver con "atrás"
}

// --- móvil: el panel funciona como hoja inferior con tres estados: 'min' (solo la pestaña), 'peek' y 'open'
{
  const panel = $('#panel');
  const handle = $('#sheet-handle');
  const state = () => document.body.classList.contains('sheet-open') ? 'open' : document.body.classList.contains('sheet-min') ? 'min' : 'peek';
  const setState = (s) => {
    if (!MOBILE.matches || s === state()) return;
    document.body.classList.toggle('sheet-open', s === 'open');
    document.body.classList.toggle('sheet-min', s === 'min');
    handle.setAttribute('aria-expanded', s !== 'min');
  };
  // la pestaña: desde minimizado vuelve a la hoja; si no, alterna entre hoja y expandido
  handle.addEventListener('click', () => setState(state() === 'min' ? 'peek' : state() === 'open' ? 'peek' : 'open'));
  // al poner el foco o tocar algo del panel, se expande
  panel.addEventListener('focusin', (e) => { if (e.target !== handle) setState('open'); });
  panel.addEventListener('click', (e) => { if (!handle.contains(e.target)) setState('open'); });
  // deslizar hacia arriba expande un nivel; hacia abajo (con el contenido arriba del todo) contrae un nivel
  let y0 = null;
  let scroller = null;
  panel.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; scroller = e.target.closest('.tab'); }, { passive: true });
  panel.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    const dy = y0 - e.touches[0].clientY;
    const s = state();
    if (dy > 12 && s !== 'open') { setState(s === 'min' ? 'peek' : 'open'); y0 = null; }
    else if (dy < -12 && s !== 'min' && (!scroller || scroller.scrollTop <= 0)) { setState(s === 'open' ? 'peek' : 'min'); y0 = null; }
  }, { passive: true });
  panel.addEventListener('touchend', () => { y0 = null; });
  // al tocar o usar el mapa, se minimiza del todo
  $('#map').addEventListener('pointerdown', (e) => {
    if (e.target.closest('.leaflet-control')) return;
    swallowMapClick = MOBILE.matches && state() !== 'min';
    setState('min');
  });
  map.on('click dragstart zoomstart', () => setState('min'));
  MOBILE.addEventListener('change', () => { if (!MOBILE.matches) document.body.classList.remove('sheet-open', 'sheet-min'); });
}

// --- accesibilidad: grupos de controles con nombre y estado de los botones de alternar
{
  const named = (el, role, label) => el && (el.setAttribute('role', role), el.setAttribute('aria-label', label));
  named($('.layer-list'), 'radiogroup', 'Capa de análisis');
  named($('#scope'), 'group', 'Mostrar solo');
  named($('#pscope'), 'group', 'Escenario del plan');
  document.querySelectorAll('#scope .chip, #pscope .chip').forEach((x) => { x.type = 'button'; x.setAttribute('aria-pressed', x.classList.contains('on')); });
  document.querySelectorAll('.chip[data-p]').forEach((x) => (x.type = 'button'));
}

renderTheme();
{
  const n = munFromHash();
  if (!n && /(?:^#|&)municipio=/.test(location.hash)) syncMunHash();   // enlace con un municipio que no está en este incendio
  if (n) {
    // en escritorio se abre la pestaña Mapa para ver el resumen del municipio; en móvil se deja ver el mapa
    if (!MOBILE.matches) document.querySelector('[data-tab=capas]')?.click();
    setMun(n);
  }
}

// ------------------------------------------------------------------ dónde recoger semilla (fuente local más cercana)
// Rodales no quemados del Mapa Forestal por especie, calculados por scripts/build_seed.py → api/<slug>.semillas.json.
// Solo los incendios de SEED_SLUG (carpeta de fenix-data → slug de la API); para añadir otro, generar su fichero y añadirlo aquí.
// Añade una capa (casilla en «Límites»), una sección en la ficha del punto y un aviso flotante sobre el mapa («chip») mientras
// se ve la capa entera o un solo rodal («Ver en el mapa»), sin tocar el resto del visor.
const SEED_SLUG = { vallduixo: 'espada', bejis: 'bejis', 'villanueva-de-viver': 'villanueva-de-viver' };
const SEED_COLOR = { suber: '#d95f02', rotundifolia: '#00582a', faginea: '#4d9221', pyrenaica: '#8c6d31', ceratonia: '#b8860b',
  olea: '#6b8e23', thurifera: '#9c8c4a', pinaster: '#1b9e77', halepensis: '#66a61e' };
const seed = { data: null, layer: null, byId: new Map(), single: null, chip: null };
if (SEED_SLUG[F.dataDir]) {
  fetch(new URL(`api/${SEED_SLUG[F.dataDir]}.semillas.json`, import.meta.url))
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => { if (d) seedInit(d); })
    .catch(() => {});
}
// nombre científico (con enlace a Wikipedia si la tabla de enlaces lo tiene) y nombre común
function seedName(k) {
  const sp = seed.data.especies[k];
  const wk = typeof WIKI_ART !== 'undefined' && WIKI_ART[sp.cientifico] && typeof wikiLink === 'function';
  return `${wk ? wikiLink(sp.cientifico, `<i>${sp.cientifico}</i>`) : `<i>${esc(sp.cientifico)}</i>`} <span class="muted">(${esc(sp.comun)})</span>`;
}
function seedPopup(p) {
  const sp = seed.data.especies;
  return `<b>Rodal no quemado</b> · ${fmt(p.ha, 1)} ha<br><small>${p.especies.map((k) => `<i>${esc(sp[k].cientifico)}</i>${p.dominante.includes(k) ? ' (principal)' : ''}`).join(', ')}</small>`
    + `<br><small>MFE: ${esc(p.mfe)}</small><br><small>${[p.municipio, p.altitud_m != null && `${fmt(p.altitud_m)} m`, seed.data.sustratos[p.sustrato]].filter(Boolean).map(esc).join(' · ')}</small>`
    + `${p.isla_no_quemada ? '<br><small>Isla no quemada dentro del perímetro</small>' : ''}`
    + `${p.parque_natural ? `<br><small>${esc(p.parque_natural)}: recoger necesita autorización</small>` : ''}`
    + `<br><small>${p.monte_publico ? `Monte público ${esc(p.monte_publico.nombre || '')}${p.monte_publico.numero ? ` nº ${esc(p.monte_publico.numero)}` : ''}` : 'Fuera de monte público (probablemente privado): pedir permiso'}</small>`;
}
function seedInit(d) {
  seed.data = d;
  seed.layer = L.geoJSON(d.rodales, {
    pane: 'vec',
    style: (f) => { const c = SEED_COLOR[f.properties.dominante[0] || f.properties.especies[0]] || '#555'; return { color: c, weight: 1.2, fillColor: c, fillOpacity: 0.35 }; },
    onEachFeature: (f, l) => { seed.byId.set(f.properties.id, l); l.bindPopup(() => seedPopup(f.properties), { maxWidth: 280 }); },
  });
  vec.semillas = seed.layer;
  vecOn.semillas = false;
  const anchor = document.querySelector('[data-v="incendios"]')?.closest('label');
  if (anchor) {
    anchor.insertAdjacentHTML('afterend', `<label><input type="checkbox" data-v="semillas" id="seed-chk"> Fuentes de semilla (rodales sin quemar) <span class="sw" style="background:${SEED_COLOR.suber}"></span></label>
      <small class="muted seed-key">${['suber', 'rotundifolia', 'faginea', 'thurifera', 'pyrenaica', 'ceratonia', 'olea', 'pinaster', 'halepensis'].filter((k) => d.especies[k] && d.rodales.features.some((f) => f.properties.especies[0] === k || f.properties.dominante[0] === k))
        .map((k) => `<span class="sw" style="background:${SEED_COLOR[k]}"></span> ${esc(d.especies[k].comun.split(' o ')[0])}`).join(' · ')}. Pulsa un rodal para ver sus datos.</small>`);
    $('#seed-chk').onchange = (e) => { vecOn.semillas = e.target.checked; syncVec(); seedChip(); };
  }
  // aviso flotante sobre el mapa: qué rodales se ven y ✕ para quitarlos
  seed.chip = document.createElement('div');
  seed.chip.className = 'seed-chip';
  seed.chip.hidden = true;
  seed.chip.setAttribute('role', 'status');
  map.getContainer().appendChild(seed.chip);
  L.DomEvent.disableClickPropagation(seed.chip);
  L.DomEvent.disableScrollPropagation(seed.chip);
  seed.chip.addEventListener('click', (e) => {
    if (!e.target.closest('.seed-chip-x')) return;
    if (seed.single) seedClearSingle();
    else if (vecOn.semillas) { vecOn.semillas = false; const chk = $('#seed-chk'); if (chk) chk.checked = false; syncVec(); seedChip(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && seed.single) seedClearSingle(); });
  // la barra del comparador aparece y desaparece: el aviso se recoloca
  map.on('resize', () => { if (!seed.chip.hidden) seedChip(); });
  const cbar = $('#compare-bar');
  if (cbar) new MutationObserver(() => { if (!seed.chip.hidden) seedChip(); }).observe(cbar, { attributes: true });
  // ficha del punto: se añade la sección cada vez que se rehace la ficha
  const info = $('#info');
  new MutationObserver(() => {
    if (info.classList.contains('hidden') || $('.seed-sec', info) || $('.info-loading', info) || !marker) return;
    const html = seedSection(marker.getLatLng());
    if (html) ($('.act', info) ? [...info.querySelectorAll('.act')][0] : info.lastElementChild)?.insertAdjacentHTML('afterend', html);
  }).observe(info, { childList: true });
  info.addEventListener('click', (e) => {
    const b = e.target.closest('[data-seed]');
    if (b) { e.preventDefault(); seedFly(+b.dataset.seed); }
  });
}
// distancia (m) de un punto al borde de un polígono (proyección equirectangular local; 0 si está dentro)
function seedDist(ll, g) {
  const kx = 111320 * Math.cos((ll.lat * Math.PI) / 180), ky = 110540;
  const px = ll.lng * kx, py = ll.lat * ky;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let best = Infinity, bp = null;
  for (const poly of polys) {
    if (inFeature([ll.lng, ll.lat], { type: 'Polygon', coordinates: poly })) return { d: 0, at: [ll.lat, ll.lng] };
    for (const ring of poly) {
      for (let i = 1; i < ring.length; i++) {
        const ax = ring[i - 1][0] * kx, ay = ring[i - 1][1] * ky, bx = ring[i][0] * kx, by = ring[i][1] * ky;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
        const qx = ax + t * dx, qy = ay + t * dy, dd = Math.hypot(px - qx, py - qy);
        if (dd < best) { best = dd; bp = [qy / ky, qx / kx]; }
      }
    }
  }
  return { d: best, at: bp };
}
function seedSection(ll) {
  const i = pixelAt(ll);
  if (i < 0 || !seed.data) return '';
  const keys = seed.data.especies_por_potencial[G.pot[i]] || [];
  if (!keys.length) return '';
  const grp = seed.data.grupos_sustrato;
  const zg = grp[G.sub[i]];
  const alt = G.elev[i] * (meta.elev_step || 5) + (meta.elev_offset || 0);
  const tol = seed.data.tolerancia_altitud_m;
  const rows = keys.map((k) => {
    let strict = null, any = null;
    for (const f of seed.data.rodales.features) {
      const p = f.properties;
      if (!p.especies.includes(k)) continue;
      const { d, at } = seedDist(ll, f.geometry);
      const rank = d - (p.dominante.includes(k) ? 300 : 0) + (p.ha < 2 ? 500 : 0);   // como build_seed.py: mejor si la especie es la principal y el rodal no es diminuto
      const ok = (!zg || !grp[p.sustrato] || grp[p.sustrato] === zg) && (p.altitud_m == null || Math.abs(p.altitud_m - alt) <= tol);
      if (!any || rank < any.rank) any = { rank, d, at, p };
      if (ok && (!strict || rank < strict.rank)) strict = { rank, d, at, p };
    }
    const r = strict || any;
    if (!r) return `<li>${seedName(k)}: sin rodales no quemados en ${seed.data.radio_km} km.</li>`;
    const p = r.p;
    const tags = [p.isla_no_quemada && 'isla no quemada', p.parque_natural && 'Parque Natural', p.monte_publico ? 'monte público' : 'privado'].filter(Boolean);
    return `<li>${seedName(k)}<br><b>${r.d < 50 ? 'aquí mismo' : `a ${fmt(r.d / 1000, 1)} km`}</b> · ${fmt(p.ha, 1)} ha${p.municipio ? ` · ${esc(p.municipio)}` : ''} · ${tags.join(' · ')}
      ${strict ? '' : `<br><small class="seed-warn">Ninguno con el mismo tipo de suelo y ±${tol} m de altitud en ${seed.data.radio_km} km: es el más cercano (${esc(seed.data.sustratos[p.sustrato])}, ${p.altitud_m != null ? `${fmt(p.altitud_m)} m` : 's/d'}).</small>`}
      <br><button type="button" class="seed-go" data-seed="${p.id}" data-lat="${r.at[0]}" data-lng="${r.at[1]}">Ver en el mapa</button></li>`;
  });
  return `<div class="act seed-sec"><b>Dónde recoger semilla</b> <small class="muted">rodal no quemado más cercano de cada especie</small>
    <ul class="seed-list">${rows.join('')}</ul>
    <details class="seed-notes"><summary>Antes de recoger</summary><ul>${seed.data.avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
    <small class="muted">${esc(seed.data.fuente || 'Mapa Forestal de España (ICV)')}, sustrato del IGME y altitud del Copernicus DEM. Cálculo propio, no oficial.</small></details></div>`;
}
// «Ver en el mapa»: solo ese rodal, resaltado y con su ficha; no enciende la capa entera ni marca su casilla
function seedFly(id) {
  const l = seed.byId.get(id);
  if (!l) return;
  if (MOBILE.matches) closeInfo();
  seedClearSingle(true);
  const f = l.feature;
  seed.single = L.geoJSON(f, {
    pane: 'vec',
    style: () => { const c = SEED_COLOR[f.properties.dominante[0] || f.properties.especies[0]] || '#555'; return { color: c, weight: 4, fillColor: c, fillOpacity: 0.45 }; },
  }).bindPopup(() => seedPopup(f.properties), { maxWidth: 280 }).addTo(map);
  seedChip();
  // en escritorio la ficha tapa la derecha del mapa: el rodal se centra en el hueco libre
  const info = $('#info');
  const pr = !MOBILE.matches && !info.classList.contains('hidden') ? info.offsetWidth + 40 : 40;
  const one = seed.single;
  map.flyToBounds(one.getBounds(), { maxZoom: 15, paddingTopLeft: [40, 60], paddingBottomRight: [pr, 40], duration: 0.8 });
  map.once('moveend', () => { if (seed.single === one) one.openPopup(one.getBounds().getCenter()); });
}
function seedClearSingle(quiet) {
  if (!seed.single) return;
  map.removeLayer(seed.single);
  seed.single = null;
  if (!quiet) seedChip();
}
function seedChip() {
  const c = seed.chip;
  if (!c) return;
  let txt = '';
  if (seed.single) {
    const p = seed.single.getLayers()[0].feature.properties;
    const k = p.dominante[0] || p.especies[0];
    txt = `Fuente de semilla: ${esc(seed.data.especies[k]?.comun.split(' o ')[0] || '')}, ${fmt(p.ha, 1)} ha`;
  } else if (vecOn.semillas) txt = 'Fuentes de semilla';
  c.hidden = !txt;
  // debajo de la barra del comparador (arriba en el centro, en móvil a todo el ancho) si está a la vista
  const cb = $('#compare-bar'), mr = map.getContainer().getBoundingClientRect();
  const r = cb && cb.offsetParent ? cb.getBoundingClientRect() : null;
  c.style.top = r && r.height && r.bottom > mr.top ? `${Math.round(r.bottom - mr.top + 8)}px` : '';
  c.innerHTML = txt ? `<span>${txt}</span><button type="button" class="seed-chip-x" aria-label="Quitar del mapa" title="Quitar del mapa">✕</button>` : '';
}
