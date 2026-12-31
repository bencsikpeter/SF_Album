
  // ---------- Automata albumtámadás (teszt) ----------
  // Magától keres célpontot: a letöltött szerverlistából, vagy ha az nincs (új szerver), a Dicsőségcsarnokból a szinted környékén.
  // A játék saját kérésének formáját követi: ranglista (PlayerGetHallOfFame), profil (PlayerLookAt), támadás (PlayerArenaFight).
  // A működés mintája: github.com/the-marenga/sf-scrapbook-helper, a kérések leírása: github.com/the-marenga/sf-api (mindkettő MIT).
  // Gombát nem költhet: a szerver várakozás közben is elfogadja a támadást, és gombát von le érte, ezért itt kell kivárni.
  const AUTO_GAP = 10 * 60000 + 15000; // két támadás között mindig legalább ennyi, akármit küld a szerver
  const AUTO_LOOKS = 10; // támadásonként legfeljebb ennyi profilt nyit meg
  const AUTO_ENOUGH = 7; // ennyi várható új tárgynál nem keres tovább
  const HOF_PAGE = 51; // ennyi játékos van a Dicsőségcsarnok egy lekért oldalán
  const AUTO_PAUSE = 1500; // szünet két kérés között
  const AUTO_FRESH = 3600000; // ennél régebben látott ellenfelet támadás előtt újra megnéz
  const AUTO_IDLE = 3 * 60000; // ha egy körben nem volt támadás, ennyit vár a következőig
  const AUTO_LIMIT = 2 * 60000; // ha a szerver szerint túl sok a kérés, ennyit vár
  const AUTO_BUSY = ['too many request', 'cannot do this right now2'];
  const AUTO_LOSSES = 3; // ennyi egymás utáni vereségnél leáll
  const auto = { on: false, pending: false, busy: false, who: '', checked: '', resume: null, note: '', looks: 0, nextAt: 0, fights: 0, wins: 0, items: 0, losses: 0, log: [], plan: null, skip: new Set(), hof: null };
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
  const autoSave = (on) => store(autoKey(), on ? { on, nextAt: auto.nextAt, fights: auto.fights, wins: auto.wins, items: auto.items, losses: auto.losses } : { on });
  function autoStop(reason, className = 'warn') {
    if (!auto.on) return;
    auto.on = false;
    if (me && meKey() === auto.who) autoSave(false); // karakterváltásnál bekapcsolva marad, és visszatéréskor folytatja
    autoLog(`Leállt: ${reason}`, className);
  }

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

  /** A feltételeknek megfelelő, már megnézett célpontok; elöl a legtöbb várható új tárgy. */
  function autoChoices(have = owned, skip = auto.skip) {
    return targets().filter((t) => t.chance !== null && t.chance * 100 >= ui.autoChance && !skip.has(t.id) && !stillBeatsMe(t.p) && t.p.n !== me.name)
      .map((t) => {
        const miss = t.p.i.filter((pos) => !have.has(pos));
        return { ...t, miss, value: t.chance * miss.length };
      }).filter((t) => t.miss.length >= ui.autoNew).sort((a, b) => b.value - a.value || a.p.l - b.p.l);
  }
  /** Szerverlistás játékosok, akiken több új tárgy van, mint amennyit a legjobb ismert célponttól várunk. */
  const autoUnseen = () => (roster?.host === host ? rosterTargets() : [])
    .filter((t) => t.p.listed && !auto.skip.has(t.p.n) && t.miss.length >= ui.autoNew && t.miss.length > (autoChoices()[0]?.value ?? 0));

  // ---------- Célpontkeresés a Dicsőségcsarnokban ----------
  /** A ranglista sorai: helyezés, név, klán, szint, becsület… */
  const parseRanks = (value) => (value ?? '').split(';').map((row) => row.split(','))
    .filter((f) => num(f[0]) > 0 && f[1] && num(f[3]) > 0).map((f) => ({ r: num(f[0]), n: f[1], l: num(f[3]) }));
  const levelBand = () => Math.max(2, Math.round(me.level * 0.05));
  const newHof = () => ({ pool: new Map(), seen: new Set(), low: -1, high: Infinity, home: null, aim: me.level });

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
    const data = await sendGame('PlayerGetHallOfFame', `${26 + HOF_PAGE * page}//25/25`);
    await pause(AUTO_PAUSE);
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
    for (let pages = 0; pages < 16 && auto.on; pages++) {
      const [best] = [...auto.hof.pool.values()].filter((p) => p.n !== me.name && !known.has(p.n) && !auto.skip.has(p.n) && p.l <= me.level + levelBand() && p.l >= me.level * 0.6)
        .sort((a, b) => Math.abs(a.l - auto.hof.aim) - Math.abs(b.l - auto.hof.aim) || a.r - b.r);
      // Csak a szintednek megfelelő környéken elégszünk meg a legközelebbivel.
      if (best && (auto.hof.home !== null || Math.abs(best.l - auto.hof.aim) <= levelBand())) return { p: best };
      if (!(await hofLoad())) return best ? { p: best } : null;
    }
    return null;
  }

  /** Próba: milyen sorrendben támadna, ha minden harcot megnyerne. Nem küld semmit. */
  function autoPlan() {
    const have = new Set(owned);
    const used = new Set(auto.skip);
    const rows = [];
    while (rows.length < ui.autoMax) {
      const [t] = autoChoices(have, used);
      if (!t) break;
      rows.push(t);
      used.add(t.id);
      for (const pos of t.miss) have.add(pos);
    }
    return { rows, unseen: autoUnseen().slice(0, 3) };
  }

  /** Egy kérés a játékszervernek, a játék legutóbbi kérésének mintájára. */
  async function sendGame(req, params) {
    if (!gameRequest || meKey() !== auto.who) throw new Error('közben másik karakterre léptél');
    const url = new URL(gameRequest.url);
    url.searchParams.set('req', req);
    url.searchParams.set('params', btoa(String.fromCharCode(...new TextEncoder().encode(params))).replace(/\+/g, '-').replace(/\//g, '_'));
    const response = await gameFetch(url.href, { headers: gameRequest.headers, credentials: gameRequest.credentials });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    safeHandle(url.href, text);
    return parseResponse(text);
  }

  /** A szerver kéréskorlátját tiszteletben tartjuk: ilyenkor nem próbálkozunk tovább, hanem várunk. */
  function autoLimited(data) {
    if (!AUTO_BUSY.includes(data.error?.trim().toLowerCase())) return false;
    auto.nextAt = Math.max(auto.nextAt, Date.now() + AUTO_LIMIT);
    autoLog('A szerver szerint most túl sok a kérés, várok két percet.', 'dim');
    return true;
  }

  /** Újra megnézi a profilt, és megvárja, amíg az új esély elkészül. Hamis, ha nem sikerült. */
  async function autoLook(t) {
    const from = Date.now();
    const data = await sendGame('PlayerLookAt', t.p.n);
    await pause(AUTO_PAUSE);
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

  async function autoRound() {
    let failed = 0;
    auto.looks = 0;
    while (auto.looks < AUTO_LOOKS && (autoChoices()[0]?.value ?? 0) < AUTO_ENOUGH) {
      const listed = autoUnseen();
      const next = listed.find((t) => t.p.l <= auto.hof.aim) ?? listed[0] ?? (await hofNext());
      if (!auto.on || autoWait()) return;
      if (!next) break;
      const seen = await autoLook(next);
      if (!auto.on || autoWait()) return;
      failed = seen ? 0 : failed + 1;
      if (failed === 3) return autoStop('három profilt sem sikerült megnézni egymás után. Töltsd újra a játékot.', 'bad');
      // Tanulunk a találatból: erős volt, lejjebb keresünk; könnyű volt, feljebb.
      const found = seen && targets().find((t) => t.p.n === next.p.n);
      if (found && found.chance !== null) auto.hof.aim = Math.max(me.level * 0.7, Math.min(me.level + levelBand(), auto.hof.aim + (found.chance * 100 < ui.autoChance ? -1 : found.chance > 0.95 ? 1 : 0) * Math.max(1, levelBand() / 2)));
      scheduleRender();
    }
    for (let i = 0; i < 3; i++) {
      const [t] = autoChoices();
      if (!t) break;
      if (Date.now() - t.p.t <= AUTO_FRESH) return autoAttack(t);
      await autoLook(t); // régi adat: frissítés után újraválasztunk
      if (!auto.on || autoWait()) return;
    }
    auto.nextAt = Date.now() + AUTO_IDLE;
    if (!auto.looks) autoStop('nem találtam több célpontot. Vedd lejjebb a legkisebb esélyt a Részletekben.');
    else autoLog(`${auto.looks} játékost megnéztem, de egyik sem felelt meg. Keresek tovább.`, 'dim');
  }

  async function autoAttack(t) {
    if (autoWait()) return; // közben kézzel támadtál
    const [mush, before] = [me.mush, owned.size];
    auto.nextAt = Date.now() + AUTO_GAP; // a küldés előtt, hogy hiba vagy újratöltés után se próbálkozzon rögtön újra
    autoSave(true);
    const data = await sendGame('PlayerArenaFight', `${t.p.n}/0`);
    if (autoLimited(data)) return;
    if ('error' in data || !data.fightresult) {
      autoStop(`${t.p.n} megtámadására a játék ezt válaszolta: ${data.error || 'nem jött harceredmény'}.`, 'bad');
      return;
    }
    const won = num(data.fightresult.split('/')[0]) !== 0;
    const gained = owned.size - before;
    auto.fights++;
    auto.wins += won ? 1 : 0;
    auto.items += gained;
    auto.losses = won ? 0 : auto.losses + 1;
    autoLog(`${won ? 'Győzelem' : 'Vereség'}: ${t.p.n} (${t.p.l}. szint, ${pct(t.chance)})${won ? `, +${gained} új tárgy` : ''}.`, won ? 'good' : 'bad');
    autoSave(true);
    if (me.mush < mush) autoStop(`${mush - me.mush} gombával kevesebb lett a támadás után. Ennek nem lett volna szabad megtörténnie.`, 'bad');
    else if (auto.losses >= AUTO_LOSSES) autoStop(`${AUTO_LOSSES} vereség egymás után. A számolt esély valószínűleg nem pontos.`, 'bad');
    else if (auto.fights >= ui.autoMax) autoStop(`megvolt a beállított ${ui.autoMax} támadás.`, 'good');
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
      auto.note = '';
      const saved = load(autoKey(), null);
      if (saved?.on) await autoStart(saved);
      return;
    }
    if (!auto.on) return;
    if (autoWait()) return;
    auto.busy = true;
    try {
      await autoRound();
    } catch (e) {
      autoStop(`hiba történt (${e?.message ?? e}).`, 'bad');
    } finally {
      auto.busy = false;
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
    const { fights = 0, wins = 0, items: got = 0, losses = 0, nextAt = 0 } = resume ?? {};
    Object.assign(auto, { on: true, busy: true, who: meKey(), nextAt: Math.max(auto.nextAt, nextAt), fights, wins, items: got, losses, looks: 0, plan: null, hof: newHof() });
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

  const autoStatus = () => auto.pending ? 'Album: indulásra vár' : `Album ${auto.fights}/${ui.autoMax}${auto.items ? `, +${auto.items} tárgy` : ''}: ${autoWait() ? mins(autoWait() / 1000) : auto.busy ? `keresek${auto.looks ? ` (${auto.looks})` : ''}` : 'indul'}`;
  function autoStopButton() {
    const button = el('button', { textContent: 'Leállítás' });
    button.addEventListener('click', () => {
      auto.pending = false;
      autoStop('te állítottad le.', 'good');
      if (me) autoSave(false);
      auto.note = '';
      render();
    });
    return button;
  }

  function autoStartButton() {
    const button = el('button', { className: 'start', textContent: 'Album gyűjtése magától' });
    button.addEventListener('click', () => autoStart());
    return button;
  }

  function buildAutoControls() {
    const test = el('button', { textContent: 'Próba: kit támadna?' });
    test.addEventListener('click', () => {
      auto.plan = autoPlan();
      render();
    });
    const start = el('button', { textContent: 'Éles indítás' });
    start.addEventListener('click', () => autoStart());
    const stop = autoStopButton();
    return {
      test, start, stop, results: el('div'),
      bar: el('div', { className: 'bar' }, test, start, stop,
        uiSelect('autoChance', [[60, 'Legalább 60% esély'], [70, 'Legalább 70% esély'], [80, 'Legalább 80% esély'], [90, 'Legalább 90% esély']]),
        uiSelect('autoNew', [[1, 'Legalább 1 új tárgy'], [2, 'Legalább 2 új tárgy'], [3, 'Legalább 3 új tárgy'], [5, 'Legalább 5 új tárgy']]),
        uiSelect('autoMax', [[1, '1 támadás'], [3, '3 támadás'], [5, '5 támadás'], [10, '10 támadás'], [20, '20 támadás'], [50, '50 támadás']])),
    };
  }

  function renderAuto(content) {
    if (!helper.auto) {
      helper.auto = buildAutoControls();
      content.replaceChildren(helper.auto.bar, helper.auto.results);
    }
    const c = helper.auto;
    const blocker = autoBlocker();
    c.test.disabled = auto.on || !me.book || !myFighter;
    c.start.disabled = auto.on || auto.pending;
    c.stop.disabled = !auto.on && !auto.pending;
    const nodes = [];
    if (auto.on) nodes.push(para(`${autoStatus()}. Győzelem: ${auto.wins}/${auto.fights}.`, 'good'));
    else if (blocker) nodes.push(para(blocker, 'warn'));
    if (auto.plan) {
      const { rows, unseen } = auto.plan;
      if (rows.length) {
        nodes.push(para(`Próba, semmi nem ment ki. Ebben a sorrendben támadna (+${rows.reduce((sum, t) => sum + t.miss.length, 0)} tárgy):`),
          tableOf(['Név', 'Új', 'Esély', 'Szint'], rows.map((t) => el('tr', {}, nameCell(t.p.n), el('td', { className: 'new', textContent: t.miss.length }),
            el('td', { className: tone(t.chance), textContent: pct(t.chance) }), el('td', { textContent: t.p.l })))));
      } else nodes.push(para('Próba: a már megnézett játékosok közt nincs jó célpont. Élesben magától keres.', 'warn'));
      if (unseen.length) nodes.push(para(`Élesben előbb megnézné: ${unseen.map((t) => `${t.p.n} (${t.miss.length} új)`).join(', ')}.`, 'dim'));
    }
    if (auto.log.length) nodes.push(el('ul', {}, ...auto.log.map((l) => el('li', { className: l.className, textContent: `${l.at} ${l.text}` }))));
    nodes.push(para('A játék szabályzata tiltja, kitiltás járhat érte. Gombát nem költ.', 'warn'));
    c.results.replaceChildren(...nodes);
  }
