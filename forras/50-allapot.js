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

  const ui = Object.assign({ x: 12, y: 12, open: true, chance: 0, level: 0, listLevel: 0, autoChance: 80, autoNew: 1, autoMax: 10, album: false, cards: {} }, load('ui', {}));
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

