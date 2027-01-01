# SF Album segítő

Átlátszó **kis ablak** a játék bal felső sarkában a legfontosabb teendőkkel, és egy külön **Részletek ablak** kártyákkal
(kazamataesélyek, gomba, arany, tárgyak, album). Asztali programként és böngészős kiegészítőként is használható.

## Telepítés

**Asztali program (Windows, Node.js 22.12 vagy újabb kell hozzá):**

```
cd asztali
npm install
npm start
```

Az első indításkor parancsikon készül az asztalra. Egyfájlos exe: `npm run exe`, az eredmény az `asztali/kesz` mappában lesz.
F2: Részletek, F4: Album, F3: kis ablak ki/be, F5: újratöltés, F11: teljes képernyő. A böngészőben gyűjtött adatokat nem látja.

A böngészős változat:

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
4. A kis ablak legfeljebb öt teendőt mutat; egy sorra kattintva látszik az indok. A **Részletek** gomb nyitja a kártyákat.
   Ha a Firefox letiltja, engedélyezd a felugró ablakokat ezen az oldalon.
5. A „Csomagok” kártyán állítsd be a csomagokat. Vásárláskor állítsd át „Már megvettem”-re.

- **Új:** ennyi hiányzó tárgy van rajta. **Esély:** 400 szimulált harc győzelmi aránya.
- **Kora:** mikor nézted meg; azóta átöltözhetett. **✗:** legutóbb kikaptál tőle.
- Névre kattintva a név a vágólapra kerül; a Dicsőségcsarnok keresőjébe illesztheted. **Hely:** ranglistás helyezés a megnézéskor.
- „?” az esélynél: a profilt nyisd meg újra, vagy töltsd újra a játékot.

**Album ablak (F4, vagy az „Album” gomb):** kiírja, hány játékos van a listában, hányon van neked új tárgy, kiket támadsz
következőnek és mennyi új tárgy jön tőlük, és mit hoztak az eddigi támadások. Innen kézzel is támadhatsz: amíg az ingyenes
támadásra várni kell, a gomb „1 gomba” feliratú.

**Automata albumtámadás:** a kis ablak „Album gyűjtése magától” gombja vagy az Album ablak (a 10. szinttől) magától keres
ellenfelet a szerverlistából vagy a Dicsőségcsarnokból, és mindig azt támadja, akitől a legtöbb új tárgy várható: ingyen kb.
10 percenként. Gombát csak a beállított keretig költ (alapból 0). Karakterenként megjegyzi, hogy be van-e kapcsolva. Alapból
ki van kapcsolva. Leáll a beállított számú támadás után, 3 egymás utáni vereségnél és hibánál.

**Szerverlista:** az Album ablakban a **Lista frissítése** gomb megnézi, van-e a szerveredhez kész játékoslista
(hof-cache.marenga.dev), és ha van, letölti. Kiírja, kin van a legtöbb neked hiányzó tárgy. Az esélyhez nyisd meg az
illető profilját. Új szerverhez eleinte nincs lista. Tampermonkeyval a listát kézzel kell letölteni és kiválasztani.

**Személyes tippek:** a „Gomba” és az „Arany” kártya a gombádból, aranyadból,
szintedből, albumodból, klánbónuszodból és statjaidból számol. A klánbónuszhoz nyisd meg egyszer a klánodat.

**Tárgycsere:** nyisd meg mindkét boltot (és a karakterlapod) a játékban, utána a Részletek ablak kiírja, melyik tárgyad
maradt le a bolti maximális minőségtől és mennyit érne a cseréje, majd összeveti a kínálatot a hordott tárgyaiddal. **Erőd:** nyisd meg az erődöt, és kiírja a következő négy építést.

**Állatok és alvilág:** nyisd meg egyszer mindkettőt a játékban. Az állatoknál kiírja, melyik élőhelyen melyik állatoddal
van a legjobb esélyed, mikor ingyenes a harc, és kit hányas szintig etess. Az alvilágnál a megnézett játékosokra
kiszámolja, legyőzik-e őket az egységeid, és a letöltött szerverlistából alig felszerelt jelölteket ajánl.

**Események:** kiírja a futó eseményeket, a hatásukat és a teendődet, és hogy mit érdemes most megütni vagy későbbre
hagyni. A hatások a hivatalos súgóból valók (playa-games.helpshift.com). A következő eseményt nem látja előre.

## Jó tudni

- Alapból csak olvas, és az adatok a böngésződben vagy a programban maradnak. **Kivétel az automata albumtámadás:** ha
  bekapcsolod, ranglistát és profilokat kér le, és támad a játékszerveren.
- A játékszerveren kívülre egyetlen kérés megy: a játékoslista letöltése, amiből a listát adó oldal a szerver nevét látja.
- A játék szabályzata tiltja a szkripteket, különösen az automatizálást. Az automata támadásért kitiltás járhat.
- Az esély becslés. A homokvihar nincs benne.

## Fejlesztés

A `forras/` darabjaiból a `node epit.mjs` állítja elő a `kiegeszito/sf-album.user.js` fájlt. Az asztali program indításkor
magától újraépít, a hibakereséshez az `asztali/naplo.txt` fájlba naplóz.
Az automata támadás mintája: https://github.com/the-marenga/sf-scrapbook-helper (MIT).
A 25. szintig tartó útmutató alapja: https://github.com/learningsf/sfbook
A torony, az árnyékvilág és a Forgószél ellenfelei és harcszabályai az SFTools és az sf-api tábláiból valók.
Az expedíciós értékek a hivatalos súgóból, a rangsor és a kezdési sorrend a Zsiszkordról való. A tisztások esélye saját szimuláció.
A kazamatastop, az állatharcok halasztása, az alvilági építési sorrend és a szintenként elérhető album forrása: Zsiszkord (Zsombey Discord-szervere).
Az album-, tárgy- és kazamataadatok forrása: https://github.com/the-marenga/sf-api (MIT).
Az XP-, arany- és statárképletek, valamint a magyar szörny- és kazamatanevek forrása: https://github.com/HafisCZ/sf-tools
