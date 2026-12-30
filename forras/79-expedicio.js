  // ---------- Expedíció ----------
  // Hősiesség, láncok, korlátok és feladatjutalmak: hivatalos súgó (Expeditions – Encounters / Tasks).
  // steps: [azonosító, név, hősiesség]; stays: az utolsó lépés utána is megmarad; each: jutalom minden célnál; done/fail: teljesítés, kudarc
  const EXP_CHAINS = {
    1: { name: 'Vécépapír', steps: [[11, 'Vécépapír', 0]], limit: 3, need: 3, done: 20, fail: -5, taskOnly: true },
    2: { name: 'Sárkány', steps: [[21, 'Csali', -2], [22, 'Sárkány', 10]], limit: 2, each: 5, bounty: 1002 },
    3: { name: 'Kialudt tábortűz', steps: [[31, 'Tábortűz', 3], [32, 'Főnix', 5], [33, 'Kiégett tábortűz', 0]], limit: 1, stays: true, each: 4, bounty: 1003 },
    4: { name: 'Unikornis', steps: [[41, 'Szarv', 1], [42, 'Szamár', 3], [43, 'Szivárvány', 5], [44, 'Unikornis', 7]], limit: 1, each: 10, bounty: 1004 },
    6: { name: 'Malac', steps: [[51, 'Csirkecomb', 3], [61, 'Szopós malac', 5]], limit: 99, each: 3 },
    7: { name: 'Dobogó', steps: [[71, 'Kis akadály', -1], [72, 'Nagy akadály', -2], [73, 'Dobogó', 15]], limit: 2, each: 10, bounty: 1007 },
    8: { name: 'Pár (ruhák)', steps: [[81, 'Zokni', 0], [82, 'Ruhakupac', 0], [83, 'Pár', 12]], limit: 1, need: 1, done: 5, fail: -5, bounty: 1008 },
    9: { name: 'Kard', steps: [[91, 'Kard a kőben', 5], [92, 'Elgörbült kard', 2], [93, 'Törött kard', -5]], limit: 1, stays: true, each: 8, bounty: 1009 },
    10: { name: 'Boszorkányfőzet', steps: [[101, 'Üst', 2], [102, 'Boszorkány', -5], [103, 'Boszorkányfőzet', 15]], limit: 1, need: 1, done: 5, fail: -5, bounty: 1010 },
    11: { name: 'Szennyezett forrás', steps: [[111, 'Tündérforrás', 8], [112, 'Szennyezett forrás', -4]], limit: 1, stays: true, each: 8, bounty: 1011 },
    12: { name: 'Klaus', steps: [[121, 'Kéz', -5], [122, 'Láb', -5], [123, 'Test', -5], [124, 'Klaus', 35]], limit: 1, need: 1, done: 10, fail: -5, bounty: 1012 },
  };
  const EXP_KEY = 131;
  const EXP_CHEST = 132;
  // Zsiszkord ranglistái (SF Coaching, 2026. március–április). Ami nincs rajta, azt nem ismerem.
  const EXP_TIER = {
    xp: { 2: 'S', 7: 'S', 4: 'A', 6: 'A', 12: 'A', 11: 'B', 1: 'C', 8: 'D', 10: 'D', 9: 'D', 3: 'D' },
    gold: { 1: 'S', 8: 'S', 10: 'S', 2: 'A', 4: 'B', 12: 'B', 7: 'B', 11: 'C', 9: 'C', 3: 'C', 6: 'D' },
  };
  const EXP_GOLD_LEVEL = 490;
  const expMode = () => (me.level >= EXP_GOLD_LEVEL ? 'gold' : 'xp');
  const chainOf = (id) => (id === 51 || id === 61 ? 6 : id > 10 && id < 1000 ? Math.floor(id / 10) : 0);
  const targetName = (id) => EXP_CHAINS[chainOf(id)]?.name ?? 'Ismeretlen vagy szezonális feladat';
  function thingName(id) {
    if (id >= 1 && id <= 3) return `Bábu (${id})`;
    if (id === EXP_KEY) return 'Kulcs';
    if (id === EXP_CHEST) return 'Kincsesláda';
    if (id === 1000) return 'Vérdíj: bábu';
    const bounty = Object.values(EXP_CHAINS).find((c) => c.bounty === id);
    if (bounty) return `Vérdíj: ${bounty.name.toLowerCase()}`;
    return EXP_CHAINS[chainOf(id)]?.steps.find(([x]) => x === id)?.[1] ?? `Ismeretlen (${id})`;
  }

  /** Expedíciós válaszok: kínálat, állás, tisztás. A választásodat a játék saját kéréséből olvassuk ki. */
  function readExpedition(data, req, params) {
    let changed = false;
    const list = (key) => (data[key] ? data[key].split('/').map(num) : null);
    const offers = list('expeditions');
    if (offers) {
      me.expOffers = [];
      for (let i = 0; i + 8 <= offers.length; i += 8) {
        if (offers[i] > 0) me.expOffers.push({ target: offers[i], thirst: Math.round(offers[i + 6] / 60), special: offers[i + 7] });
      }
      changed = true;
    }
    if (req === 'ExpeditionStart') me.exp = null;
    const old = me.exp;
    if (old?.roads?.length && (old.stage === 1 || old.stage === 4) && req === 'ExpeditionProceed') {
      const pick = old.roads[num(params.split('/')[0]) - 1];
      if (pick) old.sim = expStep(old.sim, pick[0], pick[1], old.target);
      old.roads = [];
      changed = true;
    }
    const st = list('expeditionstate');
    if (st && st.length > 13) {
      const same = me.exp && me.exp.target === st[3] && st[0] >= me.exp.floor;
      me.exp = { sim: same ? me.exp.sim : expStart(), roads: same ? me.exp.roads : [], target: st[3], floor: st[0], stage: st[2], got: st[7], need: st[8], items: st.slice(9, 13), hero: st[13], until: st[16] || 0 };
      me.exp.sim.hero = st[13];
      changed = true;
    }
    const roads = list('expeditioncrossroad');
    if (roads && me.exp) {
      me.exp.roads = [];
      for (let i = 0; i + 1 < roads.length; i += 2) if (roads[i] > 0) me.exp.roads.push([roads[i], roads[i + 1]]);
      changed = true;
    }
    if (changed && me.exp) syncSim(me.exp);
    return changed;
  }

  const expStart = () => ({ hero: 0, prog: {}, runs: {}, hits: 0, bounty: 0, key: false, chests: 0, limit: 3 });

  /** Amit a képernyő mutat, az erősebb annál, amit a választásaidból követtünk. */
  function syncSim(x) {
    const s = x.sim;
    if (x.items.some((id) => id > 0)) {
      s.bounty = x.items.find((id) => id >= 1000) ?? 0;
      s.key = x.items.includes(EXP_KEY);
    }
    if (x.got <= 10) s.hits = x.got;
    for (const [id] of x.roads) {
      const c = EXP_CHAINS[chainOf(id)];
      const at = c?.steps.findIndex(([y]) => y === id) ?? -1;
      if (at >= 0) s.prog[chainOf(id)] = at;
      if (id === EXP_CHEST) s.key = true;
    }
  }

  /** Mennyi hősiességet ér egy találkozás a feladat jutalmával és a vérdíjjal együtt. */
  function expGain(s, id, shown, target) {
    if (id === EXP_KEY || id === EXP_CHEST || id >= 1000) return 0;
    if (id <= 3) return id + (s.bounty === 1000 ? 10 : 0);
    const n = chainOf(id);
    const c = EXP_CHAINS[n];
    const step = c?.steps.find(([x]) => x === id);
    if (!step) return shown;
    if (id !== c.steps.at(-1)[0]) return step[2];
    return step[2] + (n === chainOf(target) && c.each ? c.each : 0) + (c.bounty && s.bounty === c.bounty ? 10 : 0);
  }

  /** Egy választás utáni állás (új objektum). */
  function expStep(s, id, shown, target) {
    const t = { ...s, prog: { ...s.prog }, runs: { ...s.runs }, hero: s.hero + expGain(s, id, shown, target), limit: id === 51 ? 2 : id === 61 ? 1 : 3 };
    if (id === EXP_KEY) t.key = true;
    else if (id === EXP_CHEST) Object.assign(t, { key: false, chests: t.chests + 1 });
    else if (id >= 1000) t.bounty = id;
    else if (id <= 3) t.bounty = t.bounty === 1000 ? 0 : t.bounty;
    else {
      const n = chainOf(id);
      const c = EXP_CHAINS[n];
      if (!c) return t;
      const at = c.steps.findIndex(([x]) => x === id);
      if (at === c.steps.length - 1) {
        if (c.bounty && t.bounty === c.bounty) t.bounty = 0;
        if (n === chainOf(target)) t.hits++;
        if (!c.stays) {
          t.runs[n] = (t.runs[n] ?? 0) + 1;
          t.prog[n] = 0;
        }
      } else t.prog[n] = at + 1;
    }
    return t;
  }

  const chainOpen = (s, n) => (s.runs[n] ?? 0) < EXP_CHAINS[n].limit;
  /** Becsült érték a szimuláción belüli döntéshez: azonnali hősiesség + a lánc hátralévő része leértékelve. */
  function expScore(s, id, shown, target, left, gold) {
    if (id === EXP_KEY) return gold && s.chests < 2 && left > 1 ? 30 : -1;
    if (id === EXP_CHEST) return gold && s.chests < 2 ? 40 : -1;
    if (id === 1000) return left > 1 && !s.bounty ? 8 : -1;
    if (id >= 1000) {
      const n = Object.keys(EXP_CHAINS).find((k) => EXP_CHAINS[k].bounty === id);
      const steps = n ? EXP_CHAINS[n].steps.length - (s.prog[n] ?? 0) : 9;
      return !s.bounty && steps < left ? 10 * 0.8 ** steps : -1;
    }
    let value = expGain(s, id, shown, target);
    const n = chainOf(id);
    const c = EXP_CHAINS[n];
    if (c) {
      const at = c.steps.findIndex(([x]) => x === id);
      const missing = c.steps.length - 1 - at;
      if (missing > 0 && missing < left) {
        let rest = 0;
        for (let i = at + 1; i < c.steps.length; i++) rest += expGain(s, c.steps[i][0], 0, target);
        if (n === chainOf(target) && c.done && !s.hits) rest += c.done - c.fail;
        value += rest * 0.8 ** missing;
      } else if (missing === 0 && n === chainOf(target) && c.done && s.hits < c.need) value += (c.done - c.fail) / c.need;
    }
    return value - (id === 61 ? 3 : id === 51 ? 1 : 0);
  }

  const expStars = (h) => (h >= 40 ? 0.35 : h >= 30 ? 0.2 : h >= 20 ? 0.1 : 0);
  /** Egy végigjátszás. A felkínált találkozások valódi esélyét nem ismerjük, ezért nagyjából egyenletesen húzunk. */
  function expPlay(s, target, left, gold, rnd = Math.random) {
    const own = chainOf(target);
    const active = new Set(Object.keys(s.prog).map(Number).filter((n) => EXP_CHAINS[n]));
    if (EXP_CHAINS[own]) active.add(own);
    const others = Object.keys(EXP_CHAINS).map(Number).filter((n) => !EXP_CHAINS[n].taskOnly);
    for (let i = 0; active.size < 4 && i < 40; i++) active.add(others[Math.floor(rnd() * others.length)]);
    for (; left > 0; left--) {
      const pool = [1, 1, 2, 2, 3, s.key ? EXP_CHEST : EXP_KEY];
      if (s.chests >= 2) pool.pop();
      for (const n of active) if (chainOpen(s, n)) pool.push(EXP_CHAINS[n].steps[s.prog[n] ?? 0][0], EXP_CHAINS[n].steps[s.prog[n] ?? 0][0]);
      if (!s.bounty && rnd() < 0.5) {
        const b = [1000, ...[...active].filter((n) => EXP_CHAINS[n].bounty && chainOpen(s, n)).map((n) => EXP_CHAINS[n].bounty)];
        pool.push(b[Math.floor(rnd() * b.length)]);
      }
      const seen = new Set();
      for (let i = 0; seen.size < s.limit && i < 30; i++) seen.add(pool[Math.floor(rnd() * pool.length)]);
      let best = null;
      let top = -Infinity;
      for (const id of seen) {
        const v = expScore(s, id, 0, target, left, gold);
        if (v > top) [top, best] = [v, id];
      }
      s = expStep(s, best, 0, target);
    }
    const c = EXP_CHAINS[own];
    const hero = s.hero + (c?.done ? (s.hits >= c.need ? c.done : c.fail) : 0);
    return { hero, chests: s.chests };
  }

  /** A mostani tisztás választásai, legjobb elöl. */
  function expChoices(x, runs = 1500) {
    const left = Math.max(1, 11 - x.floor);
    const gold = expMode() === 'gold';
    return x.roads.map(([id, shown], i) => {
      let hero = 0;
      let stars = 0;
      let three = 0;
      let chests = 0;
      const next = expStep(x.sim, id, shown, x.target);
      for (let k = 0; k < runs; k++) {
        const end = expPlay(next, x.target, left - 1, gold);
        hero += end.hero;
        stars += expStars(end.hero);
        three += end.hero >= 40 ? 1 : 0;
        chests += Math.min(2, end.chests);
      }
      return { id, pos: i + 1, shown, hero: hero / runs, three: three / runs, chests: chests / runs, value: stars / runs + hero / runs / 1000 + (gold ? chests / runs : 0) };
    }).sort((a, b) => b.value - a.value);
  }
  const expRunning = () => me.exp?.roads?.length > 0 && (me.exp.stage === 1 || me.exp.stage === 4) && me.exp.floor <= 10;
  function expAdvice() {
    if (!expRunning()) return null;
    const x = JSON.parse(JSON.stringify(me.exp));
    return later('exp', JSON.stringify([x.sim, x.roads, x.floor, x.target, expMode()]), () => ({ of: JSON.stringify(x.roads), rows: expChoices(x) }));
  }
  const freshAdvice = () => {
    const a = expAdvice();
    return a && a.of === JSON.stringify(me.exp.roads) ? a.rows : null; // előző tisztás tanácsát ne mutassuk
  };

  /** A felkínált expedíciók sorrendben: besorolás, azonosnál a rövidebb. */
  function rankOffers() {
    const tier = EXP_TIER[expMode()];
    const rank = (o) => 'SABCD'.indexOf(tier[chainOf(o.target)] ?? 'C');
    return (me.expOffers ?? []).map((o, i) => ({ ...o, pos: i + 1, tier: tier[chainOf(o.target)] ?? '?' })).sort((a, b) => (a.thirst > me.thirst) - (b.thirst > me.thirst) || rank(a) - rank(b) || a.thirst - b.thirst);
  }

  function renderExpedition(put) {
    const nodes = [];
    const gold = expMode() === 'gold';
    if (expRunning()) {
      const rows = freshAdvice();
      nodes.push(el('b', { textContent: `Most: ${Math.min(10, me.exp.floor)}. tisztás, ${me.exp.hero} hősiesség. Feladat: ${targetName(me.exp.target)}` }));
      if (!rows) nodes.push(para('Számolom a választásokat…'));
      else {
        nodes.push(para(`Válaszd ezt: ${rows[0].pos}. lehetőség, ${thingName(rows[0].id)}.`, 'good'),
          tableOf(['Választás', 'Várható végső hősiesség', '3 csillag esélye', ...(gold ? ['Láda'] : [])], rows.map((r, i) => el('tr', {}, el('td', { className: i ? '' : 'good', textContent: `${r.pos}. ${thingName(r.id)}` }),
            el('td', { textContent: Math.round(r.hero) }), el('td', { textContent: pct(r.three) }), ...(gold ? [el('td', { textContent: r.chests.toFixed(1).replace('.', ',') })] : [])))),
          para('Az értékek a hivatalos súgóból valók. Azt nem tudom, mi jön a következő tisztásokon, ezért az esély csak becslés, a sorrend a lényeg.', 'dim'));
      }
    }
    const offers = rankOffers();
    if (offers.length && !expRunning()) {
      nodes.push(para(`Ezt indítsd: ${offers[0].pos}. ${targetName(offers[0].target)} (${offers[0].thirst} kalandvágy).`, 'good'),
        tableOf(['Felkínált expedíció', 'Besorolás', 'Kalandvágy'], offers.map((o, i) => el('tr', {}, el('td', { className: i ? '' : 'good', textContent: `${o.pos}. ${targetName(o.target)}${o.special === 1 ? ' + állattojás' : o.special === 2 ? ' + napi feladat' : ''}` }),
          el('td', { textContent: o.tier }), el('td', { textContent: o.thirst })))));
    }
    if (!nodes.length) nodes.push(para('Nyisd meg a fogadót: itt mutatom, melyik expedíciót indítsd, és tisztásonként melyiket válaszd.'));
    const tier = EXP_TIER[gold ? 'gold' : 'xp'];
    nodes.push(el('details', { }, el('summary', { textContent: gold ? 'Ranglista aranyra' : 'Ranglista XP-re' }),
      items([...'SABCD'].map((t) => `${t}: ${Object.keys(tier).filter((n) => tier[n] === t).map((n) => EXP_CHAINS[n].name).join(', ')}`)),
      para('Forrás: Zsiszkord, SF Coaching (2026). Azonos besorolásnál a rövidebb expedíció jobb, mert egy balszerencsés kör kevesebbe kerül. A jutalom egy kalandvágyra vetítve ugyanannyi.', 'dim')));
    nodes.push(para(gold ? 'Aranyra játszol: előbb két kulcs és két láda, utána hősiesség.' : 'XP-re játszol: kulcsot és ládát csak 40 hősiesség után vegyél fel.'));
    put('exped', ...nodes);
  }

  // ---------- Kezdési sorrend ----------
  // [azonosító, szinttől, szintig (utána már nem érdekes), szöveg, magától kipipálható-e]. Forrás: Zsiszkord serverstart (2025), learningsf (2021).
  const bookAt = (percent) => () => (albumCount() / ALBUM_TOTAL) * 100 >= percent;
  const reached = (level) => () => me.level >= level;
  const START = [
    ['guild', 1, 60, 'Lépj be egy aktív klánba.', () => me.guildXp !== undefined],
    ['starter', 1, 20, 'Starter Pack, ha megveszed: hátas, gomba, arany. Az első expedíció előtt.', () => (me.mount?.kind ?? 0) > 0],
    ['potion', 1, 10, 'Add el a kezdő bájitalt, és az arannyal erősítsd a klánt: előbb XP 6, aztán arany 4.'],
    ['arena8', 1, 10, '8 arénaharc, ezzel kb. 2. szintű leszel. Utána a gyakorló kazamata.', reached(3)],
    ['to10', 1, 10, 'Rövid expedíciókkal menj a 10. szintig, és ott állj meg.', reached(10)],
    ['mobile', 10, 60, 'Lépj be egyszer a mobilappból: +5 tulajdonság a teljesítményért.'],
    ['album25', 10, 25, 'Album kb. 25%-ig a Dicsőségcsarnokból. Minden harc után költsd el az aranyat.', bookAt(25)],
    ['first', 10, 20, 'Az első kazamata addig, amíg nyerni tudsz. Ha elakadsz: album, tulajdonságok, újra.', reached(15)],
    ['thirst', 10, 25, 'Éjfél előtt költsd el az összes kalandvágyat, mert ami marad, elveszik.', reached(15)],
    ['shop15', 15, 25, 'Talizmán, közepes bájital és új fegyver a boltból.'],
    ['album35', 15, 35, 'Album kb. 35%-ig.', bookAt(35)],
    ['key2', 20, 30, 'A 2. kazamata kulcsa a legrövidebb expedícióból, aztán új felszerelés, először fegyver.', reached(28)],
    ['fort', 25, 60, 'Építsd meg az erődöt. Fortress Pack, ha megveszed.', () => (me.fort?.[0] ?? 0) > 0],
    ['hok', 25, 60, 'Lovagok Csarnoka legalább 6-ig. Csak utána bányássz drágakövet.'],
    ['sockets', 25, 60, 'Foglalatos tárgyakba: 5 sebzést és 4 állóképességet adó kő.'],
    ['key3', 30, 45, 'A 3. kazamata kulcsa, majd 40-nél és 50-nél a következő kettő.', reached(45)],
    ['big', 35, 75, 'Nagy bájitalok a varázsboltból.'],
    ['album50', 50, 105, 'Album legalább 50%-ig.', bookAt(50)],
    ['epic', 50, 90, 'Epikus tárgyak a boltokból, 66-tól boszorkány.'],
    ['pets', 75, 110, `Állatkert: gyűjts és etess, de az élőhelyi harcokat tartogasd a ${PET_WAIT}. szintig.`, reached(PET_WAIT)],
    ['smith', 90, 110, 'Kovács, és most üsd az állatok élőhelyi harcait.', reached(99)],
    ['portal', 99, 130, 'Démonkapu naponta, 100-tól mosdókulcs.'],
    ['manager', 105, 140, 'Arénamenedzser: először 20 rúnánál áldozz.'],
    ['tower', 125, 160, 'Torony és társak, 10-es bányával az Alvilág szíve.'],
    ['twister', 130, 200, 'Forgószél, 140-től Árnyékvilág.'],
  ];
  function startSteps() {
    const ticked = load(`${host}:kezdes:${me.name}`, []);
    return START.filter(([, , until]) => me.level <= until).map(([id, from, , text, auto]) => ({ id, from, text, auto: Boolean(auto?.()), done: Boolean(auto?.()) || ticked.includes(id) }));
  }
  function renderStart(put) {
    const steps = startSteps();
    const open = steps.filter((s) => !s.done && s.from <= me.level);
    const line = (s) => {
      const input = el('input', { type: 'checkbox', checked: s.done, disabled: s.auto });
      input.addEventListener('change', () => {
        const key = `${host}:kezdes:${me.name}`;
        const ticked = load(key, []).filter((x) => x !== s.id);
        store(key, input.checked ? [...ticked, s.id] : ticked);
        scheduleRender();
      });
      return el('label', { className: `check ${s.done ? 'dim' : s === open[0] ? 'good' : ''}` }, input, `${s === open[0] ? 'MOST: ' : ''}${s.from > me.level ? `${s.from}. szinttől: ` : ''}${s.text}`);
    };
    if (!steps.length) {
      put('start', para('A kezdési sorrenden már túl vagy. A „Most ezt csináld” rész mutatja a következőt.'));
      return;
    }
    const later4 = steps.filter((s) => s.from > me.level).slice(0, 4);
    const done = steps.filter((s) => s.done && s.from <= me.level);
    put('start', ...(open.length ? open.map(line) : [para('A szintedhez tartozó lépések megvannak.', 'good')]),
      ...(later4.length ? [el('b', { textContent: 'Ezután jön' }), ...later4.map(line)] : []),
      ...(done.length ? [el('details', {}, el('summary', { textContent: `Kész (${done.length})` }), ...done.map(line))] : []),
      para('Amit az adataidból látok, azt magamtól kipipálom, a többit te. Forrás: Zsiszkord szerverkezdő útmutató és learningsf.', 'dim'));
  }
