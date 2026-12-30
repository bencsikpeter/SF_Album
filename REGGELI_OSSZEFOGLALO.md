# Hol tartunk? (2.11.0-s verzió)

## Kész
- **Panel a játékban:** hiányzó tárgyak száma, győzelmi esély, helyezés, az aréna három ellenfele. Névre kattintva másol.
- **Segéd ablak:** mit csinálj most, kazamataesélyek, gombaterv, VIP- és kasztajánlás, szintenkénti útmutató.
- **Új – Melyik tárgyat cseréld?** A két bolt és a hátizsák tárgyait a mostaniakhoz méri, és kiírja: vedd meg / ráér / gombáért ne.
- **Új – Személyes gomba- és aranyterv:** a készletedből, szintedből, albumodból és statjaidból számol, fix tippek helyett.
- **Új – Melyik tárgyad maradt le?** Helyenként a mostani és a bolti maximális minőség, és hogy kb. mennyit érne a csere.
- **Új – Tárgyminőség:** a csillagos szám lényegében a tárgy szintje. Neked a „Harci erő” oszlop a fontos, nem a minőség.
- **Új – Erőd: mit építs?** A következő négy építés sorrendben, árral. A 25. szinttől él.
- **Új – Állatok kazamatája:** melyik élőhelyen melyik állatot küldd be, mekkora eséllyel, mikor ingyenes, és kit etess, hány gyümölccsel.
- **Új – Alvilág:** kit csalj be ma, mekkora eséllyel és hány lélekért, és mit fejlessz.
- **Új – Események:** mi fut most, mit csinálj közben, és mit üss most / mit tartogass későbbre.
- **Új – Torony, árnyékvilág, Forgószél:** esélyek a három társsal együtt, melyik harc ér a legtöbb XP-t, melyik társat erősítsd, és melyik tárgyat add oda neki.
- **Új – Expedíció és kezdési sorrend:** melyik expedíciót indítsd, tisztásonként melyiket válaszd, és kipipálható lépések a szerverkezdéshez.
- **Új – Zsombey útmutatói:** kazamatastop (370–475. szint), állatharcok a 92–94. szintig tartogatva, erőd- és alvilágsorrend, elérhető album szintenként.
- **Új – Szerverlista:** a „Lista letöltése” gomb kész játékoslistából keresi ki, kin van a legtöbb hiányzó tárgy. Lapozni nem kell.

## Reggel ezt csináld (kb. 5 perc)
1. `about:debugging#/runtime/this-firefox` → SF Album: Eltávolítás, majd töltsd be újra: `kiegeszito/manifest.json`.
   (A 2.4.0-hoz új engedély kell, ezért nem elég az Újratöltés. Tampermonkeynál cseréld le a teljes szkriptet.)
2. Töltsd újra a játékot, és lépj be a mostani karaktereddel.
3. Nyisd meg: karakterlap, fegyverbolt, varázsbolt, erőd, album, klán, állatok, alvilág. Aztán: Segéd ablak.
4. Nézd meg, hogy a tárgyak, árak és erődszintek egyeznek-e a játékkal. Ha valami nem, írd meg, mit látsz.

## Amit még nem tudunk
- A tárgy-, erőd-, állat- és alvilágrészt csak szimulált adatokkal teszteltem, élesben még nem.
- Nem tudom, hogy a Dicsőségcsarnok keresője elfogadja-e a Ctrl+V-t.
- Az automata teszt ritka elakadása a teszteszköz hibája: kiegészítő nélkül is előjön, hálózati elfogás nélkül 10-ből 0-szor.
- Az erődsorrend 2019–2021-es közösségi útmutatókból van; a gombás határok az én ökölszabályaim.
- Az új szerver a játék szerverlistája szerint: s33.sfgame.eu, 2027. január 1. 15:00, valószínűleg UTC (magyar idő szerint 16:00).
  Ehhez még nincs kész játékoslista, és nem tudni, mikor lesz.

## A szerverindulásig
- Éles próba a mostani karakteren, és a hibák javítása.
- Kaszt: Berserker az ajánlás. VIP: kis kerethez Mushroom Picker.
- Az új szerveren: 10. szintig küldetés, ott állj meg, és töltsd az albumot kb. 25%-ig (632 bejegyzés).
- Szabályzat: a játék tiltja a szkripteket. Ez csak olvas, de a kockázat nem nulla.
