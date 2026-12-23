// FPSmouse — familia FPS tools.
// Panel de configuración de mouse (basado en OpenMouse, AGPL-3.0) incluido dentro del programa:
// funciona sin internet. Incluye Ajustes de Windows y el apartado CHEATS.
const { app, BrowserWindow, session, shell, Menu, ipcMain, Tray, nativeImage, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const winmouse = require('./winmouse');
const { Cheats } = require('./cheats-main');
const { Cursors } = require('./cursors-main');

const APP_PAGE = path.join(__dirname, 'cheats', 'cheats.html');

// Interfaz en español
app.commandLine.appendSwitch('lang', 'es');

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win;
let cheats;
let tray = null;
let toTray = false;
const START_HIDDEN = process.argv.includes('--hidden');

// ---------- Ajustes del programa (bandeja / inicio con Windows) ----------
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'app-settings.json');
let settings = { closeToTray: true, autoStart: false, trayHintShown: false };
function loadSettings() {
  try { settings = Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8'))); } catch {}
}
function saveSettings() {
  try { fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 1)); } catch {}
}
function exePath() { return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath; }
function setAutoStart(on) {
  settings.autoStart = !!on;
  saveSettings();
  if (process.platform === 'win32') {
    app.setLoginItemSettings({ openAtLogin: settings.autoStart, path: exePath(), args: ['--hidden'] });
  }
  buildMenus();
}
function autoStartActive() {
  if (process.platform !== 'win32') return settings.autoStart;
  try { return app.getLoginItemSettings({ path: exePath(), args: ['--hidden'] }).openAtLogin; } catch { return settings.autoStart; }
}

function showMain() {
  // La ventana se cierra del todo al ir a la bandeja (no ocupa memoria); aquí se vuelve a crear.
  if (!win || win.isDestroyed()) {
    createWindow(true);
    if (cheats) cheats.attach(win);
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function quitApp() {
  app.isQuitting = true;
  app.quit();
}

function buildMenus() {
  const s = cheats ? cheats.state() : null;
  const auto = s && s.store.profiles[s.store.active].autoclicker;
  const opciones = [
    { label: 'Iniciar FPSmouse con Windows', type: 'checkbox', checked: autoStartActive(), click: (i) => setAutoStart(i.checked) },
    { label: 'Al cerrar, seguir en la bandeja', type: 'checkbox', checked: settings.closeToTray, click: (i) => { settings.closeToTray = i.checked; saveSettings(); buildMenus(); } },
  ];
  Menu.setApplicationMenu(null);

  if (!tray) return;
  const sig = s ? JSON.stringify([s.runtime.auto, s.store.master, s.store.active, auto.enabled, auto.hotkey, s.engine.state, s.profiles.map((p) => p.name), settings.closeToTray, settings.autoStart]) : 'none';
  const now = Date.now();
  if (sig === buildMenus.lastSig && now - (buildMenus.lastTip || 0) < 10000) return;
  const menuChanged = sig !== buildMenus.lastSig;
  buildMenus.lastSig = sig; buildMenus.lastTip = now;
  const today = s && s.clicks ? s.clicks.today.slice(0, 5).reduce((a, b) => a + b, 0) : 0;
  tray.setToolTip('FPSmouse' + (s ? ' · ' + (s.store.master ? 'CHEATS activos' : 'CHEATS en pausa') + ' · ' + today.toLocaleString('es-CL') + ' clics hoy' : ''));
  if (!menuChanged) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir FPSmouse', click: showMain },
    { label: 'Mi mouse', click: () => openView('mouse') },
    { label: 'CHEATS', click: () => openView('cheats') },
    { label: 'Entrenamiento', click: () => openView('training') },
    { label: 'Punteros', click: () => openView('cursors') },
    { type: 'separator' },
    ...(s ? [
      { label: s.runtime.auto ? 'Detener Auto Click' : 'Iniciar Auto Click' + (auto.hotkey ? ' (' + auto.hotkey + ')' : ''), enabled: auto.enabled && s.engine.state === 'ready', click: () => cheats.toggleAuto() },
      { label: 'CHEATS activos', type: 'checkbox', checked: s.store.master, click: (i) => cheats.setMaster(i.checked) },
      { label: 'Perfil', submenu: s.profiles.map((p) => ({ label: p.name, type: 'radio', checked: p.id === s.store.active, click: () => cheats.setActive(p.id) })) },
      { label: 'Detener todo', click: () => cheats.engine.send({ cmd: 'stopall' }) },
      { type: 'separator' },
    ] : []),
    ...opciones,
    { type: 'separator' },
    { label: 'Salir', click: quitApp },
  ]));
}

let pendingView = null;
function openView(v) {
  const existed = win && !win.isDestroyed();
  if (!existed) pendingView = v;
  showMain();
  if (existed) win.webContents.send('app:view', v);
}

function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.on('click', showMain);
  tray.on('double-click', showMain);
  buildMenus();
}
let pendingHidCallback = null;

function createWindow(showWhenReady) {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1100,
    minHeight: 680,
    backgroundColor: '#0b0c0e',
    title: 'FPSmouse',
    icon: path.join(__dirname, 'icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'cheats-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.setMenu(null);
  buildMenus();

  win.on('page-title-updated', (e) => e.preventDefault());
  win.once('ready-to-show', () => { if (showWhenReady) { win.show(); win.focus(); } });

  // Cerrar = seguir en la bandeja (si está activado)
  win.on('close', (e) => {
    if (app.isQuitting || !settings.closeToTray) return;
    e.preventDefault();
    // Cerrar la ventana de verdad: libera la memoria de la interfaz. Los atajos, CHEATS,
    // la mira y el modo universal siguen funcionando desde el proceso principal.
    toTray = true;
    win.destroy();
    win = null;
    setTimeout(() => { try { if (global.gc) global.gc(); session.defaultSession.clearCache(); } catch {} }, 1500);
    if (!settings.trayHintShown && Notification.isSupported()) {
      new Notification({ title: 'FPSmouse sigue activo', body: 'Está en la bandeja, junto al reloj. Clic derecho en el ícono para opciones o para salir.', icon: path.join(__dirname, 'icon.png') }).show();
      settings.trayHintShown = true; saveSettings();
    }
  });

  // Teclas útiles sin barra de menú
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.control && input.shift && input.key.toLowerCase() === 'i') win.webContents.toggleDevTools();
  });

  win.loadFile(APP_PAGE);
  win.webContents.once('did-finish-load', () => {
    if (pendingView && win && !win.isDestroyed()) { win.webContents.send('app:view', pendingView); pendingView = null; }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file://')) return;
    e.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  win.on('closed', () => {
    if (!app.isQuitting && !toTray) quitApp();
    toTray = false;
  });
}

function setupSession() {
  const ses = session.defaultSession;
  const trusted = (origin) => typeof origin === 'string' && (origin === 'file://' || origin.startsWith('file:'));

  ses.setPermissionCheckHandler((_wc, permission, origin) => (permission === 'hid' ? trusted(origin) : true));
  ses.setDevicePermissionHandler((details) => details.deviceType === 'hid' && trusted(details.origin));

  // Sin analíticas
  ses.webRequest.onBeforeRequest({ urls: ['*://*.posthog.com/*', '*://*.i.posthog.com/*'] }, (_d, cb) => cb({ cancel: true }));

  ses.on('select-hid-device', (event, details, callback) => {
    event.preventDefault();
    if (!details.deviceList || details.deviceList.length === 0) { callback(); return; }
    pendingHidCallback = callback;
    openPicker(details.deviceList);
  });
}

function openPicker(devices) {
  const unique = [];
  const seen = new Set();
  for (const d of devices) {
    const key = `${d.vendorId}:${d.productId}:${d.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ id: d.deviceId, name: d.name || 'Dispositivo HID',
      vid: d.vendorId.toString(16).padStart(4, '0'), pid: d.productId.toString(16).padStart(4, '0') });
  }

  const picker = new BrowserWindow({
    parent: win, modal: true, width: 440, height: 420, resizable: false,
    backgroundColor: '#141519', title: 'Elegir dispositivo', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'picker-preload.js'), contextIsolation: true, sandbox: true },
  });
  picker.setMenu(null);
  picker.loadFile(path.join(__dirname, 'picker.html'), { query: { d: JSON.stringify(unique) } });

  const onPick = (_e, id) => {
    if (pendingHidCallback) pendingHidCallback(id || undefined);
    pendingHidCallback = null;
    if (!picker.isDestroyed()) picker.close();
  };
  ipcMain.once('hid-pick', onPick);
  picker.on('closed', () => {
    ipcMain.removeListener('hid-pick', onPick);
    if (pendingHidCallback) { pendingHidCallback(); pendingHidCallback = null; }
  });
}

ipcMain.handle('winmouse-get', () => winmouse.getSettings());
ipcMain.handle('winmouse-set', (_e, s) => winmouse.setSettings(s));
ipcMain.handle('app:settings', (_e, patch) => {
  if (patch && typeof patch === 'object') {
    if ('autoStart' in patch) setAutoStart(!!patch.autoStart);
    if ('closeToTray' in patch) { settings.closeToTray = !!patch.closeToTray; saveSettings(); buildMenus(); }
  }
  return { autoStart: autoStartActive(), closeToTray: settings.closeToTray };
});
ipcMain.handle('app:restart', () => { app.relaunch(); app.isQuitting = true; app.exit(0); });
ipcMain.handle('app:open-external', (_e, url) => { if (typeof url === 'string' && /^https:\/\//i.test(url)) shell.openExternal(url); return true; });

app.on('second-instance', () => showMain());

loadSettings();
app.commandLine.appendSwitch('js-flags', '--expose-gc');

// FPSmouse cede CPU a los juegos: prioridad "por debajo de lo normal"
try { require('os').setPriority(0, require('os').constants.priority.PRIORITY_BELOW_NORMAL); } catch {}

app.whenReady().then(() => {
  app.setAppUserModelId('com.nova323.fpsmouse');
  setupSession();
  // Iniciado con Windows (--hidden): solo la bandeja, sin crear la ventana hasta que la abras
  if (!START_HIDDEN) createWindow(true);
  cheats = new Cheats();
  cheats.onChange = () => { if (!cheats._trayT) cheats._trayT = setTimeout(() => { cheats._trayT = null; buildMenus(); }, 1000); };
  cheats.attach(win);
  cheats.start(win);
  new Cursors(cheats.engine, () => settings, saveSettings);
  createTray();
});

app.on('before-quit', () => { app.isQuitting = true; });
app.on('will-quit', () => { if (cheats) cheats.shutdown(); });
// La app sigue viva en la bandeja aunque no haya ventanas abiertas
app.on('window-all-closed', () => { if (!tray) quitApp(); });
