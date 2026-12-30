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
    if (me.level < PET_LEVEL) {
      put('pets', para(`Az állatok a ${PET_LEVEL}. szinttől jönnek. Addig nincs velük dolgod.`));
      return;
    }
    const plan = petPlan();
    if (!plan) {
      put('pets', para('Nyisd meg az állatokat a játékban, hogy lássam, melyik hányas szintű.'));
      return;
    }
    const nodes = [];
    if (!plan.open.length) nodes.push(para('Mind az öt élőhelyet végigvitted.', 'good'));
    else {
      if (plan.next) {
        const n = plan.next;
        nodes.push(para(petsWait() ? `Az élőhelyi harcokat tartogasd a ${PET_WAIT}–94. szintig, mert ott jóval több XP-t adnak. Addig gyűjts és etess.` : n.chance < 0.01 ? 'Most egyik élőhelyen sincs érdemi esélyed. Etess a lenti táblázat szerint.'
          : `${plan.ready ? 'Most ingyen harcolhatsz' : `Ingyen ${mins(wait(me.petAt))} múlva`}: ${n.name}, ${n.done + 1}. ellenfél. Küldd be ezt: ${petName(n, n.best)}, esély ${pct(n.chance)}.`, petsWait() || n.chance < 0.01 ? 'warn' : 'good'));
      }
      nodes.push(tableOf(['Élőhely', 'Következő ellenfél', 'Ezt küldd be', 'Esély', '50%-hoz etesd'], plan.rows.map((r) => el('tr', {},
        el('td', { textContent: `${r.name} (${r.count}/20 állat)` }),
        el('td', { textContent: r.done >= 20 ? 'kész' : `${r.done + 1}/20 (${PET_BOSS_LEVEL[r.done]}. szint)` }),
        el('td', { textContent: r.best ? `${r.best.pos + 1}. állat (${r.best.lvl}. szint)` : '–' }),
        el('td', { className: r.done >= 20 ? 'dim' : tone(r.chance), textContent: r.done >= 20 ? '–' : r.count ? pct(r.chance) : 'nincs állatod' }),
        el('td', { className: 'dim', textContent: r.done >= 20 ? '–' : r.feed ? feedText(r) : r.chance === null ? '…' : r.chance >= PET_GOAL ? 'nem kell' : 'etetéssel nem megy, új állat kell' })))));
    }
    nodes.push(items([
      `Óránként egy élőhelyi harc ingyenes${petsWait() ? '' : ', ezért kis esélynél is próbáld'}. Gombát ne költs rá.`,
      `Egy állat naponta ${feedsADay()} gyümölcsöt ehet. ${me.maxPet ? `Nálad most ${me.maxPet} a legmagasabb elérhető szint.` : 'A 100. szint fölé csak akkor mehetsz, ha minden élőhelyet feltártál.'}`,
      'Az alvilági Gladiátorkiképző az állataid kritikus sebzését is növeli, ezért itt is sokat számít.',
    ]), para('A sorszám az állat helye az élőhely listájában. Az esély szimulációból jön, a képlet közösségi mérés. A szabályok a hivatalos súgóból valók.', 'dim'));
    put('pets', ...nodes);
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
    if (!uw) {
      put('hell', para(me.level < 125 ? 'Az alvilág később nyílik: végig kell vinned az első kilenc kazamatát (ezután jön a torony), és 10. szintű drágakőbánya kell hozzá.' : 'Nyisd meg az alvilágot a játékban, hogy lássam az egységeidet.'));
      return;
    }
    if (!uw.built) {
      put('hell', para('Még nincs alvilágod. Az első kilenc kazamata után, 10. szintű drágakőbányával a bányában találhatod meg a Sötétség szívét. Húzd a karakteredre, és megnyílik.'));
      return;
    }
    const left = Math.max(0, LURES - uw.lured);
    const plan = lurePlan(uw);
    const nodes = [para(left ? `Ma még ${left} hőst csalhatsz be. A legtöbb lelket legalább ${uw.lureLevel || '?'}. szintű hősért kapod.` : 'Ma már becsaltad mind az öt hőst. Éjfél után újra lehet.', left ? 'good' : '')];
    const shown = plan.seen.slice(0, 10);
    if (shown.length) {
      nodes.push(tableOf(['Csald be', 'Szint', 'Tárgy', 'Esély', 'Lélek', 'Megéri?'], shown.map((t) => el('tr', {}, nameCell(t.p.n), el('td', { textContent: t.p.l }), el('td', { textContent: t.p.i.length }),
        el('td', { className: tone(t.chance), textContent: pct(t.chance) }), el('td', { textContent: `kb. ${t.souls.toLocaleString('hu')}` }),
        el('td', { className: t.chance >= LURE_SAFE ? 'good' : 'dim', textContent: t.chance >= LURE_SAFE ? 'igen' : t.chance >= 0.5 ? 'kockázatos' : 'ne' })))));
    }
    if (!plan.safe.length) nodes.push(para('Akiket eddig megnéztél, azok közt nincs biztos célpont. Nyiss meg a Dicsőségcsarnokban magas szintű, de alig felszerelt játékosokat.', 'warn'));
    if (plan.look.length) {
      nodes.push(para(`Ezeket nézd meg a listából: legfeljebb ${NAKED_ITEMS} tárgy van rajtuk, ezért valószínűleg gyengék. A profiljuk megnyitása után számolok esélyt.`),
        tableOf(['Név', 'Szint', 'Tárgy', 'Lélek'], plan.look.map((t) => el('tr', {}, nameCell(t.p.n), el('td', { textContent: t.p.l }), el('td', { textContent: t.p.e }), el('td', { textContent: `kb. ${t.souls.toLocaleString('hu')}` })))));
    } else if (roster?.host !== host) nodes.push(para('Ha fent letöltöd a szerverlistát, abból is ajánlok célpontokat.', 'dim'));
    nodes.push(para(`Csak ${Math.round(LURE_SAFE * 100)}% fölött csalj: győzelemnél 1-gyel nő a jutalomszinted, vereségnél 5-tel csökken, és lelket sem kapsz.`));

    const builds = hellBuilds(uw);
    const keeper = me.hellUnits?.slice(6, 9);
    const rows = builds.map((b) => [b.name, `${b.from} → ${b.from + 1}`, b.price]);
    if (uw.levels[9] && keeper?.length === 3 && keeper[2] > 0) rows.push(['Őrző erősítése', `${uw.units[2].lvl}. szint`, { gold: Math.floor(keeper[1] / 100), souls: keeper[2] }]);
    if (uw.building >= 0) nodes.push(para(`Épül: ${HELL[uw.building] ?? 'épület'}${wait(uw.buildEnd) ? `, még ${mins(wait(uw.buildEnd))}` : ', elkészült, kattints rá'}.`, 'good'));
    nodes.push(para(`Lelkeid: ${uw.souls.toLocaleString('hu')}${uw.limit ? ` / ${uw.limit.toLocaleString('hu')}` : ''}.`));
    if (rows.length) {
      nodes.push(tableOf(['Fejleszd ebben a sorrendben', 'Szint', 'Ár', 'Állapot'], rows.map(([name, lvl, price]) => {
        const [text, cls] = priceState(uw, price);
        return el('tr', {}, el('td', { textContent: name }), el('td', { textContent: lvl }), el('td', { textContent: priceText(price) }), el('td', { className: cls, textContent: text }));
      })));
    }
    nodes.push(para('Az őrző a legerősebb egységed: ha nincs biztos célpontod, őt erősítsd. Az esély szimulációból jön, a lélek mennyisége közösségi mérés. A csalás szabályai a number13.de útmutatójából (2019), az építési sorrend a Zsiszkordról való.', 'dim'));
    put('hell', ...nodes);
  }

  /** Az állatok és az alvilág teendői a „Most ezt csináld” listába. */
  function extraTodo(add) {
    if (me.level >= PET_LEVEL) {
      const plan = petPlan();
      if (!plan) add('tip', 'Nyisd meg egyszer az állatokat, hogy ki tudjam számolni az élőhelyi harcok esélyét.');
      else {
        const n = plan.next;
        if (petsWait()) add('tip', `Az állatok élőhelyi harcait tartogasd a ${PET_WAIT}–94. szintig.`);
        else if (n && n.chance >= 0.01) add(plan.ready ? 'now' : 'soon', `Állatok kazamatája${plan.ready ? '' : ` ${mins(wait(me.petAt))} múlva ingyen`}: ${n.name}, ${n.done + 1}. ellenfél. Küldd be: ${petName(n, n.best)}, esély ${pct(n.chance)}.`);
        const feed = plan.open.filter((r) => r.feed && r.fruits > 0 && r.feed.fed < feedsADay()).sort((a, b) => (a.feed.need - a.feed.lvl) - (b.feed.need - b.feed.lvl))[0];
        if (feed) add('now', `Etetés: ${feed.name}, ${feedText(feed)}. Ezzel 50%-os lesz a következő ellenfél.`);
        if (plan.pvp.length && plan.pvpReady && sameDay(me.petsSeen)) add('now', `Állatharc játékosok ellen: ma még ${plan.pvp.length} elemmel nem harcoltál (${plan.pvp.map((r) => r.name.toLowerCase()).join(', ')}). Győzelemért gyümölcs jár, vereségnél nem vesztesz semmit.`);
      }
    }
    const uw = underworld();
    if (uw?.built && uw.lured < LURES) {
      const left = LURES - uw.lured;
      const { safe, look } = lurePlan(uw);
      if (safe.length) add('now', `Alvilág: ma még ${left} csalás. Csald be: ${safe.slice(0, left).map((t) => `${t.p.n} (${t.p.l}. szint, ${pct(t.chance)})`).join(', ')}.`);
      else add('now', `Alvilág: ma még ${left} csalás, de nincs biztos célpontod. ${look.length ? `Nézd meg a Dicsőségcsarnokban: ${look.slice(0, 3).map((t) => t.p.n).join(', ')}.` : `Keress ${uw.lureLevel || me.level}. szint körüli, alig felszerelt játékost.`}`);
    } else if (!uw && me.level >= 200) add('tip', 'Nyisd meg egyszer az alvilágot, hogy megmondjam, kit érdemes becsalni.');
    if (uw?.built && uw.building < 0) {
      const b = hellBuilds(uw)[0];
      if (b?.price && priceState(uw, b.price)[1] === 'good') add('now', `Alvilág: fejleszd ezt: ${b.name} ${b.from + 1}. szint, megvan rá a lelked és az aranyad.`);
    }
  }
