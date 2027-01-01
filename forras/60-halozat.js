  // ---------- Gyorsaság ----------
  // A te kattintásod az első: amíg a játék kérése fut, vagy épp kattintgatsz, a segéd nem küld semmit, és nem számol a fő szálon.
  let lastTouch = -1e9; // mikor nyúltál utoljára a játékhoz (performance.now)
  let gameBusy = 0; // ennyi kérésre vár most a játék
  for (const type of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(type, (e) => { if (e.isTrusted) lastTouch = performance.now(); }, { capture: true, passive: true });
  /** Akkor futtatja, amikor a játéknak nincs dolga, de legfeljebb ennyi ezredmásodperc múlva. */
  const whenIdle = (fn, timeout) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout }) : setTimeout(fn, 0));
  /**
   * Megvárja, amíg nem játszol: nincs futó kérés, és ennyi ideje nem nyúltál a játékhoz. A szerver egyszerre csak egy kérést szolgál ki,
   * ezért amit a segéd közben küld, az a te kattintásodat tartaná fel.
   */
  async function gameQuiet(idle, atMost = Infinity) {
    const until = performance.now() + atMost;
    while ((gameBusy || performance.now() - lastTouch < idle) && performance.now() < until && autoLive()) {
      auto.waiting = true;
      await new Promise((r) => { setTimeout(r, 250); });
    }
    auto.waiting = false;
  }

  // A böngésző minden kérés elé egy külön előkérést (CORS preflight) küldene, mert a játék saját pg- fejléceket használ: így minden
  // kattintás két kör a szerverig. Az asztali programban ezeket a fejléceket a program teszi rá a kérésre, így elég egy kör.
  const desktop = window.sfAsztali; // böngészőben nincs ilyen, ott minden marad a régiben
  const isPg = (name) => /^pg-/i.test(name);
  /** A pg- fejléceket átadja a programnak; igaz, ha átvette, és a kérésből ki lehet hagyni őket. */
  function handOver(url, headers) {
    if (!desktop || !headers.length || !headers.every(([name]) => isPg(name))) return false;
    try {
      return desktop.fejlec(url, headers) === true;
    } catch {
      return false;
    }
  }

  // ---------- Hálózati figyelés ----------
  const GAME_URL = /^https:\/\/[^/]+\.sfgame\.[a-z]+\/(cmd|req)\.php/i;
  const safeHandle = (url, text) => {
    try {
      handle(url, text);
    } catch (e) {
      console.warn('[SF Album] nem értelmezhető válasz', e);
    }
  };

  // A játék legutóbbi kérésének formája (cím, fejlécek). Csak az automata támadás használja, és csak a memóriában él.
  let gameRequest = null; // { url, headers: [[név, érték]], credentials }
  let oddRequest = ''; // ha a játék nem az ismert formában kérdez, itt látszik, hogyan
  const plainFetch = window.fetch.bind(window);
  const gameFetch = (url, init) => (handOver(url, init.headers) ? plainFetch(url, { ...init, headers: [] }) : plainFetch(url, init));
  /** A játék válaszát csak akkor dolgozzuk fel, amikor ő már végzett vele. */
  const handleLater = (url, text) => whenIdle(() => safeHandle(url, text), 150);
  function noteRequest(url, method, headers, credentials) {
    const req = new URL(url).searchParams.get('req') ?? '';
    // A bejelentkezés még a régi azonosítóval megy ki, abból nem lehet mintát venni.
    if (!GAME_URL.test(url)) return;
    if (/login|create/i.test(req)) {
      gameRequest = null; // karakterváltáskor a régi karakter azonosítóival többé nem mehet ki kérés
      return;
    }
    if (!/\/cmd\.php/i.test(url) || method.toUpperCase() !== 'GET' || !req) {
      oddRequest = `${method.toUpperCase()} ${new URL(url).pathname}`;
      return;
    }
    if (!gameRequest) console.info('[SF Album] kérésforma:', method.toUpperCase(), new URL(url).pathname, [...new URL(url).searchParams.keys()].join(), '| fejlécek:', headers.map(([k]) => k).join());
    gameRequest = { url, headers, credentials };
  }
  /** Ha a szerver új azonosítót ad, a mintában is azt használjuk. */
  function noteSession(data) {
    if (!gameRequest) return;
    if (data.cryptoid) {
      const url = new URL(gameRequest.url);
      url.searchParams.set('sid', data.cryptoid);
      gameRequest.url = url.href;
    }
    if (data.sessionid) gameRequest.headers = gameRequest.headers.map(([k, v]) => [k, k.toLowerCase() === 'pg-session' ? data.sessionid : v]);
  }

  window.fetch = new Proxy(window.fetch, {
    async apply(target, self, args) {
      let ours = false;
      let asset = null;
      try {
        const [input, init = {}] = args;
        const url = new URL(input?.url ?? input, location.href).href;
        asset = ASSET.exec(url);
        if (GAME_URL.test(url)) {
          ours = true;
          const method = init.method ?? input?.method ?? 'GET';
          const headers = [...new Headers(init.headers ?? input?.headers)];
          noteRequest(url, method, headers, init.credentials ?? input?.credentials ?? 'same-origin');
          if (method.toUpperCase() === 'GET' && handOver(url, headers)) args = [input?.url ? new Request(input, { headers: [] }) : input, { ...init, headers: [] }];
        }
      } catch { /* a játékot semmi esetre se zavarjuk */ }
      if (asset) return assetFetch((a) => target.apply(self, a), args, asset.input, asset);
      if (!ours) return target.apply(self, args);
      gameBusy++;
      try {
        const response = await target.apply(self, args);
        response.clone().text().then((t) => handleLater(response.url, t), () => {});
        return response;
      } finally {
        gameBusy--;
      }
    },
  });

  const xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    const full = new URL(url, location.href).href;
    this.sfAlbumHeaders = null;
    this.sfAlbumUrl = '';
    if (GAME_URL.test(full)) {
      const headers = this.sfAlbumHeaders = [];
      this.addEventListener('loadstart', () => noteRequest(full, method, headers, this.withCredentials ? 'include' : 'same-origin'), { once: true });
      this.sfAlbumUrl = method.toUpperCase() === 'GET' ? full : '';
      this.addEventListener('loadstart', () => { gameBusy++; }, { once: true });
      this.addEventListener('loadend', () => { gameBusy--; }, { once: true });
      this.addEventListener('load', () => {
        try {
          const r = this.response;
          const text = typeof r === 'string' ? r : r instanceof ArrayBuffer ? new TextDecoder().decode(r) : null;
          if (text) handleLater(full, text);
        } catch { /* a játékot semmi esetre se zavarjuk */ }
      }, { once: true });
    }
    return xhrOpen.call(this, method, url, ...rest);
  };
  const xhrHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    this.sfAlbumHeaders?.push([name, value]);
    if (desktop && this.sfAlbumUrl && isPg(name)) return undefined; // a send() dönti el, ki teszi rá
    return xhrHeader.call(this, name, value);
  };
  const xhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    if (desktop && this.sfAlbumUrl && this.sfAlbumHeaders) {
      const pg = this.sfAlbumHeaders.filter(([name]) => isPg(name));
      if (pg.length && !handOver(this.sfAlbumUrl, pg)) for (const [name, value] of pg) xhrHeader.call(this, name, value);
    }
    return xhrSend.apply(this, args);
  };

