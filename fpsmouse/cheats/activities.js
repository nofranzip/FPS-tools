// Actividades interactivas: Aim Trainer (flick), Aim Tracking y Test de CPS.
(function () {
  const REC_KEY = 'fpsmouse.records.v1';
  function loadRecords() { try { return JSON.parse(localStorage.getItem(REC_KEY)) || {}; } catch { return {}; } }
  function saveRecord(key, value, better) {
    const r = loadRecords();
    const prev = r[key];
    const isBest = prev == null || (better === 'lower' ? value < prev : value > prev);
    if (isBest) { r[key] = value; try { localStorage.setItem(REC_KEY, JSON.stringify(r)); } catch {} }
    return { best: isBest ? value : prev, isBest };
  }

  const MODES_CPS = {
    normal: { name: 'Normal', icon: 'click', tip: 'Haz clic lo más rápido que puedas con un dedo.' },
    jitter: { name: 'Jitter Click', icon: 'jitter', tip: 'Tensa el brazo y deja que la mano vibre sobre el botón. Mantén la muñeca firme y no aprietes demasiado el mouse.' },
    butterfly: { name: 'Butterfly Click', icon: 'butterfly', tip: 'Alterna dos dedos (índice y medio) sobre el mismo botón, uno después del otro, como un aleteo.' },
    drag: { name: 'Drag Click', icon: 'drag', tip: 'Arrastra la yema del dedo sobre el botón con fricción para que rebote. Funciona mejor con mouse de superficie con agarre.' },
  };

  function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; }
  function fmt(n, d) { return Number.isFinite(n) ? n.toFixed(d == null ? 0 : d) : '—'; }

  // ---------- Base de arena ----------
  function makeArena(container, title, iconName, onClose) {
    const arena = el(`<div class="arena">
      <div class="arena-top">
        <h2>${window.icon(iconName)}<span>${title}</span></h2>
        <div class="stats"></div>
        <button class="icon-btn" data-close title="Cerrar (Esc)">${window.icon('x')}</button>
      </div>
      <div class="arena-stage"><canvas></canvas><div class="arena-overlay"></div></div>
    </div>`);
    container.appendChild(arena);
    const stage = arena.querySelector('.arena-stage');
    const canvas = stage.querySelector('canvas');
    const overlay = stage.querySelector('.arena-overlay');
    const stats = arena.querySelector('.stats');
    const ctx = canvas.getContext('2d');
    let raf = 0;
    const api = {
      arena, stage, canvas, overlay, stats, ctx,
      size() {
        const r = stage.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        if (canvas.width !== Math.round(r.width * dpr) || canvas.height !== Math.round(r.height * dpr)) {
          canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { w: r.width, h: r.height };
      },
      loop(fn) { cancelAnimationFrame(raf); const step = (t) => { if (fn(t) !== false) raf = requestAnimationFrame(step); }; raf = requestAnimationFrame(step); },
      stopLoop() { cancelAnimationFrame(raf); },
      setStats(items) { stats.innerHTML = items.map(([k, v, acc]) => `<div class="stat${acc ? ' acc' : ''}"><b>${v}</b><span>${k}</span></div>`).join(''); },
      showBox(html) { overlay.style.display = 'grid'; overlay.innerHTML = `<div class="arena-box">${html}</div>`; return overlay.firstChild; },
      hideBox() { overlay.style.display = 'none'; overlay.innerHTML = ''; },
      countdown(done) {
        let n = 3;
        const tick = () => {
          if (n === 0) { api.hideBox(); done(); return; }
          api.showBox(`<div class="big">${n}</div><p>Prepárate…</p>`);
          n--; setTimeout(tick, 650);
        };
        tick();
      },
      close() { api.stopLoop(); document.removeEventListener('keydown', onKey, true); arena.remove(); onClose && onClose(); },
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); api.close(); } };
    document.addEventListener('keydown', onKey, true);
    arena.querySelector('[data-close]').onclick = () => api.close();
    stage.addEventListener('contextmenu', (e) => e.preventDefault());
    return api;
  }

  function segHtml(name, opts, cur) {
    return `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  }
  function bindSegs(box, state) {
    box.querySelectorAll('[data-seg]').forEach((seg) => {
      seg.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        const v = b.dataset.v; state[seg.dataset.seg] = isNaN(+v) ? v : +v;
      });
    });
  }

  // ---------- Aim Trainer (flick) ----------
  function aimFlick(container, onClose) {
    const A = makeArena(container, 'Aim Trainer', 'trainer', onClose);
    const opt = { dur: 30, size: 28, count: 3 };
    let targets = [], hits = 0, shots = 0, times = [], tEnd = 0, playing = false;

    function setup() {
      playing = false;
      A.setStats([]);
      const rec = loadRecords()['flick_' + opt.dur];
      const box = A.showBox(`<h3>Aim Trainer · Flick</h3>
        <p>Dispara a los objetivos lo más rápido y preciso que puedas. Cada acierto genera uno nuevo.</p>
        <div class="opts">
          <div class="row2"><span style="width:90px">Duración</span>${segHtml('dur', [[30, '30 s'], [60, '60 s']], opt.dur)}</div>
          <div class="row2"><span style="width:90px">Tamaño</span>${segHtml('size', [[18, 'Pequeño'], [28, 'Medio'], [40, 'Grande']], opt.size)}</div>
          <div class="row2"><span style="width:90px">Objetivos</span>${segHtml('count', [[1, '1'], [3, '3'], [5, '5']], opt.count)}</div>
        </div>
        <p class="meta">Récord (${opt.dur} s): <b style="color:var(--accent)">${rec != null ? rec + ' pts' : '—'}</b></p>
        <button class="btn primary" data-go>${window.icon('play')} Empezar</button>`);
      bindSegs(box, opt);
      box.querySelectorAll('[data-seg]').forEach((s) => s.addEventListener('click', () => setTimeout(setup, 0)));
      box.querySelector('[data-go]').onclick = () => A.countdown(start);
      drawIdle();
    }

    function spawn(w, h) {
      const m = opt.size + 20;
      for (let tries = 0; tries < 30; tries++) {
        const x = m + Math.random() * (w - m * 2), y = m + Math.random() * (h - m * 2);
        if (targets.every((t) => Math.hypot(t.x - x, t.y - y) > opt.size * 2.6)) return { x, y, born: performance.now() };
      }
      return { x: w / 2, y: h / 2, born: performance.now() };
    }

    function start() {
      const { w, h } = A.size();
      targets = []; hits = 0; shots = 0; times = [];
      for (let i = 0; i < opt.count; i++) targets.push(spawn(w, h));
      tEnd = performance.now() + opt.dur * 1000;
      playing = true;
      A.loop(frame);
    }

    function score() { const acc = shots ? hits / shots : 0; return Math.round(hits * 100 * (0.5 + acc / 2)); }

    function frame(now) {
      const { w, h } = A.size();
      const ctx = A.ctx;
      ctx.clearRect(0, 0, w, h);
      drawGrid(ctx, w, h);
      for (const t of targets) {
        const k = Math.min(1, (now - t.born) / 120);
        const r = opt.size * (0.6 + 0.4 * k);
        ctx.beginPath(); ctx.arc(t.x, t.y, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,138,42,.16)'; ctx.fill();
        ctx.lineWidth = 3; ctx.strokeStyle = '#ff8a2a'; ctx.stroke();
        ctx.beginPath(); ctx.arc(t.x, t.y, r * 0.38, 0, Math.PI * 2); ctx.fillStyle = '#ff8a2a'; ctx.fill();
      }
      const left = Math.max(0, tEnd - now);
      const acc = shots ? (hits / shots) * 100 : 0;
      A.setStats([['tiempo', fmt(left / 1000, 1) + 's'], ['aciertos', hits], ['precisión', fmt(acc) + '%'], ['puntos', score(), true]]);
      if (left <= 0) { finish(); return false; }
    }

    function finish() {
      playing = false;
      const acc = shots ? (hits / shots) * 100 : 0;
      const avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : NaN;
      const sc = score();
      const rec = saveRecord('flick_' + opt.dur, sc);
      const box = A.showBox(`<h3>${rec.isBest ? '¡Nuevo récord!' : 'Resultado'}</h3>
        <div class="big">${sc}</div>
        <div class="res-grid">
          <div><b>${hits}</b><span>ACIERTOS</span></div>
          <div><b>${fmt(acc)}%</b><span>PRECISIÓN</span></div>
          <div><b>${fmt(avg)} ms</b><span>TIEMPO MEDIO</span></div>
        </div>
        <p class="meta">Récord: ${rec.best} pts</p>
        <div class="row2" style="justify-content:center"><button class="btn" data-menu>Opciones</button><button class="btn primary" data-go>${window.icon('reset')} Reintentar</button></div>`);
      box.querySelector('[data-go]').onclick = () => A.countdown(start);
      box.querySelector('[data-menu]').onclick = setup;
    }

    function drawIdle() { const { w, h } = A.size(); A.ctx.clearRect(0, 0, w, h); drawGrid(A.ctx, w, h); }

    A.canvas.addEventListener('mousedown', (e) => {
      if (!playing || e.button !== 0) return;
      const r = A.canvas.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      shots++;
      const i = targets.findIndex((t) => Math.hypot(t.x - x, t.y - y) <= opt.size);
      if (i >= 0) {
        hits++; times.push(performance.now() - targets[i].born);
        const { w, h } = A.size();
        targets.splice(i, 1);
        targets.push(spawn(w, h));
      }
    });
    setup();
  }

  // ---------- Aim Tracking ----------
  function aimTracking(container, onClose) {
    const A = makeArena(container, 'Aim Tracking', 'tracking', onClose);
    const opt = { dur: 30, speed: 2, size: 26 };
    let t = null, mouse = { x: -1e4, y: -1e4 }, onTime = 0, total = 0, last = 0, tEnd = 0, playing = false;

    function setup() {
      playing = false;
      A.setStats([]);
      const rec = loadRecords()['track_' + opt.speed];
      const box = A.showBox(`<h3>Aim Tracking</h3>
        <p>Mantén el cursor sobre el objetivo mientras se mueve. Se mide el porcentaje de tiempo en el blanco.</p>
        <div class="opts">
          <div class="row2"><span style="width:90px">Duración</span>${segHtml('dur', [[20, '20 s'], [30, '30 s'], [60, '60 s']], opt.dur)}</div>
          <div class="row2"><span style="width:90px">Velocidad</span>${segHtml('speed', [[1, 'Lenta'], [2, 'Media'], [3, 'Rápida']], opt.speed)}</div>
          <div class="row2"><span style="width:90px">Tamaño</span>${segHtml('size', [[18, 'Pequeño'], [26, 'Medio'], [36, 'Grande']], opt.size)}</div>
        </div>
        <p class="meta">Récord (velocidad ${opt.speed}): <b style="color:var(--accent)">${rec != null ? rec + '%' : '—'}</b></p>
        <button class="btn primary" data-go>${window.icon('play')} Empezar</button>`);
      bindSegs(box, opt);
      box.querySelectorAll('[data-seg]').forEach((s) => s.addEventListener('click', () => setTimeout(setup, 0)));
      box.querySelector('[data-go]').onclick = () => A.countdown(start);
      const { w, h } = A.size(); A.ctx.clearRect(0, 0, w, h); drawGrid(A.ctx, w, h);
    }

    function start() {
      const { w, h } = A.size();
      const sp = [0, 180, 300, 460][opt.speed];
      const a = Math.random() * Math.PI * 2;
      t = { x: w / 2, y: h / 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, sp, turn: 0 };
      onTime = 0; total = 0; last = performance.now();
      tEnd = last + opt.dur * 1000;
      playing = true;
      A.loop(frame);
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const { w, h } = A.size();
      // Dirección suave con cambios aleatorios
      t.turn += (Math.random() - 0.5) * 6 * dt;
      t.turn *= 0.97;
      const ang = Math.atan2(t.vy, t.vx) + t.turn * dt * 3;
      t.vx = Math.cos(ang) * t.sp; t.vy = Math.sin(ang) * t.sp;
      t.x += t.vx * dt; t.y += t.vy * dt;
      const m = opt.size + 10;
      if (t.x < m || t.x > w - m) { t.vx *= -1; t.x = Math.max(m, Math.min(w - m, t.x)); }
      if (t.y < m || t.y > h - m) { t.vy *= -1; t.y = Math.max(m, Math.min(h - m, t.y)); }
      const on = Math.hypot(mouse.x - t.x, mouse.y - t.y) <= opt.size;
      total += dt; if (on) onTime += dt;

      const ctx = A.ctx;
      ctx.clearRect(0, 0, w, h);
      drawGrid(ctx, w, h);
      ctx.beginPath(); ctx.arc(t.x, t.y, opt.size, 0, Math.PI * 2);
      ctx.fillStyle = on ? 'rgba(255,138,42,.85)' : 'rgba(255,138,42,.18)'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = '#ff8a2a'; ctx.stroke();
      if (on) { ctx.beginPath(); ctx.arc(t.x, t.y, opt.size + 8, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,138,42,.35)'; ctx.lineWidth = 2; ctx.stroke(); }

      const left = Math.max(0, tEnd - now);
      const pct = total ? (onTime / total) * 100 : 0;
      A.setStats([['tiempo', fmt(left / 1000, 1) + 's'], ['en el blanco', fmt(onTime, 1) + 's'], ['precisión', fmt(pct, 1) + '%', true]]);
      if (left <= 0) { finish(pct); return false; }
    }

    function finish(pct) {
      playing = false;
      const val = Math.round(pct * 10) / 10;
      const rec = saveRecord('track_' + opt.speed, val);
      const box = A.showBox(`<h3>${rec.isBest ? '¡Nuevo récord!' : 'Resultado'}</h3>
        <div class="big">${fmt(val, 1)}%</div>
        <p>Tiempo sobre el objetivo: ${fmt(onTime, 1)} s de ${fmt(total, 1)} s</p>
        <p class="meta">Récord: ${rec.best}%</p>
        <div class="row2" style="justify-content:center"><button class="btn" data-menu>Opciones</button><button class="btn primary" data-go>${window.icon('reset')} Reintentar</button></div>`);
      box.querySelector('[data-go]').onclick = () => A.countdown(start);
      box.querySelector('[data-menu]').onclick = setup;
    }

    A.canvas.addEventListener('mousemove', (e) => {
      const r = A.canvas.getBoundingClientRect();
      mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
    });
    A.canvas.addEventListener('mouseleave', () => { mouse = { x: -1e4, y: -1e4 }; });
    setup();
  }

  // ---------- Test de CPS (zona de clic + gráfico AVG / RT) ----------
  const DURS = [3, 5, 10, 15, 30, 60, 100, 180];
  function cpsTest(container, mode, onClose) {
    const M = MODES_CPS[mode] || MODES_CPS.normal;
    const A = makeArena(container, M.name + ' · Test de CPS', M.icon, onClose);
    A.canvas.style.display = 'none';
    let dur = 10;
    try { dur = +localStorage.getItem('fpsmouse.cpsdur') || 10; } catch {}
    if (!DURS.includes(dur)) dur = 10;
    let clicks = [], marks = [], series = [], t0 = 0, running = false, done = false, raf = 0;

    const wrap = el(`<div class="cpsx">
      <div class="cpsx-durs">${DURS.map((d) => `<button data-d="${d}">${d}</button>`).join('')}<span class="cpsx-bar"></span></div>
      <div class="cpsx-main">
        <div class="cpsx-zone"><canvas class="cpsx-zc"></canvas><div class="cpsx-num">0</div><div class="cpsx-hint"></div></div>
        <div class="cpsx-chart">
          <div class="cpsx-head"><span class="avg">AVG / <b data-avg>0.0</b></span><span class="time" data-time>0.000/${dur.toFixed(3)}</span><span class="rt"><b data-rt>0.0</b> / RT</span></div>
          <canvas class="cpsx-cc"></canvas>
        </div>
      </div></div>`);
    A.stage.appendChild(wrap);
    const zone = wrap.querySelector('.cpsx-zone'), zc = wrap.querySelector('.cpsx-zc'), num = wrap.querySelector('.cpsx-num'), hint = wrap.querySelector('.cpsx-hint');
    const cc = wrap.querySelector('.cpsx-cc');

    function setDur(d) {
      if (running) return;
      dur = d; try { localStorage.setItem('fpsmouse.cpsdur', String(d)); } catch {}
      wrap.querySelectorAll('[data-d]').forEach((b) => b.classList.toggle('on', +b.dataset.d === d));
      reset();
    }
    function reset() {
      cancelAnimationFrame(raf);
      clicks = []; marks = []; series = []; running = false; done = false;
      num.textContent = '0';
      hint.innerHTML = `<b>${M.name}</b> · ${M.tip}<br>Haz clic en la zona para empezar`;
      hint.style.display = '';
      const rec = loadRecords()['cps_' + mode + '_' + dur];
      A.setStats([['duración', dur + ' s'], ['récord', rec != null ? fmt(rec, 2) + ' CPS' : '—', true]]);
      wrap.querySelector('[data-avg]').textContent = '0.0';
      wrap.querySelector('[data-rt]').textContent = '0.0';
      wrap.querySelector('[data-time]').textContent = '0.000/' + dur.toFixed(3);
      drawZone(); drawChart();
    }

    function sizeCanvas(c) {
      const r = c.getBoundingClientRect(), dpr = devicePixelRatio || 1;
      if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
      const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { ctx, w: r.width, h: r.height };
    }

    function drawZone() {
      const { ctx, w, h } = sizeCanvas(zc);
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255,138,42,.16)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(w / 2 + .5, 0); ctx.lineTo(w / 2 + .5, h); ctx.moveTo(0, h / 2 + .5); ctx.lineTo(w, h / 2 + .5); ctx.stroke();
      const now = performance.now();
      marks = marks.filter((m) => now - m.t < 900);
      marks.forEach((m, i) => {
        const a = 1 - (now - m.t) / 900;
        const last = i === marks.length - 1;
        ctx.beginPath(); ctx.arc(m.x, m.y, last ? 7 : 4, 0, Math.PI * 2);
        ctx.fillStyle = last ? `rgba(255,77,141,${Math.max(a, .9)})` : `rgba(255,138,42,${a * .7})`;
        ctx.fill();
      });
    }

    function drawChart() {
      const { ctx, w, h } = sizeCanvas(cc);
      ctx.clearRect(0, 0, w, h);
      const L = 42, R = 42, T = 10, B = 26;
      const pw = w - L - R, ph = h - T - B;
      const maxAvg = Math.max(7, Math.ceil(Math.max(0, ...series.map((p) => p.avg)) + 1));
      const maxRt = Math.max(10, Math.ceil(Math.max(0, ...series.map((p) => p.rt)) + 1));
      // rejilla
      ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 0; i <= 5; i++) { const x = L + (pw * i) / 5 + .5; ctx.moveTo(x, T); ctx.lineTo(x, T + ph); }
      for (let i = 0; i <= 7; i++) { const y = T + (ph * i) / 7 + .5; ctx.moveTo(L, y); ctx.lineTo(L + pw, y); }
      ctx.stroke();
      // ejes
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ff8a2a'; ctx.beginPath(); ctx.moveTo(L, T); ctx.lineTo(L, T + ph); ctx.stroke();
      ctx.strokeStyle = '#ff4d8d'; ctx.beginPath(); ctx.moveTo(L + pw, T); ctx.lineTo(L + pw, T + ph); ctx.stroke();
      ctx.strokeStyle = '#9a9ba1'; ctx.beginPath(); ctx.moveTo(L, T + ph); ctx.lineTo(L + pw, T + ph); ctx.stroke();
      ctx.font = '11px JetBrains Mono, monospace';
      ctx.textAlign = 'right'; ctx.fillStyle = '#ff8a2a';
      for (let i = 0; i <= 7; i++) ctx.fillText((maxAvg * i / 7).toFixed(1), L - 6, T + ph - (ph * i) / 7 + 4);
      ctx.textAlign = 'left'; ctx.fillStyle = '#ff4d8d';
      for (let i = 0; i <= 5; i++) ctx.fillText((maxRt * i / 5).toFixed(1), L + pw + 6, T + ph - (ph * i) / 5 + 4);
      ctx.textAlign = 'center'; ctx.fillStyle = '#9a9ba1';
      for (let i = 0; i <= 5; i++) ctx.fillText((dur * i / 5).toFixed(1) + 's', L + (pw * i) / 5, T + ph + 17);
      // líneas
      const line = (key, max, color) => {
        if (series.length < 2) return;
        ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.beginPath();
        series.forEach((p, i) => { const x = L + (p.t / dur) * pw, y = T + ph - (Math.min(p[key], max) / max) * ph; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
        ctx.stroke();
      };
      line('rt', maxRt, '#ff4d8d');
      line('avg', maxAvg, '#ff8a2a');
    }

    function sample() {
      const t = (performance.now() - t0) / 1000;
      const tt = Math.min(t, dur);
      const n = clicks.length;
      const inWin = clicks.filter((c) => c > tt * 1000 - 1000).length;
      const avg = n / Math.max(tt, 0.5);
      const rt = inWin / Math.min(1, Math.max(tt, 0.5));
      const last = series[series.length - 1];
      if (!last || tt - last.t >= 0.1 || tt >= dur) series.push({ t: tt, avg, rt });
      return { tt, avg, rt };
    }

    function loop() {
      const { tt, avg, rt } = sample();
      wrap.querySelector('[data-avg]').textContent = avg.toFixed(1);
      wrap.querySelector('[data-rt]').textContent = rt.toFixed(1);
      wrap.querySelector('[data-time]').textContent = tt.toFixed(3) + '/' + dur.toFixed(3);
      A.setStats([['clics', clicks.length], ['tiempo', fmt(dur - tt, 1) + 's'], ['promedio', avg.toFixed(2) + ' CPS', true]]);
      drawZone(); drawChart();
      if (tt >= dur) { finish(); return; }
      raf = requestAnimationFrame(loop);
    }

    function onDown(e) {
      if (e.button !== 0 || done) return;
      const now = performance.now();
      if (!running) { running = true; t0 = now; hint.style.display = 'none'; series = [{ t: 0, avg: 0, rt: 0 }]; raf = requestAnimationFrame(loop); }
      const r = zc.getBoundingClientRect();
      clicks.push(now - t0);
      marks.push({ x: e.clientX - r.left, y: e.clientY - r.top, t: now });
      num.textContent = clicks.length;
    }

    function finish() {
      running = false; done = true;
      cancelAnimationFrame(raf);
      const avg = clicks.length / dur;
      const maxRt = Math.max(0, ...series.map((p) => p.rt));
      const rec = saveRecord('cps_' + mode + '_' + dur, Math.round(avg * 100) / 100);
      drawChart();
      const box = A.showBox(`<h3>${rec.isBest ? '¡Nuevo récord!' : 'Resultado'} · ${M.name} · ${dur} s</h3>
        <div class="big">${fmt(avg, 2)} <span style="font-size:16px;color:var(--muted)">CPS</span></div>
        <div class="res-grid">
          <div><b>${clicks.length}</b><span>CLICS</span></div>
          <div><b>${fmt(maxRt, 1)}</b><span>RT MÁXIMO</span></div>
          <div><b>${fmt(rec.best, 2)}</b><span>RÉCORD</span></div>
        </div>
        <div class="row2" style="justify-content:center"><button class="btn" data-view>Ver gráfico</button><button class="btn primary" data-go>${window.icon('reset')} Otra vez</button></div>`);
      box.querySelector('[data-go]').onclick = () => { A.hideBox(); reset(); };
      box.querySelector('[data-view]').onclick = () => A.hideBox();
    }

    wrap.querySelector('.cpsx-durs').addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (b) setDur(+b.dataset.d); });
    zone.addEventListener('mousedown', onDown);
    zone.addEventListener('contextmenu', (e) => e.preventDefault());
    const onResize = () => { drawZone(); drawChart(); };
    window.addEventListener('resize', onResize);
    const origClose = A.close;
    A.close = () => { cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); origClose(); };
    A.hideBox();
    requestAnimationFrame(() => setDur(dur));
  }

  function drawGrid(ctx, w, h) {
    ctx.strokeStyle = 'rgba(255,255,255,.035)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < w; x += 40) { ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, h); }
    for (let y = 0; y < h; y += 40) { ctx.moveTo(0, y + .5); ctx.lineTo(w, y + .5); }
    ctx.stroke();
  }

  window.Activities = {
    open(kind, container, onClose) {
      if (kind === 'aimtrainer') return aimFlick(container, onClose);
      if (kind === 'aimtracking') return aimTracking(container, onClose);
      const mode = { cpstest: 'normal', jitter: 'jitter', butterfly: 'butterfly', drag: 'drag' }[kind];
      if (mode) return cpsTest(container, mode, onClose);
    },
    records: loadRecords,
    MODES_CPS,
  };
})();
