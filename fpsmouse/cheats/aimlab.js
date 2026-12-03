// Aim Lab 3D de FPSmouse: sala de práctica con la sensibilidad real de cada juego.
import * as THREE from './vendor/three.module.min.js';

const GAMES = {
  cs2: { name: 'CS2 / CS:GO', yaw: 0.022, fov: 106.26, sens: 1.5, label: 'Sensibilidad' },
  valorant: { name: 'Valorant', yaw: 0.07, fov: 103, sens: 0.4, label: 'Sensibilidad' },
  fortnite: { name: 'Fortnite', kind: 'fortnite', fov: 92, sens: 6.4, label: 'Sensibilidad X (%)' },
  cod: { name: 'Call of Duty (MW / Warzone)', yaw: 0.0066, fov: 105, sens: 6, label: 'Sensibilidad' },
  apex: { name: 'Apex Legends', yaw: 0.022, fov: 106, sens: 1.6, label: 'Sensibilidad' },
  ow2: { name: 'Overwatch 2', yaw: 0.0066, fov: 103, sens: 5, label: 'Sensibilidad' },
  minecraft: { name: 'Minecraft', kind: 'minecraft', fov: 102.5, sens: 100, label: 'Sensibilidad (%) 0–200' },
  custom: { name: 'Personalizado (cm/360)', kind: 'cm', fov: 103, sens: 30, label: 'cm por 360°' },
};

const MODES = {
  gridshot: { name: 'Gridshot', desc: 'Tres objetivos a la vez en una cuadrícula. Velocidad y precisión.' },
  spidershot: { name: 'Spidershot', desc: 'Alterna entre el centro y un objetivo al azar. Flicks largos.' },
  microshot: { name: 'Microshot', desc: 'Un objetivo pequeño cada vez. Precisión fina.' },
  tracking: { name: 'Tracking', desc: 'Mantén la mira sobre el objetivo que se mueve.' },
};

function degPerCount(gameId, sens, dpi) {
  const g = GAMES[gameId];
  if (g.kind === 'fortnite') return sens * 0.005555;
  if (g.kind === 'minecraft') { const o = Math.max(0, Math.min(200, sens)) / 200; const f = o * 0.6 + 0.2; return f * f * f * 8 * 0.15; }
  if (g.kind === 'cm') { const counts = (sens / 2.54) * dpi; return counts > 0 ? 360 / counts : 0.05; }
  return sens * g.yaw;
}
function cm360(deg, dpi) { return deg > 0 && dpi > 0 ? (360 / deg / dpi) * 2.54 : 0; }

const KEY = 'fpsmouse.aimlab.v1';
const REC = 'fpsmouse.records.v1';
function loadCfg() { try { return Object.assign({ game: 'valorant', dpi: 800, sens: {}, fov: {}, mode: 'gridshot', dur: 60, useXh: true }, JSON.parse(localStorage.getItem(KEY)) || {}); } catch { return { game: 'valorant', dpi: 800, sens: {}, fov: {}, mode: 'gridshot', dur: 60, useXh: true }; } }
function saveCfg(c) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {} }
function record(key, val) {
  let r = {}; try { r = JSON.parse(localStorage.getItem(REC)) || {}; } catch {}
  const best = r[key] == null || val > r[key];
  if (best) { r[key] = val; try { localStorage.setItem(REC, JSON.stringify(r)); } catch {} }
  return { best: best ? val : r[key], isBest: best };
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function gridTexture(base, line, cells) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = line; g.lineWidth = 2;
  for (let i = 0; i <= cells; i++) { const p = (i * 512) / cells; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 512); g.moveTo(0, p); g.lineTo(512, p); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function open(container, a, b) {
  // Compatible con open(container, onClose, crosshair) y open(container, { crosshair }, onClose)
  let onClose, opts;
  if (typeof a === 'function') { onClose = a; opts = { crosshair: b || null }; } else { opts = a || {}; onClose = b; }
  const cfg = loadCfg();
  const root = document.createElement('div');
  root.className = 'lab aimlab';
  root.innerHTML = `
    <canvas class="lab-gl"></canvas>
    <canvas class="lab-xh"></canvas>
    <div class="lab-hud">
      <div><span>PUNTOS</span><b data-h="pts">0</b></div>
      <div><span>TIEMPO</span><b data-h="time">01:00</b></div>
      <div><span>PRECISIÓN</span><b data-h="acc">100%</b></div>
    </div>
    <div class="lab-tl"><span data-h="game"></span><span data-h="cm"></span></div>
    <div class="lab-count" data-h="count"></div>
    <div class="lab-ov"></div>`;
  container.appendChild(root);
  const glc = root.querySelector('.lab-gl'), xhc = root.querySelector('.lab-xh'), ov = root.querySelector('.lab-ov');
  const H = (k) => root.querySelector(`[data-h="${k}"]`);

  // ---------- Escena ----------
  const renderer = new THREE.WebGLRenderer({ canvas: glc, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0c0e);
  scene.fog = new THREE.Fog(0x0b0c0e, 45, 95);
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 200);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 1.7, 6);

  const wallTex = gridTexture('#1e2025', '#3a3d45', 8); wallTex.repeat.set(6, 3);
  const floorTex = gridTexture('#17181c', '#33363d', 8); floorTex.repeat.set(6, 6);
  const room = new THREE.Group();
  const W = 30, Hh = 14, D = 34;
  const mat = (t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, metalness: 0 });
  const plane = (w, h, m, pos, rot) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.copy(pos); p.rotation.set(rot[0], rot[1], rot[2]); room.add(p); };
  plane(W, D, mat(floorTex), new THREE.Vector3(0, 0, -D / 2 + 8), [-Math.PI / 2, 0, 0]);
  plane(W, D, mat(wallTex.clone()), new THREE.Vector3(0, Hh, -D / 2 + 8), [Math.PI / 2, 0, 0]);
  plane(W, Hh, mat(wallTex), new THREE.Vector3(0, Hh / 2, -D + 8), [0, 0, 0]);
  plane(D, Hh, mat(wallTex.clone()), new THREE.Vector3(-W / 2, Hh / 2, -D / 2 + 8), [0, Math.PI / 2, 0]);
  plane(D, Hh, mat(wallTex.clone()), new THREE.Vector3(W / 2, Hh / 2, -D / 2 + 8), [0, -Math.PI / 2, 0]);
  plane(W, Hh, mat(wallTex.clone()), new THREE.Vector3(0, Hh / 2, 8), [0, Math.PI, 0]);
  // escalón decorativo
  const step = new THREE.Mesh(new THREE.BoxGeometry(W, 1.6, 3), mat(floorTex.clone()));
  step.position.set(0, 0.8, -D + 9.5); room.add(step);
  scene.add(room);
  scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x101012, 0.9));
  const dl = new THREE.DirectionalLight(0xffffff, 1.1); dl.position.set(4, 12, 6); scene.add(dl);

  const targetColor = new THREE.Color(0xff8a2a);
  const tGeo = new THREE.SphereGeometry(1, 32, 20);
  const tMat = new THREE.MeshStandardMaterial({ color: targetColor, emissive: targetColor, emissiveIntensity: 0.9, roughness: 0.35 });
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, side: THREE.BackSide });
  const targets = [];
  const ray = new THREE.Raycaster();
  const WALL_Z = -18;

  function addTarget(pos, r) {
    const m = new THREE.Mesh(tGeo, tMat);
    m.scale.setScalar(r);
    const halo = new THREE.Mesh(tGeo, haloMat); halo.scale.setScalar(1.12); m.add(halo);
    m.position.copy(pos); m.userData = { born: performance.now(), r };
    scene.add(m); targets.push(m);
    return m;
  }
  function clearTargets() { targets.splice(0).forEach((t) => scene.remove(t)); }

  // ---------- Estado ----------
  let st = 'setup', yaw = 0, pitch = 0, deg = 0.05;
  let pts = 0, hits = 0, shots = 0, ttk = [], tEnd = 0, t0 = 0, onTarget = 0, total = 0, last = 0, pausedAt = 0;
  let spiderCenter = true, track = null, raf = 0;

  function resize() {
    const r = root.getBoundingClientRect();
    renderer.setSize(r.width, r.height, false);
    const hfov = (cfg.fov[cfg.game] || GAMES[cfg.game].fov) * Math.PI / 180;
    camera.aspect = r.width / r.height;
    camera.fov = (2 * Math.atan(Math.tan(hfov / 2) / camera.aspect)) * 180 / Math.PI;
    camera.updateProjectionMatrix();
    const dpr = devicePixelRatio || 1;
    xhc.width = r.width * dpr; xhc.height = r.height * dpr;
    drawXh();
  }
  function drawXh() {
    const ctx = xhc.getContext('2d');
    ctx.clearRect(0, 0, xhc.width, xhc.height);
    const xh = cfg.useXh && opts.crosshair ? opts.crosshair : { shape: 'cross', color: '#ffffff', size: 6, thickness: 2, gap: 3, outline: true, outlineColor: '#000000', dot: false, opacity: 100, offsetX: 0, offsetY: 0 };
    if (window.drawCrosshair) window.drawCrosshair(ctx, xhc.width / 2, xhc.height / 2, Object.assign({}, xh, { offsetX: 0, offsetY: 0 }), devicePixelRatio || 1);
  }

  const rand = (a, b) => a + Math.random() * (b - a);
  function spawn() {
    const m = cfg.mode;
    if (m === 'gridshot') {
      const cells = [];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) cells.push([i, j]);
      const free = cells.filter(([i, j]) => !targets.some((t) => t.userData.cell === i + ',' + j));
      const [i, j] = free[Math.floor(Math.random() * free.length)];
      const t = addTarget(new THREE.Vector3(i * 2.6, 3.4 + j * 2.2, WALL_Z + 6), 0.75);
      t.userData.cell = i + ',' + j;
    } else if (m === 'spidershot') {
      if (spiderCenter) addTarget(new THREE.Vector3(0, 3.4, WALL_Z + 6), 0.7);
      else addTarget(new THREE.Vector3(rand(-9, 9), rand(1.2, 8), WALL_Z + rand(2, 6)), 0.7);
      spiderCenter = !spiderCenter;
    } else if (m === 'microshot') {
      addTarget(new THREE.Vector3(rand(-6, 6), rand(1.5, 6.5), WALL_Z + 6), 0.32);
    } else if (m === 'tracking') {
      const t = addTarget(new THREE.Vector3(0, 3.4, WALL_Z + 6), 0.8);
      track = { t, vx: 4, vy: 0, turn: 0 };
    }
  }

  function startRound() {
    clearTargets();
    pts = 0; hits = 0; shots = 0; ttk = []; onTarget = 0; total = 0; spiderCenter = true; track = null;
    yaw = 0; pitch = Math.atan2(3.4 - 1.7, 6 - (WALL_Z + 6)) * 180 / Math.PI;
    const n = cfg.mode === 'gridshot' ? 3 : 1;
    for (let i = 0; i < n; i++) spawn();
    st = 'count';
    let c = 3;
    H('count').textContent = c; H('count').style.display = 'grid';
    const tick = setInterval(() => {
      c--;
      if (c > 0) { H('count').textContent = c; return; }
      clearInterval(tick); H('count').style.display = 'none';
      if (st !== 'count') return;
      st = 'play'; t0 = performance.now(); last = t0; tEnd = t0 + cfg.dur * 1000;
      targets.forEach((t) => { t.userData.born = t0; });
    }, 700);
  }

  function shoot() {
    if (st !== 'play' || cfg.mode === 'tracking') return;
    shots++;
    ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    const hit = ray.intersectObjects(targets, false)[0];
    if (hit) {
      const t = hit.object;
      hits++;
      const dt = performance.now() - t.userData.born;
      ttk.push(dt);
      pts += Math.max(50, Math.round(300 - dt / 4));
      scene.remove(t); targets.splice(targets.indexOf(t), 1);
      spawn();
      targets[targets.length - 1].userData.born = performance.now();
      flash(true);
    } else {
      pts = Math.max(0, pts - 25);
      flash(false);
    }
  }
  function flash(ok) { root.classList.remove('hit', 'miss'); void root.offsetWidth; root.classList.add(ok ? 'hit' : 'miss'); }

  function updateHud(now) {
    const left = st === 'play' ? Math.max(0, tEnd - now) : cfg.dur * 1000;
    const s = Math.ceil(left / 1000);
    H('time').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    if (cfg.mode === 'tracking') {
      H('pts').textContent = Math.round(onTarget * 100);
      H('acc').textContent = (total ? (onTarget / total) * 100 : 100).toFixed(0) + '%';
    } else {
      H('pts').textContent = pts;
      H('acc').textContent = (shots ? (hits / shots) * 100 : 100).toFixed(0) + '%';
    }
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    camera.rotation.y = -yaw * Math.PI / 180;
    camera.rotation.x = -pitch * Math.PI / 180 * -1;
    if (st === 'play' && track) {
      const t = track.t;
      track.turn += (Math.random() - 0.5) * 5 * dt; track.turn *= 0.97;
      const sp = 5.5;
      const ang = Math.atan2(track.vy, track.vx) + track.turn * dt * 4;
      track.vx = Math.cos(ang) * sp; track.vy = Math.sin(ang) * sp * 0.45;
      t.position.x += track.vx * dt; t.position.y += track.vy * dt;
      if (Math.abs(t.position.x) > 9) { track.vx *= -1; t.position.x = Math.sign(t.position.x) * 9; }
      if (t.position.y < 1.3 || t.position.y > 7.5) { track.vy *= -1; t.position.y = Math.max(1.3, Math.min(7.5, t.position.y)); }
      ray.setFromCamera(new THREE.Vector2(0, 0), camera);
      const on = ray.intersectObject(t, false).length > 0;
      total += dt; if (on) onTarget += dt;
      tMat.emissiveIntensity = on ? 1.6 : 0.9;
    }
    targets.forEach((t) => { const k = Math.min(1, (now - t.userData.born) / 110); t.scale.setScalar(t.userData.r * (0.6 + 0.4 * Math.max(0, k))); });
    if (st === 'play' && now >= tEnd) finish();
    updateHud(now);
    renderer.render(scene, camera);
  }

  // ---------- Entrada ----------
  function onMove(e) {
    if (document.pointerLockElement !== glc || (st !== 'play' && st !== 'count')) return;
    yaw += e.movementX * deg;
    pitch = Math.max(-89, Math.min(89, pitch - e.movementY * deg));
  }
  function onDown(e) { if (document.pointerLockElement === glc && e.button === 0) shoot(); }
  function onLock() {
    if (document.pointerLockElement !== glc && (st === 'play' || st === 'count')) pause();
  }
  async function lock() {
    try { await glc.requestPointerLock({ unadjustedMovement: true }); }
    catch { try { await glc.requestPointerLock(); } catch {} }
  }
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mousedown', onDown);
  document.addEventListener('pointerlockchange', onLock);
  window.addEventListener('resize', resize);

  // ---------- Pantallas ----------
  function setupScreen() {
    st = 'setup';
    clearTargets();
    const g = GAMES[cfg.game];
    const sens = cfg.sens[cfg.game] != null ? cfg.sens[cfg.game] : g.sens;
    const fov = cfg.fov[cfg.game] != null ? cfg.fov[cfg.game] : g.fov;
    ov.style.display = 'grid';
    ov.innerHTML = `<div class="lab-box">
      <h3>Aim Lab · prueba tu aim y tu configuración</h3>
      <div class="lab-grid">
        <label>Juego<select class="inp" data-c="game">${Object.entries(GAMES).map(([k, v]) => `<option value="${k}" ${k === cfg.game ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
        <label>DPI del mouse<input class="inp" type="number" min="50" max="64000" data-c="dpi" value="${cfg.dpi}" ${g.kind === 'cm' ? '' : ''}></label>
        <label>${esc(g.label)}<input class="inp" type="number" step="0.001" min="0" data-c="sens" value="${sens}"></label>
        <label>FOV horizontal<input class="inp" type="number" step="0.1" min="60" max="130" data-c="fov" value="${fov}"></label>
      </div>
      <div class="lab-calc" data-calc></div>
      <div class="lab-modes">${Object.entries(MODES).map(([k, m]) => `<button data-mode="${k}" class="${k === cfg.mode ? 'on' : ''}"><b>${m.name}</b><span>${m.desc}</span></button>`).join('')}</div>
      <div class="lab-row">
        <div class="seg" data-dur>${[30, 60].map((d) => `<button data-v="${d}" class="${d === cfg.dur ? 'on' : ''}">${d} s</button>`).join('')}</div>
        <label class="lab-chk"><input type="checkbox" data-c="useXh" ${cfg.useXh ? 'checked' : ''}> Usar mi mira de CHEATS</label>
        <span class="lab-rec" data-rec></span>
      </div>
      <div class="lab-row end"><button class="btn" data-exit>Salir</button><button class="btn primary" data-start>▶ Empezar</button></div>
      <div class="hint">El mouse se captura al empezar (sin aceleración de Windows). Pulsa <b>Esc</b> para pausar. El FOV es aproximado: ajústalo al de tu juego.</div>
    </div>`;
    const calc = () => {
      const gg = GAMES[cfg.game];
      const s = +ov.querySelector('[data-c="sens"]').value;
      deg = degPerCount(cfg.game, s, cfg.dpi);
      const cm = cm360(deg, cfg.dpi);
      ov.querySelector('[data-calc]').innerHTML = `<span>cm/360°: <b>${cm.toFixed(1)} cm</b></span><span>Grados por cuenta: <b>${deg.toFixed(4)}</b></span>${gg.yaw ? `<span>eDPI: <b>${Math.round(s * cfg.dpi)}</b></span>` : ''}`;
      const rk = 'aimlab_' + cfg.game + '_' + cfg.mode + '_' + cfg.dur;
      let r = {}; try { r = JSON.parse(localStorage.getItem(REC)) || {}; } catch {}
      ov.querySelector('[data-rec]').innerHTML = 'Récord: <b>' + (r[rk] != null ? r[rk] : '—') + '</b>';
    };
    calc();
    ov.oninput = (e) => {
      const c = e.target.dataset.c; if (!c) return;
      if (c === 'dpi') cfg.dpi = Math.max(50, +e.target.value || 800);
      if (c === 'sens') cfg.sens[cfg.game] = +e.target.value;
      if (c === 'fov') { cfg.fov[cfg.game] = Math.max(60, Math.min(130, +e.target.value || g.fov)); resize(); }
      saveCfg(cfg); calc();
    };
    ov.onchange = (e) => {
      const c = e.target.dataset.c;
      if (c === 'game') { cfg.game = e.target.value; saveCfg(cfg); resize(); setupScreen(); }
      if (c === 'useXh') { cfg.useXh = e.target.checked; saveCfg(cfg); drawXh(); }
    };
    ov.onclick = (e) => {
      const m = e.target.closest('[data-mode]'); if (m) { cfg.mode = m.dataset.mode; saveCfg(cfg); setupScreen(); return; }
      const d = e.target.closest('[data-dur] button'); if (d) { cfg.dur = +d.dataset.v; saveCfg(cfg); setupScreen(); return; }
      if (e.target.closest('[data-exit]')) { close(); return; }
      if (e.target.closest('[data-start]')) {
        calc();
        H('game').textContent = GAMES[cfg.game].name + ' · ' + MODES[cfg.mode].name;
        H('cm').textContent = cm360(deg, cfg.dpi).toFixed(1) + ' cm/360°';
        ov.style.display = 'none';
        lock();
        startRound();
      }
    };
  }

  function pause() {
    if (st === 'play') pausedAt = performance.now();
    const wasCount = st === 'count';
    st = 'paused';
    ov.style.display = 'grid';
    ov.innerHTML = `<div class="lab-box small"><h3>Pausa</h3>
      <div class="lab-row end"><button class="btn" data-cfg>Ajustes</button><button class="btn" data-exit>Salir</button><button class="btn primary" data-go>▶ Continuar</button></div></div>`;
    ov.onclick = (e) => {
      if (e.target.closest('[data-exit]')) { close(); return; }
      if (e.target.closest('[data-cfg]')) { setupScreen(); return; }
      if (e.target.closest('[data-go]')) {
        ov.style.display = 'none';
        lock();
        if (wasCount) { startRound(); return; }
        const d = performance.now() - pausedAt;
        tEnd += d; targets.forEach((t) => { t.userData.born += d; });
        st = 'play';
      }
    };
  }

  function finish() {
    st = 'done';
    if (document.pointerLockElement) document.exitPointerLock();
    const tracking = cfg.mode === 'tracking';
    const acc = tracking ? (total ? (onTarget / total) * 100 : 0) : (shots ? (hits / shots) * 100 : 0);
    const score = tracking ? Math.round(onTarget * 100) : pts;
    const avg = ttk.length ? ttk.reduce((a, b) => a + b, 0) / ttk.length : 0;
    const rec = record('aimlab_' + cfg.game + '_' + cfg.mode + '_' + cfg.dur, score);
    ov.style.display = 'grid';
    ov.innerHTML = `<div class="lab-box small">
      <h3>${rec.isBest ? '¡Nuevo récord!' : 'Resultado'} · ${MODES[cfg.mode].name}</h3>
      <div class="lab-big">${score}</div>
      <div class="lab-res">
        <div><b>${tracking ? onTarget.toFixed(1) + ' s' : hits}</b><span>${tracking ? 'EN EL BLANCO' : 'ACIERTOS'}</span></div>
        <div><b>${acc.toFixed(1)}%</b><span>PRECISIÓN</span></div>
        <div><b>${tracking ? cm360(deg, cfg.dpi).toFixed(1) + ' cm' : Math.round(avg) + ' ms'}</b><span>${tracking ? 'CM/360°' : 'TIEMPO MEDIO'}</span></div>
      </div>
      <div class="hint">${esc(GAMES[cfg.game].name)} · ${cfg.dpi} DPI · récord ${rec.best}</div>
      <div class="lab-row end"><button class="btn" data-cfg>Ajustes</button><button class="btn" data-exit>Salir</button><button class="btn primary" data-go>↻ Reintentar</button></div></div>`;
    ov.onclick = (e) => {
      if (e.target.closest('[data-exit]')) { close(); return; }
      if (e.target.closest('[data-cfg]')) { setupScreen(); return; }
      if (e.target.closest('[data-go]')) { ov.style.display = 'none'; lock(); startRound(); }
    };
  }

  function onKey(e) { if (e.key === 'Escape' && st === 'setup') { e.stopPropagation(); close(); } }
  document.addEventListener('keydown', onKey, true);

  function close() {
    cancelAnimationFrame(raf);
    if (document.pointerLockElement) document.exitPointerLock();
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mousedown', onDown);
    document.removeEventListener('pointerlockchange', onLock);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', resize);
    renderer.dispose();
    root.remove();
    onClose && onClose();
  }

  root.__dbg = () => ({ yaw, pitch, st, locked: document.pointerLockElement === glc, rx: camera.rotation.x, ry: camera.rotation.y, rz: camera.rotation.z });
  resize();
  setupScreen();
  last = performance.now();
  raf = requestAnimationFrame(frame);
  return { close };
}

window.AimLab = { open, GAMES, MODES };
