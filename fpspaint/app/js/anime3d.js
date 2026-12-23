/* FPSpaint — Figura para posar: maniquí anatómico con proporciones anime, sin cara ni pelo.
   Una sola malla continua con huesos (js/vendor/anime.js) y dedos articulados.
   También se puede ver armado con formas geométricas (cajas, cilindros y esferas). */
'use strict';

const ANI = {
  LOOKS: [['anat', 'Anatómico'], ['geo', 'Formas geométricas']],
  def() { return { look: 'anat', relief: false, lines: true }; },
  cache: {},
  data(sex) {
    if (this.cache[sex]) return this.cache[sex];
    const A = window.ANIME[sex], raw = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
    const f = (a, k) => Float32Array.from(a, v => v * k);
    const ww = f(new Uint8Array(raw(A.ww)), 1); for (let i = 0; i < ww.length; i += 4) { const t = ww[i] + ww[i + 1] + ww[i + 2] + ww[i + 3] || 1; for (let k = 0; k < 4; k++) ww[i + k] /= t; } // los pesos deben sumar 1 exacto
    return this.cache[sex] = { hs: A.hs, bones: A.bones, names: A.names, n: A.n, p: f(new Int16Array(raw(A.p)), 1 / 16000), nr: f(new Int8Array(raw(A.nr)), 1 / 127), idx: new Uint16Array(raw(A.i)), wi: new Uint8Array(raw(A.wi)), ww, lines: A.lines, cav: f(new Int8Array(raw(A.cav)), 1 / 120), dz: f(new Int16Array(raw(A.dz)), 1 / 16000) };
  },
};

Object.assign(FIG, {
  /* sombreado: luz + color de sombra (no gris), con corte suave */
  toonMat(color, body) {
    const T = this.T, s = this.st.style, o = { color: new T.Color(color) }, m = s.shade === 'anime' ? new T.MeshToonMaterial({ ...o, gradientMap: this.grad }) : s.shade === 'plano' ? new T.MeshBasicMaterial(o) : new T.MeshLambertMaterial(o);
    if (body) { const rl = body.relief ? 1 : 0, soft = s.shade === 'suave'; m.onBeforeCompile = sh => { sh.vertexShader = 'attribute float cav;varying float vCav;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCav=cav;'); sh.fragmentShader = 'varying float vCav;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + (rl ? (soft ? 'diffuseColor.rgb*=1.-vec3(.34,.38,.32)*smoothstep(.05,.75,vCav);diffuseColor.rgb+=.05*smoothstep(-.05,-.35,vCav);' : 'float cw=fwidth(vCav);diffuseColor.rgb*=1.-vec3(.13,.17,.13)*smoothstep(.30-cw,.30+cw,vCav)-vec3(.18,.22,.18)*smoothstep(.55-cw,.55+cw,vCav);') : '')); }; m.customProgramCacheKey = () => 'body' + s.shade + rl; }
    return m;
  },
  lineMat(px, skin, color = 0x3b2a33) { // contorno de grosor parejo en pantalla
    const T = this.T, m = new T.MeshBasicMaterial({ color, side: T.BackSide }); m.onBeforeCompile = sh => { sh.uniforms.uPx = this.uPx = this.uPx || { value: new T.Vector2(.001, .001) }; sh.vertexShader = 'uniform vec2 uPx;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\nvec3 oN=${skin ? 'objectNormal' : 'normal'};vec3 vn=normalize(normalMatrix*oN);gl_Position.xy+=vn.xy*uPx*${px.toFixed(2)}*gl_Position.w*clamp(3.2/gl_Position.w,.55,1.6);`); }; m.customProgramCacheKey = () => 'ln' + px + skin; return m;
  },
  buildAnime() {
    const T = this.T, st = this.st, bp = st.bp, sex = st.body === 'hombre' ? 'hombre' : 'mujer', D = ANI.data(sex), V = T.Vector3, Q = T.Quaternion; if (this.bl) { this.scene.remove(this.bl.o); this.bl.g.dispose(); this.bl = null; } if (this.root) { this.scene.remove(this.root); this.root.traverse(o => { if (o.geometry && o.userData.own) o.geometry.dispose(); }); } this.extraHide();
    const a = st.ani = { ...ANI.def(), ...(st.ani && st.ani.look ? st.ani : {}) }, root = new T.Group(); this.root = root; this.scene.add(root); this.mat = this.mats(); this.bones = {}; this.fb = {}; this.def = {}; this.parts = []; this.handles = []; this.objFingers = this.fingers = null;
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
    g.setAttribute('cav', new T.BufferAttribute(D.cav, 1)); g.setAttribute('skinIndex', new T.BufferAttribute(Uint16Array.from(D.wi), 4)); g.setAttribute('skinWeight', new T.BufferAttribute(D.ww, 4)); g.setIndex(new T.BufferAttribute(idx, 1)); g.boundingSphere = new T.Sphere(new V(), 1e4);
    root.updateMatrixWorld(true); const sk = new T.Skeleton(all), mesh = new T.SkinnedMesh(g, this.toonMat(st.style.color, a)); mesh.frustumCulled = false; mesh.userData = { bone: 'chest', skin: true, own: true }; root.add(mesh); mesh.bind(sk, new T.Matrix4()); this.parts.push(mesh);
    const geo = a.look === 'geo'; mesh.visible = !geo; if (geo) this.buildGeo(sex === 'hombre', SC, kL, kT, kH);
    else if (st.style.outline) { const o = new T.SkinnedMesh(g, this.lineMat(1.5, true)); o.frustumCulled = false; root.add(o); o.bind(sk, new T.Matrix4()); }
    if (a.lines && !geo && st.only !== 'hand') this.bodyLines(D, mesh);
    root.scale.setScalar(bp.h); this.addHandles(1, .128 * bp.head);
    this.handles = this.handles.filter(h => { const n = h.userData.bone; if (n.startsWith('clav') || n === 'neck' || (st.only === 'hand' && n !== 'hand_R')) { h.parent.remove(h); return false; } h.scale.multiplyScalar(st.only === 'hand' ? .3 : .72); if (n === 'head') h.position.set(0, .262 * bp.head, 0); if (n.startsWith('hand')) h.position.set(0, -.05 * kH, 0); if (n.startsWith('foot')) h.position.set(0, -.03, .06 * kH); return true; });
    this.applyPose(); this.applyHands();
  },
  /* líneas de construcción: cintas finas pegadas a la malla, se mueven con los huesos */
  bodyLines(D, mesh) {
    const T = this.T, R = [], I = [], S = [], W = []; let n = 0;
    for (const l of D.lines) { if (this.st.bp.chibi && (l[0] === 3 || l[0] === 1.2)) continue; // el chibi va más simple
      const m = (l.length - 1) / 5; for (let i = 0; i < m; i++) { const o = 1 + i * 5; R.push([l[o], l[o + 1], l[o + 2], l[o + 3] / 250, l[o + 4] / 250, i ? -1 : 0, i < m - 1 ? 1 : 0]); S.push(1, -1); W.push(l[0], l[0]); if (i < m - 1) { const a = (n + i) * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } } n += m; }
    const g = new T.BufferGeometry(), at = (k, c) => { const a = new T.BufferAttribute(new Float32Array(n * 2 * c), c); g.setAttribute(k, a); return a; }; at('position', 3); at('pa', 3); at('pb', 3); g.setAttribute('sd', new T.Float32BufferAttribute(S, 1)); g.setAttribute('wd', new T.Float32BufferAttribute(W, 1)); g.setIndex(I);
    this.uPx = this.uPx || { value: new T.Vector2(.001, .001) };
    const mt = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { uPx: this.uPx }, vertexShader: 'uniform vec2 uPx;attribute vec3 pa,pb;attribute float sd,wd;varying float vW;void main(){vW=wd;mat4 M=projectionMatrix*viewMatrix;vec4 p=M*vec4(position,1.),a=M*vec4(pa,1.),b=M*vec4(pb,1.);vec2 d=(b.xy/b.w-a.xy/a.w)/uPx;float L=length(d);vec2 q=L>.0001?vec2(-d.y,d.x)/L:vec2(0.);float w=(wd>1.5?.95:.62)*clamp(3.2/p.w,.7,1.5);p.xy+=q*uPx*w*sd*p.w;p.z-=.0022*p.w/max(p.w,.6);gl_Position=p;}', fragmentShader: 'varying float vW;void main(){gl_FragColor=vW>1.5?vec4(.20,.16,.20,.92):vec4(.36,.33,.40,.62);}' });
    const o = new T.Mesh(g, mt); o.frustumCulled = false; o.renderOrder = 1; o.userData = { own: true, guide: true }; this.scene.add(o); this.bl = { o, R, mesh, g }; this.root.userData.bl = o;
  },
  linesUpdate() {
    const L = this.bl; if (!L) return; const T = this.T, { R, mesh, g } = L, P = g.attributes.position.array, A = g.attributes.pa.array, B = g.attributes.pb.array, pos = mesh.geometry.attributes.position, v = new T.Vector3(), C = new Map(), n = R.length, Q = new Float32Array(n * 3); this.root.updateMatrixWorld(true); mesh.skeleton.update();
    const get = i => { let r = C.get(i); if (!r) { v.fromBufferAttribute(pos, i); mesh.boneTransform(i, v); v.applyMatrix4(mesh.matrixWorld); C.set(i, r = [v.x, v.y, v.z]); } return r; };
    for (let i = 0; i < n; i++) { const r = R[i], a = get(r[0]), b = get(r[1]), c = get(r[2]), w = 1 - r[3] - r[4]; for (let k = 0; k < 3; k++) Q[i * 3 + k] = a[k] * r[3] + b[k] * r[4] + c[k] * w; }
    for (let i = 0; i < n; i++) for (let s = 0; s < 2; s++) for (let k = 0; k < 3; k++) { const o = (i * 2 + s) * 3 + k; P[o] = Q[i * 3 + k]; A[o] = Q[(i + R[i][5]) * 3 + k]; B[o] = Q[(i + R[i][6]) * 3 + k]; }
    for (const k of ['position', 'pa', 'pb']) g.attributes[k].needsUpdate = true;
  },
  /* cuerpo armado con cajas, cilindros y esferas: sirve para estudiar volumen y perspectiva */
  buildGeo(male, SC, kL, kT, kH) {
    const T = this.T, st = this.st, only = st.only === 'hand', body = this.toonMat(st.style.color), ln = st.style.outline ? this.lineMat(1.4, false) : null, el = new T.LineBasicMaterial({ color: 0x3b2a33 }), g = male ? 1.16 : 1, B = n => this.bones[n] || this.fb[n];
    const add = (n, geo, x = 0, y = 0, z = 0, edges, rx = 0) => { if (only && !/^(hand|f\d\d)_?R?/.test(n)) return; if (only && !n.endsWith('_R')) return; const b = B(n), grp = new T.Group(), s = SC[n]; grp.scale.copy(s); geo.rotateX(rx); geo.translate(x, y, z); grp.add(new T.Mesh(geo, body)); if (ln) grp.add(new T.Mesh(geo, ln)); if (edges) grp.add(new T.LineSegments(new T.EdgesGeometry(geo, 20), el)); b.add(grp); grp.traverse(o => { o.userData.own = true; o.frustumCulled = false; }); };
    const sph = (r, a = 1, b = 1, c = 1) => new T.SphereGeometry(r, 24, 16).scale(a, b, c), cyl = (r0, r1, l, sx = 1, sz = 1) => new T.CylinderGeometry(r0, r1, l, 24, 1).scale(sx, 1, sz);
    const box = (w1, d1, w0, d0, h, dz = 0) => { const q = new T.BoxGeometry(1, h, 1), p = q.attributes.position; for (let i = 0; i < p.count; i++) { const up = p.getY(i) > 0; p.setX(i, p.getX(i) * (up ? w1 : w0)); p.setZ(i, p.getZ(i) * (up ? d1 : d0) + (up ? dz : 0)); } q.computeVertexNormals(); return q; };
    const D = ANI.data(male ? 'hombre' : 'mujer').bones, L = n => D[n].len, ua = L('uarm_L'), fa = L('farm_L'), th = L('thigh_L'), sh = L('shin_L'), hc = D.spine.pos[1], sc = D.chest.pos[1], cn = D.neck.pos[1], nh = D.head.pos[1];
    add('head', sph(.088, 1, 1.02, 1.08), 0, .128, -.012); add('head', box(.122, .100, .046, .040, .098, -.026), 0, .042, .046, true);
    add('neck', cyl(.036 * g, .042 * g, nh + .05), 0, nh / 2, 0);
    add('chest', male ? box(.262, .130, .222, .160, cn * .80) : box(.205, .112, .172, .138, cn * .80), 0, cn * .44, -.002, true); // caja torácica
    if (!male && st.bp.bust > .1) for (const q of [1, -1]) add('chest', sph(.047 * Math.sqrt(st.bp.bust)), .052 * q, .080, .052);
    add('spine', sph(1, male ? .108 : .090, sc * .80, .066), 0, sc * .52, .004);
    add('hips', male ? box(.215, .136, .232, .155, hc + .035) : box(.205, .130, .250, .158, hc + .035), 0, (hc - .035) / 2, -.004, true);
    for (const s of ['L', 'R']) { const q = s === 'L' ? 1 : -1, t = male ? 1.07 : 1;
      add('uarm_' + s, sph(.043 * g), 0, -.004, 0); add('uarm_' + s, cyl(.036 * g, .028 * g, ua - .05), 0, -ua / 2 - .004, 0); add('farm_' + s, sph(.031 * g)); add('farm_' + s, cyl(.032 * g, .020 * g, fa - .03), 0, -fa / 2 - .002, 0); add('hand_' + s, sph(.0195 * g));
      add('hand_' + s, box(.026 * g, .044 * g, .022 * g, .074 * g, .078 * g), 0, -.050 * g, 0, true);
      for (let f = 0; f < 5; f++) for (let k = 0; k < 3; k++) { const n = `f${f}${k}_${s}`, l = L(n), w = (f ? .0165 : .020) * g * (1 - k * .10); add(n, box(w, w, w * .92, w * .92, l * .94), 0, -l / 2, 0, true); }
      add('thigh_' + s, sph(.070 * t), 0, -.006, 0); add('thigh_' + s, cyl(.070 * t, .046 * t, th - .06), 0, -th / 2 - .004, 0); add('shin_' + s, sph(.049 * t)); add('shin_' + s, cyl(.049 * t, .027 * t, sh - .05), 0, -sh / 2 - .004, 0); add('foot_' + s, sph(.032 * t));
      const fg = new T.BufferGeometry(), zb = -.050 * g, zf = .140 * g, zm = .092 * g, y0 = -.0655, w = .034 * g, V = [[-.024 * g, -.004, zb + .008], [.024 * g, -.004, zb + .008], [.024 * g, -.004, .024 * g], [-.024 * g, -.004, .024 * g], [-.027 * g, y0, zb], [.027 * g, y0, zb], [w, y0, zm], [-w, y0, zm], [-w, y0 + .024 * g, zm], [w, y0 + .024 * g, zm], [-.026 * g, y0, zf], [.026 * g, y0, zf], [.026 * g, y0 + .012 * g, zf], [-.026 * g, y0 + .012 * g, zf]], P = [], F = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 8, 9, 2], [1, 2, 9, 5], [5, 9, 6, 6], [0, 4, 8, 3], [4, 7, 8, 8], [8, 13, 12, 9], [7, 6, 11, 10], [10, 11, 12, 13], [9, 12, 11, 6], [8, 7, 10, 13]];
      for (const f of F) for (const i of [0, 1, 2, 0, 2, 3]) P.push(...V[f[i]]); fg.setAttribute('position', new T.Float32BufferAttribute(P, 3)); fg.computeVertexNormals(); add('foot_' + s, fg, 0, 0, 0, true);
    }
    body.side = T.DoubleSide;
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
    for (const n in P._o || {}) { this.root.updateMatrixWorld(true); const q = n.endsWith('_L') ? 1 : -1, [f, p] = P._o[n].map(a => new T.Vector3(a[0] * q, a[1], a[2]).normalize()), Y = f.clone().negate(), X = p.clone().multiplyScalar(-q); X.addScaledVector(Y, -X.dot(Y)).normalize(); const Z = X.clone().cross(Y), w = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(X, Y, Z)), b = this.bones[n]; b.quaternion.copy(b.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(w)); }
    this.savePose(); this.applyHands(); if (st.only !== 'hand') { this.ground(P._air); if (P._cam) { [st.cam.th, st.cam.ph] = P._cam; st._pc = 1; } else if (st._pc) { st.cam.ph = 1.47; st._pc = 0; } this.frame(); }
  },
  APOSES: {
    'De pie': { uarm_L: [2, 0, 9], uarm_R: [2, 0, -9], farm_L: [-10, 0, 0], farm_R: [-10, 0, 0], thigh_L: [0, 0, 2.5], thigh_R: [0, 0, -2.5], foot_L: [0, 8, -2.5], foot_R: [0, -8, 2.5], _h: ['relajada', 'relajada'] },
    'Casual': { hips: [0, 6, 5], spine: [0, -3, -6], chest: [0, -4, -5], head: [2, 6, 7], thigh_L: [-3, 0, -3], thigh_R: [-16, -14, -9], shin_R: [22, 0, 0], foot_R: [-4, -12, 4], uarm_L: [6, 0, 34], farm_L: [-60, 0, 0], uarm_R: [4, 0, -11], farm_R: [-18, 0, 0], _ik: [['hand_L', 'hips', [.170, .060, .015]]], _w: { hand_L: [-30, 0, -40] }, _h: ['relajada', 'relajada'] },
    'Pose T': { uarm_L: [0, 0, 90], uarm_R: [0, 0, -90], _h: ['abierta', 'abierta'] },
    'Pose A': { uarm_L: [0, 0, 45], uarm_R: [0, 0, -45], thigh_L: [0, 0, 6], thigh_R: [0, 0, -6], foot_L: [0, 0, -6], foot_R: [0, 0, 6], _h: ['abierta', 'abierta'] },
    'Caminar': { hips: [2, -7, 0], spine: [2, 6, 0], chest: [0, 9, 0], head: [0, -8, 0], thigh_L: [-26, 0, -1], shin_L: [6, 0, 0], foot_L: [-8, 0, 0], thigh_R: [17, 0, 1], shin_R: [20, 0, 0], foot_R: [16, 0, 0], uarm_L: [24, 0, 8], farm_L: [-14, 0, 0], uarm_R: [-24, 0, -7], farm_R: [-26, 0, 0], _h: ['relajada', 'relajada'] },
    'Correr': { hips: [12, -10, 0], spine: [6, 8, 0], chest: [2, 14, 0], head: [-14, -10, 0], thigh_L: [-78, 0, 0], shin_L: [82, 0, 0], foot_L: [6, 0, 0], thigh_R: [24, 0, 0], shin_R: [58, 0, 0], foot_R: [34, 0, 0], uarm_L: [52, 0, 12], farm_L: [-88, 0, 0], uarm_R: [-46, 0, -10], farm_R: [-98, 0, 0], _h: ['puño', 'puño'], _air: .05 },
    'Saltar': { hips: [8, 14, 4], spine: [-8, 0, 0], chest: [-8, 6, 0], head: [-10, -8, 4], thigh_L: [-76, 0, 6], shin_L: [104, 0, 0], foot_L: [26, 0, 0], thigh_R: [8, 0, -8], shin_R: [66, 0, 0], foot_R: [38, 0, 0], uarm_L: [-10, 0, 142], farm_L: [0, 0, 22, 60], uarm_R: [16, 0, -76], farm_R: [-18, 0, -14], _h: ['puño', 'abierta'], _air: .22 },
    'Sentada': { spine: [4, 0, 0], thigh_L: [-86, 0, -1], thigh_R: [-86, 0, 1], shin_L: [86, 0, 0], shin_R: [86, 0, 0], uarm_L: [-22, 0, 10], uarm_R: [-22, 0, -10], farm_L: [-40, 0, 0], farm_R: [-40, 0, 0], _ik: [['hand_L', 'thigh_L', [.0, -.26, .096]], ['hand_R', 'thigh_R', [.0, -.26, .096]]], _o: { hand_L: [[-.25, -.22, .95], [0, -1, -.2]], hand_R: [[-.25, -.22, .95], [0, -1, -.2]] }, _h: ['relajada', 'relajada'] },
    'Sentada en el suelo': { hips: [-8, 0, 0], spine: [10, 0, 0], chest: [6, 0, 0], head: [2, 0, 6], thigh_L: [-112, -6, 4], shin_L: [128, 0, 0], foot_L: [16, 0, 0], thigh_R: [-112, 6, -4], shin_R: [128, 0, 0], foot_R: [16, 0, 0], uarm_L: [-50, 0, 14], farm_L: [-40, 0, 0], uarm_R: [-50, 0, -14], farm_R: [-40, 0, 0], _ik: [['hand_L', 'shin_L', [-.045, -.13, .060]], ['hand_R', 'shin_R', [.045, -.15, .062]]], _w: { hand_L: [0, 0, -50], hand_R: [0, 0, 50] }, _h: ['relajada', 'relajada'] },
    'Arrodillada': { spine: [2, 0, 0], thigh_L: [-58, 0, 5], thigh_R: [-58, 0, -5], shin_L: [142, 0, 0], shin_R: [142, 0, 0], foot_L: [56, 0, 0], foot_R: [56, 0, 0], uarm_L: [-14, 0, 8], uarm_R: [-14, 0, -8], farm_L: [-40, 0, 0], farm_R: [-40, 0, 0], _ik: [['hand_L', 'thigh_L', [-.01, -.20, .098]], ['hand_R', 'thigh_R', [.01, -.20, .098]]], _o: { hand_L: [[-.25, -.62, .78], [0, -.8, -.6]], hand_R: [[-.25, -.62, .78], [0, -.8, -.6]] }, _h: ['relajada', 'relajada'] },
    'Saludar': { hips: [0, 0, 3], spine: [0, 0, -4], chest: [0, -4, -4], head: [0, 0, 9], uarm_R: [0, 0, -98], farm_R: [0, 0, -66, -62], hand_R: [0, -28, 8], uarm_L: [2, 0, 9], farm_L: [-14, 0, 0], thigh_L: [0, 0, 0], thigh_R: [-4, -8, -5], shin_R: [8, 0, 0], _h: ['relajada', 'abierta'] },
    'Señalar': { hips: [0, -18, 0], chest: [0, -16, 0], head: [0, 28, 0], uarm_R: [-88, 0, -4], farm_R: [-4, 0, 0, 70], uarm_L: [14, 0, 30], farm_L: [-60, 0, 0], thigh_L: [-12, 0, 5], shin_L: [12, 0, 0], thigh_R: [10, 0, -7], shin_R: [6, 0, 0], _ik: [['hand_L', 'hips', [.170, .060, .015]]], _w: { hand_L: [-30, 0, -40] }, _h: ['relajada', 'señalar'] },
    'Victoria': { hips: [0, 0, -4], spine: [0, 0, 5], chest: [0, 0, 5], head: [0, 0, -10], uarm_R: [-46, 0, -34], farm_R: [-104, 0, 0], hand_R: [8, 0, 0], uarm_L: [6, 0, 36], farm_L: [-60, 0, 0], thigh_L: [-14, 10, 5], shin_L: [22, 0, 0], _ik: [['hand_R', 'head', [-.150, -.045, .125]], ['hand_L', 'hips', [.170, .060, .015]]], _w: { hand_L: [-30, 0, -40], hand_R: [0, -90, 14] }, _h: ['relajada', 'paz'] },
    'Pelea': { hips: [4, 34, 0], spine: [6, -6, 0], chest: [6, -10, 0], head: [-4, -20, 0], thigh_L: [-34, 0, 12], shin_L: [44, 0, 0], foot_L: [-8, 0, -6], thigh_R: [20, -16, -18], shin_R: [30, 0, 0], foot_R: [-10, -20, 12], uarm_L: [-56, 0, 14], farm_L: [-92, 0, 0], uarm_R: [-26, 0, -14], farm_R: [-122, 0, 0], _h: ['puño', 'puño'] },
    'Patada': { hips: [-6, 40, -14], spine: [-4, -8, 8], chest: [0, -14, 6], head: [4, -26, 4], thigh_L: [-96, -10, 14], shin_L: [8, 0, 0], foot_L: [22, 0, 0], thigh_R: [8, -20, 10], shin_R: [10, 0, 0], foot_R: [-8, 0, 4], uarm_L: [-30, 0, 30], farm_L: [-96, 0, 0], uarm_R: [10, 0, -40], farm_R: [-90, 0, 0], _h: ['puño', 'puño'] },
    'Pensar': { hips: [0, 0, 3], spine: [2, 0, -2], head: [12, -10, -6], uarm_R: [-44, 0, 4], farm_R: [-130, 0, 0], uarm_L: [-30, 0, 4], farm_L: [-88, 0, 0], _ik: [['hand_L', 'chest', [-.085, .005, .150]], ['hand_R', 'head', [-.030, -.055, .098]]], _w: { hand_R: [-14, 30, 20], hand_L: [-8, 0, -10] }, _h: ['relajada', 'pulgar'] },
    'Manos en cadera': { hips: [0, 0, 2], uarm_L: [16, 0, 40], uarm_R: [16, 0, -40], farm_L: [-60, 0, 0], farm_R: [-60, 0, 0], thigh_L: [0, 6, 7], thigh_R: [0, -6, -8], foot_L: [0, 8, -7], foot_R: [0, -8, 8], _ik: [['hand_L', 'hips', [.172, .060, .02]], ['hand_R', 'hips', [-.172, .060, .02]]], _w: { hand_L: [-30, 0, -40], hand_R: [-30, 0, 40] }, _h: ['relajada', 'relajada'] },
    'Brazos cruzados': { uarm_L: [-30, 0, 4], uarm_R: [-30, 0, -4], farm_L: [-90, 0, 0], farm_R: [-90, 0, 0], thigh_L: [0, 6, 5], thigh_R: [0, -6, -5], foot_L: [0, 6, -5], foot_R: [0, -6, 5], head: [2, 0, 0], _ik: [['hand_L', 'chest', [-.088, .020, .150]], ['hand_R', 'chest', [.088, .058, .165]]], _w: { hand_L: [-6, 0, -14], hand_R: [-6, 0, 14] }, _h: ['relajada', 'relajada'] },
    'Agachada': { hips: [18, 0, 0], spine: [12, 0, 0], chest: [6, 0, 0], head: [-22, 0, 0], thigh_L: [-128, -10, 14], thigh_R: [-128, 10, -14], shin_L: [134, 0, 0], shin_R: [134, 0, 0], foot_L: [-22, 0, 0], foot_R: [-22, 0, 0], uarm_L: [-50, 0, 6], uarm_R: [-50, 0, -6], farm_L: [-50, 0, 0], farm_R: [-50, 0, 0], _ik: [['hand_L', 'shin_L', [-.02, -.01, .066]], ['hand_R', 'shin_R', [.02, -.01, .066]]], _h: ['relajada', 'relajada'] },
    'Acostada': { _r: [-90, 0, 0], _cam: [.55, .95], head: [6, 24, 0], uarm_L: [0, 0, 128], farm_L: [0, 0, 60], uarm_R: [0, 0, -18], farm_R: [-34, 0, 0], thigh_L: [-34, 0, 6], shin_L: [58, 0, 0], foot_L: [20, 0, 0], thigh_R: [-2, 0, -4], shin_R: [6, 0, 0], foot_R: [28, 0, 0], _h: ['relajada', 'relajada'] },
    'Volar': { hips: [62, 0, 0], spine: [-14, 0, 0], chest: [-14, 0, 0], head: [-32, 0, 0], thigh_L: [10, 0, 2], shin_L: [12, 0, 0], foot_L: [44, 0, 0], thigh_R: [-22, 0, -2], shin_R: [50, 0, 0], foot_R: [44, 0, 0], uarm_R: [-150, 0, -8], farm_R: [-8, 0, 0], uarm_L: [22, 0, 16], farm_L: [-20, 0, 0], _h: ['puño', 'puño'], _air: .4 },
    _mano: { uarm_R: [0, 0, -180], farm_R: [0, 0, 0, -90] },
  },
});
