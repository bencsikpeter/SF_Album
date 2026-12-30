  // ---------- Harcszimulátor ----------
  // Kasztonként: főtulajdonság (0 erő, 1 ügyesség, 2 intelligencia), életszorzó, fegyverszorzó,
  // sebzésszorzó, sebzéscsökkentés plafonja és szorzója, kitérés/hárítás esélye.
  const CLASSES = [null,
    { name: 'Harcos', main: 0, hp: 5, wpn: 2, dmg: 1, red: 50, redMul: 1, skip: 0.25 },
    { name: 'Mágus', main: 2, hp: 2, wpn: 4.5, dmg: 1, red: 10, redMul: 1, skip: 0 },
    { name: 'Felderítő', main: 1, hp: 4, wpn: 2.5, dmg: 1, red: 25, redMul: 1, skip: 0.5 },
    { name: 'Orgyilkos', main: 1, hp: 4, wpn: 2, dmg: 0.625, red: 25, redMul: 1, skip: 0.5 },
    { name: 'Harci mágus', main: 0, hp: 5, wpn: 2, dmg: 1, red: 10, redMul: 5, skip: 0 },
    { name: 'Berserker', main: 0, hp: 4, wpn: 2, dmg: 1.25, red: 50, redMul: 0.5, skip: 0 },
    { name: 'Démonvadász', main: 1, hp: 4, wpn: 2.5, dmg: 1, red: 50, redMul: 1, skip: 0 },
    { name: 'Druida', main: 2, hp: 5, wpn: 4.5, dmg: 1 / 3, red: 25, redMul: 1, skip: 0.35 },
    { name: 'Bárd', main: 2, hp: 2, wpn: 4.5, dmg: 1.125, red: 25, redMul: 2, skip: 0 },
    { name: 'Nekromanta', main: 2, hp: 4, wpn: 4.5, dmg: 5 / 9, red: 10, redMul: 2, skip: 0 },
    { name: 'Paladin', main: 0, hp: 6, wpn: 2, dmg: 0.833, red: 45, redMul: 1, skip: 0.3 },
    { name: 'Pestisdoktor', main: 1, hp: 4, wpn: 2, dmg: 1.25, red: 10, redMul: 2, skip: 0.2 },
    { name: 'Vérhajlító', main: 0, hp: 4, wpn: 2, dmg: 1, red: 25, redMul: 1, skip: 0 },
  ];
  const [WARRIOR, MAGE, SCOUT, ASSASSIN, BATTLEMAGE, BERSERKER, DEMONHUNTER, DRUID, BARD, NECROMANCER, PALADIN, PLAGUEDOCTOR, BLOODWEAVER] =
    Array.from({ length: 13 }, (_, i) => i + 1);
  // Kasztpárok külön szorzója: támadó -> { védő: szorzó }
  const PAIR_MUL = {
    [MAGE]: { [PALADIN]: 1.5 },
    [BATTLEMAGE]: { [BLOODWEAVER]: 1.2 },
    [DRUID]: { [DEMONHUNTER]: 1.15, [MAGE]: 4 / 3 },
    [BARD]: { [PLAGUEDOCTOR]: 1.05 },
    [PALADIN]: { [MAGE]: 1.5 },
    [PLAGUEDOCTOR]: { [DEMONHUNTER]: 1.065 },
    [BLOODWEAVER]: { [ASSASSIN]: 1.1, [BERSERKER]: 1.1, [MAGE]: 1.25 },
  };

  // Harcos: { cls, lvl, attrs: [erő, ügy, int, áll, szer], hp, armor, w1, w2, block, res: [tűz, jég, villám],
  //           group, glad, first, crit, boss }; fegyver: { min, max, rune: -1..2, val }
  const reduction = (def, att, max) =>
    att.cls === MAGE ? 0 : CLASSES[def.cls].redMul * Math.min(max, def.armor / att.lvl) / 100;
  const critChance = (f, o, cap, bonus) => Math.min(cap, bonus + (f.attrs[4] * 2.5) / o.lvl / 100);

  function weaponRange(f, o, second) {
    const c = CLASSES[f.cls];
    const w = second ? f.w2 : f.w1;
    let min = 1;
    let max = 2;
    if (f.lvl > 10 && !f.boss) {
      const hand = (f.cls === ASSASSIN ? (second ? 1.25 : 0.875) : 0.7) * (f.lvl - 9) * c.wpn;
      min = Math.max(1, Math.ceil((hand * 2) / 3));
      max = Math.max(2, Math.round((hand * 4) / 3));
    }
    let mul = 1;
    if (w) {
      if (w.min >= min || w.max >= max) ({ min, max } = w);
      if (w.rune >= 0) mul += (1 - Math.min(75, o.res[w.rune]) / 100) * (Math.min(60, w.val) / 100);
    }
    const own = f.attrs[c.main];
    mul *= 1 + Math.max(own / 2, own - o.attrs[c.main] / 2) / 10;
    mul *= (1 + f.group / 100) * (1 - reduction(o, f, CLASSES[o.cls].red));
    mul *= classDamage(f, o) * (PAIR_MUL[f.cls]?.[o.cls] ?? 1);
    return { min: min * mul, max: max * mul };
  }
  const classDamage = (f, o) =>
    CLASSES[f.cls].dmg + (f.cls === NECROMANCER && o.cls === DEMONHUNTER ? 0.1 : 0);

  // Egy harcos állandó adatai egy adott ellenféllel szemben.
  function prepare(f, o) {
    const crit = 2 + (f.crit ? 0.05 : 0) + 0.11 * Math.max(0, f.glad - o.glad);
    const vsMage = o.cls === MAGE;
    const base = classDamage(f, o);
    // Különleges állapot: sebzésbónusz, hárítás, kritikus bónusz / plafon / esélybónusz, kapott sebzés szorzója
    const state = (bonus, skip, critBonus = 0, cap = 0.5, chance = 0, recv = 1) => ({
      dmg: (base + bonus) / base, skip: vsMage ? 0 : skip, crit: ((2 + critBonus) * crit) / 2,
      chance: critChance(f, o, cap, chance), recv, heal: false,
    });
    const skip = f.cls === WARRIOR ? f.block / 100 : CLASSES[f.cls].skip;
    const p = { f, cls: f.cls, max: f.hp, w1: weaponRange(f, o, false), vsMage, normal: state(0, skip) };
    switch (f.cls) {
      case ASSASSIN:
        p.w2 = weaponRange(f, o, true);
        break;
      case BATTLEMAGE:
        p.fireball = vsMage ? 0 : Math.min(Math.ceil(o.hp / 3), Math.ceil(f.hp * 0.05 * CLASSES[o.cls].hp));
        break;
      case DRUID:
        p.rage = state(0, 0, 4, 0.75, 0.1);
        break;
      case BARD:
        p.songs = [0.2, 0.4, 0.6].map((v) => ({ ...p.normal, dmg: 1 + v, crit: (crit + 1 + v) / (1 + v) }));
        break;
      case NECROMANCER:
        p.minions = [state(0.25, 0), state(1, 0, 0.5, 0.6, 0.1), state(0, 0.25)];
        break;
      case PALADIN: {
        const recv = (1 - reduction(f, o, 20)) / (1 - reduction(f, o, 45));
        p.stances = [state(0, 0.3), { ...state(-0.265, 0.5), heal: true }, state(0.42, 0.25, 0, 0.5, 0, recv)];
        break;
      }
      case PLAGUEDOCTOR:
        p.throwing = state(-0.2, 0.2);
        p.poison = [state(-0.9, 0.35), state(-0.55, 0.5), state(-0.2, 0.65)];
        break;
      case BLOODWEAVER:
        p.dagger = state(-0.5, 0);
        p.scythe = state(1.1, 0.3);
        p.revived = state(0, 0.3);
        break;
    }
    return p;
  }

  const rnd = Math.random;
  let turn = 0;
  let dodged = false; // az utolsó ütést kivédték-e
  const rage = () => 1 + turn++ / 6;

  function reset(p) {
    p.hp = p.max;
    p.state = p.cls === PALADIN ? p.stances[0] : p.normal;
    p.deaths = 0;
    p.chain = 0;
    p.swoop = 0.15;
    p.angry = false;
    p.songAge = 4;
    p.songLeft = 0;
    p.minion = -1;
    p.left = 0;
    p.revives = 0;
    p.stance = 0;
    p.stacks = 0;
  }

  // Igazat ad vissza, ha a célpont életben maradt.
  function hit(a, b, weapon, mul = 1, swoop = false, dodgeable = true) {
    const s = a.state;
    let dmg = rage() * (rnd() * (1 + (weapon.max - weapon.min) * s.dmg) + weapon.min * s.dmg) * mul;
    dodged = dodgeable && rnd() < b.state.skip;
    if (rnd() < s.chance) {
      // A lecsapás bónusza kritikusnál összeadódik, nem szorzódik.
      dmg = swoop ? (dmg / mul) * (s.crit + mul - 1) : dmg * s.crit;
    }
    dmg = Math.trunc(dmg * b.state.recv);
    if (dodged) {
      if (b.cls === DRUID && b.state === b.normal) b.angry = true;
      if (b.state.heal) b.hp += Math.min(Math.max(0, b.max - b.hp), dmg * 0.3);
      return true;
    }
    b.chain = 0;
    b.hp -= dmg;
    return b.hp > 0 || revive(b, a);
  }

  function revive(p, by) {
    if (by.cls === MAGE) return false;
    if (p.cls === DEMONHUNTER && rnd() < 0.44 - 0.11 * p.deaths) {
      p.hp = p.max * Math.max(0.1, 0.9 - 0.1 * p.deaths);
      p.deaths++;
      turn++;
      return true;
    }
    if (p.cls === BLOODWEAVER && !p.deaths) {
      p.hp = Math.ceil(p.max * (0.4 + 0.1 * p.stacks));
      p.stacks = 0;
      p.deaths = 1;
      p.state = p.revived;
      turn++;
      return true;
    }
    return false;
  }

  function act(a, b) {
    if (a.vsMage && a.cls !== ASSASSIN && a.cls !== DRUID) return hit(a, b, a.w1);
    switch (a.cls) {
      case ASSASSIN:
        return hit(a, b, a.w1) && hit(a, b, a.w2);
      case DRUID:
        a.state = a.angry ? a.rage : a.normal;
        a.angry = false;
        if (!a.vsMage && a.state === a.normal && rnd() < a.swoop) {
          a.swoop = Math.min(0.5, a.swoop + 0.05);
          if (!hit(a, b, a.w1, (1 / 3 + 0.8) * 3, true)) return false;
        }
        return hit(a, b, a.w1);
      case BARD: {
        if (++a.songAge >= 4) {
          const roll = rnd();
          const level = roll < 0.25 ? 0 : roll < 0.75 ? 1 : 2;
          a.state = a.songs[level];
          a.songLeft = level === 2 ? 4 : 3;
          a.songAge = 0;
        }
        const alive = hit(a, b, a.w1);
        if (a.songLeft && !--a.songLeft) a.state = a.normal;
        return alive;
      }
      case NECROMANCER: {
        if (a.minion >= 0) {
          a.state = a.normal;
          if (!hit(a, b, a.w1)) return false;
        } else if (rnd() < 0.5) {
          turn++;
          a.minion = Math.floor(rnd() * 3);
          a.left = [3, 2, 4][a.minion];
          a.revives = a.minion === 0 ? 1 : 0;
        } else {
          return hit(a, b, a.w1);
        }
        a.state = a.minions[a.minion];
        const alive = hit(a, b, a.w1);
        if (--a.left <= 0) {
          if (a.revives && rnd() < 0.5) {
            a.left = 1;
            a.revives--;
          } else {
            a.minion = -1;
            a.state = a.normal;
          }
        }
        return alive;
      }
      case PALADIN:
        if (rnd() < 0.5) a.state = a.stances[(a.stance = (a.stance + 1) % 3)];
        return hit(a, b, a.w1);
      case PLAGUEDOCTOR: {
        if (a.left) {
          const deaths = b.deaths;
          if (!hit(a, b, a.w1, 1, false, false)) return false;
          if (b.deaths === deaths) a.state = a.normal;
          const alive = hit(a, b, a.w1);
          a.state = --a.left ? a.poison[a.left - 1] : a.normal;
          return alive;
        }
        if (rnd() >= 0.5) return hit(a, b, a.w1);
        a.state = a.throwing;
        const alive = hit(a, b, a.w1);
        if (!dodged) {
          a.left = 3;
          a.state = a.poison[2];
        }
        return alive;
      }
      case BLOODWEAVER:
        if (a.deaths) {
          if (rnd() >= 0.5) return hit(a, b, a.w1);
          a.state = a.scythe;
          const alive = hit(a, b, a.w1);
          a.state = a.revived;
          return alive;
        }
        if (!hit(a, b, a.w1)) return false;
        if (rnd() < 0.3) {
          a.hp = Math.trunc(a.hp * 0.9);
          a.stacks = Math.min(3, a.stacks + 1);
          a.state = a.dagger;
          const alive = hit(a, b, a.w1);
          a.state = a.normal;
          return alive;
        }
        return true;
      default:
        return hit(a, b, a.w1);
    }
  }

  /** Győzelmi esély (0–1) `me` szemszögéből. */
  function winChance(me, enemy, fights = 400) {
    const pa = prepare(me, enemy);
    const pb = prepare(enemy, me);
    let wins = 0;
    for (let i = 0; i < fights; i++) {
      reset(pa);
      reset(pb);
      if (duel(pa, pb)) wins++;
    }
    return wins / fights;
  }

  /** Egy harc a két előkészített fél között; igaz, ha az első nyert. */
  function duel(pa, pb) {
    turn = 0;
    const [fa, fb] = [pa.f.first, pb.f.first];
    let [a, b] = fa === fb ? (rnd() < 0.5 ? [pa, pb] : [pb, pa]) : fa ? [pa, pb] : [pb, pa];
    for (const [x, y] of [[a, b], [b, a]]) {
      if (x.cls !== BATTLEMAGE) continue;
      turn++;
      y.hp -= x.fireball;
      if (y.hp <= 0) revive(y, x);
    }
    while (a.hp > 0 && b.hp > 0) {
      if (b.cls === BERSERKER && !b.vsMage && b.chain < 14 && rnd() < 0.5) {
        b.chain++;
        turn++;
      } else {
        act(a, b);
      }
      [a, b] = [b, a];
    }
    return pa.hp > 0;
  }

  /** Egymás után küzdő csapat esélye egy ellenféllel szemben, akinek az életereje nem töltődik vissza. */
  function gauntlet(team, foe, fights) {
    const pairs = team.map((f) => [prepare(f, foe), prepare(foe, f)]);
    let wins = 0;
    for (let i = 0; i < fights; i++) {
      let hp = foe.hp;
      let deaths = 0;
      for (const [pu, pf] of pairs) {
        reset(pu);
        reset(pf);
        Object.assign(pf, { hp, deaths });
        if (duel(pu, pf)) {
          wins++;
          break;
        }
        ({ hp, deaths } = pf);
      }
    }
    return wins / fights;
  }
