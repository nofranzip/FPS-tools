/* FPSpaint — Armonía de color: detecta los colores que usas, reconoce la regla de color
   (análogos, complementarios, tríada…) y genera paletas con luz y sombra automáticas. */
'use strict';

const HARM = {
  wheel: store.get('harmWheel', 'ryb'),  // 'ryb' rueda del pintor · 'rgb' rueda de luz
  light: store.get('harmLight', 'warm'), // luz cálida (sombras frías) o luz fría (sombras cálidas)
  scheme: null, scanned: null,

  /* ---- rueda del pintor (RYB) <-> tono RGB ---- */
  _map: [[0, 0], [30, 60], [60, 120], [120, 180], [240, 240], [280, 300], [360, 360]],
  toW(h) { if (this.wheel !== 'ryb') return h; h = ((h % 360) + 360) % 360; const m = this._map; for (let i = 1; i < m.length; i++) if (h <= m[i][0]) { const [a0, b0] = m[i - 1], [a1, b1] = m[i]; return b0 + (h - a0) / (a1 - a0) * (b1 - b0); } return h; },
  fromW(h) { if (this.wheel !== 'ryb') return ((h % 360) + 360) % 360; h = ((h % 360) + 360) % 360; const m = this._map; for (let i = 1; i < m.length; i++) if (h <= m[i][1]) { const [a0, b0] = m[i - 1], [a1, b1] = m[i]; return a0 + (h - b0) / (b1 - b0) * (a1 - a0); } return h; },
  rot(rgb, deg) { const [h, s, v] = rgb2hsv(...rgb); return hsv2rgb(this.fromW(this.toW(h) + deg), s, v); },

  /* ---- OKLab para degradados que se ven parejos ---- */
  lin: c => (c /= 255) <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4,
  gam: c => 255 * (c <= .0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - .055),
  toLab(rgb) { const [r, g, b] = rgb.map(this.lin); const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b); return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]; },
  fromLab([L, a, b]) { const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s]; },
  lch(rgb) { const [L, a, b] = this.toLab(rgb); return [L, Math.hypot(a, b), (Math.atan2(b, a) * 180 / Math.PI + 360) % 360]; },
  fromLch(L, C, H) { // reduce el croma hasta que entra en sRGB
    L = clamp(L, 0, 1); for (let i = 0; i < 24; i++) { const h = H * Math.PI / 180, c = this.fromLab([L, C * Math.cos(h), C * Math.sin(h)]); if (c.every(v => v >= -.001 && v <= 1.001)) return c.map(v => Math.round(clamp(this.gam(clamp(v, 0, 1)), 0, 255))); C *= .85; }
    return this.fromLab([L, 0, 0]).map(v => Math.round(clamp(this.gam(clamp(v, 0, 1)), 0, 255)));
  },
  lum(rgb) { const [r, g, b] = rgb.map(this.lin); return .2126 * r + .7152 * g + .0722 * b; },
  hueTo(h, target, t) { let d = ((target - h + 540) % 360) - 180; return (h + d * t + 360) % 360; },

  /* regla de sombreado: las sombras bajan valor y giran a frío, las luces suben y giran a cálido (o al revés con luz fría) */
  ramp(rgb, n = 7) {
    const [L0, C0, H0] = this.lch(rgb), warm = this.light === 'warm', shH = warm ? 280 : 60, hiH = warm ? 85 : 230, out = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1) * 2 - 1; // -1 sombra profunda … 0 base … 1 luz
      let L, C, H;
      if (t < 0) { const k = -t; L = L0 - (L0 - .16) * k * .92; C = C0 * (1 + .15 * k - .45 * k * k); H = C0 < .02 ? H0 : this.hueTo(H0, shH, .32 * k); }
      else if (t > 0) { const k = t; L = L0 + (.97 - L0) * k * .9; C = C0 * (1 - .55 * k * k); H = C0 < .02 ? H0 : this.hueTo(H0, hiH, .25 * k); }
      else { L = L0; C = C0; H = H0; }
      out.push(t === 0 ? rgb.slice() : this.fromLch(L, Math.max(0, C), H));
    }
    return out;
  },

  /* esquemas a partir de un color */
  SCHEMES: [
    ['mono', 'Monocromático', 'Un solo tono con distintas luces: unidad y calma', []],
    ['analog', 'Análogos', 'Vecinos en la rueda: armonía suave y natural', [-30, 30]],
    ['comp', 'Complementario', 'Opuestos: máximo contraste, úsalo de acento', [180]],
    ['split', 'Complementario dividido', 'Contraste fuerte pero más fácil de equilibrar', [150, 210]],
    ['triad', 'Tríada', 'Tres tonos equidistantes: vivo y equilibrado', [120, 240]],
    ['tetra', 'Tétrada', 'Dos pares opuestos: rico, deja uno como dominante', [60, 180, 240]],
  ],
  build(id, base) {
    const sc = this.SCHEMES.find(x => x[0] === id); if (!sc) return [base];
    if (id === 'mono') { const [h, s, v] = rgb2hsv(...base); return [base, hsv2rgb(h, s * .55, Math.min(1, v * 1.15 + .1)), hsv2rgb(h, Math.min(1, s * 1.1 + .1), v * .55)]; }
    return [base, ...sc[3].map(d => this.rot(base, d))];
  },

  /* ---- detectar los colores que usa el usuario ---- */
  used() {
    const src = (this.scanned || []).concat(S.recent.slice(0, 10).map(parseHex)).filter(Boolean), chrom = [], neutral = [];
    for (const c of src) {
      const [h, s, v] = rgb2hsv(...c);
      if (s < .14 || v < .1) { if (neutral.length < 3 && !neutral.some(n => Math.abs(rgb2hsv(...n)[2] - v) < .15)) neutral.push(c); continue; }
      const w = this.toW(h), hit = chrom.find(g => Math.abs(((g.w - w + 540) % 360) - 180) < 22);
      if (hit) hit.n++; else chrom.push({ c, w, n: 1 });
    }
    chrom.sort((a, b) => b.n - a.n); return { chrom: chrom.slice(0, 5), neutral };
  },
  name(rgb) {
    const [h, s, v] = rgb2hsv(...rgb); if (s < .14) return v > .85 ? 'blanco' : v < .18 ? 'negro' : 'gris';
    const w = this.toW(h), N = [[15, 'rojo'], [45, 'naranjo rojizo'], [75, 'naranjo'], [105, 'amarillo anaranjado'], [135, 'amarillo'], [165, 'verde lima'], [200, 'verde'], [225, 'verde azulado'], [255, 'azul'], [285, 'azul violeta'], [315, 'morado'], [345, 'magenta'], [361, 'rojo']];
    let n = N.find(x => w < x[0])[1]; if (v < .4) n += ' oscuro'; else if (s < .4 && v > .7) n += ' pastel'; return n;
  },
  detect(u) {
    const ws = u.chrom.map(g => g.w), dif = (a, b) => Math.abs(((a - b + 540) % 360) - 180), base = u.chrom[0] && u.chrom[0].c;
    const near = (d, t, tol = 25) => Math.abs(d - t) <= tol;
    if (!ws.length) return { id: null, txt: 'Aún no hay colores con tono. Pinta algo o toca «Analizar dibujo».', add: [] };
    if (ws.length === 1) return { id: 'mono', txt: 'Usas un solo tono (' + this.name(base) + '). Puedes sumar un acento complementario o vecinos análogos.', add: [this.rot(base, 180), this.rot(base, 30), this.rot(base, -30)] };
    if (ws.length === 2) {
      const d = dif(ws[0], ws[1]), a = u.chrom[0].c, b = u.chrom[1].c, nm = this.name(a) + ' + ' + this.name(b);
      if (d <= 80) { const mid = this.mid(a, b); return { id: 'analog', txt: nm + ' → análogos. Combinan solos; para unirlos, usa el tono intermedio, y si quieres un acento, su complementario.', add: [mid, this.rot(mid, 180)] }; }
      if (near(d, 180, 30)) return { id: 'comp', txt: nm + ' → complementarios. Deja uno dominante (60%) y el otro de acento (10%); mezclarlos da neutros para las sombras.', add: [this.mix(a, b, .5), this.rot(a, 150), this.rot(a, 210)] };
      if (near(d, 120, 25)) { const o = this.thirdOf(ws); return { id: 'triad', txt: nm + ' → parte de una tríada. Te falta el tercer tono para completarla.', add: [this.fromHueOf(a, o)] }; }
      if (near(d, 150, 15)) return { id: 'split', txt: nm + ' → complementario dividido. Completa con el otro vecino del opuesto.', add: [this.rot(a, d > 0 ? 210 : 150), this.rot(a, 180)] };
      return { id: 'tetra', txt: nm + ' → contraste medio. Suma sus complementarios para una tétrada o quédate con uno como acento.', add: [this.rot(a, 180), this.rot(b, 180)] };
    }
    const sorted = ws.slice().sort((a, b) => a - b); let gap = 0; for (let i = 0; i < sorted.length; i++) gap = Math.max(gap, (sorted[(i + 1) % sorted.length] - sorted[i] + 360) % 360 || 360);
    const span = 360 - gap, nm = u.chrom.slice(0, 3).map(g => this.name(g.c)).join(' + ');
    if (span <= 90) return { id: 'analog', txt: nm + ' → paleta análoga. Para dar vida, agrega un acento complementario en poca cantidad.', add: [this.rot(base, 180)] };
    if (ws.length === 3 && [dif(ws[0], ws[1]), dif(ws[1], ws[2]), dif(ws[0], ws[2])].every(d => near(d, 120, 28))) return { id: 'triad', txt: nm + ' → tríada. Elige uno dominante y baja la saturación de los otros dos.', add: [this.mix(u.chrom[1].c, [128, 128, 128], .5)] };
    return { id: 'split', txt: nm + ' → paleta variada con mucho contraste. Mantén uno dominante y usa neutros para descansar la vista.', add: [this.mix(base, [128, 128, 128], .6)] };
  },
  thirdOf(ws) { const a = ws[0], b = ws[1]; const c1 = (a + 240) % 360, c2 = (a + 120) % 360; return Math.abs(((c1 - b + 540) % 360) - 180) > Math.abs(((c2 - b + 540) % 360) - 180) ? c1 : c2; },
  fromHueOf(rgb, w) { const [, s, v] = rgb2hsv(...rgb); return hsv2rgb(this.fromW(w), s, v); },
  mix(a, b, t) { const A = this.toLab(a), B = this.toLab(b); return this.fromLab(A.map((v, i) => v + (B[i] - v) * t)).map(v => Math.round(clamp(this.gam(clamp(v, 0, 1)), 0, 255))); },
  mid(a, b) { const [h1, s1, v1] = rgb2hsv(...a), [h2, s2, v2] = rgb2hsv(...b), w1 = this.toW(h1), w2 = this.toW(h2); const d = ((w2 - w1 + 540) % 360) - 180; return hsv2rgb(this.fromW(w1 + d / 2), (s1 + s2) / 2, (v1 + v2) / 2); },

  /* analizar el dibujo: colores dominantes del lienzo visible */
  scan() {
    const W = 72, H = Math.max(8, Math.round(72 * doc.h / doc.w)), c = mkCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true }), big = mkCanvas(doc.w, doc.h);
    drawLayers(big.getContext('2d'), FR().layers, {}); x.drawImage(big, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data, bins = new Map();
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4, b = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 }; b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2]; bins.set(k, b); }
    const top = [...bins.values()].sort((a, b) => b.n - a.n).map(b => [b.r / b.n | 0, b.g / b.n | 0, b.b / b.n | 0]), pick = [];
    for (const c2 of top) { const [h, s, v] = rgb2hsv(...c2); if (s < .14 && v > .9) continue; if (pick.every(p => { const a = this.toLab(p), b = this.toLab(c2); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > .09; })) pick.push(c2); if (pick.length >= 8) break; }
    this.scanned = pick; return pick.length;
  },
};

/* ---------------- interfaz ---------------- */
Object.assign(UI, {
  buildHarmSec() {
    const s = $('.psec[data-s="harm"]'); if (!s) return;
    s.innerHTML = `<div class="harm">
      <div class="hm-row"><span class="hm-t">Tus colores</span><button class="btn sm" id="hmScan">${ic('auto')} Analizar dibujo</button></div>
      <div class="hm-sw" id="hmUsed"></div>
      <div class="hm-box" id="hmDet"></div>
      <div class="hm-t">Esquema desde el color actual</div>
      <div class="hm-chips" id="hmSch"></div>
      <div class="hm-note" id="hmDesc"></div>
      <div class="hm-row"><span class="hm-t">Luz y sombra</span><div class="seg hm-seg" id="hmLight"><button data-v="warm">Luz cálida</button><button data-v="cool">Luz fría</button></div></div>
      <div id="hmRamps"></div>
      <div class="hm-t">Proporción 60 · 30 · 10</div>
      <div class="hm-prop" id="hmProp"></div>
      <div class="hm-t">Contraste de valor</div>
      <div class="hm-val" id="hmVal"></div><div class="hm-note" id="hmValTxt"></div>
      <div class="hm-row"><div class="seg hm-seg" id="hmWheel"><button data-v="ryb">Rueda de pintor</button><button data-v="rgb">Rueda de luz</button></div></div>
      <button class="btn" id="hmSave" style="width:100%;margin-top:8px">${ic('palette')} Guardar como paleta</button>
    </div>`;
    $('#hmScan', s).onclick = () => { const n = HARM.scan(); this.toast(n ? 'Encontré ' + n + ' colores en tu dibujo' : 'El lienzo está vacío'); this.renderHarm(true); };
    $$('#hmLight button', s).forEach(b => b.onclick = () => { HARM.light = b.dataset.v; store.set('harmLight', HARM.light); this.renderHarm(true); });
    $$('#hmWheel button', s).forEach(b => b.onclick = () => { HARM.wheel = b.dataset.v; store.set('harmWheel', HARM.wheel); this.renderHarm(true); });
    $('#hmSave', s).onclick = () => this.saveHarmPalette();
  },
  _sw(rgb, cls = '') { const hx = hex(...rgb), b = el(`<button class="hsw ${cls}" style="background:${hx}" title="${hx} · ${HARM.name(rgb)}"></button>`); b.onclick = () => { setColor(rgb); this.toast(HARM.name(rgb) + ' ' + hx); }; return b; },
  harmColors() { return HARM.build(HARM.scheme || 'comp', S.color.slice()); },
  renderHarm(force) {
    if (!force && this.panelTab !== 'harm') return; const s = $('.psec[data-s="harm"]'); if (!s || !$('#hmUsed', s)) return;
    const u = HARM.used(), det = HARM.detect(u);
    if (!HARM._userPick) HARM.scheme = det.id && det.id !== 'mono' ? det.id : HARM.scheme || 'comp';
    const used = $('#hmUsed', s); used.innerHTML = ''; [...u.chrom.map(g => g.c), ...u.neutral].forEach(c => used.appendChild(this._sw(c)));
    if (!used.children.length) used.innerHTML = '<span class="hm-note">Los colores que uses aparecerán aquí.</span>';
    const dd = $('#hmDet', s); dd.innerHTML = `<div>${det.txt}</div>`; if (det.add.length) { const r = el('<div class="hm-sw" style="margin-top:6px"><span class="hm-note" style="margin-right:4px">Sugerencia:</span></div>'); det.add.forEach(c => r.appendChild(this._sw(c))); dd.appendChild(r); }
    const ch = $('#hmSch', s); ch.innerHTML = '';
    for (const [id, nm] of HARM.SCHEMES) { const b = el(`<button class="${id === HARM.scheme ? 'on' : ''}">${nm}${id === det.id ? ' ★' : ''}</button>`); b.onclick = () => { HARM.scheme = id; HARM._userPick = true; this.renderHarm(true); }; ch.appendChild(b); }
    const sc = HARM.SCHEMES.find(x => x[0] === HARM.scheme); $('#hmDesc', s).textContent = sc ? sc[2] : '';
    $$('#hmLight button', s).forEach(b => b.classList.toggle('on', b.dataset.v === HARM.light)); $$('#hmWheel button', s).forEach(b => b.classList.toggle('on', b.dataset.v === HARM.wheel));
    const cols = this.harmColors(), rr = $('#hmRamps', s); rr.innerHTML = '';
    for (const c of cols) { const row = el('<div class="hm-ramp"></div>'); HARM.ramp(c).forEach((x, i) => row.appendChild(this._sw(x, i === 3 ? 'base' : ''))); rr.appendChild(row); }
    const pr = $('#hmProp', s); pr.innerHTML = ''; const pc = [cols[0], HARM.mix(cols[1] || cols[0], [128, 128, 128], .35), cols[cols.length - 1]];
    [60, 30, 10].forEach((p, i) => { const b = this._sw(pc[i]); b.style.flex = p; b.innerHTML = `<span>${p}%</span>`; b.style.color = HARM.lum(pc[i]) > .35 ? '#111' : '#fff'; pr.appendChild(b); });
    const vv = $('#hmVal', s); vv.innerHTML = ''; const ls = cols.map(c => HARM.lum(c));
    cols.forEach((c, i) => { const g = Math.round(HARM.gam(ls[i])), b = el(`<div class="hm-v"><i style="background:${hex(...c)}"></i><i style="background:${hex(g, g, g)}"></i></div>`); vv.appendChild(b); });
    const L = cols.map(c => HARM.lch(c)[0]), spread = Math.max(...L) - Math.min(...L);
    $('#hmValTxt', s).textContent = spread < .12 ? 'Estos colores tienen casi el mismo valor: en blanco y negro se confunden. Oscurece o aclara uno (usa la fila de sombras).' : spread < .25 ? 'Contraste de valor medio: bien para zonas tranquilas; para el foco, usa un tono más claro u oscuro.' : 'Buen contraste de valor: se leerá bien incluso en blanco y negro.';
  },
  saveHarmPalette() {
    const cols = []; this.harmColors().forEach(c => HARM.ramp(c, 5).forEach(x => cols.push(hex(...x))));
    HARM.used().chrom.forEach(g => cols.push(hex(...g.c)));
    const nm = 'Armonía ' + (HARM.SCHEMES.find(x => x[0] === HARM.scheme) || ['', 'color'])[1];
    PAL.list.push({ name: nm, colors: [...new Set(cols)] }); PAL.cur = PAL.list.length - 1; PAL.save(); this.toast('Paleta «' + nm + '» guardada'); this.renderPalette && this.renderPalette();
  },
});
