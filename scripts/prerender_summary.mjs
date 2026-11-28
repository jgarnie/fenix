#!/usr/bin/env node
// Resumen prerenderizado: escribe en el index.html de cada incendio el HTML de la pestaña «Resumen» (KPI, «En pocas
// palabras», barras y tablas) para que se vea en el primer pintado, legible sin JavaScript y sin esperar a los datos.
// Usa la MISMA función que app.js (summaryHtml de public/summary.js) con data/meta.json, data/ceam_zonas.geojson, fire.js
// y series.js; no recalcula nada ni hace peticiones. Escribe entre <!-- prerender:summary --> y <!-- /prerender:summary -->
// dentro de #tab-resumen, y la huella del HTML (summaryHash) en data-prerender. app.js genera el HTML con los datos que
// descarga y, si la huella coincide, deja el prerenderizado tal cual; si no (datos o código nuevos), lo vuelve a pintar.
// No depende de la marca de versión (stamp_assets.mjs solo toca la línea var stamp = …), así que el orden entre ambos da igual.
// Necesita los datos locales (public/<incendio>/data/, no versionados): no se ejecuta en el despliegue de Pages.
//
// Uso: node scripts/prerender_summary.mjs           escribe el resumen en los index.html (tras build_data.py/trees.py o al
//                                                   cambiar summary.js, series.js o los textos de un fire.js)
//      node scripts/prerender_summary.mjs --check   sale con error si algún resumen prerenderizado no está al día
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
// carpeta dentro de public/ ('' = raíz, Espadà); la misma lista que FIRES en build_api.mjs
const DIRS = ['', 'bejis', 'tietar', 'villanueva-de-viver'];
const BLOCK = /(<section[^>]*\bid="tab-resumen")[^>]*>\s*<!-- prerender:summary[^>]*-->[\s\S]*?<!-- \/prerender:summary -->\s*<\/section>/;

const check = process.argv.includes('--check');
const { summaryHtml, summaryHash } = await import(pathToFileURL(path.join(PUB, 'summary.js')).href);
const { POT_INFO } = await import(pathToFileURL(path.join(PUB, 'series.js')).href);
let stale = 0, missing = 0;
for (const dir of DIRS) {
  const base = path.join(PUB, dir);
  const file = path.join(base, 'index.html');
  const rel = path.relative(ROOT, file);
  const metaFile = path.join(base, 'data', 'meta.json');
  if (!fs.existsSync(metaFile)) { console.warn(`${rel}: falta ${path.relative(ROOT, metaFile)} (sin datos locales), se omite`); missing++; continue; }
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  const ceamFile = path.join(base, 'data', 'ceam_zonas.geojson');
  const ceamZonas = fs.existsSync(ceamFile) ? JSON.parse(fs.readFileSync(ceamFile, 'utf8')) : { features: [] };
  const { FIRE: F } = await import(pathToFileURL(path.join(base, 'fire.js')).href);
  const html = summaryHtml({ S: meta.stats, F, leg: meta.legends, POT_INFO, ceamZonas });
  const hash = summaryHash(html);
  const src = fs.readFileSync(file, 'utf8');
  if (!BLOCK.test(src)) { console.error(`${rel}: no encuentro <section id="tab-resumen"> con los marcadores <!-- prerender:summary -->`); process.exit(1); }
  // función de reemplazo: el HTML puede llevar «$» y no debe interpretarse como patrón
  const next = src.replace(BLOCK, (_, open) => `${open} data-prerender="${hash}">`
    + `<!-- prerender:summary (scripts/prerender_summary.mjs; datos de ${meta.generated || '?'}, no editar a mano) -->`
    + `${html}<!-- /prerender:summary --></section>`);
  if (next === src) { console.log(`${rel}: al día (${hash})`); continue; }
  stale++;
  if (check) console.error(`${rel}: resumen prerenderizado desactualizado (debería ser ${hash})`);
  else { fs.writeFileSync(file, next); console.log(`${rel}: resumen escrito (${hash}, ${(html.length / 1024).toFixed(1)} KB)`); }
}
if (check && stale) { console.error(`Resumen desactualizado en ${stale} página(s): ejecutar node scripts/prerender_summary.mjs`); process.exit(1); }
if (missing && check) console.warn(`${missing} incendio(s) sin datos locales: no comprobados`);
