  // ---------- Torony, árnyékvilág, Forgószél: társakkal ----------
  // Szabályok: sf-tools. Sorrend: Bert, Mark, Kunigunda, végül te; az ellenfél életereje közben nem töltődik vissza. A Forgószélben egyedül harcolsz.
  const MATES = ['Bert', 'Mark', 'Kunigunda'];
  const MATE_TO = ['Bertnek', 'Marknak', 'Kunigundának'];
  const MATE_BLOCK = 148; // egy társ adatainak hossza az „owntower” válaszban
  const TOWER_ID = 14;
  const EQUIP_LEN = 10 * ITEM_LEN;

  /** Egy társ harcosként; equip megadásával kipróbálható más felszerelés is. */
  function mateFighter(i, equip = mateEquip(i), delta = [0, 0, 0, 0, 0], armor = 0) {
    const t = me.tower?.slice(3 + i * MATE_BLOCK, 3 + (i + 1) * MATE_BLOCK);
    if (!t || !(t[0] > 0) || !myFighter) return null;
    const own = me.raw.save.split('/').map(num);
    const save = Array(70).fill(0);
    save[3] = t[0];
    save[20] = i + 1;
    save[23] = Math.max(0, t[19] + armor);
    for (let k = 0; k < 5; k++) {
      save[30 + k] = t[4 + k];
      save[35 + k] = t[9 + k] + delta[k];
    }
    for (const k of [26, 28, 69]) save[k] = own[k]; // démonkapu és Gladiátor: a tiéd számít
    const f = buildFighter(save.join('/'), equip.join('/'), me.raw.potions, serverNow());
    f.block = 0;
    if (i === 0) f.hp = Math.floor(f.hp * 1.22);
    return f;
  }
  const mateEquip = (i) => (me.mateEquip ?? []).slice(i * EQUIP_LEN, (i + 1) * EQUIP_LEN);
  /** A teljes csapat harci sorrendben, vagy null, ha még nem láttuk a társakat. */
  function team() {
    if (!myFighter || (me.mateEquip?.length ?? 0) < 3 * EQUIP_LEN) return null;
    const mates = MATES.map((_, i) => mateFighter(i));
    return mates.every(Boolean) ? [...mates, myFighter] : null;
  }

  /** A nyitott társas harcok és a Forgószél következő ellenfelei. */
  function teamFights() {
    const out = [];
    const squad = team();
    const add = (kind, id, name, bosses, done, solo) => {
      if (!(done >= 0) || done >= bosses.length) return;
      let boss = bosses[done];
      let enemy;
      if (typeof boss === 'number') {
        if (!myFighter) return;
        const c = CLASSES[myFighter.cls];
        enemy = { ...myFighter, lvl: boss, hp: Math.trunc(4 * myFighter.attrs[3] * c.hp * (myFighter.lvl + 1)), group: 0, glad: 0 };
        boss = ['Saját tükörképed', myFighter.cls, boss];
      } else enemy = bossFighter(boss);
      const key = `t${host}/${kind}/${id}/${done}`;
      const fighters = solo ? (myFighter ? [myFighter] : null) : squad;
      const sig = solo ? mySig : JSON.stringify(squad);
      const chance = fighters ? later(key, sig, () => gauntlet(fighters, enemy, 300)) : null;
      const xp = kind === 'tower' ? 0 : xpNext(boss[2]) / (kind === 'twister' ? 50 : 5);
      out.push({ kind, id, name, boss, enemy, chance, floor: done + 1, of: bosses.length, xp, solo, value: (chance ?? 0) * xp });
    };
    const light = me.light ?? [];
    // A torony csak az első kilenc kazamata után nyílik.
    if (light.slice(0, 9).length === 9 && light.slice(0, 9).every((v) => v >= 10)) add('tower', TOWER_ID, 'Torony', TOWER, light[TOWER_ID] ?? -1, false);
    if (me.shadow) {
      add('twister', TOWER_ID, 'Forgószél', TWISTER, me.shadow[TOWER_ID] ?? -1, true);
      for (const [id, name, bosses] of SHADOW) add('shadow', id, `Árnyék: ${name}`, bosses, me.shadow[id] ?? -1, false);
    }
    return out.sort((a, b) => b.value - a.value || (b.chance ?? -1) - (a.chance ?? -1));
  }

  /** Melyik társ erősítése segít a legtöbbet a legközelebbi, de még nem biztos ellenfélnél? */
  function mateAdvice(fights) {
    const squad = team();
    const target = fights.filter((f) => !f.solo && f.chance >= 0.01 && f.chance < 0.95).sort((a, b) => b.chance - a.chance)[0];
    if (!squad || !target) return null;
    const sig = JSON.stringify(squad) + target.id + target.floor;
    const rows = later(`tars${host}`, sig, () => MATES.concat('Te').map((name, i) => {
      const better = squad.map((f, k) => (k === i ? { ...f, attrs: f.attrs.map((v) => Math.round(v * 1.15)), hp: Math.round(f.hp * 1.15) } : f));
      return { name, i, chance: gauntlet(better, target.enemy, 1500) };
    }).sort((a, b) => b.chance - a.chance));
    return rows ? { target, rows } : null;
  }

  /** Hátizsák és boltok: mit érdemes valamelyik társra adni. Csak a pontosan hozzá való tárgyat nézzük. */
  let mateCache = { key: '', rows: [] };
  function mateGear() {
    if (!team()) return [];
    const key = [mySig, me.tower.slice(0, 450).join(), me.mateEquip.join(), me.bag, me.shopW, me.shopM].join('|');
    if (mateCache.key === key) return mateCache.rows;
    const own = new Map(gearAdvice().map((r) => [r.item.join(), r.gain]));
    const rows = [];
    MATES.forEach((name, i) => {
      const equip = mateEquip(i);
      const now = mateFighter(i);
      const base = power(now, now);
      for (const [where, list] of [['Hátizsák', me.bag], ['Fegyverbolt', me.shopW], ['Varázsbolt', me.shopM]]) {
        for (const item of itemsOf(list)) {
          const type = itemType(item);
          const slot = SLOT_OF_TYPE[type];
          if (slot === undefined || type === 2 || (type <= 7 && itemClass(item) !== i)) continue;
          // Gombás tárgy a társakra nem éri meg, és ami neked jobb, az a tiéd.
          if ((where !== 'Hátizsák' && item[14] > 0) || (own.get(item.join()) ?? 0) >= 0.02) continue;
          const old = equip.slice(slot * ITEM_LEN, (slot + 1) * ITEM_LEN);
          const next = [...equip];
          next.splice(slot * ITEM_LEN, ITEM_LEN, ...item);
          const [minus, plus] = [itemAttrs(old), itemAttrs(item)];
          const gain = power(mateFighter(i, next, plus.map((v, k) => v - minus[k]), armorOf(item) - armorOf(old)), now) / base - 1;
          if (gain >= 0.02) rows.push({ name, i, where, slot, item, gain, gold: where === 'Hátizsák' ? 0 : Math.ceil(item[13] / 100) });
        }
      }
    });
    rows.sort((a, b) => b.gain - a.gain);
    mateCache = { key, rows };
    return rows;
  }

  const TEAM_LEVEL = 125;
  /** Van-e a fényvilági kazamatánál több XP-t érő próba? */
  function teamTodo(add, light) {
    if (me.level < TEAM_LEVEL) return;
    const fights = teamFights();
    if (!fights.length) {
      if (!me.shadow || !me.tower) add('tip', 'Nyisd meg egyszer a tornyot és az árnyékvilágot, hogy lássam a társaidat és az állásodat.');
      return;
    }
    if (!team()) add('tip', 'Nyisd meg egyszer a társaid karakterlapját, hogy ki tudjam számolni az esélyeidet az árnyékvilágban.');
    const best = fights[0];
    const ready = wait(me.dungeonAt) === 0;
    const lightValue = light?.boss ? (light.chance ?? 0) * (xpNext(light.boss[2]) / 5) : 0;
    if (!dungeonStop() && best.chance >= 0.05 && best.value > lightValue) {
      add(ready ? 'now' : 'soon', `Több XP-t ér a sima kazamatánál: ${best.name} ${best.floor}. szint, ${best.boss[0]} (${pct(best.chance)}).${ready ? '' : ` Ingyen ${mins(wait(me.dungeonAt))} múlva.`}`);
    }
    const tower = fights.find((f) => f.kind === 'tower' && f.chance >= 0.5);
    if (tower) add('tip', `Torony ${tower.floor}. szint: ${pct(tower.chance)}. XP-t nem ad, de szintenként +1% aranyat és epikust igen.`);
    const gift = mateGear().find((r) => r.where === 'Hátizsák');
    if (gift) add('now', `Add oda ${MATE_TO[gift.i]} a hátizsákodból: ${SLOT_NAMES[gift.slot].toLowerCase()}, kb. +${Math.round(gift.gain * 100)}% harci erő neki.`);
  }

  function renderTeam(put) {
    if (me.level < TEAM_LEVEL && !me.shadow?.some((v) => v >= 0)) {
      put('team', para(`A torony a ${TEAM_LEVEL}. szint körül, az első kilenc kazamata után nyílik, az árnyékvilág utána. Addig itt nincs teendőd.`, 'dim'));
      return;
    }
    const fights = teamFights();
    const squad = team();
    const nodes = [];
    if (!squad) nodes.push(para('Még nem láttam a társaidat. Nyisd meg a tornyot, és ott mindhárom társ karakterlapját.', 'warn'));
    if (!me.shadow) nodes.push(para('Még nem láttam az árnyékvilágot. Nyisd meg a kazamatákat, és válts át rá.', 'warn'));
    if (dungeonStop()) nodes.push(para(`Kazamatastop: a ${STOP.to}. szintig ezeket is tedd félre, ha hosszú távra tervezel. A toronyra ez nem vonatkozik, mert az nem ad XP-t.`, 'warn'));
    const full = xpNext(me.level);
    if (fights.length) {
      const best = fights[0];
      if (!dungeonStop() && best.chance >= 0.01 && best.xp) nodes.push(para(`Ezt próbáld először: ${best.name}, ${best.boss[0]} (${pct(best.chance)}).`, 'good'));
      nodes.push(tableOf(['Hol', 'Következő ellenfél', 'Szint', 'Esély', 'XP'], fights.slice(0, 15).map((f) => el('tr', {}, el('td', { textContent: `${f.name} ${f.floor}/${f.of}` }),
        el('td', { textContent: `${f.boss[0]} (${CLASSES[f.boss[1]].name.toLowerCase()})` }), el('td', { textContent: f.boss[2] }),
        el('td', { className: tone(f.chance), textContent: pct(f.chance) }), el('td', { textContent: f.xp ? (f.xp > full ? `kb. ${(f.xp / full).toFixed(1).replace('.', ',')}× a mostani szinted` : `${share(f.xp / full)} szint`) : 'arany, epikus' })))));
    } else if (me.shadow) nodes.push(para('Most nincs nyitott harcod a toronyban, az árnyékvilágban vagy a Forgószélben.'));
    if (squad) {
      nodes.push(el('b', { textContent: 'A társaid' }), tableOf(['Társ', 'Szint', 'Életerő', 'Páncél', 'Leggyengébb darab'], MATES.map((name, i) => {
        const worn = itemsOf(mateEquip(i));
        const worst = SLOT_NAMES.map((slot, k) => ({ slot, q: itemType(worn[k]) ? worn[k][17] : 0 })).filter((_, k) => k !== 9).sort((a, b) => a.q - b.q)[0];
        return el('tr', {}, el('td', { textContent: name }), el('td', { textContent: squad[i].lvl }), el('td', { textContent: squad[i].hp.toLocaleString('hu') }), el('td', { textContent: squad[i].armor.toLocaleString('hu') }),
          el('td', { className: worst.q ? '' : 'bad', textContent: worst.q ? `${worst.slot} (minőség ${worst.q}${me.maxQ ? ` / ${me.maxQ}` : ''})` : `${worst.slot}: üres!` }));
      })));
      const tip = mateAdvice(fights);
      if (tip) {
        const [top] = tip.rows;
        const word = top.name === 'Te' ? 'Magadat erősítsd először' : `Először ${top.name} felszerelését javítsd`;
        nodes.push(para(top.chance > tip.target.chance + 0.03 ? `${word}: 15% erősödéssel ${tip.target.boss[0]} ellen kb. ${pct(tip.target.chance)} → ${pct(top.chance)}.` : 'Most egyetlen társ erősítése sem hozna sokat. Előbb szint és tulajdonságok.', 'good'));
      }
      const gear = mateGear().slice(0, 6);
      if (gear.length) {
        nodes.push(el('b', { textContent: 'Ezt add a társaidnak' }), tableOf(['Kinek', 'Mit', 'Honnan', 'Javulás'], gear.map((r) => el('tr', { className: 'text' }, el('td', { textContent: r.name }),
          el('td', { textContent: `${SLOT_NAMES[r.slot]}: ${itemText(r.item)}` }), el('td', { textContent: r.gold ? `${r.where}, ${r.gold.toLocaleString('hu')} arany` : r.where }), el('td', { className: 'good', textContent: `+${Math.round(r.gain * 100)}%` })))));
      }
    }
    nodes.push(para('Az esélyek szimulált harcokból jönnek, pár százalékot tévedhetnek. Az adatok és a harcszabályok forrása: SFTools és sf-api. Zsombey tippje: az árnyékvilág epikusait add a társaidra, és csak utána menj a toronyba.', 'dim'));
    put('team', ...nodes);
  }
