// Lógica del apartado CHEATS (proceso principal).
// Perfiles, validación, detección de conflictos/compatibilidad, atajos globales,
// mira superpuesta y comunicación con el motor de entrada.
const { app, BrowserWindow, globalShortcut, ipcMain, screen, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Engine, BTN } = require('./engine');

const BUILTIN_PROFILES = [
  { id: 'general', name: 'Uso general' },
  { id: 'gaming', name: 'Gaming' },
  { id: 'fps', name: 'FPS' },
  { id: 'minecraft', name: 'Minecraft' },
  { id: 'fortnite', name: 'Fortnite' },
  { id: 'valorant', name: 'Valorant' },
  { id: 'cs2', name: 'CS2' },
  { id: 'cod', name: 'Call of Duty' },
  { id: 'apex', name: 'Apex Legends' },
  { id: 'roblox', name: 'Roblox' },
  { id: 'custom', name: 'Personalizado' },
].map((p) => ({ ...p, builtin: true }));
const PROFILE_ICONS = ['gamepad', 'target', 'cube', 'monitor', 'star', 'bolt', 'sword', 'flame', 'crosshair', 'shield', 'rapid', 'trainer'];

const TOOL_DEFAULTS = {
  sensitivity: { enabled: false, speed: 10, precision: false, scroll: 3, doubleClick: 500 },
  sniper: { enabled: false, trigger: 'X2', speed: 4 },
  crosshair: { enabled: false, hotkey: 'F7', shape: 'cross', color: '#ff8a2a', size: 10, thickness: 2, gap: 4, outline: true, outlineColor: '#000000', dot: false, opacity: 100, offsetX: 0, offsetY: 0 },
  autoclicker: { enabled: false, hotkey: 'F6', button: 'L', cps: 12, limit: 0, hold: 8 },
  rapidfire: { enabled: false, trigger: 'X1', output: 'L', cps: 15, block: true },
  macros: [],
  sequences: [],
  shortcuts: [],
};

// Valores por defecto de cada perfil. Todo empieza apagado; solo cambian los ajustes sugeridos.
const NO_ACCEL = { speed: 10, precision: false };
const PROFILE_PRESETS = {
  general: { sensitivity: { speed: 10, precision: true } },
  gaming: { sensitivity: NO_ACCEL },
  fps: { sensitivity: NO_ACCEL, crosshair: { shape: 'cross', color: '#3dff8a', size: 8, gap: 3 } },
  minecraft: { sensitivity: NO_ACCEL, autoclicker: { cps: 10, button: 'L' }, crosshair: { shape: 'cross', color: '#ffffff', size: 6, thickness: 2, gap: 0, outline: true } },
  fortnite: { sensitivity: NO_ACCEL, crosshair: { shape: 'crosscircle', color: '#00e5ff', size: 5, thickness: 2, gap: 4 } },
  valorant: { sensitivity: NO_ACCEL, crosshair: { shape: 'cross', color: '#3dff8a', size: 4, thickness: 2, gap: 3, outline: true } },
  cs2: { sensitivity: NO_ACCEL, crosshair: { shape: 'cross', color: '#3dff8a', size: 5, thickness: 1, gap: 2, outline: true } },
  cod: { sensitivity: NO_ACCEL, crosshair: { shape: 'dot', color: '#ff3b3b', size: 5, outline: true } },
  apex: { sensitivity: NO_ACCEL, crosshair: { shape: 'circle', color: '#ffffff', size: 8, thickness: 2, gap: 2, dot: true } },
  roblox: { sensitivity: { speed: 10, precision: true }, autoclicker: { cps: 12 }, crosshair: { shape: 'dot', color: '#ffffff', size: 5 } },
  custom: {},
};

const clone = (o) => JSON.parse(JSON.stringify(o));
const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const bool = (v) => v === true;
const uid = () => Math.random().toString(36).slice(2, 10);

function defaultProfile(id) {
  const p = clone(TOOL_DEFAULTS);
  const preset = PROFILE_PRESETS[id] || {};
  for (const k of Object.keys(preset)) Object.assign(p[k], preset[k]);
  return p;
}

// ---------- Validación ----------
const MOUSE_TRIGGERS = ['M', 'X1', 'X2'];
const OUT_BUTTONS = ['L', 'R', 'M'];

function cleanSteps(steps) {
  if (!Array.isArray(steps)) return [];
  return steps.slice(0, 200).map((s) => {
    const t = oneOf(s && s.t, ['click', 'dclick', 'down', 'up', 'wait', 'key', 'keydown', 'keyup', 'move'], 'wait');
    const o = { t };
    if (['click', 'dclick', 'down', 'up'].includes(t)) o.b = oneOf(s.b, ['L', 'R', 'M', 'X1', 'X2'], 'L');
    if (t === 'wait') o.ms = clamp(s.ms, 0, 600000, 50);
    if (['key', 'keydown', 'keyup'].includes(t)) { o.vk = clamp(s.vk, 1, 254, 65); o.label = str(s.label, 20) || 'A'; }
    if (t === 'move') { o.dx = clamp(s.dx, -5000, 5000, 0); o.dy = clamp(s.dy, -5000, 5000, 0); }
    return o;
  });
}

function cleanProfile(p) {
  const d = clone(TOOL_DEFAULTS);
  p = p || {};
  const s = p.sensitivity || {}, sn = p.sniper || {}, c = p.crosshair || {}, a = p.autoclicker || {}, r = p.rapidfire || {};
  return {
    sensitivity: { enabled: bool(s.enabled), speed: clamp(s.speed, 1, 20, 10), precision: bool(s.precision), scroll: Math.round(clamp(s.scroll, 1, 100, 3)), doubleClick: Math.round(clamp(s.doubleClick, 200, 900, 500)) },
    sniper: { enabled: bool(sn.enabled), trigger: oneOf(sn.trigger, MOUSE_TRIGGERS, 'X2'), speed: clamp(sn.speed, 1, 20, 4) },
    crosshair: {
      enabled: bool(c.enabled), hotkey: str(c.hotkey, 40), shape: oneOf(c.shape, ['cross', 'dot', 'circle', 't', 'x', 'chevron', 'square', 'diamond', 'crosscircle'], 'cross'),
      color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : d.crosshair.color, size: clamp(c.size, 1, 60, 10), thickness: clamp(c.thickness, 1, 12, 2),
      gap: clamp(c.gap, 0, 40, 4), outline: c.outline !== false, outlineColor: /^#[0-9a-f]{6}$/i.test(c.outlineColor) ? c.outlineColor : '#000000',
      dot: bool(c.dot), opacity: clamp(c.opacity, 10, 100, 100), offsetX: clamp(c.offsetX, -500, 500, 0), offsetY: clamp(c.offsetY, -500, 500, 0),
    },
    autoclicker: { enabled: bool(a.enabled), hotkey: str(a.hotkey, 40), button: oneOf(a.button, OUT_BUTTONS, 'L'), cps: clamp(a.cps, 1, 50, 12), limit: Math.round(clamp(a.limit, 0, 1000000, 0)), hold: clamp(a.hold, 1, 100, 8) },
    rapidfire: { enabled: bool(r.enabled), trigger: oneOf(r.trigger, MOUSE_TRIGGERS, 'X1'), output: oneOf(r.output, OUT_BUTTONS, 'L'), cps: clamp(r.cps, 1, 50, 15), block: r.block !== false },
    macros: (Array.isArray(p.macros) ? p.macros : []).slice(0, 50).map((m) => {
      const type = oneOf(m.triggerType, ['mouse', 'key'], 'mouse');
      return {
        id: str(m.id, 20) || uid(), name: str(m.name, 40) || 'Macro', enabled: bool(m.enabled), triggerType: type,
        button: oneOf(m.button, MOUSE_TRIGGERS, 'X1'), hotkey: str(m.hotkey, 40),
        mode: type === 'key' ? oneOf(m.mode, ['once', 'toggle'], 'once') : oneOf(m.mode, ['once', 'held', 'toggle'], 'once'),
        block: m.block !== false, steps: cleanSteps(m.steps),
      };
    }),
    sequences: (Array.isArray(p.sequences) ? p.sequences : []).slice(0, 50).map((q) => ({
      id: str(q.id, 20) || uid(), name: str(q.name, 40) || 'Secuencia', enabled: bool(q.enabled), hotkey: str(q.hotkey, 40),
      repeat: Math.round(clamp(q.repeat, 0, 100000, 1)),
      points: (Array.isArray(q.points) ? q.points : []).slice(0, 200).map((pt) => ({
        x: Math.round(clamp(pt.x, -20000, 20000, 0)), y: Math.round(clamp(pt.y, -20000, 20000, 0)),
        moveMs: clamp(pt.moveMs, 0, 10000, 150), action: oneOf(pt.action, ['move', 'click', 'dclick', 'rclick'], 'click'), wait: clamp(pt.wait, 0, 600000, 200),
      })),
    })),
    shortcuts: (Array.isArray(p.shortcuts) ? p.shortcuts : []).slice(0, 50).map((x) => ({
      id: str(x.id, 20) || uid(), name: str(x.name, 40) || 'Atajo', enabled: bool(x.enabled), hotkey: str(x.hotkey, 40),
      action: oneOf(x.action, ['toggle-autoclicker', 'toggle-crosshair', 'profile', 'open', 'url', 'type', 'stop-all'], 'toggle-crosshair'),
      value: str(x.value, 2000),
    })),
  };
}

// ---------- Modo universal (cualquier mouse) ----------
const SPEED_MULT = [0, 1 / 32, 1 / 16, 1 / 8, 2 / 8, 3 / 8, 4 / 8, 5 / 8, 6 / 8, 7 / 8, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5];
const UNIVERSAL_ACTIONS = {
  default: null, disabled: '',
  left: 'c:0', right: 'c:1', middle: 'c:2', double: 'dc:0',
  'dpi-next': 'DPI', 'dpi-up': 'DPI', 'dpi-down': 'DPI',
  'vol-up': 'k:175', 'vol-down': 'k:174', mute: 'k:173', play: 'k:179', 'next-track': 'k:176', 'prev-track': 'k:177',
  copy: 'kd:162;k:67;ku:162', paste: 'kd:162;k:86;ku:162', undo: 'kd:162;k:90;ku:162',
  back: 'k:166', forward: 'k:167', screenshot: 'kd:91;kd:160;k:83;ku:160;ku:91', 'alt-tab': 'kd:164;k:9;ku:164', key: 'KEY',
};
function nearestSpeed(mult) {
  let best = 10, diff = Infinity;
  for (let i = 1; i <= 20; i++) { const d = Math.abs(Math.log(SPEED_MULT[i] / mult)); if (d < diff) { diff = d; best = i; } }
  return best;
}
function cleanUniversal(u) {
  u = u || {};
  const d = u.debounce || {}, dp = u.dpi || {}, b = u.buttons || {};
  const btn = (x) => {
    x = x || {};
    const action = Object.prototype.hasOwnProperty.call(UNIVERSAL_ACTIONS, x.action) ? x.action : 'default';
    return { action, vk: clamp(x.vk, 1, 254, 32), label: str(x.label, 20) || 'Espacio' };
  };
  const stages = (Array.isArray(dp.stages) ? dp.stages : [800, 1600, 3200]).slice(0, 5).map((v) => Math.round(clamp(v, 50, 30000, 800)));
  return {
    debounce: { enabled: bool(d.enabled), ms: Math.round(clamp(d.ms, 1, 200, 25)), leftOnly: d.leftOnly !== false },
    dpi: { enabled: bool(dp.enabled), realDpi: Math.round(clamp(dp.realDpi, 50, 30000, 1000)), stages: stages.length ? stages : [800], active: Math.round(clamp(dp.active, 0, 4, 0)) },
    buttons: { M: btn(b.M), X1: btn(b.X1), X2: btn(b.X2) },
  };
}

// ---------- Conversión a pasos del motor ----------
function macroSteps(steps) {
  return steps.map((s) => {
    switch (s.t) {
      case 'click': return 'c:' + BTN[s.b];
      case 'dclick': return 'dc:' + BTN[s.b];
      case 'down': return 'd:' + BTN[s.b];
      case 'up': return 'u:' + BTN[s.b];
      case 'wait': return 'w:' + Math.round(s.ms);
      case 'key': return 'k:' + s.vk;
      case 'keydown': return 'kd:' + s.vk;
      case 'keyup': return 'ku:' + s.vk;
      case 'move': return 'm:' + Math.round(s.dx) + ',' + Math.round(s.dy);
      default: return '';
    }
  }).filter(Boolean).join(';');
}

function sequenceSteps(points) {
  const out = [];
  for (const p of points) {
    out.push('p:' + p.x + ',' + p.y + ',' + Math.round(p.moveMs));
    if (p.action === 'click') out.push('c:0');
    else if (p.action === 'dclick') out.push('dc:0');
    else if (p.action === 'rclick') out.push('c:1');
    if (p.wait > 0) out.push('w:' + Math.round(p.wait));
  }
  return out.join(';');
}

// ---------- Clase principal ----------
class Cheats {
  constructor() {
    this.file = path.join(app.getPath('userData'), 'cheats.json');
    this.engine = new Engine();
    this.store = this.load();
    this.store.universal = cleanUniversal(this.store.universal);
    this.uRuntime = { dpiIndex: this.store.universal.dpi.active, bounces: 0 };
    this.loadClicks();
    this.issues = {};
    this.runtime = { auto: false, runs: [], sniper: false, crosshairVisible: false };
    this.registered = [];
    this.overlay = null;
    this.win = null;
    this.parent = null;

    this.engine.on('status', () => { this.apply(); });
    this.engine.on('auto', (on) => { this.runtime.auto = on; this.push(); });
    this.engine.on('run', (id, on) => {
      const set = new Set(this.runtime.runs);
      on ? set.add(id) : set.delete(id);
      this.runtime.runs = [...set];
      this.push();
    });
    this.engine.on('runtime-reset', () => { this.runtime.auto = false; this.runtime.runs = []; this.runtime.sniper = false; this.push(); });
    this.engine.on('sniper', (on) => { this.runtime.sniper = on; this.push(); });
    this.engine.on('rec', (ev) => { if (this.win && !this.win.isDestroyed()) this.win.webContents.send('cheats:rec', ev); });
    this.engine.on('recording', (on) => { this.recording = on; if (this.win && !this.win.isDestroyed()) this.win.webContents.send('cheats:recording', on); });
    this.engine.on('clicks', (arr) => this.onClicks(arr));
    this.engine.on('dpistage', (i) => {
      this.uRuntime.dpiIndex = i;
      const u = this.store.universal; if (u.dpi.active !== i) { u.dpi.active = i; this.save(); }
      this.pushUniversal();
    });
    this.engine.on('bounce', (b) => { this.uRuntime.bounces = b.total; this.pushUniversal(); });
    this.engine.on('engine-error', (msg) => { this.lastError = msg; this.push(); });

    this.ipc();
  }

  load() {
    let data = null;
    try { data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch {}
    const store = { version: 1, active: 'general', master: true, panicKey: 'Ctrl+Alt+X', meta: [], profiles: {}, sensBackup: null };
    store.meta = BUILTIN_PROFILES.map((p) => ({ ...p, icon: { gaming: 'gamepad', fps: 'target', minecraft: 'cube', general: 'monitor', custom: 'star', fortnite: 'bolt', valorant: 'crosshair', cs2: 'sword', cod: 'flame', apex: 'shield', roblox: 'rapid' }[p.id] }));
    if (data && Array.isArray(data.meta)) {
      for (const m of data.meta) {
        const b = store.meta.find((x) => x.id === m.id);
        if (b) { b.name = str(m.name, 30) || b.name; b.icon = oneOf(m.icon, PROFILE_ICONS, b.icon); continue; }
        if (!m || typeof m.id !== 'string' || !/^u_[a-z0-9]{4,12}$/.test(m.id) || store.meta.length >= 20) continue;
        store.meta.push({ id: m.id, name: str(m.name, 30) || 'Perfil', icon: oneOf(m.icon, PROFILE_ICONS, 'bolt'), builtin: false });
      }
    }
    if (data && typeof data === 'object') {
      store.active = oneOf(data.active, store.meta.map((p) => p.id), 'general');
      store.master = data.master !== false;
      store.panicKey = str(data.panicKey, 40) || 'Ctrl+Alt+X';
      store.sensBackup = data.sensBackup && typeof data.sensBackup.speed === 'number' ? data.sensBackup : null;
      store.universal = data.universal;
    }
    for (const m of store.meta) {
      const saved = data && data.profiles && data.profiles[m.id];
      store.profiles[m.id] = saved ? cleanProfile(saved) : defaultProfile(m.id);
    }
    return store;
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.store, null, 1));
      fs.renameSync(tmp, this.file);
    } catch (e) { this.lastError = 'No se pudo guardar: ' + e.message; }
  }

  start(parentWindow) {
    this.parent = parentWindow;
    this.engine.start();
    this.apply();
  }

  profile() { return this.store.profiles[this.store.active]; }

  // ---------- Aplicar configuración ----------
  apply() {
    if (this.paused) return;
    // 1) Limpiar todo lo activo
    for (const acc of this.registered) { try { globalShortcut.unregister(acc); } catch {} }
    this.registered = [];
    const eng = this.engine;
    const engineOk = eng.available();
    if (engineOk) { eng.send({ cmd: 'stopall' }); eng.send({ cmd: 'clear' }); }
    this.runtime.auto = false;
    this.runtime.runs = [];

    const p = this.profile();
    const issues = {};
    const used = new Map(); // gatillo -> nombre de herramienta
    const st = eng.status;
    const engineMsg = st.state === 'unsupported' ? st.error
      : st.state === 'starting' ? 'El motor de entrada se está iniciando…'
      : st.state === 'error' ? (st.error || 'El motor de entrada no está disponible.')
      : null;

    const key = (acc) => String(acc || '').replace(/\s+/g, '').toUpperCase();
    const claim = (id, label, trig) => {
      const k = key(trig);
      if (!k) { issues[id] = { type: 'config', msg: 'Falta asignar un atajo o botón.' }; return false; }
      if (used.has(k)) { issues[id] = { type: 'conflict', msg: 'Conflicto: ' + trig + ' ya lo usa ' + used.get(k) + '.' }; return false; }
      used.set(k, label);
      return true;
    };
    const needEngine = (id) => {
      if (engineMsg) { issues[id] = { type: st.state === 'starting' ? 'starting' : 'incompatible', msg: engineMsg }; return false; }
      return true;
    };
    const mouseOk = (id, btn) => {
      const need = btn === 'M' ? 3 : 5;
      if (st.buttons && st.buttons < need) {
        issues[id] = { type: 'incompatible', msg: 'Tu mouse reporta ' + st.buttons + ' botones: no tiene el botón ' + btnName(btn) + '.' };
        return false;
      }
      if (!st.hook) { issues[id] = { type: 'incompatible', msg: 'No se pudo activar la detección de botones del mouse.' }; return false; }
      return true;
    };
    const hotkey = (id, label, acc, fn) => {
      if (!claim(id, label, acc)) return false;
      let ok = false;
      try { ok = globalShortcut.register(acc, fn); } catch { ok = false; }
      if (!ok) { issues[id] = { type: 'conflict', msg: 'El atajo ' + acc + ' no es válido o lo usa otro programa.' }; return false; }
      this.registered.push(acc);
      return true;
    };

    // Tecla de pánico: siempre activa
    hotkey('panic', 'Tecla de pánico', this.store.panicKey, () => this.setMaster(!this.store.master));

    // Mi mouse · modo universal (funciona con cualquier mouse y no depende de CHEATS)
    const U = this.store.universal;
    const uIssues = {};
    if (engineOk) {
      eng.send({ cmd: 'debounce', l: U.debounce.enabled ? U.debounce.ms : 0, r: U.debounce.enabled && !U.debounce.leftOnly ? U.debounce.ms : 0, m: 0 });
      const speeds = U.dpi.stages.map((v) => nearestSpeed(v / U.dpi.realDpi));
      if (U.dpi.enabled) {
        const send = () => { eng.send({ cmd: 'sens', speed: speeds[Math.min(U.dpi.active, speeds.length - 1)], precision: false, scroll: 0, dbl: 0, persist: true }); eng.send({ cmd: 'dpistages', speeds: speeds.join(','), active: Math.min(U.dpi.active, speeds.length - 1) }); };
        if (!this.store.sensBackup) { eng.once('sens', (s) => { if (!this.store.sensBackup) { this.store.sensBackup = s; this.save(); } send(); }); eng.send({ cmd: 'getsens' }); }
        else send();
      } else {
        eng.send({ cmd: 'dpistages', speeds: '', active: 0 });
      }
      for (const b of ['M', 'X1', 'X2']) {
        const a = U.buttons[b];
        if (a.action === 'default') continue;
        const id = 'u:' + b;
        if (!mouseOk(id, b)) { uIssues[id] = issues[id]; delete issues[id]; continue; }
        if (!claim(id, 'Mi mouse (' + b + ')', b)) { uIssues[id] = issues[id]; delete issues[id]; continue; }
        if (a.action.startsWith('dpi-')) {
          if (!U.dpi.enabled) { uIssues[id] = { type: 'config', msg: 'Activa el DPI virtual para usar este botón.' }; continue; }
          eng.send({ cmd: 'bind', id, btn: BTN[b], kind: 'dpi', block: true, out: 0, cps: 1, steps: '', mode: { 'dpi-next': 'next', 'dpi-up': 'up', 'dpi-down': 'down' }[a.action], speed: 0 });
        } else {
          const steps = a.action === 'key' ? 'k:' + a.vk : a.action === 'disabled' ? 'w:0' : UNIVERSAL_ACTIONS[a.action];
          eng.send({ cmd: 'bind', id, btn: BTN[b], kind: 'macro', block: true, out: 0, cps: 1, steps, mode: 'once', speed: 0 });
        }
      }
    } else if (st.state !== 'starting') {
      uIssues.engine = { type: 'incompatible', msg: engineMsg || 'El motor de entrada no está disponible.' };
    }
    this.uIssues = uIssues;

    if (!this.store.master) {
      this.updateOverlay(null);
      if (!U.dpi.enabled) this.restoreSensitivity();
      this.issues = issues;
      this.push();
      return;
    }

    // Sensibilidad (perfil). Si el DPI virtual de Mi mouse está activo, manda él.
    if (p.sensitivity.enabled && U.dpi.enabled) {
      issues.sensitivity = { type: 'config', msg: 'La velocidad la controla el DPI virtual de Mi mouse. Desactívalo allí para usar la de este perfil.' };
    } else if (p.sensitivity.enabled && needEngine('sensitivity')) {
      if (!this.store.sensBackup) {
        // Guardar la sensibilidad original antes de cambiarla (una sola vez)
        eng.once('sens', (s) => {
          if (!this.store.sensBackup) { this.store.sensBackup = s; this.save(); }
          eng.send({ cmd: 'sens', speed: p.sensitivity.speed, precision: p.sensitivity.precision, scroll: p.sensitivity.scroll, dbl: p.sensitivity.doubleClick, persist: true });
        });
        eng.send({ cmd: 'getsens' });
      } else {
        eng.send({ cmd: 'sens', speed: p.sensitivity.speed, precision: p.sensitivity.precision, scroll: p.sensitivity.scroll, dbl: p.sensitivity.doubleClick, persist: true });
      }
    } else if (!p.sensitivity.enabled && !U.dpi.enabled) {
      this.restoreSensitivity();
    }

    // Botón sniper
    if (p.sniper.enabled && needEngine('sniper') && mouseOk('sniper', p.sniper.trigger) && claim('sniper', 'Botón sniper', p.sniper.trigger)) {
      eng.send({ cmd: 'bind', id: 'sniper', btn: BTN[p.sniper.trigger], kind: 'sniper', block: true, out: 0, cps: 1, steps: '', mode: '', speed: p.sniper.speed });
    }

    // Rapid fire
    if (p.rapidfire.enabled && needEngine('rapidfire') && mouseOk('rapidfire', p.rapidfire.trigger) && claim('rapidfire', 'Rapid Fire', p.rapidfire.trigger)) {
      eng.send({ cmd: 'bind', id: 'rapidfire', btn: BTN[p.rapidfire.trigger], kind: 'rapid', block: p.rapidfire.block, out: BTN[p.rapidfire.output], cps: p.rapidfire.cps, steps: '', mode: '', speed: 0 });
    }

    // Auto clicker
    if (p.autoclicker.enabled && needEngine('autoclicker')) {
      hotkey('autoclicker', 'Auto Clicker', p.autoclicker.hotkey, () => this.toggleAuto());
    }

    // Mira
    if (p.crosshair.enabled) {
      if (p.crosshair.hotkey) hotkey('crosshair', 'Mira', p.crosshair.hotkey, () => this.toggleCrosshair());
      if (!this.crosshairHidden) this.updateOverlay(p.crosshair); else this.updateOverlay(null);
    } else {
      this.crosshairHidden = false;
      this.updateOverlay(null);
    }

    // Macros
    for (const m of p.macros) {
      const id = 'macro:' + m.id;
      if (!m.enabled) continue;
      if (!m.steps.length) { issues[id] = { type: 'config', msg: 'La macro no tiene pasos.' }; continue; }
      if (!needEngine(id)) continue;
      const steps = macroSteps(m.steps);
      if (m.triggerType === 'mouse') {
        if (mouseOk(id, m.button) && claim(id, 'Macro "' + m.name + '"', m.button)) {
          eng.send({ cmd: 'bind', id, btn: BTN[m.button], kind: 'macro', block: m.block, out: 0, cps: 1, steps, mode: m.mode, speed: 0 });
        }
      } else {
        hotkey(id, 'Macro "' + m.name + '"', m.hotkey, () => {
          if (m.mode === 'toggle' && this.runtime.runs.includes(id)) eng.send({ cmd: 'stoprun', id });
          else eng.send({ cmd: 'run', id, steps, repeat: m.mode === 'toggle' ? 0 : 1 });
        });
      }
    }

    // Secuencias
    for (const q of p.sequences) {
      const id = 'seq:' + q.id;
      if (!q.enabled) continue;
      if (!q.points.length) { issues[id] = { type: 'config', msg: 'La secuencia no tiene puntos.' }; continue; }
      if (!needEngine(id)) continue;
      const steps = sequenceSteps(q.points);
      hotkey(id, 'Secuencia "' + q.name + '"', q.hotkey, () => {
        if (this.runtime.runs.includes(id)) eng.send({ cmd: 'stoprun', id });
        else eng.send({ cmd: 'run', id, steps, repeat: q.repeat });
      });
    }

    // Atajos
    for (const x of p.shortcuts) {
      const id = 'sc:' + x.id;
      if (!x.enabled) continue;
      if (x.action === 'type' && !needEngine(id)) continue;
      if ((x.action === 'open' || x.action === 'url' || x.action === 'type') && !x.value) { issues[id] = { type: 'config', msg: 'Falta el valor de la acción.' }; continue; }
      if (x.action === 'url' && !/^https?:\/\//i.test(x.value)) { issues[id] = { type: 'config', msg: 'La URL debe empezar con http:// o https://' }; continue; }
      if (x.action === 'profile' && !this.store.profiles[x.value]) { issues[id] = { type: 'config', msg: 'Elige un perfil válido.' }; continue; }
      hotkey(id, 'Atajo "' + x.name + '"', x.hotkey, () => this.runShortcut(x));
    }

    this.issues = issues;
    this.push();
  }

  pauseInputs(on) {
    if (on) {
      if (this.paused) return;
      this.paused = true;
      for (const acc of this.registered) { try { globalShortcut.unregister(acc); } catch {} }
      this.registered = [];
      if (this.engine.available()) { this.engine.send({ cmd: 'stopall' }); this.engine.send({ cmd: 'clear' }); }
    } else if (this.paused) {
      this.paused = false;
      this.apply();
    }
  }

  // ---------- Contador de clics ----------
  loadClicks() {
    const file = path.join(app.getPath('userData'), 'clicks.json');
    let d = {};
    try { d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
    const arr = (a) => (Array.isArray(a) && a.length === 6 ? a.map((n) => Math.max(0, Number(n) || 0)) : [0, 0, 0, 0, 0, 0]);
    this.clicks = { file, total: arr(d.total), days: {}, session: [0, 0, 0, 0, 0, 0], last: null, recent: [], cps: 0, best: Number(d.best) || 0, since: d.since || new Date().toISOString().slice(0, 10) };
    if (d.days && typeof d.days === 'object') for (const [k, v] of Object.entries(d.days)) if (/^\d{4}-\d{2}-\d{2}$/.test(k)) this.clicks.days[k] = arr(v);
  }

  today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  onClicks(arr) {
    const c = this.clicks;
    const last = c.last || [0, 0, 0, 0, 0, 0];
    // Si el motor se reinició, sus contadores vuelven a 0
    const delta = arr.map((v, i) => (v >= last[i] ? v - last[i] : v));
    c.last = arr;
    const day = this.today();
    c.days[day] = c.days[day] || [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6; i++) { c.total[i] += delta[i]; c.session[i] += delta[i]; c.days[day][i] += delta[i]; }
    const phys = delta[0] + delta[1] + delta[2] + delta[3] + delta[4];
    const now = Date.now();
    if (phys) c.recent.push([now, phys]);
    this.tickCps();
    this.saveClicksSoon();
    this.pushClicks();
  }

  tickCps() {
    const c = this.clicks, now = Date.now();
    c.recent = c.recent.filter(([t]) => t > now - 1000);
    c.cps = c.recent.reduce((a, [, n]) => a + n, 0);
    if (c.cps > c.best) c.best = c.cps;
    clearTimeout(this.cpsTimer);
    if (c.recent.length) this.cpsTimer = setTimeout(() => { this.tickCps(); this.pushClicks(); }, 300);
  }

  clickState() {
    const c = this.clicks;
    return { today: c.days[this.today()] || [0, 0, 0, 0, 0, 0], session: c.session, total: c.total, cps: c.cps, best: c.best, since: c.since };
  }

  universalState() {
    const U = this.store.universal;
    return {
      settings: U, issues: this.uIssues || {}, runtime: this.uRuntime,
      effective: U.dpi.stages.map((v) => { const sp = nearestSpeed(v / U.dpi.realDpi); return { wanted: v, speed: sp, effective: Math.round(U.dpi.realDpi * SPEED_MULT[sp]) }; }),
      engine: this.engine.status,
    };
  }

  pushUniversal() {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('mouse:universal', this.universalState());
  }

  pushClicks() {
    if (this.onChange) this.onChange();
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('cheats:clicks', this.clickState());
  }

  saveClicksSoon(force) {
    const write = () => {
      const c = this.clicks;
      const keep = Object.keys(c.days).sort().slice(-60);
      const days = {}; keep.forEach((k) => { days[k] = c.days[k]; });
      c.days = days;
      try { fs.writeFileSync(c.file, JSON.stringify({ total: c.total, days, best: c.best, since: c.since })); } catch {}
    };
    if (force) { clearTimeout(this.clickSaveTimer); this.clickSaveTimer = null; write(); return; }
    if (this.clickSaveTimer) return;
    this.clickSaveTimer = setTimeout(() => { this.clickSaveTimer = null; write(); }, 10000);
  }

  restoreSensitivity() {
    const b = this.store.sensBackup;
    if (!b || !this.engine.available()) return;
    this.engine.send({ cmd: 'sens', speed: b.speed, precision: b.precision, scroll: b.scroll || 3, dbl: b.doubleClick || 500, persist: true });
    this.store.sensBackup = null;
    this.save();
  }

  toggleAuto() {
    const a = this.profile().autoclicker;
    if (this.runtime.auto) this.engine.send({ cmd: 'auto', on: false, btn: 0, cps: 1, limit: 0, hold: 0 });
    else this.engine.send({ cmd: 'auto', on: true, btn: BTN[a.button], cps: a.cps, limit: a.limit, hold: a.hold });
  }

  toggleCrosshair() {
    this.crosshairHidden = !this.crosshairHidden;
    this.updateOverlay(this.crosshairHidden ? null : this.profile().crosshair);
    this.push();
  }

  runShortcut(x) {
    switch (x.action) {
      case 'toggle-autoclicker':
        if (this.profile().autoclicker.enabled && this.engine.available()) this.toggleAuto();
        break;
      case 'toggle-crosshair':
        if (this.profile().crosshair.enabled) this.toggleCrosshair();
        break;
      case 'profile': this.setActive(x.value); break;
      case 'open': shell.openPath(x.value); break;
      case 'url': shell.openExternal(x.value); break;
      case 'type': this.engine.send({ cmd: 'type', text: x.value }); break;
      case 'stop-all': this.engine.send({ cmd: 'stopall' }); break;
    }
  }

  setActive(id) {
    if (!this.store.profiles[id] || id === this.store.active) return;
    this.store.active = id;
    this.crosshairHidden = false;
    this.save();
    this.apply();
  }

  setMaster(on) {
    this.store.master = !!on;
    this.save();
    this.apply();
  }

  // ---------- Mira superpuesta ----------
  updateOverlay(cfg) {
    if (!cfg) {
      if (this.overlay && !this.overlay.isDestroyed()) { this.overlay.destroy(); }
      this.overlay = null;
      this.runtime.crosshairVisible = false;
      return;
    }
    // Ventana pequeña solo alrededor de la mira (no a pantalla completa): casi no le cuesta nada a la GPU
    const d = screen.getPrimaryDisplay();
    const half = Math.ceil((cfg.size + cfg.gap + cfg.thickness * 2 + 8) * 2 + 6);
    const box = Math.max(48, Math.min(400, half * 2));
    const bounds = {
      x: Math.round(d.bounds.x + d.bounds.width / 2 - box / 2 + cfg.offsetX),
      y: Math.round(d.bounds.y + d.bounds.height / 2 - box / 2 + cfg.offsetY),
      width: box, height: box,
    };
    const send = { ...cfg, offsetX: 0, offsetY: 0 };
    if (!this.overlay || this.overlay.isDestroyed()) {
      this.overlay = new BrowserWindow({
        ...bounds,
        transparent: true, frame: false, resizable: false, movable: false, focusable: false,
        skipTaskbar: true, hasShadow: false, alwaysOnTop: true, show: false,
        webPreferences: { preload: path.join(__dirname, 'crosshair-preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: true, spellcheck: false },
      });
      this.overlay.setIgnoreMouseEvents(true);
      this.overlay.setAlwaysOnTop(true, 'screen-saver');
      this.overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      this.overlay.loadFile(path.join(__dirname, 'crosshair.html'));
      this.overlay.webContents.once('did-finish-load', () => {
        if (this.pendingCfg && this.overlay && !this.overlay.isDestroyed()) { this.overlay.webContents.send('cfg', this.pendingCfg); this.overlay.showInactive(); }
      });
    } else {
      this.overlay.setBounds(bounds);
    }
    this.pendingCfg = send;
    if (!this.overlay.webContents.isLoading()) {
      this.overlay.webContents.send('cfg', send);
      this.overlay.showInactive();
    }
    this.runtime.crosshairVisible = true;
  }

  // ---------- Ventana CHEATS ----------
  attach(win) { this.win = win; }

  open() {
    if (!this.win || this.win.isDestroyed()) return;
    this.win.show(); this.win.focus();
    this.win.webContents.send('app:view', 'cheats');
  }

  state() {
    return {
      store: this.store,
      profiles: this.store.meta,
      icons: PROFILE_ICONS,
      defaults: TOOL_DEFAULTS,
      presets: PROFILE_PRESETS,
      issues: this.issues,
      runtime: { ...this.runtime, crosshairHidden: !!this.crosshairHidden },
      engine: this.engine.status,
      lastError: this.lastError || null,
      clicks: this.clickState(),
      platform: process.platform,
    };
  }

  push() {
    if (this.onChange) this.onChange();
    this.pushUniversal();
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('cheats:update', this.state());
  }

  ipc() {
    ipcMain.handle('cheats:state', () => this.state());
    ipcMain.handle('cheats:save-profile', (_e, id, prof) => {
      if (!this.store.profiles[id]) return this.state();
      this.store.profiles[id] = cleanProfile(prof);
      this.save();
      if (id === this.store.active) this.apply();
      return this.state();
    });
    ipcMain.handle('cheats:set-active', (_e, id) => { this.setActive(id); return this.state(); });
    ipcMain.handle('cheats:set-master', (_e, on) => { this.setMaster(on); return this.state(); });
    ipcMain.handle('cheats:set-panic', (_e, acc) => {
      if (typeof acc === 'string' && acc) { this.store.panicKey = acc.slice(0, 40); this.save(); this.apply(); }
      return this.state();
    });
    ipcMain.handle('cheats:copy-profile', (_e, from, to) => {
      if (this.store.profiles[from] && this.store.profiles[to] && from !== to) {
        this.store.profiles[to] = clone(this.store.profiles[from]);
        this.save();
        if (to === this.store.active) this.apply();
      }
      return this.state();
    });
    ipcMain.handle('cheats:reset-profile', (_e, id) => {
      if (this.store.profiles[id]) {
        this.store.profiles[id] = defaultProfile(id);
        this.save();
        if (id === this.store.active) this.apply();
      }
      return this.state();
    });
    ipcMain.handle('cheats:create-profile', (_e, name, icon, from) => {
      if (this.store.meta.length >= 20) return this.state();
      const id = 'u_' + uid();
      this.store.meta.push({ id, name: str(name, 30) || 'Nuevo perfil', icon: oneOf(icon, PROFILE_ICONS, 'bolt'), builtin: false });
      this.store.profiles[id] = this.store.profiles[from] ? clone(this.store.profiles[from]) : defaultProfile('custom');
      this.save();
      this.setActive(id);
      return this.state();
    });
    ipcMain.handle('cheats:edit-profile', (_e, id, name, icon) => {
      const m = this.store.meta.find((x) => x.id === id);
      if (m) { m.name = str(name, 30) || m.name; m.icon = oneOf(icon, PROFILE_ICONS, m.icon); this.save(); this.push(); }
      return this.state();
    });
    ipcMain.handle('cheats:delete-profile', (_e, id) => {
      const m = this.store.meta.find((x) => x.id === id);
      if (m && !m.builtin) {
        this.store.meta = this.store.meta.filter((x) => x.id !== id);
        delete this.store.profiles[id];
        // quitar atajos que apuntaban a este perfil
        for (const p of Object.values(this.store.profiles)) p.shortcuts.forEach((x) => { if (x.action === 'profile' && x.value === id) x.enabled = false; });
        if (this.store.active === id) this.store.active = 'general';
        this.save();
        this.apply();
      }
      return this.state();
    });
    ipcMain.handle('cheats:cursor', () => this.engine.cursor());
    ipcMain.handle('mouse:universal-get', () => this.universalState());
    ipcMain.handle('mouse:universal-set', (_e, patch) => {
      const cur = this.store.universal;
      const merged = { ...cur, ...(patch || {}) };
      if (patch && patch.buttons) merged.buttons = { ...cur.buttons, ...patch.buttons };
      this.store.universal = cleanUniversal(merged);
      this.save();
      this.apply();
      return this.universalState();
    });
    ipcMain.handle('mouse:devices', async () => {
      if (this.miceCache && Date.now() - this.miceCache.t < 60000) return this.miceCache.list;
      const list = await listWindowsMice();
      this.miceCache = { t: Date.now(), list };
      return list;
    });
    ipcMain.handle('cheats:reset-clicks', (_e, scope) => {
      const z = () => [0, 0, 0, 0, 0, 0];
      if (scope === 'session') this.clicks.session = z();
      if (scope === 'today') this.clicks.days[this.today()] = z();
      if (scope === 'all') { this.clicks.total = z(); this.clicks.days = {}; this.clicks.session = z(); this.clicks.best = 0; this.clicks.since = this.today(); }
      this.saveClicksSoon(true);
      this.pushClicks();
      return this.clickState();
    });
    // Pausa atajos y botones mientras se asigna una tecla o se graba una macro
    ipcMain.handle('cheats:capture', (_e, on) => { this.pauseInputs(!!on); return true; });
    ipcMain.handle('cheats:record', (_e, on) => {
      if (!this.engine.available()) return false;
      this.pauseInputs(!!on);
      this.engine.send({ cmd: 'record', on: !!on });
      return true;
    });
    ipcMain.handle('cheats:test-run', (_e, kind, id) => {
      const p = this.profile();
      if (!this.engine.available()) return false;
      if (kind === 'macro') {
        const m = p.macros.find((x) => x.id === id);
        if (!m || !m.steps.length) return false;
        this.engine.send({ cmd: 'run', id: 'test:' + id, steps: macroSteps(m.steps), repeat: 1 });
      } else if (kind === 'sequence') {
        const q = p.sequences.find((x) => x.id === id);
        if (!q || !q.points.length) return false;
        this.engine.send({ cmd: 'run', id: 'test:' + id, steps: sequenceSteps(q.points), repeat: 1 });
      }
      return true;
    });
    ipcMain.handle('cheats:stop-all', () => { this.engine.send({ cmd: 'stopall' }); return true; });
    ipcMain.handle('cheats:toggle-auto', () => { if (this.profile().autoclicker.enabled && this.engine.available()) this.toggleAuto(); return true; });
    ipcMain.handle('cheats:relaunch-admin', () => {
      if (process.platform !== 'win32') return false;
      const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
      const cmd = "Start-Process -FilePath '" + exe.replace(/'/g, "''") + "' -Verb RunAs";
      const p = spawn('powershell.exe', ['-NoProfile', '-Command', cmd], { windowsHide: true, detached: true, stdio: 'ignore' });
      p.on('exit', (code) => { if (code === 0) { this.shutdown(); app.exit(0); } });
      return true;
    });
    ipcMain.handle('cheats:open-panel', () => { if (this.parent && !this.parent.isDestroyed()) this.parent.focus(); return true; });
  }

  shutdown() {
    try { this.saveClicksSoon(true); } catch {}
    try { globalShortcut.unregisterAll(); } catch {}
    if (this.engine.available()) {
      const b = this.store.sensBackup;
      if (b) { this.engine.send({ cmd: 'sens', speed: b.speed, precision: b.precision, scroll: b.scroll || 3, dbl: b.doubleClick || 500, persist: true }); this.store.sensBackup = null; this.save(); }
      this.engine.send({ cmd: 'stopall' });
    }
    this.engine.stop();
  }
}

// Mouse que Windows reconoce (también genéricos, sin marca ni drivers)
function listWindowsMice() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    const ps = "Get-CimInstance Win32_PointingDevice | Select-Object Name,Manufacturer,DeviceID,NumberOfButtons,Status | ConvertTo-Json -Compress";
    const { execFile } = require('child_process');
    execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 15000 }, (err, out) => {
      if (err) return resolve([]);
      try {
        let list = JSON.parse(out || '[]'); if (!Array.isArray(list)) list = [list];
        resolve(list.map((m) => {
          const id = String(m.DeviceID || '');
          const vid = (id.match(/VID_([0-9A-F]{4})/i) || [])[1] || null, pid = (id.match(/PID_([0-9A-F]{4})/i) || [])[1] || null;
          const bus = /^HID\\/i.test(id) || /USB/i.test(id) ? (/BTH|BLUETOOTH|{00001124/i.test(id) ? 'Bluetooth' : 'USB') : /ACPI|PS2|I8042/i.test(id) ? 'Touchpad / PS2' : 'Otro';
          return { name: m.Name || 'Mouse', maker: m.Manufacturer || '', vid, pid, bus, buttons: m.NumberOfButtons || null, ok: m.Status === 'OK' };
        }));
      } catch { resolve([]); }
    });
  });
}

function btnName(b) { return { M: 'central (rueda)', X1: 'lateral 1 (atrás)', X2: 'lateral 2 (adelante)' }[b] || b; }

module.exports = { Cheats, cleanProfile, macroSteps, sequenceSteps, TOOL_DEFAULTS, BUILTIN_PROFILES };
