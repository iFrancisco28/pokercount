// Comprueba que todas las claves de texto usadas en el código existen en cada idioma.
// Uso: node scripts/check-i18n.mjs   (sale con error si falta alguna en es.json)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|html)$/.test(f) && !p.includes('api-client')) files.push(p);
  }
})('src/app');

const used = new Set();
const dynamic = [];
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/'([a-zA-Z]+\.[a-zA-Z.]+)'\s*\|\s*transloco/g)) used.add(m[1]);
  for (const m of text.matchAll(/translate\('([a-zA-Z]+\.[a-zA-Z.]+)'/g)) used.add(m[1]);
  for (const m of text.matchAll(/\(\s*([a-zA-Z.?' :]+)\s*\)\s*\|\s*transloco/g))
    for (const k of m[1].matchAll(/'([a-zA-Z]+\.[a-zA-Z.]+)'/g)) used.add(k[1]);
  for (const m of text.matchAll(/'([a-zA-Z]+\.[a-zA-Z.]+\.)'\s*\+/g)) dynamic.push(m[1]);
}

const get = (obj, key) => key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
let failed = false;
for (const lang of ['es', 'en']) {
  const dict = JSON.parse(readFileSync(`public/i18n/${lang}.json`, 'utf8'));
  const missing = [...used].filter((k) => !k.endsWith('.') && typeof get(dict, k) !== 'string');
  const missingPrefixes = dynamic.filter((p) => typeof get(dict, p.slice(0, -1)) !== 'object');
  if (missing.length || missingPrefixes.length) {
    console.log(`${lang}: faltan ${missing.length + missingPrefixes.length}:`, [...missing, ...missingPrefixes].join(', '));
    if (lang === 'es') failed = true;
  } else console.log(`${lang}: ${used.size} claves OK`);
}
process.exit(failed ? 1 : 0);
