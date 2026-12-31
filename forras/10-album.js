// ==UserScript==
// @name         SF Album segítő
// @namespace    sf-album-helyi
// @version      2.11.0
// @description  Albumcélpontok, győzelmi esélyek és személyre szabott teendők a Shakes & Fidgethez.
// @match        https://sfgame.net/*
// @match        https://*.sfgame.net/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==

// Alapból csak olvassa a játékhoz amúgy is megérkező válaszokat. Minden adat a böngészőben marad.
// Két kivétel van: a „Lista letöltése” gomb egy nyilvános játékoslistát tölt le (nem a játékszerverről), a bekapcsolt automata
// albumtámadás (87-tamadas.js) pedig ugyanezt a listát tölti le, valamint ranglistát és profilokat néz meg és támad a játékszerveren.
// Az album- és tárgyformátum forrása: github.com/the-marenga/sf-api (MIT).
(() => {
  'use strict';
  if (window.__sfAlbum) return;

  const VERSION = '2.11.0';

  // ---------- Album: pozíció <-> tárgy ----------
  const EPIC = 50;
  const ITEM_LEN = 19;
  // [első pozíció, vége (nem tartozik bele), tárgytípus, kaszt vagy -1]; felváltva sima / epikus
  const SECTIONS = [
    [801, 1011, 8, -1], [1011, 1051, 8, -1], [1051, 1211, 9, -1], [1211, 1251, 9, -1],
    [1251, 1325, 10, -1], [1325, 1365, 10, -1],
    [1365, 1665, 1, 0], [1665, 1705, 1, 0], [1705, 1805, 2, 0], [1805, 1845, 2, 0],
    [1845, 1945, 3, 0], [1945, 1985, 3, 0], [1985, 2085, 4, 0], [2085, 2125, 4, 0],
    [2125, 2225, 5, 0], [2225, 2265, 5, 0], [2265, 2365, 6, 0], [2365, 2405, 6, 0],
    [2405, 2505, 7, 0], [2505, 2545, 7, 0],
    [2545, 2645, 1, 1], [2645, 2685, 1, 1], [2685, 2785, 3, 1], [2785, 2825, 3, 1],
    [2825, 2925, 4, 1], [2925, 2965, 4, 1], [2965, 3065, 5, 1], [3065, 3105, 5, 1],
    [3105, 3205, 6, 1], [3205, 3245, 6, 1], [3245, 3345, 7, 1], [3345, 3385, 7, 1],
    [3385, 3485, 1, 2], [3485, 3525, 1, 2], [3525, 3625, 3, 2], [3625, 3665, 3, 2],
    [3665, 3765, 4, 2], [3765, 3805, 4, 2], [3805, 3905, 5, 2], [3905, 3945, 5, 2],
    [3945, 4045, 6, 2], [4045, 4085, 6, 2], [4085, 4185, 7, 2], [4185, 4225, 7, 2],
  ];
  const TYPE_NAMES = ['', 'fegyver', 'pajzs', 'mellvért', 'cipő', 'kesztyű', 'sisak', 'öv', 'amulett', 'gyűrű', 'talizmán'];

  const posByItem = new Map();
  const typeByPos = new Map();
  SECTIONS.forEach(([start, end, type, cls], i) => {
    const epic = i % 2 === 1;
    for (let pos = start; pos < end; pos++) {
      const rel = pos - start + 1;
      // Páncéloknál az epikus sáv 10. és 11. helye nem létezik.
      if (epic && type >= 3 && type <= 7 && (rel === 10 || rel === 11)) continue;
      const model = epic ? rel + 49 : type === 10 ? rel : Math.ceil(rel / 5);
      if (!epic && model >= EPIC) continue;
      const color = epic || type === 10 ? 1 : ((rel - 1) % 5) + 1;
      posByItem.set(`${type}/${cls}/${model}/${color}`, pos);
      typeByPos.set(pos, (epic ? 'epikus ' : '') + TYPE_NAMES[type]);
    }
  });

  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  function itemPos(f) {
    const type = num(f[0]) & 0xff;
    if (type < 1 || type > 10) return null;
    const raw = num(f[3]) & 0xffff;
    const model = raw % 1000;
    const cls = type <= 7 ? Math.floor(raw / 1000) : -1;
    let color = 1;
    if (model < EPIC && type !== 10) {
      let sum = 0;
      for (let i = 5; i <= 12; i++) sum += num(f[i]);
      color = (sum % 5) + 1;
    }
    return posByItem.get(`${type}/${cls}/${model}/${color}`) ?? null;
  }

  function parseEquipment(value) {
    const f = value.split('/');
    const out = new Set();
    for (let i = 0; i + 4 <= f.length; i += ITEM_LEN) {
      const pos = itemPos(f.slice(i, i + ITEM_LEN));
      if (pos !== null) out.add(pos);
    }
    return [...out];
  }

  function parseBook(value) {
    const b64 = value.split('/')[0].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = atob(b64);
    const owned = new Set();
    for (let i = 0; i < bytes.length; i++) {
      const byte = bytes.charCodeAt(i);
      for (let bit = 0; bit < 8; bit++) {
        const pos = i * 8 + bit + 1;
        if (byte & (0x80 >> bit) && typeByPos.has(pos)) owned.add(pos);
      }
    }
    return owned;
  }

  function parseResponse(text) {
    const out = {};
    for (const part of text.replace(/^[^a-zA-Z]+/, '').replace(/\|+$/, '').split('&')) {
      const i = part.indexOf(':');
      if (i < 1) continue;
      out[part.slice(0, i).split(/[.(]/)[0].toLowerCase()] = part.slice(i + 1);
    }
    return out;
  }

