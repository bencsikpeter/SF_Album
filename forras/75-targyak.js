  // ---------- Tárgyak ----------
  // Felszerelési hely tárgytípusonként (a felszerelés sorrendje: sisak, mellvért, kesztyű, cipő, amulett, öv, gyűrű, talizmán, fegyver, pajzs)
  const SLOT_OF_TYPE = { 1: 8, 2: 9, 3: 1, 4: 3, 5: 2, 6: 0, 7: 5, 8: 4, 9: 6, 10: 7 };
  const SLOT_NAMES = ['Sisak', 'Mellvért', 'Kesztyű', 'Cipő', 'Amulett', 'Öv', 'Gyűrű', 'Talizmán', 'Fegyver', 'Pajzs'];
  const itemsOf = (list) => Array.from({ length: Math.floor((list?.length ?? 0) / ITEM_LEN) }, (_, i) => list.slice(i * ITEM_LEN, (i + 1) * ITEM_LEN));
  const itemType = (it) => (it?.[0] ?? 0) & 0xff;
  const itemClass = (it) => Math.floor((it[3] & 0xffff) / 1000);

  /** Öt tulajdonság, amit a tárgy (és a drágaköve) ad. */
  function itemAttrs(it) {
    const sum = [0, 0, 0, 0, 0];
    if (!itemType(it)) return sum;
    const give = (indexes, value) => indexes.forEach((i) => { sum[i] += value; });
    for (const i of [7, 8, 9]) {
      const type = it[i];
      if (type >= 1 && type <= 5) give([type - 1], it[i + 3]);
      else if (type === 6) give([0, 1, 2, 3, 4], it[i + 3]);
      else if (type >= 21 && type <= 23) give([type - 21, 3, 4], it[i + 3]);
    }
    if (it[1] >= 10 && it[1] <= 40) {
      const gem = it[1] % 10;
      if (gem < 5) give([gem], it[16]);
      else if (gem === 5) give([0, 1, 2, 3, 4], it[16]);
    }
    return sum;
  }
  const armorOf = (it) => (itemType(it) >= 3 && itemType(it) <= 7 ? it[5] : 0);

  /** Harci erő: várható sebzés × tényleges életerő egy ugyanilyen szintű ellenféllel szemben. */
  function power(f, foe) {
    const p = prepare(f, foe);
    const avg = (p.w1.min + p.w1.max + (p.w2 ? p.w2.min + p.w2.max : 0)) / 2;
    const crit = critChance(f, foe, 0.5, 0);
    const taken = 1 - reduction(f, { cls: WARRIOR, lvl: f.lvl }, CLASSES[f.cls].red);
    return (avg * (1 + crit) * f.hp) / taken / (f.cls === WARRIOR ? 1 - f.block / 100 : 1);
  }

  /** A karakter az adott helyen kicserélt tárggyal. */
  function withItem(slot, item) {
    const equip = (me.raw.equip ?? '').split('/').map(num);
    while (equip.length < 10 * ITEM_LEN) equip.push(0);
    const old = equip.slice(slot * ITEM_LEN, (slot + 1) * ITEM_LEN);
    equip.splice(slot * ITEM_LEN, ITEM_LEN, ...item);
    const save = me.raw.save.split('/').map(num);
    const [minus, plus] = [itemAttrs(old), itemAttrs(item)];
    for (let i = 0; i < 5; i++) save[35 + i] += plus[i] - minus[i];
    save[23] = Math.max(0, save[23] + armorOf(item) - armorOf(old));
    return buildFighter(save.join('/'), equip.join('/'), me.raw.potions, serverNow());
  }

  /** Bolt és hátizsák: melyik tárgy mennyit javít a mostanihoz képest. */
  let gearCache = { key: '', rows: [] };
  function gearAdvice() {
    if (!myFighter || !me.raw.equip) return [];
    const key = [mySig, me.raw.equip, me.shopW, me.shopM, me.bag].join('|');
    if (gearCache.key === key) return gearCache.rows;
    const worn = itemsOf(me.raw.equip.split('/').map(num));
    const base = power(myFighter, myFighter);
    const rows = [];
    for (const [where, list] of [['Hátizsák', me.bag], ['Fegyverbolt', me.shopW], ['Varázsbolt', me.shopM]]) {
      for (const item of itemsOf(list)) {
        const type = itemType(item);
        const slot = SLOT_OF_TYPE[type];
        if (slot === undefined) continue;
        // Fegyver, pajzs és páncél csak a saját kasztodé lehet: a hordott darabhoz hasonlítjuk.
        const same = worn.find((w) => itemType(w) === type);
        if (type <= 7 && same && itemClass(same) !== itemClass(item)) continue;
        const slots = type === 1 && myFighter.cls === ASSASSIN ? [8, 9] : [slot];
        const [gain, best] = slots.map((s) => [power(withItem(s, item), myFighter) / base - 1, s]).sort((a, b) => b[0] - a[0])[0];
        rows.push({
          where, slot: best, item, gain, empty: !itemType(worn[best]), old: worn[best],
          gold: where === 'Hátizsák' ? 0 : Math.ceil(item[13] / 100), mush: where === 'Hátizsák' ? 0 : item[14],
        });
      }
    }
    rows.sort((a, b) => b.gain - a.gain);
    gearCache = { key, rows };
    return rows;
  }

  /** Rövid ítélet. A gombás határ a készletedből, a javulásból és a szintlépésed tempójából jön ki. */
  function verdict(r) {
    if (r.gain < 0.02) return ['Hagyd', ''];
    if (r.where === 'Hátizsák') return ['Vedd fel!', 'good'];
    if (r.mush > 0) {
      return r.mush <= itemMushroomLimit(r.gain) && r.gold <= (me.gold ?? 0) ? [`Megérhet ${r.mush} gombát`, 'mid'] : ['Gombáért ne', 'bad'];
    }
    if (r.gold > (me.gold ?? 0)) return ['Nincs rá elég arany', 'mid'];
    return r.gain >= 0.05 ? ['Vedd meg!', 'good'] : ['Ráér', ''];
  }

  const ATTR_SHORT = ['erő', 'ügy', 'int', 'áll', 'szer'];
  function itemText(it) {
    const stats = itemAttrs(it).map((v, i) => (v ? `+${v} ${ATTR_SHORT[i]}` : '')).filter(Boolean);
    if (itemType(it) === 1) stats.unshift(`${it[5]}–${it[6]} sebzés`);
    if (armorOf(it)) stats.unshift(`${it[5]} páncél`);
    if (it[1]) stats.push('foglalat');
    return stats.join(', ');
  }

  /** Ugyanez a tárgy magasabb minőségben: a sebzés, a páncél és a tulajdonságok a minőséggel arányosan nőnek (becslés). */
  function scaledItem(it, quality, retype) {
    const out = [...it];
    const k = quality / it[17];
    const main = CLASSES[myFighter.cls].main + 1;
    if (itemType(it) === 1) for (const i of [5, 6]) out[i] = Math.round(it[i] * k);
    if (armorOf(it)) out[5] = Math.round(it[5] * k);
    let given = 0;
    for (const i of [7, 8, 9]) {
      if (!((it[i] >= 1 && it[i] <= 6) || (it[i] >= 21 && it[i] <= 23))) continue;
      out[i + 3] = Math.round(it[i + 3] * k);
      // A boltban olyat keresel, ami neked hasznos: fő tulajdonság, a másodiknál állóképesség.
      if (retype && it[i] <= 5) out[i] = given++ ? 4 : main;
    }
    out[17] = quality;
    return out;
  }

  /** Helyenként: hol tartasz a bolti maximumhoz képest, mennyit érne a csere, és kapható-e most jobb. */
  let planCache = { key: '', rows: [] };
  function upgradePlan() {
    if (!myFighter || !me.raw.equip) return [];
    const key = [mySig, me.raw.equip, me.maxQ, me.shopW, me.shopM, me.bag, me.gold].join('|');
    if (planCache.key === key) return planCache.rows;
    const worn = itemsOf(me.raw.equip.split('/').map(num));
    const base = power(myFighter, myFighter);
    const offers = gearAdvice();
    const offhand = [WARRIOR, ASSASSIN, PALADIN].includes(myFighter.cls);
    const rows = [];
    SLOT_NAMES.forEach((name, slot) => {
      if ((slot === 9 && !offhand) || (slot === 7 && me.level < 15)) return;
      const old = worn[slot];
      const empty = !itemType(old);
      const q = empty ? 0 : old[17];
      let ideal = null;
      let gain = null;
      if (!empty && q > 0 && me.maxQ > q) {
        ideal = [true, false].map((retype) => scaledItem(old, me.maxQ, retype))
          .map((item) => [power(withItem(slot, item), myFighter) / base - 1, item]).sort((a, b) => b[0] - a[0])[0];
        [gain, ideal] = ideal;
      } else if (!empty && q > 0 && me.maxQ) {
        gain = 0;
      }
      rows.push({
        slot, name: slot === 9 && myFighter.cls === ASSASSIN ? 'Második fegyver' : name, q, empty, old, ideal, gain,
        // Előbb az, amit tényleg érdemes megvenni, és csak utána a legerősebb.
        offer: ['good', 'mid', '', 'bad'].map((c) => offers.find((r) => r.slot === slot && r.gain >= 0.02 && verdict(r)[1] === c)).find(Boolean) ?? null,
      });
    });
    const rank = (r) => (r.empty ? 1e9 : r.gain ?? -1);
    rows.sort((a, b) => rank(b) - rank(a));
    planCache = { key, rows };
    return rows;
  }

  // ---------- Erőd ----------
  const BUILDINGS = ['Erőd (főépület)', 'Munkások negyede', 'Favágókunyhó', 'Kőfejtő', 'Drágakőbánya', 'Akadémia', 'Íjászok céhe', 'Laktanya', 'Mágusok tornya', 'Kincstár', 'Kovácsműhely', 'Védművek'];
  const HOK = 12;
  // Építési sorrend: [épület, szint]. Forrás: learningsf (2021) és number13 erődútmutató.
  const FORT_PLAN = [];
  for (let n = 1; n <= 20; n++) {
    FORT_PLAN.push([0, n]);
    if (n === 3) FORT_PLAN.push([4, 1]); // drágakő minél előbb
    if (n <= 5) FORT_PLAN.push([2, n], [3, n]);
    if (n >= 7 && n <= 11) FORT_PLAN.push([2, n - 1], [3, n - 1]);
    if (n <= 15) FORT_PLAN.push([1, n]);
    if (n >= 4 && n <= 6) FORT_PLAN.push([7, n]);
    FORT_PLAN.push([HOK, n]);
    if (n >= 11) FORT_PLAN.push([5, n - 5]);
  }

  // Az erőd után: akadémia 20 > bánya 25 > kincstár 45 > bánya 100 (Zsiszkord)
  const upTo = (b, from, to) => { for (let n = from; n <= to; n++) FORT_PLAN.push([b, n]); };
  upTo(5, 16, 20);
  upTo(4, 2, 25);
  upTo(9, 1, 45);
  upTo(4, 26, 100);

  function fortressAdvice() {
    if (!me.fort) return null;
    const level = (b) => (b === HOK ? me.fort[25] : me.fort[b]) ?? 0;
    const price = (b) => {
      const row = b === HOK ? me.hokPrice : me.fortPrice?.slice(b * 4, b * 4 + 4);
      return row?.length >= 4 ? { gold: Math.ceil(row[1] / 100), wood: row[2], stone: row[3], time: row[0] } : null;
    };
    const seen = new Set();
    const next = [];
    // A 125. szinttől a 10-es bánya kell az Alvilág szívéhez.
    const plan = me.level >= 125 && level(0) >= 10 && level(4) < 10 ? [[4, 10], ...FORT_PLAN] : FORT_PLAN;
    for (const [b, target] of plan) {
      if (seen.has(b) || level(b) >= target) continue;
      seen.add(b);
      const cost = price(b);
      const lack = cost ? [cost.wood > (me.wood ?? 0) && `${cost.wood - (me.wood ?? 0)} fa`, cost.stone > (me.stone ?? 0) && `${cost.stone - (me.stone ?? 0)} kő`,
        cost.gold > (me.gold ?? 0) && `${cost.gold - (me.gold ?? 0)} arany`].filter(Boolean) : [];
      next.push({ name: b === HOK ? 'Lovagok csarnoka' : BUILDINGS[b], from: level(b), cost, lack });
      if (next.length === 4) break;
    }
    const busy = me.fort[12] > 0 && me.fort[13] > 0 ? { name: BUILDINGS[me.fort[12] - 1] ?? 'Épület', left: wait(me.fort[13]) } : null;
    return { next, busy, mine: level(4) };
  }

