  // ---------- Felület ----------
  // A Részletek ablak elemeit a saját dokumentumában kell létrehozni: az átemelt legördülőt a Firefox nem nyitja ki.
  let uiDoc = document;
  function inDoc(doc, fn) {
    const before = uiDoc;
    uiDoc = doc;
    try {
      return fn();
    } finally {
      uiDoc = before;
    }
  }
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(uiDoc.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const CSS = `
    :host { all: initial; }
    /* Az ablak átlátszó, és ahol nincs rajta kattintható sor, ott átengedi a kattintást a játéknak. */
    .box { position: fixed; z-index: 2147483647; width: 300px; font: 14px/1.35 system-ui, sans-serif; color: #fff; border-radius: 10px;
      background: rgb(12 8 4 / .28); text-shadow: 0 1px 2px #000, 0 0 5px #000; pointer-events: none; transition: background .15s;
      contain: layout style; will-change: transform; } /* külön réteg: a játék minden képkockájánál ne kelljen újrarajzolni */
    .box:hover { background: rgb(20 14 8 / .92); }
    .box header, .box li, .box summary, .box button, .box select, .box .album[open], .box .last { pointer-events: auto; }
    .box.closed { width: auto; background: none; }
    header { display: flex; gap: 6px; align-items: center; padding: 6px 10px 2px; cursor: move; user-select: none; touch-action: none; }
    header b { flex: 1; font-weight: 600; opacity: .75; }
    header button { opacity: 0; transition: opacity .15s; } .box:hover header button, header button:focus-visible, .closed header button.toggle { opacity: 1; }
    .closed header b, .closed header .open, .closed .body { display: none; }
    button, select { font: inherit; font-size: 12px; color: inherit; background: #553d20; border: 1px solid #a57c3b; border-radius: 4px; padding: 1px 7px; cursor: pointer; text-shadow: none; }
    .body { padding: 0 10px 8px; }
    .auto { padding: 3px 0 5px; color: #ffc65c; } .auto div { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
    .auto small { display: block; font-size: 12px; } .auto .start { width: 100%; padding: 4px 8px; font-size: 13px; font-weight: 600; color: #fff; background: #3f6b2a; border-color: #8fe06a; }
    .tasks { list-style: none; margin: 0; padding: 0; }
    .tasks li { padding: 2px 0 2px 14px; position: relative; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tasks li.open { white-space: normal; }
    .tasks li::before { content: ''; position: absolute; left: 0; top: .6em; width: 7px; height: 7px; border-radius: 50%; background: #8fe06a; box-shadow: 0 0 3px #000; }
    .tasks .soon::before { background: #ffc65c; } .tasks .tip::before { background: #9a8a70; } .tasks .soon, .tasks .tip { opacity: .8; } .tasks .more::before { display: none; }
    .tasks .more { opacity: .65; font-size: 12px; } .why { display: block; font-size: 12px; opacity: .85; }
    .last, .hint { margin-top: 4px; }
    .album { margin-top: 4px; } .album summary { cursor: pointer; opacity: .85; list-style: none; } .album summary::before { content: '▸ '; } .album[open] summary::before { content: '▾ '; }
    .filters { display: flex; gap: 6px; padding: 6px 0; } .filters select { flex: 1; min-width: 0; }
    .list { max-height: 40vh; overflow: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { text-align: right; font-weight: 600; opacity: .7; } th, td { padding: 2px 4px; } td { text-align: right; }
    th:first-child, td:first-child { text-align: left; }
    td.name { cursor: copy; max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .new { color: #8fe06a; font-weight: 700; } .good { color: #8fe06a; } .mid, .warn { color: #ffc65c; } .bad { color: #ff8d7a; } .dim { opacity: .7; }
    [hidden] { display: none !important; }
  `;
  let box, title, toggle, autoLine, tasks, last, hint, album, albumTop, list;

  function select(options, value, onChange) {
    const s = el('select');
    for (const [v, label] of options) s.append(el('option', { value: v, textContent: label }));
    s.value = String(value);
    s.addEventListener('change', () => {
      onChange(s.value);
      s.blur(); // a billentyűk menjenek vissza a játéknak
      render();
    });
    return s;
  }
  const uiSelect = (key, options) => select(options, ui[key], (v) => {
    ui[key] = Number(v);
    store('ui', ui);
  });

  /** Csak akkor cseréli ki egy elem tartalmát, ha változott: így nem vész el a kattintás, a kijelölés és a lenyitott rész. */
  function swap(node, ...children) {
    const html = children.map((c) => c.outerHTML ?? c).join('');
    if (node.sfHtml === html) return;
    node.sfHtml = html;
    node.replaceChildren(...children);
  }

  // ---------- Teendőlista: rövid sorok, az indok kattintásra ----------
  let openTask = '';
  let allTasks = false;
  function taskRows(rows) {
    return rows.map((t) => {
      const row = el('li', { className: `${t.kind}${openTask === t.short ? ' open' : ''}`, title: t.short }, t.short, ...(openTask === t.short ? [el('span', { className: 'why', textContent: t.text })] : []));
      row.addEventListener('click', () => {
        openTask = openTask === t.short ? '' : t.short;
        render();
      });
      return row;
    });
  }

  function build() {
    const hostEl = el('div', { id: 'sf-album' });
    const root = hostEl.attachShadow({ mode: 'open' });
    title = el('b');
    const open = el('button', { className: 'open', textContent: 'Részletek', title: 'Minden számítás külön ablakban' });
    open.addEventListener('click', openHelper);
    toggle = el('button', { className: 'toggle' });
    const header = el('header', {}, title, open, toggle);
    autoLine = el('div', { className: 'auto' });
    tasks = el('ul', { className: 'tasks' });
    last = el('div', { className: 'last' });
    hint = el('div', { className: 'hint warn' });
    albumTop = el('summary');
    list = el('div', { className: 'list' });
    const rosterButton = el('button', { textContent: 'Szerverlista letöltése', title: 'A legjobb célpontok a Részletek ablakban jelennek meg' });
    rosterButton.addEventListener('click', () => {
      ui.cards = { ...ui.cards, roster: true };
      if (!helper || helper.win.closed) openHelper();
      if (me) downloadRoster();
    });
    album = el('details', { className: 'album', open: Boolean(ui.album) }, albumTop,
      el('div', { className: 'filters' },
        uiSelect('chance', [[0, 'Bármilyen esély'], [50, 'Legalább 50%'], [75, 'Legalább 75%'], [90, 'Legalább 90%']]),
        uiSelect('level', [[0, 'Bármilyen szint'], [1, 'Max. az én szintem'], [3, 'Max. +2 szint'], [6, 'Max. +5 szint']])),
      list, rosterButton);
    album.addEventListener('toggle', () => {
      if (ui.album === album.open) return;
      ui.album = album.open;
      store('ui', ui);
      render();
    });
    box = el('div', { className: 'box' }, header, el('div', { className: 'body' }, autoLine, tasks, last, hint, album));
    root.append(el('style', { textContent: CSS }), box);

    toggle.addEventListener('click', () => {
      ui.open = !ui.open;
      store('ui', ui);
      render();
    });
    let drag = null;
    header.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      drag = { dx: e.clientX - ui.x, dy: e.clientY - ui.y };
      header.setPointerCapture(e.pointerId);
    });
    header.addEventListener('pointermove', (e) => {
      if (!drag) return;
      ui.x = e.clientX - drag.dx;
      ui.y = e.clientY - drag.dy;
      place();
    });
    header.addEventListener('pointerup', () => {
      drag = null;
      store('ui', ui);
    });
    window.addEventListener('resize', place);
    // A panelen végzett kattintás és gépelés ne jusson el a játékhoz.
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'wheel', 'keydown', 'keyup', 'keypress']) hostEl.addEventListener(type, (e) => e.stopPropagation());
    document.body.append(hostEl);
    render();
  }

  function place() {
    ui.x = Math.max(0, Math.min(ui.x, innerWidth - 100));
    ui.y = Math.max(0, Math.min(ui.y, innerHeight - 40));
    box.style.left = `${ui.x}px`;
    box.style.top = `${ui.y}px`;
  }

  const tone = (v) => (v === null || v === undefined ? '' : v >= 0.7 ? 'good' : v >= 0.3 ? 'mid' : 'bad');
  const age = (t) => {
    const min = Math.floor((Date.now() - t) / 60000);
    return min < 60 ? `${min} p` : min < 1440 ? `${Math.floor(min / 60)} ó` : `${Math.floor(min / 1440)} n`;
  };
  const tableOf = (heads, rows) => el('table', {}, el('tr', {}, ...heads.map((t) => el('th', { textContent: t }))), ...rows);

  // Vágólapra másol, és ezt láthatóan jelzi is.
  function copyName(cell, text) {
    const view = cell.ownerDocument.defaultView ?? window;
    const done = (ok) => {
      const before = cell.textContent;
      cell.textContent = ok ? '✓ Kimásolva' : 'Nem sikerült másolni';
      setTimeout(() => { cell.textContent = before; }, 1200);
    };
    view.navigator.clipboard?.writeText(text).then(() => done(true), () => done(false)) ?? done(false);
  }

  /** Miért nincs esély? Üres, ha van miből számolni. */
  const whyNoChance = (p) => (!myFighter
    ? 'A saját karaktered adatait még nem láttam. Töltsd újra a játékot, és lépj be.'
    : p?.listed ? 'Nyisd meg a profilját a játékban, és kiszámolom.'
    : p && !p.f ? 'A régi verzióval nézted meg. Nyisd meg újra a profilját.' : '');
  const chanceText = (p, chance) => (whyNoChance(p) ? '?' : pct(chance));

  /** Az aréna három ellenfele közül azok, akiknek már megvannak az adatai. */
  const arenaFoes = () => (me?.arenaIds ?? []).filter((id) => players[id]).map((id) => {
    const p = players[id];
    return { id, p, miss: missingOf(p), chance: chanceOf(`p${host}/${id}`, p.f, p.t) };
  });

  const targetFits = ({ p, chance }) => (!ui.chance || (chance ?? -1) * 100 >= ui.chance) && (!ui.level || p.l <= me.level + ui.level - 1);
  const targetRows = (all, limit) => rowsOf(all.filter(targetFits).slice(0, limit));
  const nameCell = (text) => {
    const cell = el('td', { className: 'name', textContent: text, title: 'Kattints a név másolásához' });
    cell.addEventListener('click', () => copyName(cell, text));
    return cell;
  };
  /** Játékosok táblázatsorai; short: csak név, új tárgy, esély, szint. */
  function rowsOf(entries, short = false) {
    return entries.map(({ p, miss, chance }) => {
        const name = el('td', {
          className: 'name', textContent: (p.x ? '✗ ' : '') + p.n,
          title: `Kattints a név másolásához${p.g ? `\nKlán: ${p.g}` : ''}${p.x ? '\nLegutóbb kikaptál tőle' : ''}`,
        });
        name.addEventListener('click', () => copyName(name, p.n));
        return el('tr', {}, name,
          el('td', { className: 'new', textContent: miss.length, title: miss.map((pos) => typeByPos.get(pos)).join(', ') }),
          el('td', { className: tone(chance), textContent: chanceText(p, chance), title: whyNoChance(p) }),
          el('td', { textContent: p.l }),
          ...(short ? [] : [el('td', { textContent: p.r || '–' }), el('td', { textContent: age(p.t) })]));
      });
  }

  const HEADS = ['Név', 'Új', 'Esély', 'Szint', 'Hely', 'Kora'];
  const HUD_TASKS = 5; // ennyi teendő látszik egyszerre a játékon
  const HUD_LAST = 120000; // eddig látszik a legutóbb megnézett játékos

  /** Amiből a kis ablak és a Részletek is dolgozik; hiba esetén a teendők üresek, a többi rész megy tovább. */
  function overview() {
    if (!me) return null;
    const all = targets();
    const plan = planOf();
    const dungeonList = dungeons();
    let rows = [];
    try {
      if (me.raw.save) rows = todo(all, dungeonList, plan);
    } catch (e) {
      console.warn('[SF Album] a teendőket nem sikerült összeállítani', e);
    }
    return { all, plan, dungeonList, tasks: rows };
  }

  function render() {
    if (!box) return;
    const o = overview();
    renderHud(o);
    renderHelper(o);
  }

  function renderHud(o) {
    place();
    box.classList.toggle('closed', !ui.open);
    toggle.textContent = ui.open ? '–' : 'SF';
    toggle.title = ui.open ? 'Elrejtés' : 'Megnyitás';
    title.textContent = me ? `${me.name} · ${me.level}` : 'SF segéd';
    title.title = `SF Album ${VERSION}`;
    // Az album a 10. szinttől él; onnan a gomb mindig látszik, alatta pedig az, hogy mi hiányzik vagy miért állt le.
    autoLine.hidden = !me || (me.level < 10 && !me.book);
    if (auto.on || auto.pending) swap(autoLine, el('div', {}, el('span', { textContent: autoStatus() }), autoStopButton()), ...(auto.note ? [el('small', { textContent: auto.note })] : []));
    else swap(autoLine, autoStartButton(), ...(auto.note ? [el('small', { textContent: auto.note })] : []));
    const seen = me && players[lastSeen];
    last.hidden = !seen || Date.now() - seen.t > HUD_LAST;
    album.hidden = !me?.book;
    const problem = !me ? 'Lépj be a játékba.' : !myFighter ? 'Töltsd újra a játékot, és lépj be.' : '';
    hint.hidden = !problem;
    hint.textContent = problem;
    if (!me) {
      swap(tasks);
      return;
    }

    const urgent = o.tasks.filter((t) => t.kind === 'now');
    const soon = o.tasks.filter((t) => t.kind === 'soon');
    const every = [...urgent, ...soon, ...o.tasks.filter((t) => t.kind === 'tip')];
    const shown = allTasks ? every : [...urgent, ...soon].slice(0, HUD_TASKS);
    const rows = taskRows(shown);
    const rest = every.length - shown.length;
    if (rest > 0 || allTasks) {
      const more = el('li', { className: 'more', textContent: rest > 0 ? `még ${rest}` : 'kevesebb' });
      more.addEventListener('click', () => {
        allTasks = !allTasks;
        render();
      });
      rows.push(more);
    }
    swap(tasks, ...rows);

    if (!last.hidden) {
      const miss = missingOf(seen);
      const chance = chanceOf(`p${host}/${lastSeen}`, seen.f, seen.t);
      last.title = miss.map((pos) => typeByPos.get(pos)).join(', ');
      swap(last, el('b', { textContent: seen.n }), ': ', el('span', { className: tone(chance), textContent: chanceText(seen, chance) }), ', ',
        el('span', { className: miss.length ? 'new' : 'dim', textContent: miss.length ? `${miss.length} új tárgy` : 'nincs új tárgy' }));
    }

    const best = o.all.find((t) => t.chance >= 0.5);
    albumTop.textContent = `Album: ${owned.size}${best ? ` · ${best.p.n} (${best.miss.length} új)` : ''}`;
    if (ui.album) {
      const foes = arenaFoes();
      const rowsShown = rowsOf(o.all.filter(targetFits).slice(0, 50), true);
      swap(list, ...(foes.length ? [tableOf(['Aréna most', 'Új', 'Esély', 'Szint'], rowsOf(foes, true))] : []),
        rowsShown.length ? tableOf(HEADS.slice(0, 4), rowsShown)
          : el('div', { className: 'dim', textContent: Object.keys(players).length ? 'Nincs a szűrőnek megfelelő játékos.' : 'Nézz meg játékosokat a Dicsőségcsarnokban.' }));
    }
  }

  let pending = false;
  function scheduleRender() {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      render();
    }, 50);
  }
