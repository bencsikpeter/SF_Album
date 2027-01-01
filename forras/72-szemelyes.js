
  // ---------- Személyes számítások ----------
  // XP-, arany- és statárképletek forrása: github.com/HafisCZ/sf-tools (közösségi mérés, nem hivatalos).
  const curve = (first, count, max) => {
    const a = [...first];
    for (let i = a.length; i < count; i++) {
      a[i] = Math.min(Math.floor((a[i - 1] + Math.floor(a[Math.floor(i / 2)] / 3) + Math.floor(a[Math.floor(i / 3)] / 4)) / 5) * 5, max);
    }
    return a;
  };
  const XP_NEXT = curve([0, 400, 900, 1400], 394, 1.5e9);
  const GOLD_CURVE = curve([0, 25, 50, 75], 650, 1e9);
  const xpNext = (lvl) => XP_NEXT[Math.max(0, Math.min(393, lvl))];
  const MOUNT_BONUS = [1, 1.11, 1.25, 1.42, 2];
  const DAYS_AHEAD = 28;
  const FREE_THIRST = 100;

  /** Egy tulajdonságpont ára aranyban, ha eddig ennyit vettél belőle. */
  function statCost(bought) {
    let cost = 0;
    for (let i = 0; i < 5; i++) {
      const n = Math.floor(1 + (bought + i) / 5);
      cost = n >= 650 ? 5e9 : cost + GOLD_CURVE[n];
    }
    cost = (5 * Math.floor(Math.floor(cost / 5) / 5)) / 100;
    return cost < 10 ? cost : Math.min(1e7, Math.floor(cost));
  }

  /** A karakter tempója: mennyi XP-t ér a kalandvágy, és mennyi kell a szintlépéshez. */
  function pace() {
    const save = (me.raw.save ?? '').split('/').map(num);
    const lvl = Math.max(1, me.level);
    const need = save[5] > 0 ? save[5] : xpNext(lvl);
    const left = Math.max(0, need - (save[4] || 0));
    const book = Math.min(1, albumCount() / ALBUM_TOTAL);
    const guild = Math.min(2, (me.guildXp ?? 0) / 100);
    const base = xpNext(lvl) / (0.75 * (lvl + 1)) / 11 / Math.max(1, Math.exp((30090.33 / 5000000) * (lvl - 99)));
    const kind = me.mount?.kind && !(me.mount.end && me.mount.end < serverNow()) ? me.mount.kind : 0;
    const mount = MOUNT_BONUS[kind] ?? 1;
    const plain = (base * 15.18 * (1 + book + guild)) / 25; // 1 kalandvágy XP-je hátas nélkül
    return { lvl, need, left, book, guild, kind, mount, plain, perThirst: plain * mount };
  }

  const share = (v) => (v >= 0.1 ? `${Math.round(v * 100)}%` : v >= 0.001 ? `${(v * 100).toFixed(1).replace('.', ',')}%` : v > 0 ? '<0,1%' : '0%');

  /** Mennyit hoz 1 gomba az egyes célokra, a mostani szint százalékában. */
  let spendCache = { key: '', value: null };
  function mushroomOptions(dungeonList, plan) {
    const p = pace();
    const mush = me.mush ?? 0;
    const vip = plan.vipState === 'done' && mushroomPlan(plan).vipDays > 0;
    const xpEvent = eventOn(EV.XP);
    const beer = (20 * p.perThirst * (xpEvent ? 2 : 1)) / p.need;
    const beersLeft = Math.max(0, (me.beerMax ?? 0) - (me.beers ?? 0));
    const rows = [];

    // Hátas: csak az ingyenes napi 100 kalandvággyal számolva, tehát óvatos becslés.
    const mountLeft = p.kind === 4 && me.mount.end ? wait(me.mount.end) / 86400 : 0;
    const mountValue = (14 * FREE_THIRST * p.plain * (2 - (p.kind === 4 ? 1 : p.mount))) / p.need / MOUNT_COST;
    const wantMount = mountLeft < 1 && !vip;
    rows.push({
      name: 'Legjobb hátas (14 nap)', value: mountValue, cls: wantMount ? 'good' : 'dim',
      text: vip ? 'A VIP alatt ingyen jár.' : !wantMount ? `Megvan, még ${Math.floor(mountLeft)} napig jó.`
        : mush >= MOUNT_COST ? `Vedd ki (${MOUNT_COST} gomba): az arany is duplázódik.` : `Erre gyűjts: ${MOUNT_COST} gomba.`,
    });

    // A hátas árát félretéve ennyi sört bír el a készlet 28 napon át.
    const reserve = vip ? 0 : Math.ceil(Math.max(0, DAYS_AHEAD - mountLeft) / 14) * MOUNT_COST;
    const sustainable = Math.max(0, Math.floor((mush - reserve) / DAYS_AHEAD));
    const freeBeer = eventOn(EV.BEER);
    const beers = vip ? beersLeft : Math.min(beersLeft, Math.max(0, sustainable * (xpEvent ? 3 : 1) - (me.beers ?? 0)));
    rows.push({
      name: 'Sör (20 kalandvágy)', value: beer, cls: beers > 0 ? 'good' : 'dim',
      text: vip ? 'A VIP alatt ingyen van, idd meg mindet.'
        : `${freeBeer ? 'Söresemény van: előbb az ingyen sört idd meg. ' : ''}${xpEvent ? 'XP-esemény van, most éri meg a legjobban. ' : ''}${me.beerMax && !beersLeft ? 'Mára elfogyott a kereted.'
          : beers > 0 ? `Ma még ${beers} fér bele úgy, hogy a készleted 28 napig kitartson.` : sustainable > 0 ? 'A mai adagod megvan.' : 'Most ne: a hátasra tartalékolj.'}`,
    });

    // Kazamata: óránként ingyen is lehet próbálni, a gomba csak az időt rövidíti.
    const fights = dungeonList.filter((d) => d.boss && d.chance > 0).map((d) => ({ d, value: (d.chance * xpNext(d.boss[2])) / 5 / p.need }))
      .sort((a, b) => b.value - a.value);
    if (fights.length) {
      const { d, value } = fights[0];
      const tries = Math.ceil(1 / d.chance);
      rows.push({
        name: `Kazamata: ${d.boss[0]} (${pct(d.chance)})`, value, cls: !dungeonStop() && tries > 16 && value > beer ? 'mid' : 'dim',
        text: dungeonStop() ? 'Kazamatastop: ezt most érdemes félretenni.' : tries <= 16 ? `Ingyen is meglesz: óránként egy próba, várhatóan ${tries === 1 ? '1–2' : `kb. ${tries}`} kell.`
          : value > beer ? `Többet ér a sörnél, de várhatóan kb. ${tries} próba. Előbb erősödj, az ingyenes próbákat használd ki.` : 'Csak az ingyenes próbákat használd.',
      });
    }

    // Album: egy új tárgy tartós XP-bónusz, 28 napra számolva.
    const dailyXp = (FREE_THIRST + 20 * (vip ? me.beerMax ?? 0 : sustainable)) * p.perThirst;
    const perItem = p.book >= 1 ? 0 : (((1 / ALBUM_TOTAL) / (1 + p.book + p.guild)) * dailyXp * DAYS_AHEAD) / p.need;
    const known = targets().find((t) => t.chance !== null);
    const need = perItem > 0 ? beer / perItem : Infinity;
    if (me.book && me.level >= 10) {
      const value = (known?.value ?? 0) * perItem;
      rows.push({
        name: known ? `Album: ${known.p.n} (${known.value.toFixed(1).replace('.', ',')} várható új tárgy)` : 'Albumtámadás', value: known ? value : null, cls: known && value > beer ? 'mid' : 'dim',
        text: p.book >= 1 ? 'Kész az albumod.' : `Tízpercenként ingyen támadhatsz. ${need > 10 ? 'Gombáért még 10 új tárgynál sem érné meg.' : `Gombáért csak kb. ${Math.ceil(need)} várható új tárgytól jobb a sörnél.`}`,
      });
    }

    // Boltfrissítés: a legjobban lemaradt helyek alapján.
    const slots = upgradePlan().filter((r) => r.gain > 0 && r.offer === null);
    const worst = slots[0];
    let rerolls = 0;
    let after = '';
    if (worst?.gain >= 0.1) {
      rerolls = Math.max(1, Math.min(5, Math.round(worst.gain * 10), Math.floor(mush * 0.02)));
      if (mush < 1 || (wantMount && mush < MOUNT_COST + rerolls)) rerolls = 0;
      const target = dungeonList.find((d) => d.enemy && d.chance > 0.001 && d.chance < 0.95);
      if (target) after = ` Ezzel ${target.boss[0]} ellen kb. ${pct(target.chance)} → ${pct(later('csere', [mySig, worst.slot, worst.ideal, target.id, target.floor].join('|'), () => winChance(withItem(worst.slot, worst.ideal), target.enemy, 800)))}.`;
    }
    const shop = worst && [4, 6, 7].includes(worst.slot) ? 'varázsbolt' : 'fegyverbolt';
    rows.push({
      name: 'Boltfrissítés', value: null, cls: rerolls ? 'mid' : 'dim',
      text: !me.maxQ ? 'Nyisd meg a boltokat, hogy meg tudjam mondani.'
        : rerolls ? `${shop[0].toUpperCase()}${shop.slice(1)}, ma legfeljebb ${rerolls}: ${worst.name.toLowerCase()} (kb. +${Math.round(worst.gain * 100)}% lehetséges).${after}`
          : worst?.gain >= 0.1 ? 'Várd meg az ingyenes éjféli kínálatot, előbb másra kell a gomba.'
            : 'Ne költs rá: nincs olyan tárgyad, aminek a cseréje most sokat adna.',
    });
    return { p, rows, beer, beers, sustainable, need, vip, xpEvent, rerolls, wantMount };
  }
  function spending(dungeonList, plan) {
    const key = [mySig, me.raw.save, me.mush, me.beers, me.beerMax, eventFlags(), me.guildXp, owned.size, me.maxQ, me.raw.equip, me.shopW, me.shopM, me.bag, me.gold, JSON.stringify(plan),
      dungeonList.map((d) => d.chance), Object.keys(players).length, chances.size, Math.floor(Date.now() / 60000)].join('|');
    if (spendCache.key !== key) spendCache = { key, value: mushroomOptions(dungeonList, plan) };
    return spendCache.value;
  }

  /** Mennyi nap és gomba a következő szint, napi 0 / 5 / 10 sörrel. */
  function levelCost(p, vip) {
    return [0, 5, 10].map((beers) => {
      const days = p.left / ((FREE_THIRST + beers * 20) * p.perThirst);
      return { beers, days, mush: vip ? 0 : Math.ceil(days) * beers };
    });
  }

  /** Az arany legjobb elosztása: lépésenként az, ami a legtöbb harci erőt adja egy aranyért. */
  let goldCache = { key: '', value: null };
  function goldPlan(dungeonList) {
    if (!myFighter || !me.gold || !me.raw.save) return null;
    const target = dungeonList.find((d) => d.enemy && d.chance > 0.001 && d.chance < 0.98);
    const key = [mySig, me.raw.save, me.gold, me.raw.equip, me.shopW, me.shopM, target?.id, target?.floor].join('|');
    if (goldCache.key === key) return goldChances(goldCache);
    const save = me.raw.save.split('/').map(num);
    const main = CLASSES[myFighter.cls].main;
    const stats = [main, 3, 4];
    const bought = Object.fromEntries(stats.map((i) => [i, save[40 + i] || save[30 + i]]));
    const more = (f, i, n) => {
      const attrs = [...f.attrs];
      attrs[i] += n;
      return { ...f, attrs, hp: i === 3 ? (f.hp * attrs[3]) / Math.max(1, f.attrs[3]) : f.hp };
    };
    const rival = myFighter;
    const base = power(myFighter, rival);
    const points = Object.fromEntries(stats.map((i) => [i, 0]));
    let f = myFighter;
    let gold = me.gold;
    // Előbb a tárgy, ha aranyanként többet ad, mint a legjobb tulajdonság.
    const statRate = Math.max(...stats.map((i) => (power(more(f, i, 10), rival) / base - 1) / (10 * statCost(bought[i]))));
    const item = gearAdvice().filter((r) => r.where !== 'Hátizsák' && !r.mush && r.gold > 0 && r.gold <= gold && r.gain >= 0.02 && r.gain / r.gold > statRate)
      .sort((a, b) => b.gain - a.gain)[0] ?? null;
    if (item) {
      f = withItem(item.slot, item.item);
      gold -= item.gold;
    }
    const chunk = gold / 60;
    for (let step = 0; step < 400; step++) {
      const now = power(f, rival);
      let best = null;
      for (const i of stats) {
        const cost = statCost(bought[i]);
        if (cost > gold) continue;
        const n = Math.max(1, Math.min(200, Math.floor(chunk / cost)));
        const rate = (power(more(f, i, n), rival) - now) / (n * cost);
        if (rate > 0 && (!best || rate > best.rate)) best = { i, n, rate };
      }
      if (!best) break;
      let n = 0;
      while (n < best.n && statCost(bought[best.i]) <= gold) {
        gold -= statCost(bought[best.i]);
        bought[best.i]++;
        n++;
      }
      if (!n) break;
      f = more(f, best.i, n);
      points[best.i] += n;
    }
    const value = {
      item, left: Math.floor(gold), gain: power(f, rival) / base - 1,
      rows: stats.map((i) => ({ name: ATTR_NAMES[i], points: points[i], price: statCost(save[40 + i] || save[30 + i]) })),
      target,
    };
    goldCache = { key, value, now: myFighter, then: { ...f, hp: Math.ceil(f.hp) } };
    return goldChances(goldCache);
  }
  /** Az esély a vásárlás előtt és után; a háttérben készül, addig „…” látszik. */
  function goldChances({ key, value, now, then }) {
    const chance = (name, f) => (value.target ? later(name, key, () => winChance(f, value.target.enemy, 800)) : null);
    return { ...value, before: chance('arany1', now), after: chance('arany2', then) };
  }

  /** Hány gombát ér egy tárgy: a javulás és az számít, mennyi ideig hordod. */
  function itemMushroomLimit(gain) {
    const p = pace();
    // Kb. 10% szintemelkedésig jó egy tárgy; a tempódból jön ki, hány nap ez.
    const lifeDays = (Math.max(1, p.lvl * 0.1) * p.need) / ((FREE_THIRST + 100) * p.perThirst);
    return Math.floor(Math.min((me.mush ?? 0) * 0.1, gain * 100 * Math.min(1, lifeDays / DAYS_AHEAD)));
  }
