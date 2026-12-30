// A forras/ mappa darabjait egyetlen szkriptté fűzi: node epit.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('forras/', import.meta.url);
const out = readdirSync(dir).filter((f) => f.endsWith('.js')).sort().map((f) => readFileSync(new URL(f, dir), 'utf8')).join('');
writeFileSync(new URL('kiegeszito/sf-album.user.js', import.meta.url), out);
