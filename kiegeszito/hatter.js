// Csak kérésre fut, és kizárólag a nyilvános játékoslistát tölti le.
const SITE = 'https://hof-cache.marenga.dev/';
const MAX_BYTES = 40e6;

async function download({ ident, known }) {
  if (!/^[a-z0-9]{1,60}$/.test(ident)) return { error: 'ismeretlen szerver' };
  const options = { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache' };
  const version = await fetch(`${SITE}${ident}.version`, options);
  if (version.status === 404) return { missing: true };
  if (!version.ok) return { error: `HTTP ${version.status}` };
  // A .version másodpercre kerekített idő, a listában ezredmásodpercek is vannak.
  const time = Date.parse(await version.text());
  if (known && time <= known) return { same: true };
  const list = await fetch(`${SITE}${ident}.zhof`, options);
  if (list.status === 404) return { missing: true };
  if (!list.ok) return { error: `HTTP ${list.status}` };
  const size = Number(list.headers.get('content-length'));
  if (size > MAX_BYTES) {
    await list.body.cancel();
    return { tooBig: size };
  }
  const bytes = await list.arrayBuffer();
  return bytes.byteLength > MAX_BYTES ? { tooBig: bytes.byteLength } : { bytes };
}

browser.runtime.onMessage.addListener((message) => download(message).catch((e) => ({ error: String(e?.message ?? e) })));
