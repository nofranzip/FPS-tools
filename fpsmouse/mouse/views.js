// Pantallas "Windows" y "Ajustes" de FPSmouse, y temas de color.
(() => {
  const icon = window.icon;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Temas ----------
  const ACCENTS = [
    ['naranja', 'Naranja FPS', '#ff8a2a', '#1a0c02'], ['rojo', 'Rojo', '#ff4b4b', '#1d0303'], ['rosa', 'Rosa', '#ff4d8d', '#1d0310'],
    ['morado', 'Morado', '#8b7bff', '#0f0a26'], ['azul', 'Azul', '#3b8bff', '#020f22'], ['cian', 'Cian', '#22d3ee', '#021a1f'],
    ['verde', 'Verde', '#45d483', '#03190c'], ['amarillo', 'Amarillo', '#ffd23f', '#1d1602'], ['blanco', 'Blanco', '#ececf0', '#0b0b0d'],
  ];
  const BASES = {
    oscuro: { name: 'Oscuro', bg: '#0b0c0e', panel: '#141519', panel2: '#1a1b20', panel3: '#212228', line: '#25262c', line2: '#30323a', box: '#121316', page: '#070708' },
    oled: { name: 'Negro OLED', bg: '#000000', panel: '#0b0b0c', panel2: '#111113', panel3: '#18181b', line: '#1c1c20', line2: '#26262b', box: '#09090a', page: '#000000' },
    grafito: { name: 'Grafito', bg: '#17181c', panel: '#202127', panel2: '#272830', panel3: '#30313a', line: '#33343c', line2: '#3e4049', box: '#1c1d22', page: '#121316' },
  };
  function hexRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function loadTheme() { try { return Object.assign({ accent: 'naranja', custom: null, base: 'oscuro', motion: true, compact: false }, JSON.parse(localStorage.getItem('fpsmouse.theme')) || {}); } catch { return { accent: 'naranja', custom: null, base: 'oscuro', motion: true, compact: false }; } }
  function saveTheme(t) { try { localStorage.setItem('fpsmouse.theme', JSON.stringify(t)); } catch {} }
  function applyTheme(t) {
    const r = document.documentElement.style;
    const a = t.custom || (ACCENTS.find((x) => x[0] === t.accent) || ACCENTS[0])[2];
    const on = t.custom ? (luma(a) > 140 ? '#111111' : '#ffffff') : (ACCENTS.find((x) => x[0] === t.accent) || ACCENTS[0])[3];
    const [R, G, B] = hexRgb(a);
    r.setProperty('--accent', a); r.setProperty('--accent-rgb', `${R} ${G} ${B}`);
    r.setProperty('--accent-soft', `rgb(${R} ${G} ${B} / .13)`); r.setProperty('--accent-line', `rgb(${R} ${G} ${B} / .45)`);
    r.setProperty('--on-accent', on);
    const b = BASES[t.base] || BASES.oscuro;
    r.setProperty('--bg', b.bg); r.setProperty('--panel', b.panel); r.setProperty('--panel-2', b.panel2); r.setProperty('--panel-3', b.panel3);
    r.setProperty('--line', b.line); r.setProperty('--line-2', b.line2); r.setProperty('--box', b.box); r.setProperty('--page', b.page);
    document.documentElement.classList.toggle('no-motion', !t.motion);
    document.documentElement.classList.toggle('compact', !!t.compact);
  }
  function luma(h) { const [r, g, b] = hexRgb(h); return 0.299 * r + 0.587 * g + 0.114 * b; }
  applyTheme(loadTheme());

  // ---------- Windows ----------
  const MULT = [0, 1 / 32, 1 / 16, 1 / 8, 2 / 8, 3 / 8, 4 / 8, 5 / 8, 6 / 8, 7 / 8, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5];
  async function mountWindows(root) {
    root.innerHTML = `<div class="vw-head"><h1>Ajustes de Windows</h1><p>Sensibilidad del sistema. Funciona con cualquier mouse, aunque FPSmouse no lo detecte.</p></div><div class="mz-grid" data-w><div class="mz-empty">Leyendo ajustes…</div></div>`;
    const grid = root.querySelector('[data-w]');
    let s;
    try { s = await window.cheats.winGet(); } catch (e) { grid.innerHTML = `<div class="mz-empty">${icon('alert')} No se pudieron leer los ajustes de Windows (${esc(e.message || e)}).</div>`; return; }
    const draw = () => {
      grid.innerHTML = `
        <section class="mz-card wide"><header>${icon('gauge')}<div><h3>Velocidad del puntero</h3><p>10 = 1:1, lo recomendado para jugar.</p></div></header>
          <div class="mz-dpi-big"><b data-o="speed">${s.speed}</b><span>de 20 · ${MULT[s.speed].toFixed(2)}x</span></div>
          <div class="mz-row"><input type="range" min="1" max="20" step="1" value="${s.speed}" data-k="speed" style="--p:${((s.speed - 1) / 19) * 100}%"></div>
          <div class="mz-row">${[6, 8, 10, 12, 14].map((v) => `<button class="btn sm ${v === s.speed ? 'primary' : ''}" data-set="speed" data-v="${v}">${v}</button>`).join('')}</div></section>
        <section class="mz-card"><header>${icon('aim')}<div><h3>Precisión del puntero</h3><p>Es la aceleración de Windows.</p></div></header>
          <div class="mz-seg"><button class="${!s.precision ? 'on' : ''}" data-set="precision" data-v="0"><b>Apagada</b><span>para jugar</span></button><button class="${s.precision ? 'on' : ''}" data-set="precision" data-v="1"><b>Encendida</b><span>uso normal</span></button></div></section>
        <section class="mz-card"><header>${icon('click')}<div><h3>Velocidad de doble clic</h3><p>Menos ms = hay que hacer doble clic más rápido.</p></div></header>
          <div class="mz-dpi-big"><b data-o="doubleClick">${s.doubleClick}</b><span>ms</span></div>
          <div class="mz-row"><input type="range" min="200" max="900" step="10" value="${s.doubleClick}" data-k="doubleClick" style="--p:${((s.doubleClick - 200) / 700) * 100}%"></div>
          <div class="mz-test" data-dbl>Haz doble clic aquí para probar</div></section>
        <section class="mz-card"><header>${icon('down')}<div><h3>Rueda del mouse</h3><p>Líneas que baja cada giro.</p></div></header>
          <div class="mz-seg wrap">${[1, 2, 3, 4, 5, 6, 8, 10].map((v) => `<button class="${v === s.scroll ? 'on' : ''}" data-set="scroll" data-v="${v}"><b>${v}</b><span>líneas</span></button>`).join('')}</div></section>
        <section class="mz-card"><header>${icon('mouse')}<div><h3>Botón principal</h3><p>Para zurdos: intercambia izquierdo y derecho.</p></div></header>
          <div class="mz-seg"><button class="${!s.swap ? 'on' : ''}" data-set="swap" data-v="0"><b>Izquierdo</b></button><button class="${s.swap ? 'on' : ''}" data-set="swap" data-v="1"><b>Derecho</b></button></div></section>
        <section class="mz-card"><header>${icon('reset')}<div><h3>Valores de Windows</h3><p>Vuelve a la configuración de fábrica.</p></div></header>
          <button class="btn" data-defaults>${icon('reset')} Restaurar predeterminados</button></section>`;
    };
    draw();
    let timer = 0;
    const apply = async (patch, redraw) => {
      Object.assign(s, patch);
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try { s = await window.cheats.winSet(s); if (redraw) draw(); window.fpsToast && window.fpsToast('Aplicado en Windows'); }
        catch (e) { window.fpsToast && window.fpsToast('No se pudo aplicar: ' + (e.message || e), 'alert'); }
      }, 250);
      if (redraw) draw();
    };
    grid.addEventListener('input', (e) => {
      const k = e.target.dataset.k; if (!k) return;
      const v = +e.target.value;
      e.target.style.setProperty('--p', ((v - e.target.min) / (e.target.max - e.target.min)) * 100 + '%');
      const o = grid.querySelector(`[data-o="${k}"]`); if (o) o.textContent = v;
      apply({ [k]: v }, false);
    });
    grid.addEventListener('click', (e) => {
      const b = e.target.closest('[data-set]');
      if (b) { const k = b.dataset.set, v = +b.dataset.v; apply({ [k]: k === 'precision' || k === 'swap' ? !!v : v }, true); }
      if (e.target.closest('[data-defaults]')) apply({ speed: 10, precision: true, doubleClick: 500, scroll: 3, swap: false }, true);
    });
    grid.addEventListener('dblclick', (e) => { const t = e.target.closest('[data-dbl]'); if (t) { t.textContent = '¡Doble clic detectado!'; t.classList.add('ok'); setTimeout(() => { t.textContent = 'Haz doble clic aquí para probar'; t.classList.remove('ok'); }, 1200); } });
  }

  // ---------- Ajustes ----------
  async function mountSettings(root) {
    let app = { autoStart: false, closeToTray: true };
    try { app = await window.cheats.appSettings(); } catch {}
    const t = loadTheme();
    const draw = () => {
      root.innerHTML = `<div class="vw-head"><h1>Ajustes</h1><p>Apariencia y comportamiento de FPSmouse.</p></div>
      <div class="mz-grid">
        <section class="mz-card wide"><header>${icon('star')}<div><h3>Color de la interfaz</h3><p>Se aplica a todo el programa.</p></div></header>
          <div class="st-colors">${ACCENTS.map(([id, name, hex]) => `<button class="st-color ${!t.custom && t.accent === id ? 'on' : ''}" data-accent="${id}"><i style="background:${hex}"></i><span>${name}</span></button>`).join('')}
            <label class="st-color ${t.custom ? 'on' : ''}"><input type="color" data-custom value="${esc(t.custom || '#ff8a2a')}"><span>Personalizado</span></label></div></section>
        <section class="mz-card"><header>${icon('monitor')}<div><h3>Fondo</h3><p>Tono de los paneles.</p></div></header>
          <div class="mz-seg">${Object.entries(BASES).map(([id, b]) => `<button class="${t.base === id ? 'on' : ''}" data-base="${id}"><i class="st-bg" style="background:${b.panel};border-color:${b.line2}"></i><b>${b.name}</b></button>`).join('')}</div></section>
        <section class="mz-card"><header>${icon('layers')}<div><h3>Interfaz</h3><p>Animaciones y tamaño.</p></div></header>
          <div class="st-sw"><span>Animaciones</span><label class="sw"><input type="checkbox" data-motion ${t.motion ? 'checked' : ''}><span></span></label></div>
          <div class="st-sw"><span>Modo compacto</span><label class="sw"><input type="checkbox" data-compact ${t.compact ? 'checked' : ''}><span></span></label></div></section>
        <section class="mz-card"><header>${icon('power')}<div><h3>Inicio y bandeja</h3><p>Cómo se comporta FPSmouse en Windows.</p></div></header>
          <div class="st-sw"><span>Iniciar FPSmouse con Windows</span><label class="sw"><input type="checkbox" data-autostart ${app.autoStart ? 'checked' : ''}><span></span></label></div>
          <div class="st-sw"><span>Al cerrar, seguir en la bandeja (junto al reloj)</span><label class="sw"><input type="checkbox" data-tray ${app.closeToTray ? 'checked' : ''}><span></span></label></div></section>
        <section class="mz-card"><header>${icon('rapid')}<div><h3>Rendimiento</h3><p>Para que FPSmouse no le quite recursos a tus juegos.</p></div></header>
          <div class="hint">• Al cerrar la ventana, FPSmouse la quita de la memoria y sigue en la bandeja solo con lo necesario.<br>• Corre con prioridad baja para no quitarle CPU a los juegos.<br>• No revisa los movimientos del mouse, solo los clics.</div>
          </section>
        <section class="mz-card"><header>${icon('info')}<div><h3>Acerca de</h3><p>FPSmouse 1.3.0 · FPS tools</p></div></header>
          <div class="hint">Los drivers de cada marca de mouse vienen del proyecto libre OpenMouse (licencia AGPL-3.0). La interfaz y CHEATS son de FPSmouse.</div>
          <div class="mz-row"><button class="btn sm" data-link="https://github.com/nofranzip/FPS-tools">${icon('link')} FPS tools en GitHub</button><button class="btn sm" data-link="https://github.com/OpenMouse-Project/openmouse">${icon('link')} Código de los drivers</button></div></section>
      </div>`;
    };
    draw();
    const set = (patch) => { Object.assign(t, patch); saveTheme(t); applyTheme(t); draw(); window.dispatchEvent(new Event('fps-theme')); };
    root.onclick = (e) => {
      const a = e.target.closest('[data-accent]'); if (a) set({ accent: a.dataset.accent, custom: null });
      const b = e.target.closest('[data-base]'); if (b) set({ base: b.dataset.base });
      const l = e.target.closest('[data-link]'); if (l) window.cheats.openExternal(l.dataset.link);
      if (e.target.closest('[data-restart]')) window.cheats.restartApp();
    };
    root.oninput = (e) => { if (e.target.matches('[data-custom]')) { t.custom = e.target.value; saveTheme(t); applyTheme(t); } };
    root.onchange = async (e) => {
      if (e.target.matches('[data-custom]')) set({ custom: e.target.value });
      if (e.target.matches('[data-motion]')) set({ motion: e.target.checked });
      if (e.target.matches('[data-compact]')) set({ compact: e.target.checked });
      if (e.target.matches('[data-autostart]')) app = await window.cheats.appSettings({ autoStart: e.target.checked });
      if (e.target.matches('[data-tray]')) app = await window.cheats.appSettings({ closeToTray: e.target.checked });
    };
  }

  window.AppViews = { mountWindows, mountSettings, applyTheme, loadTheme };
})();
