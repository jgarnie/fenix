#!/usr/bin/env node
// Marca de versión del código de la web (caché del navegador): escribe var stamp = '<versión>-<huella>' (→ window.FENIX_V)
// en el index.html de cada incendio (en localhost se sigue usando Date.now(), sin caché). index.html y app.js piden app.js, summary.js,
// fire.js, series.js y style.css con ?v=<marca>, así que el navegador los reutiliza entre visitas (GitHub Pages:
// Cache-Control max-age=600 y después revalida) y cualquier cambio en esos ficheros o en public/version.json cambia la marca
// y obliga a pedirlos de nuevo.
// La huella es un SHA-256 (8 hex) del contenido de app.js, style.css, series.js, summary.js y los fire.js de todos los incendios.
//
// Uso: node scripts/stamp_assets.mjs           escribe la marca (lo llama bump_version.mjs y el despliegue de Pages)
//      node scripts/stamp_assets.mjs --check   sale con error si algún index.html no tiene la marca actual
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const RE = /var stamp = '[^']*'/;

// páginas de incendio: public/index.html y public/<dir>/index.html con la marca
const pages = [path.join(PUB, 'index.html'), ...fs.readdirSync(PUB, { withFileTypes: true })
  .filter((d) => d.isDirectory()).map((d) => path.join(PUB, d.name, 'index.html'))]
  .filter((f) => fs.existsSync(f) && RE.test(fs.readFileSync(f, 'utf8')));
const code = ['app.js', 'style.css', 'series.js', 'summary.js'].map((f) => path.join(PUB, f))
  .concat(pages.map((p) => path.join(path.dirname(p), 'fire.js')).filter((f) => fs.existsSync(f)))
  .sort();
const h = crypto.createHash('sha256');
for (const f of code) h.update(path.relative(PUB, f)).update('\0').update(fs.readFileSync(f)).update('\0');
const { version } = JSON.parse(fs.readFileSync(path.join(PUB, 'version.json'), 'utf8'));
const stamp = `${version}-${h.digest('hex').slice(0, 8)}`;

const check = process.argv.includes('--check');
let stale = 0;
for (const p of pages) {
  const s = fs.readFileSync(p, 'utf8');
  const next = s.replace(RE, `var stamp = '${stamp}'`);
  if (next === s) continue;
  stale++;
  if (!check) fs.writeFileSync(p, next);
}
const rel = pages.map((p) => path.relative(ROOT, p)).join(', ');
if (check) {
  if (stale) { console.error(`Marca de versión desactualizada en ${stale} de ${pages.length} páginas: ejecutar node scripts/stamp_assets.mjs`); process.exit(1); }
  console.log(`FENIX_V = ${stamp} (al día en ${rel})`);
} else console.log(`FENIX_V = ${stamp} → ${rel}${stale ? '' : ' (sin cambios)'}`);
