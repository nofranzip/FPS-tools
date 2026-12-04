// Pantalla "Mi mouse" de FPSmouse: DPI, sensibilidad de clic, polling, botones e iluminación.
(() => {
  const icon = window.icon;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n).toLocaleString('es-CL');
  let core = null, root = null, unsub = null, editingStage = null, lastKey = '';
  let U = null, winMice = null, poll = { hz: 0, max: 0, samples: [] };
  const api = window.cheats;
  const UACTIONS = [
    ['default', 'Normal (lo que hace siempre)'], ['disabled', 'Desactivado'],
    ['dpi-next', 'Cambiar DPI (siguiente nivel)'], ['dpi-up', 'Subir DPI'], ['dpi-down', 'Bajar DPI'],
    ['left', 'Clic izquierdo'], ['right', 'Clic derecho'], ['middle', 'Clic central'], ['double', 'Doble clic'],
    ['key', 'Una tecla…'], ['copy', 'Copiar (Ctrl+C)'], ['paste', 'Pegar (Ctrl+V)'], ['undo', 'Deshacer (Ctrl+Z)'],
    ['back', 'Atrás (navegador)'], ['forward', 'Adelante (navegador)'], ['alt-tab', 'Cambiar ventana (Alt+Tab)'], ['screenshot', 'Captura de pantalla'],
    ['vol-up', 'Subir volumen'], ['vol-down', 'Bajar volumen'], ['mute', 'Silenciar'], ['play', 'Reproducir / pausa'], ['next-track', 'Siguiente canción'], ['prev-track', 'Canción anterior'],
  ];
  const UBTN = [['X2', 'Lateral adelante'], ['X1', 'Lateral atrás'], ['M', 'Clic central (rueda)']];

  const LOD = { Low: 'Baja', Medium: 'Media', High: 'Alta' };
  const LIGHT = { Off: 'Apagado', Static: 'Fijo', Cycling: 'Ciclo', Wave: 'Ola', Spectrum: 'Espectro', Reactive: 'Reactivo', 'Breathing random': 'Respiración aleatoria', 'Breathing single': 'Respiración', 'Breathing dual': 'Respiración dual', Neon: 'Neón', 'Cycling Flash': 'Destellos', 'YOYO Ball': 'Yo-yo', 'Single Flash': 'Destello', 'Breathing Loop': 'Respiración en bucle', 'Static DPI': 'Color por DPI', 'Breathing DPI': 'Respiración por DPI', 'Single color flow': 'Flujo de color' };
  const BTN_ES = { Left: 'Clic izquierdo', Right: 'Clic derecho', Middle: 'Clic central', Back: 'Atrás', Forward: 'Adelante', 'DPI Up': 'Subir DPI', 'DPI Down': 'Bajar DPI', 'DPI Cycle': 'Cambiar DPI', 'Scroll Up': 'Rueda arriba', 'Scroll Down': 'Rueda abajo', Disabled: 'Desactivado', Disable: 'Desactivado', 'Left Click': 'Clic izquierdo', 'Right Click': 'Clic derecho', 'Middle Click': 'Clic central', 'Left Button': 'Clic izquierdo', 'Right Button': 'Clic derecho', 'Middle Button': 'Clic central', 'Back Button': 'Atrás', 'Forward Button': 'Adelante', 'Fire Key': 'Disparo rápido', 'Polling Rate Cycle': 'Cambiar polling', Macro: 'Macro' };
  const tr = (s) => BTN_ES[s] || s;
  const PRESETS = [400, 800, 1200, 1600, 3200];

  function snap() { return core.getSnapshot(); }

  function mount(el) {
    root = el;
    core = window.FPSMouseCore;
    if (!core) { root.innerHTML = '<div class="mz-empty">No se pudo cargar el motor del mouse.</div>'; return; }
    core.start();
    if (!unsub) unsub = core.subscribe(() => { if (root && root.isConnected) render(); });
    if (api && api.universalGet) {
      api.universalGet().then((u) => { U = u; if (root.isConnected) render(); });
      if (!mount.bound) { api.onUniversal((u) => { U = u; if (root && root.isConnected) render(); }); mount.bound = true; }
      api.mouseDevices().then((l) => { winMice = l; if (root.isConnected) render(); });
    }
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    render();
  }

  function stageLimits(s, st) {
    const ed = st.ui && st.ui.dpiStageEditor;
    const opts = s.dpiOptions || [];
    return {
      min: ed ? ed.minDpi : (opts.length ? Math.min(...opts) : 100),
      max: ed ? ed.maxDpi : (opts.length ? Math.max(...opts) : 26000),
      step: ed ? ed.stepDpi : 50,
      values: ed && ed.dpiValues ? ed.dpiValues : null,
      maxStages: ed ? ed.maxStages : (st.dpiStages ? st.dpiStages.length : 1),
      countEditable: ed ? ed.countEditable !== false : false,
    };
  }

  function card(id, ic, title, sub, body, extra) {
    return `<section class="mz-card ${extra || ''}" data-card="${id}"><header>${icon(ic)}<div><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div></header>${body}</section>`;
  }

  function render() {
    const s = snap();
    const st = s.status;
    // Mantener el foco del usuario mientras escribe un DPI
    const active = document.activeElement;
    if (active && root.contains(active) && active.matches('input[type=number]')) { renderPending(s); return; }

    if (!s.hasActiveDevice || !st) {
      root.innerHTML = `
        <div class="mz-top">
          <div class="mz-dev"><div class="mz-art">${mouseArt()}</div>
            <div><h2>Tu mouse</h2><div class="mz-chips">${micesChips()}</div>
            <div class="hint">FPSmouse funciona con cualquier mouse, incluso sin marca ni drivers. Las opciones de abajo ya sirven para el tuyo.</div></div></div>
          <div class="mz-devacts mz-brand"><span class="hint">¿Es Logitech, Razer, SteelSeries u otra marca gamer?</span>
            <button class="btn primary" data-act="connect" ${s.connectDisabled ? 'disabled' : ''}>${icon('mouse')} ${s.connectDisabled ? 'Buscando…' : 'Configurar su hardware'}</button>
            ${s.devices && s.devices.length ? s.devices.map((d) => `<button class="btn sm" data-dev="${d.index}">${esc(d.name)}</button>`).join('') : ''}</div>
        </div>
        <div class="mz-grid">${universalHtml(false)}</div>`;
      afterRender();
      return;
    }

    const caps = s.capabilities || {};
    const L = stageLimits(s, st);
    const stages = st.dpiStages && st.dpiStages.length ? st.dpiStages : null;
    const activeStage = st.activeDpiStage != null ? st.activeDpiStage : (stages ? stages.indexOf(st.dpi) : -1);
    const battery = st.batteryPercent != null ? `<span class="mz-chip">${icon('bolt')} ${st.batteryPercent}%${st.batteryState === 'Charging' ? ' · cargando' : ''}</span>` : '';
    const conn = st.connectionType ? `<span class="mz-chip">${st.connectionType === 'Wireless' ? 'Inalámbrico' : 'Con cable'}</span>` : '';
    const key = s.activeDeviceKey || '';
    if (key !== lastKey) { editingStage = null; lastKey = key; }

    // ----- DPI -----
    let dpiBody;
    if (stages && caps.dpiStagesWritable !== false) {
      const sel = editingStage != null && editingStage < stages.length ? editingStage : Math.max(0, activeStage);
      editingStage = sel;
      const v = stages[sel];
      dpiBody = `
        <div class="mz-dpi-big"><b>${fmt(st.dpi)}</b><span>DPI actual</span></div>
        <div class="mz-stages">${stages.map((d, i) => `<button class="mz-stage ${i === sel ? 'sel' : ''} ${i === activeStage ? 'act' : ''}" data-stage="${i}" ${st.dpiStageColors && st.dpiStageColors[i] ? `style="--sc:${esc(st.dpiStageColors[i])}"` : ''}>
            <small>Nivel ${i + 1}${i === activeStage ? ' · en uso' : ''}</small><b>${fmt(d)}</b></button>`).join('')}
          ${L.countEditable ? `<div class="mz-stage-count"><button class="btn sm" data-act="stage-minus" ${stages.length <= 1 ? 'disabled' : ''}>−</button><span>${stages.length} niveles</span><button class="btn sm" data-act="stage-plus" ${stages.length >= L.maxStages ? 'disabled' : ''}>+</button></div>` : ''}
        </div>
        <div class="mz-edit">
          <label>DPI del nivel ${sel + 1}</label>
          <div class="mz-row"><input type="range" data-dpi-range min="${L.min}" max="${Math.min(L.max, 6400)}" step="${L.step}" value="${Math.min(v, 6400)}" style="--p:${((Math.min(v, 6400) - L.min) / (Math.min(L.max, 6400) - L.min)) * 100}%">
          <input class="inp" type="number" data-dpi-num min="${L.min}" max="${L.max}" step="${L.step}" value="${v}"></div>
          <div class="mz-row">${PRESETS.filter((p) => p >= L.min && p <= L.max).map((p) => `<button class="btn sm ${p === v ? 'primary' : ''}" data-preset="${p}">${fmt(p)}</button>`).join('')}
          ${caps.activeDpiStageWritable !== false && sel !== activeStage ? `<button class="btn sm" data-act="use-stage">${icon('check')} Usar este nivel ahora</button>` : ''}</div>
          <div class="hint">El botón de DPI del mouse cambia entre estos niveles.</div>
        </div>`;
    } else {
      const opts = s.dpiOptions && s.dpiOptions.length ? s.dpiOptions : null;
      dpiBody = `<div class="mz-dpi-big"><b>${fmt(st.dpi)}</b><span>DPI actual</span></div>
        <div class="mz-edit"><label>Cambiar DPI</label>
          <div class="mz-row"><input type="range" data-single-range min="${L.min}" max="${Math.min(L.max, 6400)}" step="${L.step}" value="${Math.min(st.dpi, 6400)}" style="--p:${((Math.min(st.dpi, 6400) - L.min) / (Math.min(L.max, 6400) - L.min)) * 100}%">
          <input class="inp" type="number" data-single-num min="${L.min}" max="${L.max}" value="${st.dpi}"></div>
          <div class="mz-row">${(opts ? PRESETS.filter((p) => opts.includes(p)) : PRESETS).map((p) => `<button class="btn sm ${p === st.dpi ? 'primary' : ''}" data-single="${p}">${fmt(p)}</button>`).join('')}</div>
        </div>`;
    }

    // ----- Polling -----
    const rates = st.supportedPollingRates && st.supportedPollingRates.length ? st.supportedPollingRates : [125, 250, 500, 1000];
    const ro = st.ui && st.ui.pollingReadOnly;
    const pollBody = `<div class="mz-seg">${rates.map((r) => `<button class="${r === st.pollingRateHz ? 'on' : ''}" data-rate="${r}" ${ro ? 'disabled' : ''}><b>${r >= 1000 ? r / 1000 + 'K' : r}</b><span>Hz</span></button>`).join('')}</div>
      <div class="hint">${ro ? 'Este mouse muestra su polling pero no permite cambiarlo desde aquí.' : 'Más Hz = el mouse avisa más veces por segundo (menos retraso). 1000 Hz es lo normal para jugar.'}</div>`;

    // ----- Sensibilidad de clic (debounce) -----
    let debBody = '';
    const debOpts = caps.debounceOptions && caps.debounceOptions.length ? caps.debounceOptions : (caps.debounceMaxMs ? Array.from({ length: Math.min(caps.debounceMaxMs, 20) + 1 }, (_, i) => i) : null);
    if (debOpts && st.debounceMs != null) {
      debBody = `<div class="mz-seg wrap">${debOpts.map((d) => `<button class="${d === st.debounceMs ? 'on' : ''}" data-deb="${d}"><b>${d}</b><span>ms</span></button>`).join('')}</div>
        <div class="hint">Menos ms = el clic responde más rápido. Si notas doble clic sin querer, sube este valor.</div>`;
    }

    // ----- Lift-off -----
    let lodBody = '';
    if (st.liftOffDistance) {
      const lods = st.supportedLiftOffDistances && st.supportedLiftOffDistances.length ? st.supportedLiftOffDistances : ['Low', 'Medium', 'High'];
      lodBody = `<div class="mz-seg">${lods.filter((l) => !(st.ui && st.ui.hideLodLow && l === 'Low')).map((l) => `<button class="${l === st.liftOffDistance ? 'on' : ''}" data-lod="${l}"><b>${LOD[l] || l}</b></button>`).join('')}</div>
        <div class="hint">A qué altura deja de leer el sensor cuando levantas el mouse. Baja = mejor para jugar.</div>`;
    }

    // ----- Botones -----
    let btnBody = '';
    if (st.buttonMappings && st.buttonOptions && st.buttonOptions.length) {
      const fixed = new Set(st.fixedButtons || []);
      btnBody = `<div class="mz-btns">${Object.entries(st.buttonMappings).map(([b, a]) => `<div class="mz-btn-row"><span class="mz-bname">${icon('mouse')} ${esc(tr(b))}</span>
        ${fixed.has(b) ? `<span class="hint">${esc(tr(a))} (fijo)</span>` : `<select class="inp" data-btn="${esc(b)}">${st.buttonOptions.map((o) => `<option value="${esc(o)}" ${o === a ? 'selected' : ''}>${esc(tr(o))}</option>`).join('')}</select>`}</div>`).join('')}</div>`;
    } else if (s.buttons && s.buttons.length) {
      const list = s.buttons.filter((b) => b.reprogrammable && !b.virtual);
      const nameOf = (id) => { const c = s.buttons.find((x) => x.controlId === id); return c ? c.name : 'Control ' + id; };
      const sm = s.stagedButtonMappings;
      const stagedOf = (id) => (sm instanceof Map ? sm.get(id) : sm ? sm[id] : undefined);
      btnBody = list.length ? `<div class="mz-btns">${list.map((b) => {
        const cur = stagedOf(b.controlId) != null ? stagedOf(b.controlId) : b.mappedTo;
        const targets = [b.controlId, ...b.remappableTo.filter((x) => x !== b.controlId)];
        return `<div class="mz-btn-row"><span class="mz-bname">${icon('mouse')} ${esc(tr(b.name))}</span><select class="inp" data-lgbtn="${b.controlId}">${targets.map((t) => `<option value="${t}" ${t === cur ? 'selected' : ''}>${esc(tr(nameOf(t)))}${t === b.controlId ? ' (normal)' : ''}</option>`).join('')}</select></div>`;
      }).join('')}</div>` : '';
    }
    if (!btnBody) btnBody = `<div class="hint">Este mouse no permite reasignar botones desde FPSmouse. Puedes asignar macros a los botones central y laterales en <b>CHEATS → Macros</b>.</div>`;

    // ----- Iluminación -----
    let lightBody = '';
    const lt = st.lighting;
    if (lt && lt.modes && lt.modes.length) {
      lightBody = `<div class="mz-seg wrap">${lt.modes.map((m) => `<button class="${m === lt.mode ? 'on' : ''}" data-light="${esc(m)}"><b>${esc(LIGHT[m] || m)}</b></button>`).join('')}</div>
        ${lt.mode && lt.colorModes.includes(lt.mode) ? `<div class="mz-row"><label>Color</label><input type="color" data-lcolor value="${esc(lt.color || '#ff8a2a')}">${['#ff8a2a', '#ff3b3b', '#3dff8a', '#00e5ff', '#7b61ff', '#ffffff'].map((c) => `<button class="mz-sw" data-lsw="${c}" style="background:${c}"></button>`).join('')}</div>` : ''}`;
    }

    root.innerHTML = `
      <div class="mz-top">
        <div class="mz-dev">
          <div class="mz-art">${s.deviceArtwork ? `<img src="${esc(s.deviceArtwork)}" alt="" data-art>` : mouseArt()}</div>
          <div><h2>${esc(st.name)}</h2><div class="mz-chips"><span class="mz-chip ok"><span class="dot ok"></span>Conectado</span>${conn}${battery}<span class="mz-chip">${esc(st.brand)}</span></div>
          </div>
        </div>
        <div class="mz-devacts">
          ${s.devices && s.devices.length > 1 ? `<select class="inp" data-devsel>${s.devices.map((d) => `<option value="${d.index}" ${d.selected ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>` : ''}
          <button class="btn" data-act="connect">${icon('plus')} Otro mouse</button>
        </div>
      </div>
      <div class="mz-grid">
        ${card('dpi', 'gauge', 'DPI · sensibilidad del sensor', 'Cuánto se mueve el cursor por cada centímetro que mueves el mouse.', dpiBody, 'wide')}
        ${card('poll', 'rapid', 'Polling rate', 'Velocidad a la que el mouse se comunica con el PC.', pollBody)}
        ${debBody ? card('deb', 'click', 'Sensibilidad de clic', 'Tiempo de rebote del clic (debounce).', debBody) : ''}
        ${lodBody ? card('lod', 'drag', 'Altura de levantado (LOD)', '', lodBody) : ''}
        ${card('btn', 'mouse', 'Botones del mouse', 'Elige qué hace cada botón. Se guarda en el mouse.', btnBody, 'wide')}
        ${lightBody ? card('light', 'star', 'Iluminación', '', lightBody) : ''}
      </div>
      <div class="vw-head" style="margin-top:8px"><h1 style="font-size:18px">${icon('mouse')} Funciones para cualquier mouse</h1><p>Funcionan por software, con FPSmouse abierto.</p></div>
      <div class="mz-grid">${universalHtml(true)}</div>
      <div class="mz-pending" data-pending></div>`;
    afterRender();
    const img = root.querySelector('img[data-art]');
    if (img) img.addEventListener('error', () => { img.outerHTML = mouseArt(); }, { once: true });
    renderPending(s);
  }

  function micesChips() {
    if (winMice == null) return '<span class="mz-chip">Buscando mouse en Windows…</span>';
    if (!winMice.length) return '<span class="mz-chip">Mouse detectado por Windows</span>';
    return winMice.map((m) => `<span class="mz-chip ${m.ok ? 'ok' : ''}"><span class="dot ${m.ok ? 'ok' : ''}"></span>${esc(m.name)}${m.bus ? ' · ' + esc(m.bus) : ''}${m.buttons ? ' · ' + m.buttons + ' botones' : ''}</span>`).join('');
  }

  function universalHtml(hasHw) {
    if (!U) return '<div class="mz-empty">Cargando…</div>';
    const S2 = U.settings, rt = U.runtime || {}, iss = U.issues || {};
    if (iss.engine) return `<div class="mz-empty">${icon('alert')} ${esc(iss.engine.msg)}</div>`;
    const d = S2.dpi;
    const dpiBody = `
      <div class="st-sw"><span><b>DPI virtual</b> · niveles de DPI para cualquier mouse</span><label class="sw"><input type="checkbox" data-u="dpi-on" ${d.enabled ? 'checked' : ''}><span></span></label></div>
      <div class="mz-edit" ${d.enabled ? '' : 'style="opacity:.55"'}>
        <label>¿Cuántos DPI tiene tu mouse de verdad?</label>
        <div class="mz-row"><input class="inp" type="number" data-u="real" min="50" max="30000" value="${d.realDpi}">${[800, 1000, 1200, 1600, 2400, 3200].map((v) => `<button class="btn sm ${v === d.realDpi ? 'primary' : ''}" data-u-real="${v}">${fmt(v)}</button>`).join('')}</div>
        <div class="hint">Viene en la caja o en la página del mouse. Si no lo sabes, deja 1.000 y ajusta los niveles a tu gusto.</div>
      </div>
      <div class="mz-stages">${d.stages.map((v, i) => `<div class="mz-stage ${i === rt.dpiIndex && d.enabled ? 'sel act' : ''}" data-u-stage="${i}">
          <small>Nivel ${i + 1}${i === rt.dpiIndex && d.enabled ? ' · en uso' : ''}</small>
          <input class="inp mz-stage-in" type="number" data-u-stagev="${i}" min="50" max="30000" step="50" value="${v}">
          <small>≈ ${fmt(U.effective[i].effective)} DPI</small></div>`).join('')}
        <div class="mz-stage-count"><button class="btn sm" data-u="stage-minus" ${d.stages.length <= 1 ? 'disabled' : ''}>−</button><span>${d.stages.length} niveles</span><button class="btn sm" data-u="stage-plus" ${d.stages.length >= 5 ? 'disabled' : ''}>+</button></div></div>
      <div class="hint">Clic en un nivel para usarlo. Para cambiar de nivel con el mouse, asigna <b>Cambiar DPI</b> a un botón lateral (abajo). ${hasHw ? '' : 'Si tu mouse tiene botón de DPI físico, ese cambia el DPI real.'}</div>
      <div class="mz-note">${icon('info')}<span>Funciona con FPSmouse abierto. Cambia la velocidad del cursor de Windows, por eso afecta al escritorio y a juegos que usan el cursor (Minecraft, Roblox, juegos de estrategia…). En shooters con "raw input" (CS2, Valorant, Fortnite) usa la sensibilidad del juego.</span></div>`;

    const db = S2.debounce;
    const debBody = `
      <div class="st-sw"><span><b>Arreglar doble clic fantasma</b></span><label class="sw"><input type="checkbox" data-u="deb-on" ${db.enabled ? 'checked' : ''}><span></span></label></div>
      <div class="mz-seg wrap">${[10, 15, 20, 30, 50, 80].map((v) => `<button class="${v === db.ms ? 'on' : ''}" data-u-deb="${v}"><b>${v}</b><span>ms</span></button>`).join('')}</div>
      <div class="mz-seg"><button class="${db.leftOnly ? 'on' : ''}" data-u-left="1"><b>Solo izquierdo</b></button><button class="${!db.leftOnly ? 'on' : ''}" data-u-left="0"><b>Izquierdo y derecho</b></button></div>
      <div class="hint">Si tu mouse hace doble clic cuando haces uno solo (switch gastado), actívalo. Más ms = filtra más, pero no podrás clicar tan rápido. Rebotes bloqueados: <b>${fmt(rt.bounces || 0)}</b></div>`;

    const btnBody = `<div class="mz-btns">${UBTN.map(([b, n]) => {
      const a = S2.buttons[b]; const is = iss['u:' + b];
      return `<div class="mz-btn-row ${is ? 'bad' : ''}"><span class="mz-bname">${icon('mouse')} ${n}</span>
        <div class="mz-row"><select class="inp" data-u-btn="${b}">${UACTIONS.map(([v, l]) => `<option value="${v}" ${v === a.action ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${a.action === 'key' ? `<button class="hk" data-u-key="${b}">${esc(a.label)}</button>` : ''}</div>
        ${is ? `<div class="hint" style="color:var(--bad);width:100%">${esc(is.msg)}</div>` : ''}</div>`;
    }).join('')}</div>
      <div class="hint">El clic izquierdo y el derecho no se reasignan, para que nunca pierdas el control. ${U.engine && U.engine.buttons && U.engine.buttons < 5 ? `<b>Windows dice que tu mouse tiene ${U.engine.buttons} botones:</b> puede que no tenga laterales.` : ''}</div>`;

    const pollBody = `
      <div class="mz-poll" data-poll><b data-poll-hz>${poll.hz ? fmt(poll.hz) : '—'}</b><span>Hz · mueve el mouse rápido en círculos aquí dentro</span></div>
      <div class="kv"><span>MÁXIMO MEDIDO</span><b data-poll-max>${poll.max ? fmt(poll.max) + ' Hz' : '—'}</b></div>
      <div class="hint" data-poll-txt>${pollText(poll.max)}</div>`;

    return card('udpi', 'gauge', 'DPI', 'Niveles de sensibilidad para cualquier mouse.', dpiBody, 'wide')
      + card('ubtn', 'mouse', 'Botones', 'Reasigna los botones laterales y la rueda, sin drivers.', btnBody, 'wide')
      + card('udeb', 'click', 'Sensibilidad de clic', 'Filtro de rebote por software.', debBody)
      + card('upoll', 'rapid', 'Polling rate', 'Mide a cuántos Hz trabaja tu mouse de verdad.', pollBody);
  }

  function pollText(hz) {
    if (!hz) return 'Un mouse común trabaja a 125 Hz; uno gamer, a 1.000 Hz o más. Los mouse sin marca no permiten cambiarlo.';
    if (hz < 180) return 'Tu mouse trabaja a ~125 Hz (normal en mouse de oficina).';
    if (hz < 380) return 'Tu mouse trabaja a ~250 Hz.';
    if (hz < 750) return 'Tu mouse trabaja a ~500 Hz.';
    if (hz < 1600) return 'Tu mouse trabaja a ~1.000 Hz (nivel gamer).';
    return 'Tu mouse trabaja a más de 1.000 Hz.';
  }

  function afterRender() {
    const z = root.querySelector('[data-poll]');
    if (!z) return;
    const ev = 'onpointerrawupdate' in window ? 'pointerrawupdate' : 'pointermove';
    z.addEventListener(ev, (e) => {
      const n = e.getCoalescedEvents ? Math.max(1, e.getCoalescedEvents().length) : 1;
      const now = performance.now();
      for (let i = 0; i < n; i++) poll.samples.push(now);
      while (poll.samples.length && poll.samples[0] < now - 500) poll.samples.shift();
      if (poll.samples.length > 20) {
        poll.hz = Math.round(poll.samples.length * 2);
        if (poll.hz > poll.max) poll.max = poll.hz;
        const a = z.querySelector('[data-poll-hz]'); if (a) a.textContent = fmt(poll.hz);
        const b = root.querySelector('[data-poll-max]'); if (b) b.textContent = fmt(poll.max) + ' Hz';
        const c = root.querySelector('[data-poll-txt]'); if (c) c.textContent = pollText(poll.max);
      }
    });
  }

  let uTimer = 0;
  function uset(patch, wait) {
    clearTimeout(uTimer);
    const run = () => api.universalSet(patch).then((u) => { U = u; render(); });
    if (wait) uTimer = setTimeout(run, 350); else run();
  }

  function renderPending(s) {
    const box = root.querySelector('[data-pending]'); if (!box) return;
    const p = s.pending || { count: 0 };
    if (!p.count) { box.classList.remove('show'); box.innerHTML = ''; return; }
    box.classList.add('show');
    box.innerHTML = `${icon('info')}<span><b>${p.count} ${p.count === 1 ? 'cambio sin guardar' : 'cambios sin guardar'}</b> ${esc((p.labels || []).slice(0, 3).join(' · '))}</span>
      <button class="btn ghost" data-act="discard" ${p.busy ? 'disabled' : ''}>Descartar</button>
      <button class="btn primary" data-act="save" ${p.busy ? 'disabled' : ''}>${p.busy ? 'Guardando…' : icon('check') + ' Guardar en el mouse'}</button>`;
  }

  function mouseArt() {
    return `<svg viewBox="0 0 200 300" class="mz-mouse"><path d="M100 18c-48 0-70 40-70 100v70c0 60 30 96 70 96s70-36 70-96v-70c0-60-22-100-70-100z" fill="#1d1e23" stroke="#3a3c44" stroke-width="2"/>
      <path d="M100 20v104M33 124h134" stroke="#3a3c44" stroke-width="2"/><rect x="92" y="52" width="16" height="38" rx="8" fill="#ff8a2a"/>
      <rect x="22" y="130" width="10" height="28" rx="5" fill="#2c2e35"/><rect x="22" y="162" width="10" height="28" rx="5" fill="#2c2e35"/></svg>`;
  }
  window.__mouseArt = mouseArt();

  // ----- Eventos -----
  function curStages() { const st = snap().status; return st && st.dpiStages ? st.dpiStages : null; }
  let dpiTimer = 0;
  function setStageDpi(v, immediate) {
    clearTimeout(dpiTimer);
    const run = () => core.applyDpiStageValue(editingStage, v);
    if (immediate) run(); else dpiTimer = setTimeout(run, 150);
  }

  function onClick(e) {
    if (U) {
      const S2 = U.settings;
      const ur = e.target.closest('[data-u-real]'); if (ur) { uset({ dpi: { ...S2.dpi, realDpi: +ur.dataset.uReal } }); return; }
      const us = e.target.closest('[data-u-stage]');
      if (us && !e.target.matches('input')) { if (!S2.dpi.enabled) { window.fpsToast && window.fpsToast('Activa primero el DPI virtual', 'info'); return; } uset({ dpi: { ...S2.dpi, active: +us.dataset.uStage } }); return; }
      const ud = e.target.closest('[data-u-deb]'); if (ud) { uset({ debounce: { ...S2.debounce, ms: +ud.dataset.uDeb, enabled: true } }); return; }
      const ul = e.target.closest('[data-u-left]'); if (ul) { uset({ debounce: { ...S2.debounce, leftOnly: ul.dataset.uLeft === '1' } }); return; }
      const uk = e.target.closest('[data-u-key]');
      if (uk) {
        uk.classList.add('cap'); uk.textContent = 'Presiona…';
        const onKey = (ev) => {
          ev.preventDefault(); ev.stopPropagation(); document.removeEventListener('keydown', onKey, true);
          const k = keyFrom(ev); uk.classList.remove('cap');
          if (!k) { render(); return; }
          uset({ buttons: { [uk.dataset.uKey]: { action: 'key', vk: k.vk, label: k.label } } });
        };
        document.addEventListener('keydown', onKey, true);
        return;
      }
      const ua = e.target.closest('[data-u]');
      if (ua && ua.dataset.u === 'stage-plus') { const st = S2.dpi.stages; uset({ dpi: { ...S2.dpi, stages: [...st, Math.min(30000, st[st.length - 1] * 2)] } }); return; }
      if (ua && ua.dataset.u === 'stage-minus') { const st = S2.dpi.stages.slice(0, -1); uset({ dpi: { ...S2.dpi, stages: st, active: Math.min(S2.dpi.active, st.length - 1) } }); return; }
    }
    const a = e.target.closest('[data-act]');
    if (a) {
      const act = a.dataset.act;
      if (act === 'connect') core.connect();
      if (act === 'save') core.save().then(() => window.fpsToast && window.fpsToast('Guardado en el mouse')).catch(() => {});
      if (act === 'discard') core.discard();
      if (act === 'use-stage') core.applyActiveDpiStage(editingStage);
      if (act === 'stage-plus') { const s = curStages(); if (s) core.applyDpiStageCount(s.length + 1); }
      if (act === 'stage-minus') { const s = curStages(); if (s) { core.applyDpiStageCount(s.length - 1); editingStage = Math.min(editingStage, s.length - 2); } }
      return;
    }
    const dv = e.target.closest('[data-dev]'); if (dv) { core.selectDevice(+dv.dataset.dev); return; }
    const sg = e.target.closest('[data-stage]'); if (sg) { editingStage = +sg.dataset.stage; render(); return; }
    const pr = e.target.closest('[data-preset]'); if (pr) { setStageDpi(+pr.dataset.preset, true); return; }
    const si = e.target.closest('[data-single]'); if (si) { core.applyDpiValue(+si.dataset.single); return; }
    const r = e.target.closest('[data-rate]'); if (r && !r.disabled) { core.applyPollingRate(+r.dataset.rate); return; }
    const d = e.target.closest('[data-deb]'); if (d) { core.applyDebounce(+d.dataset.deb); return; }
    const l = e.target.closest('[data-lod]'); if (l) { core.applyLiftOffDistance(l.dataset.lod); return; }
    const lm = e.target.closest('[data-light]'); if (lm) { core.applyLighting({ mode: lm.dataset.light }); return; }
    const ls = e.target.closest('[data-lsw]'); if (ls) { core.applyLighting({ color: ls.dataset.lsw }); return; }
  }
  function onInput(e) {
    const t = e.target;
    if (t.matches('[data-dpi-range]')) {
      t.style.setProperty('--p', ((t.value - t.min) / (t.max - t.min)) * 100 + '%');
      const n = root.querySelector('[data-dpi-num]'); if (n) n.value = t.value;
      setStageDpi(+t.value);
    }
    if (t.matches('[data-single-range]')) {
      t.style.setProperty('--p', ((t.value - t.min) / (t.max - t.min)) * 100 + '%');
      const n = root.querySelector('[data-single-num]'); if (n) n.value = t.value;
      clearTimeout(dpiTimer); dpiTimer = setTimeout(() => core.applyDpiValue(+t.value), 150);
    }
  }
  function onChange(e) {
    const t = e.target;
    if (U) {
      const S2 = U.settings;
      if (t.matches('[data-u="dpi-on"]')) { uset({ dpi: { ...S2.dpi, enabled: t.checked } }); return; }
      if (t.matches('[data-u="deb-on"]')) { uset({ debounce: { ...S2.debounce, enabled: t.checked } }); return; }
      if (t.matches('[data-u="real"]')) { uset({ dpi: { ...S2.dpi, realDpi: +t.value } }); t.blur(); return; }
      if (t.matches('[data-u-stagev]')) { const st = S2.dpi.stages.slice(); st[+t.dataset.uStagev] = +t.value; uset({ dpi: { ...S2.dpi, stages: st } }); t.blur(); return; }
      if (t.matches('[data-u-btn]')) { const b = t.dataset.uBtn; uset({ buttons: { [b]: { ...S2.buttons[b], action: t.value } } }); return; }
    }
    if (t.matches('[data-dpi-num]')) { setStageDpi(+t.value, true); t.blur(); }
    if (t.matches('[data-single-num]')) { core.applyDpiValue(+t.value); t.blur(); }
    if (t.matches('[data-btn]')) core.applyButton(t.dataset.btn, t.value);
    if (t.matches('[data-lgbtn]')) core.applyLogitechButton(+t.dataset.lgbtn, +t.value);
    if (t.matches('[data-lcolor]')) core.applyLighting({ color: t.value });
    if (t.matches('[data-devsel]')) core.selectDevice(+t.value);
  }

  const VKMAP = { Space: [32, 'Espacio'], Enter: [13, 'Enter'], Tab: [9, 'Tab'], Escape: [27, 'Esc'], Backspace: [8, 'Borrar'], Delete: [46, 'Supr'], ShiftLeft: [160, 'Shift'], ControlLeft: [162, 'Ctrl'], AltLeft: [164, 'Alt'], ArrowUp: [38, '↑'], ArrowDown: [40, '↓'], ArrowLeft: [37, '←'], ArrowRight: [39, '→'], CapsLock: [20, 'Bloq Mayús'] };
  function keyFrom(e) {
    if (/^Key[A-Z]$/.test(e.code)) return { vk: e.code.charCodeAt(3), label: e.code.slice(3) };
    if (/^Digit\d$/.test(e.code)) return { vk: 48 + +e.code.slice(5), label: e.code.slice(5) };
    if (/^F(\d+)$/.test(e.code)) { const n = +e.code.slice(1); if (n >= 1 && n <= 24) return { vk: 111 + n, label: e.code }; }
    if (/^Numpad\d$/.test(e.code)) return { vk: 96 + +e.code.slice(6), label: 'Num' + e.code.slice(6) };
    const m = VKMAP[e.code]; return m ? { vk: m[0], label: m[1] } : null;
  }

  window.MouseView = { mount };
})();
