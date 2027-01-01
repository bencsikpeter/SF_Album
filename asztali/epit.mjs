// Az asztali alkalmazás a böngészős kiegészítő fájljait használja: ez a szkript készíti elő őket az epitett/ mappába.
// A program indulásakor és az npm run exe előtt magától lefut, ezért elég a ../forras/ mappában szerkeszteni.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import '../epit.mjs';

const from = (name) => new URL(`../kiegeszito/${name}`, import.meta.url);
const to = (name) => new URL(`epitett/${name}`, import.meta.url);
mkdirSync(to(''), { recursive: true });

// A Firefoxban a hid.js és a sf-album.user.js két külön szkript; itt egy betöltő (preload) indítja mindkettőt.
writeFileSync(to('preload.js'), `const { contextBridge, ipcRenderer } = require('electron');
if (/(^|\\.)sfgame\\.net$/.test(location.hostname)) {
  const browser = { runtime: { sendMessage: (message) => ipcRenderer.invoke('lista', message) } };
  // A játék pg- fejléceit a program teszi rá a kérésre (lásd main.js), így elmarad az előkérés, és egy kattintás egy kör a szerverig.
  contextBridge.exposeInMainWorld('sfAsztali', {
    fejlec: (url, headers) => ipcRenderer.sendSync('fejlec', String(url), headers),
    gyorsitotar: () => ipcRenderer.invoke('gyorsitotar'), // a már letöltött képek összmérete bájtban
  });
  // Ha a játék vagy a segéd 50 ms-nál tovább lefoglalja a fő szálat, a program feljegyzi a kattintás mellé.
  new PerformanceObserver((list) => ipcRenderer.send('foglalt', list.getEntries().map((e) => [performance.timeOrigin + e.startTime, e.duration]))).observe({ type: 'longtask' });
${readFileSync(from('hid.js'), 'utf8')}
  contextBridge.executeInMainWorld({ func: function () {
${readFileSync(from('sf-album.user.js'), 'utf8')}
  } });
}
`);
writeFileSync(to('hatter.js'), readFileSync(from('hatter.js')));
