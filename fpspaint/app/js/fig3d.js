/* FPSpaint — Figura 3D para posar (maniquí con huesos). Diseño propio, liviano:
   ~3 mil triángulos, sombreado tipo anime, solo se redibuja cuando cambias algo.
   three.js (MIT) se carga recién cuando abres la figura, así no pesa al iniciar. */
'use strict';

const FIG = {
  on: false, T: null, st: null, hist: [], fut: [],
  async load(model) {
    const ld = src => new Promise((ok, bad) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
    if (!window.THREE) await ld('js/vendor/three.min.js'); if (model === 'maniqui') { if (!window.MANIQUI) await ld('js/vendor/maniqui.js'); } else if (!window.ANIME) await ld('js/vendor/anime.js');
    return !!window.THREE;
  },

  /* ---------- cuerpo ---------- */
  BODY: {
    mujer: { h: 1, head: 1, sh: 1, hip: 1, th: 1, bust: 1, chibi: 0 },
    hombre: { h: 1, head: 1, sh: 1, hip: 1, th: 1, bust: 1, chibi: 0 },
    chibi: { h: .8, head: 1.62, sh: .84, hip: .92, th: 1.06, bust: .25, chibi: 1 },
  },
  defState() {
    return { model: 'anime', body: 'mujer', bp: Object.assign({}, this.BODY.mujer), pose: {}, root: [0, 0, 0], rootR: [0, 0, 0], hands: { L: 'relajada', R: 'relajada' },
      cam: { th: .35, ph: 1.47, dist: 3.6, tx: 0, ty: .84, tz: 0, fov: 32 }, style: { shade: 'anime', outline: true, guides: false, color: '#ffe2d1', light: 38 } };
  },
  /* huesos: [nombre, padre, posición en el padre, dirección del hueso (eje), largo, radio] */
  SK(bp) {
    const H = bp.h, k = bp.chibi ? .78 : 1, ul = .29 * H * k, fl = .25 * H * k, tl = .43 * H * k, sl = .42 * H * k, sw = .17 * bp.sh * H, hw = .095 * bp.hip * H;
    return [
      ['hips', null, [0, (tl + sl + .06) * 1 + .04, 0], [0, 1, 0], .1 * H, 0],
      ['spine', 'hips', [0, .07 * H, 0], [0, 1, 0], .16 * H * k, 0],
      ['chest', 'spine', [0, .16 * H * k, 0], [0, 1, 0], .2 * H * k, 0],
      ['neck', 'chest', [0, .2 * H * k, 0], [0, 1, 0], .08 * H, 0],
      ['head', 'neck', [0, .08 * H, 0], [0, 1, 0], .24 * H * bp.head, 0],
      ['clav_L', 'chest', [.03, .16 * H * k, 0], [1, 0, 0], sw - .03, 0], ['clav_R', 'chest', [-.03, .16 * H * k, 0], [-1, 0, 0], sw - .03, 0],
      ['uarm_L', 'clav_L', [sw - .03, 0, 0], [0, -1, 0], ul, 0], ['uarm_R', 'clav_R', [-(sw - .03), 0, 0], [0, -1, 0], ul, 0],
      ['farm_L', 'uarm_L', [0, -ul, 0], [0, -1, 0], fl, 0], ['farm_R', 'uarm_R', [0, -ul, 0], [0, -1, 0], fl, 0],
      ['hand_L', 'farm_L', [0, -fl, 0], [0, -1, 0], .09 * H, 0], ['hand_R', 'farm_R', [0, -fl, 0], [0, -1, 0], .09 * H, 0],
      ['thigh_L', 'hips', [hw, -.02, 0], [0, -1, 0], tl, 0], ['thigh_R', 'hips', [-hw, -.02, 0], [0, -1, 0], tl, 0],
      ['shin_L', 'thigh_L', [0, -tl, 0], [0, -1, 0], sl, 0], ['shin_R', 'thigh_R', [0, -tl, 0], [0, -1, 0], sl, 0],
      ['foot_L', 'shin_L', [0, -sl, 0], [0, 0, 1], .2 * H * k, 0], ['foot_R', 'shin_R', [0, -sl, 0], [0, 0, 1], .2 * H * k, 0],
    ];
  },
  NAMES: { hips: 'Cadera', spine: 'Cintura', chest: 'Pecho', neck: 'Cuello', head: 'Cabeza', clav_L: 'Hombro izq.', clav_R: 'Hombro der.', uarm_L: 'Brazo izq.', uarm_R: 'Brazo der.', farm_L: 'Antebrazo izq.', farm_R: 'Antebrazo der.', hand_L: 'Mano izq.', hand_R: 'Mano der.', thigh_L: 'Muslo izq.', thigh_R: 'Muslo der.', shin_L: 'Pierna izq.', shin_R: 'Pierna der.', foot_L: 'Pie izq.', foot_R: 'Pie der.' },
  IK: { hand_L: ['uarm_L', 'farm_L'], hand_R: ['uarm_R', 'farm_R'], foot_L: ['thigh_L', 'shin_L'], foot_R: ['thigh_R', 'shin_R'] },

  /* poses en grados [x, y, z]; _y = subir/bajar el cuerpo */
  POSES: {
    'De pie': { uarm_L: [0, 0, 10], uarm_R: [0, 0, -10], farm_L: [-8, 0, 0], farm_R: [-8, 0, 0] },
    'Pose T': { uarm_L: [0, 0, 90], uarm_R: [0, 0, -90] },
    'Caminar': { thigh_L: [-24, 0, 0], shin_L: [8, 0, 0], foot_L: [-6, 0, 0], thigh_R: [16, 0, 0], shin_R: [26, 0, 0], foot_R: [10, 0, 0], uarm_L: [18, 0, 7], farm_L: [-14, 0, 0], uarm_R: [-20, 0, -7], farm_R: [-28, 0, 0], spine: [0, -5, 0], chest: [0, 8, 0], _y: -.01 },
    'Correr': { thigh_L: [-62, 0, 0], shin_L: [72, 0, 0], thigh_R: [26, 0, 0], shin_R: [88, 0, 0], foot_R: [20, 0, 0], uarm_L: [48, 0, 10], farm_L: [-85, 0, 0], uarm_R: [-52, 0, -10], farm_R: [-92, 0, 0], spine: [12, 0, 0], head: [-8, 0, 0], _y: -.04 },
    'Sentada': { thigh_L: [-88, 0, 5], thigh_R: [-88, 0, -5], shin_L: [88, 0, 0], shin_R: [88, 0, 0], uarm_L: [-14, 0, 10], uarm_R: [-14, 0, -10], farm_L: [-55, 0, 0], farm_R: [-55, 0, 0], spine: [-4, 0, 0], _y: -.42 },
    'Saludar': { uarm_R: [0, 0, -150], farm_R: [0, 0, 38], uarm_L: [0, 0, 9], farm_L: [-10, 0, 0], head: [0, 0, -8], chest: [0, -6, 0] },
    'Acción': { thigh_L: [-34, 0, 16], shin_L: [36, 0, 0], thigh_R: [18, 0, -22], shin_R: [24, 0, 0], uarm_L: [-72, 0, 22], farm_L: [-100, 0, 0], uarm_R: [-40, 0, -26], farm_R: [-112, 0, 0], spine: [10, 26, 0], chest: [0, 10, 0], head: [0, -26, 0], _y: -.09 },
    'Pensar': { uarm_R: [-38, 0, -12], farm_R: [-138, 0, 0], hand_R: [20, 0, 0], uarm_L: [-26, 0, 14], farm_L: [-96, 32, 0], head: [10, 0, 8], spine: [4, 0, 0] },
    'Agachada': { thigh_L: [-112, 0, 12], thigh_R: [-112, 0, -12], shin_L: [132, 0, 0], shin_R: [132, 0, 0], foot_L: [-20, 0, 0], foot_R: [-20, 0, 0], spine: [32, 0, 0], head: [-26, 0, 0], uarm_L: [-30, 0, 8], uarm_R: [-30, 0, -8], farm_L: [-42, 0, 0], farm_R: [-42, 0, 0], _y: -.5 },
    'Saltar': { thigh_L: [-82, 0, 0], shin_L: [112, 0, 0], thigh_R: [-12, 0, 0], shin_R: [62, 0, 0], foot_R: [30, 0, 0], uarm_L: [0, 0, 145], uarm_R: [0, 0, -145], farm_L: [0, 0, 18], farm_R: [0, 0, -18], head: [-10, 0, 0], _y: .22 },
    'Manos en cadera': { uarm_L: [12, 0, 42], uarm_R: [12, 0, -42], farm_L: [-20, 0, -92], farm_R: [-20, 0, 92], hips: [0, 0, 4], spine: [0, 0, -3], head: [0, 0, 5] },
    '_mano': { uarm_R: [-90, 0, 0], farm_R: [-90, 180, 0], hand_R: [0, 0, 0] },
    'Brazos cruzados': { uarm_L: [-22, 0, 10], uarm_R: [-22, 0, -10], farm_L: [-96, 60, 0], farm_R: [-100, -60, 0], head: [-4, 0, 0] },
  },
  HANDS: { abierta: [0, 0, 0, 0, 0], relajada: [22, 20, 26, 30, 34], 'puño': [70, 95, 95, 95, 95], 'señalar': [60, 0, 95, 95, 95], paz: [65, 0, 0, 95, 95], pulgar: [0, 95, 95, 95, 95] },

  /* ---------- construir la escena ---------- */
  initGL() {
    const T = THREE; this.T = T;
    this.cv = document.createElement('canvas');
    this.R = new T.WebGLRenderer({ canvas: this.cv, antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    this.R.setClearColor(0x000000, 0); this.R.setPixelRatio(1);
    this.scene = new T.Scene(); this.cam = new T.PerspectiveCamera(32, 1, .05, 50);
    this.amb = new T.AmbientLight(new T.Color(.80, .685, .765), 1); this.scene.add(this.amb);
    this.sun = new T.DirectionalLight(new T.Color(.20, .315, .235), 1); this.scene.add(this.sun);
    const g = new Uint8Array(256 * 4); for (let i = 0; i < 256; i++) { const t = i / 255, k = (a, b) => clamp((t - a) / (b - a), 0, 1), v = 255 * (.42 * k(.535, .55) + .58 * k(.625, .64)); g.set([v, v, v, 255], i * 4); } // dos cortes suaves: sombra, media luz, luz
    this.grad = new T.DataTexture(g, 256, 1, T.RGBAFormat); this.grad.minFilter = this.grad.magFilter = T.LinearFilter; this.grad.needsUpdate = true;
    this.ray = new T.Raycaster();
  },
  mats() {
    const T = this.T, s = this.st.style, col = new T.Color(s.color);
    const m = s.shade === 'anime' ? new T.MeshToonMaterial({ color: col, gradientMap: this.grad }) : s.shade === 'plano' ? new T.MeshBasicMaterial({ color: col }) : new T.MeshLambertMaterial({ color: col });
    return { body: m, joint: m, line: new T.MeshBasicMaterial({ color: 0x23252b, side: T.BackSide }), guide: new T.LineBasicMaterial({ color: 0xe0644f }), guide2: new T.LineBasicMaterial({ color: 0x4f8fe0 }) };
  },
  build() {
    if (this.st.kind === 'prim') return this.buildPrim(); if (this.st.kind === 'pano') return this.buildPano();
    if (this.st.model === 'anime' && window.ANIME) return this.buildAnime();
    if (window.MANIQUI && this.st.model !== 'simple') return this.buildObj();
    const T = this.T, st = this.st, bp = st.bp; if (this.root) this.scene.remove(this.root); this.extraHide(); this.objFingers = null;
    this.mat = this.mats(); this.bones = {}; this.parts = []; this.handles = [];
    const root = new T.Group(); this.root = root; this.scene.add(root); this.def = {};
    for (const [n, p, pos, ax, len] of this.SK(bp)) {
      const b = new T.Group(); b.name = n; b.position.set(...pos); b.userData = { ax: new T.Vector3(...ax), len }; (p ? this.bones[p] : root).add(b); this.bones[n] = b; this.def[n] = b.position.clone();
    }
    const H = bp.h, th = bp.th, tk = bp.chibi ? 1.25 : 1;
    const ell = (bone, sx, sy, sz, y = 0, x = 0, z = 0) => this.part(bone, new T.SphereGeometry(1, 20, 14), [sx, sy, sz], [x, y, z]);
    const cap = (bone, r, len) => { const g = new T.CapsuleGeometry(r, Math.max(.001, len - r * 1.2), 5, 14), up = this.bones[bone].userData.ax.y > 0 ? 1 : -1; this.part(bone, g, [1, 1, 1], [0, up * len / 2, 0]); };
    // tronco
    ell('hips', .135 * bp.hip * H, .1 * H, .1 * H, -.01);
    ell('spine', .1 * th * H, .11 * H * (bp.chibi ? .8 : 1), .08 * H, .075 * H);
    ell('chest', .14 * bp.sh * H * (bp.bust ? .92 : 1), .115 * H * (bp.chibi ? .8 : 1), .088 * H, .11 * H);
    if (bp.bust) { const z = .046 * H * bp.bust; ell('chest', .05 * H, .046 * H, z, .085 * H, .052 * H, .05 * H); ell('chest', .05 * H, .046 * H, z, .085 * H, -.052 * H, .05 * H); }
    cap('neck', .042 * H * th, .12 * H);
    // cabeza con guías de dibujo
    const hs = .11 * H * bp.head; ell('head', hs * .9, hs, hs * .95, hs * .95); ell('head', hs * .62, hs * .5, hs * .6, hs * .45, 0, hs * .3);
    this.part('head', new T.ConeGeometry(hs * .09, hs * .2, 8), [1, 1, 1], [0, hs * .85, hs * .97], [Math.PI / 2, 0, 0]);
    if (st.style.guides) this.headGuides(hs);
    for (const s of ['L', 'R']) {
      const sg = s === 'L' ? 1 : -1;
      ell('clav_' + s, .05 * H, .045 * H, .05 * H, 0, (this.def['uarm_' + s].x) * .9 * sg * sg, 0);
      cap('uarm_' + s, .043 * th * H * tk, this.bones['uarm_' + s].userData.len);
      cap('farm_' + s, .036 * th * H * tk, this.bones['farm_' + s].userData.len);
      cap('thigh_' + s, .068 * th * H * tk * bp.hip, this.bones['thigh_' + s].userData.len);
      cap('shin_' + s, .05 * th * H * tk, this.bones['shin_' + s].userData.len);
      const fl = this.bones['foot_' + s].userData.len; this.part('foot_' + s, new T.BoxGeometry(.075 * H, .055 * H, fl, 1, 1, 1), [1, 1, 1], [0, -.03 * H, fl * .38]);
      this.hand(s, H * tk);
    }
    this.addHandles(H, hs);
    this.afterBuild();
  },
  addHandles(H, hs) {
    const T = this.T, hg = new T.SphereGeometry(1, 12, 8);
    for (const n of Object.keys(this.bones)) {
      const ik = !!this.IK[n] || n === 'hips' || n === 'head', m = new T.Mesh(hg, new T.MeshBasicMaterial({ color: ik ? 0xff8a3d : 0x3daee9, depthTest: false, transparent: true, opacity: .9 }));
      const r = (ik ? .028 : .02) * H; m.scale.setScalar(r); m.renderOrder = 10; m.userData.bone = n; m.userData.handle = true;
      if (n === 'head') m.position.set(0, hs * 1.95, 0); else if (n === 'hand_L' || n === 'hand_R') m.position.set(0, -.07 * H, 0); else if (n.startsWith('foot')) m.position.set(0, -.03 * H, this.bones[n].userData.len * .75);
      this.bones[n].add(m); this.handles.push(m);
    }
  },
  afterBuild() {
    const st = this.st; this.applyPose(); this.applyHands();
    if (st.only === 'hand') this.handles.forEach(h => h.scale.multiplyScalar(.35));
    if (st.only === 'hand') { const keep = o => o.userData.bone === 'hand_R'; this.root.traverse(o => { if (o.isMesh || o.isLine) { if (!keep(o) && !(o.userData.outline && o.userData.bone === 'hand_R')) { o.visible = false; if (!o.userData.outline && !o.userData.guide) o.userData.hidden = true; } } }); this.parts = this.parts.filter(keep); this.handles = this.handles.filter(h => h.userData.bone === 'hand_R'); }
  },
  focusHand() { this.root.updateWorldMatrix(true, true); const b = this.bones.hand_R, p = b.localToWorld(new this.T.Vector3(0, -.06, 0)), c = this.st.cam; Object.assign(c, { tx: p.x, ty: p.y, tz: p.z, dist: .55, th: this.objFingers ? Math.PI * .85 : .35, ph: 1.5, fov: 30 }); },
  extraHide() { if (this.prim) { this.scene.remove(this.prim); this.prim = null; } if (this.pano) { this.scene.remove(this.pano); this.pano = null; } this.handles = this.handles || []; },
  buildPrim() {
    const T = this.T, st = this.st; if (this.root) this.scene.remove(this.root); this.root = new T.Group(); this.scene.add(this.root); this.extraHide(); this.mat = this.mats(); this.bones = {}; this.handles = []; this.parts = []; this.def = {};
    const G = { cubo: () => new T.BoxGeometry(1, 1, 1, 2, 2, 2), esfera: () => new T.SphereGeometry(.6, 32, 20), cilindro: () => new T.CylinderGeometry(.45, .45, 1.1, 32), cono: () => new T.ConeGeometry(.55, 1.1, 32), piramide: () => new T.ConeGeometry(.65, 1, 4), plano: () => new T.PlaneGeometry(1.4, 1.4, 4, 4), toro: () => new T.TorusGeometry(.45, .17, 16, 40) }[st.prim] || (() => new T.BoxGeometry(1, 1, 1));
    const g = G(), m = new T.Mesh(g, st.prim === 'plano' ? (this.mat.body.side = T.DoubleSide, this.mat.body) : this.mat.body), grp = new T.Group(); grp.add(m); m.userData.bone = 'prim';
    if (st.style.outline && st.prim !== 'plano') { const o = new T.Mesh(g, this.mat.line); o.scale.setScalar(1.03); grp.add(o); }
    if (st.style.guides) { const e = new T.LineSegments(new T.EdgesGeometry(g, 25), new T.LineBasicMaterial({ color: 0x4f8fe0 })); grp.add(e); }
    grp.position.y = .7; grp.scale.set(...st.ps); grp.rotation.set(...st.pr); this.prim = grp; this.root.add(grp); this.parts = [m];
    if (!st._camSet) { Object.assign(st.cam, { tx: 0, ty: .7, tz: 0, dist: 3.4, th: .5, ph: 1.25 }); st._camSet = true; }
  },
  buildPano() {
    const T = this.T, st = this.st; if (this.root) this.scene.remove(this.root); this.root = new T.Group(); this.scene.add(this.root); this.extraHide(); this.bones = {}; this.handles = []; this.parts = [];
    let obj; if (st.pano === 'cuarto') obj = this.room(); else { const tex = new T.CanvasTexture(PANO.make(st.pano)); tex.anisotropy = 8; obj = new T.Mesh(new T.SphereGeometry(20, 48, 24), new T.MeshBasicMaterial({ map: tex, side: T.BackSide })); }
    this.pano = obj; this.root.add(obj);
  },
  buildObj() {
    const T = this.T, st = this.st, bp = st.bp, M = window.MANIQUI; if (this.root) this.scene.remove(this.root); this.extraHide();
    this.mat = this.mats(); this.bones = {}; this.parts = []; this.handles = []; this.objFingers = { L: [], R: [] }; this.fingers = null;
    const root = new T.Group(); this.root = root; this.scene.add(root); this.def = {}; root.scale.setScalar(bp.h);
    const kL = bp.chibi ? .66 : 1, kT = bp.chibi ? .8 : 1, limb = n => /^(uarm|farm|thigh|shin)/.test(n), torso = n => n === 'spine' || n === 'chest';
    const order = [], seen = new Set(), visit = n => { if (seen.has(n)) return; const p = M.bones[n].parent; if (p) visit(p); seen.add(n); order.push(n); }; Object.keys(M.bones).forEach(visit);
    for (const n of order) { // padres antes que hijos
      const d = M.bones[n], b = new T.Group(); b.name = n; let [x, y, z] = d.pos; const p = d.parent;
      if (p && limb(p)) y *= kL; if (p && torso(p)) y *= kT;
      if (n.startsWith('uarm')) x *= bp.sh; if (n.startsWith('clav')) x *= bp.sh; if (n.startsWith('thigh')) x *= bp.hip;
      if (n === 'hips') y = y * (bp.chibi ? .66 : 1) + (bp.chibi ? .02 : 0);
      b.position.set(x, y, z); b.userData = { ax: new T.Vector3(...d.ax), len: d.len * (limb(n) ? kL : torso(n) ? kT : 1) }; (p ? this.bones[p] : root).add(b); this.bones[n] = b; this.def[n] = b.position.clone();
    }
    for (const pt of M.parts) {
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pt.p, 3)); g.setIndex(pt.i);
      let par = this.bones[pt.bone], pos = [0, 0, 0];
      if (pt.root) { const fg = new T.Group(); fg.position.set(...pt.root); fg.userData.fi = pt.finger; par.add(fg); this.objFingers[pt.bone.slice(-1)].push(fg); par = fg; g.translate(-pt.root[0], -pt.root[1], -pt.root[2]); }
      g.computeVertexNormals(); g.computeBoundingSphere();
      const m = new T.Mesh(g, this.mat.body), sc = [1, 1, 1], n = pt.bone;
      if (limb(n)) { sc[0] = sc[2] = bp.th; sc[1] = kL; } else if (torso(n)) { sc[0] = bp.th * (n === 'chest' ? bp.sh : 1); sc[1] = kT; sc[2] = bp.th; } else if (n === 'hips') { sc[0] = bp.hip * bp.th; sc[2] = bp.th; } else if (n === 'neck') { sc[0] = sc[2] = bp.th; }
      if (n === 'head') sc[0] = sc[1] = sc[2] = bp.head; if (/^hand|^foot/.test(n)) sc[0] = sc[1] = sc[2] = bp.chibi ? 1.15 : 1;
      m.scale.set(...sc); m.userData.bone = n; par.add(m); this.parts.push(m);
      if (st.style.outline) { const c = g.boundingSphere.center, o = new T.Mesh(g, this.mat.line), k = Math.min(1.12, 1 + .0045 / Math.max(.01, g.boundingSphere.radius)); o.scale.set(sc[0] * k, sc[1] * k, sc[2] * k); o.position.set(-c.x * (k - 1) * sc[0], -c.y * (k - 1) * sc[1], -c.z * (k - 1) * sc[2]); o.userData.outline = true; o.userData.bone = n; par.add(o); }
    }
    const hs = .13 * bp.head;
    if (bp.bust) { const z = .046 * bp.bust; for (const sx of [1, -1]) { const m = new T.Mesh(new T.SphereGeometry(1, 20, 14), this.mat.body); m.scale.set(.05 * bp.sh, .046, z); m.position.set(.052 * sx * bp.sh, .07 * kT, .05 * bp.th); m.userData.bone = 'chest'; this.bones.chest.add(m); this.parts.push(m); } }
    if (st.style.guides) this.headGuides(hs * .92);
    this.addHandles(1, hs * .95);
    this.afterBuild();
  },
  part(bone, geo, sc, pos, rot) {
    const T = this.T, m = new T.Mesh(geo, this.mat.body); m.scale.set(...sc); m.position.set(...pos); if (rot) m.rotation.set(...rot); m.userData.bone = bone; this.bones[bone].add(m); this.parts.push(m);
    if (this.st.style.outline) { const o = new T.Mesh(geo, this.mat.line); o.scale.copy(m.scale).multiplyScalar(1.045); o.position.copy(m.position); o.rotation.copy(m.rotation); o.userData.outline = true; o.userData.bone = bone; this.bones[bone].add(o); }
    return m;
  },
  headGuides(hs) {
    const T = this.T, ring = (rx, ry, rz, mat, rot) => { const pts = []; for (let i = 0; i <= 48; i++) { const t = i / 48 * Math.PI * 2; pts.push(new T.Vector3(Math.cos(t) * rx, Math.sin(t) * ry, 0)); } const l = new T.Line(new T.BufferGeometry().setFromPoints(pts), mat); l.rotation.set(...rot); l.position.y = hs * .95; l.userData.guide = true; this.bones.head.add(l); };
    ring(hs * .95, hs * 1.04, 0, this.mat.guide, [0, Math.PI / 2, 0]);                 // línea central de la cara
    const pts = []; for (let i = 0; i <= 48; i++) { const t = i / 48 * Math.PI * 2; pts.push(new T.Vector3(Math.cos(t) * hs * .93, 0, Math.sin(t) * hs * .99)); }
    const l = new T.Line(new T.BufferGeometry().setFromPoints(pts), this.mat.guide2); l.position.y = hs * .82; l.userData.guide = true; this.bones.head.add(l); // línea de los ojos
  },
  hand(s, H) {
    const T = this.T, b = this.bones['hand_' + s], sg = s === 'L' ? 1 : -1;
    this.part('hand_' + s, new T.BoxGeometry(.075 * H, .085 * H, .028 * H), [1, 1, 1], [0, -.045 * H, 0]);
    this.fingers = this.fingers || {}; this.fingers[s] = [];
    const fx = [-.03, -.01, .01, .03];
    for (let f = 0; f < 5; f++) {
      const isT = f === 0, g = new T.Group(); b.add(g);
      if (isT) { g.position.set(.04 * H * sg, -.02 * H, .012 * H); g.rotation.set(0, 0, sg * .7); } else g.position.set(fx[f - 1] * H * sg * -1, -.088 * H, 0);
      let par = g; const segs = [];
      const L = (isT ? .03 : f === 2 ? .034 : f === 4 ? .024 : .03) * H;
      for (let k = 0; k < 3; k++) { const j = new T.Group(); if (k) j.position.y = -L; par.add(j); const c = new T.CapsuleGeometry(.0095 * H, L * .8, 3, 8), m = new T.Mesh(c, this.mat.body); m.position.y = -L / 2; m.userData.bone = 'hand_' + s; j.add(m); this.parts.push(m); if (this.st.style.outline) { const o = new T.Mesh(c, this.mat.line); o.position.copy(m.position); o.scale.setScalar(1.12); o.userData.outline = true; o.userData.bone = 'hand_' + s; j.add(o); } segs.push(j); par = j; }
      this.fingers[s].push(segs);
    }
  },
  applyHands() {
    if (this.st.model === 'anime') return this.animeHands();
    if (this.objFingers) { for (const s of ['L', 'R']) { const v = this.st.hands[s] === '_custom' && this.st.fing ? this.st.fing : this.HANDS[this.st.hands[s]] || this.HANDS.relajada; for (const g of this.objFingers[s] || []) { const a = v[g.userData.fi] * Math.PI / 180; if (g.userData.fi === 0) { g.rotation.set(-a * .5, 0, (s === 'L' ? -1 : 1) * a * .6); } else g.rotation.set(-a, 0, 0); } } return; }
    for (const s of ['L', 'R']) { const v = this.st.hands[s] === '_custom' && this.st.fing ? this.st.fing : this.HANDS[this.st.hands[s]] || this.HANDS.relajada; (this.fingers[s] || []).forEach((segs, f) => segs.forEach((j, k) => { j.rotation.x = (f === 0 ? .6 : 1) * v[f] * Math.PI / 180 * (k === 0 ? .8 : 1.1); })); }
  },
  applyPose() {
    const T = this.T, st = this.st; if (st.kind) return;
    for (const n in this.bones) { const b = this.bones[n], q = st.pose[n]; b.position.copy(this.def[n]); if (q) b.quaternion.set(...q); else b.quaternion.identity(); }
    this.root.position.set(...st.root); this.root.rotation.set(...st.rootR);
  },
  savePose() { if (this.st.kind) { if (this.prim) { this.st.pr = [this.prim.rotation.x, this.prim.rotation.y, this.prim.rotation.z]; } return; } const p = {}; for (const n in this.bones) { const q = this.bones[n].quaternion; if (Math.abs(q.w) < .99999) p[n] = [q.x, q.y, q.z, q.w]; } this.st.pose = p; const r = this.root.position; this.st.root = [r.x, r.y, r.z]; this.st.rootR = [this.root.rotation.x, this.root.rotation.y, this.root.rotation.z]; },
  setPreset(name) {
    const P = (this.st.model === 'anime' ? this.APOSES : this.POSES)[name], T = this.T; this.push(); if (this.st.model === 'anime') { this.applyPreset(P); this.draw(); return; } this.st.pose = {}; this.st.root = [0, (P._y || 0) * this.st.bp.h, 0];
    for (const n in P) { if (n[0] === '_') continue; const [x, y, z] = P[n].map(v => v * Math.PI / 180); const q = new T.Quaternion().setFromEuler(new T.Euler(x, y, z, 'XYZ')); this.st.pose[n] = [q.x, q.y, q.z, q.w]; }
    this.applyPose(); this.draw();
  },

  /* ---------- cámara y dibujo ---------- */
  camUpdate() {
    const c = this.st.cam, cam = this.cam, T = this.T;
    cam.fov = c.fov; cam.aspect = doc.w / doc.h; cam.updateProjectionMatrix();
    if (this.st.kind === 'pano') { cam.position.set(0, 0, 0); cam.rotation.set(c.pitch, c.yaw, 0, 'YXZ'); return; }
    const t = new T.Vector3(c.tx, c.ty, c.tz); cam.position.set(t.x + c.dist * Math.sin(c.ph) * Math.sin(c.th), t.y + c.dist * Math.cos(c.ph), t.z + c.dist * Math.sin(c.ph) * Math.cos(c.th)); cam.lookAt(t);
    const pr = this.st.kind === 'prim'; this.amb.intensity = pr ? .66 : 1; this.sun.intensity = 1; if (pr) this.sun.color.setRGB(.44, .44, .44); else this.sun.color.setRGB(.20, .315, .235);
    const a = this.st.style.light * Math.PI / 180; this.sun.position.set(Math.sin(a) * 3 + cam.position.x * .3, 3, Math.cos(a) * 3);
  },
  draw(final) {
    if (!this.R) return; const lite = !final && this.drag && this.ptrs.size, sc = Math.min(1, (lite ? 900 : 1600) / Math.max(doc.w, doc.h)), W = Math.round(doc.w * sc), H = Math.round(doc.h * sc);
    if (this.cv.width !== W || this.cv.height !== H) this.R.setSize(W, H, false);
    this.handles.forEach(h => { h.visible = !final; h.material.color.setHex(h.userData.bone === this.sel ? 0xffffff : (this.IK[h.userData.bone] || h.userData.bone === 'hips' || h.userData.bone === 'head' ? 0xff8a3d : 0x3daee9)); });
    this.camUpdate(); if (this.uPx) this.uPx.value.set(2 / W * Math.max(W, H) / 1150, 2 / H * Math.max(W, H) / 1150); this.R.render(this.scene, this.cam);
    const l = this.layer; if (!l) return; l.ctx.clearRect(0, 0, doc.w, doc.h); l.ctx.imageSmoothingQuality = 'high'; l.ctx.drawImage(this.cv, 0, 0, doc.w, doc.h); l.ver++; requestRender();
  },

  /* ---------- abrir / cerrar ---------- */
  async open(layer, opts = {}) {
    if (this.on) return; UI.toast('Cargando figura 3D…');
    const mdl = layer && layer.fig3d ? layer.fig3d.model || 'maniqui' : 'anime'; try { await this.load(mdl); } catch (e) { UI.toast('No se pudo cargar el motor 3D'); return; }
    if (!this.R) this.initGL();
    if (S.textObj) TXT.commit(); if (S.imgObj) IMGF.commit();
    let l = layer;
    if (!l) { structOp(() => { const f = FR(), n = newLayer('Figura 3D'); n.opacity = 1; f.layers.splice(f.active + 1, 0, n); f.active++; l = n; }); }
    this.layer = l; this.backup = cloneCanvas(l.canvas); this.st = l.fig3d ? JSON.parse(JSON.stringify(l.fig3d)) : this.defState(); const fresh = !l.fig3d;
    if (fresh) { if (opts.body) { this.st.body = opts.body; this.st.bp = Object.assign({}, this.BODY[opts.body]); } if (opts.only) { this.st.only = opts.only; this.st.style.guides = false; } if (opts.prim) Object.assign(this.st, { kind: 'prim', prim: opts.prim, ps: [1, 1, 1], pr: [0, -.32, 0] }), this.st.style.color = '#dfe3ec', this.st.style.guides = true, this.st.style.shade = 'suave'; if (opts.pano) Object.assign(this.st, { kind: 'pano', pano: opts.pano, cam: { yaw: 0, pitch: 0, fov: 70 } }); if (opts.prim || opts.pano) { l.name = opts.prim ? 'Forma 3D' : 'Panorama 3D'; l.opacity = opts.pano ? 1 : .6; } if (opts.only) l.name = 'Mano 3D'; } this.hist = []; this.fut = []; this.sel = null; this.mode = 'pose';
    this.on = true; this.liftView(); this.build(); if (fresh && !this.st.kind) { this.setPreset(this.st.only ? '_mano' : 'De pie'); if (this.st.only) this.focusHand(); this.hist = []; } this.draw(); UI.updDock && UI.updDock(); this.panel();
  },
  finish(keep) {
    if (!this.on) return; const l = this.layer;
    if (keep) { this.savePose(); this.draw(true); l.fig3d = JSON.parse(JSON.stringify(this.st)); pushUndo(pxEntry(l, 0, 0, doc.w, doc.h, this.backup)); changed(true);
      if (this.newLayer) structOp(() => { const f = FR(), i = f.layers.indexOf(l), n = newLayer('Dibujo sobre figura'); n.folder = l.folder || null; f.layers.splice(i + 1, 0, n); f.active = i + 1; });
      UI.toast('Figura lista: dibuja en la capa nueva'); }
    else { l.ctx.clearRect(0, 0, doc.w, doc.h); l.ctx.drawImage(this.backup, 0, 0); l.ver++; }
    this.on = false; this.layer = null; this.dropView(); UI.closeSheet('fig3d'); requestRender(); UI.refreshLayers && UI.refreshLayers();
  },
  /* en el teléfono sube el lienzo para que el panel no tape la figura */
  liftView() { if (document.body.classList.contains('wide') || V.r || V.flip) return; this._v = [V.x, V.y, V.s]; const top = 62, h = V.h * .57 - top, s = Math.min(V.w * .96 / doc.w, h / doc.h); V.s = s; V.x = (V.w - doc.w * s) / 2; V.y = top + (h - doc.h * s) / 2; requestRender(); },
  dropView() { if (this._v) { [V.x, V.y, V.s] = this._v; this._v = null; requestRender(); } },
  push() { this.savePose(); this.hist.push(JSON.stringify(this.st)); if (this.hist.length > 60) this.hist.shift(); this.fut = []; },
  undo() { if (!this.hist.length) return; this.savePose(); this.fut.push(JSON.stringify(this.st)); this.st = JSON.parse(this.hist.pop()); this.build(); this.draw(); this.panel(); },
  redo() { if (!this.fut.length) return; this.savePose(); this.hist.push(JSON.stringify(this.st)); this.st = JSON.parse(this.fut.pop()); this.build(); this.draw(); this.panel(); },

  /* ---------- entrada: tocar / arrastrar ---------- */
  ndc(e) { const r = $('#view').getBoundingClientRect(), p = toDoc(e.clientX - r.left, e.clientY - r.top); return { x: p.x / doc.w * 2 - 1, y: -(p.y / doc.h * 2 - 1), dx: p.x, dy: p.y }; },
  pick(n) {
    this.ray.setFromCamera(n, this.cam);
    const h = this.ray.intersectObjects(this.handles, false); if (h.length) return { bone: h[0].object.userData.bone, handle: true, point: h[0].point };
    const p = this.ray.intersectObjects(this.parts, false); if (p.length) { let b = p[0].object.userData.bone; if (p[0].object.userData.skin) { b = this.dom(p[0].face.a); if (/^f\d\d_/.test(b)) b = 'hand_' + b.slice(-1); } return { bone: b, point: p[0].point }; } return null;
  },
  ptrs: new Map(),
  down(e) {
    this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.ptrs.size === 2) { this.drag = { kind: 'cam2', ...this.two(), c0: { ...this.st.cam } }; return; }
    if (this.ptrs.size > 2) return;
    if (this.st.kind === 'pano') { this.push(); this.drag = { kind: 'look', x: e.clientX, y: e.clientY, c0: { ...this.st.cam } }; return; }
    const n = this.ndc(e), hit = this.mode === 'cam' ? null : this.pick(n);
    if (this.st.kind === 'prim') { this.push(); this.drag = hit ? { kind: 'spin', x: e.clientX, y: e.clientY } : { kind: e.button === 1 || e.ctrlKey ? 'pan' : 'orbit', x: e.clientX, y: e.clientY, c0: { ...this.st.cam } }; return; }
    this.push();
    if (hit && (e.button === 2 || e.shiftKey)) { this.drag = { kind: 'twist', bone: hit.bone, x: e.clientX }; this.sel = hit.bone; }
    else if (hit && this.mode === 'twist') { this.drag = { kind: 'twist', bone: hit.bone, x: e.clientX }; this.sel = hit.bone; }
    else if (hit) {
      this.sel = hit.bone; const b = this.bones[hit.bone], wp = new this.T.Vector3(); (hit.handle && this.IK[hit.bone] ? this.endPos(hit.bone) : hit.point).clone();
      const anchor = hit.handle && this.IK[hit.bone] ? this.endPos(hit.bone) : hit.point.clone();
      this.drag = { kind: hit.bone === 'hips' && hit.handle ? 'move' : hit.handle && this.IK[hit.bone] ? 'ik' : 'aim', bone: hit.bone, grab: hit.handle ? null : b.worldToLocal(hit.point.clone()), plane: new this.T.Plane().setFromNormalAndCoplanarPoint(this.cam.getWorldDirection(wp).negate(), anchor), off: hit.bone === 'hips' ? this.root.position.clone().sub(anchor) : null };
    } else this.drag = { kind: e.button === 1 || e.ctrlKey ? 'pan' : 'orbit', x: e.clientX, y: e.clientY, c0: { ...this.st.cam } };
    this.draw(); this.panelSel();
  },
  move(e) {
    if (!this.ptrs.has(e.pointerId)) return; this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); const d = this.drag; if (!d) return;
    const T = this.T, c = this.st.cam;
    if (d.kind === 'look') { c.yaw = d.c0.yaw + (e.clientX - d.x) * .005 * c.fov / 70; c.pitch = clamp(d.c0.pitch + (e.clientY - d.y) * .005 * c.fov / 70, -1.45, 1.45); }
    else if (d.kind === 'spin') { const r = new T.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 0), u = new T.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 1), q = new T.Quaternion().setFromAxisAngle(u, (e.clientX - d.x) * .01).multiply(new T.Quaternion().setFromAxisAngle(r, (e.clientY - d.y) * .01)); this.prim.quaternion.premultiply(q); d.x = e.clientX; d.y = e.clientY; this.st.pr = [this.prim.rotation.x, this.prim.rotation.y, this.prim.rotation.z]; }
    else if (d.kind === 'orbit') { c.th = d.c0.th - (e.clientX - d.x) * .008; c.ph = clamp(d.c0.ph - (e.clientY - d.y) * .008, .15, Math.PI - .15); }
    else if (d.kind === 'pan') this.panBy(d, e.clientX - d.x, e.clientY - d.y);
    else if (d.kind === 'cam2' && this.st.kind === 'pano') { const t = this.two(); c.fov = clamp(d.c0.fov * d.dd / Math.max(10, t.dd), 20, 110); }
    else if (d.kind === 'cam2') { const t = this.two(); c.dist = clamp(d.c0.dist * d.dd / Math.max(10, t.dd), .5, 12); Object.assign(c, { tx: d.c0.tx, ty: d.c0.ty, tz: d.c0.tz }); this.panBy({ c0: { ...c, dist: c.dist } }, t.x - d.x, t.y - d.y); }
    else if (d.kind === 'twist') { const b = this.bones[d.bone]; b.rotateOnAxis(b.userData.ax.clone().normalize(), (e.clientX - d.x) * .012); d.x = e.clientX; }
    else {
      const n = this.ndc(e); this.ray.setFromCamera(n, this.cam); const p = new T.Vector3(); if (!this.ray.ray.intersectPlane(d.plane, p)) return;
      if (d.kind === 'move') this.root.position.copy(p.add(d.off));
      else if (d.kind === 'ik') this.solveIK(d.bone, p);
      else this.aim(d.bone, p, d.grab);
    }
    this.draw(); if (!['orbit', 'pan', 'cam2', 'look', 'spin'].includes(d.kind)) this.panelSel(true);
  },
  up(e) { this.ptrs.delete(e.pointerId); if (!this.ptrs.size) { this.drag = null; this.savePose(); this.draw(); } },
  wheel(e) { e.preventDefault(); const c = this.st.cam; if (this.st.kind === 'pano') c.fov = clamp(c.fov * Math.exp(e.deltaY * .001), 20, 110); else c.dist = clamp(c.dist * Math.exp(e.deltaY * .0012), .3, 12); this.draw(); },
  two() { const [a, b] = [...this.ptrs.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dd: Math.hypot(a.x - b.x, a.y - b.y) }; },
  panBy(d, dx, dy) { const c = this.st.cam, T = this.T, k = c.dist * Math.tan(c.fov * Math.PI / 360) * 2 / ($('#view').getBoundingClientRect().height * V.s * (doc.h / Math.max(1, doc.h))) * (doc.h / doc.h); const r = new T.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 0), u = new T.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 1), s = c.dist * Math.tan(c.fov * Math.PI / 360) * 2 / (doc.h * V.s); c.tx = d.c0.tx - (r.x * dx - u.x * dy) * s; c.ty = d.c0.ty - (r.y * dx - u.y * dy) * s; c.tz = d.c0.tz - (r.z * dx - u.z * dy) * s; },
  endPos(n) { const b = this.bones[n], T = this.T, p = new T.Vector3(); b.updateWorldMatrix(true, false); return b.getWorldPosition(p); },
  tipW(n) { const b = this.bones[n], T = this.T; b.updateWorldMatrix(true, false); return b.localToWorld(b.userData.ax.clone().multiplyScalar(b.userData.len)); },
  aim(n, target, grab) { // gira el hueso desde su articulación para que su punta apunte al dedo
    const T = this.T, b = this.bones[n], piv = this.endPos(n), tip = grab && grab.length() > .03 ? b.localToWorld(grab.clone()) : this.tipW(n), d0 = tip.sub(piv).normalize(), d1 = target.clone().sub(piv); if (d1.lengthSq() < 1e-6) return; d1.normalize();
    const q = new T.Quaternion().setFromUnitVectors(d0, d1), wq = new T.Quaternion(); b.getWorldQuaternion(wq); const pq = new T.Quaternion(); b.parent.getWorldQuaternion(pq);
    b.quaternion.copy(pq.invert().multiply(q.multiply(wq)));
  },
  solveIK(end, T0) { // dos huesos (brazo o pierna), el codo/rodilla conserva su lado
    const T = this.T, [u, l] = this.IK[end], A = this.endPos(u), B = this.endPos(l), C = this.endPos(end), a = A.distanceTo(B), b = B.distanceTo(C);
    const AT = T0.clone().sub(A), c = clamp(AT.length(), Math.abs(a - b) + 1e-3, a + b - 1e-3), dt = AT.normalize();
    let n = new T.Vector3().crossVectors(dt, B.clone().sub(A)); if (n.lengthSq() < 1e-8) n = this.cam.getWorldDirection(new T.Vector3()); n.normalize();
    let m = new T.Vector3().crossVectors(n, dt).normalize(); if (m.dot(B.clone().sub(A)) < 0) m.negate();
    const cosA = clamp((a * a + c * c - b * b) / (2 * a * c), -1, 1), nb = A.clone().add(dt.clone().multiplyScalar(a * cosA)).add(m.multiplyScalar(a * Math.sqrt(1 - cosA * cosA)));
    this.aim(u, nb); this.aim(l, A.clone().add(dt.multiplyScalar(c)));
  },

  /* ---------- panel ---------- */
  panelEnd(body) {
    body.appendChild(SRow('Opacidad de la capa', { min: .1, max: 1, step: .01, value: this.layer.opacity, fmt: v => Math.round(v * 100) + '%', onInput: v => { this.layer.opacity = v; this.layer.ver++; requestRender(); } }).el);
    const nr = el('<div class="row"><span class="lbl">Crear capa para dibujar encima</span></div>'); this.newLayer = this.newLayer ?? true; nr.appendChild(Toggle(this.newLayer, v => { this.newLayer = v; })); body.appendChild(nr);
    const bt = el('<div style="display:flex;gap:8px;margin-top:10px"><button class="btn" style="flex:1">Cancelar</button><button class="btn pri" style="flex:2">Listo</button></div>'); bt.children[0].onclick = () => this.finish(false); bt.children[1].onclick = () => this.finish(true); body.appendChild(bt);
  },
  panelOther() {
    const st = this.st, isP = st.kind === 'prim';
    UI.sheet('fig3d', isP ? 'Forma 3D' : 'Panorama 3D', body => {
      body.appendChild(el(`<div class="hm-note" style="margin:0 2px 8px">${isP ? 'Arrastra la forma para girarla. Fondo vacío: girar la cámara · rueda o dos dedos: acercar.' : 'Arrastra para mirar alrededor · rueda o dos dedos: más o menos campo de visión.'}</div>`));
      const ur = el(`<div class="hm-row" style="margin-bottom:8px"><span></span><div style="display:flex;gap:4px"><button class="ib">${ic('undo')}</button><button class="ib">${ic('redo')}</button></div></div>`); $$('button', ur)[0].onclick = () => this.undo(); $$('button', ur)[1].onclick = () => this.redo(); body.appendChild(ur);
      if (isP) {
        body.appendChild(el('<div class="sec-t">Forma</div>')); const ch = el('<div class="hm-chips"></div>');
        for (const [k, n] of [['cubo', 'Cubo'], ['esfera', 'Esfera'], ['cilindro', 'Cilindro'], ['cono', 'Cono'], ['piramide', 'Pirámide'], ['plano', 'Plano'], ['toro', 'Toroide']]) { const b = el(`<button class="${st.prim === k ? 'on' : ''}">${n}</button>`); b.onclick = () => { this.push(); st.prim = k; this.build(); this.draw(); this.panel(); }; ch.appendChild(b); } body.appendChild(ch);
        ['Ancho', 'Alto', 'Profundidad'].forEach((n, i) => body.appendChild(SRow(n, { min: .2, max: 3, step: .01, value: st.ps[i], fmt: v => Math.round(v * 100) + '%', onInput: v => { st.ps[i] = v; this.prim.scale.set(...st.ps); this.draw(); } }).el));
        body.appendChild(el('<div class="sec-t">Cámara</div>')); const cp = el('<div class="hm-chips"></div>'); for (const [n, th, ph] of [['Frente', 0, 1.5], ['3/4', .6, 1.2], ['Lado', 1.57, 1.5], ['Desde arriba', .5, .6], ['Desde abajo', .4, 2.3]]) { const b = el(`<button>${n}</button>`); b.onclick = () => { this.push(); Object.assign(st.cam, { th, ph }); this.draw(); }; cp.appendChild(b); } body.appendChild(cp);
        body.appendChild(SRow('Perspectiva', { min: 12, max: 90, step: 1, value: st.cam.fov, fmt: v => Math.round(v) + '°', onInput: v => { const c = st.cam; c.dist *= Math.tan(c.fov * Math.PI / 360) / Math.tan(v * Math.PI / 360); c.fov = v; this.draw(); } }).el);
        body.appendChild(el('<div class="sec-t">Estilo</div>'));
        body.appendChild(Seg([['anime', 'Sombra anime'], ['suave', 'Suave'], ['plano', 'Plano']], st.style.shade, v => { st.style.shade = v; this.build(); this.draw(); }));
        const tg = (lbl, k) => { const r = el(`<div class="row"><span class="lbl">${lbl}</span></div>`); r.appendChild(Toggle(st.style[k], v => { st.style[k] = v; this.build(); this.draw(); })); body.appendChild(r); }; tg('Contorno', 'outline'); tg('Aristas (guías)', 'guides');
        body.appendChild(SRow('Luz', { min: -90, max: 90, step: 1, value: st.style.light, fmt: v => Math.round(v) + '°', onInput: v => { st.style.light = v; this.draw(); } }).el);
      } else {
        body.appendChild(el('<div class="sec-t">Lugar</div>')); const ch = el('<div class="hm-chips"></div>');
        for (const [k, n] of [['cielo', 'Cielo'], ['atardecer', 'Atardecer'], ['noche', 'Noche'], ['bosque', 'Bosque'], ['ciudad', 'Ciudad'], ['cuarto', 'Habitación']]) { const b = el(`<button class="${st.pano === k ? 'on' : ''}">${n}</button>`); b.onclick = () => { this.push(); st.pano = k; this.build(); this.draw(); this.panel(); }; ch.appendChild(b); } body.appendChild(ch);
        body.appendChild(SRow('Campo de visión', { min: 20, max: 110, step: 1, value: st.cam.fov, fmt: v => Math.round(v) + '°', onInput: v => { st.cam.fov = v; this.draw(); } }).el);
        body.appendChild(SRow('Mirar arriba / abajo', { min: -80, max: 80, step: 1, value: Math.round(st.cam.pitch * 180 / Math.PI), fmt: v => Math.round(v) + '°', onInput: v => { st.cam.pitch = v * Math.PI / 180; this.draw(); } }).el);
      }
      this.panelEnd(body);
    }, { dock: true, passthrough: true, okIcon: 'check', onOk: () => this.finish(true) });
  },
  panel() {
    const st = this.st; if (st.kind) return this.panelOther();
    UI.sheet('fig3d', st.only === 'hand' ? 'Mano 3D' : 'Figura 3D', body => {
      body.appendChild(el('<div class="hm-note" style="margin:0 2px 8px">Arrastra las bolitas naranjas para mover manos, pies, cabeza y cadera. Arrastra cualquier parte para girarla. Fondo vacío: girar la cámara · dos dedos o rueda: acercar.</div>'));
      const top = el('<div class="hm-row" style="margin-bottom:8px"></div>');
      top.appendChild(Seg([['pose', 'Posar'], ['twist', 'Torcer'], ['cam', 'Cámara']], this.mode, v => { this.mode = v; }));
      const ur = el(`<div style="display:flex;gap:4px"><button class="ib">${ic('undo')}</button><button class="ib">${ic('redo')}</button></div>`); ur.children[0].onclick = () => this.undo(); ur.children[1].onclick = () => this.redo(); top.appendChild(ur); body.appendChild(top);
      if (st.only !== 'hand') { body.appendChild(el('<div class="sec-t">Poses</div>')); } const pc = el('<div class="hm-chips"></div>'); for (const p of Object.keys(st.model === 'anime' ? this.APOSES : this.POSES).filter(k => k[0] !== '_')) { const b = el(`<button>${p}</button>`); b.onclick = () => this.setPreset(p); pc.appendChild(b); } if (st.only !== 'hand') body.appendChild(pc);
      body.appendChild(el('<div class="sec-t">Parte elegida</div>')); this._sel = el('<div class="box" style="padding:8px 10px"></div>'); body.appendChild(this._sel); this.panelSel();
      body.appendChild(el('<div class="sec-t">Manos</div>'));
      for (const s of ['L', 'R']) { const r = el(`<div class="hm-row" style="margin-bottom:6px"><span class="hm-note" style="width:62px">${s === 'L' ? 'Izquierda' : 'Derecha'}</span></div>`), ch = el('<div class="hm-chips" style="flex:1"></div>'); for (const h of Object.keys(this.HANDS)) { const b = el(`<button class="${st.hands[s] === h ? 'on' : ''}">${h}</button>`); b.onclick = () => { this.push(); st.hands[s] = h; this.applyHands(); this.draw(); [...ch.children].forEach(x => x.classList.toggle('on', x === b)); }; ch.appendChild(b); } r.appendChild(ch); body.appendChild(r); }
      if (st.only === 'hand') { st.fing = st.fing || [20, 20, 26, 30, 34]; ['Pulgar', 'Índice', 'Medio', 'Anular', 'Meñique'].forEach((n, f) => body.appendChild(SRow(n + ' (doblar)', { min: 0, max: 110, step: 1, value: st.fing[f], fmt: v => Math.round(v) + '°', onInput: v => { st.fing[f] = v; st.hands.R = '_custom'; this.applyHands(); this.draw(); } }).el)); this.panelEnd(body); return; }
      body.appendChild(el('<div class="sec-t">Cuerpo</div>'));
      body.appendChild(Seg([['mujer', 'Mujer'], ['hombre', 'Hombre'], ['chibi', 'Chibi']], st.body, v => { this.push(); this.savePose(); st.body = v; st.bp = Object.assign({}, this.BODY[v]); if (st.model === 'anime') { const o = st.ani || {}; st.ani = Object.assign(ANI.def(v), { face: o.face || 'neutral', suit: o.suit !== false, eyeCol: o.eyeCol || '#4f86c6' }); } this.build(); if (st.model === 'anime') { this.ground(); this.frame(); } else Object.assign(st.cam, v === 'chibi' ? { dist: 2.4, ty: .55 } : { dist: 3.6, ty: .84 }); this.draw(); this.panel(); }));
      if (st.model === 'anime') {
        const redo = () => { this.savePose(); this.build(); this.draw(); }, chips = (t, list, k) => { body.appendChild(el(`<div class="sec-t">${t}</div>`)); const w = el('<div class="hm-chips"></div>'); for (const [id, n] of list) { const b = el(`<button class="${st.ani[k] === id ? 'on' : ''}">${n}</button>`); b.onclick = () => { this.push(); st.ani[k] = id; [...w.children].forEach(x => x.classList.toggle('on', x === b)); redo(); }; w.appendChild(b); } body.appendChild(w); };
        const cols = (t, list, get, set) => { const r = el(`<div class="hm-row" style="margin:6px 2px"><span class="hm-note" style="width:62px">${t}</span><div class="hm-sw" style="flex:1"></div></div>`), w = r.lastChild; for (const c of list) { const b = el(`<button class="hsw ${get() === c ? 'base' : ''}" style="background:${c}"></button>`); b.onclick = () => { this.push(); set(c); [...w.children].forEach(x => x.classList.toggle('base', x === b)); redo(); }; w.appendChild(b); } const mine = el('<button class="btn sm">Mi color</button>'); mine.onclick = () => { this.push(); set(colStr()); redo(); }; w.appendChild(mine); body.appendChild(r); };
        chips('Cara', ANI.FACES, 'face'); chips('Cabello', ANI.HAIR, 'hair');
        body.appendChild(el('<div class="sec-t">Colores</div>'));
        cols('Piel', ['#ffe2d1', '#f3c9a8', '#c98f68', '#8a5a40', '#e4e6ec'], () => st.style.color, c => { st.style.color = c; });
        cols('Cabello', ['#8c6f9e', '#4a4f63', '#7a4a35', '#e8c58a', '#e79ab4', '#c9ccd6'], () => st.ani.hairCol, c => { st.ani.hairCol = c; });
        cols('Ojos', ['#4f86c6', '#4f9e76', '#8a5a36', '#8c5fc0', '#c2464f'], () => st.ani.eyeCol, c => { st.ani.eyeCol = c; });
        const sr = el('<div class="row"><span class="lbl">Traje de práctica</span></div>'); sr.appendChild(Toggle(st.ani.suit, v => { st.ani.suit = v; redo(); })); body.appendChild(sr);
        cols('Traje', ['#7d86a8', '#59647a', '#b9808f', '#5f9a94', '#e4e6ec', '#3d4150'], () => st.ani.suitCol, c => { st.ani.suitCol = c; });
        const lb = el('<button class="btn" style="width:100%;margin:6px 0 2px">Maniquí liso (sin cara, pelo ni traje)</button>'); lb.onclick = () => { this.push(); Object.assign(st.ani, { face: 'no', hair: 'no', suit: false }); st.style.guides = true; st.style.color = '#e4e6ec'; redo(); this.panel(); }; body.appendChild(lb);
        body.appendChild(el('<div class="sec-t">Proporciones</div>'));
      }
      const bs = (lbl, k, mn, mx) => body.appendChild(SRow(lbl, { min: mn, max: mx, step: .01, value: st.bp[k], fmt: v => Math.round(v * 100) + '%', onInput: v => { this.savePose(); st.bp[k] = v; this.build(); this.draw(); } }).el);
      bs('Altura', 'h', .5, 1.3); bs('Tamaño de cabeza', 'head', .7, 2.2); bs('Hombros', 'sh', .7, 1.4); bs('Cadera', 'hip', .7, 1.4); bs('Grosor', 'th', .7, 1.5);
      if (st.body !== 'hombre') bs('Pecho', 'bust', 0, 1.6);
      body.appendChild(el('<div class="sec-t">Cámara</div>'));
      const cp = el('<div class="hm-chips"></div>'); for (const [n, th, ph] of [['Frente', 0, 1.5], ['3/4', .7, 1.45], ['Lado', 1.57, 1.5], ['Espalda', 3.14, 1.5], ['Desde arriba', .5, .75], ['Desde abajo', .4, 2.25]]) { const b = el(`<button>${n}</button>`); b.onclick = () => { this.push(); Object.assign(st.cam, { th, ph }); this.draw(); }; cp.appendChild(b); } body.appendChild(cp);
      body.appendChild(SRow('Perspectiva', { min: 12, max: 80, step: 1, value: st.cam.fov, fmt: v => Math.round(v) + '°', onInput: v => { const c = st.cam, k = Math.tan(c.fov * Math.PI / 360) / Math.tan(v * Math.PI / 360); c.dist *= k; c.fov = v; this.draw(); } }).el);
      const fb = el('<button class="btn" style="width:100%;margin:4px 0 2px">Encuadrar figura</button>'); fb.onclick = () => { this.push(); if (st.model === 'anime') this.frame(); else Object.assign(st.cam, { tx: this.root.position.x, ty: .88 * st.bp.h + this.root.position.y * .5, tz: this.root.position.z, dist: 3.2 * st.bp.h * (32 / st.cam.fov) }); this.draw(); }; body.appendChild(fb);
      body.appendChild(el('<div class="sec-t">Estilo</div>'));
      body.appendChild(Seg([['anime', 'Sombra anime'], ['suave', 'Suave'], ['plano', 'Plano']], st.style.shade, v => { st.style.shade = v; this.savePose(); this.build(); this.draw(); }));
      const tg = (lbl, k) => { const r = el(`<div class="row"><span class="lbl">${lbl}</span></div>`); r.appendChild(Toggle(st.style[k], v => { st.style[k] = v; this.savePose(); this.build(); this.draw(); })); body.appendChild(r); };
      tg('Contorno', 'outline'); tg('Guías de la cara', 'guides');
      body.appendChild(SRow('Luz', { min: -90, max: 90, step: 1, value: st.style.light, fmt: v => Math.round(v) + '°', onInput: v => { st.style.light = v; this.draw(); } }).el);
      const cr = el('<div class="hm-sw" style="margin:6px 0"></div>'); if (st.model !== 'anime') for (const c of ['#d9dbe0', '#f1d3bd', '#9fb3c8', '#6c7078']) { const b = el(`<button class="hsw" style="background:${c}"></button>`); b.onclick = () => { st.style.color = c; this.savePose(); this.build(); this.draw(); }; cr.appendChild(b); } body.appendChild(cr);
      this.panelEnd(body);
    }, { dock: true, passthrough: true, okIcon: 'check', onOk: () => this.finish(true) });
  },
  panelSel(quick) {
    const box = this._sel; if (!box || !box.isConnected) return; const n = this.sel;
    if (!n) { box.innerHTML = '<div class="hm-note">Toca una parte del cuerpo para ajustarla con precisión.</div>'; return; }
    const b = this.bones[n], e = new this.T.Euler().setFromQuaternion(b.quaternion, 'XYZ'), deg = [e.x, e.y, e.z].map(v => Math.round(v * 180 / Math.PI));
    if (quick && box._n === n && box._sl) { box._sl.forEach((s, i) => s.set(deg[i])); return; }
    box.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><b>${this.NAMES[n] || n}</b><button class="btn sm">Reiniciar</button></div>`; box._n = n;
    $('button', box).onclick = () => { this.push(); b.quaternion.identity(); this.savePose(); this.draw(); this.panelSel(); };
    box._sl = ['Adelante / atrás', 'Girar', 'Lado a lado'].map((lbl, i) => { const r = SRow(lbl, { min: -180, max: 180, step: 1, value: deg[i], fmt: v => Math.round(v) + '°', onInput: v => { const e2 = new this.T.Euler().setFromQuaternion(b.quaternion, 'XYZ'), a = [e2.x, e2.y, e2.z]; a[i] = v * Math.PI / 180; b.quaternion.setFromEuler(new this.T.Euler(...a, 'XYZ')); this.savePose(); this.draw(); } }); box.appendChild(r.el); return r; });
  },
};

/* enganches con la app */
(() => {
  const view = $('#view');
  const cap = (fn) => e => { if (!FIG.on) return; e.stopImmediatePropagation(); e.preventDefault(); if (e.type === 'pointerdown') try { view.setPointerCapture(e.pointerId); } catch (_) {} fn.call(FIG, e); };
  view.addEventListener('pointerdown', cap(FIG.down), true);
  view.addEventListener('pointermove', cap(FIG.move), true);
  view.addEventListener('pointerup', cap(FIG.up), true); view.addEventListener('pointercancel', cap(FIG.up), true);
  view.addEventListener('wheel', e => { if (FIG.on) { e.stopImmediatePropagation(); FIG.wheel(e); } }, { capture: true, passive: false });
  addEventListener('keydown', e => { if (!FIG.on) return; const k = e.key.toLowerCase(); if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.stopImmediatePropagation(); e.shiftKey ? FIG.redo() : FIG.undo(); } else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); e.stopImmediatePropagation(); FIG.redo(); } else if (k === 'escape') { e.stopImmediatePropagation(); FIG.finish(false); } else if (k === 'enter') { e.stopImmediatePropagation(); FIG.finish(true); } }, true);
  const ex = UI.exitEditor; UI.exitEditor = async function (...a) { if (FIG.on) FIG.finish(true); return ex.apply(this, a); };
})();
