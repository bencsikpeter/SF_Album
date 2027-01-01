
  // ---------- Albumtámadás ----------
  // Magától keres célpontot: a letöltött szerverlistából, vagy ha az nincs (új szerver), a Dicsőségcsarnokból a szinted környékén.
  // A játék saját kérésének formáját követi: ranglista (PlayerGetHallOfFame), profil (PlayerLookAt), támadás (PlayerArenaFight).
  // A működés mintája: github.com/the-marenga/sf-scrapbook-helper, a kérések leírása: github.com/the-marenga/sf-api (mindkettő MIT).
  // Gomba: a szerver várakozás közben is elfogadja a támadást, de 1 gombát von le érte. Ezért itt dől el, mikor mehet ki kérés:
  // ingyen csak lejárt várakozásnál, gombáért csak a beállított keretig (alapból 0).
  const AUTO_GAP = 10 * 60000 + 15000; // két ingyenes támadás között mindig legalább ennyi, akármit küld a szerver
  const AUTO_LOOKS = 10; // ingyenes támadásonként legfeljebb ennyi profilt nyit meg
  const AUTO_LOOKS_PAID = 4; // gombásnál kevesebbet, mert azok sűrűn követik egymást
  const AUTO_PAID_LEFT = 30; // ennyi másodperccel az ingyenes támadás előtt már nem fizet, inkább kivárja
  const AUTO_HISTORY = 300; // ennyi támadás eredményét őrzi meg karakterenként
  const AUTO_ENOUGH = 7; // ennyi várható új tárgynál nem keres tovább
  const HOF_PAGE = 51; // ennyi játékos van a Dicsőségcsarnok egy lekért oldalán
  const AUTO_PAUSE = 1500; // szünet két kérés között; lassú szervernél a kérés idejének háromszorosa
  const AUTO_QUIET = 20000; // keresni csak akkor keres, ha ennyi ideje nem nyúltál a játékhoz
  const AUTO_QUIET_FIGHT = 5000; // támadás előtt ennyi szünetet vár meg, de legfeljebb 3 percig
  const AUTO_FRESH = 3600000; // ennél régebben látott ellenfelet támadás előtt újra megnéz
  const AUTO_IDLE = 3 * 60000; // ha egy körben nem volt támadás, ennyit vár a következőig
  const AUTO_IDLE_PAID = 20000; // gombás keretnél ennyit, ha van még kit megnézni
  const AUTO_LIMIT = 2 * 60000; // ha a szerver szerint túl sok a kérés, ennyit vár
  const AUTO_BUSY = ['too many request', 'cannot do this right now2'];
  const AUTO_LOSSES = 3; // ennyi egymás utáni vereségnél leáll
  const auto = { on: false, pending: false, busy: false, who: '', checked: '', resume: null, note: '', looks: 0, nextAt: 0, fights: 0, wins: 0, items: 0, losses: 0, mush: 0, restUntil: 0, manual: false, prep: false, prepared: -1, waiting: false, took: 0, log: [], skip: new Set(), hof: null };
  const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

  function autoLog(text, className = '') {
    auto.log.unshift({ at: new Date().toLocaleTimeString('hu'), text, className });
    auto.log.length = Math.min(auto.log.length, 30);
    auto.note = className === 'good' ? '' : text;
    console.info('[SF Album] automata:', text);
    scheduleRender();
  }
  // Karakterenként megjegyezzük, hogy be van-e kapcsolva és hol tart, így újratöltés után magától folytatja.
  const autoKey = () => `${host}:auto:${me.name}`;
  const autoSave = (on) => store(autoKey(), on ? { on, nextAt: auto.nextAt, fights: auto.fights, wins: auto.wins, items: auto.items, losses: auto.losses, mush: auto.mush } : { on });
  function autoStop(reason, className = 'warn') {
    if (!auto.on) return;
    auto.on = false;
    if (me && meKey() === auto.who) autoSave(false); // karakterváltásnál bekapcsolva marad, és visszatéréskor folytatja
    autoLog(`Leállt: ${reason}`, className);
  }
  /** Hiba: futó automatát leállít; kézi műveletnél és előre keresésnél csak kiírja. */
  const autoFail = (reason) => (auto.on && !auto.prep && !auto.manual ? autoStop(reason, 'bad') : autoLog(reason, 'bad'));

  /** Mi hiányzik még az induláshoz? Üres, ha minden megvan. */
  function autoBlocker() {
    if (!myFighter) return whyNoChance();
    if (!me.book) return 'Nyisd meg az albumodat a játékban, hogy lássam, mi hiányzik.';
    if (arenaSeen !== meKey()) return 'Nyisd meg az arénát a játékban, hogy lássam, mikor ingyenes a támadás.';
    if (!gameRequest || new URL(gameRequest.url).host !== host) return oddRequest ? `A játék ismeretlen formában küldi a kéréseit (${oddRequest}). Írd meg nekem.` : 'Kattints egyet a játékban, például a karakterlapodra.';
    return '';
  }
  /** Ennyi ezredmásodperc múlva ingyenes a következő támadás. */
  const autoWait = () => Math.max(0, auto.nextAt - Date.now(), wait(me.arenaAt) ? wait(me.arenaAt) * 1000 + 3000 : 0);

  /** Fizethet-e most gombával: van még a keretből, és az ingyenes támadásig érdemi idő van hátra. */
  const autoPays = () => auto.on && auto.mush < ui.autoMush && (me.mush ?? 0) > 0 && wait(me.arenaAt) > AUTO_PAID_LEFT;
  const autoLive = () => auto.on || auto.manual;
  /** Igaz, ha most nem mehet ki kérés: pihenni kell, vagy sem ingyen, sem gombáért nem támadhat. */
  const autoHalt = () => auto.restUntil > Date.now() || (!auto.manual && !auto.prep && autoWait() > 0 && !autoPays());

  /** A feltételeknek megfelelő, már megnézett célpontok; elöl a legtöbb várható új tárgy. */
  function autoChoices(have = owned, skip = auto.skip) {
    return targets().filter((t) => t.chance !== null && t.chance * 100 >= ui.autoChance && !skip.has(t.id) && !stillBeatsMe(t.p) && t.p.n !== me.name)
      .map((t) => {
        const miss = t.p.i.filter((pos) => !have.has(pos));
        return { ...t, miss, value: t.chance * miss.length };
      }).filter((t) => t.miss.length >= ui.autoNew).sort((a, b) => b.value - a.value || a.p.l - b.p.l);
  }
  /** Szerverlistás, még meg nem nézett játékosok, akiken több új tárgy van a megadottnál; alapból annál, amit a legjobb ismert célpont hozna. */
  const autoUnseen = (floor = autoChoices()[0]?.value ?? 0) => (roster?.host === host ? rosterTargets() : [])
    .filter((t) => t.p.listed && !auto.skip.has(t.p.n) && t.miss.length >= ui.autoNew && t.miss.length > floor);

  // ---------- Célpontkeresés a Dicsőségcsarnokban ----------
  /** A ranglista sorai: helyezés, név, klán, szint, becsület… */
  const parseRanks = (value) => (value ?? '').split(';').map((row) => row.split(','))
    .filter((f) => num(f[0]) > 0 && f[1] && num(f[3]) > 0).map((f) => ({ r: num(f[0]), n: f[1], l: num(f[3]) }));
  const levelBand = () => Math.max(2, Math.round(me.level * 0.05));
  const newHof = () => ({ who: meKey(), pool: new Map(), seen: new Set(), low: -1, high: Infinity, home: null, aim: me.level });

  /** A következő lekérendő oldal: felezéssel megkeresi a szinted környékét, aztán onnan halad kifelé. */
  function hofPage() {
    const { seen, low, high, home } = auto.hof;
    if (!seen.size) return Math.max(0, Math.round((num((me.raw.save ?? '').split('/')[7]) - 26) / HOF_PAGE));
    if (home === null) {
      const page = high === Infinity ? low * 2 + 1 : Math.floor((low + high) / 2);
      if (page > low && page < high && !seen.has(page)) return page;
      auto.hof.home = Math.max(0, high === Infinity ? low : high);
    }
    for (let step = 0; step < 40; step++) {
      for (const page of [auto.hof.home + step, auto.hof.home - step]) if (page >= 0 && page <= (auto.hof.last ?? Infinity) && !seen.has(page)) return page;
    }
    return null;
  }
  /** Lekér egy oldalt a ranglistából. Hamis, ha nincs több, vagy várni kell. */
  async function hofLoad() {
    const { hof } = auto;
    const page = hofPage();
    if (page === null) return false;
    if (!auto.manual) await gameQuiet(AUTO_QUIET);
    if (!autoLive()) return false;
    const data = await sendGame('PlayerGetHallOfFame', `${26 + HOF_PAGE * page}//25/25`);
    await pause(Math.max(AUTO_PAUSE, auto.took * 3));
    if (autoLimited(data)) return false;
    if ('error' in data) throw new Error(`a ranglistára ezt válaszolta a játék: ${data.error}`);
    if (num(data.maxrank)) hof.last = Math.floor((num(data.maxrank) - 1) / HOF_PAGE);
    const rows = parseRanks(data.ranklistplayer);
    hof.seen.add(page);
    if (!rows.length && data.ranklistplayer === undefined) throw new Error('a játék nem küldött ranglistát');
    for (const p of rows) hof.pool.set(p.n, p);
    if (hof.home === null) {
      const middle = rows.map((p) => p.l).sort((a, b) => a - b)[Math.floor(rows.length / 2)] ?? 0;
      if (middle > me.level + levelBand()) hof.low = Math.max(hof.low, page);
      else if (middle < me.level - levelBand()) hof.high = Math.min(hof.high, page);
      else hof.home = page;
    }
    return true;
  }
  /** A következő megnézendő játékos a ranglistából: akinek a szintje a legközelebb van ahhoz, akit még jó eséllyel megversz. */
  async function hofNext() {
    const known = new Set(Object.values(players).map((p) => p.n));
    for (let pages = 0; pages < 16 && autoLive(); pages++) {
      const [best] = [...auto.hof.pool.values()].filter((p) => p.n !== me.name && !known.has(p.n) && !auto.skip.has(p.n) && p.l <= me.level + levelBand() && p.l >= me.level * 0.6)
        .sort((a, b) => Math.abs(a.l - auto.hof.aim) - Math.abs(b.l - auto.hof.aim) || a.r - b.r);
      // Csak a szintednek megfelelő környéken elégszünk meg a legközelebbivel.
      if (best && (auto.hof.home !== null || Math.abs(best.l - auto.hof.aim) <= levelBand())) return { p: best };
      if (!(await hofLoad())) return best ? { p: best } : null;
    }
    return null;
  }

  /** A következő támadások sorban, mindig a legtöbb várható új tárggyal; minden sor csak azt számolja, ami az előzők után is új. */
  function albumQueue(count) {
    const have = new Set(owned);
    let rest = autoChoices();
    const rows = [];
    while (rows.length < count && rest.length) {
      const [t] = rest;
      rows.push(t);
      for (const pos of t.miss) have.add(pos);
      rest = rest.slice(1).map((r) => {
        const miss = r.miss.filter((pos) => !have.has(pos));
        return { ...r, miss, value: r.chance * miss.length };
      }).filter((r) => r.miss.length >= ui.autoNew).sort((a, b) => b.value - a.value || a.p.l - b.p.l);
    }
    return rows;
  }

  /** Egy kérés a játékszervernek, a játék legutóbbi kérésének mintájára. */
  async function sendGame(req, params) {
    if (!gameRequest || meKey() !== auto.who) throw new Error('közben másik karakterre léptél');
    const url = new URL(gameRequest.url);
    url.searchParams.set('req', req);
    url.searchParams.set('params', btoa(String.fromCharCode(...new TextEncoder().encode(params))).replace(/\+/g, '-').replace(/\//g, '_'));
    const sent = performance.now();
    const response = await gameFetch(url.href, { headers: gameRequest.headers, credentials: gameRequest.credentials });
    auto.took = performance.now() - sent;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    safeHandle(url.href, text);
    return parseResponse(text);
  }

  /** A szerver kéréskorlátját tiszteletben tartjuk: ilyenkor nem próbálkozunk tovább, hanem várunk. */
  function autoLimited(data) {
    if (!AUTO_BUSY.includes(data.error?.trim().toLowerCase())) return false;
    auto.restUntil = Date.now() + AUTO_LIMIT;
    autoLog('A szerver szerint most túl sok a kérés, várok két percet.', 'dim');
    return true;
  }

  /** Újra megnézi a profilt, és megvárja, amíg az új esély elkészül. Hamis, ha nem sikerült. */
  async function autoLook(t) {
    if (!auto.manual) await gameQuiet(AUTO_QUIET);
    if (!autoLive()) return false;
    const from = Date.now();
    const data = await sendGame('PlayerLookAt', t.p.n);
    await pause(Math.max(AUTO_PAUSE, auto.took * 3));
    if (autoLimited(data)) return false;
    auto.looks++;
    auto.skip.add(t.p.n); // ebben a menetben nem nézzük meg újra
    if ('error' in data || !Object.values(players).some((p) => p.n === t.p.n && p.t >= from)) {
      if (t.id) auto.skip.add(t.id);
      autoLog(`${t.p.n} profilját nem tudtam megnézni${data.error ? ` (${data.error})` : ''}, kihagyom.`, 'dim');
      return false;
    }
    targets();
    while (working) await pause(50);
    return true;
  }

  /** Profilokat néz meg, hogy legyen miből választani. Hamis, ha közben le kellett állni. */
  async function autoScout(max, enough) {
    let failed = 0;
    auto.looks = 0;
    if (auto.hof?.who !== meKey()) auto.hof = newHof();
    while (auto.looks < max && (autoChoices()[0]?.value ?? 0) < enough) {
      const listed = enough === Infinity ? autoUnseen(0) : autoUnseen();
      const next = listed.find((t) => t.p.l <= auto.hof.aim) ?? listed[0] ?? (await hofNext());
      if (!autoLive() || autoHalt()) return false;
      if (!next) break;
      const seen = await autoLook(next);
      if (!autoLive() || autoHalt()) return false;
      failed = seen ? 0 : failed + 1;
      if (failed === 3) {
        autoFail('három profilt sem sikerült megnézni egymás után. Töltsd újra a játékot.');
        return false;
      }
      // Tanulunk a találatból: erős volt, lejjebb keresünk; könnyű volt, feljebb.
      const found = seen && targets().find((t) => t.p.n === next.p.n);
      if (found && found.chance !== null) auto.hof.aim = Math.max(me.level * 0.7, Math.min(me.level + levelBand(), auto.hof.aim + (found.chance * 100 < ui.autoChance ? -1 : found.chance > 0.95 ? 1 : 0) * Math.max(1, levelBand() / 2)));
      scheduleRender();
    }
    return true;
  }

  async function autoRound() {
    const paid = autoWait() > 0;
    const ready = !paid && auto.prepared === auto.fights && autoChoices().length > 0; // a várakozás alatt már kerestünk
    if (!ready && !(await autoScout(paid ? AUTO_LOOKS_PAID : AUTO_LOOKS, AUTO_ENOUGH))) return;
    for (let i = 0; i < 3; i++) {
      const [t] = autoChoices();
      if (!t || (autoWait() > 0 && t.value < ui.autoMushNew)) break;
      if (Date.now() - t.p.t <= AUTO_FRESH) return autoAttack(t);
      await autoLook(t); // régi adat: frissítés után újraválasztunk
      if (!autoLive() || autoHalt()) return;
    }
    const more = paid && auto.looks > 0; // van még jelölt, hamar megnézzük a következőket
    auto.restUntil = Date.now() + (more ? AUTO_IDLE_PAID : autoWait() ? Math.min(autoWait(), AUTO_IDLE) : AUTO_IDLE);
    if (!auto.looks && !autoChoices().length) autoStop('nem találtam több célpontot. Vedd lejjebb a legkisebb esélyt az Album ablakban.');
    else if (more) scheduleRender();
    else if (paid) autoLog(`Gombáért most senki sem ad legalább ${ui.autoMushNew} új tárgyat.`, 'dim');
    else autoLog(`${auto.looks} játékost megnéztem, de egyik sem felelt meg. Keresek tovább.`, 'dim');
  }

  // ---------- Támadások naplója ----------
  const fightsKey = () => `${host}:harcok:${me.name}`;
  /** Korábbi támadások, a legújabb elöl: { t: idő, n: név, l: szint, c: esély, w: nyert, g: új tárgyak, k: mik, m: gomba }. */
  const albumFights = () => load(fightsKey(), []);
  /** „2 gyűrű, sisak” alakú felsorolás. */
  function kindsOf(positions) {
    const count = new Map();
    for (const pos of positions) count.set(typeByPos.get(pos), (count.get(typeByPos.get(pos)) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]).map(([name, n]) => (n > 1 ? `${n} ${name}` : name)).join(', ');
  }

  /** Egy támadás. Ha le kell várni az ingyeneset, 1 gombába kerül; az automata ezt csak a keretéből teheti meg. */
  async function autoAttack(t) {
    if (!auto.manual) await gameQuiet(AUTO_QUIET_FIGHT, 180000); // az ár csak ezután dől el: közben te is támadhattál
    if (!autoLive()) return;
    const paid = autoWait() > 0;
    if (paid && !auto.manual && !autoPays()) return; // közben kézzel támadtál
    if (paid && !(me.mush > 0)) return autoFail('nincs gombád, várd meg az ingyenes támadást.');
    const [mush, before] = [me.mush, new Set(owned)];
    // A küldés előtt számoljuk el, hogy hiba vagy újratöltés után se próbálkozzon rögtön újra.
    if (!paid) auto.nextAt = Date.now() + AUTO_GAP;
    else if (!auto.manual) auto.mush++;
    if (auto.on) autoSave(true);
    const data = await sendGame('PlayerArenaFight', `${t.p.n}/${paid ? 1 : 0}`);
    if (autoLimited(data)) return;
    if ('error' in data || !data.fightresult) return autoFail(`${t.p.n} megtámadására a játék ezt válaszolta: ${data.error || 'nem jött harceredmény'}.`);
    const won = num(data.fightresult.split('/')[0]) !== 0;
    const fresh = [...owned].filter((pos) => !before.has(pos));
    const spent = (mush ?? 0) - (me.mush ?? 0);
    if (paid && !spent) me.mush--; // ha a válaszban nem jött új gombaszám
    store(fightsKey(), [{ t: Date.now(), n: t.p.n, l: t.p.l, c: t.chance, w: won, g: fresh.length, k: kindsOf(fresh), m: paid ? 1 : 0 }, ...albumFights()].slice(0, AUTO_HISTORY));
    autoLog(`${won ? 'Győzelem' : 'Vereség'}: ${t.p.n} (${t.p.l}. szint, ${pct(t.chance)})${won ? `, +${fresh.length} új tárgy` : ''}${paid ? ', 1 gomba' : ''}.`, won ? 'good' : 'bad');
    if (!auto.on) return;
    auto.fights++;
    auto.wins += won ? 1 : 0;
    auto.items += fresh.length;
    auto.losses = won ? 0 : auto.losses + 1;
    autoSave(true);
    if (spent > (paid ? 1 : 0)) autoStop(`${spent} gombával kevesebb lett a támadás után, ${paid ? 'pedig egy támadás 1-be kerül' : 'pedig ez ingyenes volt'}.`, 'bad');
    else if (auto.losses >= AUTO_LOSSES) autoStop(`${AUTO_LOSSES} vereség egymás után. A számolt esély valószínűleg nem pontos.`, 'bad');
    else if (auto.fights >= ui.autoMax) autoStop(`megvolt a beállított ${ui.autoMax} támadás.`, 'good');
  }

  /** Egy kézzel indított művelet (támadás, profil megnézése, keresés); közben az automata vár. */
  async function albumManual(job) {
    if (auto.busy) return;
    auto.note = autoBlocker();
    if (!auto.note) {
      Object.assign(auto, { manual: true, busy: true, who: meKey(), looks: 0 });
      render();
      try {
        await job();
      } catch (e) {
        autoFail(`hiba történt (${e?.message ?? e}).`);
      }
      Object.assign(auto, { manual: false, busy: false });
    }
    render();
  }

  async function autoStep() {
    if (auto.pending && me && auto.checked && auto.checked !== meKey()) auto.pending = false; // indulás közben váltottál karaktert
    if (auto.pending && me) {
      const note = autoBlocker();
      if (!note) await autoStart(auto.resume);
      else if (note !== auto.note) {
        auto.note = note;
        scheduleRender();
      }
      return;
    }
    if (auto.busy) return;
    if (auto.on && (!me || meKey() !== auto.who)) autoStop('másik karakterre léptél.');
    if (!auto.on && me && auto.checked !== meKey()) {
      auto.checked = meKey();
      auto.nextAt = 0; // a várakozás karakterenként külön számít
      auto.restUntil = 0;
      auto.note = '';
      const saved = load(autoKey(), null);
      if (saved?.on) await autoStart(saved);
      return;
    }
    if (!auto.on || auto.restUntil > Date.now()) return;
    // Amíg az ingyenes támadásra várunk, egyszer előre megkeressük a következő célpontokat.
    const prepare = autoHalt();
    if (prepare && auto.prepared === auto.fights) return;
    auto.busy = true;
    try {
      if (prepare) {
        Object.assign(auto, { prepared: auto.fights, prep: true });
        await autoScout(AUTO_LOOKS, Infinity);
      } else await autoRound();
    } catch (e) {
      autoFail(`hiba történt (${e?.message ?? e}).`);
    } finally {
      auto.busy = false;
      auto.prep = false;
      scheduleRender();
    }
  }
  setInterval(autoStep, 5000);

  /** Bekapcsolás, vagy mentett állapotból folytatás. Ha valami még hiányzik, a kis ablak kiírja, mi az, és amint megvan, magától indul. */
  async function autoStart(resume = null) {
    if (auto.on) return;
    auto.note = autoBlocker();
    auto.pending = Boolean(auto.note);
    auto.resume = resume;
    auto.checked = meKey();
    if (auto.pending) {
      if (!resume) store(autoKey(), { on: true });
      console.info('[SF Album] automata vár:', auto.note);
      render();
      return;
    }
    const { fights = 0, wins = 0, items: got = 0, losses = 0, mush = 0, nextAt = 0 } = resume ?? {};
    Object.assign(auto, { on: true, busy: true, who: meKey(), nextAt: Math.max(auto.nextAt, nextAt), fights, wins, items: got, losses, mush, restUntil: 0, prepared: -1, looks: 0, hof: newHof() });
    auto.skip.clear();
    autoSave(true);
    autoLog(resume?.fights ? `Folytatom, eddig ${fights} támadás.` : 'Elindítva.', 'good');
    if (roster?.host !== host) {
      restoreRoster(); // ha van eltett lista, csak az újabbat töltjük le
      await downloadRoster(); // ha ehhez a szerverhez nincs lista, a Dicsőségcsarnokból keresünk
    }
    auto.busy = false;
    autoStep();
  }

  const autoStatus = () => {
    if (auto.pending) return 'Album: indulásra vár';
    const now = auto.waiting ? 'megvárom, amíg játszol' : auto.busy ? `keresek${auto.looks ? ` (${auto.looks})` : ''}` : auto.restUntil > Date.now() ? `pihen ${mins((auto.restUntil - Date.now()) / 1000)}` : autoWait() && !autoPays() ? mins(autoWait() / 1000) : 'mindjárt';
    return `Album ${auto.fights}/${ui.autoMax}${auto.items ? `, +${auto.items} tárgy` : ''}${auto.mush ? `, ${auto.mush} gomba` : ''}: ${now}`;
  };
  function autoHaltByUser() {
    auto.pending = false;
    autoStop('te állítottad le.', 'good');
    if (me) autoSave(false);
    auto.note = '';
    render();
  }
  function autoStopButton() {
    const button = el('button', { textContent: 'Leállítás' });
    button.addEventListener('click', autoHaltByUser);
    return button;
  }

  function autoStartButton() {
    const button = el('button', { className: 'start', textContent: 'Album gyűjtése magától' });
    button.addEventListener('click', () => autoStart());
    return button;
  }
