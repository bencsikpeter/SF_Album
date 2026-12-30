  // ---------- Hálózati figyelés ----------
  const GAME_URL = /^https:\/\/[^/]+\.sfgame\.[a-z]+\/(cmd|req)\.php/i;
  const safeHandle = (url, text) => {
    try {
      handle(url, text);
    } catch (e) {
      console.warn('[SF Album] nem értelmezhető válasz', e);
    }
  };

  window.fetch = new Proxy(window.fetch, {
    async apply(target, self, args) {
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
    if (GAME_URL.test(full)) {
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

