// Puente Node <-> motor de entrada (PowerShell + C#).
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const path = require('path');
const readline = require('readline');

const BTN = { L: 0, R: 1, M: 2, X1: 3, X2: 4 };

class Engine extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.ready = false;
    this.queue = [];
    this.restarts = 0;
    this.status = { state: 'stopped', buttons: 0, admin: false, hook: false, error: null };
  }

  scriptDir() {
    // Dentro del paquete los archivos del motor quedan fuera del .asar
    return path.join(__dirname, 'engine').replace('app.asar', 'app.asar.unpacked');
  }

  start() {
    if (this.proc) return;
    if (process.platform !== 'win32') {
      this.setStatus({ state: 'unsupported', error: 'El motor de entrada solo funciona en Windows.' });
      return;
    }
    this.setStatus({ state: 'starting', error: null });
    const fs = require('fs');
    const exe = path.join(this.scriptDir(), 'FPSmouseEngine.exe');
    // Motor propio (liviano). Si falla, se usa la versión con PowerShell.
    const useExe = !this.forcePs && fs.existsSync(exe);
    let proc;
    try {
      proc = useExe
        ? spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
        : spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(this.scriptDir(), 'engine.ps1')], {
          windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
        });
      this.usingExe = useExe;
    } catch (e) {
      if (useExe) { this.forcePs = true; this.proc = null; this.start(); return; }
      this.setStatus({ state: 'error', error: 'No se pudo iniciar PowerShell: ' + e.message });
      return;
    }
    this.proc = proc;
    proc.stdin.setDefaultEncoding('utf8');
    readline.createInterface({ input: proc.stdout }).on('line', (l) => this.onLine(l.trim()));
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr = (stderr + d).slice(-600); });
    proc.on('error', (e) => {
      if (useExe && !this.forcePs) { this.forcePs = true; this.proc = null; this.ready = false; this.start(); return; }
      this.setStatus({ state: 'error', error: e.message });
    });
    proc.on('exit', (code) => {
      this.proc = null;
      const wasReady = this.ready;
      this.ready = false;
      if (useExe && !wasReady && !this.stopping && !this.forcePs) { this.forcePs = true; this.start(); return; }
      this.emit('runtime-reset');
      if (this.stopping) return;
      if (code === 2) { this.setStatus({ state: 'error' }); return; } // error de compilación: no reintentar
      if (this.restarts < 3) {
        this.restarts++;
        this.setStatus({ state: 'starting', error: 'El motor se reinició (' + this.restarts + '/3)' });
        setTimeout(() => this.start(), 800 * this.restarts);
      } else {
        this.setStatus({ state: 'error', error: 'El motor se cerró inesperadamente. ' + stderr.trim() });
      }
    });
  }

  onLine(line) {
    if (!line) return;
    const [kind, ...rest] = line.split(' ');
    if (kind === 'ready') {
      const kv = Object.fromEntries(rest.map((p) => p.split('=')));
      this.ready = true;
      this.restarts = 0;
      this.setStatus({ state: 'ready', buttons: +kv.buttons || 0, admin: kv.admin === '1', hook: kv.hook === '1', swapped: kv.swapped === '1', error: kv.hook === '1' ? null : 'No se pudo instalar la detección de botones.' });
      const q = this.queue; this.queue = [];
      q.forEach((c) => this.send(c));
      this.emit('ready');
    } else if (kind === 'err') {
      const msg = rest.join(' ');
      if (msg.startsWith('compile')) this.setStatus({ state: 'error', error: 'Error al compilar el motor: ' + msg.slice(8) });
      this.emit('engine-error', msg);
    } else if (kind === 'auto') {
      this.emit('auto', rest[0] === '1');
    } else if (kind === 'run') {
      this.emit('run', rest[0], rest[1] === '1');
    } else if (kind === 'sniper') {
      this.emit('sniper', rest[0] === '1');
    } else if (kind === 'cursor') {
      this.emit('cursor', { x: +rest[0], y: +rest[1] });
    } else if (kind === 'cursors') {
      const map = {};
      Buffer.from(rest[0] || '', 'base64').toString('utf8').split('|').forEach((p) => { const i = p.indexOf('='); if (i > 0) map[p.slice(0, i)] = p.slice(i + 1); });
      this.emit('cursors', map);
    } else if (kind === 'cursorsset') {
      this.emit('cursorsset');
    } else if (kind === 'dpistage') {
      this.emit('dpistage', +rest[0]);
    } else if (kind === 'bounce') {
      this.emit('bounce', { button: +rest[0], total: +rest[1] });
    } else if (kind === 'clicks') {
      this.emit('clicks', rest.map(Number));
    } else if (kind === 'rec') {
      // rec k VK down t   |   rec m B down t x y
      this.emit('rec', { dev: rest[0], code: +rest[1], down: rest[2] === '1', t: +rest[3] });
    } else if (kind === 'recording') {
      this.emit('recording', rest[0] === '1');
    } else if (kind === 'sens') {
      this.emit('sens', { speed: +rest[0], precision: rest[1] === '1', scroll: +rest[2] || 3, doubleClick: +rest[3] || 500 });
    }
  }

  setStatus(patch) {
    this.status = { ...this.status, ...patch };
    this.emit('status', this.status);
  }

  send(cmd) {
    if (!this.proc) return false;
    if (!this.ready) { this.queue.push(cmd); return true; }
    try { this.proc.stdin.write(JSON.stringify(cmd) + '\n'); return true; } catch { return false; }
  }

  available() { return this.status.state === 'ready'; }

  cursor(timeoutMs = 2000) {
    return new Promise((resolve) => {
      if (!this.available()) return resolve(null);
      const t = setTimeout(() => { this.off('cursor', on); resolve(null); }, timeoutMs);
      const on = (p) => { clearTimeout(t); resolve(p); };
      this.once('cursor', on);
      this.send({ cmd: 'cursor' });
    });
  }

  stop() {
    this.stopping = true;
    if (this.proc) {
      try { this.proc.stdin.write(JSON.stringify({ cmd: 'quit' }) + '\n'); } catch {}
      const p = this.proc;
      setTimeout(() => { try { p.kill(); } catch {} }, 700);
    }
  }
}

module.exports = { Engine, BTN };
