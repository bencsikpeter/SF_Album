# SF Album segítő

Két részből áll: egy panel a játékban (kin hány hiányzó tárgy van, és mekkora eséllyel vered meg), és egy
külön **Segéd ablak** a második monitorra (teendők, kazamataesélyek, gombaterv, VIP- és kasztajánlás).

## Telepítés

**Kipróbálás (Firefox bezárásáig marad):** `about:debugging#/runtime/this-firefox` →
„Ideiglenes kiegészítő betöltése” → `kiegeszito/manifest.json`.

**Végleges:** telepítsd a Tampermonkey kiegészítőt, hozz létre benne egy új szkriptet, és illeszd be a
`kiegeszito/sf-album.user.js` teljes tartalmát. Egyszerre csak az egyik módot használd.

**Frissítés régebbi változatról:** az `about:debugging` oldalon „Újratöltés”, illetve Tampermonkeyban a régi
szkript teljes tartalmának cseréje. Utána töltsd újra a játékot. Az összegyűjtött adatok megmaradnak.

## Használat

1. Lépj be a játékba a https://sfgame.net oldalon.
2. Nyisd meg az albumodat egyszer, és időnként újra, hogy a boltból/küldetésből szerzett tárgyak is frissüljenek.
3. Lapozd a játékosok profiljait; a lista magától épül. A korábbi változattal gyűjtött játékosoknál az esély
   helyén „?” áll, amíg újra meg nem nézed őket.
4. Kattints a panelen a **Segéd ablak** gombra, és húzd át a második monitorra. Ha a Firefox letiltja,
   engedélyezd a felugró ablakokat ezen az oldalon. Az ablak addig él, amíg a játék lapja nyitva van.
5. A „Mit veszel meg?” résznél állítsd be a csomagokat. Vásárláskor állítsd át „Már megvettem”-re.

- **Új:** ennyi hiányzó tárgy van rajta. **Esély:** 400 szimulált harc győzelmi aránya.
- **Kora:** mikor nézted meg; azóta átöltözhetett. **✗:** legutóbb kikaptál tőle.
- Névre kattintva a név a vágólapra kerül; a Dicsőségcsarnok keresőjébe illesztheted. **Hely:** ranglistás helyezés a megnézéskor.
- „?” az esélynél: a profilt nyisd meg újra, vagy töltsd újra a játékot.

**Szerverlista:** a Segéd ablakban a **Lista letöltése** gomb megnézi, van-e a szerveredhez kész játékoslista
(hof-cache.marenga.dev), és ha van, letölti. Kiírja, kin van a legtöbb neked hiányzó tárgy. Az esélyhez nyisd meg az
illető profilját. Új szerverhez eleinte nincs lista. Tampermonkeyval a listát kézzel kell letölteni és kiválasztani.

**Személyes tippek:** a „Mire költsd a gombádat?” és a „Mire költsd az aranyadat?” rész a gombádból, aranyadból,
szintedből, albumodból, klánbónuszodból és statjaidból számol. A klánbónuszhoz nyisd meg egyszer a klánodat.

**Tárgycsere:** nyisd meg mindkét boltot (és a karakterlapod) a játékban, utána a Segéd ablak kiírja, melyik tárgyad
maradt le a bolti maximális minőségtől és mennyit érne a cseréje, majd összeveti a kínálatot a hordott tárgyaiddal. **Erőd:** nyisd meg az erődöt, és kiírja a következő négy építést.

**Állatok és alvilág:** nyisd meg egyszer mindkettőt a játékban. Az állatoknál kiírja, melyik élőhelyen melyik állatoddal
van a legjobb esélyed, mikor ingyenes a harc, és kit hányas szintig etess. Az alvilágnál a megnézett játékosokra
kiszámolja, legyőzik-e őket az egységeid, és a letöltött szerverlistából alig felszerelt jelölteket ajánl.

**Események:** kiírja a futó eseményeket, a hatásukat és a teendődet, és hogy mit érdemes most megütni vagy későbbre
hagyni. A hatások a hivatalos súgóból valók (playa-games.helpshift.com). A következő eseményt nem látja előre.

## Jó tudni

- A szkript nem küld kérést a játékszervernek, nem lapoz és nem támad; az adatok a böngésződben maradnak.
  Kívülre egyetlen kérés megy, a te kattintásodra: a lista letöltése, amiből a listát adó oldal a szerver nevét látja.
- A játék szabályzata tiltja a szkripteket, különösen az automatizálást. Ez csak olvas, de a kockázat nem nulla.
- Az esély becslés. A homokvihar nincs benne.

## Fejlesztés

A `forras/` darabjaiból a `node epit.mjs` állítja elő a `kiegeszito/sf-album.user.js` fájlt.
A 25. szintig tartó útmutató alapja: https://github.com/learningsf/sfbook
A torony, az árnyékvilág és a Forgószél ellenfelei és harcszabályai az SFTools és az sf-api tábláiból valók.
Az expedíciós értékek a hivatalos súgóból, a rangsor és a kezdési sorrend a Zsiszkordról való. A tisztások esélye saját szimuláció.
A kazamatastop, az állatharcok halasztása, az alvilági építési sorrend és a szintenként elérhető album forrása: Zsiszkord (Zsombey Discord-szervere).
Az album-, tárgy- és kazamataadatok forrása: https://github.com/the-marenga/sf-api (MIT).
Az XP-, arany- és statárképletek, valamint a magyar szörny- és kazamatanevek forrása: https://github.com/HafisCZ/sf-tools
