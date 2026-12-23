/* FPSpaint — Figura anime: una sola malla continua con huesos (js/vendor/anime.js),
   dedos articulados, cara dibujada, peinados generados y poses que apoyan solas en el piso. */
'use strict';

const ANI = {
  HAIR: [['no', 'Sin pelo'], ['corto', 'Corto'], ['bob', 'Melena'], ['largo', 'Largo'], ['cola', 'Cola'], ['coletas', 'Dos coletas'], ['puntas', 'En punta']],
  FACES: [['no', 'Sin cara'], ['neutral', 'Neutral'], ['feliz', 'Feliz'], ['risa', 'Risa'], ['sorpresa', 'Sorpresa'], ['enojo', 'Enojo'], ['triste', 'Triste'], ['guino', 'Guiño']],
  def(body) { return { hair: body === 'hombre' ? 'puntas' : body === 'chibi' ? 'coletas' : 'bob', face: 'neutral', suit: true, hairCol: body === 'hombre' ? '#4a4f63' : body === 'chibi' ? '#e79ab4' : '#8c6f9e', eyeCol: '#4f86c6', suitCol: body === 'hombre' ? '#59647a' : '#7d86a8' }; },
  cache: {},
  data(sex) {
    if (this.cache[sex]) return this.cache[sex];
    const A = window.ANIME[sex], raw = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
    const f = (a, k) => Float32Array.from(a, v => v * k);
    const ww = f(new Uint8Array(raw(A.ww)), 1); for (let i = 0; i < ww.length; i += 4) { const t = ww[i] + ww[i + 1] + ww[i + 2] + ww[i + 3] || 1; for (let k = 0; k < 4; k++) ww[i + k] /= t; } // los pesos deben sumar 1 exacto
    return this.cache[sex] = { hs: A.hs, bones: A.bones, names: A.names, n: A.n, p: f(new Int16Array(raw(A.p)), 1 / 16000), nr: f(new Int8Array(raw(A.nr)), 1 / 127), idx: new Uint16Array(raw(A.i)), wi: new Uint8Array(raw(A.wi)), ww, suit: f(new Int8Array(raw(A.suit)), 1 / 1000), dz: f(new Int16Array(raw(A.dz)), 1 / 16000), face: { w: A.face.w, h: A.face.h, p: f(new Int16Array(raw(A.face.p)), 1 / 16000) } };
  },
};

/* ---------- peinados: casquete + mechones barridos con punta ---------- */
ANI.hair = function (T, kind, male) {
  const P = [], N = [], I = [], C = [0, .121, -.008], R = [.0865, .0985, .093], k = male ? 1.02 : 1;
  const on = (az, el, e) => { const ce = Math.cos(el), n = [Math.sin(az) * ce, Math.sin(el), Math.cos(az) * ce]; return [C[0] + n[0] * (R[0] + e), C[1] + n[1] * (R[1] + e), C[2] + n[2] * (R[2] + e)]; };
  const D = Math.PI / 180, sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], nrm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }, crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // casquete: borde del pelo según el ángulo (alto al frente, bajo atrás)
  const edge = az => { const a = Math.abs(((az / D + 540) % 360) - 180); return (a < 42 ? 34 : a < 78 ? 34 - (a - 42) * 1.2 : a < 130 ? -9 - (a - 78) * .6 : -40) * D; };
  const U = 48, W = 12, b0 = 0; for (let v = 0; v <= W; v++) for (let u = 0; u <= U; u++) { const az = u / U * 2 * Math.PI, e = edge(az), el = Math.PI / 2 + (e - Math.PI / 2) * v / W, th = .0085 * Math.min(1, (W - v) / 1.5 + .15) + .0095 * Math.pow(Math.max(0, Math.sin(el)), 6), p = on(az, el, th); P.push(...p); const n = nrm([(p[0] - C[0]) / R[0], (p[1] - C[1]) / R[1], (p[2] - C[2]) / R[2]]); N.push(...n); }
  for (let v = 0; v < W; v++) for (let u = 0; u < U; u++) { const a = b0 + v * (U + 1) + u, b = a + 1, c = a + U + 1, d = c + 1; I.push(a, c, b, b, c, d); }
  // mechón: puntos de control -> curva suave, sección de lente, ancho que termina en punta
  const SEC = [[-1, 0], [-.55, .72], [0, 1], [.55, .72], [1, 0], [.5, -.6], [0, -.8], [-.5, -.6]];
  const lock = (pts, w, h, o = {}) => {
    const n = o.n || 14, cv = new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p)), false, 'centripetal'), base = P.length / 3; let prev = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n, q = cv.getPoint(t), tg = cv.getTangent(t), p = [q.x, q.y, q.z], d = nrm([tg.x, tg.y, tg.z]); let out = o.out ? o.out(p, t) : [p[0] - C[0], (p[1] - C[1]) * .55, p[2] - C[2]];
      let side = nrm(crs(d, out)); if (prev && side[0] * prev[0] + side[1] * prev[1] + side[2] * prev[2] < 0) side = side.map(v => -v); prev = side; const up = nrm(crs(side, d));
      const s = (o.root ?? .55) + (1 - (o.root ?? .55)) * Math.min(1, t * 2.6), f = s * Math.pow(Math.max(0, 1 - Math.pow(t, o.tip || 2.1)), .9), ww = Math.max(.0004, w * f), hh = Math.max(.0004, h * f);
      for (const [a, b] of SEC) { P.push(p[0] + side[0] * a * ww + up[0] * b * hh, p[1] + side[1] * a * ww + up[1] * b * hh, p[2] + side[2] * a * ww + up[2] * b * hh); const nn = nrm([side[0] * a * .75 + up[0] * (b || .0), side[1] * a * .75 + up[1] * (b || .0), side[2] * a * .75 + up[2] * (b || .0)]); N.push(...nn); }
    }
    const m = SEC.length; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = base + i * m + j, b = base + i * m + (j + 1) % m, c = a + m, d = b + m; I.push(a, b, c, b, d, c); }
  };
  const arc = (a0, e0, a1, e1, e = .010, n = 4) => { const r = []; for (let i = 0; i <= n; i++) { const t = i / n; r.push(on((a0 + (a1 - a0) * t) * D, (e0 + (e1 - e0) * t) * D, e + Math.sin(t * Math.PI) * .004)); } return r; };
  const both = f => { f(1); f(-1); };
  // flequillo
  if (kind === 'puntas') { for (const [a0, a1, e1, w, l] of [[-6, -14, 4, .017, 0], [10, 6, -2, .018, 0], [24, 30, 0, .017, 0], [-22, -34, 2, .017, 0], [40, 52, -4, .016, 0], [-40, -54, -4, .016, 0]]) lock(arc(a0, 74, a1, e1, .012), w, .007);
    both(s => { lock([on(50 * s * D, 60 * D, .006), on(66 * s * D, 24 * D, .014), on(74 * s * D, -8 * D, .012)], .021, .009, { n: 12 }); lock([on(70 * s * D, 52 * D, .006), on(84 * s * D, 16 * D, .016), on(88 * s * D, -16 * D, .014)], .021, .010, { n: 12 }); });
    let q = 0; for (const el of [58, 34, 10, -14]) for (let a = 62 + (q++ % 2) * 14; a <= 300; a += 27) { const p0 = on(a * D, (el + 14) * D, .002), p1 = on(a * D, el * D, .016), p2 = on((a + (a < 180 ? 7 : -7)) * D, (el - 16) * D, el > 20 ? .036 : .024); lock([p0, p1, p2], .019, .010, { tip: 1.7, n: 8 }); }
    for (const [a, l] of [[-28, .02], [8, .028], [38, .018], [-70, .018], [80, .018], [150, .02], [-150, .02]]) { const p0 = on(a * D, 82 * D, 0), p1 = on(a * D, 66 * D, .016), p2 = on(a * 1.05 * D, 48 * D, .022 + l); lock([p0, p1, p2], .020, .011, { tip: 1.6, n: 8 }); }
  } else if (kind !== 'no') {
    for (const [a0, a1, e1, w] of [[2, -9, -6, .0215], [12, 8, -9, .0215], [22, 24, -6, .021], [-10, -25, -8, .0215], [-22, -40, -13, .020], [32, 40, -14, .020], [-34, -54, -22, .018], [44, 55, -22, .018], [-4, 1, -1, .016]]) lock(arc(a0, 78, a1, e1, .0105 + Math.abs(a0 % 3) * .0012, 5), w, .0055, { tip: 2.1, n: 20, root: .8 });
    // mechones al lado de la cara
    const sl = kind === 'corto' ? .058 : kind === 'bob' ? .022 : -.02;
    both(s => lock([on(46 * s * D, 66 * D, .008), on(62 * s * D, 30 * D, .012), [.090 * s, .110, .040], [.088 * s, (.110 + sl) / 2, .046], [.076 * s, sl, .050]], .0145, .007, { n: 18 }));
    both(s => lock([on(60 * s * D, 60 * D, .008), on(76 * s * D, 24 * D, .012), [.096 * s, .095, .022], [.094 * s, (.095 + sl) / 2 + .008, .022], [.086 * s, sl + .014, .022]], .0155, .008, { n: 18 }));
  }
  const back = (y, n, sp, w, zoff = 0) => { for (let i = 0; i < n; i++) { const a = (84 + (192 * i) / (n - 1)), j = i % 2, s = Math.sin(a * D), c = Math.cos(a * D), yy = y + j * .014 + Math.abs(s) * .02; lock([on(a * D, 72 * D, .006), on(a * D, 34 * D, .012 + j * .003), on(a * D, 2 * D, .016 + j * .003), [s * (.098 + sp * .4), Math.max(yy + .02, .055), C[2] + c * (.104 + zoff * .4)], [s * (.090 + sp), yy, C[2] + c * (.098 + zoff)]], w, .010, { n: 24, tip: 2.5 }); } };
  if (kind === 'corto') back(.012, 13, -.022, .024);
  if (kind === 'bob') back(-.022, 15, -.004, .025);
  if (kind === 'largo') { for (let r = 0; r < 2; r++) for (let i = 0; i < 11; i++) { const a = 96 + 168 * i / 10, s = Math.sin(a * D), c = Math.cos(a * D), j = (i + r) % 2, y = -.27 + j * .03 + r * .06 + Math.abs(s) * .05; lock([on(a * D, 72 * D, .006), on(a * D, 30 * D, .013 + r * .006), on(a * D, -6 * D, .018 + r * .006), [s * .096, -.02, C[2] + c * .104 - .008], [s * .100, -.13, C[2] + c * .070 - .062], [s * .086 + (j - .5) * .01, y, C[2] + c * .05 - .080]], .027, .012, { n: 30, tip: 2.6 }); } }
  const tail = (p, dir, len, w, n) => { for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI, r = .016, o = [Math.cos(a) * r, Math.sin(a) * r * .4, Math.sin(a) * r]; lock([[p[0] + o[0] * .3, p[1] + o[1] * .3, p[2] + o[2] * .3], [p[0] + dir[0] * .035 + o[0], p[1] + .012 + o[1], p[2] + dir[2] * .035 + o[2]], [p[0] + dir[0] * .062 + o[0] * 1.9, p[1] - len * .35, p[2] + dir[2] * .058 + o[2] * 1.9], [p[0] + dir[0] * .058 + o[0] * 1.6, p[1] - len * .72, p[2] + dir[2] * .05 + o[2] * 1.6], [p[0] + dir[0] * .05 + o[0] * .4, p[1] - len * (1 - (i % 3) * .06), p[2] + dir[2] * .035 + o[2] * .4]], w, w * .7, { n: 26, tip: 2.4, out: q => [Math.cos(a), .1, Math.sin(a)] }); } };
  if (kind === 'cola') { back(.03, 13, -.04, .022, -.03); tail([0, .175, -.108], [0, 0, -1], .33, .020, 7); }
  if (kind === 'coletas') { back(.03, 13, -.034, .022, -.03); both(s => tail([.083 * s, .155, -.035], [s, 0, -.35], .27, .018, 7)); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P.map((v, i) => v * k), 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setIndex(I); return g;
};

/* ---------- cara: se dibuja en un lienzo y se pega sobre la cabeza ---------- */
ANI.faceTex = function (kind, eye, male, hairCol) {
  const W = 640, H = 656, c = mkCanvas(W, H), x = c.getContext('2d'), s = W / .152, X = v => W / 2 + v * s, Y = v => H - (v + .006) * s, col = parseHex(eye), dk = f => hex(...col.map(v => Math.round(v * f))), lt = f => hex(...col.map(v => Math.round(v + (255 - v) * f)));
  x.lineCap = x.lineJoin = 'round'; const line = '#3a2730', hc = parseHex(hairCol), brow = hex(...hc.map(v => Math.round(v * .55)));
  const E = { neutral: { o: 1, b: 0, m: 'n' }, feliz: { o: .94, b: .003, m: 's' }, risa: { o: 0, up: 1, b: .005, m: 'o' }, sorpresa: { o: 1.12, b: .009, m: 'c', ir: .8 }, enojo: { o: .8, b: -.006, a: .30, m: 'f' }, triste: { o: .84, b: .002, a: -.28, m: 'f2' }, guino: { o: 1, b: .003, m: 's', w: 1 } }[kind]; if (!E) return null;
  const ey = .067, hw = male ? .0170 : .0200, hh = (male ? .0135 : .0200);
  for (const q of [-1, 1]) {
    x.save(); x.translate(X(q * .0365), Y(ey)); x.scale(q * s, -s); // de aquí en metros, +x hacia afuera
    const shut = E.o === 0 || (E.w && q === 1);
    if (shut) { x.strokeStyle = line; x.lineWidth = .0034; const k = E.up || E.w ? 1 : -1; x.beginPath(); x.moveTo(-hw, -.004 * k); x.quadraticCurveTo(0, .013 * k, hw * 1.05, -.005 * k); x.stroke(); }
    else {
      const top = hh * E.o, tilt = (E.a || 0) * .011, sh = () => { x.beginPath(); x.moveTo(-hw * .98, -.001 - tilt * .9); x.bezierCurveTo(-hw * .75, top * .95 - tilt, hw * .35, top * 1.22, hw * .98, top * .28 + tilt * .4); x.bezierCurveTo(hw * .98, -hh * .55, hw * .45, -hh * .98, 0, -hh * .98); x.bezierCurveTo(-hw * .55, -hh * .98, -hw * .92, -hh * .55, -hw * .98, -.001 - tilt * .9); x.closePath(); };
      sh(); x.fillStyle = '#fffdfb'; x.fill(); x.save(); sh(); x.clip();
      const ir = E.ir || 1, iw = .0128 * ir * (male ? .82 : 1), ih = .0180 * ir * (male ? .78 : 1), g = x.createLinearGradient(0, ih, 0, -ih); g.addColorStop(0, dk(.34)); g.addColorStop(.42, dk(.78)); g.addColorStop(1, lt(.42));
      x.fillStyle = g; x.beginPath(); x.ellipse(-.0008, 0, iw, ih, 0, 0, 7); x.fill(); x.strokeStyle = dk(.3); x.lineWidth = .0011; x.stroke();
      x.fillStyle = dk(.2); x.beginPath(); x.ellipse(-.0008, .0008, iw * .42, ih * .44, 0, 0, 7); x.fill();
      x.fillStyle = lt(.68); x.globalAlpha = .8; x.beginPath(); x.ellipse(-.0008, -ih * .62, iw * .6, ih * .24, 0, 0, 7); x.fill(); x.globalAlpha = 1;
      x.fillStyle = 'rgba(70,50,80,.24)'; x.beginPath(); x.rect(-hw * 1.2, top * .42, hw * 2.4, .03); x.fill();
      x.fillStyle = '#fff'; x.beginPath(); x.ellipse(-q * .0042, ih * .45, .0036, .0044, 0, 0, 7); x.fill(); x.beginPath(); x.ellipse(q * .0045, -ih * .42, .0018, .0020, 0, 0, 7); x.fill(); x.restore();
      x.fillStyle = line; x.beginPath(); x.moveTo(-hw * 1.02, -.0016 - tilt * .9); x.bezierCurveTo(-hw * .78, top * .98 - tilt, hw * .35, top * 1.27, hw * 1.2, top * .16 + tilt * .4); x.lineTo(hw * 1.02, top * .46 + tilt * .4); x.bezierCurveTo(hw * .3, top * 1.27 + .0034, -hw * .8, top * 1.05 + .0022 - tilt, -hw * 1.02, -.0016 - tilt * .9); x.fill();
      if (!male) { x.beginPath(); x.moveTo(hw * .85, top * .62); x.lineTo(hw * 1.36, top * .74); x.lineTo(hw * 1.02, top * .22); x.fill(); }
      x.strokeStyle = line; x.lineWidth = .0010; x.beginPath(); x.moveTo(hw * .92, -hh * .45); x.quadraticCurveTo(hw * .6, -hh * .98, hw * .05, -hh * 1.02); x.stroke();
      x.globalAlpha = .5; x.lineWidth = .0009; x.beginPath(); x.moveTo(-hw * .6, top * 1.12 + .004); x.quadraticCurveTo(hw * .2, top * 1.36 + .005, hw * .98, top * .82 + .003); x.stroke(); x.globalAlpha = 1;
    }
    const by = (male ? .0270 : .0315) + E.b, a = (E.a || 0) * .02; x.strokeStyle = brow; x.lineWidth = male ? .0034 : .0021; x.beginPath(); x.moveTo(-hw * .85, by - a); x.quadraticCurveTo(hw * .1, by + .0045, hw * 1.15, by - .0025 + a * .8); x.stroke();
    if (!male || kind === 'risa') { x.fillStyle = `rgba(255,120,120,${kind === 'feliz' || kind === 'risa' ? .30 : .16})`; x.filter = 'blur(6px)'; x.beginPath(); x.ellipse(.006, -.024, .011, .0055, 0, 0, 7); x.fill(); x.filter = 'none'; }
    x.restore();
  }
  x.save(); x.translate(X(0), Y(.0225)); x.scale(s, -s); x.strokeStyle = '#7a3b40'; x.lineWidth = .0014; x.beginPath();
  if (E.m === 'n') { x.moveTo(-.0075, .0004); x.quadraticCurveTo(0, -.0012, .0075, .0004); x.stroke(); }
  else if (E.m === 's') { x.moveTo(-.0115, .0022); x.quadraticCurveTo(0, -.0048, .0115, .0022); x.stroke(); }
  else if (E.m === 'f') { x.moveTo(-.0085, -.0018); x.quadraticCurveTo(0, .0022, .0085, -.0018); x.stroke(); }
  else if (E.m === 'f2') { x.moveTo(-.0065, -.0018); x.quadraticCurveTo(0, .0018, .0065, -.0018); x.stroke(); }
  else { const o = E.m === 'o'; x.beginPath(); if (o) { x.moveTo(-.0135, .0045); x.quadraticCurveTo(0, .0015, .0135, .0045); x.quadraticCurveTo(.0105, -.0135, 0, -.0135); x.quadraticCurveTo(-.0105, -.0135, -.0135, .0045); } else x.ellipse(0, -.001, .0052, .0068, 0, 0, 7); x.fillStyle = '#8c2f3c'; x.fill(); x.save(); x.clip(); x.fillStyle = '#e8808a'; x.beginPath(); x.ellipse(0, -.013, .008, .006, 0, 0, 7); x.fill(); if (o) { x.fillStyle = '#fff'; x.beginPath(); x.ellipse(0, .0045, .0125, .0036, 0, 0, 7); x.fill(); } x.restore(); x.stroke(); }
  x.restore(); return c;
};

Object.assign(FIG, {
  /* sombreado: luz + color de sombra (no gris), con corte suave */
  toonMat(color, suit) {
    const T = this.T, s = this.st.style, o = { color: new T.Color(color) }, m = s.shade === 'anime' ? new T.MeshToonMaterial({ ...o, gradientMap: this.grad }) : s.shade === 'plano' ? new T.MeshBasicMaterial(o) : new T.MeshLambertMaterial(o);
    if (suit) { const u = { value: new T.Color(suit) }; m.onBeforeCompile = sh => { sh.uniforms.uSuit = u; sh.vertexShader = 'attribute float suit;varying float vSuit;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSuit=suit;'); sh.fragmentShader = 'uniform vec3 uSuit;varying float vSuit;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nfloat sw=fwidth(vSuit);diffuseColor.rgb=mix(diffuseColor.rgb,uSuit,smoothstep(-sw,sw,vSuit));diffuseColor.rgb*=1.-.45*(1.-smoothstep(sw*.6,sw*1.8,abs(vSuit)));'); }; m.customProgramCacheKey = () => 'suit' + s.shade; }
    return m;
  },
  hairMat(color) { // pelo con aro de brillo
    const m = this.toonMat(color), T = this.T, k = this.st.style.shade; m.side = T.DoubleSide; m.onBeforeCompile = sh => { sh.vertexShader = 'varying vec3 vHn;varying vec3 vHp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHn=normalize(position-vec3(0.,.121,-.008));vHp=normal;'); sh.fragmentShader = 'varying vec3 vHn;varying vec3 vHp;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nfloat az=atan(vHn.x,vHn.z);float zz=abs(fract(az*5.5)-.5)*.11+abs(fract(az*2.3+.3)-.5)*.06;float d=vHn.y-.60;float w=fwidth(d)*1.2;float r=smoothstep(-.035-zz,-.035-zz+w,d)*(1.-smoothstep(.035+zz*.4,.035+zz*.4+w,d));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.),r*.30);'); }; m.customProgramCacheKey = () => 'hair' + k; return m;
  },
  lineMat(px, skin, color = 0x3b2a33) { // contorno de grosor parejo en pantalla
    const T = this.T, m = new T.MeshBasicMaterial({ color, side: T.BackSide }); m.onBeforeCompile = sh => { sh.uniforms.uPx = this.uPx = this.uPx || { value: new T.Vector2(.001, .001) }; sh.vertexShader = 'uniform vec2 uPx;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\nvec3 oN=${skin ? 'objectNormal' : 'normal'};vec3 vn=normalize(normalMatrix*oN);gl_Position.xy+=vn.xy*uPx*${px.toFixed(2)}*gl_Position.w*clamp(3.2/gl_Position.w,.55,1.6);`); }; m.customProgramCacheKey = () => 'ln' + px + skin; return m;
  },
  buildAnime() {
    const T = this.T, st = this.st, bp = st.bp, sex = st.body === 'hombre' ? 'hombre' : 'mujer', D = ANI.data(sex), V = T.Vector3, Q = T.Quaternion; if (this.root) { this.scene.remove(this.root); this.root.traverse(o => { if (o.geometry && o.userData.own) o.geometry.dispose(); }); } this.extraHide();
    const a = st.ani = Object.assign(ANI.def(st.body), st.ani || {}), root = new T.Group(); this.root = root; this.scene.add(root); this.mat = this.mats(); this.bones = {}; this.fb = {}; this.def = {}; this.parts = []; this.handles = []; this.objFingers = this.fingers = null;
    const ch = bp.chibi, kL = ch ? .60 : 1, kT = ch ? .70 : 1, kH = ch ? 1.12 : 1, limb = n => /^(uarm|farm|thigh|shin)/.test(n), fin = n => /^f\d\d_/.test(n), hand = n => fin(n) || n.startsWith('hand'), M0 = {}, M1 = {}, SC = {}, all = [], one = new V(1, 1, 1);
    for (const n of D.names) {
      const d = D.bones[n], p = d.parent, b = new T.Bone(); b.name = n; let [x, y, z] = d.pos;
      const m0 = new T.Matrix4().compose(new V(x, y, z), new Q(...d.q), one); M0[n] = p ? M0[p].clone().multiply(m0) : m0;
      if (p && limb(p)) y *= kL; if (p === 'hips' || p === 'spine' || p === 'chest') y *= kT; if (n.startsWith('uarm') || n.startsWith('clav')) x *= bp.sh; if (n.startsWith('thigh')) x *= bp.hip * (ch ? .92 : 1); if (fin(n)) { x *= kH; y *= kH; z *= kH; }
      if (n === 'hips') y = (D.bones.shin_L.len + D.bones.thigh_L.len) * kL + .066 * kH - D.bones.thigh_L.pos[1] * kT;
      if (n === 'head' && ch) y *= .55;
      b.position.set(x, y, z); b.quaternion.set(...d.q); const m1 = new T.Matrix4().compose(b.position, b.quaternion, one); M1[n] = p ? M1[p].clone().multiply(m1) : m1;
      const th = bp.th, s = limb(n) ? [th, kL, th] : n === 'chest' || n.startsWith('clav') ? [bp.sh * (.5 + th / 2), kT, .5 + th / 2] : n === 'spine' ? [th, kT, th] : n === 'hips' ? [bp.hip * (.5 + th / 2), kT, .5 + th / 2] : n === 'neck' ? [th, kT, th] : n === 'head' ? [bp.head, bp.head, bp.head] : [kH, kH, kH]; SC[n] = new V(...s);
      (p ? this.bones[p] || this.fb[p] : root).add(b); (fin(n) ? this.fb : this.bones)[n] = b; b.userData = { ax: new V(...d.ax), len: d.len * (limb(n) ? kL : hand(n) ? kH : n === 'head' ? bp.head : /^(hips|spine|chest|neck)$/.test(n) ? kT : 1), q0: b.quaternion.clone() }; this.def[n] = b.position.clone(); all.push(b);
    }
    // adaptar la malla a las proporciones elegidas
    const F = D.names.map(n => M1[n].clone().scale(SC[n]).multiply(M0[n].clone().invert()).elements), NF = D.names.map((n, i) => new T.Matrix3().getNormalMatrix(new T.Matrix4().fromArray(F[i])).elements), nv = D.n, P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), dzk = bp.bust - 1;
    for (let i = 0; i < nv; i++) { const x = D.p[i * 3], y = D.p[i * 3 + 1], z = D.p[i * 3 + 2] + D.dz[i] * dzk, u = D.nr[i * 3], v = D.nr[i * 3 + 1], w = D.nr[i * 3 + 2]; let X = 0, Y = 0, Z = 0, A = 0, B = 0, C = 0; for (let k = 0; k < 4; k++) { const wt = D.ww[i * 4 + k]; if (!wt) continue; const e = F[D.wi[i * 4 + k]], f = NF[D.wi[i * 4 + k]]; X += wt * (e[0] * x + e[4] * y + e[8] * z + e[12]); Y += wt * (e[1] * x + e[5] * y + e[9] * z + e[13]); Z += wt * (e[2] * x + e[6] * y + e[10] * z + e[14]); A += wt * (f[0] * u + f[3] * v + f[6] * w); B += wt * (f[1] * u + f[4] * v + f[7] * w); C += wt * (f[2] * u + f[5] * v + f[8] * w); } const l = Math.hypot(A, B, C) || 1; P[i * 3] = X; P[i * 3 + 1] = Y; P[i * 3 + 2] = Z; N[i * 3] = A / l; N[i * 3 + 1] = B / l; N[i * 3 + 2] = C / l; }
    const g = new T.BufferGeometry(); let idx = D.idx; const dom = this.dom = i => { let b = 0, w = -1; for (let k = 0; k < 4; k++) if (D.ww[i * 4 + k] > w) { w = D.ww[i * 4 + k]; b = D.wi[i * 4 + k]; } return D.names[b]; };
    if (st.only === 'hand') { const ok = new Uint8Array(nv), hr = D.names.map(n => hand(n) && n.endsWith('_R')), fr = D.names.indexOf('farm_R'), inv = M1.hand_R.clone().invert(), v = new V(); for (let i = 0; i < nv; i++) { let s = 0; for (let k = 0; k < 4; k++) { const b = D.wi[i * 4 + k]; if (hr[b] || b === fr) s += D.ww[i * 4 + k]; } v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(inv); ok[i] = s > .9 && v.y < .10; } const r = []; for (let i = 0; i < idx.length; i += 3) if (ok[idx[i]] && ok[idx[i + 1]] && ok[idx[i + 2]]) r.push(idx[i], idx[i + 1], idx[i + 2]); idx = new Uint16Array(r); }
    g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); if (dzk < -.15 && D.dz.some(v => v > 0)) { const t = new T.BufferGeometry(); t.setAttribute('position', g.attributes.position); t.setIndex(new T.BufferAttribute(D.idx, 1)); t.computeVertexNormals(); const tn = t.attributes.normal.array; for (let i = 0; i < nv; i++) if (D.dz[i] > .001) for (let k = 0; k < 3; k++) N[i * 3 + k] = tn[i * 3 + k]; }
    g.setAttribute('suit', new T.BufferAttribute(D.suit, 1)); g.setAttribute('skinIndex', new T.BufferAttribute(Uint16Array.from(D.wi), 4)); g.setAttribute('skinWeight', new T.BufferAttribute(D.ww, 4)); g.setIndex(new T.BufferAttribute(idx, 1)); g.boundingSphere = new T.Sphere(new V(), 1e4);
    root.updateMatrixWorld(true); const sk = new T.Skeleton(all), mesh = new T.SkinnedMesh(g, this.toonMat(st.style.color, a.suit && st.only !== 'hand' ? a.suitCol : null)); mesh.frustumCulled = false; mesh.userData = { bone: 'chest', skin: true, own: true }; root.add(mesh); mesh.bind(sk, new T.Matrix4()); this.parts.push(mesh);
    if (st.style.outline) { const o = new T.SkinnedMesh(g, this.lineMat(1.5, true)); o.frustumCulled = false; root.add(o); o.bind(sk, new T.Matrix4()); }
    if (st.only !== 'hand') this.buildHead(D, a, sex === 'hombre');
    root.scale.setScalar(bp.h); this.addHandles(1, .128 * bp.head);
    this.handles = this.handles.filter(h => { const n = h.userData.bone; if (n.startsWith('clav') || n === 'neck' || (st.only === 'hand' && n !== 'hand_R')) { h.parent.remove(h); return false; } h.scale.multiplyScalar(st.only === 'hand' ? .3 : .72); if (n === 'head') h.position.set(0, .262 * bp.head, 0); if (n.startsWith('hand')) h.position.set(0, -.05 * kH, 0); if (n.startsWith('foot')) h.position.set(0, -.03, .06 * kH); return true; });
    this.applyPose(); this.applyHands();
  },
  buildHead(D, a, male) {
    const T = this.T, st = this.st, hd = this.bones.head, S = st.bp.head, add = (g, m, sc = S) => { const o = new T.Mesh(g, m); o.scale.setScalar(sc); o.userData = { bone: 'head', own: true }; o.frustumCulled = false; hd.add(o); return o; };
    if (a.hair !== 'no') { const g = ANI.hair(T, a.hair, male), h = this.hairMat(a.hairCol); this.parts.push(add(g, h, S * D.hs)); if (st.style.outline) add(g, this.lineMat(1.1, false), S * D.hs); }
    const f = D.face, uv = [], I = [], P = Float32Array.from(f.p), z = i => f.p[i * 3 + 2]; for (let j = 0; j < f.h; j++) for (let i = 0; i < f.w; i++) { uv.push(i / (f.w - 1), j / (f.h - 1)); P[(j * f.w + i) * 3 + 2] += .0009; }
    for (let j = 0; j < f.h - 1; j++) for (let i = 0; i < f.w - 1; i++) { const q = [j * f.w + i, j * f.w + i + 1, (j + 1) * f.w + i, (j + 1) * f.w + i + 1], zs = q.map(z); if (Math.min(...zs) < .012 || Math.max(...zs) - Math.min(...zs) > .03) continue; I.push(q[0], q[1], q[2], q[1], q[3], q[2]); }
    const c = ANI.faceTex(a.face, a.eyeCol, male, a.hairCol);
    if (c) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(I); const tx = new T.CanvasTexture(c); tx.anisotropy = 4; const m = new T.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }); add(g, m).renderOrder = 1; }
    if (st.style.guides) { const w = f.w, mk = (ids, m) => { const l = new T.Line(new T.BufferGeometry().setFromPoints(ids.filter(i => z(i) > .012).map(i => new T.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2] + .0012))), m); l.scale.setScalar(S); l.renderOrder = 2; hd.add(l); }; mk([...Array(f.h).keys()].map(j => j * w + (w - 1) / 2), this.mat.guide); mk([...Array(w).keys()].map(i => Math.round((.067 + .006) / .156 * (f.h - 1)) * w + i), this.mat.guide2); }
  },
  animeHands() {
    const T = this.T, X = new T.Vector3(1, 0, 0), Z = new T.Vector3(0, 0, 1), D = Math.PI / 180;
    for (const s of ['L', 'R']) { const q = s === 'L' ? 1 : -1, v = this.st.hands[s] === '_custom' && this.st.fing ? this.st.fing : this.HANDS[this.st.hands[s]] || this.HANDS.relajada;
      for (let f = 0; f < 5; f++) for (let k = 0; k < 3; k++) { const b = this.fb[`f${f}${k}_${s}`]; if (!b) continue; const a = v[f] * D; b.quaternion.copy(b.userData.q0);
        if (f === 0) { if (k === 0) b.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(Z, -q * a * .55)).premultiply(new T.Quaternion().setFromAxisAngle(X, a * .30)); else b.quaternion.multiply(new T.Quaternion().setFromAxisAngle(X, a * .62)); }
        else { if (k === 0 && v[f] > 40) b.quaternion.slerp(new T.Quaternion(), Math.min(1, (v[f] - 40) / 40)); b.quaternion.multiply(new T.Quaternion().setFromAxisAngle(Z, -q * a * [.86, 1.02, .7][k])); } } }
  },
  /* apoya la figura en el piso y la encuadra */
  ground(air) { this.root.position.set(0, 0, 0); this.root.updateMatrixWorld(true); const b = this.lowest(); this.root.position.y = -b + (air || 0) * this.st.bp.h; this.savePose(); },
  lowest() { const m = this.parts[0], T = this.T, v = new T.Vector3(); let lo = 1e9; if (!m || !m.isSkinnedMesh) return 0; m.skeleton.update(); const n = m.geometry.attributes.position.count; for (let i = 0; i < n; i += 5) { v.fromBufferAttribute(m.geometry.attributes.position, i); m.boneTransform(i, v); v.applyMatrix4(m.matrixWorld); if (v.y < lo) lo = v.y; } return lo; },
  frame() { const m = this.parts[0], T = this.T; if (!m) return; this.root.updateMatrixWorld(true); const bx = new T.Box3(), v = new T.Vector3(); if (m.isSkinnedMesh) { m.skeleton.update(); for (let i = 0; i < m.geometry.attributes.position.count; i += 7) { v.fromBufferAttribute(m.geometry.attributes.position, i); m.boneTransform(i, v); bx.expandByPoint(v.applyMatrix4(m.matrixWorld)); } for (const o of this.parts) if (o !== m && o.geometry) { o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox; for (let i = 0; i < 8; i++) bx.expandByPoint(o.localToWorld(v.set(i & 1 ? b.min.x : b.max.x, i & 2 ? b.min.y : b.max.y, i & 4 ? b.min.z : b.max.z))); } } else bx.setFromObject(this.root); const c = bx.getCenter(v), r = Math.max(bx.max.y - bx.min.y, Math.hypot(bx.max.x - bx.min.x, bx.max.z - bx.min.z) / Math.min(1.2, doc.w / doc.h)) / 2, k = this.st.cam; Object.assign(k, { tx: c.x, ty: c.y, tz: c.z, dist: r * 1.16 / Math.tan(k.fov * Math.PI / 360) + .25 }); },
  applyPreset(P) {
    const T = this.T, D = Math.PI / 180, st = this.st; st.pose = {}; st.root = [0, 0, 0]; st.rootR = (P._r || [0, 0, 0]).map(v => v * D); if (P._h) st.hands = { L: P._h[0], R: P._h[1] };
    for (const n in P) { if (n[0] === '_') continue; const [x, y, z, tw] = P[n], q = new T.Quaternion().setFromEuler(new T.Euler(x * D, y * D, z * D, 'XYZ')); if (tw) q.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), tw * D)); st.pose[n] = [q.x, q.y, q.z, q.w]; }
    this.applyPose();
    for (const [e, ref, p] of P._ik || []) { this.root.updateMatrixWorld(true); const c = st.bp.chibi; this.solveIK(e, this.bones[ref].localToWorld(new T.Vector3(p[0] * (c ? 1.05 : 1), p[1] * (c ? .72 : 1), p[2]))); }
    for (const n in P._w || {}) { const [x, y, z] = P._w[n].map(v => v * D); this.bones[n].quaternion.setFromEuler(new T.Euler(x, y, z, 'XYZ')); }
    this.savePose(); this.applyHands(); if (st.only !== 'hand') { this.ground(P._air); if (P._cam) { [st.cam.th, st.cam.ph] = P._cam; st._pc = 1; } else if (st._pc) { st.cam.ph = 1.47; st._pc = 0; } this.frame(); }
  },
  APOSES: {
    'De pie': { uarm_L: [2, 0, 9], uarm_R: [2, 0, -9], farm_L: [-10, 0, 0], farm_R: [-10, 0, 0], thigh_L: [0, 0, 2.5], thigh_R: [0, 0, -2.5], foot_L: [0, 8, -2.5], foot_R: [0, -8, 2.5], _h: ['relajada', 'relajada'] },
    'Casual': { hips: [0, 6, 5], spine: [0, -3, -6], chest: [0, -4, -5], head: [2, 6, 7], thigh_L: [-3, 0, -3], thigh_R: [-16, -14, -9], shin_R: [22, 0, 0], foot_R: [-4, -12, 4], uarm_L: [6, 0, 34], farm_L: [-60, 0, 0], uarm_R: [4, 0, -11], farm_R: [-18, 0, 0], _ik: [['hand_L', 'hips', [.150, .055, .015]]], _w: { hand_L: [-30, 0, -40] }, _h: ['relajada', 'relajada'] },
    'Pose T': { uarm_L: [0, 0, 90], uarm_R: [0, 0, -90], _h: ['abierta', 'abierta'] },
    'Pose A': { uarm_L: [0, 0, 45], uarm_R: [0, 0, -45], thigh_L: [0, 0, 6], thigh_R: [0, 0, -6], foot_L: [0, 0, -6], foot_R: [0, 0, 6], _h: ['abierta', 'abierta'] },
    'Caminar': { hips: [2, -7, 0], spine: [2, 6, 0], chest: [0, 9, 0], head: [0, -8, 0], thigh_L: [-26, 0, -1], shin_L: [6, 0, 0], foot_L: [-8, 0, 0], thigh_R: [17, 0, 1], shin_R: [20, 0, 0], foot_R: [16, 0, 0], uarm_L: [24, 0, 8], farm_L: [-14, 0, 0], uarm_R: [-24, 0, -7], farm_R: [-26, 0, 0], _h: ['relajada', 'relajada'] },
    'Correr': { hips: [12, -10, 0], spine: [6, 8, 0], chest: [2, 14, 0], head: [-14, -10, 0], thigh_L: [-78, 0, 0], shin_L: [82, 0, 0], foot_L: [6, 0, 0], thigh_R: [24, 0, 0], shin_R: [58, 0, 0], foot_R: [34, 0, 0], uarm_L: [52, 0, 12], farm_L: [-88, 0, 0], uarm_R: [-46, 0, -10], farm_R: [-98, 0, 0], _h: ['puño', 'puño'], _air: .05 },
    'Saltar': { hips: [8, 14, 4], spine: [-8, 0, 0], chest: [-8, 6, 0], head: [-10, -8, 4], thigh_L: [-76, 0, 6], shin_L: [104, 0, 0], foot_L: [26, 0, 0], thigh_R: [8, 0, -8], shin_R: [66, 0, 0], foot_R: [38, 0, 0], uarm_L: [-10, 0, 142], farm_L: [0, 0, 22, 60], uarm_R: [16, 0, -76], farm_R: [-18, 0, -14], _h: ['puño', 'abierta'], _air: .22 },
    'Sentada': { spine: [4, 0, 0], thigh_L: [-86, 0, -1], thigh_R: [-86, 0, 1], shin_L: [86, 0, 0], shin_R: [86, 0, 0], uarm_L: [-22, 0, 10], uarm_R: [-22, 0, -10], farm_L: [-40, 0, 0], farm_R: [-40, 0, 0], _ik: [['hand_L', 'thigh_L', [.0, -.27, .085]], ['hand_R', 'thigh_R', [.0, -.27, .085]]], _w: { hand_L: [-28, 60, 0], hand_R: [-28, -60, 0] }, _h: ['relajada', 'relajada'] },
    'Sentada en el suelo': { hips: [-8, 0, 0], spine: [10, 0, 0], chest: [6, 0, 0], head: [2, 0, 6], thigh_L: [-112, -6, 4], shin_L: [128, 0, 0], foot_L: [16, 0, 0], thigh_R: [-112, 6, -4], shin_R: [128, 0, 0], foot_R: [16, 0, 0], uarm_L: [-50, 0, 14], farm_L: [-40, 0, 0], uarm_R: [-50, 0, -14], farm_R: [-40, 0, 0], _ik: [['hand_L', 'shin_L', [-.045, -.13, .060]], ['hand_R', 'shin_R', [.045, -.15, .062]]], _w: { hand_L: [0, 0, -50], hand_R: [0, 0, 50] }, _h: ['relajada', 'relajada'] },
    'Arrodillada': { spine: [2, 0, 0], thigh_L: [-58, 0, 5], thigh_R: [-58, 0, -5], shin_L: [142, 0, 0], shin_R: [142, 0, 0], foot_L: [56, 0, 0], foot_R: [56, 0, 0], uarm_L: [-14, 0, 8], uarm_R: [-14, 0, -8], farm_L: [-40, 0, 0], farm_R: [-40, 0, 0], _ik: [['hand_L', 'thigh_L', [-.01, -.22, .088]], ['hand_R', 'thigh_R', [.01, -.22, .088]]], _w: { hand_L: [-20, 60, 0], hand_R: [-20, -60, 0] }, _h: ['relajada', 'relajada'] },
    'Saludar': { hips: [0, 0, 3], spine: [0, 0, -4], chest: [0, -4, -4], head: [0, 0, 9], uarm_R: [0, 0, -98], farm_R: [0, 0, -66, -62], hand_R: [0, -28, 8], uarm_L: [2, 0, 9], farm_L: [-14, 0, 0], thigh_L: [0, 0, 0], thigh_R: [-4, -8, -5], shin_R: [8, 0, 0], _h: ['relajada', 'abierta'] },
    'Señalar': { hips: [0, -18, 0], chest: [0, -16, 0], head: [0, 28, 0], uarm_R: [-88, 0, -4], farm_R: [-4, 0, 0, 70], uarm_L: [14, 0, 30], farm_L: [-60, 0, 0], thigh_L: [-12, 0, 5], shin_L: [12, 0, 0], thigh_R: [10, 0, -7], shin_R: [6, 0, 0], _ik: [['hand_L', 'hips', [.150, .055, .015]]], _w: { hand_L: [-30, 0, -40] }, _h: ['relajada', 'señalar'] },
    'Victoria': { hips: [0, 0, -4], spine: [0, 0, 5], chest: [0, 0, 5], head: [0, 0, -10], uarm_R: [-46, 0, -34], farm_R: [-104, 0, 0], hand_R: [8, 0, 0], uarm_L: [6, 0, 36], farm_L: [-60, 0, 0], thigh_L: [-14, 10, 5], shin_L: [22, 0, 0], _ik: [['hand_R', 'head', [-.150, -.045, .125]], ['hand_L', 'hips', [.150, .055, .015]]], _w: { hand_L: [-30, 0, -40], hand_R: [0, -90, 14] }, _h: ['relajada', 'paz'] },
    'Pelea': { hips: [4, 34, 0], spine: [6, -6, 0], chest: [6, -10, 0], head: [-4, -20, 0], thigh_L: [-34, 0, 12], shin_L: [44, 0, 0], foot_L: [-8, 0, -6], thigh_R: [20, -16, -18], shin_R: [30, 0, 0], foot_R: [-10, -20, 12], uarm_L: [-56, 0, 14], farm_L: [-92, 0, 0], uarm_R: [-26, 0, -14], farm_R: [-122, 0, 0], _h: ['puño', 'puño'] },
    'Patada': { hips: [-6, 40, -14], spine: [-4, -8, 8], chest: [0, -14, 6], head: [4, -26, 4], thigh_L: [-96, -10, 14], shin_L: [8, 0, 0], foot_L: [22, 0, 0], thigh_R: [8, -20, 10], shin_R: [10, 0, 0], foot_R: [-8, 0, 4], uarm_L: [-30, 0, 30], farm_L: [-96, 0, 0], uarm_R: [10, 0, -40], farm_R: [-90, 0, 0], _h: ['puño', 'puño'] },
    'Pensar': { hips: [0, 0, 3], spine: [2, 0, -2], head: [12, -10, -6], uarm_R: [-44, 0, 4], farm_R: [-130, 0, 0], uarm_L: [-30, 0, 4], farm_L: [-88, 0, 0], _ik: [['hand_L', 'chest', [-.085, .005, .150]], ['hand_R', 'head', [-.030, -.055, .098]]], _w: { hand_R: [-14, 30, 20], hand_L: [-8, 0, -10] }, _h: ['relajada', 'pulgar'] },
    'Manos en cadera': { hips: [0, 0, 2], uarm_L: [16, 0, 40], uarm_R: [16, 0, -40], farm_L: [-60, 0, 0], farm_R: [-60, 0, 0], thigh_L: [0, 6, 7], thigh_R: [0, -6, -8], foot_L: [0, 8, -7], foot_R: [0, -8, 8], _ik: [['hand_L', 'hips', [.152, .055, .02]], ['hand_R', 'hips', [-.152, .055, .02]]], _w: { hand_L: [-30, 0, -40], hand_R: [-30, 0, 40] }, _h: ['relajada', 'relajada'] },
    'Brazos cruzados': { uarm_L: [-30, 0, 4], uarm_R: [-30, 0, -4], farm_L: [-90, 0, 0], farm_R: [-90, 0, 0], thigh_L: [0, 6, 5], thigh_R: [0, -6, -5], foot_L: [0, 6, -5], foot_R: [0, -6, 5], head: [2, 0, 0], _ik: [['hand_L', 'chest', [-.088, .020, .150]], ['hand_R', 'chest', [.088, .058, .165]]], _w: { hand_L: [-6, 0, -14], hand_R: [-6, 0, 14] }, _h: ['relajada', 'relajada'] },
    'Agachada': { hips: [18, 0, 0], spine: [12, 0, 0], chest: [6, 0, 0], head: [-22, 0, 0], thigh_L: [-128, -10, 14], thigh_R: [-128, 10, -14], shin_L: [134, 0, 0], shin_R: [134, 0, 0], foot_L: [-22, 0, 0], foot_R: [-22, 0, 0], uarm_L: [-50, 0, 6], uarm_R: [-50, 0, -6], farm_L: [-50, 0, 0], farm_R: [-50, 0, 0], _ik: [['hand_L', 'shin_L', [-.02, -.01, .066]], ['hand_R', 'shin_R', [.02, -.01, .066]]], _h: ['relajada', 'relajada'] },
    'Acostada': { _r: [-90, 0, 0], _cam: [.55, .95], head: [6, 24, 0], uarm_L: [0, 0, 128], farm_L: [0, 0, 60], uarm_R: [0, 0, -18], farm_R: [-34, 0, 0], thigh_L: [-34, 0, 6], shin_L: [58, 0, 0], foot_L: [20, 0, 0], thigh_R: [-2, 0, -4], shin_R: [6, 0, 0], foot_R: [28, 0, 0], _h: ['relajada', 'relajada'] },
    'Volar': { hips: [62, 0, 0], spine: [-14, 0, 0], chest: [-14, 0, 0], head: [-32, 0, 0], thigh_L: [10, 0, 2], shin_L: [12, 0, 0], foot_L: [44, 0, 0], thigh_R: [-22, 0, -2], shin_R: [50, 0, 0], foot_R: [44, 0, 0], uarm_R: [-150, 0, -8], farm_R: [-8, 0, 0], uarm_L: [22, 0, 16], farm_L: [-20, 0, 0], _h: ['puño', 'puño'], _air: .4 },
    _mano: { uarm_R: [0, 0, -180], farm_R: [0, 0, 0, -90] },
  },
});
