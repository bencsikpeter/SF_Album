
  // ---------- Külön ablak a második monitorra ----------
  const HELPER_CSS = `
    * { box-sizing: border-box; }
    body { margin: 0; padding: 16px; font: 15px/1.5 system-ui, sans-serif; color: #f3ead7; background: #19120b; }
    h1 { font-size: 20px; margin: 0; } h2 { font-size: 16px; margin: 0 0 8px; color: #e8bf72; }
    #top { display: flex; flex-wrap: wrap; gap: 4px 18px; align-items: baseline; margin-bottom: 14px; }
    #grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(400px, 100%), 1fr)); gap: 14px; align-items: start; }
    section { background: #261b10; border: 1px solid #5d4524; border-radius: 8px; padding: 12px 14px; min-width: 0; overflow-x: auto; }
    section.wide { grid-column: 1 / -1; }
    summary { cursor: pointer; color: #e8bf72; margin: 8px 0; }
    ul { margin: 0; padding-left: 20px; } li { margin: 4px 0; } p { margin: 6px 0; }
    tr.text td { text-align: left; vertical-align: top; }
    .todo { list-style: none; padding: 0; } .todo li { padding: 6px 10px; border-left: 4px solid #6d5733; background: #2f2214; }
    .todo .now { border-color: #8fe06a; } .todo .soon { border-color: #ffc65c; }
    .tag { font-weight: 700; margin-right: 6px; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: 4px 8px; text-align: right; border-top: 1px solid #46341d; } th { border: 0; color: #c8b48f; font-weight: 600; }
    th:first-child, td:first-child { text-align: left; } td.name { cursor: copy; }
    select, input { font: inherit; color: inherit; background: #553d20; border: 1px solid #a57c3b; border-radius: 4px; padding: 2px 6px; max-width: 100%; }
    button { font: inherit; color: inherit; background: #6d4d22; border: 1px solid #a57c3b; border-radius: 4px; padding: 4px 12px; cursor: pointer; }
    button:disabled { opacity: .5; cursor: default; } a { color: #e8bf72; } .bar { display: flex; flex-wrap: wrap; gap: 8px; }
    label { display: flex; justify-content: space-between; gap: 10px; margin: 6px 0; align-items: center; }
    label.check { justify-content: flex-start; margin: 3px 0; }
    .new, .good { color: #8fe06a; } .new { font-weight: 700; } .mid, .warn { color: #ffc65c; } .bad { color: #ff8d7a; } .dim { color: #b7a585; font-size: 13px; }
  `;
  let helper = null; // { win, parts, planFor }

  function openHelper() {
    const win = window.open('', 'sfSeged', 'popup,width=960,height=900');
    if (!win) {
      info.replaceChildren(el('div', { className: 'warn', textContent: 'A Firefox letiltotta az ablakot. Engedélyezd a felugró ablakokat az sfgame.net oldalon.' }));
      return;
    }
    inDoc(win.document, () => buildHelper(win));
    win.focus();
    render();
  }

  function buildHelper(win) {
    const part = (heading, wide) => {
      const content = el('div');
      return { section: el('section', { className: wide ? 'wide' : '' }, el('h2', { textContent: heading }), content), content };
    };
    const parts = {
      todo: part('Most ezt csináld', true), exped: part('Expedíció: melyiket válaszd?', true), start: part('Kezdési sorrend lépésről lépésre', true), event: part('Események: mit üss most, és mit tartogass?', true), spend: part('Mire költsd a gombádat?', true), stat: part('Mire költsd az aranyadat?', true), roster: part('Legjobb albumcélpontok a szerverlistából', true), upgrade: part('Melyik tárgyad maradt le a legjobban?', true), gear: part('Mi van most a boltban és a hátizsákodban?', true), pets: part('Állatok kazamatája', true), hell: part('Alvilág: kit csalj be?', true), team: part('Torony, árnyékvilág, Forgószél', true), dungeon: part('Kazamaták'), target: part('Kit támadj az albumért'),
      setup: part('Mit veszel meg?'), plan: part('Gombaterv 28 napra'),
      vip: part('Melyik VIP éri meg?'), daily: part('Napi rutin'), fort: part('Erőd: mit építs?'), guide: part('Hol tartasz?'), cls: part('Melyik kasztot válaszd új szerveren?'),
    };
    const doc = win.document;
    doc.title = 'SF segéd';
    doc.documentElement.lang = 'hu';
    doc.head.replaceChildren(doc.createElement('title'), el('style', { textContent: HELPER_CSS }));
    doc.title = 'SF segéd';
    parts.top = { content: el('div', { id: 'top' }) };
    doc.body.replaceChildren(parts.top.content, el('div', { id: 'grid' }, ...Object.values(parts).filter((p) => p.section).map((p) => p.section)));
    helper = { win, parts, planFor: null };
  }
  window.addEventListener('pagehide', () => {
    if (helper && !helper.win.closed) helper.parts.top.content.replaceChildren(el('b', { className: 'warn', textContent: 'A játék oldala bezárult vagy újratöltött. Nyisd meg újra ezt az ablakot a játékban a „Segéd ablak” gombbal.' }));
  });
  // A visszaszámlálások frissítése
  setInterval(() => {
    if (helper && !helper.win.closed && me) scheduleRender();
  }, 15000);

  const items = (texts) => el('ul', {}, ...texts.map((t) => el('li', { textContent: t })));
  const para = (textContent, className = '') => el('p', { textContent, className });

  function renderHelper(all) {
    if (!helper) return;
    if (helper.win.closed) {
      helper = null;
      return;
    }
    inDoc(helper.win.document, () => fillHelper(all));
  }

  function fillHelper(all) {
    const { parts } = helper;
    // Ami nem változott, azt nem cseréljük le: így nyitva marad a lenyitott rész, és megmarad a kijelölés.
    const put = (key, ...nodes) => {
      const { content } = parts[key];
      const html = nodes.map((n) => n.outerHTML).join('');
      if (content.sfHtml === html) return;
      content.sfHtml = html;
      content.replaceChildren(...nodes);
    };
    // Egy hibás rész ne vigye magával a többit.
    const safe = (key, fn) => {
      try {
        fn();
      } catch (e) {
        console.warn('[SF Album] hibás rész:', key, e);
        parts[key].content.sfHtml = null;
        parts[key].content.replaceChildren(para(`Hiba ebben a részben, írd meg nekem: ${e.message}`, 'bad'));
      }
    };
    if (!me) {
      put('top', el('h1', { textContent: 'Várok a bejelentkezésre a játékban…' }));
      return;
    }
    const plan = planOf();
    const dungeonList = dungeons();

    put('top', el('h1', { textContent: me.name }),
      ...[`${me.level}. szint${myFighter ? ` ${CLASSES[myFighter.cls].name.toLowerCase()}` : ''}`,
        me.mush === undefined ? null : `${me.mush} gomba`, me.gold === undefined ? null : `${me.gold.toLocaleString('hu')} arany`,
        me.thirst === undefined ? null : `${me.thirst} kalandvágy`, me.beerMax ? `${me.beers}/${me.beerMax} sör` : null,
        `${owned.size} albumtárgy`, `SF Album ${VERSION}`].filter(Boolean).map((t) => el('span', { textContent: t })));

    const label = { now: 'Most', soon: 'Hamarosan', tip: 'Tipp' };
    safe('todo', () => {
    const tasks = todo(all, dungeonList, plan);
    put('todo', tasks.length ? el('ul', { className: 'todo' }, ...tasks.map(([kind, text]) =>
      el('li', { className: kind }, el('span', { className: 'tag', textContent: label[kind] }), text)))
      : para('Kattints körbe a játékban (karakter, fogadó, aréna, kazamata), hogy lássam az adataidat.'));
    });

    safe('exped', () => renderExpedition(put));
    safe('start', () => renderStart(put));
    safe('event', () => renderEvents(put, dungeonList, plan));
    safe('spend', () => renderSpending(put, dungeonList, plan));
    safe('stat', () => renderGold(put, dungeonList));
    safe('roster', () => renderRoster(parts.roster.content));
    safe('upgrade', () => renderUpgrade(put));
    safe('gear', () => renderGear(put, dungeonList));
    safe('fort', () => renderFort(put));
    safe('pets', () => renderPets(put));
    safe('hell', () => renderHell(put));
    safe('team', () => renderTeam(put));

    put('dungeon', dungeonList.length ? tableOf(['Kazamata', 'Következő ellenfél', 'Szint', 'Esély'], dungeonList.map((d) =>
      el('tr', {}, el('td', { textContent: `${d.name} ${d.floor}/10` }), el('td', { textContent: d.boss ? `${d.boss[0]} (${CLASSES[d.boss[1]].name.toLowerCase()})` : 'Saját tükörképed' }),
        el('td', { textContent: d.boss?.[2] ?? '–' }), el('td', { className: tone(d.chance), textContent: d.boss ? pct(d.chance) : '–' }))))
      : para('Még nincs nyitott kazamatád, vagy még nem láttam az adatait. Nyisd meg a kazamatákat a játékban.'),
    para('Szimulált harcokból számolt becslés, néhány százalékot tévedhet. A torony és az árnyékvilág külön részben van.', 'dim'));

    const rows = targetRows(all, 15);
    const foes = arenaFoes();
    put('target', ...(foes.length ? [tableOf(['Aréna most', ...HEADS.slice(1)], rowsOf(foes))] : []), ...(myFighter ? [] : [para(whyNoChance(), 'warn')]), rows.length ? tableOf(HEADS, rows) : para('Nincs a szűrőnek megfelelő célpont. Nézz meg játékosokat a Dicsőségcsarnokban.'),
      para('Névre kattintva kimásolod, aztán a Dicsőségcsarnok keresőjébe beillesztheted. A „Hely” a ranglistás helyezés a megnézéskor. A szűrőt a játékban lévő panelen állíthatod.', 'dim'));

    if (helper.planFor !== meKey()) {
      helper.planFor = meKey();
      buildSetup(parts.setup.content, plan);
    }
    renderPlan(put, plan);
    renderVip(put, plan);
    put('cls', items(CLASS_ADVICE), para('Saját szimuláció alapján, nem hivatalos rangsor. Az élmezőnyön belül pár százalék a különbség.', 'dim'));

    renderDaily(parts.daily.content);
    safe('guide', () => renderGuide(put, dungeonList));
  }

  function renderSpending(put, dungeonList, plan) {
    if (!me.raw.save || me.mush === undefined) {
      put('spend', para('Lépj be újra a játékba, hogy lássam a gombádat és a szintedet.'));
      return;
    }
    const s = spending(dungeonList, plan);
    const today = [s.wantMount && me.mush >= MOUNT_COST && `hátas (${MOUNT_COST})`, !s.vip && s.beers > 0 && `${s.beers} sör (${s.beers})`, s.rerolls > 0 && `legfeljebb ${s.rerolls} boltfrissítés (${s.rerolls})`].filter(Boolean);
    const sum = (s.wantMount && me.mush >= MOUNT_COST ? MOUNT_COST : 0) + (s.vip ? 0 : s.beers) + s.rerolls;
    const known = [`${s.p.lvl}. szint`, `album ${share(s.p.book)}`, me.guildXp === undefined ? 'klánbónusz ismeretlen (nyisd meg a klánodat)' : `klánbónusz +${me.guildXp}%`, `hátas ×${String(s.p.mount).replace('.', ',')}`];
    put('spend',
      para(today.length ? `Ma ennyit költs, összesen ${sum} gombát (${me.mush} van): ${today.join(', ')}.` : `Ma ne költs gombát. Most ${me.mush} van.`, 'good'),
      tableOf(['Mire', '1 gomba hozama', 'Neked most'], s.rows.map((r) => el('tr', {}, el('td', { textContent: r.name }),
        el('td', { textContent: r.value === null ? '–' : `${share(r.value)} szint` }), el('td', { className: r.cls, textContent: r.text })))),
      para('Mennyi a következő szint?'),
      tableOf(['Napi sör', 'Idő', 'Gomba összesen'], levelCost(s.p, s.vip).map((c) => el('tr', {}, el('td', { textContent: c.beers ? `${c.beers} sör` : 'csak az ingyen 100 kalandvágy' }),
        el('td', { textContent: c.days < 1 ? '1 napon belül' : `kb. ${c.days < 10 ? c.days.toFixed(1).replace('.', ',') : Math.round(c.days)} nap` }), el('td', { textContent: c.mush })))),
      para(`Ebből számoltam: ${known.join(', ')}. Az XP-képletek közösségi mérések, csak az expedíciót nézik. A boltfrissítések száma az én ökölszabályom.`, 'dim'));
  }

  function renderGold(put, dungeonList) {
    const g = goldPlan(dungeonList);
    if (!g) {
      put('stat', para('Nyisd meg a karakterlapodat, hogy lássam az aranyadat és a tulajdonságaidat.'));
      return;
    }
    const buys = g.rows.filter((r) => r.points > 0);
    put('stat',
      ...(g.item ? [para(`Először vedd meg: ${SLOT_NAMES[g.item.slot].toLowerCase()} (${g.item.where.toLowerCase()}, ${g.item.gold.toLocaleString('hu')} arany, +${Math.round(g.item.gain * 100)}%). Aranyanként ez többet ad, mint a tulajdonságok.`, 'good')] : []),
      para(buys.length ? `${g.item ? 'A maradékból' : `A ${me.gold.toLocaleString('hu')} aranyadból`}: ${buys.map((r) => `+${r.points} ${r.name.toLowerCase()}`).join(', ')}.` : 'Tulajdonságra most nincs elég aranyad.', buys.length ? 'good' : ''),
      tableOf(['Tulajdonság', 'Következő pont ára', 'Vegyél'], g.rows.map((r) => el('tr', {}, el('td', { textContent: r.name }), el('td', { textContent: `${Math.round(r.price).toLocaleString('hu')} arany` }),
        el('td', { className: r.points ? 'good' : 'dim', textContent: r.points ? `+${r.points}` : 'most ne' })))),
      para(`Együtt kb. +${share(g.gain)} harci erő.${g.target ? ` ${g.target.boss[0]} ellen: ${pct(g.before)} → ${pct(g.after)}.` : ''}`),
      para(`Ökölszabály Zsombeytől: ${CLASSES[myFighter.cls].name === 'Bárd' ? '75/25' : '50/50'} fő tulajdonság és állóképesség${CLASSES[myFighter.cls].name === 'Bárd' ? '' : ', 10 millió arany/pont fölött 60/40'}. Ha hosszú távra építesz, ez a biztosabb.`, 'dim'),
      para('Az elosztás a sebzésedet és az életerődet együtt növeli a lehető legolcsóbban. Ha az ár nem egyezik a játékkal, szólj.', 'dim'));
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
    if (!me.raw.equip || !myFighter) {
      put('upgrade', para('Nyisd meg a karakterlapodat a játékban, hogy lássam a felszerelésedet.'));
      return;
    }
    const nodes = [];
    if (!me.maxQ) nodes.push(para('Nyisd meg a fegyverboltot a játékban, mert onnan tudom, mi most a legmagasabb elérhető tárgyminőség.', 'warn'));
    const rows = upgradePlan();
    const top = rows.find((r) => r.gain >= 0.05);
    if (me.maxQ) {
      const empties = rows.filter((r) => r.empty).map((r) => r.name.toLowerCase());
      nodes.push(para(`A boltban most legfeljebb ${me.maxQ} minőségű tárgy jöhet.${empties.length ? ` Üres helyed van: ${empties.join(', ')}. Ide bármilyen neked való tárgy jó.` : ''}${top ? ` A legtöbbet most ez érné: ${top.name.toLowerCase()} (kb. +${Math.round(top.gain * 100)}% harci erő).` : ''}`, 'good'));
    }
    nodes.push(tableOf(['Hely', 'Minőség', 'Csere haszna', 'Ilyet keress', 'Most kapható'], rows.map((r) => {
      const grade = r.empty ? ['üres', 'bad'] : r.gain === null ? ['?', ''] : r.gain >= 0.15 ? [`kb. +${Math.round(r.gain * 100)}%`, 'good']
        : r.gain >= 0.05 ? [`kb. +${Math.round(r.gain * 100)}%`, 'mid'] : ['kevés', 'dim'];
      const [text, cls] = r.offer ? verdict(r.offer) : ['nincs jobb', 'dim'];
      return el('tr', {},
        el('td', { textContent: r.name }),
        el('td', { textContent: `${r.empty ? '–' : r.q || '?'} / ${me.maxQ ?? '?'}` }),
        el('td', { className: grade[1], textContent: grade[0] }),
        el('td', { textContent: r.ideal && r.gain >= 0.05 ? `kb. ${itemText(r.ideal)}` : '–', title: r.empty ? '' : `Most: ${itemText(r.old)}` }),
        el('td', { className: cls, textContent: r.offer ? `${r.offer.where}: +${Math.round(r.offer.gain * 100)}%, ${text.toLowerCase()}` : text }));
    })), para('Becslés: a mostani tárgyadat számolom át a bolti legmagasabb minőségre, neked hasznos tulajdonsággal. A boltban ennél gyengébb és jobb is jöhet, ezért vásárlás előtt mindig az utolsó oszlopot nézd. A drágakövet a mostanival számolom.', 'dim'));
    put('upgrade', ...nodes);
  }

  let gearChance = { key: '', text: '' };
  function renderGear(put, dungeonList) {
    const all = gearAdvice();
    const rows = all.filter((r) => r.gain >= 0.02).slice(0, 8);
    const nodes = [];
    if (!me.raw.equip) nodes.push(para('Nyisd meg a karakterlapodat a játékban, hogy lássam a felszerelésedet.'));
    else if (!me.shopW && !me.shopM && !me.bag) nodes.push(para('Nyisd meg a fegyverboltot és a varázsboltot a játékban, aztán itt látod az összehasonlítást.'));
    else if (!rows.length) nodes.push(para('Most nincs a boltokban és a hátizsákodban jobb tárgy. Ne frissíts gombáért, éjfélkor ingyen új kínálat jön.'));
    else {
      nodes.push(tableOf(['Hely', 'Hol van', 'Új tárgy', 'Harci erő', 'Ár', 'Mit tegyél'], rows.map((r) => {
        const [text, cls] = verdict(r);
        return el('tr', {},
          el('td', { textContent: r.slot === 9 && myFighter.cls === ASSASSIN ? 'Második fegyver' : SLOT_NAMES[r.slot] }),
          el('td', { textContent: r.where }),
          el('td', { textContent: itemText(r.item), title: r.empty ? 'Most üres ez a hely' : `Most: ${itemText(r.old)}` }),
          el('td', { textContent: `+${Math.round(r.gain * 100)}%` }),
          el('td', { textContent: r.where === 'Hátizsák' ? 'megvan' : [r.gold && `${r.gold} arany`, r.mush && `${r.mush} gomba`].filter(Boolean).join(' + ') || 'ingyen' }),
          el('td', { className: cls, textContent: text }));
      })));
      // A legjobb ajánlott csere hatása a következő kazamataellenfélre
      const best = rows.find((r) => verdict(r)[1] === 'good');
      const target = dungeonList.find((d) => d.enemy);
      if (best && target) {
        const key = [mySig, target.id, target.floor, best.item.join('/')].join('|');
        if (gearChance.key !== key) {
          const [a, b] = [winChance(myFighter, target.enemy, 2000), winChance(withItem(best.slot, best.item), target.enemy, 2000)];
          gearChance = { key, text: `Az első „${verdict(best)[0]}” cserével az esélyed ${target.boss[0]} ellen: ${pct(a)} → ${pct(b)}.` };
        }
        nodes.push(para(gearChance.text, 'good'));
      }
    }
    nodes.push(el('details', {}, el('summary', { textContent: 'Mi az a tárgyminőség, és mikor költs gombát tárgyra?' }), items([
      'A minőség (csillagos szám a tárgyon) lényegében a tárgy szintje: nagyobb szám, nagyobb statok. A boltban a csillag melletti szám mutatja, mi a mostani legjobb elérhető.',
      'A nagyobb minőség nem mindig jobb neked: rossz tulajdonsággal keveset ér. Ezért a „Harci erő” oszlopot nézd.',
      'Sorrend: fegyver, aztán az üres helyek, aztán ami a legjobban le van maradva.',
      'Éjfélkor ingyen frissül a kínálat, gombáért 1 gomba egy frissítés. Hogy neked ma megéri-e, azt a „Mire költsd a gombádat?” rész írja ki.',
      '25. szinttől a foglalatos tárgyat részesítsd előnyben, mert drágakő kerülhet bele. Az üres foglalat értékét a százalék nem tartalmazza.',
    ])), para('A százalék becslés: várható sebzés × életerő, azonos szintű ellenféllel számolva. A gombás határ a készletedből és a szintlépésed tempójából jön ki.', 'dim'));
    put('gear', ...nodes);
  }

  function renderFort(put) {
    if (me.level < 25) {
      put('fort', para('Az erőd a 25. szinten nyílik. Előtte nincs vele dolgod.'));
      return;
    }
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
    nodes.push(items([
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
    use.push('A mai, rád számolt sorrendet a „Mire költsd a gombádat?” rész mutatja. Itt azt látod, hogyan alakul a készleted, ha a beállított napi sört iszod.');
    put('plan', tableOf(['Tétel', 'Gomba'], [
      row('Most van', me.mush ?? 0), ...p.income.map(([name, n]) => row(name, n)),
      row('Hátas', -p.mounts), row(`Sör (${HORIZON - Math.min(HORIZON, p.vipDays)} nap VIP nélkül)`, -p.beers),
    ]),
    p.free < 0
      ? para(`Ez ${-p.free} gombával több, mint amennyid lesz. Vedd lejjebb a napi sört.`, 'bad')
      : para(me.level <= 11
        ? `Szabadon elkölthető: ${p.free} gomba. Ebből az első napon legfeljebb ${dayOne} mehet albumtámadásra a 10. szinten, a többi a következő hetekre marad.`
        : `A 28 nap végére marad: ${p.free} gomba.`, 'good'),
    items(use),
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

  function renderDaily(target) {
    const today = new Date().toDateString();
    const key = `${host}:napi:${me.name}`;
    let state = load(key, {});
    if (state.date !== today) state = { date: today, done: [] };
    target.replaceChildren(...DAILY.map((text, i) => {
      const input = el('input', { type: 'checkbox', checked: state.done.includes(i) });
      input.addEventListener('change', () => {
        state.done = input.checked ? [...state.done, i] : state.done.filter((x) => x !== i);
        store(key, state);
      });
      return el('label', { className: 'check' }, input, text);
    }));
  }

  window.__sfAlbum = { posByItem, parseEquipment, winChance, buildFighter, bossFighter, DUNGEONS, mushroomPlan, vipValue, itemAttrs, gearAdvice, upgradePlan, fortressAdvice, parseRoster, statCost, xpNext, petFighter, petBoss, unitFighter, gauntlet, SOULS, expPlay, expStart, expStep, EXP_CHAINS, TOWER, SHADOW, TWISTER };
  if (document.body) build();
  else document.addEventListener('DOMContentLoaded', build, { once: true });
})();
