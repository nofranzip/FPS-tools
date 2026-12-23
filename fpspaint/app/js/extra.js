/* FPSpaint — Degradados, plumas degradadas, relleno con lazo, reglas de perspectiva
   y biblioteca de Materiales (fondos, texturas, tramas, manga, imagen, degradados y 3D).
   Todo se genera dentro de la app: no hay imágenes descargadas ni de otros programas. */
'use strict';

/* ================= degradados ================= */
const GRADS = {
  'Color → transparente': () => [[0, colStr()], [1, hexAlpha(colStr(), 0)]],
  'Color → blanco': () => [[0, colStr()], [1, '#ffffff']],
  'Color → negro': () => [[0, colStr()], [1, '#000000']],
  'Arcoíris': () => [[0, '#ff3b3b'], [.17, '#ff9f1a'], [.33, '#ffe14d'], [.5, '#3ddc84'], [.67, '#2fa8ff'], [.83, '#7a5cff'], [1, '#ff4fd8']],
  'Atardecer': () => [[0, '#2b1055'], [.45, '#d53369'], [.75, '#ff8a3d'], [1, '#ffd36e']],
  'Cielo': () => [[0, '#2f80ed'], [.6, '#7cc4ff'], [1, '#e9f6ff']],
  'Noche': () => [[0, '#05060f'], [.6, '#1b1f4b'], [1, '#4b3f8f']],
  'Fuego': () => [[0, '#fff3b0'], [.35, '#ffb347'], [.7, '#ff4e1a'], [1, '#6a0d0d']],
  'Océano': () => [[0, '#0f2027'], [.5, '#2c5364'], [1, '#6ee7f9']],
  'Pastel': () => [[0, '#ffd1dc'], [.33, '#d5c6ff'], [.66, '#bde7ff'], [1, '#c9ffd8']],
  'Galaxia': () => [[0, '#0b0217'], [.4, '#3b1263'], [.7, '#b0328a'], [1, '#ffb3e6']],
  'Metal': () => [[0, '#5a5f66'], [.3, '#e9ecef'], [.5, '#8a9099'], [.75, '#f6f7f8'], [1, '#6b7078']],
  'Sepia': () => [[0, '#3b2414'], [1, '#f2dfc2']],
};
function hexAlpha(h, a) { const n = parseInt(h.slice(1, 7), 16); return `rgba(${n >> 16},${n >> 8 & 255},${n & 255},${a})`; }
function gradColorAt(stops, t) { // para plumas: color en la posición t (0..1)
  t = ((t % 1) + 1) % 1; for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) { const [t0, c0] = stops[i - 1], [t1, c1] = stops[i], k = (t - t0) / ((t1 - t0) || 1), a = parseHex(c0.startsWith('#') ? c0 : '#000000'), b = parseHex(c1.startsWith('#') ? c1 : '#000000'); return hex(...a.map((v, j) => Math.round(v + (b[j] - v) * k))); }
  return stops[stops.length - 1][1];
}
const GRAD = {
  cfg: Object.assign({ preset: 'Color → transparente', type: 'lineal', op: 1, rev: false }, store.get('gradCfg', {})),
  save() { store.set('gradCfg', this.cfg); },
  make(ctx, a, b, type, stops) {
    let g; const R = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    if (type === 'radial') g = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, R);
    else if (type === 'reflejado') { g = ctx.createLinearGradient(a.x - (b.x - a.x), a.y - (b.y - a.y), b.x, b.y); stops = [...stops.map(([t, c]) => [.5 - t / 2, c]).reverse(), ...stops.map(([t, c]) => [.5 + t / 2, c])]; }
    else if (type === 'conico' && ctx.createConicGradient) g = ctx.createConicGradient(Math.atan2(b.y - a.y, b.x - a.x), a.x, a.y);
    else g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    for (const [t, c] of stops) g.addColorStop(clamp(t, 0, 1), c); return g;
  },
  stops() { let s = (GRADS[this.cfg.preset] || GRADS['Color → transparente'])(); if (this.cfg.rev) s = s.map(([t, c]) => [1 - t, c]).reverse(); return s; },
  paint(l, a, b) { // dibuja el degradado sobre la copia original (respeta selección y opacidad)
    const x = l.ctx; x.clearRect(0, 0, doc.w, doc.h); x.drawImage(this.before, 0, 0);
    const t = mkCanvas(doc.w, doc.h), tx = t.getContext('2d'); tx.fillStyle = this.make(tx, a, b, this.cfg.type, this.stops()); tx.fillRect(0, 0, doc.w, doc.h);
    if (S.sel) { tx.globalCompositeOperation = 'destination-in'; tx.drawImage(S.sel.mask, 0, 0); }
    x.save(); x.globalAlpha = this.cfg.op; if (l.alphaLock) x.globalCompositeOperation = 'source-atop'; x.drawImage(t, 0, 0); x.restore(); l.ver++; requestRender();
  },
  fillLayer(name, preset, type = 'lineal', dir = 'v') { // fondo degradado en capa nueva al fondo
    const old = this.cfg.preset; this.cfg.preset = preset; let l;
    structOp(() => { const f = FR(); l = newLayer(name); f.layers.splice(0, 0, l); f.active = 0; });
    const x = l.ctx, a = dir === 'v' ? { x: doc.w / 2, y: 0 } : { x: 0, y: doc.h / 2 }, b = dir === 'v' ? { x: doc.w / 2, y: doc.h } : { x: doc.w, y: doc.h / 2 };
    const ra = type === 'radial' ? { x: doc.w / 2, y: doc.h / 2 } : a, rb = type === 'radial' ? { x: doc.w, y: doc.h } : b;
    x.fillStyle = this.make(x, ra, rb, type, (GRADS[preset])()); x.fillRect(0, 0, doc.w, doc.h); l.ver++; this.cfg.preset = old; changed(true); requestRender();
  },
};

/* ================= plumas degradadas (color que cambia a lo largo del trazo) ================= */
const GBRUSH = [
  { id: 'g-arcoiris', name: 'Pluma arcoíris', grad: 'Arcoíris', period: 900, hard: 1, size: 14, spacing: .06, cat: 'Degradado' },
  { id: 'g-fuego', name: 'Pluma fuego', grad: 'Fuego', period: 600, hard: .95, size: 16, spacing: .06, cat: 'Degradado', taper: .3 },
  { id: 'g-oceano', name: 'Pluma océano', grad: 'Océano', period: 700, hard: .95, size: 16, spacing: .06, cat: 'Degradado' },
  { id: 'g-galaxia', name: 'Pluma galaxia', grad: 'Galaxia', period: 800, hard: .9, size: 18, spacing: .06, cat: 'Degradado' },
  { id: 'g-pastel', name: 'Marcador pastel', grad: 'Pastel', period: 900, hard: .8, size: 26, spacing: .05, flow: .9, cat: 'Degradado' },
  { id: 'g-atardecer', name: 'Pluma atardecer', grad: 'Atardecer', period: 800, hard: 1, size: 14, spacing: .06, cat: 'Degradado' },
  { id: 'g-dos', name: 'Pluma dos colores', grad: 'Color → blanco', period: 500, pingpong: true, hard: 1, size: 12, spacing: .06, cat: 'Degradado' },
  { id: 'g-aero', name: 'Aerógrafo arcoíris', grad: 'Arcoíris', period: 1400, hard: .1, size: 90, spacing: .1, flow: .08, cat: 'Degradado' },
  { id: 'g-neon', name: 'Neón degradado', grad: 'Galaxia', period: 600, hard: .5, size: 22, spacing: .05, flow: .7, cat: 'Degradado' },
];

/* ================= relleno con lazo ================= */
const LASSO = { pts: null, mode: store.get('lassoMode', 'fill') };

/* ================= reglas de perspectiva ================= */
(() => {
  const base = { project: RULER.project, draw: RULER.draw, handles: RULER.handles, ensure: RULER.ensure };
  const P = m => m === 'p1' || m === 'p2' || m === 'p3';
  RULER.ensure = function () { base.ensure.call(this); const r = S.ruler; if (!r.v1) { r.v1 = { x: doc.w * .5, y: doc.h * .42 }; r.v2 = { x: -doc.w * .1, y: doc.h * .42 }; r.v3 = { x: doc.w * 1.1, y: doc.h * .42 }; r.v4 = { x: doc.w * .5, y: doc.h * 1.9 }; } };
  RULER.vps = function () { const r = S.ruler; return r.mode === 'p1' ? [r.v1] : r.mode === 'p2' ? [r.v2, r.v3] : [r.v2, r.v3, r.v4]; };
  RULER.handles = function () { this.ensure(); const r = S.ruler; if (r.mode === 'p1') return [['v1', r.v1]]; if (r.mode === 'p2') return [['v2', r.v2], ['v3', r.v3]]; if (r.mode === 'p3') return [['v2', r.v2], ['v3', r.v3], ['v4', r.v4]]; return base.handles.call(this); };
  RULER.project = function (p, st) {
    const r = S.ruler; if (!P(r.mode)) return base.project.call(this, p, st);
    if (this._st !== st) { this._st = st; this._dir = null; }
    if (!this._dir) {
      const mx = p.x - st.x, my = p.y - st.y; if (Math.hypot(mx, my) < 6 / V.s) return st;
      const c = this.vps().map(v => { const dx = v.x - st.x, dy = v.y - st.y, L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; });
      if (r.mode !== 'p3') c.push([0, 1]); if (r.mode === 'p1') c.push([1, 0]);
      let best = c[0], bd = -1; const ml = Math.hypot(mx, my); for (const d of c) { const s = Math.abs((d[0] * mx + d[1] * my) / ml); if (s > bd) { bd = s; best = d; } } this._dir = best;
    }
    const [dx, dy] = this._dir, t = (p.x - st.x) * dx + (p.y - st.y) * dy; return { x: st.x + dx * t, y: st.y + dy * t };
  };
  RULER.draw = function (c) {
    const r = S.ruler; if (!P(r.mode)) return base.draw.call(this, c); this.ensure(); c.save(); c.lineWidth = 1;
    if (r.mode !== 'p3' || true) { const a = toScr(...(r.mode === 'p1' ? [r.v1.x - 10, r.v1.y] : [r.v2.x, r.v2.y])), b = toScr(...(r.mode === 'p1' ? [r.v1.x + 10, r.v1.y] : [r.v3.x, r.v3.y])), dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1; c.strokeStyle = 'rgba(255,170,60,.85)'; c.setLineDash([]); c.beginPath(); c.moveTo(a.x - dx / L * 5000, a.y - dy / L * 5000); c.lineTo(a.x + dx / L * 5000, a.y + dy / L * 5000); c.stroke(); }
    const cols = ['rgba(88,211,176,.6)', 'rgba(96,165,250,.6)', 'rgba(244,114,182,.6)'];
    this.vps().forEach((v, i) => { const q = toScr(v.x, v.y); c.strokeStyle = cols[i]; c.setLineDash([6, 6]); c.beginPath(); for (let k = 0; k < 36; k++) { const a = k / 36 * Math.PI * 2; c.moveTo(q.x, q.y); c.lineTo(q.x + Math.cos(a) * 6000, q.y + Math.sin(a) * 6000); } c.stroke(); });
    c.setLineDash([]); for (const [, p] of this.handles()) { const q = toScr(p.x, p.y); c.fillStyle = '#ffb347'; c.strokeStyle = '#2a1a05'; c.lineWidth = 2; c.beginPath(); c.arc(q.x, q.y, 11, 0, 7); c.fill(); c.stroke(); }
    c.restore();
  };
})();

/* ================= materiales generados ================= */
function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
function noiseCanvas(w, h, scale, seed, oct = 4) { // ruido de valor suave (barato)
  const c = mkCanvas(w, h), x = c.getContext('2d'), r = rng(seed); x.fillStyle = '#808080'; x.fillRect(0, 0, w, h);
  for (let o = 0; o < oct; o++) { const n = Math.max(2, Math.round(scale * 2 ** o)), t = mkCanvas(n, Math.max(2, Math.round(n * h / w))), tx = t.getContext('2d'), id = tx.createImageData(t.width, t.height); for (let i = 0; i < id.data.length; i += 4) { const v = r() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; } tx.putImageData(id, 0, 0); x.globalAlpha = .55 / (o + 1); x.imageSmoothingQuality = 'high'; x.drawImage(t, 0, 0, w, h); }
  x.globalAlpha = 1; return c;
}
function tint(src, colA, colB) { // pasa el ruido a dos colores
  const w = src.width, h = src.height, c = mkCanvas(w, h), x = c.getContext('2d'); x.drawImage(src, 0, 0); const id = x.getImageData(0, 0, w, h), d = id.data, A = parseHex(colA), B = parseHex(colB);
  for (let i = 0; i < d.length; i += 4) { const t = clamp((d[i] - 70) / 115, 0, 1); d[i] = A[0] + (B[0] - A[0]) * t; d[i + 1] = A[1] + (B[1] - A[1]) * t; d[i + 2] = A[2] + (B[2] - A[2]) * t; } x.putImageData(id, 0, 0); return c;
}
const MAT = {
  CATS: [['fondos', 'Fondos'], ['texturas', 'Texturas'], ['tramas', 'Tramas'], ['manga', 'Manga'], ['imagen', 'Imagen'], ['degradados', 'Degradados'], ['3d', '3D']],
  ITEMS: {
    fondos: [
      ['Galaxia', (x, w, h) => { const g = x.createRadialGradient(w * .4, h * .45, 0, w * .5, h * .5, Math.max(w, h) * .75); g.addColorStop(0, '#5a2a86'); g.addColorStop(.45, '#1a0b3a'); g.addColorStop(1, '#03020a'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'screen'; x.globalAlpha = .55; x.drawImage(tint(noiseCanvas(w, h, 3, 7), '#000000', '#7b4bd6'), 0, 0); x.globalAlpha = .35; x.drawImage(tint(noiseCanvas(w, h, 5, 9), '#000000', '#ff5fa8'), 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; MAT.stars(x, w, h, 900, 3) }],
      ['Noche estrellada', (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#050816'); g.addColorStop(.75, '#1b2350'); g.addColorStop(1, '#3a3f7a'); x.fillStyle = g; x.fillRect(0, 0, w, h); MAT.stars(x, w, h * .85, 700, 11); x.fillStyle = '#fff8d6'; x.shadowColor = '#fff3b0'; x.shadowBlur = w * .05; x.beginPath(); x.arc(w * .78, h * .2, w * .05, 0, 7); x.fill(); x.shadowBlur = 0 }],
      ['Atardecer', (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#3b2c74'); g.addColorStop(.45, '#e0567a'); g.addColorStop(.7, '#ffa45c'); g.addColorStop(1, '#ffe3a3'); x.fillStyle = g; x.fillRect(0, 0, w, h); MAT.clouds(x, w, h, 'rgba(255,190,200,.55)', 21); x.fillStyle = 'rgba(255,240,200,.95)'; x.beginPath(); x.arc(w * .5, h * .78, w * .09, 0, 7); x.fill() }],
      ['Cielo con nubes', (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#2f80ed'); g.addColorStop(1, '#bfe3ff'); x.fillStyle = g; x.fillRect(0, 0, w, h); MAT.clouds(x, w, h, 'rgba(255,255,255,.85)', 5) }],
      ['Luces de escenario', (x, w, h) => { x.fillStyle = '#04121a'; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'lighter'; for (let i = 0; i < 7; i++) { const cx = w * (.1 + i * .13), g = x.createLinearGradient(cx, 0, w / 2, h); g.addColorStop(0, i % 2 ? 'rgba(80,255,220,.55)' : 'rgba(80,180,255,.5)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(cx - w * .015, 0); x.lineTo(cx + w * .015, 0); x.lineTo(w / 2 + (cx - w / 2) * 1.8 + w * .12, h); x.lineTo(w / 2 + (cx - w / 2) * 1.8 - w * .12, h); x.fill() } MAT.bokeh(x, w, h, 40, 3); x.globalCompositeOperation = 'source-over' }],
      ['Bokeh', (x, w, h) => { const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#1c0f2e'); g.addColorStop(1, '#0d2a3a'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'lighter'; MAT.bokeh(x, w, h, 70, 13); x.globalCompositeOperation = 'source-over' }],
      ['Mar', (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h * .5); g.addColorStop(0, '#5fb2ff'); g.addColorStop(1, '#dff1ff'); x.fillStyle = g; x.fillRect(0, 0, w, h * .5); const s = x.createLinearGradient(0, h * .5, 0, h); s.addColorStop(0, '#2b7bbf'); s.addColorStop(1, '#0b3558'); x.fillStyle = s; x.fillRect(0, h * .5, w, h * .5); const r = rng(3); x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = Math.max(1, w / 500); for (let i = 0; i < 160; i++) { const y = h * .5 + (r() ** 1.6) * h * .5, l = w * .02 * (1 + (y / h - .5) * 6); x.beginPath(); const xx = r() * w; x.moveTo(xx, y); x.lineTo(xx + l, y); x.stroke() } MAT.clouds(x, w, h * .45, 'rgba(255,255,255,.8)', 8) }],
      ['Bosque', (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#bfe6d0'); g.addColorStop(1, '#e8f5e9'); x.fillStyle = g; x.fillRect(0, 0, w, h); const r = rng(17); ['#7fb59a', '#4e8f6e', '#2f6b4f', '#1d4a36'].forEach((c, k) => { x.fillStyle = c; const y0 = h * (.45 + k * .12); for (let i = 0; i < 26; i++) { const cx = r() * w * 1.1 - w * .05, s = w * (.035 + r() * .03) * (1 + k * .35); x.beginPath(); x.moveTo(cx, y0 - s * 3.2); x.lineTo(cx + s, y0 + s * .4); x.lineTo(cx - s, y0 + s * .4); x.fill() } x.fillRect(0, y0, w, h) }) }],
      ['Ciudad de noche', (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0b1026'); g.addColorStop(1, '#3d2a5c'); x.fillStyle = g; x.fillRect(0, 0, w, h); MAT.stars(x, w, h * .5, 200, 4); const r = rng(29); [['#151a33', .55], ['#0c0f22', .7]].forEach(([c, b]) => { let cx = 0; while (cx < w) { const bw = w * (.04 + r() * .07), bh = h * (.15 + r() * .35); x.fillStyle = c; x.fillRect(cx, h * b - bh + h * .3, bw, bh + h); x.fillStyle = 'rgba(255,214,120,.8)'; for (let yy = h * b - bh + h * .3 + 8; yy < h; yy += h * .025) for (let xx = cx + 4; xx < cx + bw - 6; xx += w * .012) if (r() < .35) x.fillRect(xx, yy, w * .005, h * .008); cx += bw + 2 } }) }],
    ],
    texturas: [
      ['Pergamino', (x, w, h) => { x.drawImage(tint(noiseCanvas(w, h, 4, 3), '#c9a46a', '#f3e2bd'), 0, 0); MAT.vignette(x, w, h, 'rgba(120,70,20,.45)') }],
      ['Papel quemado', (x, w, h) => { x.drawImage(tint(noiseCanvas(w, h, 4, 5), '#d9b27c', '#f6e7c8'), 0, 0); const n = noiseCanvas(w, h, 3, 8, 3), nx = n.getContext('2d'), id = nx.getImageData(0, 0, w, h), d = id.data; const m = x.getImageData(0, 0, w, h), md = m.data; for (let i = 0, p = 0; i < d.length; i += 4, p++) { const px = p % w, py = p / w | 0, e = Math.min(px, py, w - px, h - py) / (Math.min(w, h) * .12) + (d[i] - 128) / 90; if (e < .15) md[i + 3] = 0; else if (e < .5) { const k = (e - .15) / .35; md[i] *= .25 + .75 * k; md[i + 1] *= .15 + .85 * k; md[i + 2] *= .08 + .92 * k } } x.putImageData(m, 0, 0) }],
      ['Arena', (x, w, h) => { x.drawImage(tint(noiseCanvas(w, h, 40, 6, 3), '#b8925a', '#ead1a0'), 0, 0); MAT.grain(x, w, h, .25, 2) }],
      ['Papel acuarela', (x, w, h) => { x.drawImage(tint(noiseCanvas(w, h, 18, 4, 3), '#e9e6df', '#fbfaf7'), 0, 0); MAT.grain(x, w, h, .12, 4) }],
      ['Lienzo', (x, w, h) => { x.fillStyle = '#efe9dc'; x.fillRect(0, 0, w, h); x.globalAlpha = .18; x.strokeStyle = '#8a7d63'; const s = Math.max(2, w / 300); for (let i = 0; i < w; i += s * 2) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, h); x.stroke() } for (let j = 0; j < h; j += s * 2) { x.beginPath(); x.moveTo(0, j); x.lineTo(w, j); x.stroke() } x.globalAlpha = 1; MAT.grain(x, w, h, .1, 5) }],
      ['Madera', (x, w, h) => { const n = noiseCanvas(w, h, 2, 12, 3), id = n.getContext('2d').getImageData(0, 0, w, h), d = id.data, A = parseHex('#7a4a24'), B = parseHex('#c58b52'); for (let i = 0, p = 0; i < d.length; i += 4, p++) { const yy = (p / w | 0) / h, t = (Math.sin((yy * 40 + d[i] / 18)) + 1) / 2; d[i] = A[0] + (B[0] - A[0]) * t; d[i + 1] = A[1] + (B[1] - A[1]) * t; d[i + 2] = A[2] + (B[2] - A[2]) * t } x.putImageData(id, 0, 0) }],
      ['Musgo', (x, w, h) => { x.drawImage(tint(noiseCanvas(w, h, 8, 31), '#1f4d3a', '#7fe0b0'), 0, 0); MAT.grain(x, w, h, .2, 6) }],
      ['Concreto', (x, w, h) => { x.drawImage(tint(noiseCanvas(w, h, 10, 41), '#8d9096', '#c9ccd1'), 0, 0); MAT.grain(x, w, h, .2, 7) }],
    ],
    tramas: [
      ['Papel de dibujo', (x, w, h) => MAT.mono(x, w, h, 1, .5, 1)],
      ['Papel rugoso', (x, w, h) => MAT.mono(x, w, h, 2, .55, 2)],
      ['Papel fino', (x, w, h) => MAT.mono(x, w, h, 1, .25, 3)],
      ['Rayas', (x, w, h) => { x.fillStyle = '#000'; const s = Math.max(4, w / 64); for (let i = 0; i < w; i += s * 2) x.fillRect(i, 0, s * .8, h) }],
      ['Rayas diagonales', (x, w, h) => { x.strokeStyle = '#000'; x.lineWidth = Math.max(2, w / 160); const s = Math.max(6, w / 50); for (let i = -h; i < w; i += s) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + h, h); x.stroke() } }],
      ['Cuadriculado', (x, w, h) => { x.strokeStyle = '#000'; x.lineWidth = Math.max(1, w / 600); const s = Math.max(8, w / 40); for (let i = 0; i <= w; i += s) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, h); x.stroke() } for (let j = 0; j <= h; j += s) { x.beginPath(); x.moveTo(0, j); x.lineTo(w, j); x.stroke() } }],
      ['Ruido degradado', (x, w, h) => { const id = x.createImageData(w, h), d = id.data, r = rng(9); for (let p = 0, i = 0; i < d.length; i += 4, p++) { const t = (p % w) / w; d[i + 3] = r() < t * .85 ? 255 : 0 } x.putImageData(id, 0, 0) }],
    ],
    manga: [
      ['Líneas de concentración', (x, w, h) => { const r = rng(5), cx = w / 2, cy = h / 2, R = Math.hypot(w, h); x.fillStyle = '#000'; for (let i = 0; i < 260; i++) { const a = r() * Math.PI * 2, wd = .004 + r() * .01, r0 = R * (.22 + r() * .18); x.beginPath(); x.moveTo(cx + Math.cos(a - wd) * R, cy + Math.sin(a - wd) * R); x.lineTo(cx + Math.cos(a + wd) * R, cy + Math.sin(a + wd) * R); x.lineTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); x.fill() } }],
      ['Líneas de velocidad', (x, w, h) => { const r = rng(7); x.fillStyle = '#000'; for (let i = 0; i < 160; i++) { const y = r() * h, t = h * (.002 + r() * .006), l = w * (.3 + r() * .6), s = r() * w * .6; x.beginPath(); x.moveTo(s, y - t); x.lineTo(s + l, y); x.lineTo(s, y + t); x.fill() } }],
      ['Destello', (x, w, h) => { const cx = w / 2, cy = h / 2, r = rng(3); x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; for (let i = 0; i < 90; i++) { const a = i / 90 * Math.PI * 2 + r() * .03, L = Math.max(w, h) * (.5 + r() * .4), wd = .025; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a - wd) * L, cy + Math.sin(a - wd) * L); x.lineTo(cx + Math.cos(a + wd) * L, cy + Math.sin(a + wd) * L); x.fill() } const g = x.createRadialGradient(cx, cy, 0, cx, cy, w * .3); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h) }],
      ['Mosaico (censura)', null, 'mosaic'],
      ['Borde irregular', (x, w, h) => { const r = rng(11), cx = w / 2, cy = h / 2, n = 90; x.fillStyle = '#fff'; x.strokeStyle = '#000'; x.lineWidth = Math.max(3, w / 200); x.beginPath(); for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, k = .36 + (i % 2 ? .06 : 0) + r() * .05; x.lineTo(cx + Math.cos(a) * w * k, cy + Math.sin(a) * h * k) } x.closePath(); x.fill(); x.stroke() }],
      ['Garabato', (x, w, h) => { const r = rng(13); x.strokeStyle = '#000'; x.lineWidth = Math.max(2, w / 300); x.lineCap = 'round'; x.beginPath(); let px = w / 2, py = h / 2; x.moveTo(px, py); for (let i = 0; i < 70; i++) { const a = r() * Math.PI * 2, R = w * .08 + r() * w * .06; px = clamp(w / 2 + Math.cos(a) * R * 2, w * .2, w * .8); py = clamp(h / 2 + Math.sin(a) * R * 2, h * .2, h * .8); x.quadraticCurveTo(w / 2 + (r() - .5) * w * .5, h / 2 + (r() - .5) * h * .5, px, py) } x.stroke() }],
      ['Trama de puntos', (x, w, h) => { x.fillStyle = '#000'; const s = Math.max(6, w / 90); for (let j = 0; j < h; j += s) for (let i = (j / s % 2) * s / 2; i < w; i += s) { const t = i / w; x.beginPath(); x.arc(i, j, s * .45 * (.15 + t * .85), 0, 7); x.fill() } }],
    ],
    imagen: [
      ['Cinta', (x, w, h) => { const y = h * .42, H = h * .16, c = '#e2513c', d = '#9e2a1d'; x.fillStyle = d; [[w * .06, w * .22], [w * .78, w * .94]].forEach(([a, b], k) => { x.beginPath(); x.moveTo(a, y + H * .35); x.lineTo(b, y + H * .35); x.lineTo(b, y + H * 1.35); x.lineTo(a, y + H * 1.35); x.lineTo(k ? b - w * .05 : a + w * .05, y + H * .85); x.fill() }); x.fillStyle = c; x.fillRect(w * .16, y, w * .68, H); x.fillStyle = 'rgba(255,255,255,.25)'; x.fillRect(w * .16, y + H * .1, w * .68, H * .12) }],
      ['Marco ornamental', (x, w, h) => { x.strokeStyle = '#b08a3e'; for (const [m, lw] of [[.05, .012], [.08, .004], [.1, .004]]) { x.lineWidth = w * lw; x.strokeRect(w * m, h * m, w * (1 - 2 * m), h * (1 - 2 * m)) } x.fillStyle = '#b08a3e'; for (const [cx, cy] of [[.05, .05], [.95, .05], [.05, .95], [.95, .95]]) { x.beginPath(); x.arc(w * cx, h * cy, w * .035, 0, 7); x.fill() } }],
      ['Línea irregular', (x, w, h) => { const r = rng(17); x.fillStyle = '#000'; x.beginPath(); x.moveTo(0, h / 2); for (let i = 0; i <= 200; i++) x.lineTo(i / 200 * w, h / 2 - (1 + r() * 2.5) * w / 600); for (let i = 200; i >= 0; i--) x.lineTo(i / 200 * w, h / 2 + (1 + r() * 2.5) * w / 600); x.fill() }],
      ['Etiqueta', (x, w, h) => { x.fillStyle = '#fff'; x.strokeStyle = '#222'; x.lineWidth = w / 120; x.beginPath(); x.roundRect(w * .2, h * .38, w * .6, h * .24, w * .03); x.fill(); x.stroke() }],
    ],
    degradados: Object.keys(GRADS).map(n => [n, null, 'grad']),
    '3d': [['Mujer', null, 'fig'], ['Hombre', null, 'figh'], ['Chibi', null, 'figchibi'], ['Formas geométricas', null, 'figgeo'], ['Mano 3D', null, 'hand'], ['Cubo', null, 'p:cubo'], ['Esfera', null, 'p:esfera'], ['Cilindro', null, 'p:cilindro'], ['Cono', null, 'p:cono'], ['Pirámide', null, 'p:piramide'], ['Plano', null, 'p:plano'], ['Toroide', null, 'p:toro'], ['Panorama: cielo', null, 'pan:cielo'], ['Panorama: atardecer', null, 'pan:atardecer'], ['Panorama: noche', null, 'pan:noche'], ['Panorama: bosque', null, 'pan:bosque'], ['Panorama: ciudad', null, 'pan:ciudad'], ['Panorama: habitación', null, 'pan:cuarto']],
  },
  stars(x, w, h, n, seed) { const r = rng(seed); for (let i = 0; i < n; i++) { const s = r() ** 3 * Math.max(1.5, w / 500); x.fillStyle = `rgba(255,255,255,${.4 + r() * .6})`; x.beginPath(); x.arc(r() * w, r() * h, s, 0, 7); x.fill() } },
  clouds(x, w, h, col, seed) { const r = rng(seed); x.fillStyle = col; for (let k = 0; k < 7; k++) { const cx = r() * w, cy = h * (.1 + r() * .45), s = w * (.04 + r() * .05); for (let i = 0; i < 9; i++) { x.beginPath(); x.ellipse(cx + (i - 4) * s * .55, cy + Math.sin(i) * s * .2, s * (.7 + r() * .5), s * (.45 + r() * .25), 0, 0, 7); x.fill() } } },
  bokeh(x, w, h, n, seed) { const r = rng(seed); for (let i = 0; i < n; i++) { const R = w * (.01 + r() * .05), cx = r() * w, cy = r() * h, g = x.createRadialGradient(cx, cy, 0, cx, cy, R), hue = 180 + r() * 160; g.addColorStop(0, `hsla(${hue},90%,70%,.5)`); g.addColorStop(.8, `hsla(${hue},90%,60%,.25)`); g.addColorStop(1, `hsla(${hue},90%,60%,0)`); x.fillStyle = g; x.fillRect(cx - R, cy - R, R * 2, R * 2) } },
  grain(x, w, h, a, seed) { const id = x.getImageData(0, 0, w, h), d = id.data, r = rng(seed); for (let i = 0; i < d.length; i += 4) { const v = (r() - .5) * 255 * a; d[i] += v; d[i + 1] += v; d[i + 2] += v } x.putImageData(id, 0, 0) },
  vignette(x, w, h, col) { const g = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .3, w / 2, h / 2, Math.max(w, h) * .72); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, col); x.fillStyle = g; x.fillRect(0, 0, w, h) },
  mono(x, w, h, sz, dens, seed) { const id = x.createImageData(w, h), d = id.data, r = rng(seed), s = Math.max(1, Math.round(w / 1024 * sz)); for (let j = 0; j < h; j += s) for (let i = 0; i < w; i += s) if (r() < dens * (.7 + r() * .3) * .6) for (let b = 0; b < s && j + b < h; b++) for (let a = 0; a < s && i + a < w; a++) d[((j + b) * w + i + a) * 4 + 3] = 255; x.putImageData(id, 0, 0) },

  thumbCache: {},
  thumb(cat, i) {
    const key = cat + i; if (this.thumbCache[key]) return this.thumbCache[key];
    const it = this.ITEMS[cat][i], c = mkCanvas(160, 160), x = c.getContext('2d');
    if (it[1]) { if (cat === 'tramas' || cat === 'manga' || cat === 'imagen') { x.fillStyle = '#fff'; x.fillRect(0, 0, 160, 160); } it[1](x, 160, 160); }
    else if (it[2] === 'grad') { x.fillStyle = GRAD.make(x, { x: 0, y: 0 }, { x: 0, y: 160 }, 'lineal', GRADS[it[0]]()); x.fillRect(0, 0, 160, 160); }
    else if (it[2] === 'mosaic') { for (let j = 0; j < 8; j++) for (let i2 = 0; i2 < 8; i2++) { const v = 120 + ((i2 * 37 + j * 91) % 90); x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(i2 * 20, j * 20, 20, 20); } }
    else if (window.THUMB3D && THUMB3D[it[2]]) return (this.thumbCache[key] = THUMB3D[it[2]]);
    else { x.fillStyle = '#2b2f35'; x.fillRect(0, 0, 160, 160); x.fillStyle = '#cfd3da'; x.font = '600 64px system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(it[2].startsWith('pan') ? '360°' : it[2].startsWith('p:') ? '◆' : it[2] === 'hand' ? '✋' : '🧍', 80, 84); }
    return (this.thumbCache[key] = c.toDataURL());
  },
  use(cat, i) {
    const it = this.ITEMS[cat][i], name = it[0], kind = it[2];
    if (kind === 'fig') return FIG.open();
    if (kind === 'figh') return FIG.open(null, { body: 'hombre' });
    if (kind === 'figgeo') return FIG.open(null, { look: 'geo' });
    if (kind === 'figchibi') return FIG.open(null, { body: 'chibi' });
    if (kind === 'hand') return FIG.open(null, { only: 'hand' });
    if (kind && kind.startsWith('p:')) return FIG.open(null, { prim: kind.slice(2) });
    if (kind && kind.startsWith('pan:')) return FIG.open(null, { pano: kind.slice(4) });
    if (kind === 'grad') return GRAD.fillLayer('Fondo ' + name, name);
    if (kind === 'mosaic') return this.mosaic();
    let l; const bottom = cat === 'fondos' || cat === 'texturas';
    structOp(() => { const f = FR(); l = newLayer(name); if (bottom) { f.layers.splice(0, 0, l); f.active = 0; } else { f.layers.splice(f.active + 1, 0, l); f.active++; } });
    it[1](l.ctx, doc.w, doc.h);
    if (S.sel && !bottom) { l.ctx.globalCompositeOperation = 'destination-in'; l.ctx.drawImage(S.sel.mask, 0, 0); l.ctx.globalCompositeOperation = 'source-over'; }
    l.ver++; changed(true); requestRender(); UI.toast('Material «' + name + '» agregado como capa');
  },
  mosaic() { // censura: pixela lo visible en la selección (o todo) en una capa nueva
    const src = mkCanvas(doc.w, doc.h); drawLayers(src.getContext('2d'), FR().layers, {});
    const b = Math.max(8, Math.round(Math.max(doc.w, doc.h) / 90)), sm = mkCanvas(Math.ceil(doc.w / b), Math.ceil(doc.h / b)); sm.getContext('2d').drawImage(src, 0, 0, sm.width, sm.height);
    let l; structOp(() => { const f = FR(); l = newLayer('Mosaico'); f.layers.splice(f.active + 1, 0, l); f.active++; });
    const x = l.ctx; x.imageSmoothingEnabled = false; x.drawImage(sm, 0, 0, doc.w, doc.h); x.imageSmoothingEnabled = true;
    if (S.sel) { x.globalCompositeOperation = 'destination-in'; x.drawImage(S.sel.mask, 0, 0); x.globalCompositeOperation = 'source-over'; } else UI.toast('Consejo: selecciona una zona antes para pixelar solo esa parte');
    l.ver++; changed(true); requestRender();
  },
};

/* ================= interfaz ================= */
Object.assign(UI, {
  openMaterials(cat) {
    this._matCat = cat || this._matCat || 'fondos';
    this.sheet('mat', 'Materiales', body => {
      const tabs = el('<div class="hm-chips" style="margin-bottom:8px"></div>');
      for (const [id, n] of MAT.CATS) { const b = el(`<button class="${id === this._matCat ? 'on' : ''}">${n}</button>`); b.onclick = () => this.openMaterials(id); tabs.appendChild(b); }
      body.appendChild(tabs);
      const note = { fondos: 'Se agregan como capa al fondo del dibujo.', texturas: 'Se agregan al fondo; baja la opacidad o usa Multiplicar para dar textura.', tramas: 'Tramas en blanco y negro para sombrear tipo manga.', manga: 'Efectos de manga en una capa nueva (si hay selección, solo dentro).', imagen: 'Elementos listos para decorar.', degradados: 'Fondo degradado completo. Para degradados a mano usa la herramienta Degradado.', '3d': 'Figuras para posar, manos, formas básicas y panoramas 360° para usar de referencia.' }[this._matCat];
      body.appendChild(el(`<div class="hm-note" style="margin:0 2px 8px">${note}</div>`));
      const g = el('<div class="mat-grid"></div>');
      MAT.ITEMS[this._matCat].forEach((it, i) => { const b = el(`<button class="mat-it"><img src="${MAT.thumb(this._matCat, i)}" alt=""><span>${it[0]}</span></button>`); b.onclick = () => { this.closeSheet('mat'); MAT.use(this._matCat, i); }; g.appendChild(b); });
      body.appendChild(g);
    });
  },
  openGradient() {
    const c = GRAD.cfg;
    this.sheet('grad', 'Degradado', body => {
      body.appendChild(el('<div class="hm-note" style="margin:0 2px 8px">Arrastra sobre el lienzo desde donde empieza hasta donde termina. Si hay selección, se llena solo dentro.</div>'));
      body.appendChild(Seg([['lineal', 'Lineal'], ['radial', 'Circular'], ['reflejado', 'Reflejado'], ['conico', 'Cónico']], c.type, v => { c.type = v; GRAD.save(); }));
      body.appendChild(el('<div class="sec-t">Colores</div>'));
      const g = el('<div class="grad-list"></div>');
      for (const n of Object.keys(GRADS)) { const cv = mkCanvas(200, 20), x = cv.getContext('2d'); x.fillStyle = GRAD.make(x, { x: 0, y: 0 }, { x: 200, y: 0 }, 'lineal', GRADS[n]()); x.fillRect(0, 0, 200, 20); const b = el(`<button class="${n === c.preset ? 'on' : ''}"><img src="${cv.toDataURL()}"><span>${n}</span></button>`); b.onclick = () => { c.preset = n; GRAD.save(); [...g.children].forEach(z => z.classList.toggle('on', z === b)); }; g.appendChild(b); }
      body.appendChild(g);
      const r = el('<div class="row"><span class="lbl">Invertir colores</span></div>'); r.appendChild(Toggle(c.rev, v => { c.rev = v; GRAD.save(); })); body.appendChild(r);
      body.appendChild(SRow('Opacidad', { min: .05, max: 1, step: .01, value: c.op, fmt: v => Math.round(v * 100) + '%', onInput: v => { c.op = v; GRAD.save(); } }).el);
      const fb = el('<button class="btn" style="width:100%;margin-top:8px">Fondo degradado en capa nueva</button>'); fb.onclick = () => { this.closeSheet('grad'); GRAD.fillLayer('Fondo ' + c.preset, c.preset, c.type === 'radial' ? 'radial' : 'lineal'); }; body.appendChild(fb);
    }, { dock: true, passthrough: true });
  },
  openLassoFill() {
    this.sheet('lasso', 'Relleno con lazo', body => {
      body.appendChild(el('<div class="hm-note" style="margin:0 2px 8px">Dibuja el contorno con el dedo o el lápiz: al soltar se rellena con tu color.</div>'));
      body.appendChild(Seg([['fill', 'Rellenar'], ['erase', 'Borrar']], LASSO.mode, v => { LASSO.mode = v; store.set('lassoMode', v); }));
    }, { dock: true, passthrough: true });
  },
});

/* ---------- herramientas nuevas en la lista ---------- */
TOOLS.splice(TOOLS.findIndex(t => t[0] === 'fill') + 1, 0, ['gradient', 'Degradado', 'gradient', 'D'], ['lassofill', 'Relleno con lazo', 'lassofill', 'L']);
for (const b of GBRUSH) { const nb = Object.assign({ flow: 1, taper: .15 }, b); BRUSHES.push(nb); BR[nb.id] = nb; }
if (!BCATS.find(c => c.id === 'Degradado')) BCATS.splice(BCATS.length - 1, 0, { id: 'Degradado', name: 'Degradado', ic: 'gradient' });

/* ---------- entrada: degradado y lazo ---------- */
(() => {
  const view = $('#view'); let st = null;
  const ov = el('<canvas id="xov" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3"></canvas>'); view.parentNode.appendChild(ov);
  const ovDraw = () => { const r = view.getBoundingClientRect(), d = devicePixelRatio || 1; if (ov.width !== Math.round(r.width * d)) { ov.width = Math.round(r.width * d); ov.height = Math.round(r.height * d); } const c = ov.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, r.width, r.height); if (!st) return;
    c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 2;
    if (st.kind === 'grad') { const a = toScr(st.a.x, st.a.y), b = toScr(st.b.x, st.b.y); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); for (const q of [a, b]) { c.beginPath(); c.arc(q.x, q.y, 6, 0, 7); c.fillStyle = '#fff'; c.fill(); } }
    else { c.setLineDash([6, 4]); c.beginPath(); st.pts.forEach((p, i) => { const q = toScr(p.x, p.y); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); }); c.stroke(); c.setLineDash([]); } };
  const docPt = e => { const r = view.getBoundingClientRect(); return toDoc(e.clientX - r.left, e.clientY - r.top); };
  const active = () => (S.tool === 'gradient' || S.tool === 'lassofill') && !FIG.on && !S.bgx;
  let multi = new Set();
  view.addEventListener('pointerdown', e => {
    if (!active() || e.button === 2) return; multi.add(e.pointerId);
    if (multi.size > 1) { if (st) { if (st.kind === 'grad') { const l = AL(); l.ctx.clearRect(0, 0, doc.w, doc.h); l.ctx.drawImage(GRAD.before, 0, 0); l.ver++; } st = null; ovDraw(); requestRender(); } return; } // dos dedos: deja pasar el gesto
    const l = AL(); if (!l || !canEdit()) return; e.stopImmediatePropagation(); try { view.setPointerCapture(e.pointerId); } catch (_) {}
    const p = docPt(e);
    if (S.tool === 'gradient') { GRAD.before = cloneCanvas(l.canvas); st = { kind: 'grad', a: p, b: p, pid: e.pointerId }; }
    else st = { kind: 'lasso', pts: [p], pid: e.pointerId };
    ovDraw();
  }, true);
  view.addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.pid) return; e.stopImmediatePropagation(); const p = docPt(e);
    if (st.kind === 'grad') { if (e.shiftKey) { const dx = p.x - st.a.x, dy = p.y - st.a.y, a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, L = Math.hypot(dx, dy); st.b = { x: st.a.x + Math.cos(a) * L, y: st.a.y + Math.sin(a) * L }; } else st.b = p; if (Math.hypot(st.b.x - st.a.x, st.b.y - st.a.y) > 2) GRAD.paint(AL(), st.a, st.b); }
    else { const q = st.pts[st.pts.length - 1]; if (Math.hypot(p.x - q.x, p.y - q.y) * V.s > 2) st.pts.push(p); }
    ovDraw();
  }, true);
  const end = e => {
    multi.delete(e.pointerId); if (!st || e.pointerId !== st.pid) return; e.stopImmediatePropagation(); const l = AL(), s = st; st = null; ovDraw();
    if (s.kind === 'grad') { if (Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) < 3) { l.ctx.clearRect(0, 0, doc.w, doc.h); l.ctx.drawImage(GRAD.before, 0, 0); l.ver++; requestRender(); return; } pushUndo(pxEntry(l, 0, 0, doc.w, doc.h, GRAD.before)); changed(); return; }
    if (s.pts.length < 3) return; const before = cloneCanvas(l.canvas), x = l.ctx; x.save(); x.beginPath(); s.pts.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.closePath();
    if (LASSO.mode === 'erase') { x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#000'; } else { x.fillStyle = colStr(); x.globalAlpha = toolOp('brush'); if (l.alphaLock) x.globalCompositeOperation = 'source-atop'; }
    if (S.sel) { x.clip(); const t = mkCanvas(doc.w, doc.h), tx = t.getContext('2d'); tx.fillStyle = x.fillStyle; tx.fillRect(0, 0, doc.w, doc.h); tx.globalCompositeOperation = 'destination-in'; tx.drawImage(S.sel.mask, 0, 0); x.drawImage(t, 0, 0); } else x.fill();
    x.restore(); l.ver++; pushUndo(pxEntry(l, 0, 0, doc.w, doc.h, before)); changed(); requestRender();
  };
  view.addEventListener('pointerup', end, true); view.addEventListener('pointercancel', end, true);
  addEventListener('resize', ovDraw);
  const rr = window.requestRender; // redibuja la guía al mover la vista
  setInterval(() => { if (st) ovDraw(); }, 200);

  /* opciones al elegir la herramienta */
  const st0 = UI.setTool; UI.setTool = function (t, ...a) { const r = st0.call(this, t, ...a); if (t === 'gradient' && this.sheetStack.every(x => x.id !== 'grad')) this.openGradient(); else if (t === 'lassofill' && this.sheetStack.every(x => x.id !== 'lasso')) this.openLassoFill(); else if (t !== 'gradient' && t !== 'lassofill') { this.closeSheet('grad'); this.closeSheet('lasso'); } return r; };

  /* color de las plumas degradadas */
  const da = window.dabAt; if (typeof dabAt === 'function') {
    const orig = dabAt; window.dabAt = dabAt = function (q) { const b = op && op.b; if (b && b.grad) { const g = (GRADS[b.grad] || GRADS['Arcoíris'])(), t = op.dist / (b.period || 800); op.col = gradColorAt(g, b.pingpong ? 1 - Math.abs((t % 2) - 1) : t); } return orig(q); };
  }

  /* reglas de perspectiva en el panel */
  const or = UI.openRuler; UI.openRuler = function () { or.call(this); const s = $('#sh-ruler .sh-body'); if (!s) return; const box = el('<div style="margin:8px 0 4px"></div>'); box.appendChild(el('<div class="sec-t">Perspectiva</div>')); box.appendChild(Seg([['off', 'No'], ['p1', '1 punto'], ['p2', '2 puntos'], ['p3', '3 puntos']], ['p1', 'p2', 'p3'].includes(S.ruler.mode) ? S.ruler.mode : 'off', v => { S.ruler.mode = v; RULER.ensure(); requestRender(); $('#bRuler') && $('#bRuler').classList.toggle('on', v !== 'off' || S.sym.mode !== 'off'); this.closeSheet('ruler'); this.openRuler(); })); box.appendChild(el('<div class="hm-note" style="margin:6px 2px 0">Arrastra los puntos naranjas (puntos de fuga). Tus trazos se alinean solos hacia el punto de fuga más cercano a la dirección en que dibujas, o en vertical.</div>')); s.insertBefore(box, s.children[3] || null); };
})();
