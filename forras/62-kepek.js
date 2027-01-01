  // ---------- A játék képei ----------
  // A játék egy képernyő képeit csak akkor tölti le, amikor először odamész, és tíz perc múlva mindet újra lekérdezi. Emiatt várat magára
  // például a kazamata. A cím tartalmazza a fájl ellenőrző összegét, tehát ami egyszer megjött, az sosem avul el: nem kérdezünk rá újra.
  // Az asztali program ezen felül előre le is tölti a képeket (egyszer, játékfrissítés után újra), ezért utána minden képernyő a lemezről nyílik.
  const ASSET = /^(https:\/\/cdn\.sfgame\.net\/[^?]+\/WebGL\/)([^?]+)\?(h=[0-9a-f]{32}|t)/i;
  const assets = { busy: 0, at: -1e9, base: '', left: 0, total: 0 };
  const ASSET_VOICE = /^sounds\/voice\/(\w+)\//; // a beszédhang öt nyelven van meg, csak az kell, amelyiket a játék kéri
  const assetNeeded = (name, voice) => !/_sd(\/|$|-)/.test(name) && (ASSET_VOICE.exec(name)?.[1] ?? voice) === voice; // _sd: kis felbontás
  // Ebben a sorrendben töltjük: kazamaták, a többi képernyő, szörnyek és hangok, végül a ritkán kellő képek.
  const ASSET_ORDER = [/^(dungeon|tower|elemental|dot\/|locations\/(portal|tower|dot))/, /^(?!monsters|sounds\/|achievements\/|worldboss\/|mushroomdealer\/|portraits\/special|items\/legendaries)/, /^(monsters|sounds\/)/, /./];
  const assetRank = (name) => ASSET_ORDER.findIndex((r) => r.test(name));

  /** LZ4 kicsomagolás (a Unity így tömöríti a képlistát). */
  function unpackLz4(src, size) {
    const out = new Uint8Array(size);
    let i = 0;
    let o = 0;
    const more = (n) => {
      if (n !== 15) return n;
      let c;
      do {
        c = src[i++];
        n += c;
      } while (c === 255);
      return n;
    };
    while (i < src.length) {
      const token = src[i++];
      const plain = more(token >> 4);
      out.set(src.subarray(i, i + plain), o);
      i += plain;
      o += plain;
      if (i >= src.length) break;
      const from = o - (src[i] | (src[i + 1] << 8));
      i += 2;
      const copy = more(token & 15) + 4;
      if (from < 0 || from >= o) throw new Error('hibás tömörítés');
      for (let k = 0; k < copy; k++) out[o++] = out[from + k];
    }
    if (o !== size) throw new Error('hibás méret');
    return out;
  }

  /** A játék képlistája (Unity AssetBundleManifest): [név, ellenőrző összeg] párok. */
  function readAssetList(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const latin = new TextDecoder('latin1');
    const unpack = (src, size, kind) => {
      if (kind === 0) return src;
      if (kind === 2 || kind === 3) return unpackLz4(src, size);
      throw new Error(`ismeretlen tömörítés (${kind})`);
    };
    let at = 0;
    const text = () => {
      const end = bytes.indexOf(0, at);
      const s = latin.decode(bytes.subarray(at, end));
      at = end + 1;
      return s;
    };
    if (text() !== 'UnityFS') throw new Error('ismeretlen formátum');
    at += 4;
    text();
    text();
    at += 8;
    const [packed, plain, flags] = [view.getUint32(at), view.getUint32(at + 4), view.getUint32(at + 8)];
    if (flags & 0x80) throw new Error('ismeretlen elrendezés');
    at = (at + 12 + 15) & ~15;
    const info = unpack(bytes.subarray(at, at + packed), plain, flags & 63);
    at += packed;
    if (flags & 0x200) at = (at + 15) & ~15;
    const table = new DataView(info.buffer, info.byteOffset, info.byteLength);
    const blocks = Array.from({ length: table.getUint32(16) }, (_, i) => {
      const size = table.getUint32(24 + i * 10);
      const block = unpack(bytes.subarray(at, at + size), table.getUint32(20 + i * 10), table.getUint16(28 + i * 10) & 63);
      at += size;
      return block;
    });
    const data = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0));
    blocks.reduce((n, b) => (data.set(b, n), n + b.length), 0);

    // A névsor és az összegek két egymást követő tömb, ugyanannyi elemmel; a helyüket az árulja el, hogy végig értelmesek.
    const d = new DataView(data.buffer);
    const readAt = (o) => {
      const count = d.getUint32(o, true);
      if (count < 20 || count > 50000) return null;
      const names = new Map();
      let i = o + 4;
      for (let n = 0; n < count; n++) {
        if (i + 8 > data.length) return null;
        const id = d.getInt32(i, true);
        const size = d.getUint32(i + 4, true);
        if (!size || size > 300 || i + 8 + size > data.length) return null;
        const name = latin.decode(data.subarray(i + 8, i + 8 + size));
        if (!/^[\w./ -]+$/.test(name)) return null;
        names.set(id, name);
        i = (i + 8 + size + 3) & ~3;
      }
      i += 4 + 4 * d.getUint32(i, true);
      if (d.getUint32(i, true) !== count) return null;
      i += 4;
      const list = [];
      for (let n = 0; n < count; n++) {
        const hash = [...data.subarray(i + 4, i + 20)].map((b) => b.toString(16).padStart(2, '0')).join('');
        list.push([names.get(d.getInt32(i, true)), hash]);
        i += 24 + 4 * d.getUint32(i + 20, true);
      }
      return list;
    };
    for (let o = 0; o + 8 < data.length; o += 4) {
      const list = readAt(o);
      if (list) return list;
    }
    throw new Error('nincs benne névsor');
  }

  /** A játék egyik képcsomagját kéri: ami megvan a lemezen, azért nem megy ki kérés. */
  async function assetFetch(run, args, url, [, base, name, kind]) {
    const fixed = kind[0] === 'h';
    const voice = ASSET_VOICE.exec(name)?.[1];
    if (voice && voice !== load('hang', 'en')) store('hang', voice);
    assets.busy++;
    try {
      return await run(fixed ? [args[0], { ...args[1], cache: 'force-cache' }] : args);
    } finally {
      assets.busy--;
      assets.at = performance.now();
      if (!fixed) fetchAhead(url, base, args[1]?.credentials).catch((e) => console.info('[SF Album] képek: az előre letöltés leállt:', e.message));
    }
  }

  /** Előre letölti a képeket, de csak akkor, amikor a játék maga nem tölt semmit. */
  async function fetchAhead(listUrl, base, credentials) {
    if (!desktop?.gyorsitotar || assets.base === base) return;
    assets.base = base;
    const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
    const quiet = async () => {
      while (assets.busy || gameBusy || performance.now() - assets.at < 700 || navigator.onLine === false) await wait(200);
    };
    const pull = async (url) => {
      const response = await plainFetch(`${url}#elore`, { credentials, cache: 'force-cache', priority: 'low' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    };
    await wait(3000);
    await quiet();
    const list = readAssetList(await pull(listUrl));

    // Megjegyezzük, mi van már meg (fájlonként egy bit). Ha a lemezről közben törölték, elölről kezdjük, de legfeljebb kétszer:
    // ha a gép valamiért nem tartja meg a fájlokat, ne töltse le őket minden indításkor.
    const sign = `${base}|${list.length}|${list.reduce((h, [, hash]) => (Math.imul(h, 31) + parseInt(hash.slice(0, 8), 16)) | 0, 7)}`;
    let saved = load('kepek', null);
    if (saved?.sign !== sign) saved = { sign, bytes: 0, done: '', lost: 0 };
    else if ((await desktop.gyorsitotar()) < saved.bytes * 0.7) saved = { sign, bytes: 0, done: '', lost: saved.lost + 1 };
    if (saved.lost > 2) throw new Error('a gép nem tartja meg a letöltött fájlokat');
    const done = new Uint8Array(Math.ceil(list.length / 8));
    done.set(Uint8Array.from(atob(saved.done), (c) => c.charCodeAt(0)).subarray(0, done.length));
    const voice = load('hang', 'en');
    const needed = list.map((_, i) => i).filter((i) => assetNeeded(list[i][0], voice));
    const queue = needed.filter((i) => !(done[i >> 3] & (1 << (i & 7)))).sort((a, b) => assetRank(list[a][0]) - assetRank(list[b][0]));
    const save = () => store('kepek', { ...saved, done: btoa(String.fromCharCode(...done)) });
    assets.total = needed.length;
    assets.left = queue.length;
    if (!queue.length) return;
    const began = performance.now();
    const before = saved.bytes;
    let errors = 0;
    console.info(`[SF Album] képek: ${queue.length} fájl előre letöltése indul`);
    const worker = async () => {
      while (queue.length && errors < 10) {
        await quiet();
        const i = queue.shift();
        if (i === undefined) break;
        try {
          const { length } = await pull(`${base}${list[i][0]}?h=${list[i][1]}`);
          saved.bytes += length;
          done[i >> 3] |= 1 << (i & 7);
          assets.left--;
          if (assets.left % 25 === 0) {
            save();
            scheduleRender(3000);
          }
        } catch {
          errors++;
          await wait(3000);
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    save();
    console.info(`[SF Album] képek: ${errors < 10 ? 'kész' : 'félbehagyva, a következő indításkor folytatom'}, ${Math.round((saved.bytes - before) / 1e6)} MB, ${Math.round((performance.now() - began) / 1000)} mp, hiba: ${errors}`);
    assets.left = 0;
    scheduleRender();
  }

