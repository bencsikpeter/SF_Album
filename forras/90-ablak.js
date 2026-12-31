
  // ---------- Külön ablak a részletekhez ----------
  const HELPER_CSS = `
    * { box-sizing: border-box; }
    body { margin: 0; padding: 14px 16px 24px; font: 14px/1.45 system-ui, sans-serif; color: #f3ead7; background: #19120b; }
    #top { display: flex; flex-wrap: wrap; gap: 2px 16px; align-items: baseline; color: #c8b48f; } #top b { font-size: 18px; color: #f3ead7; }
    .group > h3, .group > summary { margin: 16px 0 6px; font-size: 13px; font-weight: 600; color: #b7a585; } .group > summary { cursor: pointer; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(250px, 100%), 1fr)); gap: 8px; align-items: start; }
    .card { background: #261b10; border: 1px solid #46341d; border-radius: 8px; min-width: 0; }
    .card > summary { list-style: none; cursor: pointer; padding: 8px 12px; } .card > summary:hover { background: #2f2214; border-radius: 8px; }
    .card h2 { font-size: 12px; font-weight: 600; margin: 0; color: #c8a466; } .gist { display: block; font-size: 15px; }
    .card[open] { grid-column: 1 / -1; border-color: #8a672f; } .more { padding: 2px 12px 12px; overflow-x: auto; }
    .note { float: right; width: 17px; height: 17px; border: 1px solid #7d6c50; border-radius: 50%; font: italic 11px/15px Georgia, serif; text-align: center; color: #c8b48f; cursor: help; }
    ul { margin: 0; padding-left: 20px; } li { margin: 2px 0; } p { margin: 6px 0; } .more b { display: block; margin-top: 8px; }
    .tips summary { cursor: pointer; color: #c8a466; margin: 8px 0 4px; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; margin: 4px 0; }
    th, td { padding: 4px 8px; text-align: right; border-top: 1px solid #3a2b18; } th { border: 0; color: #b7a585; font-weight: 600; }
    th:first-child, td:first-child { text-align: left; padding-left: 0; } td.name { cursor: copy; } tr[title] { cursor: help; }
    select, input { font: inherit; color: inherit; background: #553d20; border: 1px solid #a57c3b; border-radius: 4px; padding: 2px 6px; max-width: 100%; }
    button { font: inherit; color: inherit; background: #6d4d22; border: 1px solid #a57c3b; border-radius: 4px; padding: 3px 12px; cursor: pointer; }
    button:disabled { opacity: .5; cursor: default; } a { color: #e8bf72; } .bar { display: flex; flex-wrap: wrap; gap: 8px; }
    label { display: flex; justify-content: space-between; gap: 10px; margin: 6px 0; align-items: center; max-width: 520px; }
    label.check { justify-content: flex-start; margin: 3px 0; }
    .new, .good { color: #8fe06a; } .new { font-weight: 700; } .mid, .warn { color: #ffc65c; } .bad { color: #ff8d7a; } .dim { color: #b7a585; }
    [hidden] { display: none !important; }
  `;
  let helper = null; // { win, top, parts, planFor, roster, auto }

  function openHelper() {
    const win = window.open('', 'sfSeged', 'popup,width=960,height=900');
    if (!win) {
      window.alert('A böngésző letiltotta a Részletek ablakot. Engedélyezd a felugró ablakokat az sfgame.net oldalon.');
      return;
    }
    inDoc(win.document, () => buildHelper(win));
    win.focus();
    render();
  }

  function buildHelper(win) {
    const parts = {};
    const card = ([key, heading]) => {
      const gist = el('span', { className: 'gist' });
      const note = el('span', { className: 'note', textContent: 'i', hidden: true });
      const content = el('div', { className: 'more' });
      const section = el('details', { className: 'card', open: Boolean(ui.cards[key]) }, el('summary', {}, note, el('h2', { textContent: heading }), gist), content);
      section.addEventListener('toggle', () => {
        if (Boolean(ui.cards[key]) === section.open) return;
        ui.cards = { ...ui.cards, [key]: section.open };
        store('ui', ui);
        render();
      });
      parts[key] = { section, gist, note, content };
      return section;
    };
    const groups = CARDS.map(([name, cards], i) => (i === CARDS.length - 1
      ? el('details', { className: 'group' }, el('summary', { textContent: name }), el('div', { className: 'grid' }, ...cards.map(card)))
      : el('div', { className: 'group' }, el('h3', { textContent: name }), el('div', { className: 'grid' }, ...cards.map(card)))));
    const doc = win.document;
    doc.documentElement.lang = 'hu';
    doc.head.replaceChildren(doc.createElement('title'), el('style', { textContent: HELPER_CSS }));
    doc.title = 'SF segéd';
    const top = el('div', { id: 'top' });
    doc.body.replaceChildren(top, ...groups);
    helper = { win, top, parts, planFor: null };
  }
  window.addEventListener('pagehide', () => {
    if (helper && !helper.win.closed) helper.top.replaceChildren(el('b', { className: 'warn', textContent: 'A játék bezárult vagy újratöltött. Nyisd meg újra a „Részletek” gombbal.' }));
  });
  // A visszaszámlálások frissítése
  setInterval(() => {
    if (me && (ui.open || (helper && !helper.win.closed))) scheduleRender();
  }, 15000);

  const items = (texts) => el('ul', {}, ...texts.map((t) => el('li', { textContent: t })));
  const para = (textContent, className = '') => el('p', { textContent, className });

  function renderHelper(o) {
    if (!helper) return;
    if (helper.win.closed) {
      helper = null;
      return;
    }
    inDoc(helper.win.document, () => fillHelper(o));
  }

  function fillHelper(o) {
    const { parts } = helper;
    if (!o) {
      swap(helper.top, el('b', { textContent: 'Várok a bejelentkezésre a játékban…' }));
      return;
    }
    const { all, plan, dungeonList } = o;
    swap(helper.top, el('b', { textContent: me.name }),
      ...[`${me.level}. szint${myFighter ? ` ${CLASSES[myFighter.cls].name.toLowerCase()}` : ''}`, me.mush === undefined ? null : `${me.mush} gomba`,
        me.gold === undefined ? null : `${me.gold.toLocaleString('hu')} arany`, me.thirst === undefined ? null : `${me.thirst} kalandvágy`,
        me.beerMax ? `${me.beers}/${me.beerMax} sör` : null].filter(Boolean).map((t) => el('span', { textContent: t })));

    // A forrásokat és megjegyzéseket (halvány bekezdések) az „i” jel mutatja, hogy ne foglalják a helyet.
    const put = (key, ...nodes) => {
      const notes = nodes.filter((n) => n.tagName === 'P' && n.className === 'dim');
      parts[key].note.title = notes.map((n) => n.textContent).join('\n\n');
      parts[key].note.hidden = !notes.length;
      swap(parts[key].content, ...nodes.filter((n) => !notes.includes(n)));
    };
    const details = {
      exped: () => renderExpedition(put), event: () => renderEvents(put, dungeonList, plan), spend: () => renderSpending(put, dungeonList, plan), stat: () => renderGold(put, dungeonList),
      gear: () => renderGear(put, dungeonList), daily: () => renderDaily(parts.daily.content), start: () => renderStart(put),
      target: () => renderTargets(put, all), roster: () => renderRoster(parts.roster.content), auto: () => renderAuto(parts.auto.content),
      dungeon: () => renderDungeons(put, dungeonList), team: () => renderTeam(put), pets: () => renderPets(put), hell: () => renderHell(put),
      upgrade: () => renderUpgrade(put), fort: () => renderFort(put), guide: () => renderGuide(put, dungeonList), plan: () => renderPlan(put, plan), vip: () => renderVip(put, plan),
      cls: () => put('cls', items(CLASS_ADVICE), para('Saját szimuláció alapján, nem hivatalos rangsor.', 'dim')),
      setup: () => {
        if (helper.planFor === meKey()) return;
        helper.planFor = meKey();
        buildSetup(parts.setup.content, plan);
      },
    };
    for (const [key, part] of Object.entries(parts)) {
      // Egy hibás rész ne vigye magával a többit.
      try {
        const gist = GIST[key](o);
        part.section.hidden = !gist;
        if (!gist) continue;
        [part.gist.textContent, part.gist.className] = [gist[0], `gist ${gist[1]}`];
        if (part.section.open) details[key]();
      } catch (e) {
        console.warn('[SF Album] hibás rész:', key, e);
        [part.gist.textContent, part.gist.className] = ['Hiba ebben a részben', 'gist bad'];
        swap(part.content, para(e.message, 'bad'));
      }
    }
  }

  function renderDungeons(put, dungeonList) {
    const real = dungeonList.filter((d) => d.chance === null || d.chance >= 0.01).slice(0, 6);
    put('dungeon', ...(dungeonStop() ? [para(`Kazamatastop a ${STOP.to}. szintig: hosszú távon így több XP-t hoznak az expedíciók.`, 'warn')] : []),
      real.length ? tableOf(['Kazamata', 'Ellenfél', 'Szint', 'Esély'], real.map((d) => el('tr', {}, el('td', { textContent: `${d.name} ${d.floor}/10` }),
        el('td', { textContent: d.boss ? d.boss[0] : 'Saját tükörképed' }), el('td', { textContent: d.boss?.[2] ?? '–' }), el('td', { className: tone(d.chance), textContent: d.boss ? pct(d.chance) : '–' }))))
        : para(dungeonList.length ? 'Most mindegyik nyitott kazamatád túl erős.' : 'Nyisd meg a kazamatákat a játékban.'),
      para('Szimulált harcokból számolt becslés, néhány százalékot tévedhet.', 'dim'));
  }

  function renderTargets(put, all) {
    const rows = targetRows(all, 10);
    const foes = arenaFoes();
    put('target', ...(foes.length ? [tableOf(['Aréna most', ...HEADS.slice(1)], rowsOf(foes))] : []),
      rows.length ? tableOf(HEADS, rows) : para('Nincs a szűrőnek megfelelő célpont. Nézz meg játékosokat a Dicsőségcsarnokban.'),
      para('A névre kattintva kimásolod, és a Dicsőségcsarnok keresőjébe illesztheted. A szűrőt a játékon lévő ablakban állíthatod.', 'dim'));
  }

  /** Amire ma gombát érdemes költeni: [[mi, hány gomba], …] */
  const spendToday = (s) => [s.wantMount && me.mush >= MOUNT_COST && ['hátas', MOUNT_COST], s.vip ? null : s.beers > 0 && [`${s.beers} sör`, s.beers], s.rerolls > 0 && [`${s.rerolls} boltfrissítés`, s.rerolls]].filter(Boolean);
  function renderSpending(put, dungeonList, plan) {
    if (!me.raw.save || me.mush === undefined) return put('spend', para('Lépj be újra a játékba, hogy lássam a gombádat.'));
    const s = spending(dungeonList, plan);
    const today = spendToday(s);
    const worth = s.rows.filter((r) => r.cls !== 'dim' && r.value !== null);
    const known = [`${s.p.lvl}. szint`, `album ${share(s.p.book)}`, me.guildXp === undefined ? 'klánbónusz ismeretlen (nyisd meg a klánodat)' : `klánbónusz +${me.guildXp}%`, `hátas ×${String(s.p.mount).replace('.', ',')}`];
    put('spend', para(today.length ? `Ma összesen ${today.reduce((sum, [, n]) => sum + n, 0)} gomba (${me.mush} van).` : `Ma ne költs gombát (${me.mush} van).`),
      ...(worth.length ? [tableOf(['Mire', '1 gomba ennyit ér'], worth.map((r) => el('tr', { title: r.text }, el('td', { textContent: r.name }), el('td', { textContent: `${share(r.value)} szint` }))))] : []),
      tableOf(['A következő szint', 'Idő', 'Gomba'], levelCost(s.p, s.vip).map((c) => el('tr', {}, el('td', { textContent: c.beers ? `napi ${c.beers} sörrel` : 'sör nélkül' }),
        el('td', { textContent: c.days < 1 ? '1 napon belül' : `${c.days < 10 ? c.days.toFixed(1).replace('.', ',') : Math.round(c.days)} nap` }), el('td', { textContent: c.mush })))),
      para(`Ebből számoltam: ${known.join(', ')}. Az XP-képletek közösségi mérések.`, 'dim'));
    return undefined;
  }

  function renderGold(put, dungeonList) {
    const g = goldPlan(dungeonList);
    if (!g) return put('stat', para('Nyisd meg a karakterlapodat, hogy lássam az aranyadat.'));
    const bard = CLASSES[myFighter.cls].name === 'Bárd';
    put('stat', ...(g.item ? [para(`Előbb vedd meg: ${SLOT_NAMES[g.item.slot].toLowerCase()} (${g.item.where.toLowerCase()}, ${g.item.gold.toLocaleString('hu')} arany).`, 'good')] : []),
      tableOf(['Tulajdonság', 'Következő pont ára', 'Vegyél'], g.rows.map((r) => el('tr', {}, el('td', { textContent: r.name }), el('td', { textContent: `${Math.round(r.price).toLocaleString('hu')} arany` }),
        el('td', { className: r.points ? 'good' : 'dim', textContent: r.points ? `+${r.points}` : '–' })))),
      ...(g.gain > 0 ? [para(`Összesen kb. +${share(g.gain)} harci erő.${g.target ? ` ${g.target.boss[0]} ellen ${pct(g.before)} → ${pct(g.after)}.` : ''}`)] : []),
      para(`Ökölszabály Zsombeytől: ${bard ? '75/25' : '50/50'} fő tulajdonság és állóképesség${bard ? '' : ', 10 millió arany/pont fölött 60/40'}. Az elosztás a sebzésedet és az életerődet együtt növeli a legolcsóbban.`, 'dim'));
    return undefined;
  }

  /** Az albumod a szinteden reálisan elérhetőhöz képest. */
  function albumNote(count) {
    const [, from, to] = albumExpected() ?? [0, 0, 0];
    const mine = (count / ALBUM_TOTAL) * 100;
    const range = from === to ? `${from}%` : `${from}–${to}%`;
    return mine >= from ? `A szinteden kb. ${range} a szokásos, te jól állsz.` : `A szinteden kb. ${range} érhető el, tehát kb. ${Math.ceil(((from - mine) / 100) * ALBUM_TOTAL)} tárggyal vagy lemaradva.`;
  }

  function renderGuide(put, dungeonList) {
    const nodes = [];
    const lvl = me.level;
    if (lvl < 100) {
      const at = GUIDE.findLastIndex(([from]) => lvl >= from);
      const [now, next] = [GUIDE[Math.max(0, at)], GUIDE[at + 1]];
      nodes.push(el('b', { textContent: `${now[0]}. szinttől: ${now[1]}` }), items(now[2]));
      if (next) nodes.push(el('b', { textContent: `Következik a ${next[0]}. szinten: ${next[1]}` }), items(next[2]));
      nodes.push(para('A 25. szintig a learningsf közösségi szerverkezdő terve alapján (2021).', 'dim'));
    } else {
      const list = [];
      const count = albumCount();
      if (count) list.push(`Album: ${count} / ${ALBUM_TOTAL} (${share(count / ALBUM_TOTAL)}), ennyi XP-bónuszt ad. ${albumNote(count)}`);
      const open = dungeonList.filter((d) => d.boss && d.chance !== null);
      const sure = open.filter((d) => d.chance >= 0.5);
      if (open.length && dungeonStop()) list.push(`Kazamatastop: a ${STOP.to}. szintig tedd félre a kazamatákat, ha hosszú távra játszol.`);
      else if (open.length) {
        list.push(sure.length ? `Kazamaták, ahol most nyerő vagy: ${sure.slice(0, 4).map((d) => `${d.name} (${pct(d.chance)})`).join(', ')}. Ezeket vidd előre először.`
          : `Mind a ${open.length} nyitott kazamatád 50% alatt van. A legközelebbi: ${open[0].name}, ${open[0].boss[0]} (${pct(open[0].chance)}).`);
        const gain = open.filter((d) => d.chance >= 0.05).reduce((sum, d) => sum + xpNext(d.boss[2]) / 5, 0) / pace().need;
        if (gain > 0) list.push(`Ha a legalább 5%-os ellenfeleidet legyőzöd, az összesen kb. ${share(gain)} szint, gomba nélkül.`);
      }
      const lag = upgradePlan().find((r) => r.gain >= 0.05);
      list.push(lag ? `Leggyengébb pontod a felszerelésben: ${lag.name.toLowerCase()} (minőség ${lag.q} / ${me.maxQ}).` : 'A felszerelésedben nincs nagy lemaradás, vagy még nem láttam a boltokat.');
      nodes.push(items(list), para('Ezeket még nem számolom: hidra, a kovács fejlesztései, valamint a legendás kazamata és a pokollift. Ezekhez ezért nem is adok tippet.', 'dim'));
    }
    put('guide', ...nodes);
  }

  function renderUpgrade(put) {
    const rows = upgradePlan().filter((r) => r.empty || r.gain >= 0.05 || r.offer);
    put('upgrade', rows.length ? tableOf(['Hely', 'Minőség', 'Csere haszna', 'Most kapható'], rows.map((r) => {
      const [text, cls] = r.offer ? verdict(r.offer) : ['nincs jobb', 'dim'];
      return el('tr', { title: `${r.empty ? 'Most üres.' : `Most: ${itemText(r.old)}.`}${r.ideal && r.gain >= 0.05 ? ` Ilyet keress: ${itemText(r.ideal)}.` : ''}` }, el('td', { textContent: r.name }),
        el('td', { textContent: `${r.empty ? '–' : r.q || '?'} / ${me.maxQ ?? '?'}` }),
        el('td', { className: r.empty ? 'bad' : r.gain >= 0.15 ? 'good' : r.gain >= 0.05 ? 'mid' : 'dim', textContent: r.empty ? 'üres' : r.gain === null ? '?' : r.gain >= 0.05 ? gainText(r.gain) : 'kevés' }),
        el('td', { className: cls, textContent: r.offer ? `${r.offer.where}: ${gainText(r.offer.gain)}, ${text.toLowerCase()}` : text }));
    })) : para(me.maxQ ? 'Minden tárgyad közel van a bolti legjobbhoz.' : 'Nyisd meg a fegyverboltot a játékban, onnan tudom a legmagasabb elérhető minőséget.'),
    para('Becslés: a mostani tárgyadat számolom át a bolti legmagasabb minőségre. Vidd az egeret egy sorra a részletekhez.', 'dim'));
  }

  function renderGear(put) {
    const rows = gearAdvice().filter((r) => r.gain >= 0.02).slice(0, 5);
    put('gear', rows.length ? tableOf(['Hely', 'Hol van', 'Javulás', 'Ár', 'Mit tegyél'], rows.map((r) => {
      const [text, cls] = verdict(r);
      return el('tr', { title: `Új: ${itemText(r.item)}. ${r.empty ? 'Most üres ez a hely.' : `Most: ${itemText(r.old)}.`}` },
        el('td', { textContent: r.slot === 9 && myFighter.cls === ASSASSIN ? 'Második fegyver' : SLOT_NAMES[r.slot] }), el('td', { textContent: r.where }), el('td', { textContent: gainText(r.gain) }),
        el('td', { textContent: r.where === 'Hátizsák' ? '–' : [r.gold && `${r.gold.toLocaleString('hu')} arany`, r.mush && `${r.mush} gomba`].filter(Boolean).join(' + ') || 'ingyen' }), el('td', { className: cls, textContent: text }));
    })) : para(me.shopW || me.shopM || me.bag ? 'Most nincs jobb tárgy. Éjfélkor ingyen új kínálat jön.' : 'Nyisd meg a fegyverboltot és a varázsboltot a játékban.'),
    para('A javulás becslés: várható sebzés × életerő, azonos szintű ellenféllel. Vidd az egeret egy sorra a tárgy adataihoz. Az üres foglalat értékét nem tartalmazza.', 'dim'));
  }

  function renderFort(put) {
    const f = fortressAdvice();
    const nodes = [];
    if (!f) nodes.push(para('Nyisd meg az erődödet a játékban, hogy lássam, mi épült már meg.'));
    else {
      if (f.busy) nodes.push(para(f.busy.left ? `Épül: ${f.busy.name}, még ${mins(f.busy.left)}.` : `${f.busy.name} elkészült, kattints rá az erődben.`, 'good'));
      if (f.next.length) nodes.push(tableOf(['Ebben a sorrendben', 'Szint', 'Ár (fa / kő)', 'Állapot'], f.next.map((n) => el('tr', {},
        el('td', { textContent: n.name }), el('td', { textContent: `${n.from} → ${n.from + 1}` }),
        el('td', { textContent: n.cost ? `${n.cost.wood} / ${n.cost.stone}` : '–' }),
        el('td', { className: n.cost ? (n.lack.length ? 'mid' : 'good') : '', textContent: n.cost ? (n.lack.length ? `hiányzik ${n.lack.join(', ')}` : 'megépítheted') : '–' })))));
      if (f.mine > 1 && me.level < 70) nodes.push(para('A drágakőbányádat a 70. szintig ne fejleszd tovább: drágább és lassabb lesz a bányászat.', 'warn'));
    }
    nodes.push(tips([
      'Drágakőbánya: maradjon 1. szinten legalább a 70. szintig. Így olcsó és gyors, és szintlépéskor könnyen cseréled a köveket. Folyamatosan bányássz.',
      'Védművek (fal), íjászok céhe, mágusok tornya: ne építsd. Ha megtámadnak, 24 óra védelmet kapsz, és csak a termelőépületekből visznek.',
      'Laktanya 6. szintig: 18 katona. Mindig 1 katonával támadj, ha azzal nyersz.',
      'Fa és kő főleg támadásból és ellentámadásból jön (Posta → Harcok). Ha az ellenfélcsere aranyba kerül, inkább ellentámadj.',
      'Gyűjtsd be gyakran a favágó és a kőfejtő termését. Gombával ne siettess építést.',
    ]), para('Forrás: learningsf (2021) és number13 (2019) közösségi útmutatók. A sorrend nem hivatalos, az árakat a játék küldi.', 'dim'));
    put('fort', ...nodes);
  }

  function buildSetup(target, plan) {
    const save = (change) => {
      Object.assign(plan, planOf(), change);
      store(`${host}:terv:${me.name}`, plan);
    };
    const states = [['plan', 'Meg fogom venni'], ['done', 'Már megvettem'], ['no', 'Nem veszem meg']];
    const beers = el('input', { type: 'number', min: 0, max: 12, value: plan.beers });
    beers.addEventListener('change', () => {
      save({ beers: Math.max(0, Math.min(12, Math.round(num(beers.value)))) });
      render();
    });
    target.replaceChildren(
      el('label', {}, 'Starter Pack', select(states, plan.starter, (v) => save({ starter: v }))),
      el('label', {}, 'Fortress Pack', select(states, plan.fortress, (v) => save({ fortress: v }))),
      el('label', {}, 'VIP', select(Object.entries(VIPS).map(([k, v]) => [k, v.name]), plan.vip, (v) => save({ vip: v }))),
      el('label', {}, 'VIP állapota', select(states.slice(0, 2), plan.vipState, (v) => save({ vipState: v, vipSince: v === 'done' ? Date.now() : 0 }))),
      el('label', {}, 'Napi sör VIP nélkül', beers),
      para('A „Már megvettem” állapotot a vásárlás napján állítsd be, mert onnan számolom a VIP napjait.', 'dim'));
  }

  function renderPlan(put, plan) {
    const p = mushroomPlan(plan);
    // Az első napon még nincs meg a Fortress Pack és a VIP napi gombája.
    const dayOne = Math.max(0, Math.min(p.free, (me.mush ?? 0) + (plan.starter === 'plan' ? PACKS.starter : 0) + (plan.vipState === 'plan' ? p.vip.now : 0)));
    const row = (name, n) => el('tr', {}, el('td', { textContent: name }), el('td', { textContent: n > 0 ? `+${n}` : n }));
    const use = [];
    if (plan.vip !== 'none') use.push('A VIP-státusz alatt ingyen sör és két ingyenes hátas jár. Mindkét hátast vedd ki, mielőtt lejár.');
    if (plan.vip !== 'none' && plan.vipState === 'plan') use.push('A VIP napjai a vásárlás utáni naptól számítanak, az előny viszont azonnal él: éjfél után vedd meg, ne este.');
    use.push('A mai, rád számolt sorrendet a „Gomba” kártya mutatja. Itt azt látod, hogyan alakul a készleted, ha a beállított napi sört iszod.');
    put('plan', tableOf(['Tétel', 'Gomba'], [
      row('Most van', me.mush ?? 0), ...p.income.map(([name, n]) => row(name, n)),
      row('Hátas', -p.mounts), row(`Sör (${HORIZON - Math.min(HORIZON, p.vipDays)} nap VIP nélkül)`, -p.beers),
    ]),
    p.free < 0
      ? para(`Ez ${-p.free} gombával több, mint amennyid lesz. Vedd lejjebb a napi sört.`, 'bad')
      : para(me.level <= 11
        ? `Szabadon elkölthető: ${p.free} gomba. Ebből az első napon legfeljebb ${dayOne} mehet albumtámadásra a 10. szinten, a többi a következő hetekre marad.`
        : `A 28 nap végére marad: ${p.free} gomba.`, 'good'),
    tips(use),
    para('A talált gombákat nem számolom bele. A csomagok tartalmát és árát vásárlás előtt nézd meg a játékban.', 'dim'));
  }

  function renderVip(put, plan) {
    const rows = ['picker', 'premium', 'farmer'].map((key) => {
      const v = vipValue(key, plan.beers);
      return el('tr', {}, el('td', { textContent: VIPS[key].name }), el('td', { textContent: `${VIPS[key].eur} €` }),
        el('td', { textContent: v.mushrooms }), el('td', { textContent: v.beer }),
        el('td', { className: key === 'picker' ? 'good' : '', textContent: v.perEur.toFixed(0) }));
    });
    put('vip', tableOf(['Csomag', 'Ár', 'Gomba', 'Ingyen sör', 'Érték / €'], rows),
      items([
        'Kis kerethez: Mushroom Picker, a szerver első hetére. Euróra vetítve ez adja a legtöbbet.',
        'Ha egész hónapban játszol és belefér kb. 25 €: Mushroom Farmer. Összesen ez adja a legtöbb gombát.',
        'A Premiumot hagyd ki: gombát nem ad, csak boltfrissítést és szerencsekerék-pörgetést.',
      ]),
      para('A sör gombában értendő (1 sör = 1 gomba, a tervedben megadott napi sörrel). Az ár a hivatalos leírásból való, nálad más lehet. A 28 napos Special Pack árát nem ismerem, ezért nincs a táblázatban.', 'dim'));
  }

  const dailyKey = () => `${host}:napi:${me.name}`;
  function dailyState() {
    const today = new Date().toDateString();
    const state = load(dailyKey(), {});
    return state.date === today ? state : { date: today, done: [] };
  }
  function renderDaily(target) {
    const { done } = dailyState();
    swap(target, ...DAILY.map((text, i) => {
      const input = el('input', { type: 'checkbox', checked: done.includes(i) });
      input.addEventListener('change', () => {
        const state = dailyState();
        store(dailyKey(), { ...state, done: input.checked ? [...state.done, i] : state.done.filter((x) => x !== i) });
        render();
      });
      return el('label', { className: `check ${done.includes(i) ? 'dim' : ''}` }, input, text);
    }));
  }

  window.__sfAlbum = { posByItem, parseEquipment, winChance, buildFighter, bossFighter, DUNGEONS, mushroomPlan, vipValue, itemAttrs, gearAdvice, upgradePlan, fortressAdvice, parseRoster, statCost, xpNext, petFighter, petBoss, unitFighter, gauntlet, SOULS, expPlay, expStart, expStep, EXP_CHAINS, TOWER, SHADOW, TWISTER };
  if (document.body) build();
  else document.addEventListener('DOMContentLoaded', build, { once: true });
})();
