/* FPSpaint — Sombreado automático: toma los colores planos de la capa, detecta cada zona
   (separadas por línea o por cambio de color), imagina su volumen y pone sombra y brillo
   según la dirección de la luz. Crea dos capas recortadas que puedes retocar. */
'use strict';

const SHADE = {
  cfg: Object.assign({ ang: 225, elev: 35, amount: .5, style: 'anime2', soft: 0, color: 'auto', tone: '#6a4fa3', hi: true, hiAmt: .35, depth: .5 }, store.get('shadeCfg', {})),
  save() { store.set('shadeCfg', this.cfg); },
  /* análisis (una vez por capa): altura de cada zona a resolución reducida */
  analyze(l) {
    const S0 = Math.min(1, 640 / Math.max(doc.w, doc.h)), w = Math.max(8, Math.round(doc.w * S0)), h = Math.max(8, Math.round(doc.h * S0));
    const c = mkCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(l.canvas, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data, n = w * h, m = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = d[i * 4 + 3]; if (a < 100) continue; const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; if (r + g + b < 120) continue; // línea oscura = borde
      let edge = false; const px = i % w, py = i / w | 0;
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const qx = px + dx, qy = py + dy; if (qx < 0 || qy < 0 || qx >= w || qy >= h) { edge = true; break; } const j = (qy * w + qx) * 4; if (d[j + 3] < 100 || Math.abs(d[j] - r) + Math.abs(d[j + 1] - g) + Math.abs(d[j + 2] - b) > 60) { edge = true; break; } }
      m[i] = edge ? 0 : 1;
    }
    // distancia al borde (chamfer 2 pasadas) = "altura" de la zona
    const D = new Float32Array(n), INF = 1e9; for (let i = 0; i < n; i++) D[i] = m[i] ? INF : 0;
    for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { const i = y * w + xx; if (!D[i]) continue; let v = D[i]; if (xx) v = Math.min(v, D[i - 1] + 1); if (y) { v = Math.min(v, D[i - w] + 1); if (xx) v = Math.min(v, D[i - w - 1] + 1.414); if (xx < w - 1) v = Math.min(v, D[i - w + 1] + 1.414); } D[i] = v; }
    for (let y = h - 1; y >= 0; y--) for (let xx = w - 1; xx >= 0; xx--) { const i = y * w + xx; if (!D[i]) continue; let v = D[i]; if (xx < w - 1) v = Math.min(v, D[i + 1] + 1); if (y < h - 1) { v = Math.min(v, D[i + w] + 1); if (xx < w - 1) v = Math.min(v, D[i + w + 1] + 1.414); if (xx) v = Math.min(v, D[i + w - 1] + 1.414); } D[i] = v; }
    // volumen: se "infla" cada zona como un globo (ecuación de Poisson); de ahí salen normales suaves
    const F = new Float32Array(n), act = []; let R = 0; for (let i = 0; i < n; i++) if (m[i]) { act.push(i); if (D[i] > R) R = D[i]; } for (const i of act) F[i] = D[i] * (R * 1.1 - D[i] * .5) * .5;
    const A = Int32Array.from(act), it = Math.min(260, Math.max(60, Math.round(R * 2.2))), om = 2 / (1 + Math.PI / Math.max(12, R * 1.6)); for (let k = 0; k < it; k++) for (let q = 0; q < A.length; q++) { const i = A[k & 1 ? A.length - 1 - q : q]; F[i] += om * ((F[i - 1] + F[i + 1] + F[i - w] + F[i + w] + 1) * .25 - F[i]); }
    return { w, h, F, m, A };
  },
  /* luz: valor de sombreado por píxel (0 = sombra, 1 = iluminado); se extiende un poco fuera de cada zona */
  light(an) {
    const { w, h, F, m, A } = an, c = this.cfg, a = c.ang * Math.PI / 180, e = c.elev * Math.PI / 180, L = [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)], k = .25 + c.depth * 1.3; let out = new Float32Array(w * h).fill(-1);
    for (const i of A) { const s = 1 / Math.sqrt(Math.max(F[i], .12)), nx = -(F[i + 1] - F[i - 1]) * .5 * s * k, ny = -(F[i + w] - F[i - w]) * .5 * s * k, nl = Math.hypot(nx, ny, 1); out[i] = (nx * L[0] + ny * L[1] + L[2]) / nl; }
    for (let p = 0; p < 5; p++) { const T = out.slice(); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (p > 1 && m[i]) continue; if (p > 1 && out[i] > -.99) continue; let s = 0, q = 0; for (const j of [i, i - 1, i + 1, i - w, i + w]) if (out[j] > -.99) { s += out[j]; q++; } if (q) T[i] = s / q; } out = T; }
    return out;
  },
  render() {
    const l = this.base, an = this.an, c = this.cfg, sh = this.light(an), { w, h } = an;
    const t1 = .78 - c.amount * .7, t2 = t1 - .28, hiT = .985 - c.hiAmt * .10, W = doc.w, Hh = doc.h, base = l.ctx.getImageData(0, 0, W, Hh).data, sw = c.style === 'suave' ? .16 : .006 + c.soft * .05, st = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
    const so = this.shadow.ctx.createImageData(doc.w, doc.h), ho = this.hilite.ctx.createImageData(doc.w, doc.h), SD = so.data, HD = ho.data, tone = parseHex(c.tone), cache = new Map();
    for (let y = 0, i = 0; y < Hh; y++) { const fy = clamp((y + .5) * h / Hh - .5, 0, h - 1.001), y0 = fy | 0, vy = fy - y0; for (let xx = 0; xx < W; xx++, i += 4) { const ba = base[i + 3]; if (!ba) continue; const fx = clamp((xx + .5) * w / W - .5, 0, w - 1.001), x0 = fx | 0, vx = fx - x0, j = y0 * w + x0; let v = 0, q = 0; for (let k = 0; k < 4; k++) { const z = sh[j + (k & 1) + (k >> 1) * w]; if (z < -.99) continue; const o = (k & 1 ? vx : 1 - vx) * (k >> 1 ? vy : 1 - vy); v += z * o; q += o; } if (q < .001) continue; v /= q;
      const s = 1 - st(t1 - sw, t1 + sw, v), s2 = c.style === 'anime3' ? 1 - st(t2 - sw, t2 + sw, v) : 0, g = c.hi ? st(hiT - sw * .4, hiT + sw * .4, v) : 0;
      if (s > 0) { let r, gg, b; if (c.color === 'auto') { const key = base[i] << 16 | base[i + 1] << 8 | base[i + 2], deep = s2 * .5; let rp = cache.get(key); if (!rp) { rp = HARM.ramp([base[i], base[i + 1], base[i + 2]], 5); cache.set(key, rp); } const p = rp[1], d = rp[0]; r = p[0] + (d[0] - p[0]) * deep; gg = p[1] + (d[1] - p[1]) * deep; b = p[2] + (d[2] - p[2]) * deep; } else [r, gg, b] = tone; SD[i] = r; SD[i + 1] = gg; SD[i + 2] = b; SD[i + 3] = (c.color === 'auto' ? 255 * s : (150 + 60 * s2) * s) * ba / 255; }
      if (g > 0) { HD[i] = 255; HD[i + 1] = 255; HD[i + 2] = 250; HD[i + 3] = 150 * g * ba / 255; } } }
    this.shadow.ctx.putImageData(so, 0, 0); this.hilite.ctx.putImageData(ho, 0, 0); this.shadow.blend = c.color === 'auto' ? 'source-over' : 'multiply'; this.shadow.ver++; this.hilite.ver++; requestRender();
  },
  async open() {
    const l = AL(); if (!l || !canEdit()) return; if (this.base) return;
    UI.toast('Analizando las formas…'); await new Promise(r => setTimeout(r, 30));
    FIG.liftView(); this.before = capStruct(); this.base = l; this.an = this.analyze(l);
    if (!this.an.m.some(v => v)) { UI.toast('La capa no tiene colores planos para sombrear'); this.base = null; FIG.dropView(); return; }
    const f = FR(), i = f.layers.indexOf(l); this.shadow = newLayer('Sombra (auto)'); this.hilite = newLayer('Brillo (auto)');
    for (const n of [this.shadow, this.hilite]) { n.clip = true; n.folder = l.folder || null; } this.hilite.blend = 'screen';
    f.layers.splice(i + 1, 0, this.shadow, this.hilite); changed(true); this.render(); UI.refreshLayers && UI.refreshLayers(); this.panel();
  },
  finish(keep) {
    if (!this.base) return; const f = FR();
    if (!keep) { f.layers = f.layers.filter(x => x !== this.shadow && x !== this.hilite); f.active = Math.max(0, f.layers.indexOf(this.base)); changed(true); }
    else { if (!this.cfg.hi) f.layers = f.layers.filter(x => x !== this.hilite); f.active = f.layers.indexOf(this.shadow); pushUndo({ type: 'st', before: this.before, after: capStruct() }); changed(true); UI.toast('Sombreado listo: puedes retocarlo en sus capas'); }
    FIG.dropView(); this.base = null; UI.closeSheet('shade'); UI.refreshLayers && UI.refreshLayers(); requestRender();
  },
  panel() {
    const c = this.cfg, upd = () => { this.save(); clearTimeout(this._t); this._t = setTimeout(() => this.render(), 60); };
    UI.sheet('shade', 'Sombreado automático', body => {
      body.appendChild(el('<div class="hm-note" style="margin:0 2px 8px">Funciona mejor con colores planos (cada parte de un color, como en tu captura). Las líneas oscuras y los cambios de color separan las zonas.</div>'));
      // rueda de dirección de la luz
      const dial = el('<div class="sh-dial"><canvas width="220" height="220"></canvas><span>Arrastra para mover la luz</span></div>'), cv = $('canvas', dial), dx = cv.getContext('2d');
      const drawDial = () => { dx.clearRect(0, 0, 220, 220); dx.fillStyle = '#2a2d33'; dx.beginPath(); dx.arc(110, 110, 100, 0, 7); dx.fill(); const a = c.ang * Math.PI / 180, r = 100 * (1 - c.elev / 90), lx = 110 + Math.cos(a) * r, ly = 110 + Math.sin(a) * r; const g = dx.createRadialGradient(lx, ly, 4, 110, 110, 70); g.addColorStop(0, '#fff'); g.addColorStop(1, '#5b5f68'); dx.fillStyle = g; dx.beginPath(); dx.arc(110, 110, 62, 0, 7); dx.fill(); dx.fillStyle = '#ffd54a'; dx.beginPath(); dx.arc(lx, ly, 11, 0, 7); dx.fill(); dx.strokeStyle = '#000'; dx.lineWidth = 2; dx.stroke(); };
      const mv = e => { const r = cv.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * 220 - 110, py = (e.clientY - r.top) / r.height * 220 - 110; c.ang = (Math.atan2(py, px) * 180 / Math.PI + 360) % 360; c.elev = clamp(90 * (1 - Math.min(100, Math.hypot(px, py)) / 100), 5, 85); drawDial(); upd(); };
      cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); mv(e); cv.onpointermove = mv; }; cv.onpointerup = () => { cv.onpointermove = null; }; drawDial(); body.appendChild(dial);
      body.appendChild(Seg([['anime2', 'Anime 2 tonos'], ['anime3', 'Anime 3 tonos'], ['suave', 'Suave']], c.style, v => { c.style = v; upd(); }));
      body.appendChild(SRow('Cantidad de sombra', { min: 0, max: 1, step: .01, value: c.amount, fmt: v => Math.round(v * 100) + '%', onInput: v => { c.amount = v; upd(); } }).el);
      body.appendChild(SRow('Volumen', { min: 0, max: 1, step: .01, value: c.depth, fmt: v => Math.round(v * 100) + '%', onInput: v => { c.depth = v; upd(); } }).el);
      body.appendChild(SRow('Borde difuminado', { min: 0, max: 4, step: .1, value: c.soft, fmt: v => v ? v.toFixed(1) : 'Duro', onInput: v => { c.soft = v; upd(); } }).el);
      body.appendChild(el('<div class="sec-t">Color de la sombra</div>'));
      body.appendChild(Seg([['auto', 'Automático (por color)'], ['tono', 'Un solo tono']], c.color === 'auto' ? 'auto' : 'tono', v => { c.color = v === 'auto' ? 'auto' : 'tono'; upd(); }));
      const tr = el('<div class="hm-sw" style="margin:6px 0"></div>'); for (const t of ['#6a4fa3', '#4f6aa3', '#a34f6a', '#7a6a5a', '#555555']) { const b = el(`<button class="hsw" style="background:${t}"></button>`); b.onclick = () => { c.tone = t; c.color = 'tono'; upd(); }; tr.appendChild(b); } body.appendChild(tr);
      const hr = el('<div class="row"><span class="lbl">Brillo</span></div>'); hr.appendChild(Toggle(c.hi, v => { c.hi = v; upd(); })); body.appendChild(hr);
      body.appendChild(SRow('Tamaño del brillo', { min: 0, max: 1, step: .01, value: c.hiAmt, fmt: v => Math.round(v * 100) + '%', onInput: v => { c.hiAmt = v; upd(); } }).el);
      const bt = el('<div style="display:flex;gap:8px;margin-top:10px"><button class="btn" style="flex:1">Cancelar</button><button class="btn pri" style="flex:2">Aplicar</button></div>'); bt.children[0].onclick = () => this.finish(false); bt.children[1].onclick = () => this.finish(true); body.appendChild(bt);
    }, { dock: true, passthrough: true, okIcon: 'check', onOk: () => this.finish(true) });
  },
};
UI.openAutoShade = () => SHADE.open();
