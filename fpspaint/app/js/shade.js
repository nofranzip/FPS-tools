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
    // forma redondeada: altura = raíz de la distancia, y la normalizamos por zona (máximo local)
    const H = new Float32Array(n), R = Math.max(w, h) * .12; for (let i = 0; i < n; i++) { const t = Math.min(1, D[i] / R); H[i] = m[i] ? Math.sqrt(1 - (1 - t) * (1 - t)) : 0; }
    // suavizado barato (caja 3x3 x2)
    for (let p = 0; p < 2; p++) { const T = H.slice(); for (let y = 1; y < h - 1; y++) for (let xx = 1; xx < w - 1; xx++) { const i = y * w + xx; if (!m[i]) continue; let s = 0, k = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = i + dy * w + dx; if (m[j]) { s += T[j]; k++; } } H[i] = s / k; } }
    return { w, h, H, m, alpha: d };
  },
  /* luz: valor de sombreado por píxel (0 = sombra, 1 = iluminado) */
  light(an) {
    const { w, h, H, m } = an, c = this.cfg, a = c.ang * Math.PI / 180, e = c.elev * Math.PI / 180, L = [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)], k = 6 + c.depth * 30, out = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let xx = 1; xx < w - 1; xx++) { const i = y * w + xx; if (!m[i]) { out[i] = -1; continue; } const nx = -(H[i + 1] - H[i - 1]) * k, ny = -(H[i + w] - H[i - w]) * k, nl = Math.hypot(nx, ny, 1); out[i] = (nx * L[0] + ny * L[1] + L[2]) / nl; }
    return out;
  },
  render() {
    const l = this.base, an = this.an, c = this.cfg, sh = this.light(an), { w, h } = an;
    const small = mkCanvas(w, h), sx = small.getContext('2d'), id = sx.createImageData(w, h), d = id.data;
    // canal R = cantidad de sombra (0..255), G = brillo
    const t1 = .78 - c.amount * .7, t2 = t1 - .28, hiT = .97 - c.hiAmt * .12;
    for (let i = 0; i < w * h; i++) { const v = sh[i]; if (v < -.5) continue; let s = 0, hi = 0;
      if (c.style === 'suave') s = clamp((t1 + .12 - v) / .3, 0, 1); else { s = v < t1 ? (c.style === 'anime3' && v < t2 ? 1 : c.style === 'anime3' ? .55 : 1) : 0; }
      if (c.hi) hi = c.style === 'suave' ? clamp((v - hiT) / .06, 0, 1) : v > hiT ? 1 : 0;
      d[i * 4] = s * 255; d[i * 4 + 1] = hi * 255; d[i * 4 + 3] = 255; }
    sx.putImageData(id, 0, 0);
    // a tamaño real, con bordes suaves o duros
    const big = mkCanvas(doc.w, doc.h), bx = big.getContext('2d', { willReadFrequently: true }); bx.imageSmoothingQuality = 'high'; if (c.soft) bx.filter = `blur(${c.soft * Math.max(doc.w, doc.h) / 400}px)`; bx.drawImage(small, 0, 0, doc.w, doc.h); bx.filter = 'none';
    const B = bx.getImageData(0, 0, doc.w, doc.h).data, base = l.ctx.getImageData(0, 0, doc.w, doc.h).data;
    const so = this.shadow.ctx.createImageData(doc.w, doc.h), ho = this.hilite.ctx.createImageData(doc.w, doc.h), SD = so.data, HD = ho.data, hard = c.style !== 'suave' && !c.soft, tone = parseHex(c.tone), cache = new Map();
    for (let i = 0; i < B.length; i += 4) { const ba = base[i + 3]; if (!ba) continue; let s = B[i] / 255, g = B[i + 1] / 255; if (hard) { s = s > .5 ? (c.style === 'anime3' && B[i] < 200 ? .55 : 1) : 0; g = g > .5 ? 1 : 0; }
      if (s > 0) { let r, gg, b; if (c.color === 'auto') { const key = base[i] << 16 | base[i + 1] << 8 | base[i + 2], deep = c.style === 'anime3' && s > .7 ? 1 : 0; let rp = cache.get(key); if (!rp) { rp = HARM.ramp([base[i], base[i + 1], base[i + 2]], 5); cache.set(key, rp); } [r, gg, b] = rp[deep ? 0 : 1]; } else [r, gg, b] = tone; SD[i] = r; SD[i + 1] = gg; SD[i + 2] = b; SD[i + 3] = (c.color === 'auto' ? (c.style === 'suave' ? 255 * s : 255) : 150 * s) * ba / 255; }
      if (g > 0) { HD[i] = 255; HD[i + 1] = 255; HD[i + 2] = 250; HD[i + 3] = 150 * g * ba / 255; } }
    this.shadow.ctx.putImageData(so, 0, 0); this.hilite.ctx.putImageData(ho, 0, 0); this.shadow.blend = c.color === 'auto' ? 'source-over' : 'multiply'; this.shadow.ver++; this.hilite.ver++; requestRender();
  },
  async open() {
    const l = AL(); if (!l || !canEdit()) return; if (this.base) return;
    UI.toast('Analizando las formas…'); await new Promise(r => setTimeout(r, 30));
    this.before = capStruct(); this.base = l; this.an = this.analyze(l);
    if (!this.an.m.some(v => v)) { UI.toast('La capa no tiene colores planos para sombrear'); this.base = null; return; }
    const f = FR(), i = f.layers.indexOf(l); this.shadow = newLayer('Sombra (auto)'); this.hilite = newLayer('Brillo (auto)');
    for (const n of [this.shadow, this.hilite]) { n.clip = true; n.folder = l.folder || null; } this.hilite.blend = 'screen';
    f.layers.splice(i + 1, 0, this.shadow, this.hilite); changed(true); this.render(); UI.refreshLayers && UI.refreshLayers(); this.panel();
  },
  finish(keep) {
    if (!this.base) return; const f = FR();
    if (!keep) { f.layers = f.layers.filter(x => x !== this.shadow && x !== this.hilite); f.active = Math.max(0, f.layers.indexOf(this.base)); changed(true); }
    else { if (!this.cfg.hi) f.layers = f.layers.filter(x => x !== this.hilite); f.active = f.layers.indexOf(this.shadow); pushUndo({ type: 'st', before: this.before, after: capStruct() }); changed(true); UI.toast('Sombreado listo: puedes retocarlo en sus capas'); }
    this.base = null; UI.closeSheet('shade'); UI.refreshLayers && UI.refreshLayers(); requestRender();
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
