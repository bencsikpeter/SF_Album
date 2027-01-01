// ==UserScript==
// @name         SF Album segítő
// @namespace    sf-album-helyi
// @version      2.11.0
// @description  Albumcélpontok, győzelmi esélyek és személyre szabott teendők a Shakes & Fidgethez.
// @match        https://sfgame.net/*
// @match        https://*.sfgame.net/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==

// Alapból csak olvassa a játékhoz amúgy is megérkező válaszokat. Minden adat a böngészőben marad.
// Két kivétel van: a „Lista letöltése” gomb egy nyilvános játékoslistát tölt le (nem a játékszerverről), a bekapcsolt automata
// albumtámadás (87-tamadas.js) pedig ugyanezt a listát tölti le, valamint ranglistát és profilokat néz meg és támad a játékszerveren.
// Az album- és tárgyformátum forrása: github.com/the-marenga/sf-api (MIT).
(() => {
  'use strict';
  if (window.__sfAlbum) return;

  const VERSION = '2.11.0';

  // ---------- Album: pozíció <-> tárgy ----------
  const EPIC = 50;
  const ITEM_LEN = 19;
  // [első pozíció, vége (nem tartozik bele), tárgytípus, kaszt vagy -1]; felváltva sima / epikus
  const SECTIONS = [
    [801, 1011, 8, -1], [1011, 1051, 8, -1], [1051, 1211, 9, -1], [1211, 1251, 9, -1],
    [1251, 1325, 10, -1], [1325, 1365, 10, -1],
    [1365, 1665, 1, 0], [1665, 1705, 1, 0], [1705, 1805, 2, 0], [1805, 1845, 2, 0],
    [1845, 1945, 3, 0], [1945, 1985, 3, 0], [1985, 2085, 4, 0], [2085, 2125, 4, 0],
    [2125, 2225, 5, 0], [2225, 2265, 5, 0], [2265, 2365, 6, 0], [2365, 2405, 6, 0],
    [2405, 2505, 7, 0], [2505, 2545, 7, 0],
    [2545, 2645, 1, 1], [2645, 2685, 1, 1], [2685, 2785, 3, 1], [2785, 2825, 3, 1],
    [2825, 2925, 4, 1], [2925, 2965, 4, 1], [2965, 3065, 5, 1], [3065, 3105, 5, 1],
    [3105, 3205, 6, 1], [3205, 3245, 6, 1], [3245, 3345, 7, 1], [3345, 3385, 7, 1],
    [3385, 3485, 1, 2], [3485, 3525, 1, 2], [3525, 3625, 3, 2], [3625, 3665, 3, 2],
    [3665, 3765, 4, 2], [3765, 3805, 4, 2], [3805, 3905, 5, 2], [3905, 3945, 5, 2],
    [3945, 4045, 6, 2], [4045, 4085, 6, 2], [4085, 4185, 7, 2], [4185, 4225, 7, 2],
  ];
  const TYPE_NAMES = ['', 'fegyver', 'pajzs', 'mellvért', 'cipő', 'kesztyű', 'sisak', 'öv', 'amulett', 'gyűrű', 'talizmán'];

  const posByItem = new Map();
  const typeByPos = new Map();
  SECTIONS.forEach(([start, end, type, cls], i) => {
    const epic = i % 2 === 1;
    for (let pos = start; pos < end; pos++) {
      const rel = pos - start + 1;
      // Páncéloknál az epikus sáv 10. és 11. helye nem létezik.
      if (epic && type >= 3 && type <= 7 && (rel === 10 || rel === 11)) continue;
      const model = epic ? rel + 49 : type === 10 ? rel : Math.ceil(rel / 5);
      if (!epic && model >= EPIC) continue;
      const color = epic || type === 10 ? 1 : ((rel - 1) % 5) + 1;
      posByItem.set(`${type}/${cls}/${model}/${color}`, pos);
      typeByPos.set(pos, (epic ? 'epikus ' : '') + TYPE_NAMES[type]);
    }
  });

  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  function itemPos(f) {
    const type = num(f[0]) & 0xff;
    if (type < 1 || type > 10) return null;
    const raw = num(f[3]) & 0xffff;
    const model = raw % 1000;
    const cls = type <= 7 ? Math.floor(raw / 1000) : -1;
    let color = 1;
    if (model < EPIC && type !== 10) {
      let sum = 0;
      for (let i = 5; i <= 12; i++) sum += num(f[i]);
      color = (sum % 5) + 1;
    }
    return posByItem.get(`${type}/${cls}/${model}/${color}`) ?? null;
  }

  function parseEquipment(value) {
    const f = value.split('/');
    const out = new Set();
    for (let i = 0; i + 4 <= f.length; i += ITEM_LEN) {
      const pos = itemPos(f.slice(i, i + ITEM_LEN));
      if (pos !== null) out.add(pos);
    }
    return [...out];
  }

  function parseBook(value) {
    const b64 = value.split('/')[0].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = atob(b64);
    const owned = new Set();
    for (let i = 0; i < bytes.length; i++) {
      const byte = bytes.charCodeAt(i);
      for (let bit = 0; bit < 8; bit++) {
        const pos = i * 8 + bit + 1;
        if (byte & (0x80 >> bit) && typeByPos.has(pos)) owned.add(pos);
      }
    }
    return owned;
  }

  function parseResponse(text) {
    const out = {};
    for (const part of text.replace(/^[^a-zA-Z]+/, '').replace(/\|+$/, '').split('&')) {
      const i = part.indexOf(':');
      if (i < 1) continue;
      out[part.slice(0, i).split(/[.(]/)[0].toLowerCase()] = part.slice(i + 1);
    }
    return out;
  }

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
  // ---------- Fényvilági kazamaták ----------
  // Forrás: sf-api (MIT). Sor: név, kaszt, szint, erő, ügy, int, áll, szer, élet, min, max, páncél[, rúna, érték, ellenállások]; null: saját tükörképed
  const DUNGEONS = [
    [0,"Megszentségtelenített Katakombák",[["Kísértet",2,10,48,52,104,77,47,1694,29,52,65],["Harapós korcs",1,12,120,68,59,101,51,6565,14,28,429],["Élőholt",1,14,149,78,69,124,65,9300,18,34,555],["Alattomos vámpír",3,16,84,195,83,131,94,8908,27,48,304],["Éji hullarabló",1,18,214,101,89,169,93,16055,25,44,768],["Óriáspók",2,22,97,99,303,198,137,9108,71,118,178],["Istentelen szerzetes",1,26,359,135,122,260,142,35100,36,64,1175],["Voodoo mester",2,30,126,130,460,279,193,17298,97,161,264],["Albínó patkány",1,40,614,207,191,445,238,91225,54,96,1947],["A Sötétség Ura",3,50,221,847,213,561,292,114444,86,152,1127]]],
    [1,"Glória bányái",[["Hegyi oroszlán",3,20,101,264,101,174,119,14616,35,59,404],["Köpőkobra",1,24,317,126,117,238,130,29750,34,59,1083],["Pokoli menyasszony",1,28,393,138,125,284,152,41180,40,69,1324],["Ronda kobold",3,34,143,554,144,303,216,42420,64,99,751],["Kőóriás",1,38,592,178,162,398,195,77610,58,90,1710],["Szürke kentaur",2,44,191,190,780,411,259,36990,142,244,388],["Kőtroll",1,48,744,243,230,563,246,137935,69,123,2354],["Gonosztaurusz",3,56,250,960,240,680,345,155040,92,161,1400],["Undorító démon",3,66,300,1160,290,880,420,235840,102,176,1650],["Tűzokádó",1,70,1240,385,360,960,340,340800,85,144,3500]]],
    [2,"Gnark romjai",[["Csatornapatkány",3,32,155,486,161,276,205,36432,58,96,670],["Poros denevér",3,36,141,602,149,344,230,50912,60,109,744],["Terrortarantella",3,42,205,726,224,403,247,69316,71,126,960],["Szürke vízköpő",1,46,768,215,183,539,249,126665,65,116,2182],["Alattomos csirkefogó",1,54,920,265,240,640,260,176000,69,128,2700],["Felbőszült farkas",3,60,270,1040,260,760,375,185440,96,167,1500],["Gonosz zsivány",1,64,1120,340,315,840,310,273000,79,138,3200],["Barnamedve",3,76,350,1360,340,1080,495,332640,112,191,1900],["Vadkan",1,86,1560,505,480,1280,420,556800,101,160,4300],["Zsiványvezér",1,90,1640,535,510,1360,440,618800,105,164,4500]]],
    [3,"A Gégemetsző-barlang",[["Víziglompf",3,52,230,880,220,601,315,127412,88,155,1300],["Zsivány hüllő",3,58,260,1000,250,720,360,169920,94,164,1450],["Erőszakos rabló",1,62,1080,325,300,800,300,252000,77,136,3100],["Árnyigátor",1,68,1200,370,345,920,330,317400,83,142,3400],["John Nightingale kalóz",1,74,1320,415,390,1040,360,390000,89,148,3700],["Aljas nyúlszörny",3,82,380,1480,370,1200,540,398400,118,200,2050],["Gégemetsző",1,84,1520,490,465,1240,410,527000,99,158,4200],["Véresorrú kalóz",1,96,1760,580,555,1480,470,717800,111,170,4800],["Polip",3,102,480,1880,470,1600,690,659200,138,230,2550],["Kalózvezér",3,110,520,2040,510,1760,750,781440,146,242,2750]]],
    [4,"A Smaragdpikkely-oltár",[["Csörgőkobra",3,72,330,1280,320,1000,465,292000,108,185,1800],["Darabolós hüllő",3,78,360,1400,350,1120,510,353920,114,194,1950],["Morgó raptor",3,80,370,1440,360,1160,525,375840,116,197,2000],["Mocsári harcos",3,88,410,1600,400,1320,585,469920,124,209,2200],["Zöld rex",1,94,1720,565,540,1440,460,684000,109,168,4700],["Dzsungelskorpió",3,100,470,1840,460,1560,675,630240,136,227,2500],["Mocsári sárkány",1,108,2000,670,645,1720,530,937400,123,182,5400],["Mocsári gorgó",2,114,520,540,2200,1760,775,404800,287,433,1140],["Mérgező sárkány",1,122,2280,775,750,2000,600,1230000,137,196,6100],["Hüllőkirály",3,130,620,2440,610,2160,900,1131840,166,272,3250]]],
    [5,"A Fertőző Fa",[["A fertőző fa",1,92,1680,550,525,1400,450,651000,107,166,4600],["Mocsári hullarabló",3,98,460,1800,450,1520,660,601920,134,224,2450],["Veszett farkas",2,104,470,490,2000,1560,700,327600,267,408,1040],["Nyálkás trutymó",3,106,500,1960,490,1680,720,719040,142,236,2650],["Zöldes kobold",3,118,560,2200,550,1920,810,913920,154,254,2950],["Fertőzött barnamedve",1,124,2320,790,765,2040,610,1275000,139,198,6200],["Zöld gnoll",3,128,610,2400,600,2120,885,1093920,164,269,3200],["Mocsári csámcsogó",2,136,630,650,2640,2200,940,602800,331,488,1360],["Erdei gorilla",3,144,690,2720,680,2440,1005,1415200,180,293,3600],["Rettenetes mérgező kobold",3,150,720,2840,710,2560,1050,1546240,186,302,3750]]],
    [6,"A Lávafolyam",[["Tűzskorpió",3,112,530,2080,520,1800,765,813600,148,245,2800],["Tűzokádó sárkány",3,116,550,2160,540,1880,795,879840,152,251,2900],["Lávatrutymó",2,120,550,570,2320,1880,820,454960,299,448,1200],["Tűzglompf",1,126,2360,805,780,2080,620,1320800,141,200,6300],["Tigris",1,134,2520,865,840,2240,660,1512000,149,208,6700],["Pokoli küklopsz",1,138,2600,895,870,2320,680,1612400,153,212,6900],["Tűzelementál",2,142,660,680,2760,2320,985,663520,343,503,1420],["Lávaóriás",1,146,2760,955,930,2480,720,1822800,161,220,7300],["Óriássárkány",1,148,2800,970,945,2520,730,1877400,163,222,7400],["A vulkán szelleme",1,170,3240,1135,1110,2960,840,2530800,185,244,8500]]],
    [7,"A Fagyott Vér Temploma",[["Jeti",1,132,2480,850,825,2200,650,1463000,147,206,6600],["Fekete fantom",3,140,670,2640,660,2360,975,1331040,176,287,3500],["Hidegsárkány",1,154,2920,1015,990,2640,760,2046000,169,228,7700],["Hóoroszlán",3,158,760,3000,750,2720,1110,1729920,194,314,3950],["Fagyigátor",3,164,790,3120,780,2840,1155,1874400,200,323,4100],["Földönkívüli",2,168,790,810,3280,2840,1180,959920,395,568,1680],["Az őrület sárkánya",1,172,3280,1150,1125,3000,850,2595000,187,246,8600],["Szürkületi idegen",3,180,870,3440,860,3160,1275,2287840,216,347,4500],["Másvilágbéli",2,185,875,895,3620,3180,1305,1182960,429,610,1850],["Gyilkológép",2,200,950,970,3920,3480,1410,1398960,459,646,2000]]],
    [8,"Az Őrület Piramisa",[["Barlangi küklopsz",1,152,2880,1000,975,2600,750,1989000,167,226,7600],["Homokvihar",2,156,730,750,3040,2600,1090,816400,371,538,1560],["Pokolbéli idegen",3,160,770,3040,760,2760,1125,1777440,196,317,4000],["Nagylábú jeti",1,162,3080,1075,1050,2800,800,2282000,177,236,8100],["Mocsári nimfa",2,166,780,800,3240,2800,1165,935200,391,563,1660],["Savanyoszaurusz",1,174,3320,1165,1140,3040,860,2660000,189,248,8700],["Rettenetes démon",3,176,850,3360,840,3080,1245,2180640,212,341,4400],["Rózsaszín nyúlszörny",3,178,860,3400,850,3120,1260,2233920,214,344,4450],["Piros gnoll",2,190,900,920,3720,3280,1340,1252960,439,622,1900],null]],
    [9,"A Fekete Koponya Erőd",[["Sötét lovas",3,205,995,3940,985,3660,1450,3015840,241,387,5125],["Pokoli denevér",1,210,4040,1420,1395,3760,1010,3966800,225,285,10500],["Szörnyűséges nyúlszörny",1,215,4140,1455,1430,3860,1030,4168800,230,290,10750],["Éjtroll",1,220,4240,1490,1465,3960,1050,4375800,235,295,11000],["Párduc",3,225,1095,4340,1085,4060,1590,3670240,261,419,5625],["Emberevő",3,230,1120,4440,1110,4160,1625,3843840,266,427,5750],["Szürke sárkány",2,235,1125,1145,4620,4180,1655,1972960,529,730,2350],["Fekete koponya harcos",1,240,4640,1630,1605,4360,1130,5253800,255,315,12000],["A sötétség sárkánya",1,245,4740,1665,1640,4460,1150,5485800,260,320,12250],["A fekete koponya lovagja",1,250,4840,1700,1675,4560,1170,5722800,265,325,12500]]],
    [10,"A borzalom cirkusza",[["Happy Slappy a bohóc",1,255,4940,1735,1710,4660,1190,5964800,270,340,12750],["A vak késdobáló",3,260,1270,5040,1260,4760,1835,4969440,306,489,6500],["Törpenövésű gnóm",1,265,5140,1805,1780,4860,1230,6463800,280,370,13250],["A szakállas hölgy",1,270,5240,1840,1815,4960,1250,6720800,285,385,13500],["Az őrült zsonglőr",2,275,1325,1345,5420,4980,1935,2748960,609,941,2625],["Sziámi ikrek",3,280,1370,5440,1360,5160,1975,5799840,346,549,7000],["Bronko, a mókamester",1,285,5540,1945,1920,5260,1310,7521800,300,430,14250],["A kígyótestű ember",3,290,1420,5640,1410,5360,2045,6239040,366,579,7250],["Misztikus madam",2,295,1425,1445,5820,5380,2075,3184960,649,1081,2725],["Beppo, a terrorbohóc",1,300,5840,2050,2025,5560,1370,8367800,315,475,15000]]],
    [11,"A pokol",[["Nyughatatlan lélek",2,305,1475,1495,6020,5580,2145,3414960,669,1151,2775],["Őrjöngő lélek",2,310,1500,1520,6120,5680,2180,3532960,679,1186,2800],["Öreg lélek",1,315,6140,2155,2130,5860,1430,9258800,330,520,15750],["Kiállhatatlan",3,320,1570,6240,1560,5960,2255,7652640,426,669,8000],["Lélekrabló",2,325,1575,1595,6420,5980,2285,3898960,709,1291,2875],["Ostoros",1,330,6440,2260,2235,6160,1490,10194800,345,565,16500],["A pokol kutyája",3,335,1645,6540,1635,6260,2360,8413440,456,714,8375],["A Führer szemétdombja",1,340,6640,2330,2305,6360,1530,10843800,355,595,17000],["Az ördög ügyvédje",1,345,6740,2365,2340,6460,1550,11175800,360,610,17250],["Belzebub",1,350,6840,2400,2375,6560,1570,11512800,365,625,17500]]],
    [12,"A 13. szint",[["Sátánka, a Pokolfajzat",1,355,7570,2655,2630,7290,1716,12976200,401,734,19325],["Henrik, a Tündéri",2,360,1970,1990,8000,7560,2838,5458320,867,1844,3270],["Villám, a Bugyirabló",1,365,8290,2908,2882,8010,1860,14658300,438,842,21125],["Gáspár van Bélszing",2,370,2160,2180,8760,8320,3104,6173440,943,2110,3460],["Übü, az Ügyfélszolg-állat",1,375,9340,3275,3250,9060,2070,17032800,490,1000,23750],["Könyörtelen Kristóf",3,380,2682,10690,2672,10410,3812,15864840,871,1336,13562],["Ali, a számolgatós",2,385,2888,2908,11670,11230,4122,8669560,1234,3128,4187],["Frici, a Vállalkozó",1,390,12540,4395,4370,12260,2710,23968300,650,1480,31750],["Buzogányos Buci",1,395,13540,4745,4720,13260,2910,26254800,700,1630,34250],["Kalapács Józsi",1,400,16840,5900,5875,16560,3570,33202800,865,2125,42500]]],
    [13,"Easteros",[["Robert Borotheon",1,310,6040,2120,2095,5760,1410,8956800,325,505,15500],["Balos Lennister",1,320,6240,2190,2165,5960,1450,9565800,335,535,16000],["Petyr, a strigó",2,330,3200,3240,13040,12160,4640,8049920,719,1326,2900],["Hordor",1,340,13280,4660,4610,12720,3060,21687600,355,595,17000],["Drogo, a félelmetes",1,350,13680,4800,4750,13120,3140,23025600,365,625,17500],["Rőt Lassúféreg",2,360,5910,5970,24000,22680,8514,16374960,867,1844,3270],["Anyakirályné",3,370,6540,26040,6510,25200,9327,37396800,670,1035,11050],["Kiskutyus",1,380,22000,7200,7000,31230,7020,59493152,420,700,19000],["A lovagló Hegység",1,390,35000,11800,12000,49040,8000,95873200,440,820,21000],["Joffrey, a kölyökzsarnok",2,400,8500,8500,32000,65920,12000,52867840,900,2050,3400]]],
    [15,"A Mágia Ősi Iskolája",[["Ékesszóló süveg",3,250,1400,11000,1400,62251,4500,62500000,600,650,6900],["Savanyú Argus",1,257,9722,2404,2426,61769,4764,79681525,280,788,9838],["Bolyhos barát",3,265,1550,11290,1560,64309,4800,68425000,682,728,6990],["A. van Szemrehányó",3,272,1965,12320,1980,67738,5940,73970000,466,990,7790],["Lötyi Loki",2,280,3869,3865,12249,71166,7662,39995055,764,1928,2887],["Gyilkos Pillantás",3,287,4465,12440,4430,81788,7960,94220000,703,817,6880],["Gyilkos Csók",3,295,3910,12980,3850,81356,7970,96325000,402,1168,8580],["Az aranytojás őre",1,302,14874,3132,1986,91512,8022,138640080,564,676,15563],["Kedves óriás",1,310,14470,5540,5569,112080,10197,174284400,446,946,16283],["Pedigrés Rosszfiú",2,317,5911,4338,12174,112080,8540,71282875,1027,2061,3056]]],
    [16,"Hemorridor",[["Warglovas Ork",1,200,8800,1120,1120,28000,3600,28140000,684,1155,10000],["Troll Trió",1,213,8069,1995,2014,36296,3954,38836720,728,1230,10650],["A Kircsi",2,228,1333,1333,9709,37840,4128,17330720,1752,2960,2280],["Szmollam",3,242,1749,10965,1762,40940,5287,39793680,1034,1748,6050],["Má' megint pókok",3,258,3559,11269,3559,45315,7049,46946340,1102,1862,6450],["Fő ork",1,273,11818,4209,4209,51395,7562,70411150,932,1575,13650],["Bezog",3,289,3832,12720,3773,53410,7811,61955600,1232,2085,7225],["Parázs",2,305,3163,3163,15023,58878,8102,36033336,2340,3960,3050],["Nazgulok... Nazgulokok?",5,319,14904,5706,5736,90190,10503,115443200,1088,1840,15950],["Tavi Szörny",3,333,6207,12783,6207,73553,8967,98266808,1420,2400,8325]]],
    [18,"Viking istenek",[["Heimdall",1,210,8000,2000,2000,41289,4000,43560000,728,1230,10500,1,30,5,60,5],["Valkűrök",1,240,10965,1762,12000,46214,5000,55687500,840,1440,12000,2,30,10,10,60],["Hél",2,270,4000,4000,11500,57963,7500,31416000,2126,3645,2700,0,30,30,30,30],["Thor",1,305,15000,3500,3500,66243,8000,101351250,1067,1830,15250,2,30,15,15,60],["Odin",1,330,12500,6000,6000,83048,9000,137445000,1155,1980,16500,0,40,60,25,25],["Loki",4,360,6500,18500,6500,94140,11500,135938000,1575,2700,9000,1,45,40,40,40],["Ymir",6,390,22500,6500,6500,91714,10500,143440000,1365,2340,19500,1,45,20,60,20],["Midgard-kígyó",3,420,10500,22500,10500,126395,15500,212850000,1837,3150,10500,2,50,50,50,50],["Fenrir-farkas",6,455,29500,7000,7000,128997,16000,235290000,1592,2730,22750,2,55,50,50,50],["Surtr",6,500,38500,10500,10500,176922,23000,354552000,1750,3000,25000,0,60,60,30,30]]],
    [19,"Olümposz-hegy",[["Éneklő szirének",2,210,2000,2000,8000,125118,4000,52800000,630,1266,2100,1,30,5,60,5],["Polüphémosz, a küklopsz",1,240,12000,4000,4000,155602,5000,187500000,320,640,12000,2,35,10,10,60],["Cerberus",3,270,6000,16000,6000,185978,6000,201600000,450,900,6750,0,35,60,30,30],["Medúza",2,305,8000,8000,20000,216176,7000,132300000,920,1830,3050,1,40,20,60,20],["Athéné",2,330,10000,10000,24000,246526,8000,163200000,1000,1990,3300,0,40,60,25,25],["Herkules",1,360,28000,12000,12000,276731,10000,499500000,480,960,18000,2,45,40,40,40],["Arész",1,390,32000,14000,14000,306905,11000,600000000,520,1050,19500,0,45,60,60,60],["Poszeidón",3,420,16000,36000,16000,337055,12000,567600000,700,1400,10500,1,50,60,60,60],["Hadész",3,455,28000,40000,28000,382401,13000,697500000,760,1520,11375,0,60,60,60,60],["Zeusz",2,500,33333,33333,44444,458084,15000,459000000,1500,3000,5000,2,60,60,60,60]]],
    [20,"Sötét Hasonmások Fogadója",[["Táncoló gomba",2,410,7000,7000,20000,12165,4000,10000000,1400,2300,2050],["Dezertált városőr",1,420,24000,8500,8500,14252,5000,30000000,650,1050,10500],["Csömörös csapos",1,430,29000,10000,10000,11601,6000,25000000,650,1100,10750],["Cserbenhagyó csaló",3,440,12000,35000,12000,19841,7500,35000000,850,1400,5500],["Brutálkovács",1,450,42000,15000,15000,4435,9000,10000000,700,1150,11250],["Bolond boszorkány",2,460,18000,18000,50000,27115,11000,25000000,1550,2600,2300],["Baljós boltos",3,470,21000,60000,21000,18577,13000,35000000,900,1450,5875],["Alávaló Abawuwu",2,480,25000,25000,72000,51975,15000,50000000,1600,2700,2400],["Koponyahasító Shakes",1,490,86000,30000,30000,12220,19000,30000000,750,1250,12250],["Félelemkeltő Fidget",2,500,35000,35000,90000,49900,21000,50000000,1700,2800,2500]]],
    [21,"Sárkánykincs",[["Nem túl fürge sárkány",3,210,3100,6200,3100,18957,3100,16000000,540,790,10800,0,25,25,0,0],["Aranysárkány tüzes szemű pillantással",1,213,6560,3280,3280,19159,3280,20500000,552,802,11040,2,25,0,0,25],["A sárkmárok csábító anyja",2,216,3460,3460,6920,57604,3460,25000000,564,814,11280,2,25,0,0,25],["Élőholt szauruszmaradvány",3,219,3640,7280,3640,33523,3640,29500000,576,826,11520,1,25,0,25,0],["Shenlong",3,222,3820,7640,3820,38117,3820,34000000,588,838,11760,0,25,25,0,0],["Bébisárkány",3,225,4000,8000,4000,42588,4000,38500000,600,850,12000,2,25,0,0,25],["Újévi sárkány",1,228,8360,4180,4180,37555,4180,43000000,612,862,12240,2,25,0,0,25],["Elszabadult kedvenc",1,231,8720,4360,4360,40948,4360,47500000,624,874,12480,0,25,25,0,0],["Öntudatos sárkány",3,234,4540,9080,4540,55319,4540,52000000,636,886,12720,1,25,0,25,0],["Feldühített anyasárkány",2,240,4900,4900,9800,126556,4900,61000000,660,910,13200,1,25,0,25,0]]],
    [22,"Rémségek háza",[["Evőeszközfej",2,240,4900,4900,9800,126556,4900,61000000,660,910,13200,1,25,0,25,0],["Koncepciós bizonyíték",1,243,10160,5080,5080,53689,5080,65500000,672,922,13440,2,25,0,0,25],["Drakula",1,246,10520,5260,5260,56680,5260,70000000,684,934,13680,2,25,0,0,25],["A telefonbetyárkodás mestere",1,249,10880,5440,5440,59600,5440,74500000,696,946,13920,0,25,25,0,0],["Szeretetreméltó ikrek",3,252,5620,11240,5620,78063,5620,79000000,708,958,14160,1,25,0,25,0],["Barátságos csatornabohóc",2,255,5800,5800,11600,163086,5800,83500000,720,970,14400,0,25,25,0,0],["A terapeuta babája",3,258,5980,11960,5980,84942,5980,88000000,732,982,14640,2,25,0,0,25],["A legrosszabb rémálmod",2,261,6160,6160,12320,176527,6160,92500000,744,994,14880,0,25,25,0,0],["A szomszéd mészáros",2,264,6340,6340,12680,183019,6340,97000000,756,1006,15120,0,25,25,0,0],["Tévécsaj",3,270,6700,13400,6700,97786,6700,106000000,780,1030,15600,1,25,0,25,0]]],
    [23,"Harmadik ligás szuperhősök",[["Ezerütéses fickó",2,280,7300,7300,14600,215302,7300,121000000,820,1070,16400,2,25,0,0,25],["Mr. Röntgen",1,283,14960,7480,7480,88380,7480,125500000,832,1082,16640,2,25,0,0,25],["Klotyófigyelő",3,286,7660,15320,7660,113240,7660,130000000,844,1094,16880,1,25,0,25,0],["Vasalóember",1,289,15680,7840,7840,92759,7840,134500000,856,1106,17120,0,25,25,0,0],["Esőember",3,292,8020,16040,8020,118601,8020,139000000,868,1118,17360,1,25,0,25,0],["Láthatatlan nő",1,295,16400,8200,8200,96959,8200,143500000,880,1130,17600,2,25,0,0,25],["Cukorkaember",3,298,8380,16760,8380,123746,8380,148000000,892,1142,17840,2,25,0,0,25],["Koffein kapitány",2,301,8560,8560,17120,252483,8560,152500000,904,1154,18080,0,25,25,0,0],["Feledékeny ököl",2,304,8740,8740,17480,257377,8740,157000000,916,1166,18320,0,25,25,0,0],["Hétfő kapitány",3,310,9100,18200,9100,133441,9100,166000000,940,1190,18800,1,25,0,25,0]]],
    [24,"Gyerekkori hősök dodzsója",[["Varázslatos iskoláslány",1,313,18560,9280,9280,108599,9280,170500000,952,1202,19040,2,25,0,0,25],["Hasonmások mestere",1,316,18920,9460,9460,110410,9460,175000000,964,1214,19280,0,25,25,0,0],["Barátságos, segítőkész környékbeli",2,319,9640,9640,19280,280469,9640,179500000,976,1226,19520,1,25,0,25,0],["Diák Shinigami",1,322,19640,9820,9820,113932,9820,184000000,988,1238,19760,1,25,0,25,0],["Reménybeli nyomozó",2,325,10000,10000,20000,289110,10000,188500000,1000,1250,20000,2,25,0,0,25],["Gumikalóz",3,328,10180,20360,10180,146657,10180,193000000,1012,1262,20240,2,25,0,0,25],["Kisállatkiképző",2,331,10360,10360,20720,297440,10360,197500000,1024,1274,20480,0,25,25,0,0],["Mókamester Joseph",2,334,10540,10540,21080,301493,10540,202000000,1036,1286,20720,0,25,25,0,0],["Pokolbéli idegen",1,337,21440,10720,10720,122189,10720,206500000,1048,1298,20960,1,25,0,25,0],["Hamiskártyás",2,340,10900,10900,21800,309384,10900,211000000,1060,1310,21200,2,25,0,0,25]]],
    [25,"Szörnybarlang",[["Delip",1,480,66000,35000,35000,224532,35000,540000000,1900,2150,36600,2,25,0,0,25],["Szőrös vőlegény",2,483,35750,35750,67350,567149,35750,549000000,1915,2165,36960,1,25,0,25,0],["Monster truck",3,486,36500,68700,36500,286448,36500,558000000,1930,2180,37320,2,25,0,0,25],["Nudista óriás",1,489,70050,37250,37250,231429,37250,567000000,1945,2195,37680,0,25,25,0,0],["Pillecukor-emberke",2,492,38000,38000,71400,584178,38000,576000000,1960,2210,38040,1,25,0,25,0],["Homokozóféreg",1,495,72750,38750,38750,235887,38750,585000000,1975,2225,38400,0,25,25,0,0],["Hurráoptimista",3,498,39500,74100,39500,297595,39500,594000000,1990,2240,38760,2,25,0,0,25],["Háromfejű sárkányisten",3,501,40250,80500,40250,300299,40250,603000000,2005,2255,39120,0,25,25,0,0],["Dühös óriásszaurusz",1,504,82000,41000,41000,242376,41000,612000000,2020,2270,39480,1,25,0,25,0],["A berlini szcéna szörnye",1,510,85000,42500,42500,246575,42500,630000000,2050,2300,40200,0,25,25,0,0]]],
    [26,"Cselszövések Városa",[["Gonosz Jégcsapvitéz",3,410,8720,34720,8680,33600,12436,55238400,670,1035,11050],["Brygitte",2,420,11100,11200,45000,42800,15940,36037600,967,2194,3520],["Hóharcos és Árnyékfarkas",1,430,45800,16060,15935,44400,10170,95682000,481,973,23300],["Vörös Asszony",3,440,11800,47000,11750,45600,16805,80438400,742,1143,11950],["Fiús Brienne",1,450,57840,20280,20130,56160,12780,126640800,505,1045,24500],["Ramsay, a szégyentelen",1,460,59280,20784,20634,57600,13068,132768000,517,1081,25100],["Arctalan",2,470,15120,15240,61200,58560,21648,55163520,1087,2614,3820],["Gonosz Törpe",2,480,18060,18200,73080,70000,25844,67340000,1111,2698,3880],["A védelmező",1,490,74200,26012,25837,72240,16254,177349200,553,1189,26900],["Éghetetlen",3,500,19040,75880,18970,73920,27055,148135680,886,1359,13750]]],
    [27,"A Mágia Iskolája expressz",[["Bűnbánatlan Bűnbánó",2,325,3221,3221,16577,98864,8964,64459325,861,2433,4215],["A Kiválasztott (és Ron)",2,332,6128,6057,17028,124629,10905,83003160,1291,2101,4350],["Tramplipor",2,340,5151,5237,18553,132189,12130,90152560,992,2508,3603],["Pítipatki",3,347,5875,20170,5870,121149,9320,168640000,540,1440,11820],["Ördögi Doloresz",2,355,5650,5744,19876,147084,12519,104723805,1557,2133,4145],["Kellemetlenül Örökéletű Inferus",1,362,19163,9228,9077,168717,13359,306222260,490,1182,20672],["Bestiális Bella",2,370,7773,7772,19358,157518,13191,116878630,1451,2357,4268],["Aranyvérű Lucius",2,377,5774,5775,24520,166342,13751,125754360,1592,2386,4743],["Cukimukkeroló",3,385,12400,29300,12600,245745,18640,379430000,848,2092,15790],["Tudnodkéneki...",2,400,8447,8378,30585,237313,18375,190324700,1910,2950,5035]]],
    [28,"Hamuhegy",[["Balrog Bözsi",5,348,17737,3446,3446,82644,9591,115370675,1186,2008,17400],["Uruk Ulászló",1,362,18561,6602,6602,83598,11886,151730370,1234,2088,18100],["Kígyónyelvű Pusmogó",2,377,5718,5813,20594,88667,13464,67032252,2892,4890,3770],["Szomorú Szamovár",4,392,6639,22792,6633,81699,10532,128430828,1670,2822,9800],["Olifánt Idomár",2,408,6497,6606,22857,99498,14397,81389364,3128,5290,4080],["Holtak Serege",1,424,22421,10797,10620,112800,15630,239700000,1446,2442,21200],["Banyapók",3,440,9250,23036,9250,108665,15697,191685060,1874,3168,11000],["A Kilencek főmuftija",5,456,29669,6988,6988,145850,16639,266613800,1554,2628,22800],["Bauron Bendője",1,474,36039,15498,15498,160331,22927,380786125,1616,2730,18700],["A Nekromanta",1,500,38231,10473,10474,158088,22969,396010440,1704,2880,25000]]],
    [29,"A Playa főhadiszállása",[["Thesi, a Terror",3,410,7080,20200,7050,18210,4280,29937240,1298,3188,10250],["Peter, a Karóba Húzó",1,420,24240,8490,8460,20030,5130,42163150,1246,3061,21000],["Gert, a Görény",2,430,10150,10180,29080,22030,6150,18989860,3364,8264,4300],["Leander, a Hazugságok Atyja",1,440,34890,12210,12180,24230,7380,53427150,1794,4408,22000],["Hannah, a Halálhozó",2,450,14610,14650,41860,26650,8850,24038300,4844,11902,4500],["Alex, a Mélység Angyala",1,460,50230,17580,17530,29310,10620,67559550,2584,6348,23000],["Jan, a Hacker",1,470,60270,21090,21030,32240,12740,75925200,3101,7618,23500],["Négykarú Peter ",1,480,72320,25300,25230,35460,15280,85281300,3721,9142,24000],["A Művész, Akit Korábban Andreasnak Hívtak",3,490,30360,86780,30270,39000,18330,76596000,5581,13712,12250],["Marv, a Kisebbik Gonosz",2,500,36430,36320,104130,42900,21990,42985800,12055,29617,5000]]],
    [30,"Kiképzőtábor",[["Karton Krisz",2,1,5,5,10,10,5,50,null,null,10],["Madárijesztő Márkó",2,2,10,10,20,20,10,120,null,null,20],["Hintaló Henrik",3,3,15,30,15,30,15,480,null,null,75],["Amortizált Aba",1,4,40,20,20,40,20,1000,null,null,200],["Bádog Bob",1,5,50,25,25,50,25,1500,null,null,250],["Lángoló Lajcsi",2,6,30,30,60,60,30,840,null,null,60],["Repülő Rémi",3,7,35,70,35,70,35,2240,null,null,175],["Dan, a Dinnye",1,8,80,40,40,80,40,3600,null,null,400],["Körfűrészes Kara",3,9,40,80,40,90,45,3600,null,null,225],["Univerzális Ubul",2,10,40,40,80,100,50,2200,null,null,100]]],
    [32,"Retró pixellegendák játékterme",[["Nyamm-nyamm Man",3,495,52850,106820,52850,307125,27825,609336000,2123,2341,26880,0,25,25,0,0],["Kresselő Bandika, a bumm",1,500,112000,56000,56000,315000,28700,789075000,1750,1925,27300,0,25,25,0,0],["Poligonszegény Lara",3,501,56455,113435,56455,316418,28875,635366340,2196,2415,27384,0,25,25,0,0],["Alakváltó fejvadász",2,504,57820,57820,117740,320670,29400,323876700,4001,4394,27636,2,25,0,0,25],["Felsorakozott betolakodók",2,506,58730,58730,120610,323505,29750,328034070,4032,4426,27804,2,25,0,0,25],["Kék sürgesün",3,512,61460,129220,61460,332010,30800,681284520,2293,2511,28308,2,25,0,0,25],["Bombadömper",2,516,63280,63280,134960,337680,31500,349161120,4190,4583,28644,0,25,25,0,0],["Vándorló harcművész",1,521,142135,65555,65555,344768,32375,899843175,1897,2072,29064,0,25,25,0,0],["Sasszemű résvadász",2,526,67830,67830,149310,351855,33250,370855170,4347,4741,29484,1,25,0,25,0],["Konzolkirály",1,536,163660,72380,72380,366030,35000,982790550,2002,2177,30324,1,25,0,25,0]]],
    [33,"A Szerverszoba",[["Robert, a pihepuha regressziós",3,516,58760,125320,58760,313560,29250,648442080,2161,2365,26598,1,25,0,25,0],["Égető Fülöp",2,521,60873,60873,131983,320142,30063,334228248,3965,4329,26988,0,25,25,0,0],["Patrick, a pedáns gyúrógép",1,527,139978,63408,63408,328040,31038,866024280,1801,1963,27456,0,25,25,0,0],["Rongyláb Simon",3,531,65098,145308,65098,333305,31688,709271976,2284,2486,27768,1,25,0,25,0],["DarkwingDang, az árnyékmoderátor",1,538,154635,68055,68055,342518,32825,923084663,1872,2035,28314,2,25,0,0,25],["Json, a fényhozó",2,540,68900,68900,157300,345150,33150,373452300,4241,4608,28470,0,25,25,0,0],["Taha, az Ultra Instinct ereje",1,544,162630,70590,70590,350415,33800,954880875,1911,2074,28782,1,25,0,25,0],["Klaas, a kódfutamok ura",1,548,167960,72280,72280,355680,34450,976341600,1937,2100,29094,2,25,0,0,25],["KevOps, az újraindító",3,551,74198,172283,74198,361385,34938,797936976,2463,2665,29328,0,25,25,0,0],["Florian, a kolosszális minőségmenedzser",2,558,81705,81705,183885,382883,36075,428062635,4739,5105,29874,0,25,25,0,0]]],
    [34,"Élőholtvadászok műhelye",[["Időutazó Ash",1,537,169812,74916,74916,377946,36180,1016674740,2066,2246,31277,2,25,0,0,25],["Posztapokaliptikus mozaikcsalád",1,539,172764,75852,75852,380862,36540,1028327400,2081,2261,31450,0,25,25,0,0],["Feledékeny bosszúálló angyal",3,544,78192,180144,78192,388152,37440,846171360,2646,2871,31882,0,25,25,0,0],["Alukard véreb",2,546,79128,79128,183096,391068,37800,427828392,4795,5200,32055,2,25,0,0,25],["Számszeríjas mocis",1,550,189000,81000,81000,396900,38520,1093459500,2160,2340,32400,0,25,25,0,0],["Bőrfixált halálkufár",3,556,88128,200016,88128,417312,39600,929771136,2863,3088,32918,1,25,0,25,0],["Gyűlölettől Tallahassee cowboy",1,559,205524,91692,91692,427518,40140,1197050400,2354,2534,33178,2,25,0,0,25],["Napimádó mészáros",1,564,214704,97632,97632,444528,41040,1255791600,2462,2642,33610,0,25,25,0,0],["Pirkadati gengsztertesók",3,570,104760,225720,104760,464940,42120,1061922960,3240,3465,34128,1,25,0,25,0],["Nyalókás pomponcsaj",2,577,113076,113076,238572,488754,43380,564999624,6172,6577,34733,2,25,0,0,25]]],
    [35,"Retró tévélegendák",[["A trópusi sziget nyomozója",3,558,84219,189543,84219,394664,37185,882467586,2714,2923,30793,0,25,25,0,0],["Bójás életmentő",3,560,86430,192960,86430,400995,37520,899832780,2764,2974,30954,1,25,0,25,0],["Galaktikus szőrszálhasogató",2,564,90852,90852,199794,413658,38190,467433540,5155,5533,31276,2,25,0,0,25],["Szőrös potyás",2,570,97485,97485,210045,432653,39195,494089155,5427,5805,31758,0,25,25,0,0],["Egy rém rendetlen nőszemély",1,576,220296,104118,104118,451647,40200,1303001595,2533,2700,32240,1,25,0,25,0],["X-trém nyomozópáros",1,583,232256,111857,111857,473808,41373,1383519360,2673,2841,32803,2,25,0,0,25],["Abszolút csapatjátékos",1,589,242507,118490,118490,492803,42378,1453767375,2794,2961,33286,0,25,25,0,0],["Barkácskalapács pajtás",3,595,125123,252758,125123,511797,43383,1220124048,3644,3853,33768,1,25,0,25,0],["Igazságosztó MI-versenyző",2,597,127334,127334,256175,518129,43718,619681686,6649,7025,33929,2,25,0,0,25],["Univerzális ezermester",3,604,133062,270144,133062,534861,44890,1294363620,3819,4029,34492,0,25,25,0,0]]],
    [36,"A Tárgyaló",[["Phil, a számok bírája",2,579,120263,120263,252338,516207,45563,598800120,6532,6953,36360,1,25,0,25,0],["Jane, a UXterminátor",1,583,259988,125213,125213,530382,46313,1548715440,2993,3180,36720,2,25,0,0,25],["Renke, a szabályrabló",1,589,271463,132638,132638,551645,47438,1627351275,3128,3315,37260,0,25,25,0,0],["Ben, a káoszvizionárius",2,591,135113,135113,275288,558732,47813,661538688,7139,7560,37440,1,25,0,25,0],["Nina, a szövegzsarnok",3,602,147600,297450,147600,594675,49875,1434356100,4248,4481,38430,2,25,0,0,25],["Khira, a koordinátor",1,604,302400,148950,148950,598725,50250,1811143125,3420,3608,38610,0,25,25,0,0],["Juuri, a száműző",2,609,152325,152325,314775,608850,51188,742797000,7821,8244,39060,1,25,0,25,0],["Nico, a backend szörnyeteg",1,614,327150,155700,155700,618975,52125,1903348125,3533,3720,39510,2,25,0,0,25],["Kira, a kávékódoló",3,617,157725,334575,157725,625050,52688,1545123600,4458,4693,39780,0,25,25,0,0],["Kampányok királynői",2,621,160425,160425,344475,633150,53438,787638600,8125,8548,40140,1,25,0,25,0]]],
  ];

  // ---------- Torony, árnyékvilág, Forgószél ----------
  // Forrás: sf-tools (HafisCZ) és sf-api adattáblák, a nevek a játék magyar szövegei. Sor: mint a DUNGEONS-nál, a végén szükség esetén hárítás. Szám: saját tükörkép ezen a szinten.
  const TOWER = [
    ["Az Életre Kelt Sütiember",1,200,4194,1697,1665,15940,2589,16019700,268,536,15000,-1,0,0,0,0,0],
    ["Piásharang, a Zöld Tündér",2,202,1714,1678,4242,16140,2622,6552840,610,1218,3030],
    ["Pléhtrubadúr",3,204,1730,4292,1695,16328,2654,13388960,342,682,9180],
    ["Ártalmatlan Plüssmackó",1,206,4340,1746,1715,16512,2690,17089920,276,552,15450,-1,0,0,0,0,0],
    ["Virágszálina",1,208,4385,1763,1733,16712,2726,17464040,279,557,15600,-1,0,0,0,0,0],
    ["Fogtündér",2,210,1782,1747,4434,16896,2757,7130112,634,1266,3150],
    ["A Rút Csirke",1,212,4482,1794,1766,17100,2790,18211500,284,568,15900,-1,0,0,0,0,0],
    ["Harci Smukkos Kismadár",2,214,1812,1786,4529,17284,2822,7432120,646,1290,3210],
    ["Jószándékú Tündérke",2,216,1828,1800,4578,17484,2858,7588056,651,1301,3240],
    ["Trükkös Csalóka",1,218,4627,1846,1818,17680,2890,19359600,292,584,16350,-1,0,0,0,0,0],
    ["Éneklő Gombóc",2,220,1861,1835,4674,17860,2926,7894120,663,1325,3300],
    ["A Kesztyűbáb",2,222,1878,1854,4722,18064,2957,8056544,670,1338,3330],
    ["Vigyorgó Macska",1,224,4771,1898,1869,18240,2991,20520000,300,600,16800,-1,0,0,0,0,0],
    ["Nagyravágyó Béka",1,226,4820,1909,1887,18440,3027,20929400,303,605,16950,-1,0,0,0,0,0],
    ["Pinokkizé",1,228,4870,1928,1907,18620,3060,21319900,306,610,17100,-1,0,0,0,0,0],
    ["3x3 Kívánság",2,230,1943,1921,4916,18824,3094,8696688,694,1386,3450],
    ["Tintás Tomi",1,232,4964,1962,1940,19020,3126,22158300,311,621,17400,-1,0,0,0,0,0],
    ["Dotty Kansasból",3,234,1977,5012,1956,19204,3160,18051760,392,784,10530],
    ["Az Utolsó Léghajító",1,236,5059,1993,1975,19392,3198,22979520,316,632,17700,-1,0,0,0,0,0],
    ["A Nyúl és a Sün",3,238,2009,5109,1990,19584,3230,18722304,399,797,10710],
    ["Holger Nilsson",1,240,5157,2024,2009,19780,3262,23834900,322,642,18000,-1,0,0,0,0,0],
    ["A Vidám Kísértet",1,242,5206,2043,2028,19960,3295,24251400,324,648,18150,-1,0,0,0,0,0],
    ["Vérpirosszka",1,244,5252,2058,2042,20160,3330,24696000,327,653,18300,-1,0,0,0,0,0],
    ["Hókelyhecske",1,246,5302,2077,2061,20360,3362,25144600,330,658,18450,-1,0,0,0,0,0],
    ["Csillagpénz",2,248,2090,2078,5348,20544,3398,10230912,747,1493,3720],
    ["Miss Gyufa",3,250,2109,5398,2098,20728,3430,20810912,419,837,11250],
    ["Jégkockakirálynő",3,252,2139,5448,2128,20944,3476,21195328,422,842,11340],
    ["Rosszul Nevelt Srácok",1,254,5498,2173,2162,21160,3522,26979000,340,680,19050,-1,0,0,0,0,0],
    ["Bárányka és Hali",1,256,5549,2207,2198,21356,3567,27442460,343,685,19200,-1,0,0,0,0,0],
    ["Szamár Hamár",1,258,5596,2241,2228,21572,3613,27935740,346,690,19350,-1,0,0,0,0,0],
    ["A Tolvaj és a Majma",1,260,5646,2275,2263,21792,3657,28438560,348,696,19500,-1,0,0,0,0,0],
    ["Alice Csodakórságban",2,262,2306,2296,5694,21992,3705,11567792,790,1578,3930],
    ["Pentenyúl",1,264,5744,2340,2331,22204,3751,29420300,354,706,19800,-1,0,0,0,0,0],
    ["Az Örökifjú Péter",1,266,5796,2377,2362,22412,3794,29920020,356,712,19950,-1,0,0,0,0,0],
    ["Az Ostoba Hercegnő",1,268,5846,2405,2396,22628,3840,30434660,359,717,20100,-1,0,0,0,0,0],
    ["Az Örömfüggő",3,270,2442,5894,2430,22828,3885,24745552,452,904,12150],
    ["Anasztázia Rubljovka",3,272,2472,5945,2465,23044,3934,25164048,455,909,12240],
    ["Haszontalan Haszonállatok",1,274,5995,2507,2498,23264,3975,31988000,367,733,20550,-1,0,0,0,0,0],
    ["Záptojás Tóbiás",1,276,6046,2538,2531,23452,4022,32481020,370,738,20700,-1,0,0,0,0,0],
    ["Állszakáll Király",1,278,6092,2572,2566,23668,4069,33016860,372,744,20850,-1,0,0,0,0,0],
    ["A Homokember",2,280,2609,2597,6144,23872,4113,13416064,843,1685,4200],
    ["Jani vagy Pali?",2,282,2638,2632,6195,24088,4161,13633808,850,1698,4230],
    ["Madárijesztő",1,284,6245,2671,2668,24292,4203,34616100,380,760,21300,-1,0,0,0,0,0],
    ["Tükrös Bolond",3,286,2704,6293,2700,24508,4252,28135184,479,957,12870],
    ["Három Kismalac",3,288,2738,6346,2731,24716,4294,28571696,482,962,12960],
    ["Szerencsés Lúd",1,290,6396,2770,2765,24924,4340,36264420,388,776,21750,-1,0,0,0,0,0],
    ["Együgyű Csirketolvaj",3,292,2806,6442,2802,25132,4386,29454704,488,976,13140],
    ["Baba Jaga",2,294,2841,2832,6492,25344,4431,14952960,886,1770,4410],
    ["Merlin",2,296,2870,2867,6543,25556,4479,15180264,891,1781,4440],
    ["Romleó és Julika",1,298,6593,2905,2902,25764,4523,38517180,399,797,22350,-1,0,0,0,0,0],
    ["A Pásztornak Álcázott Herceg",1,300,6640,2937,2932,25976,4569,39093880,402,802,22500,-1,0,0,0,0,0],
    ["Újraelosztó Robin",3,302,2974,6711,2971,26224,4610,31783488,506,1010,13590],
    ["Ali, Szezám Őre",1,304,6776,3010,3013,26464,4654,40357600,407,813,22800,-1,0,0,0,0,0],
    ["Az Új Ruhába Bújt Császár",2,306,3048,3053,6840,26728,4697,16410992,922,1842,4590],
    ["Tökfej",1,308,6906,3089,3091,26964,4741,41659380,412,824,23100,-1,0,0,0,0,0],
    ["Kancsi és Puliszka",1,310,6973,3121,3132,27220,4784,42327100,415,829,23250,-1,0,0,0,0,0],
    ["Pákosztos Medve",1,312,7040,3160,3173,27456,4828,42968640,418,834,23400,-1,0,0,0,0,0],
    ["Pókerhantás",3,314,3196,7105,3212,27708,4875,34912080,526,1050,14130],
    ["A Legyek Mészárosa",2,316,3236,3250,7173,27948,4914,17719032,951,1901,4740],
    ["Hamupityóka",1,318,7240,3270,3291,28196,4958,44972620,426,850,23850,-1,0,0,0,0,0],
    ["A Csodálatos Dzsinn",1,320,7303,3309,3331,28448,5005,45659040,428,856,24000,-1,0,0,0,0,0],
    ["Bronykorica",1,322,7370,3348,3368,28692,5043,46337580,431,861,24150,-1,0,0,0,0,0],
    ["Hulla Anyó",1,324,7436,3382,3409,28944,5088,47034000,434,866,24300,-1,0,0,0,0,0],
    ["Lepraklón",3,326,3422,7501,3448,29184,5132,38172672,546,1090,14670],
    ["Rabló Hopsenplopó",1,328,7567,3458,3487,29436,5177,48422220,439,877,24600,-1,0,0,0,0,0],
    ["A Félszeg Oroszlán",1,330,7634,3495,3528,29696,5217,49146880,442,882,24750,-1,0,0,0,0,0],
    ["Bűverejű Aquirella",3,332,3532,7700,3567,29936,5262,39874752,555,1109,14940],
    ["A Hercig Herceg",2,334,3568,3609,7768,30188,5305,20225960,1006,2010,5010],
    ["B. O. Farkas",1,336,7833,3609,3645,30424,5347,51264440,450,898,25200,-1,0,0,0,0,0],
    ["Farkas Péter",1,338,7900,3641,3687,30676,5392,51995820,452,904,25350,-1,0,0,0,0,0],
    ["Gyönyörű Hercegnő",1,340,7967,3680,3728,30912,5436,52704960,455,909,25500,-1,0,0,0,0,0],
    ["Rettenthetetlen Kósza",1,342,8031,3717,3764,31168,5480,53453120,458,914,25650,-1,0,0,0,0,0],
    ["Fehér és Vörös, Míg a Világ Pörög",2,344,3756,3805,8100,31408,5522,21671520,1035,2069,5160],
    ["A Barátságos Hóember",1,346,8167,3790,3844,31656,5566,54923160,463,925,25950,-1,0,0,0,0,0],
    ["Parszifal",1,348,8229,3829,3886,31908,5611,55679460,466,930,26100,-1,0,0,0,0,0],
    ["Hukk Barát",1,350,8297,3868,3923,32152,5651,56426760,468,936,26250,-1,0,0,0,0,0],
    ["Arthur Király",1,352,8541,3976,4007,33072,5767,58372080,471,941,26400,-1,0,0,0,0,0],
    ["Izomagyú Sigi",1,354,8787,4088,4093,33976,5881,60307400,474,946,26550,-1,0,0,0,0,0],
    ["Pöttyös Dudás",3,356,4199,9029,4175,34896,5997,49831488,595,1189,16020],
    ["Az Ózi Brigád",1,358,9274,4313,4256,35824,6107,64304080,479,957,26850,-1,0,0,0,0,0],
    ["„Tökmag” John",1,360,9996,4642,4556,38556,6534,69593584,482,962,27000,-1,0,0,0,0,0],
    ["A Húsvéti Nyúl",1,362,10761,4999,4877,41494,6989,75311608,484,968,27150,-1,0,0,0,0,0],
    ["Mézes Macek",1,364,11583,5380,5213,44629,7466,81447928,487,973,27300,-1,0,0,0,0,0],
    ["Shörek",1,366,12460,5781,5578,47979,7980,88041464,490,978,27450,-1,0,0,0,0,0],
    ["Macika",1,368,13397,6214,5967,51532,8525,95076544,492,984,27600,-1,0,0,0,0,0],
    ["A Forrás Koboldja",2,370,6418,6128,13843,53237,8757,39501856,1114,2226,5550],
    ["Három Éhes Medve",1,372,14300,6631,6299,54963,8990,102505992,498,994,27900,-1,0,0,0,0,0],
    ["A Hét Túsz",1,374,14765,6840,6470,56701,9233,106314376,500,1000,28050,-1,0,0,0,0,0],
    ["A Hét Törpe",1,376,15233,7059,6649,58485,9478,110244224,503,1005,28200,-1,0,0,0,0,0],
    ["A Tiszteletre Méltó Sárkányölő",1,378,15716,7280,6822,60298,9716,114264712,506,1010,28350,-1,0,0,0,0,0],
    ["Aranypottyantó Szamár",1,380,16203,7500,7006,62140,9973,118376704,508,1016,28500,-1,0,0,0,0,0],
    ["Borsószámláló",1,382,16700,7728,7191,64001,10226,122561912,511,1021,28650,-1,0,0,0,0,0],
    ["Vidám Sárkány",1,384,17199,7960,7373,65912,10492,126880600,514,1026,28800,-1,0,0,0,0,0],
    ["Kócos Jani",1,386,17717,8198,7566,67861,10748,131311032,516,1032,28950,-1,0,0,0,0,0],
    ["Jég Papa",1,388,18240,8432,7757,69809,11021,135778512,519,1037,29100,-1,0,0,0,0,0],
    ["Álompár",1,390,18766,8678,7954,71816,11296,140400288,522,1042,29250,-1,0,0,0,0,0],
    ["A Három Szellem",1,392,19306,8927,8151,73848,11569,145111328,524,1048,29400,-1,0,0,0,0,0],
    ["Csipkerozika",1,394,19856,9175,8354,75919,11850,149940032,527,1053,29550,-1,0,0,0,0,0],
    ["Nanobot Kása",1,396,20412,9432,8563,78007,12138,154843888,530,1058,29700,-1,0,0,0,0,0],
    ["Ligetéke",1,398,20977,9686,8768,80151,12429,159901248,532,1064,29850,-1,0,0,0,0,0],
  ];
  const SHADOW = [
    [0,"Megszentségtelenített Katakombák",[["Kísértet",2,172,825,894,1788,7282,808,2519572,4152,8304,65],["Harapós korcs",1,174,1740,986,855,8052,739,7045500,1867,3733,429,-1,0,0,0,0,21],["Élőholt",1,176,1873,980,867,8569,817,7583565,1888,3776,555,-1,0,0,0,0,23],["Alattomos vámpír",3,178,934,2169,923,8014,1045,5738024,2387,4773,304],["Éji hullarabló",1,180,2140,1010,890,9295,930,8411975,1931,3861,768,-1,0,0,0,0,24],["Óriáspók",2,182,802,819,2506,9009,1133,3297294,4392,8784,178],["Istentelen szerzetes",1,184,2540,955,863,10120,1004,9361000,1973,3947,1175],["Voodoo mester",2,186,781,806,2852,9510,1196,3556740,4488,8976,264],["Albínó patkány",1,188,2885,972,897,11500,1118,10867500,2016,4032,1947],["A Sötétség Ura",3,190,839,3218,809,11720,1109,8954080,2547,5093,1127]]],
    [1,"Glória bányái",[["Hegyi oroszlán",3,192,969,2534,969,9185,1142,7090820,2573,5147,404],["Köpőkobra",1,194,2562,1018,945,10576,1050,10311600,2080,4160,1083],["Pokoli menyasszony",1,196,2751,966,875,10934,1064,10769990,2101,4203,1324],["Ronda kobold",3,198,832,3226,838,9702,1257,7722792,2653,5307,751],["Kőóriás",1,200,3115,936,852,11517,1026,11574585,2144,4288,1710],["Szürke kentaur",2,202,876,872,3580,10373,1189,4211438,4872,9744,388],["Kőtroll",1,204,3162,1032,977,13156,1045,13484900,2187,4373,2354],["Gonosztaurusz",3,206,919,3531,882,13756,1269,11389968,2760,5520,1400],["Undorító démon",3,208,945,3655,913,15252,1323,12750672,2787,5573,1650],["Tűzokádó",1,210,3720,1155,1080,15840,1020,16711200,2251,4501,3500]]],
    [2,"Gnark romjai",[["Csatornapatkány",3,212,1026,3219,1066,10054,1358,8566008,2840,5680,670],["Poros denevér",3,214,838,3578,885,11242,1367,9668120,2867,5733,744],["Terrortarantella",3,216,1054,3733,1152,11396,1270,9891728,2893,5787,960],["Szürke vízköpő",1,218,3639,1018,867,14047,1180,15381465,2336,4672,2182],["Alattomos csirkefogó",1,220,3748,1079,977,14338,1059,15843490,2357,4715,2700],["Felbőszült farkas",3,222,999,3848,962,15466,1387,13795672,2973,5947,1500],["Gonosz zsivány",1,224,3920,1190,1102,16170,1085,18191250,2400,4800,3200],["Barnamedve",3,226,1040,4044,1011,17660,1471,16035280,3027,6053,1900],["Vadkan",1,228,4135,1338,1272,18662,1113,21367990,2443,4885,4300],["Zsiványvezér",1,230,4191,1367,1303,19112,1124,22074360,2464,4928,4500]]],
    [3,"A Gégemetsző-barlang",[["Víziglompf",3,232,1026,3926,981,14746,1405,13743272,3107,6213,1300],["Zsivány hüllő",3,234,1048,4034,1008,15972,1452,15013680,3133,6267,1450],["Erőszakos rabló",1,236,4110,1237,1141,16748,1141,19846380,2528,5056,3100],["Árnyigátor",1,238,4200,1295,1207,17710,1155,21163450,2549,5099,3400],["John Nightingale kalóz",1,240,4281,1345,1264,18546,1167,22347930,2571,5141,3700],["Aljas nyúlszörny",3,242,1121,4367,1091,19476,1593,18930672,3240,6480,2050],["Gégemetsző",1,244,4415,1423,1350,19806,1190,24262350,2613,5227,4200],["Véresorrú kalóz",1,246,4510,1486,1422,20856,1204,25757160,2635,5269,4800],["Polip",3,248,1167,4570,1142,21395,1677,21309420,3320,6640,2550],["Kalózvezér",3,250,1181,4636,1159,22000,1704,22088000,3347,6693,2750]]],
    [4,"A Smaragdpikkely-oltár",[["Csörgőkobra",3,252,1155,4480,1120,19250,1627,19481000,3373,6747,1800],["Darabolós hüllő",3,254,1172,4558,1139,20058,1660,20459160,3400,6800,1950],["Morgó raptor",3,256,1184,4608,1152,20416,1680,20987648,3427,6853,2000],["Mocsári harcos",3,258,1202,4690,1172,21285,1715,22051260,3453,6907,2200],["Zöld rex",1,260,4757,1562,1493,21901,1272,28580804,2784,5568,4700],["Dzsungelskorpió",3,262,1231,4820,1205,22478,1768,23646856,3507,7013,2500],["Mocsári sárkány",1,264,4888,1637,1576,23122,1295,30636650,2827,5653,5400],["Mocsári gorgó",2,266,1213,1260,5133,22583,1808,12059322,6408,12816,1140],["Mérgező sárkány",1,268,5008,1702,1647,24162,1318,32497890,2869,5739,6100],["Hüllőkirály",3,270,1287,5067,1266,24673,1869,26745532,3613,7227,3250]]],
    [5,"A Fertőző Fa",[["A fertőző fa",1,272,4966,1626,1552,22764,1330,31072860,2912,5824,4600],["Mocsári hullarabló",3,274,1286,5032,1258,23370,1845,25707000,3667,7333,2450],["Veszett farkas",2,276,1247,1300,5307,22770,1857,12614580,6648,13296,1040],["Nyálkás trutymó",3,278,1311,5140,1285,24233,1888,27044028,3720,7440,2650],["Zöldes kobold",3,280,1328,5220,1305,25052,1922,28158448,3747,7493,2950],["Fertőzött barnamedve",1,282,5276,1796,1739,25514,1387,36102312,3019,6037,6200],["Zöld gnoll",3,284,1353,5325,1331,25866,1963,29487240,3800,7600,3200],["Mocsári csámcsogó",2,286,1324,1366,5551,25443,1976,14604282,6888,13776,1360],["Erdei gorilla",3,288,1380,5440,1360,26840,2010,31027040,3853,7707,3600],["Rettenetes mérgező kobold",3,290,1392,5490,1372,27220,2030,31684080,3880,7760,3750]]],
    [6,"A Lávafolyam",[["Tűzskorpió",3,292,1381,5422,1355,25806,1994,30244632,3907,7813,2800],["Tűzokádó sárkány",3,294,1393,5474,1368,26202,2014,30918360,3933,7867,2900],["Lávatrutymó",2,296,1356,1406,5722,25504,2022,15149376,7128,14256,1200],["Tűzglompf",1,298,5581,1903,1844,27054,1466,40445728,3189,6379,6300],["Tigris",1,300,5641,1936,1880,27577,1477,41503384,3211,6421,6700],["Pokoli küklopsz",1,302,5689,1958,1903,27924,1488,42304860,3232,6464,6900],["Tűzelementál",2,304,1412,1455,5908,27313,2108,16660930,7320,14640,1420],["Lávaóriás",1,306,5784,2001,1949,28584,1509,43876440,3275,6549,7300],["Óriássárkány",1,308,5827,2018,1966,28842,1519,44560888,3296,6592,7400],["A vulkán szelleme",1,310,5908,2069,2024,29684,1531,46158620,3317,6635,8500]]],
    [7,"A Fagyott Vér Temploma",[["Jeti",1,312,5861,2009,1950,28600,1536,44759000,3339,6677,6600],["Fekete fantom",3,314,1502,5921,1480,29112,2186,36681120,4200,8400,3500],["Hidegsárkány",1,316,5991,2082,2031,29794,1559,47223488,3381,6763,7700],["Hóoroszlán",3,318,1529,6037,1509,30107,2234,38416532,4253,8507,3950],["Fagyigátor",3,320,1541,6087,1521,30476,2253,39131184,4280,8560,4100],["Földönkívüli",2,322,1514,1552,6286,29936,2261,19338656,7752,15504,1680],["Az őrület sárkánya",1,324,6178,2166,2119,31080,1601,50505000,3467,6933,8600],["Szürkületi idegen",3,326,1575,6230,1557,31476,2309,41170608,4360,8720,4500],["Másvilágbéli",2,328,1551,1586,6418,31009,2313,20403922,7896,15792,1850],["Gyilkológép",2,330,1567,1600,6468,31581,2326,20906622,7944,15888,2000]]],
    [8,"Az Őrület Piramisa",[["Barlangi küklopsz",1,332,6290,2184,2129,31229,1638,51996284,3552,7104,7600],["Homokvihar",2,334,1562,1605,6508,30613,2333,20510710,8040,16080,1560],["Pokolbéli idegen",3,336,1617,6384,1596,31878,2362,42971544,4493,8987,4000],["Nagylábú jeti",1,338,6426,2242,2190,32126,1669,54453568,3616,7232,8100],["Mocsári nimfa",2,340,1597,1638,6636,31537,2386,21508234,8184,16368,1660],["Savanyoszaurusz",1,342,6525,2289,2240,32862,1690,56358328,3659,7317,8700],["Rettenetes démon",3,344,1661,6567,1641,33110,2433,45691800,4600,9200,4400],["Rózsaszín nyúlszörny",3,346,1671,6608,1652,33352,2449,46292576,4627,9253,4450],["Piros gnoll",2,348,1648,1685,6813,33038,2454,23060524,8376,16752,1900],350]],
    [9,"A Fekete Koponya Erőd",[["Sötét lovas",3,352,1708,6765,1691,34562,2489,48801544,4707,9413,5125],["Pokoli denevér",1,354,6810,2393,2351,34859,1702,61874724,3787,7573,10500],["Szörnyűséges nyúlszörny",1,356,6855,2409,2367,35150,1705,62742752,3808,7616,10750],["Éjtroll",1,358,6899,2424,2383,35442,1708,63618392,3829,7659,11000],["Párduc",3,360,1752,6944,1736,35728,2544,51591232,4813,9627,5625],["Emberevő",3,362,1762,6988,1747,36008,2557,52283616,4840,9680,5750],["Szürke sárkány",2,364,1742,1773,7156,35607,2563,25993110,8760,17520,2350],["Fekete koponya harcos",1,366,7076,2485,2447,36570,1723,67105952,3915,7829,12000],["A sötétség sárkánya",1,368,7119,2500,2463,36844,1727,67977184,3936,7872,12250],["A fekete koponya lovagja",1,370,7163,2516,2479,37114,1731,68846472,3957,7915,12500]]],
    [10,"A borzalom cirkusza",[["Happy Slappy a bohóc",1,372,7206,2531,2494,37389,1736,69730488,3979,7957,12750],["A vak késdobáló",3,374,1826,7249,1812,37658,2639,56487000,5000,10000,6500],["Törpenövésű gnóm",1,376,7292,2561,2525,37922,1745,71482968,4021,8043,13250],["A szakállas hölgy",1,378,7336,2576,2541,38192,1750,72373840,4043,8085,13500],["Az őrült zsonglőr",2,380,1830,1858,7489,37846,2673,28838652,9144,18288,2625],["Sziámi ikrek",3,382,1869,7421,1855,38714,2694,59309848,5107,10213,7000],["Bronko, a mókamester",1,384,7464,2620,2586,38978,1765,75032648,4107,8213,14250],["A kígyótestű ember",3,386,1890,7507,1876,39237,2721,60738876,5160,10320,7250],["Misztikus madam",2,388,1874,1900,7654,38918,2729,30278204,9336,18672,2725],["Beppo, a terrorbohóc",1,390,7592,2665,2632,39754,1781,77719072,4171,8341,15000]]],
    [11,"A pokol",[["Nyughatatlan lélek",2,392,1895,1921,7737,39440,2756,30999840,9432,18864,2775],["Őrjöngő lélek",2,394,1906,1931,7778,39704,2770,31366160,9480,18960,2800],["Öreg lélek",1,396,7718,2709,2677,40513,1797,80418304,4235,8469,15750],["Kiállhatatlan",3,398,1952,7761,1940,40766,2804,65062536,5320,10640,8000],["Lélekrabló",2,400,1938,1963,7901,40480,2812,32464960,9624,19248,2875],["Ostoros",1,404,7884,2766,2736,41476,1824,83988896,4320,8640,16500],["A pokol kutyája",3,408,2003,7965,1991,41932,2874,68600752,5453,10907,8375],["A Führer szemétdombja",1,412,8046,2823,2793,42383,1854,87520896,4405,8811,17000],["Az ördög ügyvédje",1,416,8127,2851,2821,42840,1868,89321400,4448,8896,17250],["Belzebub",1,420,8208,2880,2850,43296,1884,91138080,4491,8981,17500]]],
    [12,"A 13. szint",[["Sátánka, a Pokolfajzat",1,424,9041,3171,3141,47883,2049,101751376,4533,9067,19325],["Henrik, a Tündéri",2,428,2342,2365,9511,49434,3374,42414372,10296,20592,3270],["Villám, a Bugyirabló",1,432,9811,3441,3411,52140,2201,112883104,4619,9237,21125],["Gáspár van Bélszing",2,436,2545,2568,10322,53922,3657,47127828,10488,20976,3460],["Übü, az Ügyfélszolg-állat",1,440,10958,3842,3813,58465,2428,128915328,4704,9408,23750],["Könyörtelen Kristóf",3,444,3133,12490,3122,66896,4454,119074880,5933,11867,13562],["Ali, a számolgatós",2,448,3360,3383,13579,71868,4796,64537464,10776,21552,4187],["Frici, a Vállalkozó",1,452,14533,5093,5064,78150,3140,177009744,4832,9664,31750],["Buzogányos Buci",1,456,15630,5477,5448,84188,3359,192369584,4875,9749,34250],["Kalapács Józsi",1,460,19366,6785,6756,104742,4105,241430304,4917,9835,42500]]],
    [13,"Easteros",[["Robert Borotheon",1,464,9040,3173,3135,47416,2110,110242200,4960,9920,15500],["Balos Lennister",1,468,9126,3202,3166,47938,2120,112414608,5003,10005,16000],["Petyr, a strigó",2,472,4576,4634,18651,95656,6636,90490576,11352,22704,2900],["Hordor",1,476,18592,6524,6454,97944,4284,233596448,5088,10176,17000],["Drogo, a félelmetes",1,480,18761,6582,6514,98962,4306,238003616,5131,10261,17500],["Rőt Lassúféreg",2,484,7945,8026,32266,167706,11446,162674816,11640,23280,3270],["Anyakirályné",3,488,8625,34344,8586,182798,12301,357552896,6520,13040,11050],["Kiskutyus",1,492,41522,14558,14457,222387,9089,548183936,5259,10517,18500],["A lovagló Hegység",1,496,47500,16500,16000,270000,11000,670950012,5301,10603,19500],["Joffrey, a kölyökzsarnok",2,500,9500,11000,40200,453200,29800,454106400,12024,24048,5500]]],
    [15,"A Mágia Ősi Iskolája",[["Ékesszóló süveg",3,410,8400,66000,8400,285128,27000,468750000,1500,1625,10250],["Savanyú Argus",1,420,58332,14424,14556,283901,28584,597611437,700,1970,21000],["Bolyhos barát",3,430,9300,67740,9360,297673,28800,513187500,1705,1820,10750],["A. van Szemrehányó",3,440,11790,73920,11880,314498,35640,554775000,1165,2475,11000],["Lötyi Loki",2,450,23214,23190,73494,332553,45972,299962912,1910,4820,4500],["Gyilkos Pillantás",3,460,26790,74640,26580,383216,47760,706650000,1757,2042,11500],["Gyilkos Csók",3,470,23460,77880,23100,383459,47820,722437500,1005,2920,11750],["Az aranytojás őre",1,480,89244,18792,11916,432350,48132,1039800600,1410,1690,24000],["Kedves óriás",1,490,86820,33240,33414,532437,61182,1307133000,1115,2365,24500],["Pedigrés Rosszfiú",2,500,35466,26028,73044,533554,51240,534621562,2567,5152,5000]]],
    [16,"Hemorridor",[["Warglovas Ork",1,328,52800,6720,6720,126000,21600,207270000,1118,1892,16400],["Troll Trió",1,349,48416,11972,12081,163332,23725,285831000,1190,2012,17450],["A Kircsi",2,370,7998,7998,58256,170280,24768,126347760,2840,4800,3700],["Szmollam",3,392,10493,65789,10573,184230,31720,289609560,1670,2822,9800],["Má' megint pókok",3,414,21357,67614,21357,203916,42294,338500560,1764,2985,10350],["Fő ork",1,437,70908,25251,25251,231278,45372,506498820,1490,2518,21850],["Bezog",3,461,22991,76322,22638,240345,46864,444157560,1964,3320,11525],["Parázs",2,485,18980,18980,90136,264951,48613,257532372,3718,6288,4850],["Nazgulok... Nazgulokok?",5,505,89425,34237,34416,405853,63017,821445460,1720,2910,25250],["Tavi Szörny",3,525,37239,76696,37239,330986,53802,696394544,2236,3780,13125]]],
    [18,"Viking istenek",[["Heimdall",1,345,48500,12000,12000,183964,23500,318257500,1190,2012,12250,1,60,5,60,5],["Valkűrök",1,390,65500,10500,10500,207059,31500,404800000,1365,2340,19500,2,60,10,10,60],["Hél",2,435,25000,25000,70500,259345,45000,226149000,3424,5872,21750,0,60,30,30,30],["Thor",1,485,90000,19000,18500,296898,48500,721462500,1697,2910,24250,2,60,60,60,60],["Odin",1,525,76500,37000,37000,369770,53500,972496250,1837,3150,26250,0,60,60,25,25],["Loki",4,565,39500,111000,39500,420177,71500,951280000,2471,4237,14125,1,60,40,40,40],["Ymir",6,600,136500,39500,39500,466127,63000,1120570000,2100,3600,30000,1,60,20,60,20],["Midgard-kígyó",3,625,63500,163000,63500,566276,93500,1417955000,2733,4687,15625,2,60,50,50,50],["Fenrir-farkas",6,645,182000,42000,42000,641312,100000,1657150000,2257,3870,32250,2,60,50,50,50],["Surtr",6,660,229500,62500,62500,792749,137000,2096028000,2310,3960,33000,0,60,60,30,30]]],
    [19,"Olümposz-hegy",[["Éneklő szirének",2,345,15000,15000,45000,4155347,23500,2875500000,1038,2070,12250,1,30,5,60,5],["Polüphémosz, a küklopsz",1,390,60000,20000,20000,4557545,31500,8910000000,520,1050,19500,2,35,10,10,60],["Cerberus",3,435,25000,75000,25000,4960321,45000,8650800000,725,1460,21750,0,35,60,30,30],["Medúza",2,485,30000,30000,90000,5362500,48500,5212350000,1460,2920,24250,1,40,20,60,20],["Athéné",2,525,35000,35000,105000,5767015,53500,6066900000,1578,3160,26250,0,40,60,25,25],["Herkules",1,565,120000,40000,40000,6171599,71500,17465625000,750,1510,14125,2,45,40,40,40],["Arész",1,600,135000,45000,45000,6577038,63000,19764000000,800,1600,30000,0,45,60,60,60],["Poszeidón",3,625,50000,150000,50000,6983986,93500,17487900000,1045,2090,15625,1,50,60,60,60],["Hadész",3,645,75000,200000,75000,7391563,100000,19099800000,1075,2160,32250,0,60,60,60,60],["Zeusz",2,660,100000,100000,250000,10262859,137000,13567500000,2000,4000,33000,2,60,60,60,60]]],
    [20,"Sötét Hasonmások Fogadója",[["Táncoló gomba",2,400,35000,15000,35000,7574813,20000,6075000000,1350,2250,10000],["Dezertált városőr",1,400,45000,15000,45000,1514963,23500,3037500000,600,1000,12250],["Csömörös csapos",1,400,60000,20000,20000,4039900,31500,8100000000,600,1000,19500],["Cserbenhagyó csaló",3,400,25000,75000,25000,5049875,45000,8100000000,750,1250,21750],["Brutálkovács",1,400,90000,30000,30000,2524938,48500,5062500000,600,1000,24250],["Bolond boszorkány",2,400,35000,35000,105000,7574813,53500,6075000000,1350,2250,26250],["Baljós boltos",3,450,40000,120000,40000,8980044,71500,16200000000,850,1400,14125],["Alávaló Abawuwu",2,500,50000,50000,150000,16167665,93500,16200000000,1700,2800,15625],["Simlis Shakes",1,550,200000,75000,75000,6615245,100000,18225000000,850,1400,32250],["Félelemkeltő Fidget",2,600,100000,100000,250000,10108153,137000,12150000000,2050,3400,33000]]],
    [21,"Sárkánykincs",[["Nem túl fürge sárkány",3,320,9700,19400,9700,140966,9700,181000000,980,1230,19600,0,50,25,0,0],["Aranysárkány tüzes szemű pillantással",1,323,19760,9880,9880,114506,9880,185500000,992,1242,19840,2,50,0,0,25],["A sárkmárok csábító anyja",2,326,10060,10060,20120,290520,10060,190000000,1004,1254,20080,2,50,0,0,25],["Élőholt szauruszmaradvány",3,329,10240,20480,10240,147348,10240,194500000,1016,1266,20320,1,50,0,25,0],["Shenlong",3,332,10420,20840,10420,149399,10420,199000000,1028,1278,20560,0,50,25,0,0],["Bébisárkány",3,335,10600,21200,10600,151414,10600,203500000,1040,1290,20800,2,50,0,0,25],["Újévi sárkány",1,338,21560,10780,10780,122714,10780,208000000,1052,1302,21040,2,50,0,0,25],["Elszabadult kedvenc",1,341,21920,10960,10960,124269,10960,212500000,1064,1314,21280,0,50,25,0,0],["Öntudatos sárkány",3,344,11140,22280,11140,157246,11140,217000000,1076,1326,21520,1,50,0,25,0],["Feldühített anyasárkány",2,350,11500,11500,23000,321937,11500,226000000,1100,1350,22000,1,50,0,25,0]]],
    [22,"Rémségek háza",[["Evőeszközfej",2,350,11500,11500,23000,321937,11500,226000000,1100,1350,22000,1,50,0,25,0],["Koncepciós bizonyíték",1,354,23480,11740,11740,130704,11740,232000000,1116,1366,22320,2,50,0,0,25],["Drakula",1,358,23960,11980,11980,132591,11980,238000000,1132,1382,22640,2,50,0,0,25],["A telefonbetyárkodás mestere",1,362,24440,12220,12220,134435,12220,244000000,1148,1398,22960,0,50,25,0,0],["Szeretetreméltó ikrek",3,366,12460,24920,12460,170300,12460,250000000,1164,1414,23280,1,50,0,25,0],["Barátságos csatornabohóc",2,370,12700,12700,25400,345013,12700,256000000,1180,1430,23600,0,50,25,0,0],["A terapeuta babája",3,374,12940,25880,12940,174667,12940,262000000,1196,1446,23920,2,50,0,0,25],["A legrosszabb rémálmod",2,378,13180,13180,26360,353562,13180,268000000,1212,1462,24240,0,50,25,0,0],["A szomszéd mészáros",2,382,13420,13420,26840,357702,13420,274000000,1228,1478,24560,0,50,25,0,0],["Tévécsaj",3,390,13900,27800,13900,182864,13900,286000000,1260,1510,25200,1,50,0,25,0]]],
    [23,"Harmadik ligás szuperhősök",[["Ezerütéses fickó",2,370,12700,12700,25400,345013,12700,256000000,1180,1430,23600,2,50,0,0,25],["Mr. Röntgen",1,376,26120,13060,13060,140584,13060,265000000,1204,1454,24080,2,50,0,0,25],["Klotyófigyelő",3,382,13420,26840,13420,178851,13420,274000000,1228,1478,24560,1,50,0,25,0],["Vasalóember",1,388,27560,13780,13780,145501,13780,283000000,1252,1502,25040,0,50,25,0,0],["Esőember",3,394,14140,28280,14140,184810,14140,292000000,1276,1526,25520,1,50,0,25,0],["Láthatatlan nő",1,400,30000,15000,15000,149626,15000,300000000,1500,1750,27000,2,50,0,0,25],["Cukorkaember",3,406,16500,32700,16500,195332,16500,318000000,1530,1780,27720,2,50,0,0,25],["Koffein kapitány",2,412,18000,18000,35400,406780,18000,336000000,1560,1810,28440,0,50,25,0,0],["Feledékeny ököl",2,418,19500,19500,38100,422434,19500,354000000,1590,1840,29160,0,50,25,0,0],["Hétfő kapitány",3,430,22500,43500,22500,226218,22500,390000000,1650,1900,30600,1,50,0,25,0]]],
    [24,"Gyerekkori hősök dodzsója",[["Varázslatos iskoláslány",1,500,80000,40000,40000,239521,40000,600000000,2000,2250,39000,2,50,0,0,25],["Hasonmások mestere",1,507,83500,41750,41750,244488,41750,621000000,2035,2285,39840,0,50,25,0,0],["Barátságos, segítőkész környékbeli",2,514,43500,43500,87000,623301,43500,642000000,2070,2320,40680,1,50,0,25,0],["Diák Shinigami",3,521,45250,90500,45250,317529,45250,663000000,2105,2355,41520,1,50,0,25,0],["Reménybeli nyomozó",2,528,47000,47000,94000,646503,47000,684000000,2140,2390,42360,2,50,0,0,25],["Gumikalóz",3,535,48750,97500,48750,328825,48750,705000000,2175,2425,43200,2,50,0,0,25],["Kisállatkiképző",2,542,50500,50500,101000,668508,50500,726000000,2210,2460,44040,0,50,25,0,0],["Mókamester Joseph",1,549,104500,52250,52250,271636,52250,747000000,2245,2495,44880,0,50,25,0,0],["Pokolbéli idegen",1,556,108000,54000,54000,275763,54000,768000000,2280,2530,45720,1,50,0,25,0],["Hamiskártyás",2,570,57500,57500,115000,709282,57500,810000000,2350,2600,47400,2,50,0,0,25]]],
    [25,"Szörnybarlang",[["Delip",1,600,280000,140000,140000,4991681,115000,15000000000,3500,3750,75000,2,50,0,0,25],["Szőrös vőlegény",2,605,142500,142500,285000,12665017,116250,15350000000,3625,3875,75600,1,50,0,25,0],["Monster truck",3,610,157500,315000,157500,7139935,123750,17450000000,4375,4625,79200,2,50,0,0,25],["Nudista óriás",1,615,320000,160000,160000,5779221,125000,17800000000,4500,4750,79800,0,50,25,0,0],["Pillecukor-emberke",2,620,175000,175000,350000,16022544,132500,19900000000,5250,5500,83400,1,50,0,25,0],["Homokozóféreg",1,625,355000,177500,177500,6469649,133750,20250000000,5375,5625,84000,0,50,25,0,0],["Hurráoptimista",3,630,203000,406000,203000,8854992,141250,22350000000,6125,6375,87600,2,50,0,0,25],["Háromfejű sárkányisten",3,635,206000,412000,206000,8922956,142500,22700000000,6250,6500,88200,0,50,25,0,0],["Dühös óriásszaurusz",1,640,448000,224000,224000,7737910,150000,24800000000,7000,7250,91800,1,50,0,25,0],["A berlini szcéna szörnye",1,650,460000,230000,230000,7834101,152500,25500000000,7250,7500,93000,0,50,25,0,0]]],
    [26,"Cselszövések Városa",[["Gonosz Jégcsapvitéz",3,504,10719,42680,10670,227166,15287,458875328,6733,13467,11050],["Brygitte",2,508,13425,13546,54428,284718,19279,289842912,12216,24432,3520],["Hóharcos és Árnyékfarkas",1,512,54533,19122,18973,290763,12109,745807104,5472,10944,20500],["Vörös Asszony",3,516,13838,55118,13779,294118,19707,608236032,6893,13787,11950],["Fiús Brienne",1,520,66837,23434,23261,356928,14768,929797440,5557,11115,23500],["Ramsay, a szégyentelen",1,524,67527,23675,23504,360872,14886,947289024,5600,11200,24500],["Arctalan",2,528,16985,17120,68752,361823,24319,382808736,12696,25392,3820],["Gonosz Törpe",2,532,20016,20171,80997,426706,28643,454868608,12792,25584,3880],["A védelmező",1,536,81165,28453,28262,434616,17779,1166944000,5728,11456,26900],["Éghetetlen",3,540,20563,81950,20487,439082,29219,950173440,7213,14427,13750]]],
    [27,"A Mágia Iskolája expressz",[["Bűnbánatlan Bűnbánó",2,510,19326,19326,99462,473038,53784,483444937,2152,6082,5100],["A Kiválasztott (és Ron)",2,520,36768,36342,102168,597432,65430,622523700,3227,5252,5200],["Tramplipor",2,530,30906,31422,111318,636671,72780,676144200,2480,6270,5300],["Pítipatki",3,540,35250,121020,35220,584473,55920,1264800000,1350,3600,13500],["Ördögi Doloresz",2,550,33900,34464,119256,712730,75114,785428537,3892,5332,5500],["Kellemetlenül Örökéletű Inferus",1,560,224978,55368,54462,426619,80154,1196666950,1225,2955,28000],["Bestiális Bella",2,570,46638,46632,116148,767592,79146,876589725,3627,5892,5700],["Aranyvérű Lucius",2,580,34644,34650,147120,811668,82506,943157700,3980,5965,5800],["Cukimukkeroló",3,590,45021,165800,75600,653860,101840,1545725000,2120,5230,14750],["Tudnodkéneki...",2,600,50682,50268,183510,1187550,110250,1427435250,4775,7375,6000]]],
    [28,"Hamuhegy",[["Balrog Bözsi",5,546,106424,20679,20679,434399,57549,950464465,1860,3145,27300],["Uruk Ulászló",1,567,111363,39613,39613,376189,71319,1068376760,1932,3265,28350],["Kígyónyelvű Pusmogó",4,588,34306,123563,34306,399001,80786,940046356,2502,4232,14700],["Szomorú Szamovár",2,600,39832,39832,136753,417645,63190,502009290,4596,7775,6000],["Olifánt Idomár",1,612,137144,39634,39634,447741,86381,1372326165,2084,3525,30000],["Holtak Serege",1,624,163224,64781,63721,507599,93780,1586246875,2126,3592,30000],["Banyapók",3,636,55499,174216,55499,538992,94184,1373351616,2706,4578,15000],["A Kilencek főmuftija",5,648,182015,41927,41927,718826,99832,1866072945,2206,3732,30000],["Bauron Bendője",1,660,195334,50000,50000,651487,117563,2153164535,2248,3800,30000],["A Nekromanta",1,666,229388,62835,62835,711394,137813,2372498990,2268,3835,30000]]],
    [29,"A Playa főhadiszállása",[["Thesi, a Terror",3,468,8140,23230,8100,115210,4920,216133960,7375,14752,11700],["Peter, a Karóba Húzó",1,476,27870,9760,9720,126730,5900,302251050,7080,14162,23800],["Gert, a Görény",2,484,11660,11710,33440,139400,7080,135218000,19116,38236,4840],["Leander, a Hazugságok Atyja",1,492,40120,14050,13990,153340,8490,377983100,10195,20392,24600],["Hannah, a Halálhozó",2,500,16780,16860,48140,168670,10180,169007340,27526,55058,5000],["Alex, a Mélység Angyala",1,508,57760,20230,20130,185530,12210,472173850,14680,29364,25400],["Jan, a Hacker",1,516,69310,24270,24150,204080,14650,527546800,17616,35237,25800],["Négykarú Peter ",1,524,83170,29120,28980,224480,17580,589260000,21139,42284,26200],["A Művész, Akit Korábban Andreasnak Hívtak",3,532,34940,99800,34770,246920,21090,526433440,31709,63426,13300],["Marv, a Kisebbik Gonosz",2,540,41920,41720,119760,271610,25300,293882020,68492,137000,5400]]],
    [32,"Retró pixellegendák játékterme",[["Nyamm-nyamm Man",3,630,155400,342300,155400,6079500,51450,15344658000,4331,4550,38220,0,25,25,0,0],["Kresselő Bandika, a bumm",1,633,349230,157290,157290,6136200,51975,19451754000,3497,3672,38472,0,25,25,0,0],["Poligonszegény Lara",3,638,160440,360780,160440,6230700,52850,15925669200,4436,4655,38892,0,25,25,0,0],["Alakváltó fejvadász",2,645,164850,164850,376950,6363000,54075,8220996000,8152,8546,39480,2,25,0,0,25],["Felsorakozott betolakodók",2,655,177450,177450,404250,6788250,55825,8906184000,8624,9018,40320,2,25,0,0,25],["Kék sürgesün",3,662,190680,426300,190680,7251300,57050,19230447600,5066,5285,40908,2,25,0,0,25],["Bombadömper",2,667,200130,200130,442050,7582050,57925,10129618800,9475,9869,41328,0,25,25,0,0],["Vándorló harcművész",1,674,464100,213360,213360,8045100,59150,27152212500,4431,4606,41916,0,25,25,0,0],["Sasszemű résvadász",2,682,228480,228480,489300,8574300,60550,11712493800,10537,10931,42588,1,25,0,25,0],["Konzolkirály",1,690,514500,243600,243600,9103500,61950,31452592500,4935,5110,43260,1,25,0,25,0]]],
    [33,"A Szerverszoba",[["Robert, a pihepuha regressziós",3,662,177060,395850,177060,6733350,52975,17856844200,4705,4908,37986,1,25,0,25,0],["Égető Fülöp",2,667,185835,185835,410475,7040475,53788,9406074600,8798,9162,38376,0,25,25,0,0],["Patrick, a pedáns gyúrógép",1,674,430950,198120,198120,7470450,54925,25212768750,4115,4277,38922,0,25,25,0,0],["Rongyláb Simon",3,677,203385,439725,203385,7654725,55413,20759614200,5253,5456,39156,1,25,0,25,0],["DarkwingDang, az árnyékmoderátor",1,690,477750,226200,226200,8453250,57525,29205978750,4583,4745,40170,2,25,0,0,25],["Json, a fényhozó",2,696,236730,236730,495300,8821800,58500,12297589200,10706,11072,40638,0,25,25,0,0],["Taha, az Ultra Instinct ereje",1,704,519480,246870,246870,9166950,59800,32313498750,4927,5090,41262,1,25,0,25,0],["Klaas, a kódfutamok ura",1,711,541320,252330,252330,9340995,60938,33253942200,5018,5181,41808,2,25,0,0,25],["KevOps, az újraindító",3,720,259350,569400,259350,9564750,62400,27584739000,6419,6623,42510,0,25,25,0,0],["Florian, a kolosszális minőségmenedzser",2,727,264810,264810,591240,9738795,63538,14179685520,11759,12125,43056,0,25,25,0,0]]],
    [34,"Élőholtvadászok műhelye",[["Időutazó Ash",1,698,555120,266112,266112,9907920,65160,34628180400,5335,5515,45187,2,25,0,0,25],["Posztapokaliptikus mozaikcsalád",1,708,589248,276912,276912,10264320,66960,36387014400,5515,5695,46051,0,25,25,0,0],["Feledékeny bosszúálló angyal",3,715,282960,613440,282960,10457100,68220,29949134400,7020,7245,46656,0,25,25,0,0],["Alukard véreb",2,721,288144,288144,634176,10622340,69300,15338658960,12830,13235,47175,2,25,0,0,25],["Számszeríjas mocis",1,728,658368,294192,294192,10815120,70560,39421112400,5803,5983,47779,0,25,25,0,0],["Bőrfixált halálkufár",3,740,304560,699840,304560,11145600,72720,33035558400,7470,7695,48816,1,25,0,25,0],["Gyűlölettől Tallahassee cowboy",1,748,727488,311472,311472,11365920,74160,42565370400,6091,6271,49507,2,25,0,0,25],["Napimádó mészáros",1,755,747360,325080,325080,11882700,75420,44916606000,6228,6408,50112,0,25,25,0,0],["Pirkadati gengsztertesók",3,760,336960,760320,336960,12344400,76320,37576353600,7920,8145,50544,1,25,0,25,0],["Nyalókás pomponcsaj",2,766,351216,351216,775872,12898440,77400,19786206960,14549,14954,51063,2,25,0,0,25]]],
    [35,"Retró tévélegendák",[["A trópusi sziget nyomozója",3,730,275370,619080,275370,10115325,65995,29577210300,6784,6994,44622,0,25,25,0,0],["Bójás életmentő",3,736,280194,638376,280194,10269090,67000,30273277320,6884,7094,45104,1,25,0,25,0],["Galaktikus szőrszálhasogató",2,743,285822,285822,660888,10448490,68173,15547353120,12602,12980,45667,2,25,0,0,25],["Szőrös potyás",2,755,302505,302505,695460,11057520,70183,16718970240,13041,13417,46632,0,25,25,0,0],["Egy rém rendetlen nőszemély",1,768,726816,331248,331248,12174570,72360,46811221650,6057,6224,47677,1,25,0,25,0],["X-trém nyomozópáros",1,775,743700,346725,346725,12776070,73533,49571151600,6198,6365,48240,2,25,0,0,25],["Abszolút csapatjátékos",1,785,767820,368835,368835,13635345,75208,53586905850,6399,6566,49044,0,25,25,0,0],["Barkácskalapács pajtás",3,788,375468,775056,375468,13893120,75710,43846686720,8074,8283,49285,1,25,0,25,0],["Igazságosztó MI-versenyző",2,794,388734,388734,789528,14408685,76715,22909809150,14803,15181,49768,2,25,0,0,25],["Univerzális ezermester",3,800,402000,804000,402000,14924250,77720,47817297000,8375,8585,50250,0,25,25,0,0]]],
    [36,"A Tárgyaló",[["Phil, a számok bírája",2,766,365850,365850,808200,13435875,80625,20610632250,15154,15577,53190,1,25,0,25,0],["Jane, a UXterminátor",1,769,816300,373275,373275,13724445,81188,52839113250,6803,6990,53460,2,25,0,0,25],["Renke, a szabályrabló",1,775,832500,388125,388125,14301570,82313,55490091600,6938,7125,54000,0,25,25,0,0],["Ben, a káoszvizionárius",2,785,412875,412875,859500,15263445,84188,23994135540,16117,16538,54900,1,25,0,25,0],["Nina, a szövegzsarnok",3,799,447525,897300,447525,16610070,86813,53152224000,9348,9581,56160,2,25,0,0,25],["Khira, a koordinátor",1,811,928875,462375,462375,17114625,89063,69485377500,7748,7935,57240,0,25,25,0,0],["Juuri, a száműző",2,818,470250,470250,947250,17374500,90375,28459431000,17786,18209,57870,1,25,0,25,0],["Nico, a backend szörnyeteg",1,824,963000,477000,477000,17597250,91500,72588656250,8040,8228,58410,2,25,0,0,25],["Kira, a kávékódoló",3,830,483750,978750,483750,17820000,92625,59233680000,10219,10454,58950,0,25,25,0,0],["Kampányok királynői",2,836,490500,490500,994500,18042750,93750,30203563500,18698,19121,59490,1,25,0,25,0]]],
    [17,"Bálványok Végtelen Hurokja",[["DoctorBenx",1,222,90000,2000,2000,71749,5000,80000000,2000,3000,11150],["Gerrit",1,244,100000,2500,2500,81633,6000,100000000,2400,3400,12250],["Karthas",2,266,3000,3000,120000,224719,7200,120000000,6300,8550,13300],["Deraphin",3,288,3500,140000,3500,124567,8600,144000000,4000,5250,14400],["Kugy",2,333,4000,4000,180000,257485,10300,172000000,7875,10350,16650],["Paul Terra",2,366,4500,4500,215000,280654,12400,206000000,9000,11250,18300],["Spieletrend",2,399,5000,5000,240000,310000,15000,248000000,10125,13500,19950],["FattyPillow",5,444,290000,6000,6000,168539,18000,300000000,5000,6500,22200],["Gimper",6,488,350000,7000,7000,184049,21500,360000000,4400,5600,24400],["Idiota",4,555,10000,400000,10000,193345,24000,430000000,12000,16000,27750],["Sadeg",2,557,10100,10100,404000,361800,24240,403768800,13635,18180,5570],["Aypierre",3,559,10200,408040,10200,363600,24480,814464000,7651,10201,13975],["Sneili Sneils",5,561,412120,10300,10300,456763,24720,1026802100,6182,8242,5610],["Gamingguidesde",1,563,416240,10400,10400,367230,24960,1035588600,6244,8324,28150],["Fifqo",6,565,420400,10500,10500,369060,25210,835551840,5045,6726,14125],["Zsoze",2,567,10600,10600,424600,370900,25460,421342400,14330,19105,5670],["ZeboPL",1,569,428840,10700,10700,372750,25710,1062337500,6432,8576,28450],["Dhalucard",2,571,10800,10800,433120,374610,25960,428553840,14616,19490,5710],["Earliboy",7,573,10900,437450,10900,376480,26220,864398080,8201,10936,28650],["Skate702",6,575,441820,11000,11000,378360,26480,871741440,5301,7069,14375],["Dorzer",2,580,12000,12000,450000,387263,27000,450000000,15000,20000,6000],["Zsombey",3,585,12000,458180,12000,396166,27520,928613104,8533,9783,59490],["Waves",1,590,466360,13000,13000,405069,28040,1196978895,6891,7891,36900],["N3utr4L",2,595,14000,14000,474540,413972,28560,493454624,15649,17899,37350],["Gilmour",3,600,15000,482720,15000,422875,29080,1016591500,8774,10024,37800],["Craft12354",1,605,490900,16000,16000,431778,29600,1308287340,7084,8084,38250],["Hunrizzle",3,610,17000,499080,17000,440681,30120,1077024364,8935,10185,38700],["DomCa",1,615,507260,18000,18000,449584,30640,1384718720,7213,8213,39150],["TunyGhost",1,620,515440,19000,19000,458487,31160,1423602135,7277,8277,39600],["MoZone",3,625,20000,523620,20000,467390,31680,1170344560,9177,10427,40050]]],
  ];
  const TWISTER = [
    ["Kócos Jani",1,100,1840,610,585,2179,490,1100395,115,174,5000],
    ["Pinkhúz",2,105,480,500,2040,1680,715,356160,271,413,1060],
    ["Hydrospir",3,110,520,2040,510,1848,750,820512,146,242,2750],
    ["Kénköves Leviatán",3,115,550,2160,540,1974,795,915936,152,251,2900],
    ["A Tiszteletre Méltó Sárkányölő",2,120,550,570,2320,1974,820,477708,299,448,1200],
    ["Klotyómann, a barbár",3,125,600,2360,590,2184,870,1100736,162,266,3150],
    ["Kicsinálusz Fővezér",3,130,620,2440,610,2268,900,1188432,166,272,3250],
    ["Setétszakállú kalóz",3,135,650,2560,640,2394,945,1302336,172,281,3400],
    ["Kancsi és Puliszka",2,140,650,670,2720,2394,970,675108,339,498,1400],
    ["Szikrafióka",3,145,700,2760,690,2604,1020,1520736,182,296,3650],
    ["Old Purplehand",2,150,700,720,2920,2604,1045,786408,359,523,1500],
    ["Szörcsi",2,152,710,730,2960,2646,1060,809676,363,528,1520],
    ["Pokoli denevér",1,154,2920,1015,990,3687,760,2857425,169,228,7700],
    ["Élőholt",1,156,2960,1030,1005,3742,770,2937470,171,230,7800],
    ["Kiállhatatlan",1,158,3000,1045,1020,3799,780,3020205,173,232,7900],
    ["Izgága Ördögfióka",2,160,750,770,3120,2814,1120,906108,379,548,1600],
    ["A kígyótestű ember",1,162,3080,1075,1050,3910,800,3186650,177,236,8100],
    ["Rosszcsont Denevér",2,164,770,790,3200,2898,1150,956340,387,558,1640],
    ["Frici, a Vállalkozó",1,166,3160,1105,1080,4022,820,3358370,181,240,8300],
    ["Kígyózó",1,168,3200,1120,1095,4078,830,3445910,183,242,8400],
    ["Újraelosztó Robin",2,170,800,820,3320,3024,1195,1034208,399,573,1700],
    ["Szarvington",2,172,810,830,3360,3066,1210,1060836,403,578,1720],
    ["Harci Smukkos Kismadár",2,174,820,840,3400,3108,1225,1087800,407,583,1740],
    ["Vérfagyasztó Varangy",2,176,830,850,3440,3150,1240,1115100,411,588,1760],
    ["Alattomos vámpír",3,178,860,3400,850,3276,1260,2345616,214,344,4450],
    ["Szörnyűséges Kontár",3,180,870,3440,860,3318,1275,2402232,216,347,4500],
    ["Zöld gnoll",2,182,875,895,3620,3339,1305,1222074,429,610,1850],
    ["Naar",2,184,875,895,3620,3339,1305,1235430,429,610,1850],
    ["Rosszcsont Denevér",2,186,900,920,3720,3444,1340,1288056,439,622,1900],
    ["Szikrafióka",1,188,3640,1280,1255,4692,930,4433940,205,265,9500],
    ["Ásatag",1,190,3640,1280,1255,4692,930,4480860,205,265,9500],
    ["Sötét lovas",1,192,3740,1315,1290,4832,950,4662880,210,270,9750],
    ["Hukk Barát",2,194,925,945,3820,3549,1375,1384110,449,634,1950],
    ["Párduc",2,196,950,970,3920,3654,1410,1439676,459,646,2000],
    ["John Nightingale kalóz",2,198,950,970,3920,3654,1410,1454292,459,646,2000],
    ["Zöld rex",2,200,950,970,3920,3654,1410,1468908,459,646,2000],
    ["Savanyoszaurusz",3,201,995,3940,985,3843,1450,3105144,241,387,5125],
    ["A Hazugságok Atyja",3,202,995,3940,985,3843,1450,3120516,241,387,5125],
    ["Vizkapingvi",2,203,975,995,4020,3759,1445,1533672,469,658,2050],
    ["Miss Gyufa",3,204,995,3940,985,3843,1450,3151260,241,387,5125],
    ["Rosszcsont Denevér",3,205,995,3940,985,3843,1450,3166632,241,387,5125],
    ["Erdei csámcsogó",1,206,4040,1420,1395,5251,1010,5434785,225,285,10500],
    ["Vidám Végtegvesztő",1,207,4040,1420,1395,5251,1010,5461040,225,285,10500],
    ["Nyúzó",2,208,1000,1020,4120,3864,1480,1615152,479,670,2100],
    ["Borsószámláló",3,209,1020,4040,1010,3948,1485,3316320,246,395,5250],
    ["A kárhozat hatalmas szája",2,210,1000,1020,4120,3864,1480,1630608,479,670,2100],
    ["Fehér és Vörös, Míg a Világ Pörög",3,211,1045,4140,1035,4053,1520,3436944,251,403,5375],
    ["A Feltaszított",2,212,1025,1045,4220,3969,1515,1690794,489,682,2150],
    ["A Feltaszított",1,213,4140,1455,1430,5391,1030,5768370,230,290,10750],
    ["Kellsellina",1,214,4140,1455,1430,5391,1030,5795325,230,290,10750],
    ["Kimondhatatlan",3,215,1045,4140,1035,4053,1520,3501792,251,403,5375],
    ["A sötét törpék királya",3,216,1070,4240,1060,4158,1555,3609144,256,411,5500],
    ["Kuklic",2,217,1050,1070,4320,4074,1550,1776264,499,694,2200],
    ["Mamoton",1,218,4240,1490,1465,5530,1050,6055350,235,295,11000],
    ["Goblinmágus",2,219,1050,1070,4320,4074,1550,1792560,499,694,2200],
    ["Szürke sárkány",1,220,4240,1490,1465,5530,1050,6110650,235,295,11000],
    ["Szürke kentaur",1,221,4340,1525,1500,5670,1070,6293700,240,300,11250],
    ["Mamoton",2,222,1075,1095,4420,4179,1585,1863834,509,706,2250],
    ["Jeges Horror",3,223,1095,4340,1085,4263,1590,3819648,261,419,5625],
    ["A dolog",3,224,1095,4340,1085,4263,1590,3836700,261,419,5625],
    ["Lángnyelvelőte",2,225,1075,1095,4420,4179,1585,1888908,509,706,2250],
    ["Jegesmedve",3,226,1120,4440,1110,4368,1625,3966144,266,427,5750],
    ["Nyelke",2,227,1100,1120,4520,4284,1620,1953504,519,718,2300],
    ["Erdei csámcsogó",1,228,4440,1560,1535,5810,1090,6652450,245,305,11500],
    ["Denevérengz",1,229,4440,1560,1535,5810,1090,6681500,245,305,11500],
    ["Erőszakos rabló",2,230,1100,1120,4520,4284,1620,1979208,519,718,2300],
    ["Izomagyú Sigi",2,231,1125,1145,4620,4389,1655,2036496,529,730,2350],
    ["Vidám Sárkány",2,232,1125,1145,4620,4389,1655,2045274,529,730,2350],
    ["Gyönyörű Hercegnő",1,233,4540,1595,1570,5949,1110,6960330,250,310,11750],
    ["Ásatag",2,234,1125,1145,4620,4389,1655,2062830,529,730,2350],
    ["Bolygóközi bevándorló",1,235,4540,1595,1570,5949,1110,7019820,250,310,11750],
    ["Kinyírbáló",1,236,4640,1630,1605,6089,1130,7215465,255,315,12000],
    ["Frászitazz",3,237,1170,4640,1160,4578,1695,4358256,276,443,6000],
    ["A Legyek Mészárosa",3,238,1170,4640,1160,4578,1695,4376568,276,443,6000],
    ["Fekete fantom",3,239,1170,4640,1160,4578,1695,4394880,276,443,6000],
    ["Zöld gnoll",1,240,4640,1630,1605,6089,1130,7337245,255,315,12000],
    ["Az Ózi Brigád",2,241,1175,1195,4820,4599,1725,2225916,549,754,2450],
    ["Nindzsagnóm",1,242,4740,1665,1640,6229,1150,7568235,260,320,12250],
    ["Nanobot Kása",3,243,1195,4740,1185,4683,1730,4570608,281,451,6125],
    ["Izgága Ördögfióka",2,244,1175,1195,4820,4599,1725,2253510,549,754,2450],
    ["MI",3,245,1195,4740,1185,4683,1730,4608072,281,451,6125],
    ["A fekete koponya lovagja",2,246,1200,1220,4920,4704,1760,2323776,559,766,2500],
    ["A zavarodottság fődémona",1,247,4840,1700,1675,6368,1170,7896320,265,325,12500],
    ["Pokoli sárkány",2,248,1200,1220,4920,4704,1760,2342592,559,766,2500],
    ["Hydrospir",2,249,1200,1220,4920,4704,1760,2352000,559,766,2500],
    ["Luchtablong",2,250,1200,1220,4920,4704,1760,2361408,559,766,2500],
    ["Pinokkizé",3,250,1220,4840,1210,4788,1765,4807152,286,459,6250],
    ["Főnicsiperc",1,251,4860,1707,1682,6396,1174,8058960,266,328,12550],
    ["A Vidám Kísértet",1,252,4880,1714,1689,6424,1178,8126360,267,331,12600],
    ["Vizinyihi",2,252,1210,1230,4960,4746,1774,2401476,563,780,2510],
    ["Dzsinn",1,252,4880,1714,1689,6424,1178,8126360,267,331,12600],
    ["Kecska",2,253,1215,1235,4980,4767,1781,2421636,565,787,2515],
    ["Pokolbéli idegen",1,254,4920,1728,1703,6480,1186,8262000,269,337,12700],
    ["Gragosh, a pusztító",1,254,4920,1728,1703,6480,1186,8262000,269,337,12700],
    ["Miss Gyufa",3,254,1240,4920,1230,4872,1793,4969440,294,471,6350],
    ["Lélekelemésztő",1,255,4940,1735,1710,6508,1190,8330240,270,340,12750],
    ["Cuki cicus",2,256,1230,1250,5040,4830,1802,2482620,571,808,2530],
    ["Az Ostoba Hercegnő",3,256,1250,4960,1240,4914,1807,5051592,298,477,6400],
    ["Szélelementál",1,256,4960,1742,1717,6535,1194,8397475,271,343,12800],
    ["Áskamanter",2,257,1235,1255,5060,4851,1809,2503116,573,815,2535],
    ["Kagylek",3,258,1273,5050,1262,5005,1839,5185180,302,483,6450],
    ["A Feltaszított",1,258,5100,1791,1766,6724,1226,8707580,273,349,12900],
    ["A Tiszteletre Méltó Sárkányölő",2,258,1277,1298,5232,5018,1870,2599324,575,822,2540],
    ["B00n Démon",2,259,1295,1316,5304,5088,1896,2645760,577,829,2545],
    ["Merlin",3,260,1334,5292,1323,5248,1927,5478912,306,489,6500],
    ["A Halál Legjobb Haverja",2,260,1325,1346,5427,5209,1940,2719098,579,836,2550],
    ["Buzogányos Buci",2,260,1338,1359,5478,5258,1958,2744676,579,836,2550],
    ["Hegyi oroszlán",2,261,1355,1377,5551,5330,1984,2792920,581,843,2555],
    ["Homokvihar",1,262,5537,1945,1917,7307,1328,9608705,277,361,13100],
    ["Kínozka",2,262,1386,1408,5676,5452,2028,2867752,583,850,2560],
    ["Kinyírbáló",3,262,1421,5639,1410,5594,2052,5884888,310,495,6550],
    ["Tintás Tomi",3,263,1439,5712,1428,5668,2079,5985408,312,498,6575],
    ["Pyrophibus",3,264,1458,5786,1446,5742,2105,6086520,314,501,6600],
    ["Nindzsagnóm",1,264,5837,2050,2021,7705,1398,10209125,279,367,13200],
    ["A Hét Törpe",1,264,5888,2068,2039,7773,1410,10299225,279,367,13200],
    ["Voodoo mester",1,265,5962,2094,2065,7873,1427,10471090,280,370,13250],
    ["Dömpfánt",2,266,1498,1521,6131,5897,2190,3148998,591,878,2580],
    ["Terrordémon",1,266,6089,2138,2109,8041,1456,10734735,281,373,13300],
    ["Homályusz",2,266,1523,1547,6236,5998,2228,3202932,591,878,2580],
    ["Szürke keselyű",3,267,1566,6216,1554,6174,2261,6618528,320,510,6675],
    ["Csatornapatkány",1,268,6292,2209,2179,8314,1503,11182330,283,379,13400],
    ["Muszklikirály",3,268,1598,6344,1586,6302,2307,6780952,322,513,6700],
    ["Vadkóca",3,268,1611,6396,1599,6355,2326,6837980,322,513,6700],
    ["Éji gorgó",2,269,1606,1631,6572,6327,2347,3416580,597,899,2595],
    ["Jég Papa",1,270,6550,2300,2269,8658,1562,11731590,285,385,13500],
    ["Szarvas Boszorka",3,270,1663,6602,1651,6562,2400,7113208,326,519,6750],
    ["Ráklégy",1,270,6655,2337,2305,8797,1588,11919935,285,385,13500],
    ["Ravaszdekli",2,271,1670,1696,6835,6586,2441,3582784,601,913,2605],
    ["Toccsatapla",2,272,1690,1716,6914,6664,2469,3638544,603,920,2610],
    ["Zombiharcos",1,272,6864,2410,2378,9077,1635,12390105,287,391,13600],
    ["Zöld rex",2,272,1716,1742,7022,6767,2507,3694782,603,920,2610],
    ["Iszonytató kópé",1,273,6996,2457,2424,9255,1666,12679350,288,394,13650],
    ["Orkapa",2,274,1756,1782,7182,6927,2564,3809850,607,934,2620],
    ["Dragopyr",3,274,1796,7129,1782,7092,2590,7801200,334,531,6850],
    ["Jeges Horror",3,274,1809,7182,1796,7144,2610,7858400,334,531,6850],
    ["Terror a mélyből",2,275,1802,1829,7371,7112,2632,3925824,609,941,2625],
    ["Azmo, a Rémálom",1,276,7343,2578,2544,9719,1745,13460815,291,403,13800],
    ["Kinyírbáló",1,276,7397,2597,2563,9789,1758,13557765,291,403,13800],
    ["Szikrafióka",2,276,1849,1877,7562,7298,2699,4043092,611,948,2630],
    ["Rosszindulatú Karózó",3,277,1897,7532,1883,7497,2736,8336664,340,540,6925],
    ["Könyörtelen Kristóf",2,278,1889,1918,7727,7461,2758,4163238,615,962,2640],
    ["Dülledtszemű Dög",1,278,7668,2692,2657,10154,1820,14164830,293,409,13900],
    ["Égezümm",1,278,7722,2711,2676,10225,1833,14263875,293,409,13900],
    ["Terror a mélyből",2,279,1937,1966,7920,7650,2827,4284000,617,969,2645],
    ["Fosztómoszták",2,280,1958,1986,8004,7734,2856,4346508,619,976,2650],
    ["Hóoroszlán",3,280,2000,7942,1986,7911,2884,8891964,346,549,7000],
    ["3x3 Kívánság",3,280,2014,7997,1999,7964,2903,8951536,346,549,7000],
    ["Pokoli sárkány",2,281,2005,2035,8199,7925,2926,4469700,621,983,2655],
    ["Mocsári krokodil",3,282,2056,8165,2041,8135,2964,9208820,350,555,7050],
    ["Hukk Barát",2,282,2040,2070,8340,8064,2976,4564224,623,990,2660],
    ["Zsiványvezér",3,282,2084,8275,2069,8245,3003,9333340,350,555,7050],
    ["Izmodon",2,283,2075,2105,8482,8204,3026,4659872,625,997,2665],
    ["Marokmetsző, a rettenetes",3,284,2127,8446,2111,8418,3065,9596520,354,561,7100],
    ["Biggie, a strici",2,284,2110,2141,8624,8343,3077,4755510,627,1004,2670],
    ["Púpos Zombi",3,284,2154,8556,2139,8528,3105,9721920,354,561,7100],
    ["Szarvington",2,285,2145,2176,8767,8485,3128,4853420,629,1011,2675],
    ["Gyilkos nyúlszörny",1,286,8729,3065,3025,11576,2063,16611560,301,433,14300],
    ["Pléhtrubadúr",1,286,8785,3084,3045,11650,2076,16717750,301,433,14300],
    ["Éji hullarabló",1,286,8840,3104,3064,11723,2089,16822504,301,433,14300],
    ["Zöld rex",2,287,2216,2248,9056,8770,3230,5051520,633,1025,2685],
    ["Sziklag",3,288,2270,9016,2254,8993,3270,10395908,362,573,7200],
    ["Pokolskorpió",2,288,2252,2284,9202,8913,3282,5151714,635,1032,2690],
    ["Tűzteroid",3,288,2298,9128,2282,9106,3311,10526536,362,573,7200],
    ["Toccsatapla",3,289,2321,9217,2304,9196,3342,10667360,364,576,7225],
    ["A Húsvéti Nyúl",2,290,2310,2343,9438,9148,3366,5324136,639,1046,2700],
    ["Rettenthetetlen Kósza",1,290,9362,3287,3245,12426,2208,18079830,305,445,14500],
    ["Sötétbojt",2,290,2338,2371,9552,9259,3407,5388738,639,1046,2700],
    ["Kardpengés Kígyó",1,291,9509,3338,3296,12621,2241,18426660,306,448,14550],
    ["Alice Csodakórságban",3,292,2417,9599,2400,9582,3480,11230104,370,585,7300],
    ["Dühlovig",1,292,9656,3390,3347,12819,2275,18779836,307,451,14600],
    ["Pincezombi",1,292,9713,3410,3367,12895,2288,18891176,307,451,14600],
    ["Szikrafióka",1,293,9804,3442,3399,13019,2308,19137930,308,454,14650],
    ["Bárányka és Hali",1,294,9896,3474,3431,13143,2329,19385924,309,457,14700],
    ["Trükkös Csalóka",3,294,2506,9953,2488,9939,3607,11728020,374,591,7350],
    ["Szörnyűséges Kontár",3,294,2520,10010,2502,9996,3628,11795280,374,591,7350],
    ["A láthatatlan veszedelem",3,295,2543,10102,2526,10090,3661,11946560,376,594,7375],
    ["Mephissimo",3,296,2566,10195,2549,10185,3694,12099780,378,597,7400],
    ["Bronykorica",2,296,2545,2581,10395,10093,3706,5995242,651,1088,2730],
    ["A Fájdalom Angyala",1,296,10310,3619,3575,13698,2424,20341530,311,463,14800],
    ["Néma Múmia",1,297,10404,3652,3607,13825,2444,20599250,312,466,14850],
    ["Borsószámláló",3,298,2643,10498,2624,10491,3803,12547236,382,603,7450],
    ["Megabalrog",1,298,10556,3706,3660,14030,2479,20974850,313,469,14900],
    ["Cerberus",3,298,2672,10614,2654,10607,3845,12685972,382,603,7450],
    ["Szarvington",3,299,2696,10709,2677,10704,3879,12844800,384,606,7475],
    ["A Fájdalom Angyala",1,300,10804,3792,3746,14365,2534,21619324,315,475,15000],
    ["Zöld rex",1,300,10862,3813,3766,14443,2548,21736716,315,475,15000],
    ["Mérgező sárkány",1,300,10921,3834,3787,14520,2562,21852600,315,475,15000],
    ["Kardpengés Kígyó",3,301,2773,11017,2754,11014,3989,13304912,388,612,7525],
    ["A halott báró",3,301,2788,11075,2769,11073,4011,13376184,388,612,7525],
    ["Rosszcsont Denevér",2,301,2764,2802,11286,10972,4022,6627088,661,1123,2755],
    ["Csontváz",1,302,11231,3942,3894,14937,2632,22629556,317,481,15100],
    ["Vérszomjas vérszívó",1,302,11290,3963,3915,15015,2646,22747724,317,481,15100],
    ["Jégkockakirálynő",2,302,2818,2856,11503,11187,4099,6779322,663,1130,2760],
    ["Csigavér",3,303,2881,11446,2862,11448,4144,13920768,392,618,7575],
    ["Ravaszdekli",2,303,2857,2896,11661,11343,4155,6896544,665,1137,2765],
    ["Bűvkekorr",1,303,11564,4059,4010,15384,2709,23383680,318,484,15150],
    ["A Csodálatos Dzsinn",2,304,2896,2935,11820,11501,4212,7015610,667,1144,2770],
    ["Ráklégy",1,304,11722,4114,4065,15595,2744,23782376,319,487,15200],
    ["A Sötétség Ura",2,304,2925,2965,11940,11617,4255,7086370,667,1144,2770],
    ["Beppo, a terrorbohóc",1,305,11880,4170,4120,15809,2780,24187770,320,490,15250],
    ["Ugróraptor",1,305,11939,4191,4141,15888,2794,24308640,320,490,15250],
    ["Miss Gyufa",2,305,2980,3020,12160,11836,4333,7243632,669,1151,2775],
    ["Jeti",2,306,3004,3045,12261,11936,4369,7328704,671,1158,2780],
    ["Anasztázia Rubljovka",1,306,12158,4268,4217,16180,2844,24836300,321,493,15300],
    ["Beppo, a terrorbohóc",1,306,12218,4289,4237,16260,2858,24959100,321,493,15300],
    ["Tocsigi",1,307,12319,4324,4272,16398,2880,25252920,322,496,15350],
    ["Ragorth, a bosszúálló",3,307,3115,12379,3095,12389,4479,15263248,400,630,7675],
    ["Neonsárga halál",1,307,12438,4366,4314,16556,2908,25496240,322,496,15350],
    ["Tintás Tomi",1,308,12540,4402,4349,16696,2930,25795320,323,499,15400],
    ["A láthatatlan veszedelem",2,308,3129,3171,12768,12436,4549,7685448,675,1172,2790],
    ["Plutoid",3,308,3186,12660,3165,12672,4581,15662592,402,633,7700],
    ["A Hatalom Árnya",2,309,3169,3212,12932,12599,4607,7811380,677,1179,2795],
    ["Az őrület sárkánya",2,309,3184,3227,12993,12659,4628,7848580,677,1179,2795],
    ["Emberevő",3,309,3242,12883,3221,12898,4661,15993520,404,636,7725],
    ["Mézes Macek",3,310,3268,12986,3246,13003,4698,16175732,406,639,7750],
    ["Belező Beszedő",2,310,3240,3283,13219,12882,4709,8012604,679,1186,2800],
    ["Álompár",1,310,13107,4600,4546,17455,3060,27142524,325,505,15500],
    ["Orkapa",1,311,13211,4637,4582,17596,3083,27449760,326,508,15550],
    ["Zörgős Csontváz",2,311,3296,3340,13447,13107,4790,8178768,681,1193,2805],
    ["Madárijesztő",1,311,13332,4679,4624,17757,3111,27700920,326,508,15550],
    ["Fehér és Vörös, Míg a Világ Pörög",3,312,3381,13437,3359,13459,4860,16850668,410,645,7800],
    ["Ásatag",2,312,3352,3397,13675,13333,4871,8346458,683,1200,2810],
    ["A gróf",1,312,13558,4759,4703,18062,3162,28267030,327,511,15600],
    ["Szikrafióka",2,313,3394,3438,13843,13501,4930,8478628,685,1207,2815],
    ["„Tökmag” John",1,313,13725,4817,4761,18288,3200,28712160,328,514,15650],
    ["Neonsárga halál",1,313,13786,4839,4782,18370,3214,28840900,328,514,15650],
    ["Bronykorica",1,314,13892,4876,4819,18513,3237,29157976,329,517,15700],
    ["3x3 Kívánság",1,314,13954,4897,4840,18594,3251,29285550,329,517,15700],
    ["Jeges Horror",2,314,3481,3527,14198,13850,5056,8725500,687,1214,2820],
    ["Old Purplehand",1,315,14122,4956,4899,18822,3289,29738760,330,520,15750],
    ["h4xx0r",1,315,14183,4978,4920,18904,3303,29868320,330,520,15750],
    ["Szirén",3,315,3584,14245,3561,14275,5150,18043600,416,654,7875],
    ["A zavarodottság fődémona",1,316,14353,5037,4979,19132,3341,30324220,331,523,15800],
    ["Lélekelemésztő",2,316,3580,3627,14602,14251,5199,9035134,691,1228,2830],
    ["Lélekelemésztő",3,316,3642,14476,3619,14509,5233,18397412,418,657,7900],
    ["Kinyírbáló",1,316,14538,5102,5043,19378,3384,30714130,331,523,15800],
    ["Popoliposz",3,317,3685,14647,3662,14682,5295,18675504,420,660,7925],
    ["Goblinmágus",1,317,14708,5162,5103,19610,3422,31179900,332,526,15850],
    ["Übü, az Ügyfélszolg-állat",2,317,3669,3716,14961,14606,5327,9289416,693,1235,2835],
    ["Lávaóriás",3,318,3744,14880,3720,14918,5378,19035368,422,663,7950],
    ["Zombiharcos",3,318,3760,14942,3736,14980,5401,19114480,422,663,7950],
    ["Vérokkultista",3,318,3775,15004,3751,15042,5423,19193592,422,663,7950],
    ["Sziklag",3,319,3803,15115,3779,15156,5463,19399680,424,666,7975],
    ["Kirobbani",2,319,3770,3819,15372,15013,5473,9608320,697,1249,2845],
    ["Halálszóró",1,319,15239,5348,5287,20323,3543,32516800,334,532,15950],
    ["Rosszindulatú Pépesítő",1,320,15350,5387,5326,20475,3567,32862376,335,535,16000],
    ["Néma Múmia",2,320,3828,3878,15610,15250,5557,9790500,699,1256,2850],
    ["Sárkány",3,320,3894,15475,3869,15520,5592,19927680,426,669,8000],
    ["Denevérengz",1,321,15587,5471,5408,20793,3620,33476730,336,538,16050],
    ["Vérfarkas",2,321,3888,3938,15850,15488,5642,9974272,701,1263,2855],
    ["Savanyoszaurusz",1,321,15713,5514,5452,20960,3650,33745600,336,538,16050],
    ["Sötét Pap",3,322,3982,15826,3956,15876,5718,20511792,430,675,8050],
    ["Dömpfánt",3,322,3997,15888,3972,15939,5741,20593188,430,675,8050],
    ["Ali, Szezám Őre",3,322,4013,15951,3988,16002,5763,20674584,430,675,8050],
    ["Szürke sárkány",1,323,16065,5638,5574,21439,3728,34731180,338,544,16150],
    ["Izmodon",3,323,4058,16128,4032,16182,5827,20971872,432,678,8075],
    ["Hydrospir",1,323,16191,5682,5618,21607,3757,35003340,338,544,16150],
    ["Iszonytató kópé",3,324,4102,16306,4076,16362,5890,21270600,434,681,8100],
    ["Dögkeselyű",2,324,4066,4118,16576,16208,5900,10535200,707,1284,2870],
    ["Szörcsi",1,324,16432,5767,5702,21930,3812,35636248,339,547,16200],
    ["Poros denevér",1,325,16547,5807,5742,22089,3837,36005072,340,550,16250],
    ["Erőszakos rabló",1,325,16611,5830,5764,22173,3851,36141992,340,550,16250],
    ["Zombiharcos",3,325,4195,16674,4169,16735,6023,21822440,436,684,8125],
    ["Tűzteroid",1,326,16790,5892,5826,22414,3891,36646888,341,553,16300],
    ["Fehér és Vörös, Míg a Világ Pörög",3,326,4240,16854,4214,16918,6087,22128744,438,687,8150],
    ["Devastor",1,326,16918,5937,5871,22584,3921,36924840,341,553,16300],
    ["Fortyogó Fúria",1,327,17035,5978,5911,22745,3946,37301800,342,556,16350],
    ["Záptojás Tóbiás",1,327,17098,6001,5934,22830,3961,37441200,342,556,16350],
    ["Fénylovi",3,327,4317,17162,4291,17229,6198,22604448,440,690,8175],
    ["Hydrospir",1,328,17280,6064,5997,23077,4001,37961664,343,559,16400],
    ["Virágszálina",1,328,17344,6087,6019,23162,4016,38101488,343,559,16400],
    ["Ex-Ördögűző",1,328,17408,6109,6041,23248,4031,38242960,343,559,16400],
    ["Szörnyűséges nyúlszörny",3,329,4409,17527,4382,17600,6328,23232000,444,696,8225],
    ["Hamupityóka",3,329,4425,17591,4398,17665,6351,23317800,444,696,8225],
    ["Problémás maci",1,329,17655,6196,6127,23579,4086,38905352,344,562,16450],
    ["Lélekelemésztő",2,330,4416,4471,17995,17620,6403,11664440,719,1326,2900],
    ["Harapós korcs",2,330,4432,4487,18060,17684,6426,11706808,719,1326,2900],
    ["Don Capisce",3,330,4504,17903,4476,17981,6464,23806844,446,699,8250],
    ["Vérmaccs",3,331,4534,18023,4506,18104,6506,24042112,448,702,8275],
    ["A vulkán szelleme",3,331,4550,18088,4522,18169,6530,24128432,448,702,8275],
    ["Terrorfa",1,331,18153,6370,6300,24250,4198,40255000,346,568,16550],
    ["Égusznyi",1,332,18274,6413,6342,24417,4224,40654304,347,571,16600],
    ["Az Utolsó Léghajító",2,332,4556,4613,18565,18186,6605,12111876,723,1340,2910],
    ["Medklopsz",2,332,4572,4629,18630,18250,6629,12154500,723,1340,2910],
    ["Gyönyörű Hercegnő",2,333,4603,4660,18753,18374,6672,12273832,725,1347,2915],
    ["Bűvkekorr",1,333,18590,6524,6452,24844,4296,41489480,348,574,16650],
    ["Féktelen Kaszás",1,333,18655,6546,6475,24931,4311,41634768,348,574,16650],
    ["Fortyogó Fúria",3,334,4723,18778,4694,18870,6777,25285800,454,711,8350],
    ["Tűzskorpió",1,334,18843,6612,6540,25183,4352,42181524,349,577,16700],
    ["A láthatatlan veszedelem",1,334,18908,6635,6563,25270,4367,42327248,349,577,16700],
    ["A Hét Törpe",2,335,4729,4787,19264,18883,6853,12689376,729,1361,2925],
    ["Hüllőkirály",2,335,4745,4803,19330,18948,6877,12733056,729,1361,2925],
    ["B. O. Farkas",2,335,4761,4820,19397,19012,6900,12776064,729,1361,2925],
    ["Ökli",3,336,4851,19286,4822,19386,6959,26132328,458,717,8400],
    ["Dzsinneri",2,336,4808,4868,19588,19204,6968,12943496,731,1368,2930],
    ["Kiskorú Pokolfajzat",2,336,4825,4884,19654,19270,6992,12987980,731,1368,2930],
    ["Tiporó",1,337,19543,6858,6783,26130,4508,44159700,352,586,16850],
    ["Hókelyhecske",3,337,4932,19608,4902,19713,7075,26651976,460,720,8425],
    ["Homályusz",3,337,4948,19674,4919,19779,7098,26741208,460,720,8425],
    ["Tükrös Bolond",1,338,19800,6948,6873,26479,4566,44881904,353,589,16900],
    ["A kárhozat hatalmas szája",3,338,4997,19866,4966,19974,7167,27084744,462,723,8450],
    ["A kárhozat hatalmas szája",2,338,4953,5013,20174,19787,7176,13415586,735,1382,2940],
    ["Belező Beszedő",1,339,20059,7039,6963,26826,4624,45604200,354,592,16950],
    ["Izgága Ördögfióka",3,339,5062,20125,5031,20238,7260,27523680,464,726,8475],
    ["Oroszlán",2,339,5017,5078,20435,20048,7268,13632640,737,1389,2945],
    ["Éneklő Gombóc",2,340,5049,5110,20563,20178,7313,13761396,739,1396,2950],
    ["Három Éhes Medve",1,340,20385,7153,7076,27267,4697,46490236,355,595,17000],
    ["Ravaszdekli",1,340,20451,7176,7099,27357,4712,46643684,355,595,17000],
    ["Mélysettengő",3,341,5176,20579,5145,20700,7422,28317600,468,732,8525],
    ["A Führer szemétdombja",1,341,20646,7245,7167,27619,4755,47228488,356,598,17050],
    ["A harc ogre harcosa",3,341,5209,20713,5178,20834,7470,28500912,468,732,8525],
    ["Szürkületi idegen",3,341,5226,20779,5195,20901,7494,28592568,468,732,8525],
    ["Ásatag",1,342,20908,7337,7258,27975,4814,47977124,357,601,17100],
    ["Voodoo csontváz",1,342,20975,7360,7282,28064,4829,48129760,357,601,17100],
    ["Szerencsés Lúd",3,342,5292,21042,5260,21168,7588,29042496,470,735,8550],
    ["Újraelosztó Robin",1,342,21109,7407,7328,28243,4860,48436744,357,601,17100],
    ["Ali, Szezám Őre",1,343,21239,7453,7373,28422,4888,48885840,358,604,17150],
    ["Rosszul Nevelt Srácok",1,343,21306,7476,7397,28512,4904,49040640,358,604,17150],
    ["A Vidám Kísértet",3,343,5375,21373,5343,21504,7707,29589504,472,738,8575],
    ["Kérődző",2,343,5328,5392,21696,21302,7715,14655776,745,1417,2965],
    ["B. O. Farkas",2,344,5361,5425,21828,21437,7762,14791530,747,1424,2970],
    ["Vak küklopsz",3,344,5442,21638,5410,21774,7802,30048120,474,741,8600],
    ["Erőskarú Lance",2,344,5394,5459,21964,21570,7810,14883300,747,1424,2970],
    ["Három Éhes Medve",3,344,5476,21773,5443,21909,7851,30234420,474,741,8600],
    ["Az ördög ügyvédje",2,345,5444,5509,22165,21772,7881,15066224,749,1431,2975],
    ["Unikor",1,345,21972,7710,7628,29410,5053,50879300,360,610,17250],
    ["Morgós Márta",2,345,5477,5543,22301,21906,7930,15158952,749,1431,2975],
    ["Szemenszede",1,345,22107,7757,7675,29591,5084,51192432,360,610,17250],
    ["Groáró",2,346,5527,5593,22504,22109,8001,15343646,751,1438,2980],
    ["Harpek",3,346,5610,22308,5577,22453,8042,31164764,478,747,8650],
    ["A láthatatlan veszedelem",1,346,22376,7851,7769,29952,5144,51966720,361,613,17300],
    ["Kalapács Józsi",1,346,22443,7875,7792,30043,5159,52124604,361,613,17300],
    ["Nagy Zaklató",1,347,22577,7922,7839,30227,5188,52594980,362,616,17350],
    ["Takonyka, az óriástakony",3,347,5695,22645,5661,22796,8163,31732032,480,750,8675],
    ["A harc ogre harcosa",2,347,5645,5712,22981,22582,8171,15717072,753,1445,2985],
    ["Zöld rex",3,347,5729,22781,5695,22932,8212,31921344,480,750,8675],
    ["Rettenetes démon",1,348,22916,8041,7957,30686,5264,53547072,363,619,17400],
    ["A szakállas hölgy",3,348,5780,22984,5746,23140,8284,32303440,482,753,8700],
    ["Valkűr",3,348,5797,23052,5763,23208,8309,32398368,482,753,8700],
    ["Az Örökifjú Péter",2,348,5746,5814,23392,22991,8316,16047718,755,1452,2990],
    ["Megabalrog",1,349,23256,8160,8075,31143,5340,54500248,364,622,17450],
    ["Mocsári csámcsogó",3,349,5865,23324,5831,23485,8406,32879000,484,756,8725],
    ["Phantasto, a Kovács",1,349,23393,8208,8122,31326,5371,54820500,364,622,17450],
    ["Buzogányos Buci",2,349,5831,5900,23736,23333,8438,16333100,757,1459,2995],
    ["Rohadt Varjú",3,350,5934,23598,5900,23764,8504,33364656,486,759,8750],
    ["Piroslámpás succubus démon",1,350,23666,8304,8218,31697,5432,55628236,365,625,17500],
    ["Iszaptrutymó",2,350,5899,5968,24012,23610,8536,16574220,759,1466,3000],
    ["Rosszindulatú Pépesítő",1,350,23803,8352,8265,31881,5464,55951156,365,625,17500],
    ["Vizkígy",3,351,6373,25351,6338,25593,9119,36034944,528,823,9280],
    ["Baba Jaga",2,351,6321,6391,25704,25372,9128,17861888,801,1614,3106],
    ["Záptojás Tóbiás",1,351,25497,8943,8856,34234,5809,60251840,386,689,18560],
    ["Nyelke",1,351,25569,8969,8881,34332,5826,60424320,386,689,18560],
    ["Kérődző",3,352,6467,25727,6432,25975,9256,36676700,531,826,9310],
    ["Boszorkány",1,352,25800,9052,8963,34646,5876,61150192,387,692,18620],
    ["Kellsellina",1,352,25872,9077,8989,34744,5893,61323160,387,692,18620],
    ["Pirotiki",3,352,6522,25945,6486,26195,9334,36987340,531,826,9310],
    ["Morgós Márta",2,353,6490,6562,26389,26060,9371,18450480,806,1631,3118],
    ["Rémiráki",1,353,26177,9183,9093,35158,5957,62229660,389,696,18680],
    ["Merlin",3,353,6598,26250,6563,26507,9442,37533912,533,830,9340],
    ["A Feltaszított",1,353,26323,9234,9144,35355,5990,62578352,389,696,18680],
    ["Izompofa",1,354,26483,9292,9202,35570,6025,63136752,390,699,18740],
    ["A Húsvéti Nyúl",2,354,6603,6675,26846,26516,9535,18826360,809,1640,3124],
    ["Poros denevér",1,354,26630,9344,9253,35767,6058,63486424,390,699,18740],
    ["Szürke vízköpő",1,354,26703,9369,9278,35866,6075,63662152,390,699,18740],
    ["Szarvas Boszorka",2,355,6869,6942,27922,27632,9910,19673984,832,1721,3182],
    ["Hüllőkirály",2,355,6888,6961,27999,27708,9937,19728096,832,1721,3182],
    ["Nyolclábú Ariane",3,355,6980,27782,6944,28092,9982,40003008,559,868,9662],
    ["Szürke sárkány",2,355,6926,6999,28152,27860,9991,19836320,832,1721,3182],
    ["Dögkeselyű",3,356,6849,27247,6812,27525,9797,39305700,540,841,9430],
    ["Kirobbani",1,356,27321,9583,9490,36706,6212,65520208,392,707,18860],
    ["Kígyózó",1,356,27395,9609,9516,36805,6229,65696924,392,707,18860],
    ["Pyrophibus",2,356,6830,6904,27766,27435,9858,19588590,813,1656,3136],
    ["A Mártírság Szolgálólánya",1,357,27632,9694,9601,37128,6281,66459120,393,710,18920],
    ["A láthatatlan veszedelem",1,357,27706,9720,9627,37228,6298,66638120,393,710,18920],
    ["Nyughatatlan lélek",1,357,27780,9746,9652,37328,6315,66817120,393,710,18920],
    ["A láthatatlan veszedelem",3,357,7001,27854,6964,28141,10017,40297912,543,844,9460],
    ["Az Új Ruhába Bújt Császár",3,358,7042,28019,7005,28311,10073,40654596,545,848,9490],
    ["Anasztázia Rubljovka",2,358,6985,7061,28395,28069,10081,20153542,818,1673,3148],
    ["Koszos bőregér",1,358,28167,9881,9786,37852,6398,67944336,395,714,18980],
    ["Koszos bőregér",1,358,28242,9907,9812,37953,6414,68125632,395,714,18980],
    ["Koszos bőregér",1,359,28407,9967,9872,38181,6450,68725800,396,717,19040],
    ["Koszos bőregér",1,359,28482,9993,9898,38281,6467,68905800,396,717,19040],
    ["Koszos bőregér",1,359,28556,10019,9924,38382,6484,69087600,396,717,19040],
    ["Koszos bőregér",1,359,28631,10045,9949,38481,6501,69265800,396,717,19040],
    ["Koszos bőregér",1,360,30492,10695,10599,41076,6876,74142176,419,787,20200],
    ["Koszos bőregér",1,360,30571,10723,10627,41182,6894,74333512,419,787,20200],
    ["Pokoli denevér",1,360,30650,10751,10654,41289,6912,74526648,419,787,20200],
    ["Poros denevér",1,360,30730,10779,10682,41396,6930,74719776,419,787,20200],
    ["Bikanyak",1,361,29191,10238,10141,39244,6625,71031640,398,725,19160],
    ["Letaszított Duhaj",1,361,29266,10265,10167,39345,6642,71214448,398,725,19160],
    ["Mocsári sárkány",2,361,7296,7374,29653,29330,10526,21234920,825,1698,3166],
    ["Szörcsi",1,361,29416,10317,10219,39546,6676,71578256,398,725,19160],
    ["Fagydémon",1,362,29585,10379,10281,39779,6712,72198888,399,728,19220],
    ["Fortyogó Fúria",1,362,29660,10406,10307,39881,6730,72384016,399,728,19220],
    ["Árnyskorpió",1,362,29736,10432,10333,39982,6747,72567328,399,728,19220],
    ["Tűzteroid",2,362,7413,7492,30128,29804,10696,21637704,828,1707,3172],
    ["Sompóni",2,363,7456,7535,30299,29980,10755,21825440,830,1715,3178],
    ["Őrjöngő lélek",1,363,30057,10543,10444,40420,6814,73564400,401,732,19280],
    ["Sütter",1,363,30132,10570,10470,40521,6831,73748224,401,732,19280],
    ["A halál tengeri csillaga",2,363,7512,7592,30528,30206,10836,21989968,830,1715,3178],
    ["Kagylek",2,364,7555,7635,30701,30383,10899,22179590,833,1724,3184],
    ["Barna vízköpő",2,364,7574,7654,30777,30458,10926,22234340,833,1724,3184],
    ["Tűzglompf",3,364,7673,30531,7633,30873,10974,45074580,560,869,9670],
    ["Az éj rettenete",1,364,30607,10738,10637,41164,6937,75124304,402,735,19340],
    ["Fagydémon",1,365,33574,11777,11672,45302,7533,82902656,438,842,21125],
    ["Letaszított Duhaj",1,365,33657,11806,11701,45414,7552,83107616,438,842,21125],
    ["Terrordémon",3,365,7700,30740,7700,34231,11100,50114184,562,872,9700],
    ["Mykon",2,365,8413,8495,34150,33972,12109,24867504,904,1974,3362],
    ["MI",3,366,7836,31182,7796,31539,11203,46299252,564,877,9730],
    ["Jegesmedve",3,366,7856,31258,7815,31616,11230,46412288,564,877,9730],
    ["Kaszásatag",2,366,7793,7875,31663,31348,11237,23009432,837,1740,3196],
    ["Megállító",2,366,7812,7894,31740,31424,11264,23065216,837,1740,3196],
    ["Toccsatapla",3,367,7938,31586,7897,31952,11349,47033344,567,880,9760],
    ["Goblinmágus",1,367,31663,11108,11004,42596,7170,78376640,405,746,19520],
    ["Fagyigátor",1,367,31739,11134,11031,42699,7188,78566160,405,746,19520],
    ["Krokokopter",2,367,7912,7996,32148,31834,11411,23429824,840,1749,3202],
    ["Pónek",3,368,8040,31992,7998,32366,11493,47772216,569,884,9790],
    ["Kirobbani",2,368,7975,8059,32403,32092,11499,23683896,842,1757,3208],
    ["Übü, az Ügyfélszolg-állat",1,368,32146,11275,11171,43252,7274,79799936,407,750,19580],
    ["Naar",2,368,8014,8098,32558,32246,11554,23797548,842,1757,3208],
    ["Hamupityóka",3,369,8142,32400,8100,32782,11641,48517360,572,887,9820],
    ["Három Kismalac",2,369,8077,8161,32815,32506,11647,24054440,845,1766,3214],
    ["Éji hullarabló",1,369,32554,11421,11315,43806,7364,81041104,408,753,19640],
    ["Bűverejű Aquirella",2,369,8115,8200,32970,32660,11702,24168400,845,1766,3214],
    ["Kiskorú Pokolfajzat",2,370,9180,9265,37230,37128,13192,27548976,943,2110,3460],
    ["Sátánka, a Pokolfajzat",1,370,36977,12967,12861,49973,7420,92699912,409,757,19680],
    ["Tűzelementál",1,370,37064,12998,12891,50089,7440,92915096,409,757,19680],
    ["Tocsigi",1,370,37150,13028,12921,50207,7460,93133984,409,757,19680],
    ["Dühlovig",2,371,8263,8348,33565,33261,11909,24746184,849,1782,3226],
    ["A Félszeg Oroszlán",1,371,33299,11679,11571,44820,7529,83365200,410,761,19760],
    ["Pokolkorcs",3,371,8387,33377,8344,33778,11986,50261664,576,895,9880],
    ["Toccsatapla",3,371,8407,33454,8364,33856,12014,50377728,576,895,9880],
    ["Démoncsatlós",3,372,8452,33635,8409,34044,12081,50793648,579,898,9910],
    ["Harapós korcs",1,372,33713,11826,11718,45383,7621,84639296,411,764,19820],
    ["A Sötétség Ura",3,372,8491,33791,8448,34202,12136,51029384,579,898,9910],
    ["Brutál",1,372,33868,11881,11772,45592,7656,85029080,411,764,19820],
    ["Tűzteroid",3,373,8556,34051,8513,34468,12227,51564128,581,902,9940],
    ["Kalapács Józsi",2,373,8488,8576,34479,34180,12233,25566640,854,1799,3238],
    ["John Nightingale kalóz",2,373,8508,8596,34558,34257,12261,25624236,854,1799,3238],
    ["Zombi",3,373,8615,34285,8571,34706,12311,51920176,581,902,9940],
    ["Rabló Hopsenplopó",1,374,34469,12092,11982,46411,7784,87020624,414,771,19940],
    ["Popoliposz",2,374,8592,8681,34900,34604,12385,25953000,857,1808,3244],
    ["Könyörtelen Kristóf",1,374,34625,12147,12036,46622,7819,87416248,414,771,19940],
    ["A halál tengeri csillaga",1,374,34703,12174,12063,46727,7837,87613128,414,771,19940],
    ["Nagy Zaklató",3,375,8750,34900,8700,42333,12500,63668832,583,905,9970],
    ["Zöld kentaur",2,375,8700,8800,35500,35239,12500,26500000,861,1820,3250],
    ["Morgó raptor",1,375,35000,12200,12100,56557,7900,106327160,415,775,20000],
    ["Gyilkológép",3,375,8850,35200,8800,42618,12600,64097472,585,908,10000],
    ["Pokoli denevér",1,376,35309,12383,12271,47556,7970,89643056,416,779,20060],
    ["Árnykobra",1,376,35388,12411,12298,47662,7988,89842872,416,779,20060],
    ["Mocsári hullarabló",1,376,35467,12439,12326,47767,8005,90040792,416,779,20060],
    ["Madárijesztő",3,376,8932,35545,8886,35994,12760,54278952,588,913,10030],
    ["Pokoli fenevad",1,377,35733,12535,12421,48131,8063,90967592,417,782,20120],
    ["h4xx0r",1,377,35812,12562,12449,48237,8081,91167928,417,782,20120],
    ["3x3 Kívánság",3,377,9018,35890,8973,36347,12886,54956664,591,916,10060],
    ["Mókasza",2,377,8947,9038,36334,36044,12891,27249264,864,1833,3262],
    ["Kardfogú Kiscica",3,378,9085,36158,9039,36622,12979,55518952,593,920,10090],
    ["Égezümm",2,378,9013,9105,36603,36317,12984,27528286,866,1841,3268],
    ["Dzsinn",2,378,9033,9125,36683,36397,13013,27588926,866,1841,3268],
    ["Áskamanter",1,378,36395,12765,12650,49030,8206,92911848,419,786,20180],
    ["Karcsú krapek",3,379,9192,36585,9146,37059,13134,56329680,596,923,10120],
    ["Mocsári glompf",2,379,9120,9212,37034,36751,13139,27930760,869,1850,3274],
    ["Szellemszagú Szürke",1,379,36744,12890,12774,49500,8283,94050000,420,789,20240],
    ["Belzebub",3,379,9252,36823,9206,37300,13219,56696000,596,923,10120],
    ["Marokmetsző, a rettenetes",2,380,9220,9300,37600,50437,13200,38432992,871,1860,3280],
    ["Éji hullarabló",3,380,9400,37000,9400,50937,13500,77627984,600,930,10200],
    ["Kirobbani",2,380,9330,9380,37800,50653,13300,38597584,873,1865,3285],
    ["Kellsellina",2,380,9370,9460,38000,50761,13400,38679880,875,1870,3290],
    ["Dzsungelskorpió",1,381,37445,13132,13015,50457,8437,96372872,422,797,20360],
    ["Poros denevér",1,381,37525,13160,13042,50564,8455,96577240,422,797,20360],
    ["Piroslámpás succubus démon",1,381,37605,13188,13070,50672,8473,96783520,422,797,20360],
    ["Kagylek",1,381,37684,13216,13098,50779,8491,96987888,422,797,20360],
    ["Árnyördi",1,382,37878,13287,13168,51046,8533,97753088,423,800,20420],
    ["Dzsungelskorpió",2,382,9442,9537,38337,38065,13599,29157790,876,1875,3292],
    ["Vérfagyasztó Varangy",1,382,38038,13343,13224,51261,8569,98164816,423,800,20420],
    ["Víziglompf",1,382,38118,13371,13252,51369,8587,98371632,423,800,20420],
    ["A Félszeg Oroszlán",1,383,38313,13437,13318,51638,8624,99144960,425,804,20480],
    ["Pókor",2,383,9550,9646,38775,38506,13752,29572608,878,1883,3298],
    ["Vérokkultista",1,383,38473,13493,13374,51854,8660,99559680,425,804,20480],
    ["Izmodon",3,383,9686,38554,9638,39070,13834,60011520,605,938,10240],
    ["Dzsinneri",1,384,38749,13593,13473,52232,8721,100546600,426,807,20540],
    ["Kiberzombi",2,384,9659,9756,39216,38950,13911,29991500,881,1892,3304],
    ["Zörgős Csontváz",3,384,9776,38910,9728,39436,13964,60731440,608,941,10270],
    ["Hüllőkirály",1,384,38991,13678,13557,52558,8775,101174152,426,807,20540],
    ["Kellsellina",3,385,9850,39350,9850,57596,14100,88928224,612,947,10330],
    ["Szürke hullarabló",1,385,56327,19741,19625,76759,12247,148144864,427,810,29375],
    ["Sátánka, a Pokolfajzat",3,385,9990,39950,9950,57834,14300,89295696,614,952,10350],
    ["Tintás Tomi",1,385,56559,19823,19705,77075,12298,148754752,427,813,29375],
    ["Vidám Végtegvesztő",2,386,9858,9956,40020,39761,14191,30775014,885,1908,3316],
    ["A bolond sikló",2,386,9878,9976,40102,39843,14220,30838482,885,1908,3316],
    ["Szürke rex",2,386,9899,9997,40183,39924,14249,30901176,885,1908,3316],
    ["Őrjöngő lélek",1,386,39872,13983,13860,53758,8969,104021728,428,815,20660],
    ["Öreg lélek",2,387,9968,10067,40465,40211,14351,31203736,888,1917,3322],
    ["Három Kismalac",2,387,9989,10087,40548,40293,14380,31267368,888,1917,3322],
    ["Szélelementál",1,387,40234,14112,13989,54251,9049,105246944,429,818,20720],
    ["Klotyómann, a barbár",2,387,10029,10128,40712,40455,14439,31393080,888,1917,3322],
    ["Sompóni",3,388,10179,40515,10129,41080,14532,63920480,617,956,10390],
    ["A halott báró",1,388,40597,14238,14113,54748,9123,106484864,431,822,20780],
    ["Csupafog",1,388,40678,14266,14142,54857,9142,106696864,431,822,20780],
    ["Ártalmatlan Plüssmackó",1,388,40760,14295,14170,54968,9160,106912760,431,822,20780],
    ["Tocsigi",1,389,40962,14369,14243,55246,9203,107729696,432,825,20840],
    ["Jégfarkas",3,389,10311,41044,10261,41620,14724,64927200,620,959,10420],
    ["A láthatatlan veszedelem",3,389,10332,41125,10281,41703,14753,65056680,620,959,10420],
    ["Pofoszaur",2,389,10251,10352,41610,41363,14757,32263140,893,1934,3334],
    ["Vizkígy",3,390,10400,41350,10350,65009,14823,101674080,622,963,10440],
    ["Gonosz kobold",1,390,41250,14450,14350,86633,9300,169367520,433,828,20900],
    ["Tűzokádó",3,390,1090,41550,10400,65266,14900,102076024,623,965,10460],
    ["A Führer szemétdombja",1,390,41750,14600,14500,86976,9380,170038080,433,830,20920],
    ["Mingáciusz",3,391,10516,41860,10465,42457,15010,66572576,624,967,10480],
    ["Az őrület sárkánya",2,391,10435,10537,42350,42111,15014,33015024,897,1950,3346],
    ["A bolond sikló",1,391,42025,14737,14609,56692,9438,111116320,434,833,20960],
    ["Fénylovi",2,391,10476,10578,42516,42277,15073,33145168,897,1950,3346],
    ["Nyolclábú Ariane",3,392,10629,42312,10578,42920,15175,67470240,627,970,10510],
    ["Halálszóró",1,392,42395,14870,14742,57192,9519,112382280,435,836,21020],
    ["Orkapa",2,392,10568,10671,42889,42654,15208,33526044,900,1959,3352],
    ["A gróf",3,392,10692,42560,10640,43171,15263,67864816,627,970,10510],
    ["Mamoton",2,393,10640,10743,43180,42950,15308,33844600,902,1967,3358],
    ["Dzsinneri",2,393,10660,10764,43263,43033,15338,33910004,902,1967,3358],
    ["Lávatrutymó",1,393,42932,15056,14926,57923,9633,114108312,437,840,21080],
    ["Öreg lélek",3,393,10806,43014,10754,43636,15423,68770336,629,974,10540],
    ["Vérszomjas Mészáros",3,394,10858,43222,10806,43851,15500,69284576,632,977,10570],
    ["Köpőkobra",2,394,10774,10878,43723,43497,15503,34362632,905,1976,3364],
    ["Rémiráki",2,394,10795,10899,43806,43580,15533,34428200,905,1976,3364],
    ["Pinkhúz",1,394,43471,15248,15117,58657,9752,115847576,438,843,21140],
    ["Problémás maci",3,395,10950,43500,10900,73096,15700,115784064,634,980,10610],
    ["Misztikus madam",2,395,10900,11000,44200,72793,15700,57652056,907,1985,3370],
    ["Beppo, a terrorbohóc",3,395,11000,43900,11000,73374,15800,116224416,635,982,10620],
    ["Az Új Ruhába Bújt Császár",1,395,44000,15300,15250,97774,9850,193592512,439,848,21200],
    ["Köpőkobra",1,396,44140,15479,15346,59572,9898,118250416,440,851,21260],
    ["Hüllőkirály",2,396,11003,11109,44647,44431,15826,35278216,909,1992,3376],
    ["Kőóriás",3,396,11130,44307,11077,44961,15882,71398064,636,985,10630],
    ["A gróf",2,396,11044,11151,44816,44599,15886,35411608,909,1992,3376],
    ["Kinyírbáló",3,397,11204,44601,11150,45264,15990,72060288,639,988,10660],
    ["Hamupityóka",2,397,11118,11225,45112,44901,15993,35741196,912,2001,3382],
    ["A dolog",3,397,11246,44769,11192,45435,16050,72332520,639,988,10660],
    ["Szerencsés Lúd",3,397,11267,44852,11213,45520,16080,72467840,639,988,10660],
    ["Tűzokádó",1,398,45065,15804,15670,60834,10096,121363832,443,858,21380],
    ["A halál tengeri csillaga",1,398,45149,15833,15699,60947,10114,121589264,443,858,21380],
    ["Vigyorgó Macska",1,398,45233,15863,15728,61061,10133,121816696,443,858,21380],
    ["Tüskés Elemésztő",2,398,11275,11383,45749,45542,16216,36342516,914,2009,3388],
    ["Bőregérbanyák",1,399,45531,15970,15835,61469,10198,122938000,444,861,21440],
    ["Rettenetes démon",1,399,45615,16000,15864,61582,10217,123164000,444,861,21440],
    ["A hobgoblin hajója",1,399,45699,16029,15894,61696,10236,123392000,444,861,21440],
    ["Iszonytató kópé",3,399,11500,45783,11446,46473,16412,74356800,644,995,10720],
    ["Hukk Barát",2,400,11400,11450,46200,46177,16350,37034216,918,2029,3395],
    ["Terror a mélyből",1,400,46000,16150,16000,62344,10400,125000000,445,865,21500],
    ["A Tiszteletre Méltó Sárkányölő",3,400,11550,46000,11500,95112,16500,152559648,645,998,10740],
    ["A Forrás Koboldja",3,400,11600,46200,11580,95286,16660,152838752,646,1000,10760],
    ["Pokoli fenevad",3,401,11672,46467,11617,47176,16651,75859008,648,1003,10780],
    ["Ártalmatlan Plüssmackó",2,401,11583,11693,46992,46801,16654,37628004,921,2034,3406],
    ["A Legyek Mészárosa",1,401,46637,16354,16216,62975,10441,126579752,446,869,21560],
    ["Kardfogú Kiscica",1,401,46721,16383,16245,63089,10460,126808888,446,869,21560],
    ["Kínozka",2,402,11679,11790,47381,47195,16795,38039168,924,2043,3412],
    ["A bolond sikló",3,402,11811,47024,11756,47746,16853,76966552,651,1006,10810],
    ["Éji hullarabló",2,402,11722,11833,47552,47366,16855,38176996,924,2043,3412],
    ["Virágszálina",2,402,11743,11854,47638,47452,16886,38246312,924,2043,3412],
    ["Miss Gyufa",1,403,47412,16626,16487,64035,10605,129350704,449,876,21680],
    ["Éneklő Gombóc",1,403,47497,16656,16517,64150,10624,129583000,449,876,21680],
    ["Gonosztaurusz",1,403,47582,16686,16546,64265,10643,129815296,449,876,21680],
    ["John Nightingale kalóz",2,403,11861,11973,48115,47934,17052,38730672,926,2051,3418],
    ["Fellám",3,404,12028,47887,11972,48632,17161,78783840,656,1013,10870],
    ["Zöld rex",2,404,11937,12049,48422,48246,17163,39079260,929,2060,3424],
    ["Szerencsés Lúd",3,404,12071,48058,12014,48805,17222,79064096,656,1013,10870],
    ["Szigopapek",2,404,11979,12092,48594,48419,17225,39219392,929,2060,3424],
    ["Égezümm",2,405,12034,12148,48816,48646,17300,39500552,931,2068,3430],
    ["Buzogányos Buci",3,405,12169,48450,12112,49208,17359,79913792,658,1017,10900],
    ["Jani vagy Pali?",3,405,12190,48535,12134,49295,17390,80055080,658,1017,10900],
    ["Nagyravágyó Béka",3,405,12212,48621,12155,49382,17421,80196368,658,1017,10900],
    ["Terrortarantella",3,406,12268,48843,12211,49612,17497,80768336,660,1021,10930],
    ["Phantasto, a Kovács",3,406,12289,48929,12232,49700,17528,80911600,660,1021,10930],
    ["Rosszcsont Denevér",2,406,12197,12311,49471,49307,17530,40135896,933,2076,3436],
    ["Szörnyűséges nyúlszörny",1,406,49100,17217,17074,66331,10977,134983584,452,887,21860],
    ["Rosszul Nevelt Srácok",3,407,12388,49324,12331,50105,17671,81771360,663,1024,10960],
    ["Könyörtelen Kristóf",2,407,12295,12410,49869,49711,17673,40564176,936,2085,3442],
    ["Izompofa",1,407,49496,17359,17216,66871,11063,136416832,453,890,21920],
    ["Kalapács Józsi",3,407,12453,49582,12396,50367,17764,82198944,663,1024,10960],
    ["Dotty Kansasból",2,408,12394,12509,50268,50115,17812,40994072,938,2093,3448],
    ["Vizkapingvi",1,408,49893,17496,17352,67414,11144,137861632,455,894,21980],
    ["Gyönyörű Hercegnő",1,408,49979,17526,17382,67531,11163,138100896,455,894,21980],
    ["Pókor",3,408,12574,50066,12516,50864,17934,83213504,665,1028,10990],
    ["Borsószámláló",1,409,50291,17639,17494,67959,11231,139315952,456,897,22040],
    ["Az Örökifjú Péter",2,409,12536,12653,50844,50697,18019,41571540,941,2102,3454],
    ["Groáró",2,409,12558,12674,50931,50784,18050,41642880,941,2102,3454],
    ["Bőregérbanyák",3,409,12696,50551,12638,51362,18110,84233680,668,1031,11020],
    ["Ostoros",1,410,50778,17807,17661,68624,11337,141022320,457,901,22100],
    ["A Hazugságok Atyja",2,410,12658,12775,51334,51193,18189,42080648,943,2110,3460],
    ["Virágszálina",1,410,50952,17868,17722,68859,11376,141505248,457,901,22100],
    ["A Kesztyűbáb",1,410,51038,17899,17752,68976,11395,141745680,457,901,22100],
    ["Kancsi és Puliszka",2,411,12758,12876,51738,51603,18330,42520872,945,2118,3466],
    ["Zombiharcos",2,411,12779,12897,51826,51692,18361,42594208,945,2118,3466],
    ["Takonyka, az óriástakony",1,411,51441,18037,17890,69527,11483,143225616,458,905,22160],
    ["Gonosz zsivány",1,411,51528,18068,17920,69644,11503,143466640,458,905,22160],
    ["A főnök",3,412,12999,51757,12939,52602,18537,86898504,675,1042,11110],
    ["A zavarodottság fődémona",3,412,13020,51844,12961,52690,18568,87043880,675,1042,11110],
    ["Problémás maci",1,412,51932,18213,18064,70197,11591,144956800,459,908,22220],
    ["Árnyördi",3,412,13064,52019,13005,52868,18631,87337936,675,1042,11110],
    ["A Tiszteletre Méltó Sárkányölő",1,413,52249,18322,18173,70634,11653,146212384,461,912,22280],
    ["Sziámi ikrek",1,413,52337,18353,18203,70752,11673,146456640,461,912,22280],
    ["Orkapa",3,413,13166,52424,13106,53284,18773,88238304,677,1046,11140],
    ["Lávaóriás",3,413,13188,52512,13128,53374,18804,88387344,677,1046,11140],
    ["Mérgekígy",3,414,13246,52744,13186,53614,18889,88999240,680,1049,11170],
    ["Gyupofa",3,414,13268,52832,13208,53703,18921,89146976,680,1049,11170],
    ["Hidegsárkány",1,414,52919,18560,18410,71546,11801,148457952,462,915,22340],
    ["Majmkós",2,414,13191,13312,53490,53375,18954,44301248,953,2144,3484],
    ["Lélekelemésztő",1,415,53240,18670,18519,71987,11870,149732960,463,919,22400],
    ["Kísértet",2,415,13271,13393,53813,53703,19065,44680896,955,2152,3490],
    ["A Három Szellem",1,415,53416,18732,18580,72224,11909,150225920,463,919,22400],
    ["Poros denevér",3,415,13437,53504,13376,54392,19158,90508288,682,1053,11200],
    ["Dögkeselyű",1,416,53738,18842,18690,72667,11979,151510688,464,923,22460],
    ["Parszifal",1,416,53826,18873,18721,72786,11999,151758816,464,923,22460],
    ["Éneklő Gombóc",3,416,13540,53915,13479,54814,19301,91429752,684,1057,11230],
    ["Égezümm",1,416,54003,18935,18782,73025,12038,152257120,464,923,22460],
    ["Hidra",3,417,13621,54238,13560,55148,19420,92207456,687,1060,11260],
    ["Oroszlán",2,417,13520,13643,54818,54722,19421,45747592,960,2169,3502],
    ["Gragosh, a pusztító",2,417,13542,13665,54907,54811,19452,45821996,960,2169,3502],
    ["Hydrospir",1,417,54504,19114,18960,73703,12148,154039264,465,926,22520],
    ["Az Ostoba Hercegnő",3,418,13747,54740,13685,55664,19596,93292864,689,1064,11290],
    ["Ali, Szezám Őre",3,418,13769,54829,13707,55754,19628,93443704,689,1064,11290],
    ["Tökfej",3,418,13791,54918,13729,55843,19659,93592864,689,1064,11290],
    ["A sötét törpék királya",2,418,13690,13814,55502,55413,19660,46436096,962,2177,3508],
    ["A rovarirtó kárhozata",3,419,13873,55244,13811,56180,19779,94382400,692,1067,11320],
    ["Éneklő Gombóc",3,419,13895,55333,13833,56272,19811,94536960,692,1067,11320],
    ["Csillagpénz",1,419,55422,19438,19282,74960,12342,157416000,468,933,22640],
    ["Púpos Zombi",3,419,13940,55511,13878,56452,19874,94839360,692,1067,11320],
    ["Heraldon",2,420,13875,14000,56250,56175,19925,47299352,967,2194,3520],
    ["Nanobot Kása",2,420,13897,14022,56340,56265,19957,47375128,967,2194,3520],
    ["Belező Beszedő",3,420,14045,55928,13982,56882,20020,95789288,694,1071,11350],
    ["Gonosztaurusz",3,420,14067,56018,14004,56972,20052,95940848,694,1071,11350],
    ["Dögkeselyű",1,421,56258,19725,19568,76104,12523,160579440,470,941,22760],
    ["Szamár Hamár",1,421,56347,19757,19599,76225,12543,160834752,470,941,22760],
    ["Zsírpacni Jéggel",2,421,14046,14172,56941,56873,20167,48000812,969,2202,3526],
    ["Kígyómágus",2,421,14068,14195,57032,56964,20199,48077616,969,2202,3526],
    ["Tintás Tomi",2,422,14129,14255,57274,57213,20288,48402200,972,2211,3532],
    ["Polip",3,422,14278,56857,14214,57836,20351,97858512,699,1078,11410],
    ["Frászitazz",2,422,14173,14300,57455,57394,20352,48555324,972,2211,3532],
    ["Szerencsés Lúd",3,422,14323,57036,14259,58019,20416,98168144,699,1078,11410],
    ["Anasztázia Rubljovka",2,423,14256,14383,57789,57735,20467,48959280,974,2219,3538],
    ["Happy Slappy a bohóc",1,423,57369,20116,19957,77621,12760,164556512,473,948,22880],
    ["Hulla Anyó",1,423,57459,20148,19988,77743,12780,164815168,473,948,22880],
    ["Lélekrabló",1,423,57549,20179,20019,77865,12800,165073792,473,948,22880],
    ["Nyúzó",1,424,57793,20268,20108,78202,12852,166179248,474,951,22940],
    ["Szerencsés Lúd",2,424,14406,14535,58396,58351,20685,49598352,977,2228,3544],
    ["Zombiharcos",2,424,14429,14558,58487,58441,20717,49674848,977,2228,3544],
    ["Tűztaréji",1,424,58063,20363,20202,78567,12912,166954880,474,951,22940],
    ["Tüskés Elemésztő",2,425,14512,14642,58824,58785,20834,50084820,979,2236,3550],
    ["Gonosz Bájoló",3,425,14664,58398,14600,59420,20898,101251680,706,1089,11500],
    ["Papripattani",3,425,14687,58489,14622,59511,20930,101406744,706,1089,11500],
    ["Undorító démon",2,425,14580,14710,59098,59058,20930,50317416,979,2236,3550],
    ["Vérszomjas Mészáros",3,426,14771,58825,14706,59858,21047,102237464,708,1093,11530],
    ["A rovarirtó kárhozata",2,426,14664,14794,59436,59405,21047,50731872,981,2244,3556],
    ["Pöttyös Dudás",1,426,59007,20689,20526,79859,13118,170498960,476,959,23060],
    ["Nyolclábú Araknit",3,426,14840,59097,14774,60136,21144,102712288,708,1093,11530],
    ["Sötétbojt",2,427,14771,14901,59867,59844,21203,51226464,984,2253,3562],
    ["Lepraklón",1,427,59436,20843,20679,80447,13211,172156576,477,962,23120],
    ["Nindcsill",1,427,59526,20875,20711,80570,13231,172419808,477,962,23120],
    ["A gróf",2,427,14839,14970,60142,60119,21300,51461864,984,2253,3562],
    ["Kiberzombi",1,428,59866,20991,20827,81037,13298,173824368,479,966,23180],
    ["Vérokkultista",1,428,59957,21023,20859,81160,13318,174088192,479,966,23180],
    ["Ligetéke",2,428,14946,15078,60575,60560,21450,51960480,986,2261,3568],
    ["A Legyek Mészárosa",2,428,14969,15101,60667,60651,21483,52038560,986,2261,3568],
    ["Szellemszagú Szürke",3,429,15163,60389,15097,61465,21608,105719800,716,1103,11620],
    ["Miss Gyufa",3,429,15186,60480,15120,61558,21641,105879760,716,1103,11620],
    ["Szigopapek",2,429,15077,15209,61102,61094,21640,52540840,989,2270,3574],
    ["Törpenövésű gnóm",2,429,15099,15232,61194,61187,21673,52620820,989,2270,3574],
    ["Fehér és Vörös, Míg a Világ Pörög",2,430,15162,15295,61446,61446,21759,52966452,991,2278,3580],
    ["Néma Múmia",3,430,15318,61006,15251,62098,21825,107056952,718,1107,11650],
    ["A vulkán szelleme",3,430,15341,61097,15274,62192,21858,107219008,718,1107,11650],
    ["Az Örökifjú Péter",1,430,61189,21456,21289,82836,13587,178511584,481,973,23300],
    ["Az ördög ügyvédje",3,431,15427,61441,15360,62546,21977,108079488,720,1111,11680],
    ["A sötét törpék királya",1,431,61533,21574,21406,83308,13661,179945280,482,977,23360],
    ["Holger Nilsson",3,431,15473,61625,15406,62733,22042,108402624,720,1111,11680],
    ["Lélekelemésztő",1,431,61716,21638,21470,83557,13702,180483120,482,977,23360],
    ["Rakító",1,432,61970,21731,21563,83908,13756,181660816,483,980,23420],
    ["Vérszomjas Báró",2,432,15448,15583,62601,62618,22168,54227188,996,2295,3592],
    ["Hidra",1,432,62154,21796,21627,84158,13797,182202064,483,980,23420],
    ["A főnök",3,432,15629,62246,15562,63371,22267,109758576,723,1114,11710],
    ["B. O. Farkas",3,433,15693,62501,15625,63635,22355,110470360,725,1118,11740],
    ["Okulcsáp",2,433,15580,15716,63135,63160,22354,54822880,998,2303,3598],
    ["Lángnyelvelőte",1,433,62685,21979,21809,84884,13906,184198272,485,984,23480],
    ["Mykon",1,433,62778,22012,21842,85009,13926,184469536,485,984,23480],
    ["Pöttyös Dudás",3,434,15826,63033,15758,64183,22548,111678416,728,1121,11770],
    ["Táncoló ogrebratyók",3,434,15850,63126,15781,64277,22581,111841984,728,1121,11770],
    ["Aggoncs",3,434,15873,63218,15805,64371,22614,112005536,728,1121,11770],
    ["Barnamedve",3,434,15896,63311,15828,64466,22647,112170840,728,1121,11770],
    ["Piroslámpás succubus démon",3,435,15960,63568,15892,64732,22735,112892608,730,1125,11800],
    ["Pokoli denevér",2,435,15847,15984,64210,64251,22734,56026872,1003,2320,3610],
    ["Tűzokádó",1,435,63754,22355,22183,86346,14138,188234272,487,991,23600],
    ["Pákosztos Medve",1,435,63846,22388,22216,86472,14159,188508960,487,991,23600],
    ["Anasztázia Rubljovka",1,436,64105,22475,22303,86829,14214,189721360,488,995,23660],
    ["Pyrophibus",2,436,15980,16118,64750,64800,22922,56635200,1005,2328,3616],
    ["Szarvas Boszorka",2,436,16004,16142,64843,64893,22955,56716480,1005,2328,3616],
    ["Sötétbojt",1,436,64384,22573,22400,87207,14276,190547296,488,995,23660],
    ["Lámpító",1,437,64643,22668,22495,87566,14331,191769536,489,998,23720],
    ["Páncélos tűzsárkány",1,437,64736,22701,22527,87692,14352,192045472,489,998,23720],
    ["Piros gnoll",1,437,64830,22733,22560,87818,14373,192321424,489,998,23720],
    ["Sziklag",1,437,64923,22766,22592,87945,14393,192599552,489,998,23720],
    ["Baba Jaga",2,438,16226,16366,65741,65808,23273,57779424,1010,2345,3628],
    ["Mocsári csámcsogó",1,438,65277,22887,22713,88432,14463,194108240,491,1002,23780],
    ["Démoncsatlós",1,438,65370,22920,22745,88558,14483,194384816,491,1002,23780],
    ["A Feltaszított",2,438,16296,16436,66024,66091,23373,58027896,1010,2345,3628],
    ["Okulcsáp",1,439,65726,23049,22874,89047,14560,195903392,492,1005,23840],
    ["Beppo, a terrorbohóc",1,439,65820,23082,22906,89174,14581,196182800,492,1005,23840],
    ["John Nightingale kalóz",1,439,65913,23115,22939,89301,14601,196462208,492,1005,23840],
    ["Árnyskorpió",2,439,16431,16572,66570,66647,23570,58649360,1013,2354,3634],
    ["Vadkóca",1,440,66270,23237,23061,89792,14678,197991360,493,1009,23900],
    ["Az anyós",1,440,66364,23270,23093,89920,14699,198273600,493,1009,23900],
    ["Henrik, a Tündéri",2,440,16544,16685,67024,67109,23727,59190136,1015,2362,3640],
    ["Popoliposz",1,440,66552,23336,23159,90174,14741,198833664,493,1009,23900],
    ["Vizkapingvi",1,441,66816,23425,23248,90540,14797,200093408,494,1013,23960],
    ["Vaddisznó",1,441,66910,23458,23281,90668,14818,200376288,494,1013,23960],
    ["Gragosh, a pusztító",1,441,67005,23491,23314,90796,14839,200659168,494,1013,23960],
    ["Szürke keselyű",2,441,16704,16846,67668,67763,23952,59902492,1017,2370,3646],
    ["Marokmetsző, a rettenetes",1,442,67364,23622,23443,91283,14916,202191840,495,1016,24020],
    ["Cerberus",2,442,16793,16936,68030,68132,24083,60364952,1020,2379,3652],
    ["Istentelen szerzetes",3,442,16960,67553,16888,68829,24153,121964992,747,1150,12010],
    ["Nagy Zaklató",1,442,67648,23721,23542,91667,14979,203042400,495,1016,24020],
    ["Toccsatapla",2,443,16907,17050,68488,68600,24242,60916800,1022,2387,3658],
    ["A vulkán szelleme",1,443,68009,23845,23665,92165,15049,204606304,497,1020,24080],
    ["Muszklikirály",1,443,68104,23878,23698,92293,15070,204890464,497,1020,24080],
    ["Rettenthetetlen Kósza",2,443,16978,17122,68774,68886,24343,61170768,1022,2387,3658],
    ["Lélekrabló",2,444,17044,17189,69043,69165,24442,61556848,1025,2396,3664],
    ["Kígyómágus",3,444,17212,68561,17140,69867,24512,124363264,752,1157,12070],
    ["A zavarodottság fődémona",2,444,17092,17236,69234,69356,24510,61726840,1025,2396,3664],
    ["Kirobbani",3,444,17260,68751,17188,70060,24580,124706800,752,1157,12070],
    ["Mókasza",3,445,17328,69020,17255,70340,24672,125486560,754,1161,12100],
    ["Homokküklopsz",2,445,17206,17351,69696,69827,24669,62285684,1027,2404,3670],
    ["A kaszás srác",3,445,17375,69210,17303,70534,24740,125832656,754,1161,12100],
    ["A Feltaszított",1,445,69306,24301,24119,93937,15332,209479504,499,1027,24200],
    ["Bronykorica",1,446,69576,24392,24210,94311,15389,210785088,500,1031,24260],
    ["A Tiszteletre Méltó Sárkányölő",1,446,69671,24426,24243,94440,15410,211073408,500,1031,24260],
    ["Gragosh, a pusztító",2,446,17369,17515,70351,70492,24898,63019848,1029,2412,3676],
    ["Mérgekígy",3,446,17539,69862,17466,71203,24969,127310960,756,1165,12130],
    ["Plutoid",3,447,17607,70133,17533,71485,25069,128101120,759,1168,12160],
    ["Merlin",3,447,17631,70229,17557,71583,25103,128276736,759,1168,12160],
    ["A fertőző fa",2,447,17508,17655,70913,71063,25100,63672448,1032,2421,3682],
    ["Trükkös Csalóka",1,447,70420,24693,24509,95464,15574,213839360,501,1034,24320],
    ["Felbőszült farkas",3,448,17747,70693,17673,72060,25264,129419760,761,1172,12190],
    ["Kis Zaklató",2,448,17623,17771,71379,71539,25262,64242024,1034,2429,3688],
    ["A kaszás srác",1,448,70885,24853,24668,96101,15667,215746752,503,1038,24380],
    ["MI",3,448,17819,70981,17745,72354,25367,129947784,761,1172,12190],
    ["Frici, a Vállalkozó",3,449,17888,71255,17814,72639,25468,130750200,764,1175,12220],
    ["Pléhtrubadúr",2,449,17763,17912,71944,72114,25465,64902600,1037,2438,3694],
    ["Szigopapek",1,449,71447,25054,24868,96871,15789,217959744,504,1041,24440],
    ["Bárányka és Hali",3,449,17960,71543,17886,72933,25571,131279400,764,1175,12220],
    ["Rozfin",3,450,18029,71818,17954,73219,25665,132087072,766,1179,12250],
    ["Klotyómann, a barbár",1,450,71914,25215,25028,97514,15890,219894064,505,1045,24500],
    ["Haragos nyúlszörny",1,450,72011,25249,25062,97644,15911,220187216,505,1045,24500],
    ["Pokoli denevér",3,450,18102,72107,18027,73514,25769,132619256,766,1179,12250],
    ["Élőholt",1,450,72204,25316,25129,97905,15954,220775776,505,1045,24500],
    ["A Forrás Koboldja",1,451,72480,25410,25222,98288,16012,222130880,506,1049,24560],
    ["Tintás Tomi",1,451,72577,25444,25256,98419,16034,222426944,506,1049,24560],
    ["Csökött Csapdázó",3,451,18244,72673,18168,74096,25967,133965568,768,1183,12280],
    ["Néma Múmia",2,451,18117,18268,73372,73562,25963,66500048,1041,2454,3706],
    ["Kínozka",3,451,18292,72867,18217,74293,26036,134321744,768,1183,12280],
    ["Vigyorgó Macska",3,452,18362,73144,18286,74582,26138,135142592,771,1186,12310],
    ["Ragorth, a bosszúálló",2,452,18235,18386,73846,74046,26135,67085676,1044,2463,3712],
    ["Öreg lélek",3,452,18410,73338,18335,74780,26207,135501360,771,1186,12310],
    ["Sütter",3,452,18435,73435,18359,74879,26242,135680752,771,1186,12310],
    ["Aljas nyúlszörny",2,452,18307,18459,74139,74340,26239,67352040,1044,2463,3712],
    ["Gyupofa",2,453,18377,18529,74419,74629,26334,67763136,1046,2471,3718],
    ["Schlabba, az iszap maga",1,453,73908,25912,25722,100240,16316,227544800,509,1056,24680],
    ["Csillagpénz",2,453,18425,18578,74615,74825,26403,67941104,1046,2471,3718],
    ["Iszapkrokodil",1,453,74103,25980,25789,100504,16359,228144080,509,1056,24680],
    ["Szarvington",2,453,18474,18626,74811,75021,26473,68119072,1046,2471,3718],
    ["A Húsvéti Nyúl",1,454,74480,26117,25926,101016,16440,229811392,510,1059,24740],
    ["Szigopapek",1,454,74578,26151,25960,101149,16461,230113968,510,1059,24740],
    ["Mocsári glompf",3,454,18745,74675,18669,76154,26684,138600288,776,1193,12370],
    ["Trapptor",1,454,74772,26220,26028,101413,16504,230714576,510,1059,24740],
    ["Dülledtszemű Dög",1,454,74870,26254,26061,101544,16526,231012608,510,1059,24740],
    ["Full Duplex Zombi",3,455,18865,75152,18788,76646,26850,139802304,778,1197,12400],
    ["Jégfarkas",2,455,18735,18890,75866,76098,26846,69401376,1051,2488,3730],
    ["Zombiharcos",3,455,18914,75347,18837,76845,26920,140165280,778,1197,12400],
    ["Mephissimo",2,455,18784,18938,76063,76295,26916,69581040,1051,2488,3730],
    ["Törpenövésű gnóm",3,455,18963,75542,18886,77044,26989,140528256,778,1197,12400],
    ["Az anyós",2,456,18879,19034,76446,76688,27048,70092832,1053,2496,3736],
    ["Bárányka és Hali",3,456,19059,75924,18981,77439,27121,141558496,780,1201,12430],
    ["A Kesztyűbáb",1,456,76022,26651,26457,103124,16775,235638336,512,1067,24860],
    ["Zombiharcos",2,456,18952,19108,76742,76985,27152,70364288,1053,2496,3736],
    ["Szikrafióka",2,456,18976,19132,76841,77084,27187,70454776,1053,2496,3736],
    ["Árnyigátor",1,457,76502,26824,26629,103784,16879,237665360,513,1070,24920],
    ["Kinyírbáló",2,457,19072,19228,77225,77478,27327,70969848,1056,2505,3742],
    ["Tükrös Bolond",3,457,19253,76699,19175,78234,27401,143324688,783,1204,12460],
    ["Terror a mélyből",3,457,19277,76797,19199,78334,27436,143507888,783,1204,12460],
    ["Blaxta",2,457,19145,19302,77522,77776,27432,71242816,1056,2505,3742],
    ["Jég Papa",3,458,19374,77181,19295,78732,27569,144551952,785,1208,12490],
    ["Takonyka, az óriástakony",2,458,19241,19398,77908,78172,27565,71761896,1058,2513,3748],
    ["Mélysettengő",1,458,77378,27128,26931,104979,17062,240926800,515,1074,24980],
    ["Fehér és Vörös, Míg a Világ Pörög",2,458,19290,19448,78107,78371,27635,71944576,1058,2513,3748],
    ["Kénköves Leviatán",1,458,77574,27197,27000,105247,17106,241541872,515,1074,24980],
    ["Kérődző",2,459,19387,19545,78494,78769,27776,72467480,1061,2522,3754],
    ["A Végítélet Harcosa",3,459,19569,77961,19490,79533,27851,146340720,788,1211,12520],
    ["Romleó és Julika",3,459,19594,78060,19515,79634,27886,146526560,788,1211,12520],
    ["Letaszított Duhaj",1,459,78158,27406,27208,106046,17232,243905792,516,1077,25040],
    ["Hótroll",2,459,19485,19644,78892,79168,27917,72834560,1061,2522,3754],
    ["Kukkacc",2,460,19557,19716,79182,79468,28016,73269496,1063,2530,3760],
    ["Farkas Péter",3,460,19741,78645,19661,80237,28091,147957024,790,1215,12550],
    ["Az őrült zsonglőr",3,460,19766,78744,19686,80338,28126,148143264,790,1215,12550],
    ["Sátánka, a Pokolfajzat",2,460,19631,19790,79481,79768,28122,73546096,1063,2530,3760],
    ["Zsírpacni Jéggel",1,460,78941,27677,27478,107117,17402,246904688,517,1081,25100],
    ["Nagyravágyó Béka",1,461,79232,27776,27576,107520,17464,248371200,518,1085,25160],
    ["Tűzokádó",3,461,19913,79331,19833,80942,28331,149580816,792,1219,12580],
    ["Azmo, a Rémálom",1,461,79430,27845,27645,107789,17508,248992592,518,1085,25160],
    ["Vigyorgó Macska",2,461,19802,19963,80172,80470,28362,74354280,1065,2538,3766],
    ["Miss Gyufa",2,461,19827,19987,80271,80571,28397,74447600,1065,2538,3766],
    ["Az Utolsó Léghajító",2,462,19900,20061,80564,80873,28505,74888400,1068,2547,3772],
    ["Takonyka, az óriástakony",2,462,19924,20086,80664,80974,28540,74981920,1068,2547,3772],
    ["Cerberus",2,462,19949,20110,80765,81075,28576,75075448,1068,2547,3772],
    ["A zavarodottság fődémona",3,462,20135,80218,20055,81854,28652,151593600,795,1222,12610],
    ["Őragálysága",2,462,19998,20160,80965,81275,28647,75260648,1068,2547,3772],
    ["Az Ostoba Hercegnő",2,463,20072,20234,81259,81580,28747,75706240,1070,2555,3778],
    ["Vaddisznó",2,463,20097,20259,81360,81681,28782,75799968,1070,2555,3778],
    ["Szemenszede",2,463,20121,20284,81460,81781,28818,75892768,1070,2555,3778],
    ["Lélekrabló",1,463,80910,28366,28162,109813,17821,254766160,521,1092,25280],
    ["A hobgoblin hajója",3,463,20334,81009,20252,82666,28930,153428096,797,1226,12640],
    ["Dülledtszemű Dög",3,464,20408,81304,20326,82973,29038,154329776,800,1229,12670],
    ["A sötét törpék királya",3,464,20433,81404,20351,83075,29074,154519504,800,1229,12670],
    ["Izomagyú Sigi",3,464,20458,81504,20376,83177,29110,154709216,800,1229,12670],
    ["Nindcsill",3,464,20483,81604,20401,83279,29145,154898944,800,1229,12670],
    ["Bárányka és Hali",1,464,81703,28649,28444,110899,17993,257840176,522,1095,25340],
    ["Blaxta",2,465,20418,20582,82656,83000,29241,77356000,1075,2572,3790],
    ["Sníva",3,465,20607,82100,20525,83791,29318,156186432,802,1233,12700],
    ["Kinyírbáló",1,465,82200,28819,28614,111581,18100,259983728,523,1099,25400],
    ["Zsírpacni Jéggel",2,465,20493,20657,82958,83304,29348,77639328,1075,2572,3790],
    ["Húsgólem",1,465,82400,28889,28683,111853,18144,260617488,523,1099,25400],
    ["Nanobot Kása",1,466,82698,28990,28784,112266,18208,262141104,524,1103,25460],
    ["Óriássárkány",1,466,82798,29026,28819,112402,18230,262458672,524,1103,25460],
    ["Démoncsatlós",2,466,20642,20807,83560,83917,29557,78378480,1077,2580,3796],
    ["A kígyótestű ember",2,466,20667,20832,83661,84019,29593,78473744,1077,2580,3796],
    ["Übü, az Ügyfélszolg-állat",2,466,20692,20858,83762,84121,29628,78569016,1077,2580,3796],
    ["Csatornapatkány",1,467,83398,29241,29033,113216,18360,264925440,525,1106,25520],
    ["Teremtmények",3,467,20958,83499,20875,85231,29816,159552432,807,1240,12760],
    ["Rozfin",2,467,20817,20983,84265,84634,29811,79217424,1080,2589,3802],
    ["Zombi",2,467,20842,21008,84366,84736,29846,79312896,1080,2589,3802],
    ["Pókerhantás",1,467,83800,29382,29173,113762,18448,266203072,525,1106,25520],
    ["Jószándékú Tündérke",1,468,84101,29484,29275,114179,18504,267749760,527,1110,25580],
    ["Arthur Király",3,468,21134,84202,21050,85954,30063,161249696,809,1244,12790],
    ["Dömpfánt",3,468,21159,84303,21076,86057,30099,161442928,809,1244,12790],
    ["Rosszul Nevelt Srácok",2,468,21017,21185,85074,85456,30093,80157728,1082,2597,3808],
    ["Sziámi ikrek",2,468,21042,21210,85175,85558,30128,80253408,1082,2597,3808],
    ["Megállító",3,469,21286,84806,21202,86577,30282,162764768,812,1247,12820],
    ["A Führer szemétdombja",2,469,21143,21311,85580,85974,30276,80815560,1085,2606,3814],
    ["Tintás Tomi",1,469,85008,29807,29596,115419,18701,271234656,528,1113,25640],
    ["Szigopapek",3,469,21362,85109,21277,86886,30390,163345680,812,1247,12820],
    ["Kígyózó",3,469,21387,85210,21303,86989,30426,163539328,812,1247,12820],
    ["Mephissimo",2,470,21294,21463,86190,86596,30488,81573432,1087,2614,3820],
    ["Arthur Király",3,470,21488,85615,21404,87408,30566,164676672,814,1251,12850],
    ["Miss Gyufa",2,470,21344,21514,86394,86800,30560,81765600,1087,2614,3820],
    ["Szürke gnoll",3,470,21539,85818,21454,87615,30638,165066656,814,1251,12850],
    ["Letaszított Duhaj",3,470,21565,85919,21480,87719,30674,165262592,814,1251,12850],
    ["Sötétbojt",2,471,21471,21641,86904,87322,30736,82431968,1089,2622,3826],
    ["Zombi",1,471,86325,30262,30049,117225,18986,276651008,530,1121,25760],
    ["A Mocsok Nagybácsija",1,471,86427,30297,30084,117363,19008,276976672,530,1121,25760],
    ["Mamoton",3,471,21717,86528,21632,88347,30887,166799136,816,1255,12880],
    ["Elefántbébi",1,471,86630,30368,30155,117638,19053,277625664,530,1121,25760],
    ["Az Ostoba Hercegnő",3,472,21820,86936,21734,88769,31037,167950944,819,1258,12910],
    ["Tocsigi",1,472,87038,30516,30302,118202,19140,279547744,531,1124,25820],
    ["Csatornapatkány",1,472,87140,30552,30338,118339,19163,279871744,531,1124,25820],
    ["Kardpengés Kígyó",3,472,21896,87241,21810,89081,31145,168541248,819,1258,12910],
    ["Tüskés Elemésztő",3,472,21922,87343,21836,89185,31182,168738016,819,1258,12910],
    ["Gonosz Bájoló",3,473,21999,87651,21913,89505,31287,169701472,821,1262,12940],
    ["Vérfagyasztó Varangy",3,473,22024,87753,21938,89609,31323,169898656,821,1262,12940],
    ["Vérpirosszka",1,473,87855,30799,30584,119319,19309,282786016,533,1128,25880],
    ["Vérfarkas",1,473,87957,30835,30619,119457,19331,283113088,533,1128,25880],
    ["Kalapács Józsi",2,473,21928,22101,88750,89195,31389,84556864,1094,2639,3838],
    ["Anasztázia Rubljovka",2,474,22006,22179,89060,89517,31503,85041152,1097,2648,3844],
    ["Gyilkológép",2,474,22031,22204,89163,89621,31540,85139952,1097,2648,3844],
    ["Koszos bőregér",1,474,88573,31056,30839,120303,19464,285719616,534,1131,25940],
    ["Koszos bőregér",1,474,88675,31092,30875,120441,19487,286047360,534,1131,25940],
    ["Koszos bőregér",1,474,88777,31128,30910,120580,19509,286377504,534,1131,25940],
    ["Koszos bőregér",1,475,89088,31233,31015,121011,19575,288006176,535,1135,26000],
    ["Koszos bőregér",1,475,89190,31269,31051,121150,19598,288336992,535,1135,26000],
    ["Koszos bőregér",1,475,89293,31305,31087,121290,19620,288670208,535,1135,26000],
    ["Koszos bőregér",1,475,89395,31341,31122,121428,19642,288998656,535,1135,26000],
    ["Koszos bőregér",1,475,89498,31377,31158,121568,19665,289331840,535,1135,26000],
    ["Pokoli denevér",1,476,89810,31482,31264,122001,19731,290972384,536,1139,26060],
    ["Élőholt",1,476,89913,31518,31299,122140,19754,291303904,536,1139,26060],
    ["Nyughatatlan lélek",1,476,90015,31554,31335,122280,19776,291637792,536,1139,26060],
    ["A láthatatlan veszedelem",2,476,22442,22617,90820,91305,32117,87104968,1101,2664,3856],
    ["Sziklag",1,476,90221,31626,31407,122558,19821,292300832,536,1139,26060],
    ["Poros denevér",3,477,22722,90534,22634,92474,32314,176810288,831,1276,13060],
    ["Haragos nyúlszörny",1,477,90637,31778,31557,123134,19911,294290272,537,1142,26120],
    ["Pléhtrubadúr",3,477,22773,90740,22685,92685,32387,177213728,831,1276,13060],
    ["Biggie, a strici",1,477,90843,31850,31629,123413,19956,294957056,537,1142,26120],
    ["Nyolclábú Ariane",3,477,22825,90946,22736,92895,32460,177615232,831,1276,13060],
    ["Dotty Kansasból",3,478,22904,91261,22815,93222,32568,178613344,833,1280,13090],
    ["Misztikus madam",1,478,91364,32029,31807,124130,20059,297291360,539,1146,26180],
    ["A halott báró",3,478,22956,91467,22867,93433,32642,179017632,833,1280,13090],
    ["Ungorth, a könyörtelen",2,478,22804,22981,92281,92793,32634,88895696,1106,2681,3868],
    ["Köviszikl",3,478,23007,91674,22918,93643,32715,179419984,833,1280,13090],
    ["Vérokkultista",1,479,91990,32254,32031,124980,20194,299952000,540,1149,26240],
    ["Pincezombi",1,479,92094,32290,32067,125120,20217,300288000,540,1149,26240],
    ["Rosszcsont Denevér",1,479,92197,32326,32103,125261,20239,300626400,540,1149,26240],
    ["Aljas nyúlszörny",1,479,92300,32362,32139,125402,20262,300964800,540,1149,26240],
    ["Páncélos tűzsárkány",2,479,23012,23190,93119,93644,32935,89898240,1109,2690,3874],
    ["Áskamanter",3,480,23270,92722,23180,94727,33088,182254752,838,1287,13150],
    ["Darabolós hüllő",3,480,23296,92826,23206,94833,33125,182458688,838,1287,13150],
    ["Aranyoskám",1,480,92929,32579,32355,126265,20398,303667328,541,1153,26300],
    ["Szürke vízköpő",1,480,93033,32615,32391,126405,20421,304004032,541,1153,26300],
    ["Borzasztó démon",3,480,23374,93136,23284,95150,33236,183068608,838,1287,13150],
    ["h4xx0r",3,481,23454,93456,23364,95483,33345,184091232,840,1291,13180],
    ["Dzsinneri",3,481,23480,93560,23390,95589,33382,184295584,840,1291,13180],
    ["Dotty Kansasból",1,481,93664,32833,32607,127272,20557,306725504,542,1157,26360],
    ["Rosszindulatú Pépesítő",1,481,93768,32869,32643,127412,20579,307062912,542,1157,26360],
    ["Mélyre Bukott",1,481,93871,32906,32680,127554,20602,307405152,542,1157,26360],
    ["A sötét törpék királya",3,482,23639,94192,23548,96241,33612,185937616,843,1294,13210],
    ["Kardfogú Kiscica",3,482,23665,94296,23574,96348,33649,186144336,843,1294,13210],
    ["Mókasza",1,482,94401,33096,32870,128282,20716,309801024,543,1160,26420],
    ["Ewilgryn",3,482,23717,94505,23626,96560,33723,186553920,843,1294,13210],
    ["Záptojás Tóbiás",2,482,23561,23743,95336,95903,33715,92642296,1116,2715,3892],
    ["Dotty Kansasból",2,483,23642,23824,95659,96238,33825,93158384,1118,2723,3898],
    ["Sötét vámpír",1,483,95036,33315,33088,129153,20844,312550272,545,1164,26480],
    ["Kénköves Leviatán",2,483,23694,23876,95869,96450,33899,93363600,1118,2723,3898],
    ["Kuklic",3,483,23902,95244,23811,97322,33982,188415392,845,1298,13240],
    ["Csangaleng",1,483,95348,33425,33196,129578,20912,313578752,545,1164,26480],
    ["Old Purplehand",1,484,95672,33544,33315,130028,20981,315317888,546,1167,26540],
    ["Rémiráki",3,484,24036,95777,23944,97873,34176,189873616,848,1301,13270],
    ["Zsákpatkány",3,484,24062,95882,23970,97980,34213,190081200,848,1301,13270],
    ["Brutál",2,484,23905,24088,96720,97315,34205,94395552,1121,2732,3904],
    ["h4xx0r",2,484,23931,24115,96826,97421,34242,94498368,1121,2732,3904],
    ["Löviteki",3,485,24196,96416,24104,98532,34399,191546208,850,1305,13300],
    ["Pléhtrubadúr",3,485,24222,96521,24130,98639,34436,191754208,850,1305,13300],
    ["A Húsvéti Nyúl",1,485,96626,33874,33644,131333,21188,319139200,547,1171,26600],
    ["Barnamedve",1,485,96730,33911,33680,131475,21211,319484256,547,1171,26600],
    ["Vizinyihi",3,485,24301,96835,24209,98960,34548,192378240,850,1305,13300],
    ["Sivatagi Elemésztő",3,486,24383,97162,24290,99301,34660,193438352,852,1309,13330],
    ["Ravaszdekli",1,486,97267,34095,33864,132213,21326,321938656,548,1175,26660],
    ["Schlabba, az iszap maga",1,486,97372,34132,33900,132356,21349,322286848,548,1175,26660],
    ["Köpőkobra",1,486,97477,34169,33937,132498,21372,322632640,548,1175,26660],
    ["Muszklikirály",2,486,24303,24488,98325,98950,34763,96377296,1125,2748,3916],
    ["Lámpító",3,487,24571,97910,24478,100071,34931,195338592,855,1312,13360],
    ["Plutoid",1,487,98016,34363,34130,133240,21487,325105600,549,1178,26720],
    ["MI",2,487,24437,24623,98867,99504,34959,97115904,1128,2757,3922],
    ["Cerberus",3,487,24650,98226,24557,100395,35043,195971040,855,1312,13360],
    ["Pléhtrubadúr",1,487,98332,34474,34240,133669,21557,326152352,549,1178,26720],
    ["Takonyka, az óriástakony",1,488,98661,34586,34352,134127,21617,327940512,551,1182,26780],
    ["Pokoli denevér",1,488,98767,34623,34389,134270,21640,328290144,551,1182,26780],
    ["Poros denevér",1,488,98872,34660,34425,134414,21663,328642240,551,1182,26780],
    ["Zöld gnoll",1,488,98978,34697,34462,134558,21687,328994304,551,1182,26780],
    ["Pokoli sárkány",1,488,99083,34734,34499,134700,21710,329341504,551,1182,26780],
    ["Éneklő Gombóc",2,489,24760,24948,100166,100832,35419,98815360,1133,2774,3934],
    ["Szürke gnoll",1,489,99520,34892,34657,135304,21803,331494784,552,1185,26840],
    ["Harpek",2,489,24812,25001,100380,101047,35495,99026064,1133,2774,3934],
    ["Undorító démon",2,489,24839,25027,100486,101154,35532,99130920,1133,2774,3934],
    ["A Forrás Koboldja",3,489,25054,99837,24959,102054,35617,200025840,860,1319,13420],
    ["Tűzskorpió",3,490,25137,100170,25042,102400,35730,201113600,862,1323,13450],
    ["Jeges Horror",3,490,25164,100276,25069,102508,35768,201325712,862,1323,13450],
    ["Az Örökifjú Péter",1,490,100382,35191,34954,136484,21989,335068224,553,1189,26900],
    ["A Hét Túsz",3,490,25217,100488,25122,102726,35844,201753856,862,1323,13450],
    ["Majmkós",3,490,25243,100594,25148,102834,35882,201965984,862,1323,13450],
    ["Csirpili",1,491,100928,35378,35140,137236,22106,337600576,554,1193,26960],
    ["Lélekelemésztő",3,491,25354,101034,25259,103290,36033,203274720,864,1327,13480],
    ["Szuperbérgyilkos",1,491,101140,35452,35214,137525,22153,338311488,554,1193,26960],
    ["Rosszindulatú Karózó",1,491,101247,35490,35251,137670,22176,338668192,554,1193,26960],
    ["Dzsungelskorpió",1,491,101353,35527,35288,137814,22200,339022432,554,1193,26960],
    ["Full Duplex Zombi",3,492,25518,101688,25422,103965,36271,205018976,867,1330,13510],
    ["Pókor",3,492,25544,101795,25449,104074,36309,205233920,867,1330,13510],
    ["Gyilkológép",1,492,101901,35725,35486,138559,22317,341547936,555,1196,27020],
    ["Zombi",1,492,102008,35762,35523,138704,22341,341905344,555,1196,27020],
    ["Csillagpénz",1,492,102114,35799,35560,138849,22364,342262784,555,1196,27020],
    ["Mykon",3,493,25709,102451,25613,104751,36538,206987968,869,1334,13540],
    ["Jégfarkas",3,493,25736,102558,25639,104860,36576,207203360,869,1334,13540],
    ["Törpenövésű gnóm",1,493,102665,35988,35748,139606,22472,344826816,557,1200,27080],
    ["Rettenetes mérgező kobold",2,493,25597,25789,103542,104270,36604,103018760,1142,2807,3958],
    ["Csigavér",1,493,102878,36063,35822,139896,22519,345543104,557,1200,27080],
    ["Megabalrog",2,494,25708,25901,103988,104729,36766,103681712,1145,2816,3964],
    ["Haragos nyúlszörny",3,494,25927,103323,25831,105650,36853,209187008,872,1337,13570],
    ["Vérokkultista",3,494,25954,103430,25858,105759,36891,209402816,872,1337,13570],
    ["Trükkös Csalóka",3,494,25981,103537,25884,105868,36929,209618640,872,1337,13570],
    ["A sötét törpék királya",3,494,26008,103644,25911,105978,36967,209836448,872,1337,13570],
    ["Halálszóró",2,495,25899,26093,104760,105517,37035,104672864,1147,2824,3970],
    ["Árnykobra",2,495,25926,26120,104868,105626,37073,104780992,1147,2824,3970],
    ["Homokvihar",1,495,104198,36528,36285,141710,22803,351440800,559,1207,27200],
    ["Fáramumm",3,495,26174,104306,26076,106660,37198,211613440,874,1341,13600],
    ["Mocsári gorgó",1,495,104413,36603,36359,142002,22850,352164960,559,1207,27200],
    ["Csirpili",1,496,104754,36718,36475,142476,22922,354052864,560,1211,27260],
    ["Sárkány",2,496,26118,26313,105642,106415,37342,105776512,1149,2832,3976],
    ["Zöld kentaur",3,496,26340,104969,26242,107345,37429,213401856,876,1345,13630],
    ["Mocsári nimfa",1,496,105076,36831,36587,142913,22993,355138816,560,1211,27260],
    ["Gyilkos nyúlszörny",1,496,105184,36869,36624,143059,23016,355501600,560,1211,27260],
    ["Hidra",1,497,105526,36995,36750,143535,23089,357402144,561,1214,27320],
    ["Füles tompor",1,497,105634,37033,36788,143682,23112,357768192,561,1214,27320],
    ["Ártalmatlan Plüssmackó",2,497,26337,26534,106527,107317,37660,106887728,1152,2841,3982],
    ["Hörgő Hulla",1,497,105849,37108,36862,143975,23159,358497760,561,1214,27320],
    ["A Hercig Herceg",2,497,26391,26588,106744,107536,37736,107105856,1152,2841,3982],
    ["Virágszálina",3,498,26674,106301,26575,108720,37903,217005120,881,1352,13690],
    ["Jószándékú Tündérke",1,498,106409,37300,37054,144746,23270,361141280,563,1218,27380],
    ["A bolond sikló",3,498,26728,106517,26629,108941,37980,217446240,881,1352,13690],
    ["Kőtroll",2,498,26557,26755,107415,108221,37969,108004560,1154,2849,3988],
    ["Papripattani",3,498,26782,106733,26683,109162,38057,217887360,881,1352,13690],
    ["A Három Szellem",1,499,107078,37541,37293,145665,23414,364162496,564,1221,27440],
    ["Klotyómann, a barbár",1,499,107187,37579,37331,145812,23437,364529984,564,1221,27440],
    ["Arthur Király",3,499,26923,107295,26824,109743,38261,219486000,884,1355,13720],
    ["Csupafog",3,499,26950,107403,26851,109853,38300,219706000,884,1355,13720],
    ["Kócos Jani",1,499,107511,37692,37444,146253,23508,365632512,564,1221,27440],
    ["Dögkeselyű",1,500,107858,37810,37561,146735,23582,367571168,565,1225,27500],
    ["Gragosh, a pusztító",2,500,26892,27091,108763,109600,38446,109819200,1159,2866,4000],
    ["Groáró",3,500,27118,108075,27019,110547,38534,221536192,886,1359,13750],
    ["Kukkacc",1,500,108183,37924,37674,147177,23653,368678400,565,1225,27500],
    ["Mocsári nimfa",1,500,108292,37962,37712,147326,23676,369051616,565,1225,27500],
    ["Sníva",3,501,34075,135800,33950,138915,48412,278941312,888,1363,13780],
  ];

  // ---------- Harcosok felépítése ----------
  const COWBOY = 51;
  function buildFighter(save, equipment, potions, now) {
    const s = save.split('/').map(num);
    const cls = s[20] & 0xffff;
    if (!CLASSES[cls]) return null;
    const f = {
      cls, lvl: s[3] & 0xffff, attrs: [0, 1, 2, 3, 4].map((i) => s[30 + i] + s[35 + i]),
      armor: s[23], group: s[26] || 0, glad: Math.min(15, Math.max(0, s[69] || 0)), block: 0, res: [0, 0, 0],
      w1: null, w2: null, first: false, crit: false, boss: false, hp: 0,
    };
    let hpRune = 0;
    const e = (equipment ?? '').split('/').map(num);
    for (let slot = 0; slot < 10; slot++) {
      const it = e.slice(slot * ITEM_LEN, (slot + 1) * ITEM_LEN);
      const type = it[0] & 0xff;
      if (!type) continue;
      if (it[2] === COWBOY) f.first = true;
      const at = [7, 8, 9].find((i) => it[i] >= 31 && it[i] <= 42);
      const rune = at ? it[at] : 0;
      const val = at ? it[at + 3] : 0;
      if (type === 1) {
        const w = { min: it[5], max: it[6], rune: rune >= 40 ? rune - 40 : -1, val };
        if (it[2] > 0) f.crit = true;
        if (slot === 9) f.w2 = w;
        else f.w1 = w;
      } else if (type === 2) {
        f.block = it[5];
      }
      if (rune === 35) hpRune += val;
      if (rune >= 36 && rune <= 38) f.res[rune - 36] += val;
      if (rune === 39) f.res = f.res.map((r) => r + val);
    }
    f.res = f.res.map((r) => Math.min(75, r));
    const p = (potions ?? '').split('/').map(num);
    const life = [1, 2, 3].some((i) => p[i] === 16 && (!p[i + 3] || p[i + 3] > now));
    f.hp = Math.ceil(f.attrs[3] * CLASSES[cls].hp * (f.lvl + 1) * (life ? 1.25 : 1) *
      (1 + (s[28] || 0) / 100) * (1 + Math.min(15, hpRune) / 100));
    return f;
  }

  function bossFighter(b) {
    const w = { min: b[9] ?? 1, max: b[10] ?? 2, rune: b[12] ?? -1, val: b[13] ?? 0 };
    return {
      cls: b[1], lvl: b[2], attrs: b.slice(3, 8), hp: b[8], armor: b[11], w1: w, w2: b[1] === ASSASSIN ? w : null,
      block: b[17] ?? 25, res: b.length > 12 ? b.slice(14, 17) : [0, 0, 0], group: 0, glad: 0, first: false, crit: false, boss: true,
    };
  }

  // ---------- Tárolás ----------
  const PREFIX = 'sfalbum1:';
  const MAX_PLAYERS = 6000; // a localStorage kb. 5 MB
  const load = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(PREFIX + key)) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const store = (key, value) => {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch (e) {
      console.warn('[SF Album] nem sikerült menteni', e);
    }
  };

  const ui = Object.assign({ x: 12, y: 12, open: true, listLevel: 0, autoChance: 80, autoNew: 1, autoMax: 10, autoMush: 0, autoMushNew: 3, cards: {} }, load('ui', {}));
  let host = null;
  // { name, level, book (nyers) | null, extra: [pozíciók], raw: {save, equip, potions}, ... élő értékek }
  let me = null;
  let myFighter = null;
  let mySig = '';
  let owned = new Set();
  // azonosító -> { n: név, l: szint, g: klán, t: idő, i: tárgyak, f: harcos, x: vereség ideje, xs: az akkori erőd }
  let players = {};
  let lastSeen = null;
  let arenaSeen = ''; // melyik karakternél jött már friss arénaadat ebben a betöltésben

  const meKey = () => `${host}:me:${me.name}`;
  const saveMe = () => store(meKey(), me);
  const serverNow = () => Date.now() / 1000 + (me?.offset ?? 0);
  function rebuildOwned() {
    owned = me?.book ? parseBook(me.book) : new Set();
    for (const pos of me?.extra ?? []) owned.add(pos);
  }
  function rebuildMe() {
    myFighter = me?.raw?.save ? buildFighter(me.raw.save, me.raw.equip, me.raw.potions, serverNow()) : null;
    mySig = JSON.stringify(myFighter);
  }
  // Akitől kikaptál, azt addig nem ajánljuk, amíg a tulajdonságaid összege nem nőtt legalább 10%-ot.
  const strength = () => (myFighter ? myFighter.attrs.reduce((sum, v) => sum + v, 0) : 0);
  const stillBeatsMe = (p) => Boolean(p?.x) && strength() < (p.xs ?? 0) * 1.1;
  const missingOf = (p) => p.i.filter((pos) => !owned.has(pos));
  function savePlayers() {
    const ids = Object.keys(players);
    if (ids.length > MAX_PLAYERS) {
      ids.sort((a, b) => players[a].t - players[b].t);
      for (const id of ids.slice(0, ids.length - MAX_PLAYERS)) delete players[id];
    }
    store(`${host}:players`, players);
  }

  // ---------- Válaszok feldolgozása ----------
  function handle(url, text) {
    const u = new URL(url);
    const data = parseResponse(text);
    if ('error' in data) return;
    let changed = false;

    // A bejelentkezés válasza mondja meg, melyik szerveren és kivel játszol.
    if (data.ownplayername && (u.host !== host || data.ownplayername !== me?.name)) {
      host = u.host;
      players = load(`${host}:players`, {});
      me = Object.assign({ name: data.ownplayername, level: 0, book: null, extra: [], raw: {} },
        load(`${host}:me:${data.ownplayername}`, {}));
      lastSeen = null;
      rebuildOwned();
      rebuildMe();
      changed = true;
    }
    if (!me || u.host !== host) return;
    noteSession(data);

    if (num(data.timestamp) > 1e9) me.offset = num(data.timestamp) - Date.now() / 1000;
    if (readLive(data)) changed = true;
    if (Object.keys(data).some((k) => k.startsWith('expedition')) && readExpedition(data, u.searchParams.get('req') ?? '', decodeParams(u.searchParams.get('params')))) changed = true;

    if (data.otherplayername && data.otherplayersaveequipment && data.otherplayersavecharacter &&
        data.otherplayername !== me.name) {
      const s = data.otherplayersavecharacter.split('/').map(num);
      if (s[1]) {
        const p = {
          n: data.otherplayername, l: s[3] & 0xffff, r: s[7] || 0, g: data.otherplayergroupname || '', t: Date.now(),
          i: parseEquipment(data.otherplayersaveequipment),
          f: buildFighter(data.otherplayersavecharacter, data.otherplayersaveequipment, data.otherplayersavepotions, serverNow()),
        };
        if (players[s[1]]?.x) Object.assign(p, { x: players[s[1]].x, xs: players[s[1]].xs });
        players[s[1]] = p;
        lastSeen = s[1];
        savePlayers();
        changed = true;
      }
    }

    // Megnyert aréna-harc után az ellenfél tárgyai bekerülnek az albumba.
    if (data.fightresult && u.searchParams.get('req') === 'PlayerArenaFight') {
      const target = decodeParams(u.searchParams.get('params')).split('/')[0];
      const p = Object.values(players).find((q) => q.n === target) ?? rosterByName(target);
      if (p) {
        if (num(data.fightresult.split('/')[0]) !== 0) {
          // Album nélkül a győzelem semmit sem gyűjt be.
          if (me.book) me.extra = [...new Set([...me.extra, ...p.i])];
          delete p.x;
          delete p.xs;
        } else {
          p.x = Date.now();
          p.xs = strength();
        }
        savePlayers();
        rebuildOwned();
        changed = true;
      }
    }

    // Alvilági csalás eredménye: akitől kikaptál, azt nem ajánljuk újra, amíg az egységeid nem erősödnek.
    if (data.fightresult && u.searchParams.get('req') === 'UnderworldAttack') {
      const id = decodeParams(u.searchParams.get('params')).split('/')[0];
      if (num(id)) {
        me.lures = { ...me.lures, [id]: { won: num(data.fightresult.split('/')[0]) !== 0, sig: underworld()?.sig } };
        changed = true;
      }
    }

    if (data.scrapbook) {
      const fresh = parseBook(data.scrapbook); // hibás adatnál kivételt dob, a régi album marad
      me.book = data.scrapbook;
      me.extra = [];
      owned = fresh;
      changed = true;
    }

    if (changed) {
      saveMe();
      scheduleRender();
    }
  }

  // Saját élő értékek: statok, gomba, kaland, várakozások, kazamaták.
  function readLive(data) {
    let changed = false;
    const list = (key) => (data[key] ? data[key].split('/').map(num) : null);
    const raw = { save: data.ownplayersavecharacter, equip: data.ownplayersaveequipment, potions: data.ownplayersavepotions };
    for (const [key, value] of Object.entries(raw)) {
      if (!value || (key === 'save' && value.split('/').length < 40)) continue;
      me.raw[key] = value;
      changed = true;
    }
    if (changed) {
      const s = (me.raw.save ?? '').split('/').map(num);
      me.level = s[3] & 0xffff;
      me.bookCount = Math.max(0, (s[66] || 0) - 10000);
      me.mount = { kind: s[21] & 0xff, end: s[29] };
      rebuildMe();
    }
    const res = list('resources');
    if (res) {
      Object.assign(me, { mush: res[1], gold: Math.floor(res[2] / 100), glass: res[4], wood: res[5], stone: res[7], souls: res[11] || 0, fruits: res.slice(12, 17) });
      changed = true;
    }
    const st = list('characterstatus');
    if (st && st.length > 21) {
      Object.assign(me, {
        action: st[1], actionEnd: st[3], beerMax: st[5], thirst: Math.round(st[6] / 60), beers: st[7], petAt: st[20], dungeonAt: st[21],
      });
      changed = true;
    }
    const ar = list('arena');
    if (ar) {
      Object.assign(me, { arenaAt: ar[0], arenaXp: ar[1], arenaIds: ar.slice(2, 5).filter((id) => id > 0) });
      arenaSeen = meKey();
      changed = true;
    }
    // Boltok, hátizsák, erőd: nyersen tároljuk, a 75-ös rész értelmezi.
    for (const [key, name] of [['storeitemsshakes', 'shopW'], ['storeitemsfidget', 'shopM'], ['backpack', 'bag'],
      ['itemlevelshop', 'maxQ'], ['fortress', 'fort'], ['fortressprice', 'fortPrice'], ['fortressgroupprice', 'hokPrice'],
      ['ownpets', 'pets'], ['maxpetlevel', 'maxPet'], ['owntower', 'tower'], ['underworldprice', 'hellPrice'], ['underworldupgradeprice', 'hellUnits']]) {
      const value = list(key);
      if (!value) continue;
      me[name] = name === 'maxQ' || name === 'maxPet' ? value[0] : value;
      if (name === 'pets' || name === 'tower') me[`${name}Seen`] = serverNow(); // a napi számlálók csak aznap érvényesek
      changed = true;
    }
    const group = list('owngroupsave');
    if (group && group.length > 7) {
      me.guildXp = group[7] & 0xffff;
      changed = true;
    }
    const events = list('events');
    if (events && events.length >= 8) {
      me.events = events[1];
      me.eventsEnd = events[4] > 1e9 ? events[4] : 0;
      changed = true;
    }
    for (const [key, name] of [['dungeonprogressshadow', 'shadow'], ['companionequipment', 'mateEquip']]) {
      const value = list(key);
      if (!value || (name === 'mateEquip' && value.length < 3 * 10 * ITEM_LEN)) continue;
      me[name] = value;
      changed = true;
    }
    const light = list('dungeonprogresslight');
    if (light) {
      me.light = light;
      changed = true;
    }
    return changed;
  }

  function decodeParams(b64) {
    try {
      const bin = atob((b64 ?? '').replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/'));
      return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    } catch {
      return '';
    }
  }

  // ---------- Gyorsaság ----------
  // A te kattintásod az első: amíg a játék kérése fut, vagy épp kattintgatsz, a segéd nem küld semmit, és nem számol a fő szálon.
  let lastTouch = -1e9; // mikor nyúltál utoljára a játékhoz (performance.now)
  let gameBusy = 0; // ennyi kérésre vár most a játék
  for (const type of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(type, (e) => { if (e.isTrusted) lastTouch = performance.now(); }, { capture: true, passive: true });
  /** Akkor futtatja, amikor a játéknak nincs dolga, de legfeljebb ennyi ezredmásodperc múlva. */
  const whenIdle = (fn, timeout) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout }) : setTimeout(fn, 0));
  /**
   * Megvárja, amíg nem játszol: nincs futó kérés, és ennyi ideje nem nyúltál a játékhoz. A szerver egyszerre csak egy kérést szolgál ki,
   * ezért amit a segéd közben küld, az a te kattintásodat tartaná fel.
   */
  async function gameQuiet(idle, atMost = Infinity) {
    const until = performance.now() + atMost;
    while ((gameBusy || performance.now() - lastTouch < idle) && performance.now() < until && autoLive()) {
      auto.waiting = true;
      await new Promise((r) => { setTimeout(r, 250); });
    }
    auto.waiting = false;
  }

  // A böngésző minden kérés elé egy külön előkérést (CORS preflight) küldene, mert a játék saját pg- fejléceket használ: így minden
  // kattintás két kör a szerverig. Az asztali programban ezeket a fejléceket a program teszi rá a kérésre, így elég egy kör.
  const desktop = window.sfAsztali; // böngészőben nincs ilyen, ott minden marad a régiben
  const isPg = (name) => /^pg-/i.test(name);
  /** A pg- fejléceket átadja a programnak; igaz, ha átvette, és a kérésből ki lehet hagyni őket. */
  function handOver(url, headers) {
    if (!desktop || !headers.length || !headers.every(([name]) => isPg(name))) return false;
    try {
      return desktop.fejlec(url, headers) === true;
    } catch {
      return false;
    }
  }

  // ---------- Hálózati figyelés ----------
  const GAME_URL = /^https:\/\/[^/]+\.sfgame\.[a-z]+\/(cmd|req)\.php/i;
  const safeHandle = (url, text) => {
    try {
      handle(url, text);
    } catch (e) {
      console.warn('[SF Album] nem értelmezhető válasz', e);
    }
  };

  // A játék legutóbbi kérésének formája (cím, fejlécek). Csak az automata támadás használja, és csak a memóriában él.
  let gameRequest = null; // { url, headers: [[név, érték]], credentials }
  let oddRequest = ''; // ha a játék nem az ismert formában kérdez, itt látszik, hogyan
  const plainFetch = window.fetch.bind(window);
  const gameFetch = (url, init) => (handOver(url, init.headers) ? plainFetch(url, { ...init, headers: [] }) : plainFetch(url, init));
  /** A játék válaszát csak akkor dolgozzuk fel, amikor ő már végzett vele. */
  const handleLater = (url, text) => whenIdle(() => safeHandle(url, text), 150);
  function noteRequest(url, method, headers, credentials) {
    const req = new URL(url).searchParams.get('req') ?? '';
    // A bejelentkezés még a régi azonosítóval megy ki, abból nem lehet mintát venni.
    if (!GAME_URL.test(url)) return;
    if (/login|create/i.test(req)) {
      gameRequest = null; // karakterváltáskor a régi karakter azonosítóival többé nem mehet ki kérés
      return;
    }
    if (!/\/cmd\.php/i.test(url) || method.toUpperCase() !== 'GET' || !req) {
      oddRequest = `${method.toUpperCase()} ${new URL(url).pathname}`;
      return;
    }
    if (!gameRequest) console.info('[SF Album] kérésforma:', method.toUpperCase(), new URL(url).pathname, [...new URL(url).searchParams.keys()].join(), '| fejlécek:', headers.map(([k]) => k).join());
    gameRequest = { url, headers, credentials };
  }
  /** Ha a szerver új azonosítót ad, a mintában is azt használjuk. */
  function noteSession(data) {
    if (!gameRequest) return;
    if (data.cryptoid) {
      const url = new URL(gameRequest.url);
      url.searchParams.set('sid', data.cryptoid);
      gameRequest.url = url.href;
    }
    if (data.sessionid) gameRequest.headers = gameRequest.headers.map(([k, v]) => [k, k.toLowerCase() === 'pg-session' ? data.sessionid : v]);
  }

  window.fetch = new Proxy(window.fetch, {
    async apply(target, self, args) {
      let ours = false;
      let asset = null;
      try {
        const [input, init = {}] = args;
        const url = new URL(input?.url ?? input, location.href).href;
        asset = ASSET.exec(url);
        if (GAME_URL.test(url)) {
          ours = true;
          const method = init.method ?? input?.method ?? 'GET';
          const headers = [...new Headers(init.headers ?? input?.headers)];
          noteRequest(url, method, headers, init.credentials ?? input?.credentials ?? 'same-origin');
          if (method.toUpperCase() === 'GET' && handOver(url, headers)) args = [input?.url ? new Request(input, { headers: [] }) : input, { ...init, headers: [] }];
        }
      } catch { /* a játékot semmi esetre se zavarjuk */ }
      if (asset) return assetFetch((a) => target.apply(self, a), args, asset.input, asset);
      if (!ours) return target.apply(self, args);
      gameBusy++;
      try {
        const response = await target.apply(self, args);
        response.clone().text().then((t) => handleLater(response.url, t), () => {});
        return response;
      } finally {
        gameBusy--;
      }
    },
  });

  const xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    const full = new URL(url, location.href).href;
    this.sfAlbumHeaders = null;
    this.sfAlbumUrl = '';
    if (GAME_URL.test(full)) {
      const headers = this.sfAlbumHeaders = [];
      this.addEventListener('loadstart', () => noteRequest(full, method, headers, this.withCredentials ? 'include' : 'same-origin'), { once: true });
      this.sfAlbumUrl = method.toUpperCase() === 'GET' ? full : '';
      this.addEventListener('loadstart', () => { gameBusy++; }, { once: true });
      this.addEventListener('loadend', () => { gameBusy--; }, { once: true });
      this.addEventListener('load', () => {
        try {
          const r = this.response;
          const text = typeof r === 'string' ? r : r instanceof ArrayBuffer ? new TextDecoder().decode(r) : null;
          if (text) handleLater(full, text);
        } catch { /* a játékot semmi esetre se zavarjuk */ }
      }, { once: true });
    }
    return xhrOpen.call(this, method, url, ...rest);
  };
  const xhrHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    this.sfAlbumHeaders?.push([name, value]);
    if (desktop && this.sfAlbumUrl && isPg(name)) return undefined; // a send() dönti el, ki teszi rá
    return xhrHeader.call(this, name, value);
  };
  const xhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    if (desktop && this.sfAlbumUrl && this.sfAlbumHeaders) {
      const pg = this.sfAlbumHeaders.filter(([name]) => isPg(name));
      if (pg.length && !handOver(this.sfAlbumUrl, pg)) for (const [name, value] of pg) xhrHeader.call(this, name, value);
    }
    return xhrSend.apply(this, args);
  };

  // ---------- A játék képei ----------
  // A játék egy képernyő képeit csak akkor tölti le, amikor először odamész, és tíz perc múlva mindet újra lekérdezi. Emiatt várat magára
  // például a kazamata. A cím tartalmazza a fájl ellenőrző összegét, tehát ami egyszer megjött, az sosem avul el: nem kérdezünk rá újra.
  // Az asztali program ezen felül előre le is tölti a képeket (egyszer, játékfrissítés után újra), ezért utána minden képernyő a lemezről nyílik.
  const ASSET = /^(https:\/\/cdn\.sfgame\.net\/[^?]+\/WebGL\/)([^?]+)\?(h=[0-9a-f]{32}|t)/i;
  const assets = { busy: 0, at: -1e9, base: '', left: 0, total: 0 };
  const ASSET_VOICE = /^sounds\/voice\/(\w+)\//; // a beszédhang öt nyelven van meg, csak az kell, amelyiket a játék kéri
  const assetNeeded = (name, voice) => !/_sd(\/|$|-)/.test(name) && (ASSET_VOICE.exec(name)?.[1] ?? voice) === voice; // _sd: kis felbontás
  // Ebben a sorrendben töltjük: kazamaták, a többi képernyő, szörnyek és hangok, végül a ritkán kellő képek.
  const ASSET_ORDER = [/^(dungeon|tower|elemental|dot\/|locations\/(portal|tower|dot))/, /^(?!monsters|sounds\/|achievements\/|worldboss\/|mushroomdealer\/|portraits\/special|items\/legendaries)/, /^(monsters|sounds\/)/, /./];
  const assetRank = (name) => ASSET_ORDER.findIndex((r) => r.test(name));

  /** LZ4 kicsomagolás (a Unity így tömöríti a képlistát). */
  function unpackLz4(src, size) {
    const out = new Uint8Array(size);
    let i = 0;
    let o = 0;
    const more = (n) => {
      if (n !== 15) return n;
      let c;
      do {
        c = src[i++];
        n += c;
      } while (c === 255);
      return n;
    };
    while (i < src.length) {
      const token = src[i++];
      const plain = more(token >> 4);
      out.set(src.subarray(i, i + plain), o);
      i += plain;
      o += plain;
      if (i >= src.length) break;
      const from = o - (src[i] | (src[i + 1] << 8));
      i += 2;
      const copy = more(token & 15) + 4;
      if (from < 0 || from >= o) throw new Error('hibás tömörítés');
      for (let k = 0; k < copy; k++) out[o++] = out[from + k];
    }
    if (o !== size) throw new Error('hibás méret');
    return out;
  }

  /** A játék képlistája (Unity AssetBundleManifest): [név, ellenőrző összeg] párok. */
  function readAssetList(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const latin = new TextDecoder('latin1');
    const unpack = (src, size, kind) => {
      if (kind === 0) return src;
      if (kind === 2 || kind === 3) return unpackLz4(src, size);
      throw new Error(`ismeretlen tömörítés (${kind})`);
    };
    let at = 0;
    const text = () => {
      const end = bytes.indexOf(0, at);
      const s = latin.decode(bytes.subarray(at, end));
      at = end + 1;
      return s;
    };
    if (text() !== 'UnityFS') throw new Error('ismeretlen formátum');
    at += 4;
    text();
    text();
    at += 8;
    const [packed, plain, flags] = [view.getUint32(at), view.getUint32(at + 4), view.getUint32(at + 8)];
    if (flags & 0x80) throw new Error('ismeretlen elrendezés');
    at = (at + 12 + 15) & ~15;
    const info = unpack(bytes.subarray(at, at + packed), plain, flags & 63);
    at += packed;
    if (flags & 0x200) at = (at + 15) & ~15;
    const table = new DataView(info.buffer, info.byteOffset, info.byteLength);
    const blocks = Array.from({ length: table.getUint32(16) }, (_, i) => {
      const size = table.getUint32(24 + i * 10);
      const block = unpack(bytes.subarray(at, at + size), table.getUint32(20 + i * 10), table.getUint16(28 + i * 10) & 63);
      at += size;
      return block;
    });
    const data = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0));
    blocks.reduce((n, b) => (data.set(b, n), n + b.length), 0);

    // A névsor és az összegek két egymást követő tömb, ugyanannyi elemmel; a helyüket az árulja el, hogy végig értelmesek.
    const d = new DataView(data.buffer);
    const readAt = (o) => {
      const count = d.getUint32(o, true);
      if (count < 20 || count > 50000) return null;
      const names = new Map();
      let i = o + 4;
      for (let n = 0; n < count; n++) {
        if (i + 8 > data.length) return null;
        const id = d.getInt32(i, true);
        const size = d.getUint32(i + 4, true);
        if (!size || size > 300 || i + 8 + size > data.length) return null;
        const name = latin.decode(data.subarray(i + 8, i + 8 + size));
        if (!/^[\w./ -]+$/.test(name)) return null;
        names.set(id, name);
        i = (i + 8 + size + 3) & ~3;
      }
      i += 4 + 4 * d.getUint32(i, true);
      if (d.getUint32(i, true) !== count) return null;
      i += 4;
      const list = [];
      for (let n = 0; n < count; n++) {
        const hash = [...data.subarray(i + 4, i + 20)].map((b) => b.toString(16).padStart(2, '0')).join('');
        list.push([names.get(d.getInt32(i, true)), hash]);
        i += 24 + 4 * d.getUint32(i + 20, true);
      }
      return list;
    };
    for (let o = 0; o + 8 < data.length; o += 4) {
      const list = readAt(o);
      if (list) return list;
    }
    throw new Error('nincs benne névsor');
  }

  /** A játék egyik képcsomagját kéri: ami megvan a lemezen, azért nem megy ki kérés. */
  async function assetFetch(run, args, url, [, base, name, kind]) {
    const fixed = kind[0] === 'h';
    const voice = ASSET_VOICE.exec(name)?.[1];
    if (voice && voice !== load('hang', 'en')) store('hang', voice);
    assets.busy++;
    try {
      return await run(fixed ? [args[0], { ...args[1], cache: 'force-cache' }] : args);
    } finally {
      assets.busy--;
      assets.at = performance.now();
      if (!fixed) fetchAhead(url, base, args[1]?.credentials).catch((e) => console.info('[SF Album] képek: az előre letöltés leállt:', e.message));
    }
  }

  /** Előre letölti a képeket, de csak akkor, amikor a játék maga nem tölt semmit. */
  async function fetchAhead(listUrl, base, credentials) {
    if (!desktop?.gyorsitotar || assets.base === base) return;
    assets.base = base;
    const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
    const quiet = async () => {
      while (assets.busy || gameBusy || performance.now() - assets.at < 700 || navigator.onLine === false) await wait(200);
    };
    const pull = async (url) => {
      const response = await plainFetch(`${url}#elore`, { credentials, cache: 'force-cache', priority: 'low' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    };
    await wait(3000);
    await quiet();
    const list = readAssetList(await pull(listUrl));

    // Megjegyezzük, mi van már meg (fájlonként egy bit). Ha a lemezről közben törölték, elölről kezdjük, de legfeljebb kétszer:
    // ha a gép valamiért nem tartja meg a fájlokat, ne töltse le őket minden indításkor.
    const sign = `${base}|${list.length}|${list.reduce((h, [, hash]) => (Math.imul(h, 31) + parseInt(hash.slice(0, 8), 16)) | 0, 7)}`;
    let saved = load('kepek', null);
    if (saved?.sign !== sign) saved = { sign, bytes: 0, done: '', lost: 0 };
    else if ((await desktop.gyorsitotar()) < saved.bytes * 0.7) saved = { sign, bytes: 0, done: '', lost: saved.lost + 1 };
    if (saved.lost > 2) throw new Error('a gép nem tartja meg a letöltött fájlokat');
    const done = new Uint8Array(Math.ceil(list.length / 8));
    done.set(Uint8Array.from(atob(saved.done), (c) => c.charCodeAt(0)).subarray(0, done.length));
    const voice = load('hang', 'en');
    const needed = list.map((_, i) => i).filter((i) => assetNeeded(list[i][0], voice));
    const queue = needed.filter((i) => !(done[i >> 3] & (1 << (i & 7)))).sort((a, b) => assetRank(list[a][0]) - assetRank(list[b][0]));
    const save = () => store('kepek', { ...saved, done: btoa(String.fromCharCode(...done)) });
    assets.total = needed.length;
    assets.left = queue.length;
    if (!queue.length) return;
    const began = performance.now();
    const before = saved.bytes;
    let errors = 0;
    console.info(`[SF Album] képek: ${queue.length} fájl előre letöltése indul`);
    const worker = async () => {
      while (queue.length && errors < 10) {
        await quiet();
        const i = queue.shift();
        if (i === undefined) break;
        try {
          const { length } = await pull(`${base}${list[i][0]}?h=${list[i][1]}`);
          saved.bytes += length;
          done[i >> 3] |= 1 << (i & 7);
          assets.left--;
          if (assets.left % 25 === 0) {
            save();
            scheduleRender(3000);
          }
        } catch {
          errors++;
          await wait(3000);
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    save();
    console.info(`[SF Album] képek: ${errors < 10 ? 'kész' : 'félbehagyva, a következő indításkor folytatom'}, ${Math.round((saved.bytes - before) / 1e6)} MB, ${Math.round((performance.now() - began) / 1000)} mp, hiba: ${errors}`);
    assets.left = 0;
    scheduleRender();
  }

  // ---------- Esélyek ----------
  // A számolás apró adagokban, a játék szüneteiben fut, kattintás után pedig fél másodpercig áll, hogy semmi se akadjon.
  const chances = new Map(); // kulcs -> { sig, v }
  let queue = [];
  let working = false;
  function chanceOf(key, enemy, stamp) {
    return myFighter && enemy ? later(key, `${mySig}|${stamp}`, () => winChance(myFighter, enemy)) : null;
  }
  /** Egy számítás eredménye; ha még nincs meg, a háttérben készül el, és addig a régi (vagy null) jön vissza. */
  function later(key, sig, run, urgent = false) {
    const known = chances.get(key);
    if (known?.sig === sig) return known.v;
    const waiting = queue.find((q) => q.key === key);
    if (waiting) Object.assign(waiting, { sig, run });
    else if (urgent) queue.unshift({ key, sig, run, urgent }); // amire épp vársz, az kerül előre
    else queue.push({ key, sig, run });
    if (!working) {
      working = true;
      setTimeout(work, 0);
    }
    return known?.v ?? null;
  }
  let drawnAt = 0;
  function work() {
    const hurry = Boolean(queue[0]?.urgent); // erre épp vársz: hosszabb adagokban, szünet nélkül
    if (performance.now() - lastTouch < (hurry ? 100 : 500)) {
      setTimeout(work, hurry ? 30 : 150);
      return;
    }
    const until = performance.now() + (hurry ? 12 : 4);
    while (queue.length && performance.now() < until) {
      const { key, sig, run, urgent } = queue.shift();
      try {
        chances.set(key, { sig, v: run() });
      } catch (e) {
        console.warn('[SF Album] nem sikerült kiszámolni:', key, e);
        chances.set(key, { sig, v: null });
      }
      // A sürgős eredmény azonnal látszik, a többi 2 másodpercenként frissül.
      if ((urgent && !queue[0]?.urgent) || performance.now() - drawnAt > 2000) {
        drawnAt = performance.now();
        scheduleRender(urgent ? 100 : undefined);
      }
    }
    if (queue.length) {
      if (queue[0].urgent) setTimeout(work, 0);
      else setTimeout(() => whenIdle(work, 100), 8);
    } else {
      working = false;
      scheduleRender();
    }
  }

  /** Megnézett játékosok, akiken van új tárgy; elöl a legtöbb várható új tárgy (esély × darab). */
  function targets() {
    const list = [];
    for (const [id, p] of Object.entries(players)) {
      const miss = missingOf(p);
      if (miss.length) list.push({ id, p, miss });
    }
    list.sort((a, b) => b.miss.length - a.miss.length || a.p.l - b.p.l);
    for (const t of list.slice(0, 500)) {
      t.chance = chanceOf(`p${host}/${t.id}`, t.p.f, t.p.t);
      t.value = (t.chance ?? 0) * t.miss.length;
    }
    return list.slice(0, 500).sort((a, b) => b.value - a.value || b.miss.length - a.miss.length);
  }

  /** A nyitott fényvilági kazamaták következő ellenfelei, a legesélyesebbel az élen. */
  function dungeons() {
    if (!me?.light) return [];
    return DUNGEONS.flatMap(([id, name, bosses]) => {
      const done = me.light[id] ?? -1;
      if (done < 0 || done >= bosses.length) return [];
      const boss = bosses[done];
      const enemy = boss && bossFighter(boss);
      return [{ id, name, floor: done + 1, boss, enemy, chance: chanceOf(`d${id}/${done}`, enemy, 0) }];
    }).sort((a, b) => (b.chance ?? -1) - (a.chance ?? -1));
  }

  const ATTR_NAMES = ['Erő', 'Ügyesség', 'Intelligencia', 'Állóképesség', 'Szerencse'];

  // ---------- Gombaterv ----------
  // Csomagtartalom: hivatalos súgó és a 30.000-es frissítés leírása.
  const PACKS = { starter: 150, fortress: 300 };
  const VIPS = {
    none: { name: 'Nem veszek VIP-et', days: 0, now: 0, daily: 0 },
    picker: { name: 'VIP Mushroom Picker (7 nap)', days: 7, now: 50, daily: 5, eur: 2.99 },
    premium: { name: 'VIP Premium (14 nap)', days: 14, now: 0, daily: 0, eur: 9.99 },
    farmer: { name: 'VIP Mushroom Farmer (28 nap)', days: 28, now: 500, daily: 10, eur: 24.99 },
    special: { name: 'VIP Special Pack (28 nap)', days: 28, now: 0, daily: 0 },
  };
  const HORIZON = 28;
  const MOUNT_COST = 25;
  const DAY = 86400000;
  function planOf() {
    const plan = Object.assign({ starter: 'plan', fortress: 'plan', vip: me.level > 25 ? 'none' : 'picker', vipState: 'plan', vipSince: 0, beers: me.level > 25 ? Math.max(0, Math.min(10, Math.floor(((me.mush ?? 0) - 2 * MOUNT_COST) / HORIZON))) : 10 }, load(`${host}:terv:${me.name}`, {}));
    // Amiről a szinted miatt már lecsúsztál, azzal nem számolunk.
    if (me.level > 20 && plan.starter === 'plan') plan.starter = 'no';
    if (me.level > 100 && plan.fortress === 'plan') plan.fortress = 'no';
    return plan;
  }

  function mushroomPlan(plan, now = Date.now()) {
    const vip = VIPS[plan.vip];
    const vipDays = plan.vipState === 'done' ? Math.max(0, Math.ceil(vip.days - (now - plan.vipSince) / DAY)) : vip.days;
    const income = [];
    if (plan.starter === 'plan') income.push(['Starter Pack', PACKS.starter]);
    if (plan.fortress === 'plan') income.push(['Fortress Pack', PACKS.fortress]);
    const fromVip = (plan.vipState === 'plan' ? vip.now : 0) + vip.daily * vipDays;
    if (fromVip) income.push([vip.name, fromVip]);
    // Hátas: a mostani bérlet + Starter Pack 4 hét + 28 napos VIP-nél két ingyenes (a rövidebbeknél nem számolok vele).
    const mountLeft = me.mount?.kind === 4 ? Math.max(0, (me.mount.end - serverNow()) / 86400) : 0;
    const mountDays = mountLeft + (plan.starter === 'plan' ? 28 : 0) + (plan.vipState === 'plan' && vip.days >= 28 ? 28 : 0);
    const mounts = Math.ceil(Math.max(0, HORIZON - mountDays) / 14) * MOUNT_COST;
    const beers = Math.max(0, HORIZON - vipDays) * plan.beers;
    const total = (me.mush ?? 0) + income.reduce((sum, [, n]) => sum + n, 0);
    const free = total - mounts - beers;
    return { vip, vipDays, income, mountDays, mounts, beers, total, free };
  }

  /** Mennyi gombát ér egy VIP: a kapott gomba és a megspórolt sör. */
  function vipValue(key, beersPerDay) {
    const v = VIPS[key];
    const mushrooms = v.now + v.daily * v.days;
    const beer = v.days * beersPerDay;
    return { mushrooms, beer, sum: mushrooms + beer, perEur: v.eur ? (mushrooms + beer) / v.eur : null };
  }

  // Saját szimuláció, azonos szintű és felszereltségű felekkel (12–30. szint), ötféle felszerelési feltevéssel.
  const CLASS_ADVICE = [
    'Berserker: ezt ajánlom. Mind az öt próbában az élmezőnyben volt játékosok és kazamata ellen is, nehéz páncélt hord, és csak egy fegyvert kell venned.',
    'Nekromanta, Orgyilkos, Pestisdoktor, Vérhajlító: gyakorlatilag ugyanilyen erős. Az Orgyilkosnak két jó fegyver kell, ez kevés arannyal hátrány.',
    'Zsombey összesített listáján (2026. november) az Orgyilkos az első, de csak jó szórású fegyverekkel.',
    'Az első hetekben gyengébb: Harcos, Harci mágus, Mágus, Druida.',
  ];

  // ---------- Mit csinálj most ----------
  const wait = (at) => Math.max(0, at - serverNow());
  const mins = (sec) => (sec >= 5400 ? `${(sec / 3600).toFixed(1).replace('.', ',')} óra` : `${Math.ceil(sec / 60)} perc`);
  const pct = (v) => (v === null || v === undefined ? '…' : v > 0 && v < 0.01 ? '<1%' : v > 0.99 && v < 1 ? '>99%' : `${Math.round(v * 100)}%`);

  const ALBUM_TOTAL = 2528; // ennyi bejegyzésből számol százalékot az SFTools
  const ALBUM_GOAL = ALBUM_TOTAL / 4;
  // Szintenként elérhető album, Zsombey táblázata (2026. december): [szint, tól, ig]
  const ALBUM_BY_LEVEL = [[10, 25, 30], [15, 30, 35], [20, 35, 40], [25, 40, 45], [50, 50, 65], [105, 65, 65], [200, 70, 70], [300, 80, 80], [350, 90, 90], [580, 100, 100]];
  const albumExpected = () => ALBUM_BY_LEVEL.findLast(([from]) => me.level >= from);
  const albumCount = () => Math.max(me.bookCount ?? 0, owned.size);
  /** Teendők sürgősség szerint: { kind: 'now' | 'soon' | 'tip', short: ez látszik mindig, text: az indoklás, kattintásra }. */
  function todo(targetList, dungeonList, plan) {
    const out = [];
    const add = (kind, short, text, first = false) => out.push({ kind, short, text, first });
    const lvl = me.level;
    const spend = spending(dungeonList, plan);
    const vipActive = spend.vip;
    eventTodo(add, spend);
    // Szerverkezdés: a 10. szinten előbb az album, utána a küldetések.
    const pausing = (lvl === 10 || lvl === 11) && albumCount() < ALBUM_GOAL;
    const late = new Date(serverNow() * 1000).getHours() >= 22;
    const hold = pausing && !late;

    if (pausing) {
      if (late) add('now', 'Költsd el a kalandvágyat éjfélig', 'Ami éjfélkor marad, elveszik.');
      else add('now', `Ne küldetésezz: album ${albumCount()}/${ALBUM_GOAL}`, 'Előbb töltsd az albumot kb. 25%-ig, mert utána minden küldetés több XP-t ad. Este 10 körül akkor is kezdd el őket, ha nincs meg.');
    }

    if (me.mount && (!me.mount.kind || (me.mount.end && me.mount.end < serverNow()))) {
      const canBuy = vipActive || (plan.starter === 'plan' && lvl <= 20) || (me.mush ?? 0) >= MOUNT_COST;
      add('now', canBuy ? 'Vedd ki a legjobb hátast' : `Gyűjts hátasra: ${me.mush ?? 0}/${MOUNT_COST} gomba`,
        `Megduplázza az expedíciós jutalmat. ${plan.starter === 'plan' && lvl <= 20 ? 'A Starter Packban 4 hétre benne van.' : vipActive ? 'A VIP alatt két ingyenes jár.' : `${MOUNT_COST} gomba 14 napra.`}`);
    } else if (me.mount?.end && wait(me.mount.end) < 86400) {
      add('soon', `Hátas lejár: ${mins(wait(me.mount.end))}`, 'Hosszabbítsd meg, mielőtt expedícióra mész.');
    }

    if (me.arenaXp !== undefined) {
      const left = 10 - me.arenaXp;
      const ready = wait(me.arenaAt) === 0;
      const best = targetList.find((t) => t.chance >= 0.5);
      if (left > 0 && lvl >= 10 && !hold) {
        const foe = arenaFoes().filter((f) => f.chance !== null).sort((a, b) => b.chance - a.chance)[0];
        add(ready ? 'now' : 'soon', ready ? `Aréna: ${foe ? `${foe.p.n} (${pct(foe.chance)})` : `még ${left} győzelem`}` : `Aréna ${mins(wait(me.arenaAt))} múlva`,
          `Ma még ${left} győzelem ad XP-t, és csak az aréna három ellenfele ellen.`);
      } else if (best && me.book) {
        add(ready ? 'now' : 'soon', ready ? `Támadd meg: ${best.p.n} (${best.miss.length} új)` : `Album ${mins(wait(me.arenaAt))} múlva: ${best.p.n}`, `${pct(best.chance)} eséllyel nyersz, és ${best.miss.length} új tárgy kerül az albumodba.`);
      }
      if (!ready && best && me.book && best.value >= (hold ? 3 : spend.need) && me.mush > MOUNT_COST) {
        add('tip', `Gombáért is megéri: ${best.p.n}`, `Kb. ${best.value.toFixed(1).replace('.', ',')} új tárgy várható 1 gombáért, ez most többet ér egy sörnél.`);
      }
    }
    if (lvl >= 10 && !me.book) add('now', 'Nyisd meg az albumot', 'Egyszer elég. Addig minden tárgyat hiányzónak számolok.');
    if (lvl < 10) add('tip', 'Menj a 10. szintig', 'Rövid expedíciókkal. A 10. szinten állj meg, és töltsd az albumot.');

    const d = dungeonList.find((x) => x.chance !== null);
    if (d && !hold) {
      const ready = wait(me.dungeonAt) === 0;
      const where = `${d.floor}. szint, ${d.boss[0]}.`;
      if (dungeonStop()) add('tip', `Kazamatát ne üss a ${STOP.to}. szintig`, 'Kazamatastop: hosszú távon így több XP-t hoznak a napi expedíciók.');
      else if (d.chance < 0.01) add('tip', 'Kazamata: mind túl erős', `A legközelebbi: ${d.name}, ${where} Előbb szint és felszerelés.`);
      else add(ready ? 'now' : 'soon', ready ? `Kazamata ${pct(d.chance)}: ${d.name}` : `Kazamata ${mins(wait(me.dungeonAt))} múlva`, `${d.name}, ${where} Óránként egy próba ingyenes, ezért kis esélynél is megéri.`);
    }
    teamTodo(add, d);

    const roads = expRunning() ? freshAdvice() : null;
    if (roads) add('now', `Válaszd: ${roads[0].pos}. ${thingName(roads[0].id)}`, `Várható végső hősiesség: ${Math.round(roads[0].hero)}. A cél 40.`, true);
    const offer = rankOffers()[0];
    if (hold) {
      // a szünet alatt nem küldjük a fogadóba
    } else if (me.thirst > 0 && !roads) {
      add('now', offer && !expRunning() ? `Expedíció: ${offer.pos}. ${targetName(offer.target)}` : `Fogadó: ${me.thirst} kalandvágy maradt`,
        `${me.thirst} kalandvágyad van. ${expMode() === 'gold' ? 'Aranyra játssz: két kulcs, két láda.' : 'Célozz 40 hősiességre.'}`);
    } else if (me.beerMax && me.beers < me.beerMax) {
      const left = me.beerMax - me.beers;
      if (vipActive) add('now', `Igyál meg ${left} ingyen sört`, `A VIP miatt ingyen van, összesen +${left * 20} kalandvágy.`);
      else if (spend.beers > 0) add('now', `Igyál ${spend.beers} sört`, `1 sör a szinted ${share(spend.beer)} része, és így a gombád 28 napig kitart.`);
      else add('tip', 'Ma már ne vegyél sört', `${me.mush ?? 0} gombából napi ${spend.sustainable} fér bele.`);
    } else if (me.beerMax) {
      add('tip', 'Éjszakára: városőrség', 'Elfogyott a kalandvágy és a sör is. 10 óra őrködés aranyat hoz.');
    }

    if (plan.starter === 'plan') {
      if (lvl > 20) add('tip', 'Starter Pack: már nem vehető', 'Csak a 20. szintig lehetett. Állítsd át a „Csomagok” kártyán.');
      else if (lvl >= 17) add('now', 'Vedd meg a Starter Packot', 'Csak a 20. szintig kapható.');
    }
    if (plan.fortress === 'plan') {
      if (lvl > 100) add('tip', 'Fortress Pack: már nem vehető', 'Csak a 100. szintig lehetett. Állítsd át a „Csomagok” kártyán.');
      else if (lvl >= 25) add('now', me.fort?.[0] ? 'Vedd meg a Fortress Packot' : 'Építs erődöt, utána Fortress Pack', `Csak a 100. szintig kapható. ${lvl >= 90 ? 'Ne csússz le róla!' : 'A nyersanyag most viszi előre a legjobban a karaktert.'}`);
    }
    const gear = gearAdvice().find((r) => verdict(r)[1] === 'good');
    if (gear) add('now', `${gear.gold ? 'Vedd meg' : 'Vedd fel'}: ${SLOT_NAMES[gear.slot].toLowerCase()} (+${Math.round(gear.gain * 100)}%)`, `${gear.where}${gear.gold ? `, ${gear.gold.toLocaleString('hu')} arany` : ''}: ${itemText(gear.item)}.`);
    const money = goldPlan(dungeonList);
    const buys = money?.rows.filter((r) => r.points > 0).map((r) => `+${r.points} ${r.name.toLowerCase()}`);
    if (buys?.length && money.gain >= 0.005) add('now', `Arany: ${buys.join(', ')}`, `Kb. +${share(money.gain)} harci erő${money.item ? ', az ajánlott bolti tárggyal együtt' : ''}.`);
    const fort = lvl >= 25 ? fortressAdvice() : null;
    if (fort?.busy) add(fort.busy.left ? 'tip' : 'now', fort.busy.left ? `Erőd: ${mins(fort.busy.left)} múlva kész` : 'Erőd: elkészült az épület', `${fort.busy.name}.${fort.busy.left ? ' Gombával ne siettesd.' : ''}`);
    else if (fort?.next[0]) {
      const n = fort.next[0];
      add(n.lack.length ? 'soon' : 'now', `${n.lack.length ? 'Erődre gyűjts' : 'Építsd'}: ${n.name} ${n.from + 1}.`, n.lack.length ? `Még hiányzik ${n.lack.join(', ')}.` : 'Megvan rá a nyersanyagod.');
    }
    extraTodo(add);
    const order = { now: 0, soon: 1, tip: 2 };
    return out.sort((a, b) => order[a.kind] - order[b.kind] || b.first - a.first);
  }

  // ---------- Útmutató szintenként ----------
  const GUIDE = [
    [1, 'Kezdés', ['Lépj be egy aktív klánba, aztán vedd meg a Starter Packot (hátas, gomba, arany).', 'Az aranyból először a klán XP- és aranybónuszát fejleszd, a maradékból fő tulajdonságot és állóképességet.', 'Küldetés csak a 10. szintig, mindig a legtöbb XP / kalandvágy arányút.', '8 arénaharccal (kb. 2. szint) és a gyakorló kazamatával gyorsan indulsz.', 'A Starter Pack bájitalát add el, a klánban először 6-os XP- és 4-es aranybónusz legyen.']],
    [10, 'ÁLLJ MEG: album', ['Lépj be egyszer a mobilappból is: a „Második képernyő” teljesítmény +5 tulajdonságot ad.', 'Ne küldetésezz. Támadj a Dicsőségcsarnokból, amíg az album el nem éri a kb. 25%-ot.', 'Minden harc után költsd az aranyat statokra, így egyre erősebb, több tárgyat viselő ellenfeleket versz meg.', 'Éjfél előtt 1–2 órával van a legtöbb tárgy a szerveren. Akkor költsd el a kalandvágyat is, mert éjfélkor elveszik.', 'Először csak 2–3 küldetés kell, az 1. kazamata kulcsáig. Utána előbb mindig a kazamatát próbáld, csak aztán küldetésezz: magasabb szinten többet ér a kalandvágy.', 'Ha a kazamatában elakadsz: album, statok, újra kazamata.']],
    [15, 'Új felszerelés, album tovább', ['Talizmán és közepes bájital a varázsboltból, új fegyver.', 'Még 1–2 kazamataszint, aztán album 30–40% felé.', 'A 18. szint körül cserélj felszerelést, és ismételd: kazamata, album, küldetés.']],
    [20, '2. kazamata', ['Szerezd meg a 2. kazamata kulcsát, és próbáld mindkét kazamatát.', 'Cseréld le a felszerelést, aztán megint album.', 'A napi 10 XP-s arénagyőzelmet tartsd meg szintzárásra.', 'Utolsó esély a Starter Packra.']],
    [25, 'Erőd', ['Építsd meg az erőd 1. szintjét, és vedd meg a Fortress Packot: egy teljes szintet és nyersanyagot ad.', 'A nyersanyagból az erőd főépületét és a Lovagok Csarnokát fejleszd, mert ettől jobbak a drágaköveid.', 'Innentől csak foglalatos tárgyat vegyél.']],
    [30, '3. kazamata', ['A 3. kazamata kulcsa megszerezhető.', '35-től nagy bájitalok a varázsboltban (+25%, 3 nap): tartogasd kazamatára.']],
    [40, '4. kazamata', ['A 4. kazamata kulcsa megszerezhető.']],
    [50, '5. kazamata és epikusok', ['A boltokban megjelennek az epikus tárgyak.', 'Az 5. kazamata kulcsa megszerezhető.']],
    [66, 'Boszorkány', ['Elérhető a boszorkány (varázslatok a tárgyakra).', '70-től a 6. kazamata kulcsa a varázsboltban is kapható.']],
    [75, 'Állatok', ['Az élőhelyi harcokat tartogasd a 92–94. szintig: ott jóval több XP-t adnak.', 'Keresd meg a hiányzó állatokat, és etesd őket.', '80-tól a 7. kazamata kulcsa megszerezhető.']],
    [85, 'Szent Grál', ['1000 albumtárgy után a drágakőbányában megtalálható a Szent Grál, ami megjelöli a hiányzó tárgyakat.']],
    [90, 'Kovács', ['Elérhető a kovács: tárgyfejlesztés, foglalat.', '95-től a 8. kazamata kulcsa megszerezhető.', 'Fortress Pack: 100. szintig még megveheted.']],
    [99, 'Démonkapu és mosdó', ['Démonkapu: ellenfelenként +1% életerő, naponta egy próba.', '100-tól a mosdókulcs is megszerezhető.', '105: arénamenedzser. Először 20 rúnánál áldozz, ne előbb. 110: 9. kazamata.']],
    [125, 'Torony', ['Az 1–9. kazamata teljesítése után nyílik a torony. Az esélyeidet a „Torony, árnyékvilág” részben látod.', '10. szintű drágakőbányával kibányászhatod az Alvilág szívét.', '130: Forgószél, jó XP és arany, ha a kazamatákban elakadsz. 140: Árnyékvilág, az epikusait add a társaidra.']],
  ];
  const DAILY = ['Expedíció: az összes kalandvágy', '10 XP-s arénagyőzelem', 'Napi feladatok a koboldnál', 'Szerencsekerék', 'Boltok átnézése (éjfélkor frissül)', 'Klánharc: jelentkezés', 'Városőrség éjszakára'];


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

  // ---------- Állatok és alvilág ----------
  // Adatok helye: github.com/the-marenga/sf-api; harcmodell és lélekgörbe: github.com/HafisCZ/sf-tools (közösségi mérés).
  // Szabályok: hivatalos súgó (állatok) és number13.de (alvilág).
  const HABITATS = ['Árnyék', 'Fény', 'Föld', 'Tűz', 'Víz'];
  const PET_LEVEL = 75;
  const PET_FACTOR = [10, 11, 12, 13, 14, 16, 18, 20, 25, 30, 35, 40, 50, 60, 70, 80, 100, 130, 160, 160];
  const PET_LUCK = [7.5, 8.5, 9, 9.5, 10.5, 12, 13.5, 15, 19, 22.5, 26, 30, 37.5, 45, 52.5, 60, 75, 97.5, 120, 120];
  const PET_BOSS_LEVEL = [1, 3, 6, 10, 14, 18, 22, 26, 30, 34, 38, 42, 46, 50, 54, 58, 62, 66, 70, 75];
  // Kasztok élőhelyenként: 1 harcos, 2 mágus, 3 felderítő
  const PET_CLASS = ['31122233312233112113', '11223321122332211123', '11331322113133222111', '33122332122333332121', '21111313312221221213'];
  const PET_GOAL = 0.5;
  const feedsADay = () => (eventOn(EV.PETS) ? 9 : 3);

  /** Egy állat harcosként; a bonus a gyűjtemény szorzója (0,05 = +5%). */
  function petFighter(habitat, pos, lvl, bonus, glad = 0) {
    const cls = Number(PET_CLASS[habitat][pos]);
    const c = CLASSES[cls];
    const mul = (lvl + 1) * (1 + bonus);
    // Az apró ráadás a lebegőpontos kerekítési hibát tünteti el.
    const main = Math.trunc(PET_FACTOR[pos] * mul + 1e-6);
    const attrs = [0, 1, 2].map((i) => (i === c.main ? main : Math.trunc(main / 2)));
    attrs.push(main, Math.trunc(PET_LUCK[pos] * mul + 1e-6));
    const dmg = Math.trunc((lvl + 1) * c.wpn);
    return {
      cls, lvl, attrs, hp: main * c.hp * (lvl + 1), armor: lvl * c.red, w1: { min: dmg, max: dmg, rune: -1, val: 0 }, w2: null,
      block: 25, res: [0, 0, 0], group: 0, glad, first: false, crit: false, boss: true,
    };
  }
  const petBoss = (habitat, pos) => petFighter(habitat, pos, PET_BOSS_LEVEL[pos], 0.05 * (pos + 1));
  const petBonus = (levels) => (5 * Math.trunc(levels.reduce((sum, l) => sum + (l > 0 ? 1 : 0) + (l >= 200 ? 1 : l >= 150 ? 0.75 : l >= 100 ? 0.5 : 0), 0) + 1e-6)) / 100;
  const sameDay = (at) => at && new Date(at * 1000).toDateString() === new Date(serverNow() * 1000).toDateString();

  /** Élőhelyenként a következő ellenfél, a legesélyesebb állat, és hogy kit érdemes etetni. */
  function petPlan() {
    const raw = me.pets;
    if (!raw || raw.length < 215) return null;
    const today = sameDay(me.petsSeen);
    const glad = myFighter?.glad ?? 0;
    const cap = me.maxPet || 200;
    const rows = HABITATS.map((name, h) => {
      const levels = raw.slice(2 + 20 * h, 22 + 20 * h);
      const fed = raw.slice(110 + 20 * h, 130 + 20 * h);
      const done = raw[210 + h] ?? 20;
      const fruits = me.fruits?.[h] ?? 0;
      const row = { name, h, levels, done, fruits, count: levels.filter((l) => l > 0).length, best: null, feed: null, chance: null, battled: today && raw[223 + h] === 1 };
      if (done >= 20) return row;
      const boss = petBoss(h, done);
      const bonus = petBonus(levels);
      const own = levels.map((lvl, pos) => ({ lvl, pos, fed: today ? fed[pos] : 0 })).filter((p) => p.lvl > 0)
        .sort((a, b) => PET_FACTOR[b.pos] * (b.lvl + 1) - PET_FACTOR[a.pos] * (a.lvl + 1));
      const stamp = `${levels.join()}|${done}|${glad}`;
      for (const p of own.slice(0, 4)) p.chance = later(`a${host}/${h}/${p.pos}`, stamp, () => winChance(petFighter(h, p.pos, p.lvl, bonus, glad), boss, 1000));
      row.best = own.filter((p) => p.chance !== null && p.chance !== undefined).sort((a, b) => b.chance - a.chance)[0] ?? null;
      row.chance = row.best?.chance ?? null;
      if (row.best && row.chance < PET_GOAL) {
        // A legkevesebb gyümölccsel elérhető 50%: a legerősebb fajtákat nézzük végig.
        const options = [...own].sort((a, b) => b.pos - a.pos).slice(0, 5).map((p) => {
          const need = later(`e${host}/${h}/${p.pos}`, `${stamp}|${cap}`, () => {
            const win = (lvl) => winChance(petFighter(h, p.pos, lvl, bonus, glad), boss, 300) >= PET_GOAL;
            if (p.lvl >= cap || !win(cap)) return 0;
            let [lo, hi] = [p.lvl, cap];
            while (hi - lo > 1) {
              const mid = (lo + hi) >> 1;
              if (win(mid)) hi = mid;
              else lo = mid;
            }
            return hi;
          });
          return { ...p, need };
        }).filter((p) => p.need);
        row.feed = options.sort((a, b) => (a.need - a.lvl) - (b.need - b.lvl) || b.pos - a.pos)[0] ?? null;
      }
      return row;
    });
    const open = rows.filter((r) => r.done < 20);
    const ranked = open.filter((r) => r.chance !== null).sort((a, b) => b.chance - a.chance);
    return { rows, open, next: ranked[0] ?? null, ready: wait(me.petAt ?? 0) === 0, pvp: rows.filter((r) => r.count && !r.battled), pvpReady: wait(raw[232] ?? 0) === 0 };
  }
  const petName = (r, p) => `${r.name} ${p.pos + 1}. állat (${p.lvl}. szint)`;
  const feedText = (r) => {
    const n = r.feed.need - r.feed.lvl;
    return `${r.feed.pos + 1}. állat ${r.feed.lvl} → ${r.feed.need}. szint: ${n} gyümölcs (van ${r.fruits}), legalább ${Math.ceil(n / feedsADay())} nap`;
  };

  function renderPets(put) {
    const plan = petPlan();
    if (!plan) return put('pets', para('Nyisd meg az állatokat a játékban, hogy lássam, melyik hányas szintű.'));
    put('pets', ...(plan.ready || !plan.open.length ? [] : [para(`Ingyenes harc ${mins(wait(me.petAt))} múlva.`)]),
      tableOf(['Élőhely', 'Ellenfél', 'Küldd be', 'Esély', '50%-hoz etesd'], plan.rows.map((r) => el('tr', {}, el('td', { textContent: r.name }),
        el('td', { textContent: r.done >= 20 ? 'kész' : `${r.done + 1}/20` }), el('td', { textContent: r.done < 20 && r.best ? `${r.best.pos + 1}. állat` : '–' }),
        el('td', { className: r.done >= 20 ? 'dim' : tone(r.chance), textContent: r.done >= 20 ? '–' : r.count ? pct(r.chance) : 'nincs állatod' }),
        el('td', { className: 'dim', title: r.feed ? feedText(r) : '', textContent: r.done >= 20 || r.chance >= PET_GOAL ? '–' : r.feed ? `${r.feed.pos + 1}. állat → ${r.feed.need}. szint` : r.chance === null ? '…' : 'új állat kell' })))),
      para(`A sorszám az állat helye az élőhely listájában. Óránként egy harc ingyenes, egy állat naponta ${feedsADay()} gyümölcsöt ehet. Az esély szimuláció, közösségi képletekkel.`, 'dim'));
    return undefined;
  }

  // Az owntower válasz szerkezete: 3 fejléc, 3 × 148 kísérőadat, utána az alvilág.
  const TOWER_BLOCK = 148;
  const TOWER_TAIL = 3 + 3 * TOWER_BLOCK;
  const LURES = 5;
  const NAKED_ITEMS = 3; // legfeljebb ennyi tárggyal számít valaki alig felszereltnek
  const HELL = ['A sötétség szíve', 'Az alvilág kapuja', 'Aranybánya', 'Lélekkitépő', 'Goblintárna', 'Kínzókamra', 'Gladiátorkiképző', 'Trollblokk', 'Időgép (Adventuromatic)', 'Őrző'];
  // Nem fizető játékosok építési sorrendje (S&F Tavern ábrája a Zsiszkordról): [épület, szint]
  const HELL_ORDER = [[0, 1], [3, 1], [4, 1], [0, 2], [1, 2], [3, 2], [0, 3], [3, 3], [1, 3], [5, 1], [0, 4], [3, 4], [1, 4], [6, 1], [0, 5], [3, 5], [1, 5], [9, 3], [8, 1], [5, 2], [8, 2], [6, 3],
    [5, 3], [0, 6], [3, 6], [1, 6], [9, 4], [6, 5], [8, 3], [8, 4], [5, 4], [2, 5], [0, 7], [3, 7], [1, 7], [6, 6], [8, 5], [5, 5], [9, 5], [0, 8], [3, 8], [1, 8]];
  for (let n = 9; n <= 15; n++) HELL_ORDER.push([5, n - 3], [2, n - 3], [9, n - 3], [8, n - 3], [6, n - 2], [0, n], [3, n], [1, n]);
  for (const b of [6, 5, 9, 8]) HELL_ORDER.push([b, 15]);
  HELL_ORDER.push([2, 100], [7, 15], [4, 15]);
  const HELL_GOLD = 2;
  // Vereségnél 5-öt esik, győzelemnél 1-et nő a jutalomszint: 5/6 esély alatt hosszú távon csökken.
  const LURE_SAFE = 5 / 6;
  const SOULS = ('0 2175 2295 2415 2535 2648 2768 2888 3000 3120 3240 3360 3473 3593 3713 3825 3945 4065 4185 4298 4418 4538 4650 4770 4890 5010 5123 5243 5363 5475 ' +
    '5595 5715 5835 5948 6068 6188 6255 6330 6398 6465 6540 6608 6683 6750 6825 6893 6960 7035 7103 7178 7245 7320 7388 7455 7530 7598 7673 7740 7815 7883 ' +
    '7950 8025 8093 8168 8235 8310 8378 8445 8520 8588 8663 8768 8873 8978 9083 9188 9300 9405 9510 9615 9720 9825 9930 10043 10148 10253 10358 10463 ' +
    '10568 10673 10785 10890 10995 11100 11205 11310 11415 11528 11633 11738 11843 11948 12053 12158 12270 12375 12585 12795 13013 13223 13433 13643 13860 ' +
    '14070 14280 14498 14708 14918 15128 15345 15555 15765 15983 16193 16403 16613 16830 17040 17250 17468 17678 17888 18098 18315 18525 18735 18953 19163 ' +
    '19373 19583 19800 20115 20438 20753 21068 21390 21705 22028 22343 22665 22980 23295 23618 23933 24255 24570 24893 25208 25523 25845 26160 26483 26798 ' +
    '27120 27435 27750 28073 28388 28710 29025 29348 29663 29978 30300 30615 30938 31395 31853 32318 32775 33233 33690 34155 34613 35070 35535 35993 36450 ' +
    '36908 37373 37830 38288 38753 39210 39668 40125 40590 41048 41505 41970 42428 42885 43343 43808 44265 44723 45188 45645 46103 46560 47025 47730 48435 ' +
    '49148 49853 50558 51263 51975 52680 53385 54098 54803 55508 56213 56925 57630 58335 59048 59753 60458 61163 61875 62580 63285 63998 64703 65408 66113 ' +
    '66825 67530 68235 68948 69653 70358 71063 71775 72728 73680 74640 75593 76545 77498 78458 79410 80363 81323 82275 83228 84180 85140 86093 87045 88005 ' +
    '88958 89910 90863 91823 92775 93728 94688 95640 96593 97545 98505 99458 100410 101370 102323 103275 104228 105188 106598 108015 109425 110843 112260 ' +
    '113670 115088 116498 117915 119325 120743 122160 123570 124988 126398 127815 129225 130643 132060 133470 134888 136298 137715 139125 140543 141960 ' +
    '143370 144788 146198 147615 149025 150443 151860 153270 154688 156810 158925 161048 163170 165293 167415 169538 171660 173775 175898 178020 180143 ' +
    '182265 184388 186510 188625 190748 192870 194993 197115 199238 201360 203475 205598 207720 209843 211965 214088 216210 218325 220448 222570 224693 ' +
    '226815 228938 232470 236010 239543 243075 246615 250148 253688 257220 260760 264293 267825 271365 274898 278438 281970 285510 289043 292575 296115 ' +
    '299648 303188 306720 310260 313793 317325 320865 324398 327938 331470 335010 338543 342075 345615 349148 352688 357810 362940 368063 373193 378323 ' +
    '383445 388575 393698 398828 403950 409080 414210 419333 424463 429585 434715 439838 444968 450098 455220 460350 465473 470603 475725 480855 485985 ' +
    '491108 496238 501360 506490 511613 516743 521873 526995 532125 539903 547680 555458 563235 571013 578798 586575 594353 602130 609908 617685 625463 ' +
    '633248 641025 648803 656580 664358 672135 679913 687698 695475 703253 711030 718808 726585 734363 742148 749925 757703 765480 773258 781035 788813 ' +
    '796598 804375 815865 827355 838845 850335 861825 873323 884813 896303 907793 919283 930773 942263 953760 965250 976740 988230 999720 1011210 1022700 ' +
    '1034198 1045688 1057178 1068668 1080158 1091648 1103138 1114635 1126125 1137615 1149105 1160595 1172085 1183575 1195073 1206563 1271528 1336500 ' +
    '1401465 1466438 1531403 1596375 1661340 1726313 1791278 1856250 1921223 1986195 2051168 2116140 2181113 2246085 2311058 2376030 2441003 2505975 ' +
    '2570948 2635920 2700893 2765865 2830838 2895810 2960783 3025755 3090728 3155700 3220673 3285645 3350618 3415590 3480563 3545535 3610508 3675480 ' +
    '3740453 3805425 3870398 3935370 4000343 4065315 4130288 4195260 4260233 4325205 4390178 4455150 4520123')
    .split(' ').map(Number);

  function underworld() {
    const t = me.tower;
    if (!t || t.length < TOWER_TAIL + 26) return null;
    const tail = t.slice(TOWER_TAIL);
    if (!tail[1]) return { built: false };
    const units = [0, 1, 2].map((i) => {
      const [ups, count, attr, lvl] = t.slice(3 + (i + 1) * TOWER_BLOCK - 5);
      return { ups, count, attr, lvl };
    });
    return {
      built: true, levels: tail.slice(1, 11), units, limit: tail[14], perHour: tail[16], souls: me.souls ?? 0, building: tail[21] - 1, buildEnd: tail[22],
      lureLevel: tail[24], lured: sameDay(me.towerSeen) ? tail[25] : 0, sig: JSON.stringify(units),
    };
  }
  const unitFighter = ({ lvl, attr }) => {
    const w = { min: (lvl + 1) * 2, max: (lvl + 1) * 2, rune: -1, val: 0 };
    return {
      cls: WARRIOR, lvl, attrs: [attr, attr, attr, attr, Math.min(49815, Math.ceil(attr / 2))], hp: attr * 5 * (lvl + 1), armor: lvl * 50, w1: w, w2: null,
      block: 0, res: [0, 0, 0], group: 0, glad: 0, first: false, crit: false, boss: true,
    };
  };
  /** Goblinok, trollok, végül az őrző: a célpont életereje harcról harcra megmarad. */
  const lureChance = (uw, foe, fights = 400) =>
    gauntlet(uw.units.flatMap((u) => (u.count > 0 && u.lvl > 0 ? Array(u.count).fill(unitFighter(u)) : [])), foe, fights);
  const soulsFor = (uw, lvl) => {
    const l = Math.max(0, uw.lureLevel ? Math.min(lvl, uw.lureLevel) : lvl);
    return Math.ceil((l < 542 ? SOULS[l] / 7.5 : 464075 + (l - 525) * 8663) * (1 + 0.1 * uw.levels[5]) * (1 + 0.2 * Math.max(0, uw.levels[1] - 5)) * (eventOn(EV.SOULS) ? 2 : 1));
  };

  /** Kit csalj be: akit már megnéztél, annál számolt esély; a szerverlistából pedig jelöltek. */
  function lurePlan(uw) {
    const worth = (l) => Math.min(l, uw.lureLevel || Infinity);
    const lost = (id) => me.lures?.[id]?.won === false && me.lures[id].sig === uw.sig;
    const seen = Object.entries(players).filter(([id, p]) => p.f && !lost(id))
      .sort(([, a], [, b]) => worth(b.l) - worth(a.l) || a.i.length - b.i.length || a.l - b.l).slice(0, 80)
      .map(([id, p]) => {
        const chance = later(`u${host}/${id}`, `${uw.sig}|${p.t}`, () => lureChance(uw, p.f));
        return { id, p, chance, souls: soulsFor(uw, p.l), value: (chance ?? 0) * soulsFor(uw, p.l) };
      }).filter((t) => t.chance !== null).sort((a, b) => b.value - a.value || b.chance - a.chance);
    const safe = seen.filter((t) => t.chance >= LURE_SAFE);
    const look = [];
    if (roster?.host === host) {
      for (const [id, p] of roster.players) {
        if (p.e <= NAKED_ITEMS && p.n !== me.name && !players[id] && !lost(id)) look.push({ id, p, souls: soulsFor(uw, p.l) });
      }
      look.sort((a, b) => worth(b.p.l) - worth(a.p.l) || a.p.e - b.p.e || a.p.l - b.p.l);
    }
    return { seen, safe, look: look.slice(0, 10) };
  }

  /** Mit építs az alvilágban, és van-e rá elég lelked és aranyad. */
  function hellBuilds(uw) {
    const next = [];
    for (const [b, target] of HELL_ORDER) {
      if (uw.levels[b] < target && !next.includes(b) && (b === 0 || uw.levels[b] < uw.levels[0] || (b === HELL_GOLD && uw.levels[0] >= 15))) next.push(b);
    }
    return next.slice(0, 3).map((i) => {
        const p = me.hellPrice?.slice(i * 3, i * 3 + 3);
        return { name: HELL[i], from: uw.levels[i], price: p?.length === 3 ? { gold: Math.floor(p[1] / 100), souls: p[2] } : null };
      });
  }
  const priceState = (uw, price) => {
    if (!price) return ['–', ''];
    const lack = [price.souls > uw.souls && `${(price.souls - uw.souls).toLocaleString('hu')} lélek`, price.gold > (me.gold ?? 0) && `${(price.gold - (me.gold ?? 0)).toLocaleString('hu')} arany`].filter(Boolean);
    return lack.length ? [`hiányzik ${lack.join(', ')}`, 'mid'] : ['megveheted', 'good'];
  };
  const priceText = (p) => (p ? `${p.souls.toLocaleString('hu')} lélek, ${p.gold.toLocaleString('hu')} arany` : '–');

  function renderHell(put) {
    const uw = underworld();
    if (!uw?.built) return put('hell', para(uw ? 'Kilenc kazamata után, 10. szintű drágakőbányával találhatod meg a Sötétség szívét a bányában.' : 'Nyisd meg az alvilágot a játékban, hogy lássam az egységeidet.'));
    const plan = lurePlan(uw);
    const nodes = [];
    const shown = plan.seen.filter((t) => t.chance >= 0.5).slice(0, 5);
    if (shown.length) {
      nodes.push(tableOf(['Csald be', 'Szint', 'Esély', 'Lélek'], shown.map((t) => el('tr', {}, nameCell(t.p.n), el('td', { textContent: t.p.l }),
        el('td', { className: t.chance >= LURE_SAFE ? 'good' : 'mid', textContent: pct(t.chance) }), el('td', { textContent: t.souls.toLocaleString('hu') })))));
    }
    if (!plan.safe.length) nodes.push(para(`Nincs biztos célpont. ${plan.look.length ? 'Nézd meg ezek profilját:' : `Nyiss meg a Dicsőségcsarnokban ${uw.lureLevel || me.level}. szint körüli, alig felszerelt játékosokat.`}`, 'warn'));
    if (plan.look.length) {
      nodes.push(tableOf(['Nézd meg', 'Szint', 'Tárgy', 'Lélek'], plan.look.slice(0, 5).map((t) => el('tr', {}, nameCell(t.p.n), el('td', { textContent: t.p.l }), el('td', { textContent: t.p.e }), el('td', { textContent: t.souls.toLocaleString('hu') })))));
    }
    const builds = hellBuilds(uw);
    const keeper = me.hellUnits?.slice(6, 9);
    const rows = builds.map((b) => [b.name, `${b.from + 1}. szint`, b.price]);
    if (uw.levels[9] && keeper?.length === 3 && keeper[2] > 0) rows.push(['Őrző erősítése', `${uw.units[2].lvl}. szint`, { gold: Math.floor(keeper[1] / 100), souls: keeper[2] }]);
    if (uw.building >= 0) nodes.push(para(`Épül: ${HELL[uw.building] ?? 'épület'}${wait(uw.buildEnd) ? `, még ${mins(wait(uw.buildEnd))}` : ', elkészült'}.`, 'good'));
    if (rows.length) {
      nodes.push(tableOf(['Fejleszd sorban', 'Erre', 'Állapot'], rows.map(([name, lvl, price]) => {
        const [text, cls] = priceState(uw, price);
        return el('tr', { title: priceText(price) }, el('td', { textContent: name }), el('td', { textContent: lvl }), el('td', { className: cls, textContent: text }));
      })));
    }
    nodes.push(para(`Csak ${Math.round(LURE_SAFE * 100)}% fölött csalj: győzelemnél 1-gyel nő a jutalomszinted, vereségnél 5-tel csökken. Az esély szimuláció, a lélek közösségi mérés. Források: number13.de (2019), Zsiszkord.`, 'dim'));
    put('hell', ...nodes);
    return undefined;
  }

  /** Az állatok és az alvilág teendői. */
  function extraTodo(add) {
    if (me.level >= PET_LEVEL) {
      const plan = petPlan();
      if (!plan) add('tip', 'Nyisd meg az állatokat', 'Egyszer elég, utána számolok esélyt az élőhelyi harcokra.');
      else {
        const n = plan.next;
        if (petsWait()) add('tip', `Állatharcot tartogasd a ${PET_WAIT}. szintig`, 'Ott jóval több XP-t adnak az élőhelyi harcok.');
        else if (n && n.chance >= 0.01) add(plan.ready ? 'now' : 'soon', plan.ready ? `Állatharc: ${n.name}, ${n.best.pos + 1}. állat (${pct(n.chance)})` : `Állatharc ${mins(wait(me.petAt))} múlva`, `${n.name}, ${n.done + 1}. ellenfél. Küldd be: ${petName(n, n.best)}.`);
        const feed = plan.open.filter((r) => r.feed && r.fruits > 0 && r.feed.fed < feedsADay()).sort((a, b) => (a.feed.need - a.feed.lvl) - (b.feed.need - b.feed.lvl))[0];
        if (feed) add('now', `Etesd: ${feed.name}, ${feed.feed.pos + 1}. állat`, `${feedText(feed)}. Ezzel 50%-os lesz a következő ellenfél.`);
        if (plan.pvp.length && plan.pvpReady && sameDay(me.petsSeen)) add('now', `Állatharc játékosokkal: még ${plan.pvp.length}`, `Hátravan: ${plan.pvp.map((r) => r.name.toLowerCase()).join(', ')}. Győzelemért gyümölcs jár.`);
      }
    }
    const uw = underworld();
    if (uw?.built && uw.lured < LURES) {
      const left = LURES - uw.lured;
      const { safe, look } = lurePlan(uw);
      if (safe.length) add('now', `Csald be: ${safe[0].p.n} (${pct(safe[0].chance)})`, `Ma még ${left} csalás.${safe.length > 1 ? ` Utána: ${safe.slice(1, left).map((t) => `${t.p.n} (${pct(t.chance)})`).join(', ')}.` : ''}`);
      else add('now', `Alvilág: keress célpontot (${left} csalás)`, look.length ? `Nézd meg a Dicsőségcsarnokban: ${look.slice(0, 3).map((t) => t.p.n).join(', ')}.` : `${uw.lureLevel || me.level}. szint körüli, alig felszerelt játékos kell.`);
    } else if (!uw && me.level >= 200) add('tip', 'Nyisd meg az alvilágot', 'Egyszer elég, utána megmondom, kit érdemes becsalni.');
    if (uw?.built && uw.building < 0) {
      const b = hellBuilds(uw)[0];
      if (b?.price && priceState(uw, b.price)[1] === 'good') add('now', `Alvilág: ${b.name} ${b.from + 1}.`, 'Megvan rá a lelked és az aranyad.');
    }
  }

  // ---------- Események és időzítés ----------
  // Sorrend: github.com/the-marenga/sf-api; hatások: a játék hivatalos súgója (playa-games.helpshift.com).
  const EV = { XP: 0, GOLD: 1, TOILET: 2, PETS: 3, FORT: 4, SOULS: 5, WITCH: 6, SAND: 7, FORGE: 8, SHOP: 9, EPICQUEST: 10, LUCK: 11, BEER: 12, PIECEWORK: 13, LUCKY: 14, MUSH: 15, SALE: 16, VALENTINE: 17, BLACKGEM: 18, RUMBLE: 19 };
  const EVENT_INFO = {
    [EV.XP]: ['XP-esemény', 1, 'Dupla XP: fogadó, aréna, akadémia, szerencsekerék és a titkos küldetés.', (spend) => `Költsd el az összes kalandvágyat. ${spend.vip ? 'Idd meg az összes ingyen sört.' : spend.beers > 0 ? `Gombás sörből most ${spend.beers} fér bele, itt éri meg a legjobban.` : 'Gombás sörre most nincs kereted, a hátas fontosabb.'}${me.fort?.[5] ? ' Gyűjtsd be az akadémiát.' : ''} A kazamatákat és az állatokat a hivatalos leírás nem sorolja fel, miattuk nem kell sietned.`],
    [EV.GOLD]: ['Aranyesemény', 1, 'Ötszörös arany: fogadó, városőrség, szerencsekerék, kockajáték. Az alvilági aranybánya +50%.', () => 'Expedíción most aranyat is érdemes választani, alvás előtt pedig állj be a városőrségbe.'],
    [EV.TOILET]: ['Mosdóesemény', 100, 'Dupla manapont, és naponta két tárgyat áldozhatsz fel.', () => 'Dobj be ma két tárgyat a mosdóba.'],
    [EV.PETS]: ['Állatesemény', 75, 'Háromszoros gyümölcs harcokból, küldetésből és a szerencsekerékből. Egy állat naponta 9 gyümölcsöt ehet.', () => 'Most vívd meg a biztos élőhelyi és játékosok elleni állatharcokat, és etess 9-ig.'],
    [EV.FORT]: ['Erődesemény', 25, 'Fa és kő a fogadóból, dupla nyersanyag kockából és kerékből, feleannyi idejű katonaképzés, csak nagy drágakövek.', () => 'Most képezz katonákat, és folyamatosan bányássz drágakövet.'],
    [EV.SOULS]: ['Lélekesemény', 125, 'Dupla lélek a legyőzött becsalt hősökért és a lélekkitépőből, lélek a fogadóból is.', () => 'Mind az öt csalást használd el naponta, és most ürítsd a lélekkitépőt.'],
    [EV.WITCH]: ['Boszorkánytánc', 66, 'A boszorkány bármilyen felszerelést elfogad, ha már minden tekercsed megvan.', () => 'Ha megvan minden tekercsed, a felesleges tárgyakat a boszorkánynak add.'],
    [EV.SAND]: ['Homokóra-esemény', 1, 'Tízszer annyi homokóra a varázsboltban, és sok homokóra expedíción.', () => 'Ha homokórát vennél, most tedd.'],
    [EV.FORGE]: ['Kovácsesemény', 90, 'Dupla nyersanyag a bontásból, és napi 5 helyett 15 bontási pont.', () => 'Most bontsd szét a félretett tárgyaidat.'],
    [EV.SHOP]: ['Epikus bolt', 50, 'Nagyobb esély epikus tárgyra a boltokban, expedíción és küldetésen.', () => 'Ha boltfrissítésre költesz gombát, most tedd, ne hétköznap.'],
    [EV.EPICQUEST]: ['Epikus küldetés', 1, 'Biztos epikus tárgy 100, majd 300 elhasznált kalandvágynál (expedícióval).', () => epicQuestTip()],
    [EV.LUCK]: ['Epikus szerencse', 1, 'Epikus tárgy nyerhető a kockajátékon, és nagyobb eséllyel a szerencsekeréken.', () => 'Kockázz és pörgess ki mindent, ami ingyen van.'],
    [EV.BEER]: ['Ingyen sör', 1, 'A kocsmáros ingyen sört ad.', () => 'Előbb az ingyen sört idd meg, gombásat csak utána.'],
    [EV.PIECEWORK]: ['Ingyen átugrás', 1, 'Az expedíciók és küldetések várakozása ingyen átugorható.', () => 'Ne várj a fogadóban: ugord át ingyen.'],
    [EV.LUCKY]: ['Szerencsenap', 1, 'A szerencsekerék napi 40-szer, a kockajáték napi 20-szor játszható.', () => 'A félretett szerencseérméidet most használd el.'],
    [EV.MUSH]: ['Gombaesemény', 1, '+20% gomba a gombaárusnál, és több gomba a fogadóból.', () => 'Ha amúgy is vennél gombát, most vedd. Csak emiatt ne költs.'],
    [EV.SALE]: ['Ünnepi akció', 1, 'A pontos hatását nem ismerem.', () => 'Nézd meg a játékban az esemény ikonját.'],
    [EV.VALENTINE]: ['Valentin-nap', 1, 'A pontos hatását nem ismerem.', () => 'Nézd meg a játékban az esemény ikonját.'],
    [EV.BLACKGEM]: ['Feketekő-láz', 25, 'A bányában csak fekete drágakő jön, a legendás esélye változatlan.', () => 'Fekete drágakő minden tulajdonságra jó: most bányássz folyamatosan.'],
    [EV.RUMBLE]: ['Aréna aranyért', 1, 'Az arénagyőzelem aranyat ad, ha az ellenfél nincs túl messze mögötted.', () => 'A 10 XP-s győzelem után is érdemes ingyen arénáznod.'],
  };
  const eventFlags = () => (me.eventsEnd && me.eventsEnd < serverNow() ? 0 : me.events ?? 0);
  const eventOn = (bit) => ((eventFlags() >> bit) & 1) === 1;
  const activeEvents = () => Object.keys(EVENT_INFO).map(Number).filter(eventOn);

  function epicQuestTip() {
    const missing = Math.max(0, 10 - (me.beers ?? 0));
    const spare = (me.mush ?? 0) - 2 * MOUNT_COST; // a következő két hátas ára
    return `Az első 100 kalandvágy ingyen van, ezt mindenképp használd el. A 300-hoz összesen 10 sör kell${!missing ? ', ez ma már megvan' : `, ez még ${missing}: ${spare >= missing ? 'belefér, ha kell az epikus tárgy' : 'erre most kevés a gombád'}`}.`;
  }

  /** Az élőhelyi győzelem XP-je a saját szintedtől függ, ezért később többet ad. */
  const habitatXp = (lvl) => xpNext(lvl) / 5 / Math.max(1, Math.exp((30090.33 / 5000000) * (lvl - 99)));
  /** Hány szinttel lennél feljebb 90 nap múlva, ha a győzelmeket ennyi nappal később szednéd be. */
  let waitCache = { key: '', value: 0 };
  function habitatWaitGain(wins, delay, thirst) {
    const p = pace();
    const key = [p.lvl, wins, delay, thirst, Math.round(p.perThirst)].join('|');
    if (waitCache.key === key) return waitCache.value;
    const bonus = (1 + p.book + p.guild) * p.mount;
    const run = (from) => {
      let [lvl, xp, left] = [p.lvl, 0, wins];
      const add = (v) => {
        xp += v;
        while (xp >= xpNext(lvl)) xp -= xpNext(lvl++);
      };
      for (let day = 0; day < 90; day++) {
        const base = xpNext(lvl) / (0.75 * (lvl + 1)) / 11 / Math.max(1, Math.exp((30090.33 / 5000000) * (lvl - 99)));
        add(((base * 15.18 * bonus) / 25) * thirst);
        for (let i = 0; day >= from && i < 5 && left; i++, left--) add(habitatXp(lvl));
      }
      return lvl + xp / xpNext(lvl);
    };
    waitCache = { key, value: run(delay) - run(0) };
    return waitCache.value;
  }

  // Halasztások a Zsiszkord (Zsombey) útmutatói szerint; a képleteinkkel ellenőrizve.
  const PET_WAIT = 92; // az élőhelyi XP a saját szinttel nő, új szerveren eddig érdemes tartogatni
  const STOP = { near: 340, from: 370, to: 475 }; // kazamatastop: 393 fölött egyre kevesebb XP jár a kalandvágyért
  const petsWait = () => me.level >= PET_LEVEL && me.level < PET_WAIT;
  const dungeonStop = () => me.level >= STOP.from && me.level < STOP.to;

  /** Mit üss most, és mit tartogass: [mi, 'most' | 'várj' | 'mindegy', indok] */
  function timing(dungeonList, plan) {
    const rows = [];
    const p = pace();
    const full = xpNext(p.lvl);
    const day = new Date(serverNow() * 1000).getDay();
    const beforeWeekend = day === 4 || day === 5;
    const fight = dungeonList.find((d) => d.boss && d.chance >= 0.01);
    if (fight) {
      const xp = xpNext(fight.boss[2]) / 5;
      const fixed = `${fight.boss[0]} fix XP-t ad (most ${share(xp / full)} szint)`;
      if (dungeonStop()) rows.push(['Kazamaták', 'várj', `Kazamatastop kb. a ${STOP.to}. szintig, ha évekre tervezel: ${fixed}, ez később is megvan, a kalandvágy XP-je viszont a 393. szint után a saját szinteddel csökken. Így alacsonyabb szinten többet hoznak a napi expedíciók. Akkor jó, ha legalább 30 szintnyi kazamata vár még rád. Legendás kazamata idején fejezd be.`]);
      else if (me.level >= STOP.near && me.level < STOP.from) rows.push(['Kazamaták', 'most', `${fixed}. Készülj a kazamatastopra: kb. a ${STOP.from}. szinttől a ${STOP.to}.-ig érdemes félretenni őket, ha addigra még legalább 30 szintnyi maradt.`]);
      else rows.push(['Kazamaták', 'most', `${fixed}, és feljebb ez egyre kisebb része a szintednek. Az XP-esemény nem duplázza.${me.level < STOP.near ? ` A ${STOP.from}. szint körül viszont jön a kazamatastop.` : ''}`]);
    }
    const pets = me.level >= PET_LEVEL ? petPlan() : null;
    if (pets?.open.length) {
      const wins = Math.min(20, pets.open.reduce((sum, r) => sum + 20 - r.done, 0));
      const gain = habitatWaitGain(wins, 28, FREE_THIRST + 20 * spending(dungeonList, plan).sustainable);
      const now = habitatXp(p.lvl);
      if (petsWait()) rows.push(['Állatok kazamatája', 'várj', `Tartogasd a ${PET_WAIT}–94. szintig: egy győzelem ott kb. ${(habitatXp(94) / now).toFixed(1).replace('.', ',')}-szer annyi XP, mint most. Ha előbb elakadsz, ezzel lépj szintet. Az állatokat közben gyűjtsd és etesd.`]);
      else rows.push(['Állatok kazamatája', 'most', `Egy győzelem most ${share(now / full)} szint, annyi, mint ${Math.round(now / p.perThirst)} kalandvágy. ${gain > 0.005 ? `Később több XP-t adna, de ${wins} győzelem 4 hetes halasztása 90 nap alatt is csak kb. +${gain.toFixed(2).replace('.', ',')} szint.` : 'A halasztás a te szinteden gyakorlatilag semmit sem hoz.'} Közben lemaradsz az új állatok tulajdonságbónuszáról és a gyümölcsről.`]);
    }
    const beer = (20 * p.perThirst) / full;
    if (!spending(dungeonList, plan).vip && (me.mush ?? 0) > 0) {
      rows.push(['Gombás sör', eventOn(EV.XP) ? 'most' : 'várj', eventOn(EV.XP) ? `Most dupla: 1 sör ${share(2 * beer)} szint.`
        : `1 sör most ${share(beer)} szint, XP-esemény alatt ${share(2 * beer)}. Ha nem sietsz a szintlépéssel, a gombádat akkor idd el.`]);
    }
    if (me.fort?.[5]) {
      rows.push(['Akadémia begyűjtése', eventOn(EV.XP) ? 'most' : beforeWeekend ? 'várj' : 'mindegy', eventOn(EV.XP) ? 'A begyűjtés most dupla XP-t ad.'
        : beforeWeekend ? 'Hagyd gyűlni a hétvégéig: ha XP-esemény jön, duplán kapod. Ha már tele van, gyűjtsd be, mert akkor nem termel.' : 'Gyűjtsd be, mielőtt megtelik.']);
    }
    const uw = underworld();
    if (uw?.built && uw.levels[3]) {
      rows.push(['Lélekkitépő begyűjtése', eventOn(EV.SOULS) ? 'most' : beforeWeekend ? 'várj' : 'mindegy', eventOn(EV.SOULS) ? 'A begyűjtés most dupla lelket ad.'
        : beforeWeekend ? 'Hagyd gyűlni a hétvégéig: lélekeseménynél duplán kapod. Ha már tele van, gyűjtsd be.' : 'Gyűjtsd be, mielőtt megtelik.']);
    }
    if (me.level >= 90) rows.push(['Tárgyak bontása a kovácsnál', eventOn(EV.FORGE) ? 'most' : 'várj', eventOn(EV.FORGE) ? 'Dupla nyersanyag, napi 15 ponttal.' : 'Ami nem sürgős, azt tedd félre kovácseseményre: ott dupla a nyersanyag. Csak ha van hely a hátizsákodban.']);
    return rows;
  }

  // Eseményenként a teendő pár szóban
  const EVENT_SHORT = {
    [EV.XP]: 'kalandvágyat költs', [EV.GOLD]: 'aranyra játssz', [EV.TOILET]: '2 tárgy a mosdóba', [EV.PETS]: 'etess 9-ig', [EV.FORT]: 'képezz katonákat', [EV.SOULS]: 'ürítsd a lélekkitépőt',
    [EV.WITCH]: 'tárgyat a boszorkánynak', [EV.SAND]: 'most vegyél homokórát', [EV.FORGE]: 'bontsd a tárgyakat', [EV.SHOP]: 'most frissíts boltot', [EV.EPICQUEST]: '100 kalandvágy', [EV.LUCK]: 'kockázz és pörgess',
    [EV.BEER]: 'idd meg az ingyen sört', [EV.PIECEWORK]: 'ugord át a várakozást', [EV.LUCKY]: 'pörgess', [EV.MUSH]: 'gombát most vegyél', [EV.BLACKGEM]: 'bányássz folyamatosan', [EV.RUMBLE]: 'arénázz aranyért',
  };
  function eventTodo(add, spend) {
    for (const bit of activeEvents()) {
      const [name, from, , tip] = EVENT_INFO[bit];
      if (me.level >= from && EVENT_SHORT[bit]) add('now', `${name}: ${EVENT_SHORT[bit]}`, tip(spend));
    }
  }

  function renderEvents(put, dungeonList, plan) {
    const nodes = [];
    const active = activeEvents();
    if (active.length) {
      nodes.push(tableOf(['Most fut', 'Neked most'], active.map((bit) => {
        const [name, from, what] = EVENT_INFO[bit];
        return el('tr', { title: what }, el('td', { textContent: name }), el('td', { className: me.level >= from ? 'good' : 'dim', textContent: me.level >= from ? EVENT_SHORT[bit] ?? '–' : `csak a ${from}. szinttől` }));
      })));
    } else nodes.push(para('Most nincs esemény. Általában hétvégén futnak.'));
    if (me.raw.save) {
      const cls = { most: 'good', várj: 'mid', mindegy: 'dim' };
      const rows = timing(dungeonList, plan);
      if (rows.length) nodes.push(tableOf(['Mit', 'Mikor'], rows.map(([what, when, why]) => el('tr', { title: why }, el('td', { textContent: what }), el('td', { className: cls[when], textContent: when })))));
    }
    nodes.push(para('Vidd az egeret egy sorra, és kiírja az indokot. Források: hivatalos súgó, Zsombey útmutatói; a többi „várj” saját következtetés.', 'dim'));
    put('event', ...nodes);
  }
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

  /** A mostani tisztás egyik választása. */
  function expChoice(x, i, runs = 500) {
    const [id, shown] = x.roads[i];
    const left = Math.max(1, 11 - x.floor);
    const gold = expMode() === 'gold';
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
  }
  const expRunning = () => me.exp?.roads?.length > 0 && (me.exp.stage === 1 || me.exp.stage === 4) && me.exp.floor <= 10;
  /** A választások, legjobb elöl; null, amíg nincs mind kész. Egyenként számoljuk, hogy a játék ne akadjon meg. */
  function freshAdvice() {
    if (!expRunning()) return null;
    const x = JSON.parse(JSON.stringify(me.exp));
    const of = JSON.stringify(x.roads); // az előző tisztás tanácsát ne mutassuk
    const sig = JSON.stringify([x.sim, x.roads, x.floor, x.target, expMode()]);
    // Választásonként háromszor 500 végigjátszás, a három rész átlagából.
    const rows = x.roads.map((_, i) => {
      const parts = [0, 1, 2].map((part) => later(`exp${i}/${part}`, sig, () => ({ of, row: expChoice(x, i) }), true));
      if (!parts.every((p) => p?.of === of)) return null;
      const mean = (key) => parts.reduce((sum, p) => sum + p.row[key], 0) / parts.length;
      return { ...parts[0].row, hero: mean('hero'), three: mean('three'), chests: mean('chests'), value: mean('value') };
    });
    return rows.every(Boolean) ? rows.sort((a, b) => b.value - a.value) : null;
  }

  /** A felkínált expedíciók sorrendben: besorolás, azonosnál a rövidebb. */
  function rankOffers() {
    const tier = EXP_TIER[expMode()];
    const rank = (o) => 'SABCD'.indexOf(tier[chainOf(o.target)] ?? 'C');
    return (me.expOffers ?? []).map((o, i) => ({ ...o, pos: i + 1, tier: tier[chainOf(o.target)] ?? '?' })).sort((a, b) => (a.thirst > me.thirst) - (b.thirst > me.thirst) || rank(a) - rank(b) || a.thirst - b.thirst);
  }

  function renderExpedition(put) {
    const nodes = [];
    const gold = expMode() === 'gold';
    const rows = freshAdvice();
    const offers = rankOffers();
    if (rows) {
      nodes.push(para(`${Math.min(10, me.exp.floor)}. tisztás, ${me.exp.hero} hősiesség. Feladat: ${targetName(me.exp.target)}.`),
        tableOf(['Választás', 'Végső hősiesség', '3 csillag', ...(gold ? ['Láda'] : [])], rows.map((r, i) => el('tr', {}, el('td', { className: i ? '' : 'good', textContent: `${r.pos}. ${thingName(r.id)}` }),
          el('td', { textContent: Math.round(r.hero) }), el('td', { textContent: pct(r.three) }), ...(gold ? [el('td', { textContent: r.chests.toFixed(1).replace('.', ',') })] : [])))));
    } else if (offers.length && !expRunning()) {
      nodes.push(tableOf(['Expedíció', 'Besorolás', 'Kalandvágy'], offers.map((o, i) => el('tr', {}, el('td', { className: i ? '' : 'good', textContent: `${o.pos}. ${targetName(o.target)}${o.special === 1 ? ' + állattojás' : o.special === 2 ? ' + napi feladat' : ''}` }),
        el('td', { textContent: o.tier }), el('td', { textContent: o.thirst })))));
    } else nodes.push(para(expRunning() ? 'Számolom a választásokat…' : 'Nyisd meg a fogadót a játékban.'));
    const tier = EXP_TIER[gold ? 'gold' : 'xp'];
    nodes.push(tips([gold ? 'Aranyra játszol: előbb két kulcs és két láda, utána hősiesség.' : 'XP-re játszol: kulcsot és ládát csak 40 hősiesség után vegyél fel.',
      ...[...'SABCD'].map((t) => `${t}: ${Object.keys(tier).filter((n) => tier[n] === t).map((n) => EXP_CHAINS[n].name).join(', ')}`)]),
    para('A következő tisztások nem láthatók előre, ezért az értékek becslések; a sorrend a lényeg. Besorolás: Zsiszkord, SF Coaching (2026).', 'dim'));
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
    const parts = MATES.concat('Te').map((name, i) => later(`tars${host}/${i}`, sig, () => {
      const better = squad.map((f, k) => (k === i ? { ...f, attrs: f.attrs.map((v) => Math.round(v * 1.15)), hp: Math.round(f.hp * 1.15) } : f));
      return { name, i, chance: gauntlet(better, target.enemy, 600) };
    }));
    const rows = parts.every(Boolean) ? parts.sort((a, b) => b.chance - a.chance) : null;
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
      if (!me.shadow || !me.tower) add('tip', 'Nyisd meg a tornyot és az árnyékvilágot', 'Egyszer elég, onnan látom a társaidat és az állásodat.');
      return;
    }
    if (!team()) add('tip', 'Nyisd meg a társaid karakterlapját', 'Az árnyékvilági esélyekhez kell.');
    const best = fights[0];
    const ready = wait(me.dungeonAt) === 0;
    const lightValue = light?.boss ? (light.chance ?? 0) * (xpNext(light.boss[2]) / 5) : 0;
    if (!dungeonStop() && best.chance >= 0.05 && best.value > lightValue) {
      add(ready ? 'now' : 'soon', ready ? `${best.name} (${pct(best.chance)})` : `${best.name} ${mins(wait(me.dungeonAt))} múlva`, `${best.floor}. szint, ${best.boss[0]}. Több XP-t ér a sima kazamatánál.`);
    }
    const tower = fights.find((f) => f.kind === 'tower' && f.chance >= 0.5);
    if (tower) add('tip', `Torony: ${tower.floor}. szint (${pct(tower.chance)})`, 'XP-t nem ad, de szintenként +1% aranyat és epikust igen.');
    const gift = mateGear().find((r) => r.where === 'Hátizsák');
    if (gift) add('now', `Add ${MATE_TO[gift.i]}: ${SLOT_NAMES[gift.slot].toLowerCase()} (+${Math.round(gift.gain * 100)}%)`, `A hátizsákodban van: ${itemText(gift.item)}.`);
  }

  function renderTeam(put) {
    const fights = teamFights();
    const squad = team();
    const nodes = [];
    if (!squad) nodes.push(para('Nyisd meg a tornyot, és ott mindhárom társ karakterlapját.', 'warn'));
    if (!me.shadow) nodes.push(para('Nyisd meg a kazamatákat, és válts át az árnyékvilágra.', 'warn'));
    if (dungeonStop()) nodes.push(para(`Kazamatastop a ${STOP.to}. szintig: ezeket is tartogasd, a tornyot nem kell.`, 'warn'));
    const full = xpNext(me.level);
    const real = fights.filter((f) => f.chance === null || f.chance >= 0.01).slice(0, 6);
    if (real.length) {
      nodes.push(tableOf(['Hol', 'Ellenfél', 'Esély', 'XP'], real.map((f) => el('tr', {}, el('td', { textContent: `${f.name.replace('Árnyék: ', '')} ${f.floor}/${f.of}` }),
        el('td', { textContent: f.boss[0], title: `${f.boss[2]}. szint, ${CLASSES[f.boss[1]].name.toLowerCase()}` }),
        el('td', { className: tone(f.chance), textContent: pct(f.chance) }), el('td', { textContent: f.xp ? (f.xp > full ? `${(f.xp / full).toFixed(1).replace('.', ',')} szint` : `${share(f.xp / full)} szint`) : 'arany, epikus' })))));
    } else if (me.shadow) nodes.push(para('Most nincs olyan harc, amit megnyerhetsz.'));
    if (fights.length > real.length) nodes.push(para(`${fights.length - real.length} harcra még nincs esélyed, azokat nem mutatom.`, 'dim'));
    if (squad) {
      // Csak a biztosan üres helyet jelezzük: ha egy tárgy ott van, de a minősége ismeretlen, az nem üres.
      const empty = MATES.map((name, i) => [name, SLOT_NAMES.filter((_, k) => k !== 9 && !itemType(itemsOf(mateEquip(i))[k]))]).filter(([, slots]) => slots.length);
      if (empty.length) nodes.push(para(`Üres helyek: ${empty.map(([name, slots]) => `${name} (${slots.length > 3 ? `${slots.length} hely` : slots.join(', ').toLowerCase()})`).join(', ')}.`, 'bad'));
      const [top] = mateAdvice(fights)?.rows ?? [];
      if (top) nodes.push(para(`Kit erősíts: ${top.name === 'Te' ? 'magadat' : top.name}.`, 'good'));
      const gear = mateGear().slice(0, 4);
      if (gear.length) {
        nodes.push(tableOf(['Kinek add', 'Mit', 'Honnan', 'Javulás'], gear.map((r) => el('tr', { title: itemText(r.item) }, el('td', { textContent: r.name }),
          el('td', { textContent: SLOT_NAMES[r.slot] }), el('td', { textContent: r.gold ? `${r.where}, ${r.gold.toLocaleString('hu')} arany` : r.where }), el('td', { className: 'good', textContent: `+${Math.round(r.gain * 100)}%` })))));
      }
    }
    nodes.push(para('Szimulált harcokból számolva, pár százalékot tévedhet. Források: SFTools, sf-api, Zsiszkord.', 'dim'));
    put('team', ...nodes);
  }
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
    .box header, .box li, .box button, .box .album, .box .last { pointer-events: auto; }
    .box.closed { width: auto; background: none; }
    header { display: flex; gap: 6px; align-items: center; padding: 6px 10px 2px; cursor: move; user-select: none; touch-action: none; }
    header b { flex: 1; font-weight: 600; opacity: .75; }
    header button { opacity: 0; transition: opacity .15s; } .box:hover header button, header button:focus-visible, .closed header button.toggle { opacity: 1; }
    .closed header b, .closed header .open, .closed header .big, .closed .body { display: none; }
    button { font: inherit; font-size: 12px; color: inherit; background: #553d20; border: 1px solid #a57c3b; border-radius: 4px; padding: 1px 7px; cursor: pointer; text-shadow: none; }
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
    .album { margin-top: 4px; cursor: pointer; opacity: .85; } .album:hover { text-decoration: underline; }
    .new { color: #8fe06a; font-weight: 700; } .good { color: #8fe06a; } .mid, .warn { color: #ffc65c; } .bad { color: #ff8d7a; } .dim { opacity: .7; }
    [hidden] { display: none !important; }
  `;
  let box, title, toggle, autoLine, loading, tasks, last, hint, album;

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
    const big = el('button', { className: 'big', textContent: 'Album', title: 'Album ablak: célpontok, eredmények, automata' });
    big.addEventListener('click', openAlbum);
    toggle = el('button', { className: 'toggle' });
    const header = el('header', {}, title, big, open, toggle);
    autoLine = el('div', { className: 'auto' });
    loading = el('small', { className: 'dim', title: 'Csak egyszer kell. Utána a képernyők letöltés nélkül nyílnak meg.' });
    tasks = el('ul', { className: 'tasks' });
    last = el('div', { className: 'last' });
    hint = el('div', { className: 'hint warn' });
    album = el('div', { className: 'album', title: 'Kattints az Album ablakhoz' });
    album.addEventListener('click', openAlbum);
    box = el('div', { className: 'box' }, header, el('div', { className: 'body' }, autoLine, loading, tasks, last, hint, album));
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

  const nameCell = (text) => {
    const cell = el('td', { className: 'name', textContent: text, title: 'Kattints a név másolásához' });
    cell.addEventListener('click', () => copyName(cell, text));
    return cell;
  };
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
    safeAlbum();
  }

  function safeAlbum() {
    try {
      renderAlbum();
    } catch (e) {
      console.warn('[SF Album] hiba az Album ablakban', e);
    }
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
    loading.hidden = assets.left < 50;
    loading.textContent = `Képek letöltése: ${Math.floor(100 * (1 - assets.left / (assets.total || 1)))}%`;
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

    const best = autoChoices()[0];
    album.textContent = `Album: ${albumCount()}${best ? ` · ${best.p.n} (+${best.miss.length})` : ''}`;
  }

  let pending = false;
  /** Újrarajzolás, amikor a játéknak nincs dolga; ablakonként külön lépésben, hogy egyik se tartsa fel. */
  function scheduleRender(within = 1000) {
    if (pending) return;
    pending = true;
    setTimeout(() => whenIdle(() => {
      pending = false;
      const o = box && overview();
      if (!box) return;
      renderHud(o);
      whenIdle(() => {
        renderHelper(o);
        whenIdle(safeAlbum, 500);
      }, 500);
    }, within), 50);
  }

  // ---------- Kész játékoslista a szerverről ----------
  // Csak a felhasználó kattintására töltődik le, a hof-cache.marenga.dev oldalról; a játékszerver felé nem megy kérés.
  const LIST_SITE = 'https://hof-cache.marenga.dev/';
  const LIST_CACHE = 'sfalbum-lista';
  const LIST_SHOWN = 40;
  const MIN_CHANCE = 0.3; // akit megnéztél, és ennél kisebb az esélyed, az kimarad
  const LIST_TYPES = { Weapon: 1, Shield: 2, BreastPlate: 3, FootWear: 4, Gloves: 5, Hat: 6, Belt: 7, Amulet: 8, Ring: 9, Talisman: 10 };
  const LIST_CLASSES = { Warrior: 0, Mage: 1, Scout: 2 };
  let roster = null; // { host, time, players: Map(azonosító -> játékos) }
  let rosterMsg = ['', ''];
  let rosterBusy = false;
  let rosterTried = null;
  let rosterRank = { key: '', roster: null, rows: [] };

  const listIdent = () => host.replace(/[^a-z0-9]/g, '');

  function listItemPos({ typ, class: cls, model_id: model, color }) {
    const type = LIST_TYPES[typ];
    const c = type <= 7 ? LIST_CLASSES[cls] : -1;
    return posByItem.get(`${type}/${c}/${model}/${model >= EPIC || type === 10 ? 1 : color}`);
  }

  /** Darabonként bontja ki és olvassa a listát, hogy a játék közben ne akadjon meg. */
  async function parseRoster(bytes) {
    const SEP = '{"equipment":';
    const found = new Map();
    let time = 0;
    const seekTime = (s) => {
      const m = /"export_time":"([^"]+)"/.exec(s);
      if (m) time = Date.parse(m[1]) || time;
    };
    const add = (json) => {
      const p = JSON.parse(json);
      const i = [...new Set(p.equipment.map(listItemPos).filter((pos) => pos !== undefined))];
      // e: hány tárgy van rajta. Az alig felszereltek az alvilági csaláshoz kellenek.
      const e = p.equipment.length;
      if (i.length || (p.level >= 100 && e <= NAKED_ITEMS)) found.set(String(p.uid), { n: p.name, l: p.level, i, e });
    };
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))
      .pipeThrough(new TextDecoderStream()).getReader();
    let rest = '';
    let started = false;
    let pause = performance.now() + 12;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      // Névben nem fordulhat elő az elválasztó, mert ott az idézőjel \" alakú.
      const parts = (rest + value).split(SEP);
      rest = parts.pop();
      for (const part of parts) {
        if (started) add(SEP + part.replace(/,\s*$/, ''));
        else seekTime(part);
        started = true;
      }
      if (performance.now() > pause) {
        await new Promise((r) => { setTimeout(r, 4); });
        pause = performance.now() + 12;
      }
    }
    const last = started && /^(.*"level":\d+[^{}]*\})(.*)$/s.exec(rest);
    if (!last) throw new Error('ismeretlen listaformátum');
    add(SEP + last[1]);
    seekTime(last[2]);
    if (!found.size) throw new Error('üres lista');
    return { time, players: found };
  }

  /** A kiegészítő háttérrészét kéri meg a letöltésre. Tampermonkey alatt nincs ilyen, ott null jön vissza. */
  function askBackground(known) {
    return new Promise((resolve) => {
      const id = `${Date.now()}-${Math.random()}`;
      const finish = (value) => {
        window.removeEventListener('message', onMessage);
        clearTimeout(timer);
        resolve(value);
      };
      const onMessage = (e) => {
        if (e.source !== window || e.data?.sfAlbumValasz !== id) return;
        if (e.data.ack) {
          clearTimeout(timer);
          timer = setTimeout(() => finish({ error: 'időtúllépés' }), 180000);
        } else {
          finish(e.data);
        }
      };
      let timer = setTimeout(() => finish(null), 1500);
      window.addEventListener('message', onMessage);
      window.postMessage({ sfAlbumKeres: id, ident: listIdent(), known }, location.origin);
    });
  }

  function say(text, className = '') {
    rosterMsg = [text, className];
    scheduleRender();
  }

  async function useRoster(bytes, forHost, keep) {
    say('Feldolgozom a listát…');
    const parsed = await parseRoster(bytes);
    if (forHost !== host) {
      say('');
      return; // közben másik szerverre léptél
    }
    roster = { host: forHost, ...parsed };
    say('');
    if (!keep) return;
    try {
      const cache = await caches.open(LIST_CACHE);
      await cache.put(`/sf-album/${forHost}`, new Response(bytes));
    } catch (e) {
      console.warn('[SF Album] a listát nem sikerült eltenni', e);
    }
  }

  let rosterQueue = Promise.resolve();
  /** Egyszerre egy listaművelet fut, a többi megvárja. */
  const rosterJob = (job) => {
    rosterQueue = rosterQueue.then(() => runRosterJob(job));
    return rosterQueue;
  };
  async function runRosterJob(job) {
    rosterBusy = true;
    try {
      await job(host);
    } catch (e) {
      console.warn('[SF Album] lista', e);
      say('Ezt a listát nem tudtam beolvasni. Lehet, hogy sérült a fájl, vagy megváltozott a formátuma.', 'bad');
    } finally {
      rosterBusy = false;
      scheduleRender();
    }
  }

  const downloadRoster = () => rosterJob(async (forHost) => {
    say('Megnézem, van-e lista ehhez a szerverhez…');
    const known = roster?.host === forHost ? roster.time : 0;
    const r = await askBackground(known);
    if (!r) say('Innen nem tudom letölteni. Kattints a „Lista kézi letöltése” linkre, aztán válaszd ki a letöltött fájlt.', 'warn');
    else if (r.missing) say(`Ehhez a szerverhez (${forHost}) még nincs kész lista. Nézd meg később, addig a Dicsőségcsarnokban lapozz.`, 'warn');
    else if (r.same) say('Már a legfrissebb lista van betöltve.', 'good');
    else if (r.tooBig) say(`Ennek a szervernek túl nagy a listája (${Math.round(r.tooBig / 1e6)} MB), ezért nem töltöm le.`, 'warn');
    else if (r.bytes) await useRoster(r.bytes, forHost, true);
    else say(`Nem sikerült letölteni (${r.error}). Próbáld újra, vagy töltsd le kézzel.`, 'bad');
  });

  /** Játékújratöltés után a legutóbb letöltött lista visszatöltése. */
  function restoreRoster() {
    if (rosterTried === host || rosterBusy) return;
    rosterTried = host;
    rosterJob(async (forHost) => {
      const cached = await (await caches.open(LIST_CACHE)).match(`/sf-album/${forHost}`);
      if (cached) await useRoster(await cached.arrayBuffer(), forHost, false);
    });
  }

  const rosterByName = (name) => {
    if (roster?.host !== host) return undefined;
    for (const p of roster.players.values()) if (p.n === name) return p;
    return undefined;
  };

  /** A lista legjobb célpontjai. Akit azóta megnéztél, annál a friss adat számít. */
  function rosterTargets() {
    const cap = me.level + ui.listLevel;
    const key = [owned.size, me.book?.length, cap, me.name].join('|');
    if (rosterRank.key !== key || rosterRank.roster !== roster) {
      const rows = [];
      for (const [id, p] of roster.players) {
        if (p.l > cap || p.n === me.name) continue;
        const count = missingOf(p).length;
        if (count) rows.push({ id, count, l: p.l });
      }
      rows.sort((a, b) => b.count - a.count || a.l - b.l);
      rosterRank = { key, roster, rows };
    }
    const out = [];
    for (const { id } of rosterRank.rows) {
      if (out.length >= LIST_SHOWN) break;
      const seen = players[id];
      const p = seen && seen.t >= roster.time ? seen : { ...roster.players.get(id), t: roster.time, listed: true };
      const miss = missingOf(p);
      const chance = p.f ? chanceOf(`p${host}/${id}`, p.f, p.t) : null;
      if (!miss.length || p.l > cap || stillBeatsMe(seen) || stillBeatsMe(p) || (chance !== null && chance < MIN_CHANCE)) continue;
      out.push({ id, p, miss, chance });
    }
    return out;
  }

  function buildRosterControls() {
    const file = el('input', { type: 'file', accept: '.zhof' });
    file.addEventListener('change', () => {
      const chosen = file.files[0];
      if (chosen) rosterJob(async (forHost) => useRoster(await chosen.arrayBuffer(), forHost, true));
      file.value = '';
    });
    const button = el('button', { textContent: 'Lista frissítése' });
    button.addEventListener('click', downloadRoster);
    const level = select([[0, 'Max. az én szintem'], [2, 'Max. +2 szint'], [5, 'Max. +5 szint'], [10, 'Max. +10 szint']], ui.listLevel, (v) => {
      ui.listLevel = Number(v);
      store('ui', ui);
    });
    const link = el('a', { textContent: 'Lista kézi letöltése', target: '_blank', rel: 'noreferrer' });
    return {
      button, link, state: el('span'),
      bar: el('div', { className: 'bar' }, button, level),
      manual: el('details', {}, el('summary', { textContent: 'Nem megy a letöltés?' }),
        el('p', {}, link, ', aztán válaszd ki a fájlt: ', file),
        para('Csak annak a szervernek a listáját töltsd be, amelyiken éppen játszol.', 'dim')),
    };
  }

  function renderRoster(content) {
    if (!albumWin.roster) {
      const c = buildRosterControls();
      albumWin.roster = c;
      c.bar.append(c.state);
      content.replaceChildren(c.bar, c.manual);
    }
    const c = albumWin.roster;
    c.button.disabled = rosterBusy;
    c.link.href = `${LIST_SITE}${listIdent()}.zhof`;
    const hours = roster?.host === host ? (Date.now() - roster.time) / 3600000 : 0;
    [c.state.textContent, c.state.className] = rosterMsg[0] ? rosterMsg
      : roster?.host !== host ? ['Nyilvános, naponta frissülő lista. Ha nincs a szerveredhez, a Dicsőségcsarnokból keresek.', 'dim']
        : [`A lista ${hours < 48 ? `${Math.max(1, Math.round(hours))} órás` : `${Math.round(hours / 24)} napos, frissítsd`}.`, hours > 48 ? 'warn' : 'dim'];
  }

  // ---------- Albumtámadás ----------
  // Magától keres célpontot: a letöltött szerverlistából, vagy ha az nincs (új szerver), a Dicsőségcsarnokból a szinted környékén.
  // A játék saját kérésének formáját követi: ranglista (PlayerGetHallOfFame), profil (PlayerLookAt), támadás (PlayerArenaFight).
  // A működés mintája: github.com/the-marenga/sf-scrapbook-helper, a kérések leírása: github.com/the-marenga/sf-api (mindkettő MIT).
  // Gomba: a szerver várakozás közben is elfogadja a támadást, de 1 gombát von le érte. Ezért itt dől el, mikor mehet ki kérés:
  // ingyen csak lejárt várakozásnál, gombáért csak a beállított keretig (alapból 0).
  const AUTO_GAP = 10 * 60000 + 15000; // két ingyenes támadás között mindig legalább ennyi, akármit küld a szerver
  const AUTO_LOOKS = 10; // ingyenes támadásonként legfeljebb ennyi profilt nyit meg
  const AUTO_LOOKS_PAID = 4; // gombásnál kevesebbet, mert azok sűrűn követik egymást
  const AUTO_PAID_LEFT = 30; // ennyi másodperccel az ingyenes támadás előtt már nem fizet, inkább kivárja
  const AUTO_HISTORY = 300; // ennyi támadás eredményét őrzi meg karakterenként
  const AUTO_ENOUGH = 7; // ennyi várható új tárgynál nem keres tovább
  const HOF_PAGE = 51; // ennyi játékos van a Dicsőségcsarnok egy lekért oldalán
  const AUTO_PAUSE = 1500; // szünet két kérés között; lassú szervernél a kérés idejének háromszorosa
  const AUTO_QUIET = 20000; // keresni csak akkor keres, ha ennyi ideje nem nyúltál a játékhoz
  const AUTO_QUIET_FIGHT = 5000; // támadás előtt ennyi szünetet vár meg, de legfeljebb 3 percig
  const AUTO_FRESH = 3600000; // ennél régebben látott ellenfelet támadás előtt újra megnéz
  const AUTO_IDLE = 3 * 60000; // ha egy körben nem volt támadás, ennyit vár a következőig
  const AUTO_IDLE_PAID = 20000; // gombás keretnél ennyit, ha van még kit megnézni
  const AUTO_LIMIT = 2 * 60000; // ha a szerver szerint túl sok a kérés, ennyit vár
  const AUTO_BUSY = ['too many request', 'cannot do this right now2'];
  const AUTO_LOSSES = 3; // ennyi egymás utáni vereségnél leáll
  const auto = { on: false, pending: false, busy: false, who: '', checked: '', resume: null, note: '', looks: 0, nextAt: 0, fights: 0, wins: 0, items: 0, losses: 0, mush: 0, restUntil: 0, manual: false, prep: false, prepared: -1, waiting: false, took: 0, log: [], skip: new Set(), hof: null };
  const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

  function autoLog(text, className = '') {
    auto.log.unshift({ at: new Date().toLocaleTimeString('hu'), text, className });
    auto.log.length = Math.min(auto.log.length, 30);
    auto.note = className === 'good' ? '' : text;
    console.info('[SF Album] automata:', text);
    scheduleRender();
  }
  // Karakterenként megjegyezzük, hogy be van-e kapcsolva és hol tart, így újratöltés után magától folytatja.
  const autoKey = () => `${host}:auto:${me.name}`;
  const autoSave = (on) => store(autoKey(), on ? { on, nextAt: auto.nextAt, fights: auto.fights, wins: auto.wins, items: auto.items, losses: auto.losses, mush: auto.mush } : { on });
  function autoStop(reason, className = 'warn') {
    if (!auto.on) return;
    auto.on = false;
    if (me && meKey() === auto.who) autoSave(false); // karakterváltásnál bekapcsolva marad, és visszatéréskor folytatja
    autoLog(`Leállt: ${reason}`, className);
  }
  /** Hiba: futó automatát leállít; kézi műveletnél és előre keresésnél csak kiírja. */
  const autoFail = (reason) => (auto.on && !auto.prep && !auto.manual ? autoStop(reason, 'bad') : autoLog(reason, 'bad'));

  /** Mi hiányzik még az induláshoz? Üres, ha minden megvan. */
  function autoBlocker() {
    if (!myFighter) return whyNoChance();
    if (!me.book) return 'Nyisd meg az albumodat a játékban, hogy lássam, mi hiányzik.';
    if (arenaSeen !== meKey()) return 'Nyisd meg az arénát a játékban, hogy lássam, mikor ingyenes a támadás.';
    if (!gameRequest || new URL(gameRequest.url).host !== host) return oddRequest ? `A játék ismeretlen formában küldi a kéréseit (${oddRequest}). Írd meg nekem.` : 'Kattints egyet a játékban, például a karakterlapodra.';
    return '';
  }
  /** Ennyi ezredmásodperc múlva ingyenes a következő támadás. */
  const autoWait = () => Math.max(0, auto.nextAt - Date.now(), wait(me.arenaAt) ? wait(me.arenaAt) * 1000 + 3000 : 0);

  /** Fizethet-e most gombával: van még a keretből, és az ingyenes támadásig érdemi idő van hátra. */
  const autoPays = () => auto.on && auto.mush < ui.autoMush && (me.mush ?? 0) > 0 && wait(me.arenaAt) > AUTO_PAID_LEFT;
  const autoLive = () => auto.on || auto.manual;
  /** Igaz, ha most nem mehet ki kérés: pihenni kell, vagy sem ingyen, sem gombáért nem támadhat. */
  const autoHalt = () => auto.restUntil > Date.now() || (!auto.manual && !auto.prep && autoWait() > 0 && !autoPays());

  /** A feltételeknek megfelelő, már megnézett célpontok; elöl a legtöbb várható új tárgy. */
  function autoChoices(have = owned, skip = auto.skip) {
    return targets().filter((t) => t.chance !== null && t.chance * 100 >= ui.autoChance && !skip.has(t.id) && !stillBeatsMe(t.p) && t.p.n !== me.name)
      .map((t) => {
        const miss = t.p.i.filter((pos) => !have.has(pos));
        return { ...t, miss, value: t.chance * miss.length };
      }).filter((t) => t.miss.length >= ui.autoNew).sort((a, b) => b.value - a.value || a.p.l - b.p.l);
  }
  /** Szerverlistás, még meg nem nézett játékosok, akiken több új tárgy van a megadottnál; alapból annál, amit a legjobb ismert célpont hozna. */
  const autoUnseen = (floor = autoChoices()[0]?.value ?? 0) => (roster?.host === host ? rosterTargets() : [])
    .filter((t) => t.p.listed && !auto.skip.has(t.p.n) && t.miss.length >= ui.autoNew && t.miss.length > floor);

  // ---------- Célpontkeresés a Dicsőségcsarnokban ----------
  /** A ranglista sorai: helyezés, név, klán, szint, becsület… */
  const parseRanks = (value) => (value ?? '').split(';').map((row) => row.split(','))
    .filter((f) => num(f[0]) > 0 && f[1] && num(f[3]) > 0).map((f) => ({ r: num(f[0]), n: f[1], l: num(f[3]) }));
  const levelBand = () => Math.max(2, Math.round(me.level * 0.05));
  const newHof = () => ({ who: meKey(), pool: new Map(), seen: new Set(), low: -1, high: Infinity, home: null, aim: me.level });

  /** A következő lekérendő oldal: felezéssel megkeresi a szinted környékét, aztán onnan halad kifelé. */
  function hofPage() {
    const { seen, low, high, home } = auto.hof;
    if (!seen.size) return Math.max(0, Math.round((num((me.raw.save ?? '').split('/')[7]) - 26) / HOF_PAGE));
    if (home === null) {
      const page = high === Infinity ? low * 2 + 1 : Math.floor((low + high) / 2);
      if (page > low && page < high && !seen.has(page)) return page;
      auto.hof.home = Math.max(0, high === Infinity ? low : high);
    }
    for (let step = 0; step < 40; step++) {
      for (const page of [auto.hof.home + step, auto.hof.home - step]) if (page >= 0 && page <= (auto.hof.last ?? Infinity) && !seen.has(page)) return page;
    }
    return null;
  }
  /** Lekér egy oldalt a ranglistából. Hamis, ha nincs több, vagy várni kell. */
  async function hofLoad() {
    const { hof } = auto;
    const page = hofPage();
    if (page === null) return false;
    if (!auto.manual) await gameQuiet(AUTO_QUIET);
    if (!autoLive()) return false;
    const data = await sendGame('PlayerGetHallOfFame', `${26 + HOF_PAGE * page}//25/25`);
    await pause(Math.max(AUTO_PAUSE, auto.took * 3));
    if (autoLimited(data)) return false;
    if ('error' in data) throw new Error(`a ranglistára ezt válaszolta a játék: ${data.error}`);
    if (num(data.maxrank)) hof.last = Math.floor((num(data.maxrank) - 1) / HOF_PAGE);
    const rows = parseRanks(data.ranklistplayer);
    hof.seen.add(page);
    if (!rows.length && data.ranklistplayer === undefined) throw new Error('a játék nem küldött ranglistát');
    for (const p of rows) hof.pool.set(p.n, p);
    if (hof.home === null) {
      const middle = rows.map((p) => p.l).sort((a, b) => a - b)[Math.floor(rows.length / 2)] ?? 0;
      if (middle > me.level + levelBand()) hof.low = Math.max(hof.low, page);
      else if (middle < me.level - levelBand()) hof.high = Math.min(hof.high, page);
      else hof.home = page;
    }
    return true;
  }
  /** A következő megnézendő játékos a ranglistából: akinek a szintje a legközelebb van ahhoz, akit még jó eséllyel megversz. */
  async function hofNext() {
    const known = new Set(Object.values(players).map((p) => p.n));
    for (let pages = 0; pages < 16 && autoLive(); pages++) {
      const [best] = [...auto.hof.pool.values()].filter((p) => p.n !== me.name && !known.has(p.n) && !auto.skip.has(p.n) && p.l <= me.level + levelBand() && p.l >= me.level * 0.6)
        .sort((a, b) => Math.abs(a.l - auto.hof.aim) - Math.abs(b.l - auto.hof.aim) || a.r - b.r);
      // Csak a szintednek megfelelő környéken elégszünk meg a legközelebbivel.
      if (best && (auto.hof.home !== null || Math.abs(best.l - auto.hof.aim) <= levelBand())) return { p: best };
      if (!(await hofLoad())) return best ? { p: best } : null;
    }
    return null;
  }

  /** A következő támadások sorban, mindig a legtöbb várható új tárggyal; minden sor csak azt számolja, ami az előzők után is új. */
  function albumQueue(count) {
    const have = new Set(owned);
    let rest = autoChoices();
    const rows = [];
    while (rows.length < count && rest.length) {
      const [t] = rest;
      rows.push(t);
      for (const pos of t.miss) have.add(pos);
      rest = rest.slice(1).map((r) => {
        const miss = r.miss.filter((pos) => !have.has(pos));
        return { ...r, miss, value: r.chance * miss.length };
      }).filter((r) => r.miss.length >= ui.autoNew).sort((a, b) => b.value - a.value || a.p.l - b.p.l);
    }
    return rows;
  }

  /** Egy kérés a játékszervernek, a játék legutóbbi kérésének mintájára. */
  async function sendGame(req, params) {
    if (!gameRequest || meKey() !== auto.who) throw new Error('közben másik karakterre léptél');
    const url = new URL(gameRequest.url);
    url.searchParams.set('req', req);
    url.searchParams.set('params', btoa(String.fromCharCode(...new TextEncoder().encode(params))).replace(/\+/g, '-').replace(/\//g, '_'));
    const sent = performance.now();
    const response = await gameFetch(url.href, { headers: gameRequest.headers, credentials: gameRequest.credentials });
    auto.took = performance.now() - sent;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    safeHandle(url.href, text);
    return parseResponse(text);
  }

  /** A szerver kéréskorlátját tiszteletben tartjuk: ilyenkor nem próbálkozunk tovább, hanem várunk. */
  function autoLimited(data) {
    if (!AUTO_BUSY.includes(data.error?.trim().toLowerCase())) return false;
    auto.restUntil = Date.now() + AUTO_LIMIT;
    autoLog('A szerver szerint most túl sok a kérés, várok két percet.', 'dim');
    return true;
  }

  /** Újra megnézi a profilt, és megvárja, amíg az új esély elkészül. Hamis, ha nem sikerült. */
  async function autoLook(t) {
    if (!auto.manual) await gameQuiet(AUTO_QUIET);
    if (!autoLive()) return false;
    const from = Date.now();
    const data = await sendGame('PlayerLookAt', t.p.n);
    await pause(Math.max(AUTO_PAUSE, auto.took * 3));
    if (autoLimited(data)) return false;
    auto.looks++;
    auto.skip.add(t.p.n); // ebben a menetben nem nézzük meg újra
    if ('error' in data || !Object.values(players).some((p) => p.n === t.p.n && p.t >= from)) {
      if (t.id) auto.skip.add(t.id);
      autoLog(`${t.p.n} profilját nem tudtam megnézni${data.error ? ` (${data.error})` : ''}, kihagyom.`, 'dim');
      return false;
    }
    targets();
    while (working) await pause(50);
    return true;
  }

  /** Profilokat néz meg, hogy legyen miből választani. Hamis, ha közben le kellett állni. */
  async function autoScout(max, enough) {
    let failed = 0;
    auto.looks = 0;
    if (auto.hof?.who !== meKey()) auto.hof = newHof();
    while (auto.looks < max && (autoChoices()[0]?.value ?? 0) < enough) {
      const listed = enough === Infinity ? autoUnseen(0) : autoUnseen();
      const next = listed.find((t) => t.p.l <= auto.hof.aim) ?? listed[0] ?? (await hofNext());
      if (!autoLive() || autoHalt()) return false;
      if (!next) break;
      const seen = await autoLook(next);
      if (!autoLive() || autoHalt()) return false;
      failed = seen ? 0 : failed + 1;
      if (failed === 3) {
        autoFail('három profilt sem sikerült megnézni egymás után. Töltsd újra a játékot.');
        return false;
      }
      // Tanulunk a találatból: erős volt, lejjebb keresünk; könnyű volt, feljebb.
      const found = seen && targets().find((t) => t.p.n === next.p.n);
      if (found && found.chance !== null) auto.hof.aim = Math.max(me.level * 0.7, Math.min(me.level + levelBand(), auto.hof.aim + (found.chance * 100 < ui.autoChance ? -1 : found.chance > 0.95 ? 1 : 0) * Math.max(1, levelBand() / 2)));
      scheduleRender();
    }
    return true;
  }

  async function autoRound() {
    const paid = autoWait() > 0;
    const ready = !paid && auto.prepared === auto.fights && autoChoices().length > 0; // a várakozás alatt már kerestünk
    if (!ready && !(await autoScout(paid ? AUTO_LOOKS_PAID : AUTO_LOOKS, AUTO_ENOUGH))) return;
    for (let i = 0; i < 3; i++) {
      const [t] = autoChoices();
      if (!t || (autoWait() > 0 && t.value < ui.autoMushNew)) break;
      if (Date.now() - t.p.t <= AUTO_FRESH) return autoAttack(t);
      await autoLook(t); // régi adat: frissítés után újraválasztunk
      if (!autoLive() || autoHalt()) return;
    }
    const more = paid && auto.looks > 0; // van még jelölt, hamar megnézzük a következőket
    auto.restUntil = Date.now() + (more ? AUTO_IDLE_PAID : autoWait() ? Math.min(autoWait(), AUTO_IDLE) : AUTO_IDLE);
    if (!auto.looks && !autoChoices().length) autoStop('nem találtam több célpontot. Vedd lejjebb a legkisebb esélyt az Album ablakban.');
    else if (more) scheduleRender();
    else if (paid) autoLog(`Gombáért most senki sem ad legalább ${ui.autoMushNew} új tárgyat.`, 'dim');
    else autoLog(`${auto.looks} játékost megnéztem, de egyik sem felelt meg. Keresek tovább.`, 'dim');
  }

  // ---------- Támadások naplója ----------
  const fightsKey = () => `${host}:harcok:${me.name}`;
  /** Korábbi támadások, a legújabb elöl: { t: idő, n: név, l: szint, c: esély, w: nyert, g: új tárgyak, k: mik, m: gomba }. */
  const albumFights = () => load(fightsKey(), []);
  /** „2 gyűrű, sisak” alakú felsorolás. */
  function kindsOf(positions) {
    const count = new Map();
    for (const pos of positions) count.set(typeByPos.get(pos), (count.get(typeByPos.get(pos)) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]).map(([name, n]) => (n > 1 ? `${n} ${name}` : name)).join(', ');
  }

  /** Egy támadás. Ha le kell várni az ingyeneset, 1 gombába kerül; az automata ezt csak a keretéből teheti meg. */
  async function autoAttack(t) {
    if (!auto.manual) await gameQuiet(AUTO_QUIET_FIGHT, 180000); // az ár csak ezután dől el: közben te is támadhattál
    if (!autoLive()) return;
    const paid = autoWait() > 0;
    if (paid && !auto.manual && !autoPays()) return; // közben kézzel támadtál
    if (paid && !(me.mush > 0)) return autoFail('nincs gombád, várd meg az ingyenes támadást.');
    const [mush, before] = [me.mush, new Set(owned)];
    // A küldés előtt számoljuk el, hogy hiba vagy újratöltés után se próbálkozzon rögtön újra.
    if (!paid) auto.nextAt = Date.now() + AUTO_GAP;
    else if (!auto.manual) auto.mush++;
    if (auto.on) autoSave(true);
    const data = await sendGame('PlayerArenaFight', `${t.p.n}/${paid ? 1 : 0}`);
    if (autoLimited(data)) return;
    if ('error' in data || !data.fightresult) return autoFail(`${t.p.n} megtámadására a játék ezt válaszolta: ${data.error || 'nem jött harceredmény'}.`);
    const won = num(data.fightresult.split('/')[0]) !== 0;
    const fresh = [...owned].filter((pos) => !before.has(pos));
    const spent = (mush ?? 0) - (me.mush ?? 0);
    if (paid && !spent) me.mush--; // ha a válaszban nem jött új gombaszám
    store(fightsKey(), [{ t: Date.now(), n: t.p.n, l: t.p.l, c: t.chance, w: won, g: fresh.length, k: kindsOf(fresh), m: paid ? 1 : 0 }, ...albumFights()].slice(0, AUTO_HISTORY));
    autoLog(`${won ? 'Győzelem' : 'Vereség'}: ${t.p.n} (${t.p.l}. szint, ${pct(t.chance)})${won ? `, +${fresh.length} új tárgy` : ''}${paid ? ', 1 gomba' : ''}.`, won ? 'good' : 'bad');
    if (!auto.on) return;
    auto.fights++;
    auto.wins += won ? 1 : 0;
    auto.items += fresh.length;
    auto.losses = won ? 0 : auto.losses + 1;
    autoSave(true);
    if (spent > (paid ? 1 : 0)) autoStop(`${spent} gombával kevesebb lett a támadás után, ${paid ? 'pedig egy támadás 1-be kerül' : 'pedig ez ingyenes volt'}.`, 'bad');
    else if (auto.losses >= AUTO_LOSSES) autoStop(`${AUTO_LOSSES} vereség egymás után. A számolt esély valószínűleg nem pontos.`, 'bad');
    else if (auto.fights >= ui.autoMax) autoStop(`megvolt a beállított ${ui.autoMax} támadás.`, 'good');
  }

  /** Egy kézzel indított művelet (támadás, profil megnézése, keresés); közben az automata vár. */
  async function albumManual(job) {
    if (auto.busy) return;
    auto.note = autoBlocker();
    if (!auto.note) {
      Object.assign(auto, { manual: true, busy: true, who: meKey(), looks: 0 });
      render();
      try {
        await job();
      } catch (e) {
        autoFail(`hiba történt (${e?.message ?? e}).`);
      }
      Object.assign(auto, { manual: false, busy: false });
    }
    render();
  }

  async function autoStep() {
    if (auto.pending && me && auto.checked && auto.checked !== meKey()) auto.pending = false; // indulás közben váltottál karaktert
    if (auto.pending && me) {
      const note = autoBlocker();
      if (!note) await autoStart(auto.resume);
      else if (note !== auto.note) {
        auto.note = note;
        scheduleRender();
      }
      return;
    }
    if (auto.busy) return;
    if (auto.on && (!me || meKey() !== auto.who)) autoStop('másik karakterre léptél.');
    if (!auto.on && me && auto.checked !== meKey()) {
      auto.checked = meKey();
      auto.nextAt = 0; // a várakozás karakterenként külön számít
      auto.restUntil = 0;
      auto.note = '';
      const saved = load(autoKey(), null);
      if (saved?.on) await autoStart(saved);
      return;
    }
    if (!auto.on || auto.restUntil > Date.now()) return;
    // Amíg az ingyenes támadásra várunk, egyszer előre megkeressük a következő célpontokat.
    const prepare = autoHalt();
    if (prepare && auto.prepared === auto.fights) return;
    auto.busy = true;
    try {
      if (prepare) {
        Object.assign(auto, { prepared: auto.fights, prep: true });
        await autoScout(AUTO_LOOKS, Infinity);
      } else await autoRound();
    } catch (e) {
      autoFail(`hiba történt (${e?.message ?? e}).`);
    } finally {
      auto.busy = false;
      auto.prep = false;
      scheduleRender();
    }
  }
  setInterval(autoStep, 5000);

  /** Bekapcsolás, vagy mentett állapotból folytatás. Ha valami még hiányzik, a kis ablak kiírja, mi az, és amint megvan, magától indul. */
  async function autoStart(resume = null) {
    if (auto.on) return;
    auto.note = autoBlocker();
    auto.pending = Boolean(auto.note);
    auto.resume = resume;
    auto.checked = meKey();
    if (auto.pending) {
      if (!resume) store(autoKey(), { on: true });
      console.info('[SF Album] automata vár:', auto.note);
      render();
      return;
    }
    const { fights = 0, wins = 0, items: got = 0, losses = 0, mush = 0, nextAt = 0 } = resume ?? {};
    Object.assign(auto, { on: true, busy: true, who: meKey(), nextAt: Math.max(auto.nextAt, nextAt), fights, wins, items: got, losses, mush, restUntil: 0, prepared: -1, looks: 0, hof: newHof() });
    auto.skip.clear();
    autoSave(true);
    autoLog(resume?.fights ? `Folytatom, eddig ${fights} támadás.` : 'Elindítva.', 'good');
    if (roster?.host !== host) {
      restoreRoster(); // ha van eltett lista, csak az újabbat töltjük le
      await downloadRoster(); // ha ehhez a szerverhez nincs lista, a Dicsőségcsarnokból keresünk
    }
    auto.busy = false;
    autoStep();
  }

  const autoStatus = () => {
    if (auto.pending) return 'Album: indulásra vár';
    const now = auto.waiting ? 'megvárom, amíg játszol' : auto.busy ? `keresek${auto.looks ? ` (${auto.looks})` : ''}` : auto.restUntil > Date.now() ? `pihen ${mins((auto.restUntil - Date.now()) / 1000)}` : autoWait() && !autoPays() ? mins(autoWait() / 1000) : 'mindjárt';
    return `Album ${auto.fights}/${ui.autoMax}${auto.items ? `, +${auto.items} tárgy` : ''}${auto.mush ? `, ${auto.mush} gomba` : ''}: ${now}`;
  };
  function autoHaltByUser() {
    auto.pending = false;
    autoStop('te állítottad le.', 'good');
    if (me) autoSave(false);
    auto.note = '';
    render();
  }
  function autoStopButton() {
    const button = el('button', { textContent: 'Leállítás' });
    button.addEventListener('click', autoHaltByUser);
    return button;
  }

  function autoStartButton() {
    const button = el('button', { className: 'start', textContent: 'Album gyűjtése magától' });
    button.addEventListener('click', () => autoStart());
    return button;
  }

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
      restoreRoster(); // a listából is ajánlunk célpontot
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
    ['Harcok', [['dungeon', 'Kazamaták'], ['team', 'Torony, árnyék, Forgószél'], ['pets', 'Állatok'], ['hell', 'Alvilág']]],
    ['Fejlesztés', [['upgrade', 'Leggyengébb tárgyad'], ['fort', 'Erőd']]],
    ['Ritkán kell', [['guide', 'Hol tartasz'], ['plan', 'Gombaterv'], ['setup', 'Csomagok'], ['vip', 'VIP'], ['cls', 'Kaszt új szerverre']]],
  ];

  // ---------- Album ablak ----------
  // Minden, ami az albumhoz kell: hány játékos van, kit támadsz következőnek, mi jött be eddig, és az automata beállításai.
  const ALBUM_CSS = `
    body { padding: 16px 20px 24px; }
    #figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
    .figure { background: #261b10; border: 1px solid #46341d; border-radius: 8px; padding: 10px 14px; min-width: 0; }
    .figure h2 { font-size: 12px; font-weight: 600; margin: 0; color: #c8a466; } .figure b { display: block; font-size: 26px; line-height: 1.2; font-variant-numeric: tabular-nums; }
    .figure small { color: #b7a585; font-size: 13px; } .figure progress { width: 100%; height: 6px; margin-top: 6px; accent-color: #8fe06a; }
    #control { background: #261b10; border: 1px solid #46341d; border-radius: 8px; padding: 12px 14px; margin: 8px 0; }
    #control .bar { align-items: center; gap: 8px 14px; } #control label { margin: 0; gap: 6px; } #control input { width: 64px; }
    #control .go { background: #3f6b2a; border-color: #8fe06a; font-weight: 600; padding: 5px 18px; } #control .stop { background: #7a2f1c; border-color: #ff8d7a; font-weight: 600; padding: 5px 18px; }
    #state { margin: 8px 0 0; min-height: 1.45em; }
    #columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(460px, 100%), 1fr)); gap: 8px 20px; align-items: start; }
    h3 { font-size: 14px; margin: 14px 0 4px; color: #c8a466; } td { white-space: nowrap; } td.name { max-width: 190px; overflow: hidden; text-overflow: ellipsis; } td button { padding: 1px 10px; font-size: 13px; }
    tr.next td { background: #2f3f22; } td.kinds { text-align: left; color: #b7a585; white-space: normal; font-size: 13px; } #history th:nth-child(4) { text-align: left; }
    #control .mush { margin-top: 10px; color: #c8b48f; } #roster { margin-top: 16px; } #roster .bar { align-items: center; }
  `;
  const QUEUE_SHOWN = 15;
  const HISTORY_SHOWN = 20;
  let albumWin = null; // { win, figures, go, state, queue, history, rosterBox, roster }

  function openAlbum() {
    const win = window.open('', 'sfAlbumAblak', 'popup,width=1180,height=860');
    if (!win) {
      window.alert('A böngésző letiltotta az Album ablakot. Engedélyezd a felugró ablakokat az sfgame.net oldalon.');
      return;
    }
    inDoc(win.document, () => buildAlbum(win));
    win.focus();
    render();
  }

  function buildAlbum(win) {
    const doc = win.document;
    doc.documentElement.lang = 'hu';
    doc.head.replaceChildren(doc.createElement('title'), el('style', { textContent: HELPER_CSS + ALBUM_CSS }));
    doc.title = 'SF album';
    const go = el('button');
    go.addEventListener('click', () => (auto.on || auto.pending ? autoHaltByUser() : autoStart()));
    const search = el('button', { textContent: 'Keresés támadás nélkül', title: `Megnéz ${AUTO_LOOKS} új játékost, hogy több célpont közül választhass` });
    search.addEventListener('click', () => albumManual(() => autoScout(AUTO_LOOKS, Infinity)));
    const amount = (key, max) => {
      const input = el('input', { type: 'number', min: 0, max, value: ui[key] });
      input.addEventListener('change', () => {
        ui[key] = Math.max(0, Math.min(max, Math.round(num(input.value))));
        input.value = ui[key];
        store('ui', ui);
        render();
      });
      return input;
    };
    const state = el('p', { id: 'state' });
    const control = el('div', { id: 'control' }, el('div', { className: 'bar' }, go, search,
      uiSelect('autoChance', [[50, 'Legalább 50% esély'], [60, 'Legalább 60% esély'], [70, 'Legalább 70% esély'], [80, 'Legalább 80% esély'], [90, 'Legalább 90% esély']]),
      uiSelect('autoNew', [[1, 'Legalább 1 új tárgy'], [2, 'Legalább 2 új tárgy'], [3, 'Legalább 3 új tárgy'], [5, 'Legalább 5 új tárgy']]),
      uiSelect('autoMax', [[1, '1 támadás'], [3, '3 támadás'], [5, '5 támadás'], [10, '10 támadás'], [20, '20 támadás'], [50, '50 támadás'], [100, '100 támadás']])),
    el('div', { className: 'bar mush' },
      el('label', { title: 'Ennyi gombát költhet az automata egy indítás alatt. 0: csak ingyen támad, kb. 10 percenként.' }, 'Gombakeret:', amount('autoMush', 9999)),
      el('label', { title: 'Gombát csak olyan támadásra ad, ahol legalább ennyi új tárgy várható.' }, 'csak ha legalább', amount('autoMushNew', 10), 'új tárgy várható')), state);
    const box = (id) => el('div', { id });
    const [figures, queue, history, rosterBox] = ['figures', 'queue', 'history', 'roster'].map(box);
    doc.body.replaceChildren(figures, control, el('div', { id: 'columns' }, queue, history), rosterBox);
    albumWin = { win, figures, go, state, queue, history, rosterBox, roster: null };
  }
  window.addEventListener('pagehide', () => {
    if (albumWin && !albumWin.win.closed) albumWin.figures.replaceChildren(el('b', { className: 'warn', textContent: 'A játék bezárult vagy újratöltött. Nyisd meg újra az „Album” gombbal.' }));
  });

  function renderAlbum() {
    if (!albumWin) return;
    if (albumWin.win.closed) {
      albumWin = null;
      return;
    }
    inDoc(albumWin.win.document, fillAlbum);
  }

  function fillAlbum() {
    const { figures, go, state, queue, history, rosterBox } = albumWin;
    const figure = (name, value, note, ...more) => el('div', { className: 'figure' }, el('h2', { textContent: name }), el('b', { textContent: value }), el('small', { textContent: note }), ...more);
    const n = (v) => v.toLocaleString('hu');
    if (!me?.book) {
      swap(figures, para(!me ? 'Várok a bejelentkezésre a játékban…' : me.level < 10 ? 'Az albumot a 10. szinten kapod meg.' : 'Nyisd meg az albumodat a játékban, hogy lássam, mi hiányzik.', 'warn'));
      return;
    }
    restoreRoster();
    const listed = roster?.host === host;
    const unseen = listed ? rosterTargets().filter((t) => t.p.listed) : [];
    const choices = autoChoices();
    const fights = albumFights();
    const today = fights.filter((f) => new Date(f.t).toDateString() === new Date().toDateString());
    const sum = (list, key) => list.reduce((total, f) => total + f[key], 0);
    const count = albumCount();
    const seenCount = Object.keys(players).length;
    const bar = el('progress', { max: ALBUM_TOTAL });
    bar.setAttribute('value', count); // tulajdonságként nem látszana a változás a swap() összevetésében
    swap(figures,
      figure('Albumod', `${n(count)} / ${n(ALBUM_TOTAL)}`, share(count / ALBUM_TOTAL), bar),
      figure('Játékos a listában', listed ? n(roster.players.size) : '–', listed ? `${n(rosterRank.rows.length)} játékoson van új tárgy a ${me.level + ui.listLevel}. szintig` : rosterBusy ? 'töltöm…' : 'nincs lista ehhez a szerverhez'),
      figure('Megnéztem', n(seenCount), `${choices.length} megverhető, és van rajta új tárgy`),
      figure('Ma bejött', `+${n(sum(today, 'g'))}`, `${today.filter((f) => f.w).length}/${today.length} győzelem, ${sum(today, 'm')} gomba`),
      figure('Gombád', me.mush === undefined ? '–' : n(me.mush), auto.on && ui.autoMush ? `ebből ${auto.mush}/${ui.autoMush} elköltve` : ui.autoMush ? `ebből ${ui.autoMush} mehet támadásra` : 'nem költ belőle'));

    const running = auto.on || auto.pending;
    [go.textContent, go.className] = running ? ['Leállítás', 'stop'] : ['Automata indítása', 'go'];
    const free = autoWait() ? `ingyen ${mins(autoWait() / 1000)} múlva` : 'most ingyen támadhatsz';
    const problem = auto.note || (running ? '' : autoBlocker());
    [state.textContent, state.className] = problem ? [problem, 'warn'] : running ? [`${autoStatus()}. Következő ingyenes: ${autoWait() ? mins(autoWait() / 1000) : 'most'}.`, 'good'] : [`Áll. Kézzel: ${free}.`, 'dim'];

    // A gombok akkor is a mostani adatokkal dolgoznak, ha a sor közben nem rajzolódott újra.
    const act = (text, title, job) => {
      const button = el('button', { textContent: text, title });
      if (auto.busy) button.setAttribute('disabled', '');
      button.addEventListener('click', () => albumManual(job));
      return el('td', {}, button);
    };
    const paid = autoWait() > 0;
    const rows = albumQueue(QUEUE_SHOWN);
    const attack = (id) => async () => {
      const find = () => autoChoices().find((x) => x.id === id);
      const t = find();
      if (t && Date.now() - t.p.t > AUTO_FRESH && !(await autoLook(t))) return;
      const now = find(); // friss adatokkal is megfelel-e még
      if (now) await autoAttack(now);
      else autoLog('Közben átöltözött, már nem jó célpont.', 'dim');
    };
    swap(queue, el('h3', { textContent: `Következő támadások${rows.length ? `: +${rows.reduce((total, t) => total + t.miss.length, 0)} új tárgy, ha mind sikerül` : ''}` }),
      rows.length ? tableOf(['Játékos', 'Szint', 'Új tárgy', 'Esély', 'Várható', ''], rows.map((t, i) => el('tr', { className: i ? '' : 'next', title: kindsOf(t.miss) }, nameCell(t.p.n), el('td', { textContent: t.p.l }),
        el('td', { className: 'new', textContent: `+${t.miss.length}` }), el('td', { className: tone(t.chance), textContent: pct(t.chance) }), el('td', { textContent: t.value.toFixed(1).replace('.', ',') }),
        act(paid ? '1 gomba' : 'Támadás', paid ? 'Az ingyenes támadásig még várni kell, most 1 gombába kerül' : 'Ingyenes', attack(t.id)))))
        : para('Még nincs megnézett, legyőzhető célpont. Az automata magától keres, vagy nyomd meg a „Keresés támadás nélkül” gombot.', 'dim'),
      ...(unseen.length ? [el('h3', { textContent: 'Megnézésre vár: esélyt csak utána tudok számolni' }), tableOf(['Játékos', 'Szint', 'Új tárgy', ''], unseen.slice(0, 5).map((t) => el('tr', { title: kindsOf(t.miss) }, nameCell(t.p.n),
        el('td', { textContent: t.p.l }), el('td', { className: 'new', textContent: `+${t.miss.length}` }), act('Megnézem', 'Lekéri a profilját', () => autoLook(t)))))] : []));

    const clock = (t) => new Date(t).toLocaleString('hu', new Date(t).toDateString() === new Date().toDateString() ? { hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    swap(history, el('h3', { textContent: 'Eddigi támadások' }), fights.length ? tableOf(['Mikor', 'Játékos', 'Bejött', 'Mi jött', 'Ár'], fights.slice(0, HISTORY_SHOWN).map((f) => el('tr', { title: `${f.l}. szint, ${pct(f.c)} esély volt` }, el('td', { textContent: clock(f.t) }), el('td', { className: 'name', textContent: f.n }),
      el('td', { className: f.w ? 'new' : 'bad', textContent: f.w ? `+${f.g}` : 'vereség' }), el('td', { className: 'kinds', textContent: f.k || '–' }), el('td', { className: 'dim', textContent: f.m ? '1 gomba' : 'ingyenes' }))))
      : para('Itt látod majd, melyik támadás mennyi új tárgyat hozott.', 'dim'));
    renderRoster(rosterBox);
  }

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
  let helper = null; // { win, top, parts, planFor }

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
    if (me && (ui.open || helper || albumWin)) scheduleRender();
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
    const { plan, dungeonList } = o;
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
