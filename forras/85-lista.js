
  // ---------- Kész játékoslista a szerverről ----------
  // Csak a felhasználó kattintására töltődik le, a hof-cache.marenga.dev oldalról; a játékszerver felé nem megy kérés.
  const LIST_SITE = 'https://hof-cache.marenga.dev/';
  const LIST_CACHE = 'sfalbum-lista';
  const LIST_SHOWN = 20;
  const MIN_CHANCE = 0.3; // akit megnéztél, és ennél kisebb az esélyed, az kimarad
  const LIST_TYPES = { Weapon: 1, Shield: 2, BreastPlate: 3, FootWear: 4, Gloves: 5, Hat: 6, Belt: 7, Amulet: 8, Ring: 9, Talisman: 10 };
  const LIST_CLASSES = { Warrior: 0, Mage: 1, Scout: 2 };
  let roster = null; // { host, time, players: Map(azonosító -> játékos) }
  let rosterMsg = ['', ''];
  let rosterBusy = false;
  let rosterTried = null;
  let rosterRank = { key: '', roster: null, rows: [] };

  const listIdent = () => host.replace(/[^a-z0-9]/g, '');

  function listItemPos({ typ, class: cls, model_id: model, color }) {
    const type = LIST_TYPES[typ];
    const c = type <= 7 ? LIST_CLASSES[cls] : -1;
    return posByItem.get(`${type}/${c}/${model}/${model >= EPIC || type === 10 ? 1 : color}`);
  }

  /** Darabonként bontja ki és olvassa a listát, hogy a játék közben ne akadjon meg. */
  async function parseRoster(bytes) {
    const SEP = '{"equipment":';
    const found = new Map();
    let time = 0;
    const seekTime = (s) => {
      const m = /"export_time":"([^"]+)"/.exec(s);
      if (m) time = Date.parse(m[1]) || time;
    };
    const add = (json) => {
      const p = JSON.parse(json);
      const i = [...new Set(p.equipment.map(listItemPos).filter((pos) => pos !== undefined))];
      // e: hány tárgy van rajta. Az alig felszereltek az alvilági csaláshoz kellenek.
      const e = p.equipment.length;
      if (i.length || (p.level >= 100 && e <= NAKED_ITEMS)) found.set(String(p.uid), { n: p.name, l: p.level, i, e });
    };
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))
      .pipeThrough(new TextDecoderStream()).getReader();
    let rest = '';
    let started = false;
    let pause = performance.now() + 12;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      // Névben nem fordulhat elő az elválasztó, mert ott az idézőjel \" alakú.
      const parts = (rest + value).split(SEP);
      rest = parts.pop();
      for (const part of parts) {
        if (started) add(SEP + part.replace(/,\s*$/, ''));
        else seekTime(part);
        started = true;
      }
      if (performance.now() > pause) {
        await new Promise((r) => { setTimeout(r, 4); });
        pause = performance.now() + 12;
      }
    }
    const last = started && /^(.*"level":\d+[^{}]*\})(.*)$/s.exec(rest);
    if (!last) throw new Error('ismeretlen listaformátum');
    add(SEP + last[1]);
    seekTime(last[2]);
    if (!found.size) throw new Error('üres lista');
    return { time, players: found };
  }

  /** A kiegészítő háttérrészét kéri meg a letöltésre. Tampermonkey alatt nincs ilyen, ott null jön vissza. */
  function askBackground(known) {
    return new Promise((resolve) => {
      const id = `${Date.now()}-${Math.random()}`;
      const finish = (value) => {
        window.removeEventListener('message', onMessage);
        clearTimeout(timer);
        resolve(value);
      };
      const onMessage = (e) => {
        if (e.source !== window || e.data?.sfAlbumValasz !== id) return;
        if (e.data.ack) {
          clearTimeout(timer);
          timer = setTimeout(() => finish({ error: 'időtúllépés' }), 180000);
        } else {
          finish(e.data);
        }
      };
      let timer = setTimeout(() => finish(null), 1500);
      window.addEventListener('message', onMessage);
      window.postMessage({ sfAlbumKeres: id, ident: listIdent(), known }, location.origin);
    });
  }

  function say(text, className = '') {
    rosterMsg = [text, className];
    scheduleRender();
  }

  async function useRoster(bytes, forHost, keep) {
    say('Feldolgozom a listát…');
    const parsed = await parseRoster(bytes);
    if (forHost !== host) {
      say('');
      return; // közben másik szerverre léptél
    }
    roster = { host: forHost, ...parsed };
    say('');
    if (!keep) return;
    try {
      const cache = await caches.open(LIST_CACHE);
      await cache.put(`/sf-album/${forHost}`, new Response(bytes));
    } catch (e) {
      console.warn('[SF Album] a listát nem sikerült eltenni', e);
    }
  }

  let rosterQueue = Promise.resolve();
  /** Egyszerre egy listaművelet fut, a többi megvárja. */
  const rosterJob = (job) => {
    rosterQueue = rosterQueue.then(() => runRosterJob(job));
    return rosterQueue;
  };
  async function runRosterJob(job) {
    rosterBusy = true;
    try {
      await job(host);
    } catch (e) {
      console.warn('[SF Album] lista', e);
      say('Ezt a listát nem tudtam beolvasni. Lehet, hogy sérült a fájl, vagy megváltozott a formátuma.', 'bad');
    } finally {
      rosterBusy = false;
      scheduleRender();
    }
  }

  const downloadRoster = () => rosterJob(async (forHost) => {
    say('Megnézem, van-e lista ehhez a szerverhez…');
    const known = roster?.host === forHost ? roster.time : 0;
    const r = await askBackground(known);
    if (!r) say('Innen nem tudom letölteni. Kattints a „Lista kézi letöltése” linkre, aztán válaszd ki a letöltött fájlt.', 'warn');
    else if (r.missing) say(`Ehhez a szerverhez (${forHost}) még nincs kész lista. Nézd meg később, addig a Dicsőségcsarnokban lapozz.`, 'warn');
    else if (r.same) say('Már a legfrissebb lista van betöltve.', 'good');
    else if (r.tooBig) say(`Ennek a szervernek túl nagy a listája (${Math.round(r.tooBig / 1e6)} MB), ezért nem töltöm le.`, 'warn');
    else if (r.bytes) await useRoster(r.bytes, forHost, true);
    else say(`Nem sikerült letölteni (${r.error}). Próbáld újra, vagy töltsd le kézzel.`, 'bad');
  });

  /** Játékújratöltés után a legutóbb letöltött lista visszatöltése. */
  function restoreRoster() {
    if (rosterTried === host || rosterBusy) return;
    rosterTried = host;
    rosterJob(async (forHost) => {
      const cached = await (await caches.open(LIST_CACHE)).match(`/sf-album/${forHost}`);
      if (cached) await useRoster(await cached.arrayBuffer(), forHost, false);
    });
  }

  const rosterByName = (name) => {
    if (roster?.host !== host) return undefined;
    for (const p of roster.players.values()) if (p.n === name) return p;
    return undefined;
  };

  /** A lista legjobb célpontjai. Akit azóta megnéztél, annál a friss adat számít. */
  function rosterTargets() {
    const cap = me.level + ui.listLevel;
    const key = [owned.size, me.book?.length, cap, me.name].join('|');
    if (rosterRank.key !== key || rosterRank.roster !== roster) {
      const rows = [];
      for (const [id, p] of roster.players) {
        if (p.l > cap || p.n === me.name) continue;
        const count = missingOf(p).length;
        if (count) rows.push({ id, count, l: p.l });
      }
      rows.sort((a, b) => b.count - a.count || a.l - b.l);
      rosterRank = { key, roster, rows };
    }
    const out = [];
    for (const { id } of rosterRank.rows) {
      if (out.length >= LIST_SHOWN) break;
      const seen = players[id];
      const p = seen && seen.t >= roster.time ? seen : { ...roster.players.get(id), t: roster.time, listed: true };
      const miss = missingOf(p);
      const chance = p.f ? chanceOf(`p${host}/${id}`, p.f, p.t) : null;
      if (!miss.length || p.l > cap || seen?.x || (chance !== null && chance < MIN_CHANCE)) continue;
      out.push({ id, p, miss, chance });
    }
    return out;
  }

  function buildRosterControls() {
    const file = el('input', { type: 'file', accept: '.zhof' });
    file.addEventListener('change', () => {
      const chosen = file.files[0];
      if (chosen) rosterJob(async (forHost) => useRoster(await chosen.arrayBuffer(), forHost, true));
      file.value = '';
    });
    const button = el('button', { textContent: 'Lista letöltése' });
    button.addEventListener('click', downloadRoster);
    const level = select([[0, 'Max. az én szintem'], [2, 'Max. +2 szint'], [5, 'Max. +5 szint'], [10, 'Max. +10 szint']], ui.listLevel, (v) => {
      ui.listLevel = Number(v);
      store('ui', ui);
    });
    const link = el('a', { textContent: 'Lista kézi letöltése', target: '_blank', rel: 'noreferrer' });
    return {
      button, link, results: el('div'),
      bar: el('div', { className: 'bar' }, button, level),
      manual: el('details', {}, el('summary', { textContent: 'Nem megy a letöltés?' }),
        el('p', {}, link, ', aztán válaszd ki a fájlt: ', file),
        para('Csak annak a szervernek a listáját töltsd be, amelyiken éppen játszol.', 'dim')),
    };
  }

  function renderRoster(content) {
    if (!helper.roster) {
      const c = buildRosterControls();
      helper.roster = c;
      content.replaceChildren(c.bar, c.results, c.manual);
    }
    restoreRoster();
    const c = helper.roster;
    c.button.disabled = rosterBusy;
    c.link.href = `${LIST_SITE}${listIdent()}.zhof`;
    const nodes = rosterMsg[0] ? [para(...rosterMsg)] : [];
    if (roster?.host === host) {
      const hours = (Date.now() - roster.time) / 3600000;
      nodes.push(para(`${roster.players.size.toLocaleString('hu')} játékos, a lista kora: ${age(roster.time)}.${hours > 48 ? ' Ez már régi, tölts le frisset.' : ''}`, hours > 48 ? 'warn' : 'dim'));
      if (!me.book) nodes.push(para('Nyisd meg egyszer az albumodat a játékban, mert addig minden tárgyat hiányzónak számolok.', 'warn'));
      const rows = rosterTargets();
      nodes.push(rows.length ? tableOf(HEADS, rowsOf(rows)) : para('Ezen a szinten nincs olyan játékos a listában, akinél új tárgyat találnál.'),
        para('Kattints a névre, keress rá a Dicsőségcsarnokban, és nyisd meg a profilját: ekkor számolom ki az esélyt. Akinél 30% alatti az esélyed, vagy már kikaptál tőle, az eltűnik innen.', 'dim'));
    } else if (!rosterBusy && !rosterMsg[0]) {
      nodes.push(para('Egy nyilvános, naponta frissülő listából kikeresem, kin van a legtöbb neked hiányzó tárgy. Nem kell hozzá lapoznod.'));
    }
    c.results.replaceChildren(...nodes);
  }
