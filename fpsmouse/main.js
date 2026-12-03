// FPSmouse — familia FPS tools.
// Panel de configuración de mouse (basado en OpenMouse, AGPL-3.0) incluido dentro del programa:
// funciona sin internet. Incluye Ajustes de Windows y el apartado CHEATS.
const { app, BrowserWindow, session, shell, Menu, ipcMain, protocol, net, Tray, nativeImage, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const winmouse = require('./winmouse');
const { Cheats } = require('./cheats-main');

const SCHEME = 'fpsmouse';
const PANEL_ORIGIN = SCHEME + '://app';
const PANEL_URL = PANEL_ORIGIN + '/';
const PANEL_DIR = path.join(__dirname, 'panel');

// Colores FPSmouse aplicados al panel
const ORANGE_CSS = `
:root, :root[data-interface-theme], [data-interface-theme] {
  --accent: #ff8a2a !important; --accent-rgb: 255 138 42 !important; --on-accent: #1a0c02 !important;
  --live: #ff8a2a !important; --live-dim: rgba(255,138,42,0.12) !important;
  --indigo: #ff8a2a !important; --indigo-dim: rgba(255,138,42,0.12) !important;
}
::selection { background: rgba(255,138,42,.35); }
`;

// Interfaz del panel en español
app.commandLine.appendSwitch('lang', 'es');

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win;
let cheats;
let tray = null;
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
  if (!win || win.isDestroyed()) return;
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
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Panel del mouse', click: () => win.loadURL(PANEL_URL) },
    { label: 'CHEATS', accelerator: 'F3', click: () => cheats.open() },
    { label: 'Ajustes de Windows', accelerator: 'F2', click: openWindowsSettings },
    { label: 'Opciones', submenu: opciones },
    { label: 'Ver', submenu: [
      { label: 'Recargar', accelerator: 'F5', click: () => win.loadURL(PANEL_URL) },
      { label: 'Pantalla completa', accelerator: 'F11', click: () => win.setFullScreen(!win.isFullScreen()) },
      { label: 'Herramientas de desarrollo', accelerator: 'Ctrl+Shift+I', click: () => win.webContents.toggleDevTools() },
    ] },
    { label: 'Ayuda', submenu: [
      { label: 'FPS tools en GitHub', click: () => shell.openExternal('https://github.com/nofranzip/FPS-tools') },
      { label: 'Basado en OpenMouse (AGPL-3.0)', click: () => shell.openExternal('https://github.com/OpenMouse-Project/openmouse') },
      { type: 'separator' },
      { label: 'Salir de FPSmouse', click: quitApp },
    ] },
  ]));

  if (!tray) return;
  const today = s && s.clicks ? s.clicks.today.slice(0, 5).reduce((a, b) => a + b, 0) : 0;
  tray.setToolTip('FPSmouse' + (s ? ' · ' + (s.store.master ? 'CHEATS activos' : 'CHEATS en pausa') + ' · ' + today.toLocaleString('es-CL') + ' clics hoy' : ''));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir FPSmouse', click: showMain },
    { label: 'Abrir CHEATS', click: () => cheats.open() },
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

function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.on('click', showMain);
  tray.on('double-click', showMain);
  buildMenus();
}
let pendingHidCallback = null;

function servePanel() {
  protocol.handle(SCHEME, (req) => {
    const url = new URL(req.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    // Archivos propios de FPSmouse (apartado CHEATS, mira, ícono)
    if (rel.startsWith('/cheats/') || rel === '/crosshair.js' || rel === '/icon.png') {
      const own = path.normalize(path.join(__dirname, rel));
      if (!own.startsWith(path.join(__dirname, path.sep)) || !fs.existsSync(own)) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(own).toString());
    }
    const file = path.normalize(path.join(PANEL_DIR, rel));
    if (!file.startsWith(PANEL_DIR)) return new Response('Forbidden', { status: 403 });
    // Rutas de la app (SPA) que no son archivos -> index.html
    const target = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(PANEL_DIR, 'index.html');
    return net.fetch(pathToFileURL(target).toString());
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0b0c0e',
    title: 'FPSmouse',
    icon: path.join(__dirname, 'icon.png'),
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });

  buildMenus();

  win.on('page-title-updated', (e) => { e.preventDefault(); win.setTitle('FPSmouse'); });
  win.webContents.on('did-finish-load', () => {
    if (win.webContents.getURL().startsWith(PANEL_ORIGIN)) {
      win.webContents.insertCSS(ORANGE_CSS);
      // Sin internet, las fotos de los mouses no cargan: se ocultan en vez de verse rotas
      win.webContents.executeJavaScript("document.addEventListener('error',function(e){var t=e.target;if(t&&t.tagName==='IMG'){t.style.visibility='hidden';}},true);document.querySelectorAll('img').forEach(function(i){if(i.complete&&i.naturalWidth===0)i.style.visibility='hidden';});").catch(() => {});
    }
  });
  win.once('ready-to-show', () => { if (!START_HIDDEN) win.show(); });

  // Cerrar = seguir en la bandeja (si está activado)
  win.on('close', (e) => {
    if (app.isQuitting || !settings.closeToTray) return;
    e.preventDefault();
    win.hide();
    if (!settings.trayHintShown && Notification.isSupported()) {
      new Notification({ title: 'FPSmouse sigue activo', body: 'Está en la bandeja, junto al reloj. Clic derecho en el ícono para opciones o para salir.', icon: path.join(__dirname, 'icon.png') }).show();
      settings.trayHintShown = true; saveSettings();
    }
  });
  win.loadURL(PANEL_URL);

  // Links externos se abren en el navegador por defecto
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith(PANEL_ORIGIN)) return;
    e.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  win.on('closed', () => {
    if (!app.isQuitting) quitApp();
  });
}

function setupSession() {
  const ses = session.defaultSession;
  const trusted = (origin) => typeof origin === 'string' && origin.startsWith(PANEL_ORIGIN);

  ses.setPermissionCheckHandler((_wc, permission, origin) => (permission === 'hid' ? trusted(origin) : true));
  ses.setDevicePermissionHandler((details) => details.deviceType === 'hid' && trusted(details.origin));

  // Sin analíticas: el panel funciona igual sin ellas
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

let winSettings = null;
function openWindowsSettings() {
  if (winSettings && !winSettings.isDestroyed()) { winSettings.focus(); return; }
  winSettings = new BrowserWindow({
    parent: win, width: 460, height: 720, resizable: false, backgroundColor: '#141519',
    title: 'Ajustes de Windows', icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'windows-preload.js'), contextIsolation: true, sandbox: true },
  });
  winSettings.setMenu(null);
  winSettings.loadFile(path.join(__dirname, 'windows.html'));
}
ipcMain.handle('winmouse-get', () => winmouse.getSettings());
ipcMain.handle('winmouse-set', (_e, s) => winmouse.setSettings(s));

app.on('second-instance', () => showMain());

app.whenReady().then(() => {
  app.setAppUserModelId('com.nova323.fpsmouse');
  loadSettings();
  servePanel();
  setupSession();
  createWindow();
  cheats = new Cheats();
  cheats.onChange = () => { clearTimeout(cheats._trayT); cheats._trayT = setTimeout(buildMenus, 300); };
  cheats.start(win);
  createTray();
});

app.on('before-quit', () => { app.isQuitting = true; });
app.on('will-quit', () => { if (cheats) cheats.shutdown(); });
// La app sigue viva en la bandeja aunque no haya ventanas abiertas
app.on('window-all-closed', () => { if (!tray) quitApp(); });
