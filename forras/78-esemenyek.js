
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
