// Asztali alkalmazás: a játék teljes képernyőn, rajta az átlátszó kis ablakkal; a részletek külön ablakban, böngésző nélkül.
// A tanácsadó kód a böngészős kiegészítőé, azt az epit.mjs teszi az epitett/ mappába.
const { app, BrowserWindow, Menu, ipcMain, screen, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const GAME = 'https://sfgame.net/';
const APP_ID = 'helyi.sf-seged';
// A szkript ezeken a neveken nyitja a külön ablakait: mentett hely neve, gomb a kis ablakban, alapméret
const PANELS = {
  sfSeged: { name: 'seged', button: 'open', title: 'SF segéd', size: { width: 960, height: 900 } },
  sfAlbumAblak: { name: 'album', button: 'big', title: 'SF album', size: { width: 1180, height: 860 } },
};
// Ezek az oldalak a játék belépéséhez kellhetnek, ezért az alkalmazásban nyílnak. Minden más a böngésződben.
const INSIDE = ['sfgame.net', 'playa-games.com', 'steamcommunity.com', 'steampowered.com', 'accounts.google.com'];

app.setAppUserModelId(APP_ID); // ettől lesz saját ikonja a tálcán
app.commandLine.appendSwitch('disk-cache-size', String(2000 * 1024 ** 2)); // itt maradnak meg a játék előre letöltött képei (2 GB a legtöbb, amit a Chromium elfogad)
app.commandLine.appendSwitch('force_high_performance_gpu'); // ha két videokártya van, a játék az erősebbet kapja

const hostIn = (url, hosts) => {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && hosts.some((h) => hostname === h || hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
};

let game = null;
const panels = new Map(); // a nyitott külön ablakok, a PANELS kulcsai szerint

// ---------- Beállítások: ablakok helye és mérete ----------
const settingsFile = () => path.join(app.getPath('userData'), 'ablakok.json');
let settings = {};
function loadSettings() {
  try {
    settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  } catch {
    settings = {}; // első indítás, vagy sérült a fájl
  }
}
function saveSettings() {
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify(settings));
  } catch (e) {
    console.warn('Az ablakok helyét nem sikerült elmenteni:', e.message);
  }
}
/** A mentett hely, ha az a képernyő még megvan; különben az alapméret. */
function boundsOf(name, fallback) {
  const b = settings[name];
  const visible = b && screen.getAllDisplays().some(({ workArea: a }) =>
    b.x < a.x + a.width - 50 && b.x + b.width > a.x + 50 && b.y >= a.y - 10 && b.y < a.y + a.height - 50);
  return visible ? { x: b.x, y: b.y, width: b.width, height: b.height } : fallback;
}
function rememberBounds(win, name) {
  if (settings[name]?.max) win.maximize();
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    if (win.isDestroyed() || win.isFullScreen()) return;
    settings[name] = { ...win.getNormalBounds(), max: win.isMaximized() };
    saveSettings();
  };
  for (const event of ['resize', 'move', 'maximize', 'unmaximize']) {
    win.on(event, () => {
      clearTimeout(timer);
      timer = setTimeout(save, 500);
    });
  }
  win.on('close', save);
}

// ---------- Napló ----------
// A segéd saját üzenetei (mit csinált az automata, miért állt le). Azonosító, jelszó nem kerül bele. Indításkor újrakezdődik.
const logFile = () => path.join(app.isPackaged ? app.getPath('userData') : __dirname, 'naplo.txt');
function writeLog(text, start = false) {
  try {
    (start ? fs.writeFileSync : fs.appendFileSync)(logFile(), `${new Date().toLocaleString('hu')} ${text}\n`);
  } catch { /* napló nélkül is működik */ }
}

/** A naplóba írja, melyik videokártya rajzol, és mennyire folyamatos a kép (10 másodperc mérés). */
const MEASURE = `(async () => {
  const gl = document.createElement('canvas').getContext('webgl');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const card = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'nincs WebGL';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width - a.width)[0];
  const start = performance.now();
  let [frames, last, worst] = [0, start, 0];
  await new Promise((done) => {
    const step = () => {
      const now = performance.now();
      worst = Math.max(worst, now - last);
      last = now;
      frames++;
      if (now - start < 10000) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  });
  return [Math.round(frames / (last - start) * 1000), 'kép/mp, leghosszabb kocka', Math.round(worst), 'ms | vászon', canvas ? canvas.width + '×' + canvas.height : '–', '|', card].join(' ');
})()`;
async function measure() {
  if (!hostIn(game?.webContents.getURL(), ['sfgame.net']) || game.isMinimized()) return;
  const { displayFrequency, scaleFactor, size } = screen.getDisplayMatching(game.getBounds());
  try {
    writeLog(`sebesség: ${await game.webContents.executeJavaScript(MEASURE)} | monitor ${size.width}×${size.height}, ${displayFrequency} Hz, ${Math.round(scaleFactor * 100)}%`);
  } catch { /* közben újratöltött vagy bezárult */ }
}

// ---------- Parancsikon ----------
function createShortcut() {
  if (process.platform !== 'win32') return false;
  const icon = path.join(app.getPath('userData'), 'ikon.ico');
  // Az egyfájlos exe ideiglenes mappából fut, ezért ott az eredeti fájlra kell mutatni.
  const start = app.isPackaged ? { target: process.env.PORTABLE_EXECUTABLE_FILE ?? process.execPath } : { target: process.execPath, args: `"${__dirname}"`, cwd: __dirname };
  let done = false;
  try {
    fs.writeFileSync(icon, fs.readFileSync(path.join(__dirname, 'ikon.ico')));
    done = shell.writeShortcutLink(path.join(app.getPath('desktop'), 'SF Segéd.lnk'), 'create', { ...start, icon, iconIndex: 0, description: 'Shakes & Fidget a segéddel', appUserModelId: APP_ID });
  } catch (e) {
    writeLog(`parancsikon hiba: ${e.message}`);
  }
  writeLog(done ? 'parancsikon kész az asztalon' : 'a parancsikont nem sikerült létrehozni');
  return done;
}

// ---------- Ablakok ----------
function handlePopups(contents) {
  contents.setWindowOpenHandler(({ url, frameName }) => {
    const panel = PANELS[frameName];
    if (panel) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { ...boundsOf(panel.name, panel.size), title: panel.title, icon: path.join(__dirname, 'ikon.ico'), fullscreen: false, autoHideMenuBar: true, alwaysOnTop: Boolean(settings.felul) },
      };
    }
    if (hostIn(url, INSIDE)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true } };
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('did-create-window', (win, { frameName }) => {
    handlePopups(win.webContents);
    const panel = PANELS[frameName];
    if (!panel) return;
    panels.get(frameName)?.destroy(); // hálózati hiba után a régi ablak már nem kapcsolódik a játékhoz
    panels.set(frameName, win);
    rememberBounds(win, panel.name);
    win.on('closed', () => {
      if (panels.get(frameName) === win) panels.delete(frameName);
    });
  });
}

function createGame() {
  game = new BrowserWindow({
    ...boundsOf('jatek', { width: 1280, height: 860 }),
    title: 'SF Segéd',
    icon: path.join(__dirname, 'ikon.ico'),
    fullscreen: settings.teljes !== false,
    backgroundColor: '#19120b',
    webPreferences: {
      preload: path.join(__dirname, 'epitett', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false, // a visszaszámlálás lekicsinyítve is pontos marad
    },
  });
  game.webContents.on('input-event', (_event, input) => { if (input.type === 'mouseUp') startClick(); });
  rememberBounds(game, 'jatek');
  const fullscreen = (on) => {
    game.setMenuBarVisibility(!on); // a billentyűk rejtett menüvel is működnek
    settings.teljes = on;
    saveSettings();
  };
  game.setMenuBarVisibility(!game.isFullScreen());
  game.on('enter-full-screen', () => fullscreen(true));
  game.on('leave-full-screen', () => fullscreen(false));
  handlePopups(game.webContents);
  game.webContents.on('console-message', ({ message }) => {
    if (message?.startsWith('[SF Album]')) writeLog(message.slice(11));
  });
  game.webContents.on('did-finish-load', () => {
    // Újratöltés után a nyitott ablakokat újra a játékhoz kötjük.
    for (const [id, panel] of Object.entries(PANELS)) if (panels.has(id) || (id === 'sfSeged' && settings.reszletek)) press(panel.button);
  });
  game.webContents.on('did-fail-load', (_event, code, text, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3: megszakított betöltés, például gyors újratöltésnél
    game.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<meta charset="utf-8"><body style="font:16px system-ui;background:#19120b;color:#f3ead7;padding:40px">
      <h1>Nem sikerült betölteni a játékot</h1><p>Ellenőrizd az internetkapcsolatot, aztán nyomd meg az F5-öt.</p><p style="opacity:.6">${text}</p>`)}`);
  });
  game.on('closed', () => app.quit());
  game.loadURL(GAME);
}

/** A kis ablak egyik gombját nyomja meg. A Részletek ablakot is így nyitjuk, mert annak a játék oldalához kell kapcsolódnia. */
function press(button) {
  if (!hostIn(game.webContents.getURL(), ['sfgame.net'])) return;
  game.webContents.executeJavaScript(`document.querySelector('#sf-album')?.shadowRoot.querySelector('header .${button}')?.click()`, true).catch(() => {});
}
const openPanel = (id) => (panels.has(id) ? panels.get(id).focus() : press(PANELS[id].button));

const reload = () => (hostIn(game.webContents.getURL(), INSIDE) ? game.reload() : game.loadURL(GAME));
const zoom = (step) => {
  const { webContents } = BrowserWindow.getFocusedWindow() ?? game;
  webContents.setZoomLevel(step ? webContents.getZoomLevel() + step : 0);
};

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Játék', submenu: [
      { label: 'Újratöltés', accelerator: 'F5', click: reload },
      { label: 'Részletek', accelerator: 'F2', click: () => openPanel('sfSeged') },
      { label: 'Album', accelerator: 'F4', click: () => openPanel('sfAlbumAblak') },
      { label: 'Kis ablak ki/be', accelerator: 'F3', click: () => press('toggle') },
      { type: 'separator' },
      { label: 'Parancsikon az asztalra', click: createShortcut },
      { label: 'Kilépés', click: () => app.quit() },
    ] },
    { label: 'Nézet', submenu: [
      { label: 'Nagyítás', accelerator: 'CmdOrCtrl+Plus', click: () => zoom(0.5) },
      { label: 'Kicsinyítés', accelerator: 'CmdOrCtrl+-', click: () => zoom(-0.5) },
      { label: 'Eredeti méret', accelerator: 'CmdOrCtrl+0', click: () => zoom(0) },
      { type: 'separator' },
      { label: 'Teljes képernyő', accelerator: 'F11', click: () => game.setFullScreen(!game.isFullScreen()) },
      { label: 'Részletek megnyitása induláskor', type: 'checkbox', checked: Boolean(settings.reszletek), click: (item) => {
        settings.reszletek = item.checked;
        saveSettings();
      } },
      { label: 'Külön ablakok mindig felül', type: 'checkbox', checked: Boolean(settings.felul), click: (item) => {
        settings.felul = item.checked;
        saveSettings();
        for (const win of panels.values()) win.setAlwaysOnTop(item.checked);
      } },
      { type: 'separator' },
      { label: 'Fejlesztői eszközök', role: 'toggleDevTools', accelerator: 'F12' },
    ] },
  ]));
}

// ---------- Játékoslista letöltése ----------
// A hatter.js a böngésző kiegészítő-felületére iratkozik fel; itt ezt a pár sort pótoljuk, hogy változtatás nélkül használhassuk.
let download = null;
globalThis.browser = { runtime: { onMessage: { addListener: (listener) => { download = listener; } } } };
ipcMain.handle('gyorsitotar', () => session.defaultSession.getCacheSize());
ipcMain.handle('lista', (event, message) => {
  if (!hostIn(event.senderFrame?.url, ['sfgame.net'])) throw new Error('ismeretlen küldő');
  return download({ ident: String(message?.ident), known: Number(message?.known) || 0 });
});

// ---------- Gyors kérések ----------
// A böngésző a saját (pg-) fejléces kérések elé előkérést küldene, ami megduplázza a várakozást. Ezért az oldal átadja a fejléceket,
// és itt kerülnek rá ugyanarra a kérésre. Csak a játékszerver cmd.php címére és csak pg- fejlécre működik.
const GAME_REQUEST = /^https:\/\/[^/]+\.sfgame\.[a-z]+\/cmd\.php\?/i;
const waitingHeaders = new Map(); // cím -> [[név, érték], …]
ipcMain.on('fejlec', (event, url, headers) => {
  const good = hostIn(event.senderFrame?.url, ['sfgame.net']) && GAME_REQUEST.test(url) && Array.isArray(headers) && headers.every(([name]) => /^pg-[a-z-]+$/i.test(name));
  if (good) {
    waitingHeaders.set(url, headers.map(([name, value]) => [String(name), String(value)]));
    if (waitingHeaders.size > 50) waitingHeaders.delete(waitingHeaders.keys().next().value);
  }
  event.returnValue = good;
});

// ---------- Mérés ----------
// A naplóba kerül minden fél másodpercnél lassabb kattintás: mennyi volt a szerver, a letöltés, és meddig volt foglalt a fő szál.
const CLICK_WINDOW = 6000;
const loads = new Map(); // azonosító -> futó kérés
let click = null; // { at, loads, busy }
const isGame = (url) => /\/(cmd|req)\.php/i.test(url);
const shortName = (url) => {
  const { pathname, searchParams } = new URL(url);
  return isGame(url) ? searchParams.get('req') ?? 'php' : pathname.split('/').slice(-2).join('/').slice(-60);
};
function endClick() {
  const c = click;
  click = null;
  if (!c) return;
  const now = Date.now();
  const all = c.loads.map((l) => ({ ...l, end: l.end || now })); // ami még fut, az eddig tartott
  const end = Math.max(0, ...all.map((l) => l.end - c.at), ...c.busy.map(([from, ms]) => from + ms - c.at));
  if (end < 500) return;
  const ms = (v) => `${Math.round(v)} ms`;
  const server = all.filter((l) => l.game);
  const files = all.filter((l) => !l.game);
  const slowest = [...files].sort((a, b) => (b.end - b.at) - (a.end - a.at)).slice(0, 3);
  writeLog(`kattintás: ${ms(end)} | szerver: ${server.map((l) => `${l.method === 'GET' ? '' : `${l.method} `}${l.name} ${ms(l.end - l.at)} (+${Math.round(l.at - c.at)}-nál)`).join(', ') || '–'}`
    + ` | letöltés: ${files.length ? `${files.length} fájl, ${(files.reduce((sum, l) => sum + l.size, 0) / 1e6).toFixed(1)} MB, gyorsítótárból ${files.filter((l) => l.cached).length}, utolsó kész: ${ms(Math.max(...files.map((l) => l.end - c.at)))}, leglassabb: ${slowest.map((l) => `${l.name} ${ms(l.end - l.at)}`).join('; ')}` : '–'}`
    + ` | fő szál: ${c.busy.length ? `${ms(c.busy.reduce((sum, [, v]) => sum + v, 0))}, leghosszabb ${ms(Math.max(...c.busy.map(([, v]) => v)))}` : '–'}`);
}
function startClick() {
  endClick();
  const mine = { at: Date.now(), loads: [...loads.values()].filter((l) => l.game), busy: [] }; // a már futó játékkérés feltarthatja
  click = mine;
  setTimeout(() => { if (click === mine) endClick(); }, CLICK_WINDOW);
}
ipcMain.on('foglalt', (_event, list) => {
  if (click && Array.isArray(list)) click.busy.push(...list.filter(([from, ms]) => from + ms > click.at).map(([from, ms]) => [Number(from), Number(ms)]));
});

function watchRequests() {
  const { webRequest } = session.defaultSession;
  const everything = { urls: ['https://*/*'] };
  webRequest.onBeforeRequest(everything, ({ id, url, method }, answer) => {
    answer({});
    if (url.endsWith('#elore')) return; // a segéd előre töltése nem a te kattintásod
    const load = { at: Date.now(), end: 0, size: 0, cached: false, game: isGame(url), method, name: shortName(url) };
    loads.set(id, load);
    click?.loads.push(load);
  });
  webRequest.onBeforeSendHeaders({ urls: ['https://*/cmd.php*'] }, (details, answer) => {
    const extra = details.method === 'GET' && waitingHeaders.get(details.url);
    if (!extra) return answer({});
    waitingHeaders.delete(details.url);
    return answer({ requestHeaders: { ...details.requestHeaders, ...Object.fromEntries(extra) } });
  });
  const end = ({ id, fromCache, responseHeaders, error }) => {
    const load = loads.get(id);
    loads.delete(id);
    if (!load) return;
    load.end = Date.now();
    load.cached = Boolean(fromCache);
    const length = Object.entries(responseHeaders ?? {}).find(([name]) => name.toLowerCase() === 'content-length')?.[1];
    load.size = Number(Array.isArray(length) ? length[0] : length) || 0;
    if (load.game && error && error !== 'net::OK') writeLog(`hibás kérés: ${load.method} ${load.name}, ${load.end - load.at} ms, ${error}`);
    else if (load.game && load.end - load.at > 700 && !click?.loads.includes(load)) writeLog(`lassú kérés kattintás nélkül: ${load.name}, ${load.end - load.at} ms`);
  };
  webRequest.onCompleted(everything, end);
  webRequest.onErrorOccurred(everything, end);
}

// ---------- Indítás ----------
// Egyszerre csak egy példány futhat, különben két segéd dolgozna ugyanazokon az adatokon.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!game) return;
    if (game.isMinimized()) game.restore();
    game.focus();
  });
  app.whenReady().then(async () => {
    // Fejlesztés közben a forras/ mindig frissen épül be, így a parancsikonról indítva is a legújabb kód fut.
    if (!app.isPackaged) await import('./epit.mjs').catch((e) => writeLog(`az építés nem sikerült, a korábbi változat indul: ${e.message}`));
    require('./epitett/hatter.js');
    loadSettings();
    writeLog(`Indítás, ${app.getVersion()}, Electron ${process.versions.electron}`, true);
    // A játék oldala csak ennyit kérhet a gépedtől: vágólapra másolás, teljes képernyő, egér befogása.
    const allowed = ['clipboard-sanitized-write', 'fullscreen', 'pointerLock'];
    session.defaultSession.setPermissionRequestHandler((_contents, permission, answer) => answer(allowed.includes(permission)));
    watchRequests();
    buildMenu();
    createGame();
    if (!settings.parancsikon && createShortcut()) { // csak egyszer: ha letörlöd, nem teszi vissza
      settings.parancsikon = true;
      saveSettings();
    }
    for (const seconds of [45, 240]) setTimeout(measure, seconds * 1000);
  });
}
