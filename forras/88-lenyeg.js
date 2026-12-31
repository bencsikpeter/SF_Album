
  // ---------- A lényeg egy sorban ----------
  // A Részletek ablak kártyái csukva csak ezt mutatják: [szöveg, szín]. A null azt jelenti: a te szinteden nem számít, a kártya el sem készül.
  const tips = (texts) => el('details', { className: 'tips' }, el('summary', { textContent: 'Tudnivalók' }), items(texts));
  const ASK = (what) => [`Nyisd meg: ${what}`, 'dim'];
  const gainText = (v) => `+${Math.round(v * 100)}%`;

  const GIST = {
    exped() {
      const rows = freshAdvice();
      if (rows) return [`Válaszd: ${rows[0].pos}. ${thingName(rows[0].id)}`, 'good'];
      if (expRunning()) return ['Számolok…', 'dim'];
      const [offer] = rankOffers();
      return offer ? [`Indítsd: ${offer.pos}. ${targetName(offer.target)}`, 'good'] : ASK('fogadó');
    },
    event() {
      const names = activeEvents().map((bit) => EVENT_INFO[bit][0]);
      return names.length ? [names.join(', '), 'good'] : ['Nincs esemény', 'dim'];
    },
    spend(o) {
      if (!me.raw.save || me.mush === undefined) return ASK('karakterlap');
      const list = spendToday(spending(o.dungeonList, o.plan)).map(([name]) => name);
      return list.length ? [`Ma: ${list.join(', ')}`, 'good'] : ['Ma ne költs gombát', 'dim'];
    },
    stat(o) {
      const g = goldPlan(o.dungeonList);
      if (!g) return ASK('karakterlap');
      const buys = g.rows.filter((r) => r.points > 0).map((r) => `+${r.points} ${r.name.toLowerCase()}`);
      if (g.item) buys.unshift(SLOT_NAMES[g.item.slot].toLowerCase());
      return buys.length ? [`Vegyél: ${buys.join(', ')}`, 'good'] : ['Most nincs elég aranyad', 'dim'];
    },
    gear() {
      if (!me.shopW && !me.shopM && !me.bag) return ASK('boltok');
      const best = gearAdvice().find((r) => verdict(r)[1] === 'good');
      return best ? [`${best.gold ? 'Vedd meg' : 'Vedd fel'}: ${SLOT_NAMES[best.slot].toLowerCase()} (${gainText(best.gain)})`, 'good'] : ['Nincs jobb tárgy', 'dim'];
    },
    upgrade() {
      if (!me.raw.equip) return ASK('karakterlap');
      if (!me.maxQ) return ASK('fegyverbolt');
      const [top] = upgradePlan();
      return top?.empty ? [`Üres hely: ${top.name.toLowerCase()}`, 'bad'] : top?.gain >= 0.05 ? [`${top.name} (${gainText(top.gain)} lehetséges)`, 'mid'] : ['Nincs lemaradásod', 'dim'];
    },
    fort() {
      if (me.level < 25) return null;
      const f = fortressAdvice();
      if (!f) return ASK('erőd');
      if (f.busy) return f.busy.left ? [`Épül, még ${mins(f.busy.left)}`, 'dim'] : ['Elkészült, gyűjtsd be', 'good'];
      const [n] = f.next;
      return n ? [`${n.name} ${n.from + 1}. szint${n.lack.length ? ` (kell még ${n.lack[0]})` : ''}`, n.lack.length ? 'mid' : 'good'] : ['Minden kész', 'dim'];
    },
    target(o) {
      const best = o.all.find((t) => t.chance >= 0.5);
      return best ? [`${best.p.n}: ${best.miss.length} új (${pct(best.chance)})`, 'good'] : ['Nézz meg pár játékost', 'dim'];
    },
    roster() {
      restoreRoster();
      if (rosterMsg[0]) return rosterMsg;
      if (roster?.host !== host) return ['Nincs letöltve', 'dim'];
      const [best] = rosterTargets();
      return best ? [`Nézd meg: ${best.p.n} (${best.miss.length} új)`, 'good'] : ['Nincs új célpont', 'dim'];
    },
    auto: () => (auto.on || auto.pending ? [autoStatus(), 'good'] : ['Kikapcsolva', 'dim']),
    dungeon(o) {
      if (!o.dungeonList.length) return ASK('kazamaták');
      if (dungeonStop()) return [`Tartogasd a ${STOP.to}. szintig`, 'mid'];
      const [d] = o.dungeonList;
      return [`${d.name} (${pct(d.chance)})`, tone(d.chance)];
    },
    team() {
      if (me.level < TEAM_LEVEL && !me.shadow?.some((v) => v >= 0)) return null;
      const fights = teamFights();
      const best = dungeonStop() ? fights.find((f) => f.kind === 'tower' && f.chance >= 0.01) : fights.find((f) => f.chance >= 0.01);
      if (best) return [`${best.name} (${pct(best.chance)})`, tone(best.chance)];
      return !me.shadow ? ASK('árnyékvilág') : dungeonStop() ? [`Tartogasd a ${STOP.to}. szintig`, 'mid'] : ['Most nincs esélyes harc', 'dim'];
    },
    pets() {
      if (me.level < PET_LEVEL) return null;
      const plan = petPlan();
      if (!plan) return ASK('állatok');
      if (!plan.open.length) return ['Minden élőhely kész', 'good'];
      if (petsWait()) return [`Tartogasd a ${PET_WAIT}. szintig`, 'mid'];
      const n = plan.next;
      return n ? [`${n.name}: ${n.best.pos + 1}. állat (${pct(n.chance)})`, tone(n.chance)] : ['Számolok…', 'dim'];
    },
    hell() {
      const uw = underworld();
      if (!uw?.built) return me.level < 125 ? null : uw ? ['Még nincs alvilágod', 'dim'] : ASK('alvilág');
      if (uw.lured >= LURES) return ['Mára kész', 'dim'];
      const [safe] = lurePlan(uw).safe;
      return safe ? [`Csald be: ${safe.p.n} (${pct(safe.chance)})`, 'good'] : ['Nincs biztos célpont', 'mid'];
    },
    daily() {
      const done = dailyState().done.length;
      return [`${done}/${DAILY.length} kész`, done === DAILY.length ? 'good' : 'dim'];
    },
    start() {
      if (me.level > 100) return null;
      const steps = startSteps();
      return steps.length ? [`${steps.filter((s) => s.done).length}/${steps.length} lépés kész`, 'dim'] : null;
    },
    guide() {
      const count = albumCount();
      return me.level < 100 ? [GUIDE.findLast(([from]) => me.level >= from)?.[1] ?? 'Kezdés', 'dim'] : count ? [`Album ${share(count / ALBUM_TOTAL)}`, 'dim'] : ASK('album');
    },
    plan(o) {
      const { free } = mushroomPlan(o.plan);
      return free < 0 ? [`28 nap alatt ${-free} gomba hiányzik`, 'bad'] : [`28 nap múlva marad ${free}`, 'dim'];
    },
    setup: () => ['Csomagok, VIP, napi sör', 'dim'],
    vip: () => ['Kis kerethez: Mushroom Picker', 'dim'],
    cls: () => ['Berserker', 'dim'],
  };

  // [csoport, [[azonosító, cím], …]]; az utolsó csoport alapból csukva van.
  const CARDS = [
    ['Ma', [['exped', 'Expedíció'], ['event', 'Esemény'], ['spend', 'Gomba'], ['stat', 'Arany'], ['gear', 'Bolt és hátizsák'], ['daily', 'Napi rutin'], ['start', 'Szerverkezdés']]],
    ['Album', [['target', 'Kit támadj'], ['roster', 'Szerverlista'], ['auto', 'Automata támadás (teszt)']]],
    ['Harcok', [['dungeon', 'Kazamaták'], ['team', 'Torony, árnyék, Forgószél'], ['pets', 'Állatok'], ['hell', 'Alvilág']]],
    ['Fejlesztés', [['upgrade', 'Leggyengébb tárgyad'], ['fort', 'Erőd']]],
    ['Ritkán kell', [['guide', 'Hol tartasz'], ['plan', 'Gombaterv'], ['setup', 'Csomagok'], ['vip', 'VIP'], ['cls', 'Kaszt új szerverre']]],
  ];
