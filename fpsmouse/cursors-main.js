// Punteros de FPSmouse (proceso principal): biblioteca, importar/exportar packs y aplicarlos en Windows.
const { app, ipcMain, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROLE_ORDER = ['Arrow', 'Help', 'AppStarting', 'Wait', 'Crosshair', 'IBeam', 'NWPen', 'No', 'SizeNS', 'SizeWE', 'SizeNWSE', 'SizeNESW', 'SizeAll', 'UpArrow', 'Hand'];
// Nombres que usan los packs (.inf y nombres de archivo) -> rol de Windows
const ALIASES = {
  Arrow: ['arrow', 'pointer', 'normal', 'default', 'select', 'cursor', 'normal select', 'flecha', 'puntero'],
  Help: ['help', 'helpsel', 'help select', 'ayuda'],
  AppStarting: ['appstarting', 'work', 'working', 'background', 'busy_l', 'working in background', 'segundo plano'],
  Wait: ['wait', 'busy', 'loading', 'ocupado'],
  Crosshair: ['crosshair', 'cross', 'precision', 'precision select', 'precisión'],
  IBeam: ['ibeam', 'text', 'beam', 'text select', 'texto'],
  NWPen: ['nwpen', 'pen', 'handwriting', 'hand writing'],
  No: ['no', 'unavailable', 'unavail', 'not allowed', 'forbidden'],
  SizeNS: ['sizens', 'vert', 'vertical', 'ns', 'vertical resize'],
  SizeWE: ['sizewe', 'horz', 'horizontal', 'ew', 'we', 'horizontal resize'],
  SizeNWSE: ['sizenwse', 'dgn1', 'diagonal1', 'nwse', 'diagonal resize 1'],
  SizeNESW: ['sizenesw', 'dgn2', 'diagonal2', 'nesw', 'diagonal resize 2'],
  SizeAll: ['sizeall', 'move', 'all', 'size all'],
  UpArrow: ['uparrow', 'alternate', 'alt', 'up', 'alternate select'],
  Hand: ['hand', 'link', 'linkselect', 'link select', 'enlace'],
};

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const safeName = (s) => String(s || 'Puntero').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 40) || 'Puntero';

// ---------- ZIP mínimo (leer y escribir) ----------
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('El archivo .zip no es válido');
  const n = buf.readUInt16LE(eocd + 10), cdOff = buf.readUInt32LE(eocd + 16);
  const out = [];
  let p = cdOff;
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + elen + clen;
    if (name.endsWith('/')) continue;
    const lnl = buf.readUInt16LE(lho + 26), lel = buf.readUInt16LE(lho + 28);
    const data = buf.slice(lho + 30 + lnl + lel, lho + 30 + lnl + lel + csize);
    let content;
    if (method === 0) content = data;
    else if (method === 8) content = zlib.inflateRawSync(data);
    else continue;
    if (content.length > 20 * 1024 * 1024) continue;
    out.push({ name, data: content });
  }
  return out;
}

function writeZip(entries) {
  const locals = [], centrals = [];
  let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = zlib.deflateRawSync(e.data);
    const crc = crc32(e.data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(e.data.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(e.data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, name, data); centrals.push(ch, name);
    off += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

// ---------- Detectar qué archivo es cada puntero ----------
function parseInf(text) {
  // [Strings] var = "archivo.cur"
  const strings = {};
  let section = '';
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const l = raw.replace(/;.*$/, '').trim();
    if (!l) continue;
    const sec = l.match(/^\[(.+)\]$/); if (sec) { section = sec[1].toLowerCase(); continue; }
    if (section === 'strings') { const m = l.match(/^([^=]+?)\s*=\s*"?([^"]*)"?$/); if (m) strings[m[1].trim().toLowerCase()] = m[2].trim(); }
  }
  // Línea del esquema con la lista ordenada de %variables%
  const map = {};
  for (const raw of lines) {
    if (!/Schemes/i.test(raw) || raw.indexOf('%') < 0) continue;
    const list = raw.split(',').slice(4).join(',').replace(/^\s*"|"\s*$/g, '');
    const items = list.split(',').map((x) => x.trim());
    if (items.length < 10) continue;
    items.forEach((it, i) => {
      const vars = [...it.matchAll(/%([^%]+)%/g)].map((m) => m[1].toLowerCase());
      const v = vars[vars.length - 1];
      const file = v && strings[v] ? strings[v] : (it.split(/[\\/]/).pop() || '');
      if (i < ROLE_ORDER.length && /\.(cur|ani)$/i.test(file)) map[ROLE_ORDER[i]] = file;
    });
    break;
  }
  // Si no había lista, usar los nombres de [Strings]
  if (!Object.keys(map).length) {
    for (const [k, v] of Object.entries(strings)) {
      if (!/\.(cur|ani)$/i.test(v)) continue;
      const role = roleFromName(k);
      if (role && !map[role]) map[role] = v;
    }
  }
  return { map, name: strings.scheme_name || strings.schemename || strings.cur_dir || null };
}

function roleFromName(name) {
  const base = String(name).toLowerCase().replace(/\.(cur|ani)$/, '').replace(/^\d+[\s._-]*/, '').replace(/[_-]+/g, ' ').trim();
  for (const [role, al] of Object.entries(ALIASES)) if (al.some((a) => base === a || base === a.replace(/ /g, ''))) return role;
  for (const [role, al] of Object.entries(ALIASES)) if (al.some((a) => a.length > 3 && base.includes(a))) return role;
  return null;
}

class Cursors {
  constructor(engine, getSettings, saveSettings) {
    this.engine = engine;
    this.getSettings = getSettings;
    this.saveSettings = saveSettings;
    this.dir = path.join(app.getPath('userData'), 'cursors');
    fs.mkdirSync(this.dir, { recursive: true });
    this.ipc();
  }

  packDir(id) { return path.join(this.dir, id.replace(/[^a-z0-9_-]/gi, '')); }

  list() {
    const out = [];
    for (const id of fs.readdirSync(this.dir)) {
      const f = path.join(this.dir, id, 'pack.json');
      try { const p = JSON.parse(fs.readFileSync(f, 'utf8')); if (p.source !== 'catalog') out.push(p); } catch {}
    }
    return out.sort((a, b) => (b.created || 0) - (a.created || 0));
  }

  savePack(meta, files) {
    // files: { Rol: { name, data(Buffer) } }
    const id = meta.id || 'p_' + uid();
    const dir = this.packDir(id);
    fs.mkdirSync(dir, { recursive: true });
    const roles = {};
    for (const [role, f] of Object.entries(files)) {
      if (!ROLE_ORDER.includes(role) || !f || !f.data) continue;
      const ext = /\.ani$/i.test(f.name) ? 'ani' : 'cur';
      const fname = role + '.' + ext;
      fs.writeFileSync(path.join(dir, fname), f.data);
      roles[role] = fname;
    }
    if (!roles.Arrow && !Object.keys(roles).length) throw new Error('El pack no tiene punteros .cur o .ani');
    const pack = { id, name: safeName(meta.name), source: meta.source || 'import', style: meta.style || null, roles, created: Date.now() };
    fs.writeFileSync(path.join(dir, 'pack.json'), JSON.stringify(pack, null, 1));
    return pack;
  }

  // Importa un .zip, .inf, carpeta o archivos sueltos .cur/.ani
  importPaths(paths) {
    const results = [];
    const loose = {};
    for (const p of paths) {
      const st = fs.statSync(p);
      if (st.isDirectory()) { results.push(this.importEntries(path.basename(p), walk(p))); continue; }
      const ext = path.extname(p).toLowerCase();
      if (ext === '.zip') results.push(this.importEntries(path.basename(p, ext), readZip(fs.readFileSync(p))));
      else if (ext === '.inf') results.push(this.importEntries(path.basename(path.dirname(p)), walk(path.dirname(p))));
      else if (ext === '.cur' || ext === '.ani') loose[path.basename(p)] = fs.readFileSync(p);
    }
    if (Object.keys(loose).length) {
      const entries = Object.entries(loose).map(([name, data]) => ({ name, data }));
      results.push(this.importEntries(Object.keys(loose).length === 1 ? path.basename(Object.keys(loose)[0], path.extname(Object.keys(loose)[0])) : 'Mis punteros', entries, true));
    }
    return results;
  }

  importEntries(name, entries, looseFiles) {
    const byName = {};
    for (const e of entries) byName[path.basename(e.name).toLowerCase()] = e;
    const files = {};
    const inf = entries.find((e) => /\.inf$/i.test(e.name));
    let packName = name;
    if (inf) {
      const parsed = parseInf(inf.data.toString('latin1'));
      if (parsed.name) packName = parsed.name;
      for (const [role, file] of Object.entries(parsed.map)) {
        const e = byName[path.basename(file).toLowerCase()];
        if (e) files[role] = { name: e.name, data: e.data };
      }
    }
    const curs = entries.filter((e) => /\.(cur|ani)$/i.test(e.name));
    for (const e of curs) {
      const role = roleFromName(path.basename(e.name));
      if (role && !files[role]) files[role] = { name: e.name, data: e.data };
    }
    // Un solo archivo suelto sin nombre reconocible: es el puntero normal
    if (!files.Arrow && curs.length && (looseFiles || !Object.keys(files).length)) {
      const e = curs.find((x) => !Object.values(files).some((f) => f.name === x.name)) || curs[0];
      files.Arrow = { name: e.name, data: e.data };
    }
    if (!Object.keys(files).length) throw new Error('No encontré punteros (.cur o .ani) en "' + name + '"');
    return this.savePack({ name: packName, source: 'import' }, files);
  }

  readRole(id, role) {
    const p = JSON.parse(fs.readFileSync(path.join(this.packDir(id), 'pack.json'), 'utf8'));
    const f = p.roles[role]; if (!f) return null;
    return fs.readFileSync(path.join(this.packDir(id), f));
  }

  async apply(pack, size) {
    if (!this.engine.available()) throw new Error('El motor de FPSmouse no está activo');
    const s = this.getSettings();
    if (!s.cursorBackup) {
      // Guardar los punteros que tenías antes, una sola vez
      s.cursorBackup = await new Promise((res) => {
        const t = setTimeout(() => res(null), 3000);
        this.engine.once('cursors', (m) => { clearTimeout(t); res(m); });
        this.engine.send({ cmd: 'getcursors' });
      });
      this.saveSettings();
    }
    const dir = this.packDir(pack.id);
    const parts = ROLE_ORDER.map((r) => r + '=' + (pack.roles[r] ? path.join(dir, pack.roles[r]) : ''));
    this.engine.send({ cmd: 'setcursors', map: Buffer.from(parts.join('|'), 'utf8').toString('base64'), scheme: 'FPSmouse - ' + pack.name, size: size || 32 });
    s.cursorActive = { id: pack.id, name: pack.name, size: size || 32 };
    this.saveSettings();
    return s.cursorActive;
  }

  restore(windowsDefault) {
    const s = this.getSettings();
    const b = !windowsDefault && s.cursorBackup;
    let map = '', scheme = '', size = 32;
    if (b) {
      map = ROLE_ORDER.map((r) => r + '=' + (b[r] || '')).join('|');
      scheme = b.__scheme || ''; size = +b.__size || 32;
    } else {
      map = ROLE_ORDER.map((r) => r + '=').join('|');
    }
    this.engine.send({ cmd: 'setcursors', map: Buffer.from(map, 'utf8').toString('base64'), scheme, size });
    s.cursorActive = null;
    this.saveSettings();
  }

  exportPack(id, dest) {
    const pack = JSON.parse(fs.readFileSync(path.join(this.packDir(id), 'pack.json'), 'utf8'));
    const folder = safeName(pack.name);
    const entries = [];
    const vars = {
      Arrow: 'pointer', Help: 'help', AppStarting: 'work', Wait: 'busy', Crosshair: 'cross', IBeam: 'text', NWPen: 'hand', No: 'unavailable',
      SizeNS: 'vert', SizeWE: 'horz', SizeNWSE: 'dgn1', SizeNESW: 'dgn2', SizeAll: 'move', UpArrow: 'alternate', Hand: 'link',
    };
    for (const [role, f] of Object.entries(pack.roles)) entries.push({ name: folder + '/' + f, data: fs.readFileSync(path.join(this.packDir(id), f)) });
    // install.inf estándar: clic derecho > Instalar también funciona sin FPSmouse
    const list = ROLE_ORDER.map((r) => (pack.roles[r] ? '%10%\\%CUR_DIR%\\%' + vars[r] + '%' : '')).join(',');
    const inf = [
      '; Pack de punteros creado con FPSmouse (FPS tools)', '[Version]', 'signature="$CHICAGO$"', '', '[DefaultInstall]',
      'CopyFiles = Scheme.Cur', 'AddReg = Scheme.Reg', '', '[DestinationDirs]', 'Scheme.Cur = 10,"%CUR_DIR%"', '', '[Scheme.Reg]',
      'HKCU,"Control Panel\\Cursors\\Schemes","%SCHEME_NAME%",,"' + list + '"', '', '[Scheme.Cur]',
      ...Object.values(pack.roles), '', '[Strings]', 'CUR_DIR = "Cursors\\' + folder + '"', 'SCHEME_NAME = "' + folder + '"',
      ...ROLE_ORDER.filter((r) => pack.roles[r]).map((r) => vars[r] + ' = "' + pack.roles[r] + '"'), '',
    ].join('\r\n');
    entries.push({ name: folder + '/install.inf', data: Buffer.from(inf, 'latin1') });
    entries.push({ name: folder + '/fpsmouse-pack.json', data: Buffer.from(JSON.stringify(pack, null, 1)) });
    fs.writeFileSync(dest, writeZip(entries));
  }

  ipc() {
    ipcMain.handle('cursors:list', () => ({ packs: this.list(), active: this.getSettings().cursorActive || null, hasBackup: !!this.getSettings().cursorBackup, engine: this.engine.available() }));
    ipcMain.handle('cursors:read', (_e, id, role) => { try { return this.readRole(id, role); } catch { return null; } });
    // Guardar un pack creado en la interfaz (catálogo, creador o imagen)
    ipcMain.handle('cursors:save', (_e, meta, files) => {
      const f = {};
      for (const [role, v] of Object.entries(files || {})) f[role] = { name: role + '.' + (v.ext === 'ani' ? 'ani' : 'cur'), data: Buffer.from(v.bytes) };
      return this.savePack(meta || {}, f);
    });
    ipcMain.handle('cursors:apply', async (_e, id, size) => {
      const pack = JSON.parse(fs.readFileSync(path.join(this.packDir(id), 'pack.json'), 'utf8'));
      return this.apply(pack, size);
    });
    ipcMain.handle('cursors:restore', (_e, windowsDefault) => { this.restore(!!windowsDefault); return true; });
    ipcMain.handle('cursors:delete', (_e, id) => {
      const s = this.getSettings();
      if (s.cursorActive && s.cursorActive.id === id) this.restore(false);
      fs.rmSync(this.packDir(id), { recursive: true, force: true });
      return true;
    });
    ipcMain.handle('cursors:rename', (_e, id, name) => {
      const f = path.join(this.packDir(id), 'pack.json');
      const p = JSON.parse(fs.readFileSync(f, 'utf8')); p.name = safeName(name); fs.writeFileSync(f, JSON.stringify(p, null, 1));
      return p;
    });
    ipcMain.handle('cursors:import', async (e, paths) => {
      if (!paths || !paths.length) {
        const r = await dialog.showOpenDialog({
          title: 'Importar punteros', properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'Punteros (.zip, .inf, .cur, .ani)', extensions: ['zip', 'inf', 'cur', 'ani'] }],
        });
        if (r.canceled) return { packs: [], errors: [] };
        paths = r.filePaths;
      }
      const packs = [], errors = [];
      for (const p of paths) {
        try { packs.push(...this.importPaths([p])); } catch (err) { errors.push(path.basename(p) + ': ' + err.message); }
      }
      return { packs, errors };
    });
    ipcMain.handle('cursors:export', async (_e, id) => {
      const pack = JSON.parse(fs.readFileSync(path.join(this.packDir(id), 'pack.json'), 'utf8'));
      const r = await dialog.showSaveDialog({ title: 'Exportar punteros', defaultPath: path.join(app.getPath('downloads'), safeName(pack.name) + '.zip'), filters: [{ name: 'Pack de punteros', extensions: ['zip'] }] });
      if (r.canceled || !r.filePath) return null;
      this.exportPack(id, r.filePath);
      return r.filePath;
    });
    // Imagen del usuario (PNG/JPG/GIF) para crear un puntero
    ipcMain.handle('cursors:pick-image', async () => {
      const r = await dialog.showOpenDialog({ title: 'Elegir imagen para el puntero', properties: ['openFile'], filters: [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      const buf = fs.readFileSync(r.filePaths[0]);
      if (buf.length > 15 * 1024 * 1024) throw new Error('La imagen es demasiado grande');
      const ext = path.extname(r.filePaths[0]).slice(1).toLowerCase().replace('jpg', 'jpeg');
      return { name: path.basename(r.filePaths[0], path.extname(r.filePaths[0])), mime: 'image/' + ext, data: buf };
    });
  }
}

function walk(dir, depth = 0) {
  const out = [];
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    const st = fs.statSync(p);
    if (st.isDirectory() && depth < 3) out.push(...walk(p, depth + 1));
    else if (st.isFile() && /\.(cur|ani|inf)$/i.test(n) && st.size < 20 * 1024 * 1024) out.push({ name: path.relative(dir, p), data: fs.readFileSync(p) });
  }
  return out;
}

module.exports = { Cursors, parseInf, roleFromName, readZip, writeZip };
