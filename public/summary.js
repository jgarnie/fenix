// Pestaña «Resumen» del panel: cifras, gráficas de barras y tablas a partir de data/meta.json (stats y legends), fire.js
// y series.js. Es un módulo sin DOM ni red: lo usa app.js en el navegador y scripts/prerender_summary.mjs en Node, que
// escribe el mismo HTML en cada index.html (entre <!-- prerender:summary --> y <!-- /prerender:summary -->) para que el
// resumen se vea en el primer pintado, sin esperar a los datos. app.js compara la huella (summaryHash) del HTML que genera
// con data-prerender de #tab-resumen y solo lo vuelve a pintar si no coincide (datos o código nuevos sin prerenderizar).
// También exporta lo que app.js comparte con el resumen (formato de números y fechas, paletas, enlaces a Wikipedia, barras).

export const fmt = (n, d = 0) => Number(n).toLocaleString('es-ES', { maximumFractionDigits: d, minimumFractionDigits: d });
export const ha = (n) => `${fmt(n)} ha`;
export const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// fechas de las escenas Sentinel-2
export const day = (d, year = true) => new Date(`${d}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }), timeZone: 'UTC' }).replace('sept', 'sep');

// ------------------------------------------------------------------ paletas y textos
const C_BASE = {
  sev: { 1: '#4d9221', 2: '#fee08b', 3: '#fdae61', 4: '#f46d43', 5: '#a50026' },
  sevLbl: { 1: 'No quemado', 2: 'Baja', 3: 'Moderada-baja', 4: 'Moderada-alta', 5: 'Alta' },
  owner: { 0: '#bdbdbd', 1: '#2b83ba', 2: '#7b3294', 3: '#41b6c4', 4: '#fdae61' },
  veg: { 1: '#d95f02', 2: '#1b9e77', 3: '#66a61e', 4: '#a6d854', 5: '#00582a', 6: '#e6ab02', 7: '#1f78b4',
    8: '#b39ddb', 9: '#e1d5ee', 10: '#f5eeb0', 11: '#8c8c8c', 12: '#a6cee3', 13: '#8dd3c7',
    14: '#3f6e3a', 15: '#9c8c4a', 16: '#5aae61', 17: '#8c6d31', 18: '#2d9f8f' },
  // sustrato (capa sub): rodeno/granito rojizo, caliza gris azulado, arcillas y yesos malva, fondos de valle verde agua,
  // cuaternario de ladera beis, detrítico terciario ocre
  sub: { 1: '#c0533a', 2: '#a9bccf', 3: '#a67fc0', 4: '#6cc3b0', 5: '#e6d3a3', 6: '#cf9a2e' },
  eros: { 1: '#ffffcc', 2: '#fed976', 3: '#fd8d3c', 4: '#bd0026' },
  act: { 1: '#1a9850', 2: '#fee08b', 3: '#d73027', 4: '#bf812d', 5: '#d9d9d9' },
  feas: { 1: '#d73027', 2: '#fee08b', 3: '#1a9850' },
  recur: { 1: '#fcbba1', 2: '#fb6a4a', 3: '#a50f15' },
  ceam: { 1: '#d73027', 2: '#fee08b', 3: '#1a9850' },
};
// paleta completa: la de la vegetación potencial sale de series.js (POT_INFO.color)
export const palette = (POT_INFO) => ({ ...C_BASE, pot: Object.fromEntries(Object.entries(POT_INFO).map(([k, v]) => [k, v.color])) });
// puntos de las zonas que cita el CEAM (mapa y tabla del resumen)
export const CEAM_TAG = { mayor: ['#a50026', 'mayor severidad'], menor: ['#1a9850', 'menor severidad'], pendiente: ['#6b6b6b', 'pendiente de evaluar'] };

// ------------------------------------------------------------------ enlaces a Wikipedia (tabla única para todos los incendios)
// Artículo de es.wikipedia.org de cada especie (clave = nombre científico, se muestra en cursiva) o de un tema general (clave en
// minúscula). Comprobados en nov. 2026: existen y no son páginas de desambiguación. Se usa la URL del nombre científico aunque
// redirija bien (Quercus rotundifolia → Quercus ilex, Rubia longifolia → Rubia peregrina, Olea europaea var. sylvestris →
// Olea oleaster, Juniperus hemisphaerica → J. communis subsp. hemisphaerica). Excepción: «Juniperus alpina» redirige a la sabina
// rastrera (J. sabina), que no es; el enebro rastrero es J. communis subsp. alpina, sin artículo propio → Juniperus communis.
// Sin artículo en es.wikipedia, se quedan sin enlace: Teline patens, Rhamnus infectoria, Satureja gracilis, Artemisia assoana,
// Festuca asperifolia, Juniperus lagunae, Cytisus bourgaei, Lavandula sampaioana, Milium vernale, Festuca iberica,
// Avenella iberica, Viola willkommii y Carex distachya (su URL redirige a otra especie, Carex atrata).
const WIKI = 'https://es.wikipedia.org/wiki/';
export const WIKI_ART = {
  'Quercus suber': 'Quercus_suber', 'Quercus rotundifolia': 'Quercus_rotundifolia', 'Quercus faginea': 'Quercus_faginea',
  'Quercus pyrenaica': 'Quercus_pyrenaica', 'Quercus coccifera': 'Quercus_coccifera',
  'Pinus pinaster': 'Pinus_pinaster', 'Pinus halepensis': 'Pinus_halepensis', 'Pinus nigra': 'Pinus_nigra',
  'Pinus sylvestris': 'Pinus_sylvestris', 'Pinus pinea': 'Pinus_pinea',
  'Ceratonia siliqua': 'Ceratonia_siliqua', 'Olea europaea var. sylvestris': 'Olea_europaea_var._sylvestris',
  Juniperus: 'Juniperus', 'Juniperus thurifera': 'Juniperus_thurifera', 'Juniperus hemisphaerica': 'Juniperus_hemisphaerica',
  'Juniperus oxycedrus': 'Juniperus_oxycedrus', 'J. oxycedrus': 'Juniperus_oxycedrus', 'Juniperus alpina': 'Juniperus_communis',
  'Asplenium onopteris': 'Asplenium_onopteris', 'Calicotome spinosa': 'Calicotome_spinosa', 'Rubia longifolia': 'Rubia_longifolia',
  'Pistacia lentiscus': 'Pistacia_lentiscus', 'Erica multiflora': 'Erica_multiflora', 'Hedera helix': 'Hedera_helix',
  'Genista hispanica': 'Genista_hispanica', 'Rhamnus lycioides': 'Rhamnus_lycioides', 'Lavandula pedunculata': 'Lavandula_pedunculata',
  'Retama sphaerocarpa': 'Retama_sphaerocarpa', 'Pyrus bourgaeana': 'Pyrus_bourgaeana', 'Luzula forsteri': 'Luzula_forsteri',
  'Cistus laurifolius': 'Cistus_laurifolius', 'Cytisus oromediterraneus': 'Cytisus_oromediterraneus',
  'Echinospartum barnadesii': 'Echinospartum_barnadesii', 'Arbutus unedo': 'Arbutus_unedo', 'Viburnum tinus': 'Viburnum_tinus',
  'Bupleurum falcatum': 'Bupleurum_falcatum', 'Acer opalus subsp. granatense': 'Acer_opalus_subsp._granatense',
  'Amelanchier ovalis': 'Amelanchier_ovalis',
  'bosque mixto': 'Bosque_mixto', 'bosque de ribera': 'Bosque_en_galería', matorral: 'Matorral',
};
// clases de vegetación (etiquetas de meta.legends.veg y POT_INFO.corto) → especie principal (se enlaza la etiqueta entera) o
// [[parte de la etiqueta que se enlaza, especie], …] cuando la clase nombra varias. Sin entrada (pastizal-matorral, otros
// arbolados, usos no forestales): sin enlace.
const WIKI_VEG = {
  Alcornocal: 'Quercus suber',
  'Pinar de rodeno (P. pinaster)': 'Pinus pinaster',
  'Pinar de pino resinero (P. pinaster)': 'Pinus pinaster',
  'Pinar de pino carrasco': 'Pinus halepensis',
  'Bosque mixto pino + frondosas': 'bosque mixto',
  'Encinar, quejigar y frondosas': [['Encinar', 'Quercus rotundifolia'], ['quejigar', 'Quercus faginea']],
  'Encinar y otras frondosas': [['Encinar', 'Quercus rotundifolia']],
  'Algarrobal / acebuchal': [['Algarrobal', 'Ceratonia siliqua'], ['acebuchal', 'Olea europaea var. sylvestris']],
  'Bosque de ribera': 'bosque de ribera',
  Matorral: 'matorral',
  'Pinar de montaña (P. nigra, P. sylvestris)': [['P. nigra', 'Pinus nigra'], ['P. sylvestris', 'Pinus sylvestris']],
  'Sabinar / enebral': 'Juniperus',
  Enebral: 'Juniperus oxycedrus',
  'Pinar de pino piñonero (P. pinea)': 'Pinus pinea',
  'Melojar (Quercus pyrenaica)': 'Quercus pyrenaica',
  'Mezcla de pinos (resinero y piñonero)': [['resinero', 'Pinus pinaster'], ['piñonero', 'Pinus pinea']],
  'Carrascal termomediterráneo': 'Quercus rotundifolia',
  'Carrascal mesomediterráneo': 'Quercus rotundifolia',
  'Carrascal supramediterráneo con sabina albar': [['Carrascal supramediterráneo', 'Quercus rotundifolia'], ['sabina albar', 'Juniperus thurifera']],
  'Sabinar albar': 'Juniperus thurifera',
  'Vegetación de ribera': 'bosque de ribera',
  'Coscojar semiárido': 'Quercus coccifera',
  'Encinar silicícola guadarrámico': 'Quercus rotundifolia',
  'Encinar silicícola luso-extremadurense': 'Quercus rotundifolia',
  Melojar: 'Quercus pyrenaica',
  'Melojar mesomediterráneo': 'Quercus pyrenaica',
  'Piornal de alta montaña': 'Cytisus oromediterraneus',
  'Enebral rastrero y piornal': [['Enebral rastrero', 'Juniperus alpina'], ['piornal', 'Cytisus oromediterraneus']],
  Quejigar: 'Quercus faginea',
};
export const wikiParts = (lbl) => { const w = WIKI_VEG[lbl]; return !w ? [] : typeof w === 'string' ? [[lbl, w]] : w; };
const wikiName = (key) => (key[0] === key[0].toUpperCase() ? `<i>${key}</i>` : key[0].toUpperCase() + key.slice(1));
const wikiTitle = (key) => `${key[0].toUpperCase() + key.slice(1)} en Wikipedia (se abre en otra pestaña)`;
// enlace a Wikipedia; texto vacío = solo el icono ↗ (con área táctil de 24 px)
export function wikiLink(key, text) {
  return `<a class="wk${text ? '' : ' wk-ico'}" href="${WIKI}${encodeURI(WIKI_ART[key])}" target="_blank" rel="noopener" `
    + `${text ? `title="${wikiTitle(key)}"` : `aria-label="${wikiTitle(key)}" title="${wikiTitle(key)}"`}>${text || '↗'}</a>`;
}
// etiqueta de una clase con sus partes enlazadas («Algarrobal / acebuchal» → dos enlaces)
export function wikiLabel(lbl) {
  const parts = wikiParts(lbl).map(([sub, key]) => [lbl.indexOf(sub), sub, key]).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0]);
  let out = '', pos = 0;
  for (const [i, sub, key] of parts) { if (i < pos) continue; out += lbl.slice(pos, i) + wikiLink(key, sub); pos = i + sub.length; }
  return out + lbl.slice(pos);
}
// icono ↗ a la especie principal (para filas en las que el nombre ya es un botón); hueco del mismo ancho si no hay
export const wikiIcon = (lbl) => { const p = wikiParts(lbl)[0]; return p ? wikiLink(p[1]) : '<span class="wk-ico" aria-hidden="true"></span>'; };
// lista de las especies de una clase con su nombre científico («Quercus suber↗ · Quercus faginea↗»)
export const wikiNames = (lbl) => wikiParts(lbl).map(([, key]) => wikiLink(key, wikiName(key))).join(' · ');
// especies de las series (POT_INFO.especies): cada nombre científico con artículo, enlazado
const WIKI_SP_RE = new RegExp(`\\b(${Object.keys(WIKI_ART).filter((k) => k.includes(' ') && k[0] === k[0].toUpperCase())
  .sort((a, b) => b.length - a.length).map((k) => k.replace(/[.]/g, '\\.')).join('|')})(?![\\w-])`, 'g');
export const wikiSpecies = (s) => s.replace(WIKI_SP_RE, (m) => wikiLink(m, m));

// ------------------------------------------------------------------ barras
export function bars(obj, colors, total) {
  const entries = Object.entries(obj).filter(([, v]) => v > 0);
  const max = total || Math.max(...entries.map(([, v]) => v));
  return `<div class="bars">${entries.map(([k, v]) => {
    const c = colors ? colors(k) : '#888';
    return `<div class="bar"><div class="lbl"><span class="sw" style="background:${c}"></span><span title="${k}">${k}</span></div><div class="val">${ha(v)}</div><div class="track"><div class="fill" style="width:${(v / max) * 100}%;background:${c}"></div></div></div>`;
  }).join('')}</div>`;
}
export const byLabel = (legend, colors) => (lbl) => colors[Object.keys(legend).find((k) => legend[k] === lbl)] || '#999';

// ------------------------------------------------------------------ resumen
// ctx: { S: meta.stats, F: FIRE de fire.js, leg: meta.legends, POT_INFO: series.js, ceamZonas: data/ceam_zonas.geojson }
export function summaryHtml({ S, F, leg, POT_INFO, ceamZonas }) {
  const C = palette(POT_INFO);
  const SC = S.scenes;
  const HAS_PN = S.pn_ha > 0;
  const PARK_IN = F.parkIn || `del Parque Natural de la ${F.park}`; // "dentro …" en el resumen
  const ADMIN = F.admin || 'la Generalitat';             // administración forestal que actúa
  const CEAM_REF = F.ceamRef;
  function ceamTable() {
    const g = S.grid_ha, v = S.veg_before, q = S.sequedad;
    const pct = (x) => `${fmt((x / g) * 100)} %`;
    const rel = (a, b) => `${fmt(((b - a) / Math.abs(a)) * 100)} %`;
    const rows = [
      ['Superficie quemada', `${fmt(CEAM_REF.ha)} ha`, `${fmt(g)} ha`, 'Nosotros usamos lo que se ve quemado desde satélite (Copernicus); el CEAM, el perímetro.'],
      ['Dentro del Parque Natural', `${CEAM_REF.pn} %`, pct(S.pn_ha), ''],
      ['Parte del parque quemada', `${CEAM_REF.parque} %`, `${fmt((S.pn_ha / S.pn_total_ha) * 100)} %`, ''],
      ['Severidad más alta', `${CEAM_REF.muyAlta} % "muy alta"`, `${pct(S.severity.Alta || 0)} "alta"`, 'Umbrales distintos: nuestra clase "alta" (dNBR > 0,66) es más amplia.'],
      ['Pinar', `${CEAM_REF.pinar} %`, pct((v['Pinar de pino carrasco'] || 0) + (v['Pinar de rodeno (P. pinaster)'] || 0)), `Más ${pct(v['Bosque mixto pino + frondosas'] || 0)} de bosque mixto.`],
      ['Matorral', `${CEAM_REF.matorral} %`, pct((v.Matorral || 0) + (v['Pastizal-matorral'] || 0)), 'Cartografías distintas: el Mapa Forestal clasifica como bosque mucho pinar ralo.'],
      ['Alcornocal', `${CEAM_REF.alcornocal} %`, pct(v.Alcornocal || 0), ''],
      ['Pérdida de humedad abr → jul', `${CEAM_REF.ndmi} %`, rel(q.ndmi_abril, q.ndmi_julio), `NDMI medio ${fmt(q.ndmi_abril, 2)} → ${fmt(q.ndmi_julio, 2)} (4 abr → 3 jul).`],
      ['Pérdida de verdor abr → jul', `${CEAM_REF.ndvi} %`, rel(q.ndvi_abril, q.ndvi_julio), `NDVI medio ${fmt(q.ndvi_abril, 2)} → ${fmt(q.ndvi_julio, 2)}; depende mucho de las fechas exactas.`],
    ];
    const zonas = ceamZonas.features.map((f) => {
      const p = f.properties;
      const d = p.dnbr_500m;
      const ok = p.ceam === 'mayor' ? d >= 0.44 : p.ceam === 'menor' ? d < 0.44 : null;
      return `<tr><td>${p.nombre}</td><td>${CEAM_TAG[p.ceam][1]}</td><td>${d == null ? 's/d' : fmt(d, 2)}</td><td>${ok == null ? '—' : ok ? '✓ coincide' : '✗ no coincide'}</td></tr>`;
    }).join('');
    return `<table><thead><tr><th>Dato</th><th>CEAM</th><th>Esta app</th></tr></thead><tbody>
        ${rows.map(([a, b, c, n]) => `<tr><td>${a}${n ? `<br><small class="muted">${n}</small>` : ''}</td><td>${b}</td><td>${c}</td></tr>`).join('')}
      </tbody></table>
      <h3>Zonas que cita el CEAM</h3>
      <table><thead><tr><th>Paraje</th><th>CEAM</th><th>dNBR medio (500 m)</th><th>¿Coincide?</th></tr></thead><tbody>${zonas}</tbody></table>
      <p class="muted">"Coincide" si nuestra severidad media alrededor del paraje es moderada-alta o alta (dNBR ≥ 0,44) donde el CEAM indica mayor severidad,
      y menor donde indica menor severidad. Algunos parajes son zonas amplias y aquí se representan con un punto del Nomenclátor del IGN.
      Las cifras del CEAM son provisionales y proceden de su nota de agosto de 2026.</p>`;
  }
  // evolución del verdor año a año (solo si hay escenas posteriores, como en Bejís)
  function recoveryTable() {
    const q = S.ndvi_serie, r = S.ndvi_serie_ref;
    if (!q || Object.keys(q).length < 4) return '';
    const base = q[SC.despues];
    const rows = Object.keys(q).map((k) => {
      const yrs = +k.slice(0, 4) - S.fire_year;
      const rec = k === SC.antes ? null : Math.max(0, Math.min(1, (q[k] - base) / (r[k] - base)));
      const lbl = k === SC.antes ? 'Antes del incendio' : k === SC.despues ? 'Tras el incendio' : `${yrs} año${yrs > 1 ? 's' : ''} después`;
      return `<tr><td>${lbl}<br><small class="muted">${day(k)}</small></td><td>${fmt(q[k], 2)}</td><td>${fmt(r[k], 2)}</td>
        <td>${rec == null ? '—' : `${fmt(rec * 100)} %<div class="track"><div class="fill" style="width:${rec * 100}%;background:#1a9850"></div></div>`}</td></tr>`;
    }).join('');
    return `<h2>¿Cuánto ha reverdecido?</h2>
      <table class="recov"><thead><tr><th>Imagen</th><th>NDVI quemado</th><th>NDVI sin quemar</th><th>Recuperado</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="muted">NDVI medio (verdor) de lo que ardió con severidad moderada-alta o alta, frente al monte que no ardió, en las mismas fechas.
      "Recuperado" es la parte de la diferencia que ya se ha cerrado desde el incendio. Que vuelva el verde no significa que haya vuelto el bosque:
      los primeros años son sobre todo matorral, hierba y rebrotes.</p>`;
  }
  const sev = S.severity;
  const sevHigh = (sev['Moderada-alta'] || 0) + (sev.Alta || 0);
  const pine = S.pine_ha ?? (S.veg_before['Pinar de pino carrasco'] || 0) + (S.veg_before['Pinar de rodeno (P. pinaster)'] || 0) + (S.veg_before['Bosque mixto pino + frondosas'] || 0)
    + (S.veg_before['Pinar de montaña (P. nigra, P. sylvestris)'] || 0);
  const feas = S.feasibility;
  const feasOk = (feas['Alta (≥70)'] || 0) + (feas['Media (45–70)'] || 0);
  const potLabels = Object.fromEntries(Object.entries(leg.pot).map(([k, v]) => [v, POT_INFO[k]?.corto || v]));
  const potShort = Object.fromEntries(Object.entries(S.potential).map(([k, v]) => [potLabels[k] || k, v]));
  const T = S.arboles;
  const mill = (n) => `${fmt(n / 1e6, 1)} M`;
  const mun = Object.fromEntries(Object.entries(S.municipios || {}).map(([k, v]) => [k, v.total]));
  return `
    <div class="kpis">
      <div class="kpi accent"><b>${F.official.value}</b><span>${F.official.label}</span></div>
      <div class="kpi"><b>${ha(S.ems_ha)}</b><span>área quemada cartografiada por satélite (Copernicus ${F.ems})</span></div>
      <div class="kpi"><b>${ha(S.forest_ha)}</b><span>de esa área era forestal (${fmt((S.forest_ha / S.grid_ha) * 100)} %)</span></div>
      ${HAS_PN ? `<div class="kpi"><b>${ha(S.pn_ha)}</b><span>dentro ${PARK_IN}</span></div>` : ''}
      <div class="kpi accent"><b>${ha(S.public_ha)}</b><span>es monte público catalogado (${fmt((S.public_ha / S.grid_ha) * 100, 1)} %)</span></div>
      <div class="kpi"><b>${ha(S.recurrent_ha)}</b><span>ya había ardido al menos una vez desde ${F.firesFrom}</span></div>
      ${T ? `<div class="kpi accent"><b>≈ ${mill(T.total)} árboles</b><span>en la zona quemada (entre ${mill(T.total_ci90[0])} y ${mill(T.total_ci90[1])})</span></div>
      <div class="kpi accent"><b>≈ ${mill(T.muertos)} muertos</b><span>${F.arbolesNota}</span></div>` : ''}
    </div>
    <div class="callout">
      <b>En pocas palabras.</b> El ${fmt((sevHigh / S.grid_ha) * 100)} % del área ardió con severidad moderada-alta o alta.
      Antes dominaban los pinares (${ha(pine)}), pero en la mayor parte de este terreno la vegetación natural sería
      ${F.potential}. Es viable recuperar esa vegetación en
      <b>${ha(feasOk)}</b> (${fmt((feasOk / S.forest_ha) * 100)} % del área forestal), parte de forma natural y parte con ayuda.
      ${S.public_ha / S.grid_ha < 0.1 ? 'Casi todo es <b>propiedad privada</b>, así que el plan depende de acuerdos con propietarios.'
        : `El ${fmt((S.public_ha / S.grid_ha) * 100)} % es <b>monte público</b>, donde ${ADMIN} puede actuar directamente; en el resto, sobre todo privado, hacen falta acuerdos con los propietarios.`}
      ${F.calloutExtra ? F.calloutExtra(S, ha) : ''}
    </div>
    <h2>Severidad del fuego</h2>
    ${bars(sev, byLabel(C.sevLbl, C.sev))}
    <h2>Qué había antes</h2>
    ${bars(S.veg_before, byLabel(leg.veg, C.veg))}
    <h2>Qué debería haber (vegetación potencial)</h2>
    ${bars(potShort, (k) => C.pot[Object.keys(POT_INFO).find((i) => POT_INFO[i].corto === k)])}
    <h2>Por municipio</h2>
    ${bars(mun, () => '#7a6a5a')}
    <p class="muted">${F.munNota || 'Superficie vista quemada por satélite; las cifras oficiales por municipio suelen ser mayores porque usan el perímetro exterior.'}</p>
    ${T ? `<h2>¿Cuántos árboles ardieron?</h2>
    <table><thead><tr><th>Tipo de bosque</th><th>ha</th><th>árboles/ha</th><th>árboles</th></tr></thead><tbody>
      ${Object.entries(T.por_clase).filter(([, c]) => c.arboles > 0).map(([k, c]) => `<tr><td>${wikiLabel(k)}</td><td>${fmt(c.ha)}</td><td>${fmt(c.pies_ha)}</td><td>${fmt(c.arboles)}</td></tr>`).join('')}
    </tbody><tfoot><tr><td>Total</td><td></td><td></td><td>${fmt(T.total)}</td></tr></tfoot></table>
    <p class="muted">Árboles con tronco de al menos 7,5 cm de diámetro, según ${T.parcelas_dentro} parcelas del Inventario Forestal Nacional
    (IFN3, medidas en 2006) que caen dentro del área quemada. De ellos, unos ${mill(T.muertos_coniferas)} pinos habrían muerto (no rebrotan)
    y unas ${fmt(T.muertos_frondosas / 1e3)} mil frondosas; el resto de frondosas (${mill(T.frondosas - T.muertos_frondosas)}) debería rebrotar.
    No incluye árboles jóvenes ni dispersos en el matorral.${T.ha_ardidas_tras_ifn ? ` Tampoco cuenta ${ha(T.ha_ardidas_tras_ifn)} que volvieron
    a arder después del inventario${F.reburnNota ?? ' (sobre todo en el incendio de Andilla de 2012)'}: allí solo había regenerado joven.` : ''} Ver método en Fuentes.</p>` : ''}
    ${recoveryTable()}
    ${CEAM_REF ? `<h2>Comparación con el CEAM</h2>${ceamTable()}` : ''}
    <h2>¿De quién es?</h2>
    ${bars(S.owner, byLabel(leg.owner, C.owner))}
    <h2>¿Es posible recuperarlo?</h2>
    ${bars(feas, byLabel(leg.feas, C.feas))}
    <p class="muted">Viabilidad de llegar a la vegetación potencial en ~30 años, combinando severidad, capacidad de rebrote
    de lo que había, incendios previos, pendiente y el recubrimiento ya visible por satélite. Pulsa cualquier punto del mapa para ver su ficha.</p>
  `;
}

// huella del HTML del resumen (FNV-1a de 32 bits, 8 hex): la escribe scripts/prerender_summary.mjs en data-prerender
export function summaryHash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
