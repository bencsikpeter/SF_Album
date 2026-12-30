  // ---------- Esélyek ----------
  // A számolás apró adagokban fut, hogy a játék ne akadjon.
  const chances = new Map(); // kulcs -> { sig, v }
  let queue = [];
  let working = false;
  function chanceOf(key, enemy, stamp) {
    return myFighter && enemy ? later(key, `${mySig}|${stamp}`, () => winChance(myFighter, enemy)) : null;
  }
  /** Egy számítás eredménye; ha még nincs meg, a háttérben készül el, és addig a régi (vagy null) jön vissza. */
  function later(key, sig, run) {
    const known = chances.get(key);
    if (known?.sig === sig) return known.v;
    const waiting = queue.find((q) => q.key === key);
    if (waiting) Object.assign(waiting, { sig, run });
    else queue.push({ key, sig, run });
    if (!working) {
      working = true;
      setTimeout(work, 0);
    }
    return known?.v ?? null;
  }
  function work() {
    const until = performance.now() + 8;
    while (queue.length && performance.now() < until) {
      const { key, sig, run } = queue.shift();
      try {
        chances.set(key, { sig, v: run() });
      } catch (e) {
        console.warn('[SF Album] nem sikerült kiszámolni:', key, e);
        chances.set(key, { sig, v: null });
      }
    }
    if (queue.length) {
      setTimeout(work, 15);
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
  function todo(targetList, dungeonList, plan) {
    const out = []; // [sürgősség: 'now' | 'soon' | 'tip', szöveg]
    const add = (kind, text) => out.push([kind, text]);
    const lvl = me.level;
    const spend = spending(dungeonList, plan);
    const vipActive = spend.vip;
    eventTodo(add, spend);
    // Szerverkezdés: a 10. szinten előbb az album, utána a küldetések.
    const pausing = (lvl === 10 || lvl === 11) && albumCount() < ALBUM_GOAL;
    const late = new Date(serverNow() * 1000).getHours() >= 22;
    const hold = pausing && !late;

    if (pausing) {
      add('now', late
        ? `Album: ${albumCount()}/${ALBUM_GOAL} tárgy. Közeleg az éjfél, ezért most költsd el a kalandvágyat, mert ami marad, elveszik.`
        : `ÁLLJ MEG a küldetésekkel, és töltsd az albumot: ${albumCount()}/${ALBUM_GOAL} tárgy (kb. 25%). A küldetések utána több XP-t adnak. Este 10 körül akkor is kezdd el őket, ha nem lett meg a cél.`);
    }

    if (me.mount && (!me.mount.kind || (me.mount.end && me.mount.end < serverNow()))) {
      add('now', plan.starter === 'plan' && lvl <= 20
        ? 'Nincs hátasod. A Starter Packban 4 hét legjobb hátas van: expedíció előtt vedd meg, mert megduplázza a jutalmat.'
        : vipActive ? 'Nincs hátasod. A VIP alatt két ingyenes jár: vedd ki a legjobbat, mielőtt expedícióra mész.'
          : `Nincs hátasod. A legjobb ${MOUNT_COST} gomba 14 napra, és duplázza az expedíciós jutalmat. ${(me.mush ?? 0) >= MOUNT_COST ? 'Neked most ez az első, amire gomba menjen.' : `Most ${me.mush ?? 0} gombád van, erre gyűjts.`}`);
    } else if (me.mount?.end && wait(me.mount.end) < 86400) {
      add('soon', `A hátasod ${mins(wait(me.mount.end))} múlva lejár, hosszabbítsd meg.`);
    }

    if (me.arenaXp !== undefined) {
      const left = 10 - me.arenaXp;
      const ready = wait(me.arenaAt) === 0;
      const best = targetList.find((t) => t.chance >= 0.5);
      if (left > 0 && lvl >= 10 && !hold) {
        add(ready ? 'now' : 'soon', `Aréna: ma még ${left} győzelem ad XP-t. ${ready ? 'Most támadhatsz.' : `Ingyen ${mins(wait(me.arenaAt))} múlva.`} XP csak az aréna három ellenfeléért jár.`);
      } else if (best && me.book) {
        add(ready ? 'now' : 'soon', `Album: támadd meg ${best.p.n} játékost (${pct(best.chance)}, ${best.miss.length} új tárgy). ${ready ? 'Most ingyen megy.' : `Ingyen ${mins(wait(me.arenaAt))} múlva.`}`);
      }
      if (!ready && best && me.book && best.value >= (hold ? 3 : spend.need) && me.mush > MOUNT_COST) {
        add('tip', `Album gombáért: ${best.p.n} ellen kb. ${best.value.toFixed(1)} új tárgy várható 1 gombáért, ez most többet ér egy sörnél.`);
      }
    }
    if (lvl >= 10 && !me.book) add('now', 'A 10. szinten megkaptad az albumot. Nyisd meg egyszer, hogy lássam, mi van már benne.');
    if (lvl < 10) add('tip', 'Most csak a 10. szintig menj, rövid expedíciókkal. 8 arénaharc az elején megéri. A 10. szinten megállsz, és az albumot töltöd.');

    const d = dungeonList.find((x) => x.chance !== null);
    if (d && !hold) {
      const ready = wait(me.dungeonAt) === 0;
      const where = `${d.name} ${d.floor}. szint, ${d.boss[0]} (${pct(d.chance)})`;
      if (dungeonStop()) add('tip', `Kazamatastop: hosszú távon jobb, ha a ${STOP.to}. szintig félreteszed a kazamatákat. Az indoka az „Események” részben van.`);
      else if (d.chance < 0.01) add('tip', `Kazamata: most mindegyik túl erős. A legközelebbi: ${where}. Előbb szint, felszerelés és statok.`);
      else if (ready) add('now', `Kazamata: ${where}. ${d.chance >= 0.5 ? 'Az óránkénti ingyenes próbával vidd előre.' : 'Óránként egy próba ingyenes, úgyhogy kis esélynél is próbáld meg.'}`);
      else add('soon', `Kazamata ${mins(wait(me.dungeonAt))} múlva ingyen: ${where}.`);
    }
    teamTodo(add, d);

    const roads = expRunning() ? freshAdvice() : null;
    if (roads) add('now', `Expedíció: ${roads[0].pos}. lehetőség (${thingName(roads[0].id)}).`);
    const offer = rankOffers()[0];
    if (hold) {
      // a szünet alatt nem küldjük a fogadóba
    } else if (me.thirst > 0 && !roads) {
      add('now', `Fogadó: ${me.thirst} kalandvágyad maradt. ${lvl >= 490 ? 'Menj expedícióra, és aranyra játssz: kevés találkozásos feladat, kulcsok, két láda.' : 'Menj expedícióra, és célozz 40 hősiességre.'}${offer && !expRunning() ? ` Ezt indítsd: ${offer.pos}. ${targetName(offer.target)}.` : ''} Közben arénázhatsz és kazamatázhatsz is.`);
    } else if (me.beerMax && me.beers < me.beerMax) {
      const left = me.beerMax - me.beers;
      if (vipActive) add('now', `Igyál sört: a VIP miatt ingyen van, ma még ${left} db (+${left * 20} kalandvágy).`);
      else if (spend.beers > 0) add('now', `Ma még ${spend.beers} sört érdemes innod. 1 sör = a mostani szinted ${share(spend.beer)} része, és így a gombád 28 napig kitart.`);
      else add('tip', `Ma már ne vegyél sört: ${me.mush ?? 0} gombából napi ${spend.sustainable} fér bele. Éjfélkor újra lesz 100 kalandvágyad.`);
    } else if (me.beerMax) {
      add('tip', 'Kalandvágy és sör is elfogyott. Lefekvés előtt állj be a városőrségbe (max. 10 óra) aranyért.');
    }

    if (plan.starter === 'plan') {
      if (lvl > 20) add('tip', 'A Starter Pack csak a 20. szintig vehető meg, erről már lecsúsztál. Állítsd át a tervben.');
      else if (lvl >= 17) add('now', 'A Starter Pack csak a 20. szintig (azzal bezárólag) vehető meg. Ne csússz le róla!');
    }
    if (plan.fortress === 'plan') {
      if (lvl > 100) add('tip', 'A Fortress Pack csak a 100. szintig vehető meg. Állítsd át a tervben.');
      else if (lvl >= 90) add('now', 'A Fortress Pack csak a 100. szintig vehető meg. Most vedd meg!');
      else if (lvl >= 25) add('now', `${me.fort?.[0] ? 'Áll az erődöd: v' : 'Építsd meg az erőd 1. szintjét, aztán v'}edd meg a Fortress Packot. A nyersanyag és az ingyen szint most viszi előre a legjobban a karaktert.`);
    }
    const gear = gearAdvice().find((r) => verdict(r)[1] === 'good');
    if (gear) add('now', `Tárgycsere: ${SLOT_NAMES[gear.slot].toLowerCase()} (${gear.where.toLowerCase()}${gear.gold ? `, ${gear.gold} arany` : ''}), kb. +${Math.round(gear.gain * 100)}% harci erő.`);
    const money = goldPlan(dungeonList);
    const buys = money?.rows.filter((r) => r.points > 0).map((r) => `+${r.points} ${r.name.toLowerCase()}`);
    if (buys?.length && money.gain >= 0.005) add('now', `Arany: ${buys.join(', ')}. Ez kb. +${share(money.gain)} harci erő${money.item ? ' az ajánlott bolti tárggyal együtt' : ''}.`);
    const fort = lvl >= 25 ? fortressAdvice() : null;
    if (fort?.busy) add(fort.busy.left ? 'tip' : 'now', `Erőd: ${fort.busy.name} ${fort.busy.left ? `${mins(fort.busy.left)} múlva kész. Ne siettesd gombával.` : 'elkészült, kattints rá.'}`);
    else if (fort?.next[0]) add(fort.next[0].lack.length ? 'soon' : 'now', `Erőd: ${fort.next[0].name} ${fort.next[0].from + 1}. szint${fort.next[0].lack.length ? `, még hiányzik ${fort.next[0].lack.join(', ')}` : ', van rá nyersanyagod'}.`);
    extraTodo(add);
    const order = { now: 0, soon: 1, tip: 2 };
    return out.sort((a, b) => order[a[0]] - order[b[0]]);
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

