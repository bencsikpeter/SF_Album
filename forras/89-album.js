
  // ---------- Album ablak ----------
  // Minden, ami az albumhoz kell: hány játékos van, kit támadsz következőnek, mi jött be eddig, és az automata beállításai.
  const ALBUM_CSS = `
    body { padding: 16px 20px 24px; }
    #figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
    .figure { background: #261b10; border: 1px solid #46341d; border-radius: 8px; padding: 10px 14px; min-width: 0; }
    .figure h2 { font-size: 12px; font-weight: 600; margin: 0; color: #c8a466; } .figure b { display: block; font-size: 26px; line-height: 1.2; font-variant-numeric: tabular-nums; }
    .figure small { color: #b7a585; font-size: 13px; } .figure progress { width: 100%; height: 6px; margin-top: 6px; accent-color: #8fe06a; }
    #control { background: #261b10; border: 1px solid #46341d; border-radius: 8px; padding: 12px 14px; margin: 8px 0; }
    #control .bar { align-items: center; gap: 8px 14px; } #control label { margin: 0; gap: 6px; } #control input { width: 64px; }
    #control .go { background: #3f6b2a; border-color: #8fe06a; font-weight: 600; padding: 5px 18px; } #control .stop { background: #7a2f1c; border-color: #ff8d7a; font-weight: 600; padding: 5px 18px; }
    #state { margin: 8px 0 0; min-height: 1.45em; }
    #columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(460px, 100%), 1fr)); gap: 8px 20px; align-items: start; }
    h3 { font-size: 14px; margin: 14px 0 4px; color: #c8a466; } td { white-space: nowrap; } td.name { max-width: 190px; overflow: hidden; text-overflow: ellipsis; } td button { padding: 1px 10px; font-size: 13px; }
    tr.next td { background: #2f3f22; } td.kinds { text-align: left; color: #b7a585; white-space: normal; font-size: 13px; } #history th:nth-child(4) { text-align: left; }
    #control .mush { margin-top: 10px; color: #c8b48f; } #roster { margin-top: 16px; } #roster .bar { align-items: center; }
  `;
  const QUEUE_SHOWN = 15;
  const HISTORY_SHOWN = 20;
  let albumWin = null; // { win, figures, go, state, queue, history, rosterBox, roster }

  function openAlbum() {
    const win = window.open('', 'sfAlbumAblak', 'popup,width=1180,height=860');
    if (!win) {
      window.alert('A böngésző letiltotta az Album ablakot. Engedélyezd a felugró ablakokat az sfgame.net oldalon.');
      return;
    }
    inDoc(win.document, () => buildAlbum(win));
    win.focus();
    render();
  }

  function buildAlbum(win) {
    const doc = win.document;
    doc.documentElement.lang = 'hu';
    doc.head.replaceChildren(doc.createElement('title'), el('style', { textContent: HELPER_CSS + ALBUM_CSS }));
    doc.title = 'SF album';
    const go = el('button');
    go.addEventListener('click', () => (auto.on || auto.pending ? autoHaltByUser() : autoStart()));
    const search = el('button', { textContent: 'Keresés támadás nélkül', title: `Megnéz ${AUTO_LOOKS} új játékost, hogy több célpont közül választhass` });
    search.addEventListener('click', () => albumManual(() => autoScout(AUTO_LOOKS, Infinity)));
    const amount = (key, max) => {
      const input = el('input', { type: 'number', min: 0, max, value: ui[key] });
      input.addEventListener('change', () => {
        ui[key] = Math.max(0, Math.min(max, Math.round(num(input.value))));
        input.value = ui[key];
        store('ui', ui);
        render();
      });
      return input;
    };
    const state = el('p', { id: 'state' });
    const control = el('div', { id: 'control' }, el('div', { className: 'bar' }, go, search,
      uiSelect('autoChance', [[50, 'Legalább 50% esély'], [60, 'Legalább 60% esély'], [70, 'Legalább 70% esély'], [80, 'Legalább 80% esély'], [90, 'Legalább 90% esély']]),
      uiSelect('autoNew', [[1, 'Legalább 1 új tárgy'], [2, 'Legalább 2 új tárgy'], [3, 'Legalább 3 új tárgy'], [5, 'Legalább 5 új tárgy']]),
      uiSelect('autoMax', [[1, '1 támadás'], [3, '3 támadás'], [5, '5 támadás'], [10, '10 támadás'], [20, '20 támadás'], [50, '50 támadás'], [100, '100 támadás']])),
    el('div', { className: 'bar mush' },
      el('label', { title: 'Ennyi gombát költhet az automata egy indítás alatt. 0: csak ingyen támad, kb. 10 percenként.' }, 'Gombakeret:', amount('autoMush', 9999)),
      el('label', { title: 'Gombát csak olyan támadásra ad, ahol legalább ennyi új tárgy várható.' }, 'csak ha legalább', amount('autoMushNew', 10), 'új tárgy várható')), state);
    const box = (id) => el('div', { id });
    const [figures, queue, history, rosterBox] = ['figures', 'queue', 'history', 'roster'].map(box);
    doc.body.replaceChildren(figures, control, el('div', { id: 'columns' }, queue, history), rosterBox);
    albumWin = { win, figures, go, state, queue, history, rosterBox, roster: null };
  }
  window.addEventListener('pagehide', () => {
    if (albumWin && !albumWin.win.closed) albumWin.figures.replaceChildren(el('b', { className: 'warn', textContent: 'A játék bezárult vagy újratöltött. Nyisd meg újra az „Album” gombbal.' }));
  });

  function renderAlbum() {
    if (!albumWin) return;
    if (albumWin.win.closed) {
      albumWin = null;
      return;
    }
    inDoc(albumWin.win.document, fillAlbum);
  }

  function fillAlbum() {
    const { figures, go, state, queue, history, rosterBox } = albumWin;
    const figure = (name, value, note, ...more) => el('div', { className: 'figure' }, el('h2', { textContent: name }), el('b', { textContent: value }), el('small', { textContent: note }), ...more);
    const n = (v) => v.toLocaleString('hu');
    if (!me?.book) {
      swap(figures, para(!me ? 'Várok a bejelentkezésre a játékban…' : me.level < 10 ? 'Az albumot a 10. szinten kapod meg.' : 'Nyisd meg az albumodat a játékban, hogy lássam, mi hiányzik.', 'warn'));
      return;
    }
    restoreRoster();
    const listed = roster?.host === host;
    const unseen = listed ? rosterTargets().filter((t) => t.p.listed) : [];
    const choices = autoChoices();
    const fights = albumFights();
    const today = fights.filter((f) => new Date(f.t).toDateString() === new Date().toDateString());
    const sum = (list, key) => list.reduce((total, f) => total + f[key], 0);
    const count = albumCount();
    const seenCount = Object.keys(players).length;
    const bar = el('progress', { max: ALBUM_TOTAL });
    bar.setAttribute('value', count); // tulajdonságként nem látszana a változás a swap() összevetésében
    swap(figures,
      figure('Albumod', `${n(count)} / ${n(ALBUM_TOTAL)}`, share(count / ALBUM_TOTAL), bar),
      figure('Játékos a listában', listed ? n(roster.players.size) : '–', listed ? `${n(rosterRank.rows.length)} játékoson van új tárgy a ${me.level + ui.listLevel}. szintig` : rosterBusy ? 'töltöm…' : 'nincs lista ehhez a szerverhez'),
      figure('Megnéztem', n(seenCount), `${choices.length} megverhető, és van rajta új tárgy`),
      figure('Ma bejött', `+${n(sum(today, 'g'))}`, `${today.filter((f) => f.w).length}/${today.length} győzelem, ${sum(today, 'm')} gomba`),
      figure('Gombád', me.mush === undefined ? '–' : n(me.mush), auto.on && ui.autoMush ? `ebből ${auto.mush}/${ui.autoMush} elköltve` : ui.autoMush ? `ebből ${ui.autoMush} mehet támadásra` : 'nem költ belőle'));

    const running = auto.on || auto.pending;
    [go.textContent, go.className] = running ? ['Leállítás', 'stop'] : ['Automata indítása', 'go'];
    const free = autoWait() ? `ingyen ${mins(autoWait() / 1000)} múlva` : 'most ingyen támadhatsz';
    const problem = auto.note || (running ? '' : autoBlocker());
    [state.textContent, state.className] = problem ? [problem, 'warn'] : running ? [`${autoStatus()}. Következő ingyenes: ${autoWait() ? mins(autoWait() / 1000) : 'most'}.`, 'good'] : [`Áll. Kézzel: ${free}.`, 'dim'];

    // A gombok akkor is a mostani adatokkal dolgoznak, ha a sor közben nem rajzolódott újra.
    const act = (text, title, job) => {
      const button = el('button', { textContent: text, title });
      if (auto.busy) button.setAttribute('disabled', '');
      button.addEventListener('click', () => albumManual(job));
      return el('td', {}, button);
    };
    const paid = autoWait() > 0;
    const rows = albumQueue(QUEUE_SHOWN);
    const attack = (id) => async () => {
      const find = () => autoChoices().find((x) => x.id === id);
      const t = find();
      if (t && Date.now() - t.p.t > AUTO_FRESH && !(await autoLook(t))) return;
      const now = find(); // friss adatokkal is megfelel-e még
      if (now) await autoAttack(now);
      else autoLog('Közben átöltözött, már nem jó célpont.', 'dim');
    };
    swap(queue, el('h3', { textContent: `Következő támadások${rows.length ? `: +${rows.reduce((total, t) => total + t.miss.length, 0)} új tárgy, ha mind sikerül` : ''}` }),
      rows.length ? tableOf(['Játékos', 'Szint', 'Új tárgy', 'Esély', 'Várható', ''], rows.map((t, i) => el('tr', { className: i ? '' : 'next', title: kindsOf(t.miss) }, nameCell(t.p.n), el('td', { textContent: t.p.l }),
        el('td', { className: 'new', textContent: `+${t.miss.length}` }), el('td', { className: tone(t.chance), textContent: pct(t.chance) }), el('td', { textContent: t.value.toFixed(1).replace('.', ',') }),
        act(paid ? '1 gomba' : 'Támadás', paid ? 'Az ingyenes támadásig még várni kell, most 1 gombába kerül' : 'Ingyenes', attack(t.id)))))
        : para('Még nincs megnézett, legyőzhető célpont. Az automata magától keres, vagy nyomd meg a „Keresés támadás nélkül” gombot.', 'dim'),
      ...(unseen.length ? [el('h3', { textContent: 'Megnézésre vár: esélyt csak utána tudok számolni' }), tableOf(['Játékos', 'Szint', 'Új tárgy', ''], unseen.slice(0, 5).map((t) => el('tr', { title: kindsOf(t.miss) }, nameCell(t.p.n),
        el('td', { textContent: t.p.l }), el('td', { className: 'new', textContent: `+${t.miss.length}` }), act('Megnézem', 'Lekéri a profilját', () => autoLook(t)))))] : []));

    const clock = (t) => new Date(t).toLocaleString('hu', new Date(t).toDateString() === new Date().toDateString() ? { hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    swap(history, el('h3', { textContent: 'Eddigi támadások' }), fights.length ? tableOf(['Mikor', 'Játékos', 'Bejött', 'Mi jött', 'Ár'], fights.slice(0, HISTORY_SHOWN).map((f) => el('tr', { title: `${f.l}. szint, ${pct(f.c)} esély volt` }, el('td', { textContent: clock(f.t) }), el('td', { className: 'name', textContent: f.n }),
      el('td', { className: f.w ? 'new' : 'bad', textContent: f.w ? `+${f.g}` : 'vereség' }), el('td', { className: 'kinds', textContent: f.k || '–' }), el('td', { className: 'dim', textContent: f.m ? '1 gomba' : 'ingyenes' }))))
      : para('Itt látod majd, melyik támadás mennyi új tárgyat hozott.', 'dim'));
    renderRoster(rosterBox);
  }
