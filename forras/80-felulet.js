  // ---------- Felület ----------
  // A Segéd ablak elemeit a saját dokumentumában kell létrehozni: az átemelt legördülőt a Firefox nem nyitja ki.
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
    .box { position: fixed; z-index: 2147483647; width: 390px; font: 13px/1.4 system-ui, sans-serif;
      color: #f3ead7; background: #21180fee; border: 1px solid #a57c3b; border-radius: 8px; overflow: hidden; }
    .box.closed { width: auto; }
    header { display: flex; gap: 8px; align-items: center; padding: 6px 10px; background: #3b2a17;
      cursor: move; user-select: none; touch-action: none; }
    header b { flex: 1; }
    button, select { font: inherit; color: inherit; background: #553d20; border: 1px solid #a57c3b;
      border-radius: 4px; padding: 1px 6px; cursor: pointer; }
    .closed .body { display: none; }
    .info { padding: 6px 10px; }
    .warn { color: #ffc65c; }
    .last { padding: 6px 10px; background: #2f3f22; }
    .filters { display: flex; gap: 6px; padding: 6px 10px; }
    .filters select { flex: 1; min-width: 0; }
    .list { max-height: 45vh; overflow: auto; }
    table { width: 100%; border-collapse: collapse; }
    th { position: sticky; top: 0; background: #3b2a17; text-align: right; font-weight: 600; }
    th, td { padding: 3px 8px; } td { text-align: right; border-top: 1px solid #4a3820; }
    th:first-child, td:first-child { text-align: left; }
    td.name { cursor: copy; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .new { color: #8fe06a; font-weight: 700; } .good { color: #8fe06a; } .mid { color: #ffc65c; } .bad { color: #ff8d7a; }
  `;
  let box, title, list, info, last, toggle;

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

  function build() {
    const hostEl = el('div', { id: 'sf-album' });
    const root = hostEl.attachShadow({ mode: 'open' });
    title = el('b');
    toggle = el('button');
    const open = el('button', { textContent: 'Segéd ablak', title: 'Külön ablak a második monitorra' });
    open.addEventListener('click', openHelper);
    const header = el('header', {}, title, open, toggle);
    info = el('div', { className: 'info' });
    last = el('div', { className: 'last' });
    list = el('div', { className: 'list' });
    const rosterButton = el('button', { textContent: 'Szerverlista letöltése', title: 'A legjobb célpontok a Segéd ablakban jelennek meg' });
    rosterButton.addEventListener('click', () => {
      if (!helper || helper.win.closed) openHelper();
      if (me) downloadRoster();
    });
    const filters = el('div', { className: 'filters' },
      uiSelect('chance', [[0, 'Bármilyen esély'], [50, 'Legalább 50%'], [75, 'Legalább 75%'], [90, 'Legalább 90%']]),
      uiSelect('level', [[0, 'Bármilyen szint'], [1, 'Max. az én szintem'], [3, 'Max. +2 szint'], [6, 'Max. +5 szint']]));
    box = el('div', { className: 'box' }, header, el('div', { className: 'body' }, info, el('div', { className: 'filters' }, rosterButton), last, filters, list));
    root.append(el('style', { textContent: CSS }), box);

    toggle.addEventListener('click', () => {
      ui.open = !ui.open;
      store('ui', ui);
      render();
    });
    let drag = null;
    header.addEventListener('pointerdown', (e) => {
      if (e.target === toggle || e.target === open) return;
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

  function targetRows(all, limit) {
    return all.length ? rowsOf(all
      .filter(({ p, chance }) => (!ui.chance || (chance ?? -1) * 100 >= ui.chance) && (!ui.level || p.l <= me.level + ui.level - 1))
      .slice(0, limit)) : [];
  }
  const nameCell = (text) => {
    const cell = el('td', { className: 'name', textContent: text, title: 'Kattints a név másolásához' });
    cell.addEventListener('click', () => copyName(cell, text));
    return cell;
  };
  function rowsOf(entries) {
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
          el('td', { textContent: p.r || '–' }),
          el('td', { textContent: age(p.t) }));
      });
  }

  const HEADS = ['Név', 'Új', 'Esély', 'Szint', 'Hely', 'Kora'];

  function render() {
    if (!box) return;
    place();
    box.classList.toggle('closed', !ui.open);
    toggle.textContent = ui.open ? '–' : '+';
    title.textContent = me?.book ? `Album: ${owned.size} tárgy` : `SF Album ${VERSION}`;
    const seen = players[lastSeen];
    last.hidden = !seen;
    if (!me) {
      info.textContent = 'Várok a bejelentkezésre…';
      list.replaceChildren();
      renderHelper([]);
      return;
    }

    const all = targets();
    info.replaceChildren(`${me.name} (${me.level}. szint) · ${Object.keys(players).length} megnézett játékos`);
    if (!me.book) {
      info.append(el('div', {
        className: 'warn',
        textContent: 'Nyisd meg egyszer az albumodat a játékban! Addig minden tárgyat hiányzónak számolok.',
      }));
    }
    const noChance = !myFighter || Object.values(players).some((p) => !p.f);
    if (noChance) {
      info.append(el('div', {
        className: 'warn',
        textContent: myFighter ? 'Ahol „?” áll, azt a játékost a régi verzióval nézted meg: nyisd meg újra a profilját.' : whyNoChance(),
      }));
    }
    const foes = arenaFoes();
    if (foes.length) info.append(tableOf(['Aréna most', 'Új', 'Esély', 'Szint', 'Hely', 'Kora'], rowsOf(foes)));
    if (seen) {
      const miss = missingOf(seen);
      const chance = chanceOf(`p${host}/${lastSeen}`, seen.f, seen.t);
      last.replaceChildren('Utoljára: ', el('b', { textContent: seen.n }), ' – ',
        el('span', { className: tone(chance), textContent: `${chanceText(seen, chance)} esély` }), ', ',
        el('span', { className: miss.length ? 'new' : '', textContent: `${miss.length} új tárgy` }),
        miss.length ? ` (${miss.map((pos) => typeByPos.get(pos)).join(', ')})` : '');
    }
    const rows = targetRows(all, 50);
    list.replaceChildren(rows.length ? tableOf(HEADS, rows) : el('div', {
      className: 'info',
      textContent: Object.keys(players).length ? 'Nincs a szűrőnek megfelelő játékos.' : 'Nézz meg játékosokat a Dicsőségcsarnokban vagy az arénában.',
    }));
    renderHelper(all);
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
