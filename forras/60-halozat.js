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
  const gameFetch = window.fetch.bind(window);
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
      try {
        const [input, init = {}] = args;
        noteRequest(new URL(input?.url ?? input, location.href).href, init.method ?? input?.method ?? 'GET',
          [...new Headers(init.headers ?? input?.headers)], init.credentials ?? input?.credentials ?? 'same-origin');
      } catch { /* a játékot semmi esetre se zavarjuk */ }
      const response = await target.apply(self, args);
      if (GAME_URL.test(response.url)) {
        response.clone().text().then((t) => safeHandle(response.url, t), () => {});
      }
      return response;
    },
  });

  const xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    const full = new URL(url, location.href).href;
    this.sfAlbumHeaders = null;
    if (GAME_URL.test(full)) {
      const headers = this.sfAlbumHeaders = [];
      this.addEventListener('loadstart', () => noteRequest(full, method, headers, this.withCredentials ? 'include' : 'same-origin'), { once: true });
      this.addEventListener('load', () => {
        try {
          const r = this.response;
          const text = typeof r === 'string' ? r : r instanceof ArrayBuffer ? new TextDecoder().decode(r) : null;
          if (text) safeHandle(full, text);
        } catch { /* a játékot semmi esetre se zavarjuk */ }
      }, { once: true });
    }
    return xhrOpen.call(this, method, url, ...rest);
  };
  const xhrHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    this.sfAlbumHeaders?.push([name, value]);
    return xhrHeader.call(this, name, value);
  };

