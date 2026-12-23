// Interfaz del apartado CHEATS de FPSmouse.
(() => {
  const api = window.cheats;
  const icon = window.icon;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const uid = () => Math.random().toString(36).slice(2, 10);

  let S = null;        // estado del proceso principal
  let draft = null;    // perfil activo editable (fuente de verdad en la interfaz)
  let draftId = null;
  let cat = 'mouse';
  let appView = 'mouse';
  let sel = null;

  // ---------- Definiciones ----------
  const CATS = [
    { id: 'mouse', name: 'Clics', icon: 'click', desc: 'Auto Clicker y Rapid Fire.' },
    { id: 'aim', name: 'Puntería', icon: 'aim', desc: 'Mira en pantalla y sensibilidad por perfil con botón sniper.' },
    { id: 'macros', name: 'Macros', icon: 'macro', desc: 'Secuencias de clics y teclas asignadas a botones del mouse o atajos de teclado.' },
    { id: 'automation', name: 'Automatización', icon: 'auto', desc: 'Clics automáticos en posiciones y atajos personalizados. Todo se guarda por perfil.' },
  ];

  const STATIC_TOOLS = {
    aim: [
      { key: 'crosshair', name: 'Mira en pantalla', icon: 'crosshair', kind: 'tool', desc: 'Mira personalizada fija en el centro de la pantalla, encima del juego.' },
      { key: 'sensitivity', name: 'Sensibilidad y sniper', icon: 'gauge', kind: 'tool', engine: true, desc: 'Sensibilidad de Windows por perfil y botón sniper que la baja mientras lo mantienes.' },
    ],
    mouse: [
      { key: 'autoclicker', name: 'Auto Clicker', icon: 'click', kind: 'tool', engine: true, desc: 'Clics automáticos a la velocidad que elijas. Se activa con un atajo.' },
      { key: 'rapidfire', name: 'Rapid Fire', icon: 'rapid', kind: 'tool', engine: true, desc: 'Mientras mantienes un botón lateral, dispara clics repetidos.' },
    ],
  };

  // Apartado Entrenamiento (separado de CHEATS)
  const TRAINING = [
    { key: 'aimlab', name: 'Aim Lab 3D', icon: 'target', kind: 'activity', desc: 'Sala 3D con la sensibilidad y FOV de tu juego: Fortnite, Minecraft, COD, CS2, Valorant…' },
    { key: 'aimtrainer', name: 'Aim Trainer', icon: 'trainer', kind: 'activity', desc: 'Objetivos al azar. Mide aciertos, precisión y reacción.' },
    { key: 'aimtracking', name: 'Aim Tracking', icon: 'tracking', kind: 'activity', desc: 'Sigue un objetivo en movimiento.' },
    { key: 'cpstest', name: 'Test de CPS', icon: 'timer', kind: 'activity', desc: 'Clics por segundo con gráfico AVG / RT, de 3 a 180 s.' },
    { key: 'jitter', name: 'Jitter Click', icon: 'jitter', kind: 'activity', desc: 'Practica y mide la técnica jitter.' },
    { key: 'butterfly', name: 'Butterfly Click', icon: 'butterfly', kind: 'activity', desc: 'Practica y mide la técnica butterfly.' },
    { key: 'drag', name: 'Drag Click', icon: 'drag', kind: 'activity', desc: 'Practica y mide la técnica drag click.' },
  ];
  const COUNTER_DEF = { key: 'clickcounter', name: 'Contador de clics', icon: 'timer', kind: 'counter', desc: 'Tus clics reales en cualquier programa.' };

  const XH_PRESETS = [
    { name: 'Clásica', cfg: { shape: 'cross', color: '#3dff8a', size: 7, thickness: 2, gap: 3, outline: true, dot: false } },
    { name: 'Cruz con punto', cfg: { shape: 'cross', color: '#00e5ff', size: 6, thickness: 2, gap: 4, outline: true, dot: true } },
    { name: 'Punto', cfg: { shape: 'dot', color: '#ff3b3b', size: 6, thickness: 2, gap: 0, outline: true } },
    { name: 'Círculo', cfg: { shape: 'circle', color: '#ffffff', size: 10, thickness: 2, gap: 2, outline: true, dot: true } },
    { name: 'Cruz + círculo', cfg: { shape: 'crosscircle', color: '#ff8a2a', size: 6, thickness: 2, gap: 4, outline: true } },
    { name: 'T', cfg: { shape: 't', color: '#ffe600', size: 8, thickness: 2, gap: 3, outline: true } },
    { name: 'Chevron', cfg: { shape: 'chevron', color: '#ff4dff', size: 10, thickness: 2, gap: 2, outline: true } },
    { name: 'X', cfg: { shape: 'x', color: '#ffffff', size: 8, thickness: 2, gap: 3, outline: true } },
    { name: 'Rombo', cfg: { shape: 'diamond', color: '#3dff8a', size: 8, thickness: 2, gap: 2, outline: true, dot: true } },
  ];
  const BTN_NAMES = { L: 'Izquierdo', R: 'Derecho', M: 'Central', X1: 'Lateral 1 (atrás)', X2: 'Lateral 2 (adelante)' };
  const SPEED_MULT = [0, 1 / 32, 1 / 16, 1 / 8, 2 / 8, 3 / 8, 4 / 8, 5 / 8, 6 / 8, 7 / 8, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5];
  const GAMES = { cs2: ['CS2 / CS:GO', 0.022], valorant: ['Valorant', 0.07], apex: ['Apex Legends', 0.022], ow2: ['Overwatch 2', 0.0066], source: ['Juegos Source (TF2…)', 0.022] };
  const ENGINE_NOTE = 'Usa el motor de entrada de Windows. Si el juego se ejecuta como administrador, FPSmouse también debe ejecutarse como administrador para que funcione allí.';
  const FAIR_NOTE = 'Muchos servidores y juegos online prohíben auto clickers y macros. Úsalo solo donde esté permitido.';

  // ---------- Utilidades ----------
  function toast(msg, ico = 'check') {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const t = document.createElement('div');
    t.className = 'toast'; t.innerHTML = icon(ico) + '<span>' + esc(msg) + '</span>';
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2400);
  }

  function countdown(n, done) {
    const wrap = document.createElement('div'); wrap.className = 'count-down'; document.body.appendChild(wrap);
    const step = () => {
      if (n === 0) { wrap.remove(); done(); return; }
      wrap.innerHTML = '<div>' + n + '</div>'; n--; setTimeout(step, 1000);
    };
    step();
  }

  let saveTimer = 0;
  function save(immediate) {
    clearTimeout(saveTimer);
    const run = async () => {
      const id = draftId, data = clone(draft);
      const st = await api.saveProfile(id, data);
      onState(st, true);
    };
    if (immediate) run(); else saveTimer = setTimeout(run, 180);
  }

  function prof() { return draft; }

  function onState(st, fromSave) {
    S = st;
    if (!draft || draftId !== S.store.active || draftDirtyReset) {
      draftId = S.store.active;
      draft = clone(S.store.profiles[draftId]);
      draftDirtyReset = false;
    }
    renderTop();
    renderEngine();
    if (appView === 'cheats') renderNav();
    updateStatuses();
    if (typeof paintClicks === 'function') paintClicks();
  }
  let draftDirtyReset = false;

  // ---------- Estado de cada herramienta ----------
  function isOn(key) {
    const p = prof();
    if (key.startsWith('macro:')) { const m = p.macros.find((x) => 'macro:' + x.id === key); return !!(m && m.enabled); }
    if (key.startsWith('seq:')) { const q = p.sequences.find((x) => 'seq:' + x.id === key); return !!(q && q.enabled); }
    if (key.startsWith('sc:')) { const x = p.shortcuts.find((y) => 'sc:' + y.id === key); return !!(x && x.enabled); }
    return !!(p[key] && p[key].enabled);
  }

  function status(key) {
    const def = toolDef(key);
    if (def && def.kind === 'counter') { const c = S.clicks; return c ? { cls: 'ok', text: fmtN(sum5(c.today)) + ' hoy' } : { cls: '', text: '—' }; }
    if (def && def.kind === 'activity') {
      const r = window.Activities.records();
      const best = key === 'aimtrainer' ? r.flick_30 : key === 'aimtracking' ? r.track_2 : null;
      if (best != null) return { cls: 'ok', text: key === 'aimtracking' ? 'Récord ' + best + '%' : 'Récord ' + best };
      const mode = { cpstest: 'normal', jitter: 'jitter', butterfly: 'butterfly', drag: 'drag' }[key];
      if (mode) { const b = r['cps_' + mode + '_10']; if (b != null) return { cls: 'ok', text: b + ' CPS' }; }
      return { cls: '', text: 'Listo' };
    }
    const on = isOn(key);
    if (!on && key === 'sensitivity' && prof().sniper.enabled) return statusOf('sniper', true);
    if (!on) return { cls: '', text: 'Apagado' };
    if (!S.store.master) return { cls: 'warn', text: 'En pausa' };
    return statusOf(key, on);
  }

  function statusOf(key, on) {
    const is = S.issues[key];
    if (is) {
      const map = { conflict: ['bad', 'Conflicto'], incompatible: ['bad', 'No compatible'], config: ['warn', 'Revisar'], starting: ['', 'Iniciando…'] };
      const [cls, text] = map[is.type] || ['warn', 'Revisar'];
      return { cls, text, msg: is.msg };
    }
    const rt = S.runtime;
    const p = prof();
    if (key === 'autoclicker') return rt.auto ? { cls: 'run', text: 'Clicando' } : { cls: 'ok', text: 'Listo · ' + (p.autoclicker.hotkey || '—') };
    if (key === 'rapidfire') return rt.runs.includes('rapidfire') ? { cls: 'run', text: 'Disparando' } : { cls: 'ok', text: 'Listo · ' + p.rapidfire.trigger };
    if (key === 'sniper') return rt.sniper ? { cls: 'run', text: 'Sniper activo' } : { cls: 'ok', text: 'Sniper · ' + p.sniper.trigger };
    if (key === 'crosshair') return rt.crosshairVisible ? { cls: 'ok', text: 'Visible' } : { cls: 'warn', text: 'Oculta · ' + (p.crosshair.hotkey || '') };
    if (key === 'sensitivity') return { cls: 'ok', text: 'Aplicada' };
    if (rt.runs.includes(key)) return { cls: 'run', text: 'Ejecutando' };
    return { cls: 'ok', text: 'Activo' };
  }

  const sum5 = (a) => (a ? a[0] + a[1] + a[2] + a[3] + a[4] : 0);
  const fmtN = (n) => Number(n || 0).toLocaleString('es-CL');
  function pill(st) { return `<span class="pill ${st.cls}"><span class="dot"></span>${esc(st.text)}</span>`; }

  function toolDef(key) {
    for (const c of Object.values(STATIC_TOOLS)) { const t = c.find((x) => x.key === key); if (t) return t; }
    { const t = TRAINING.find((x) => x.key === key); if (t) return t; }
    if (key === 'clickcounter') return COUNTER_DEF;
    const p = prof();
    if (key.startsWith('macro:')) { const m = p.macros.find((x) => 'macro:' + x.id === key); if (m) return { key, name: m.name, icon: 'macro', kind: 'macro', engine: true, desc: macroSummary(m) }; }
    if (key.startsWith('seq:')) { const q = p.sequences.find((x) => 'seq:' + x.id === key); if (q) return { key, name: q.name, icon: 'seq', kind: 'sequence', engine: true, desc: q.points.length + ' puntos · ' + (q.repeat ? q.repeat + ' vez/veces' : 'en bucle') }; }
    if (key.startsWith('sc:')) { const x = p.shortcuts.find((y) => 'sc:' + y.id === key); if (x) return { key, name: x.name, icon: 'keyboard', kind: 'shortcut', desc: actionLabel(x) }; }
    return null;
  }

  function macroSummary(m) {
    const trig = m.triggerType === 'mouse' ? BTN_NAMES[m.button] : (m.hotkey || 'sin tecla');
    const mode = { once: 'una vez', held: 'mientras se mantiene', toggle: 'activar/desactivar' }[m.mode];
    return m.steps.length + ' pasos · ' + trig + ' · ' + mode;
  }

  function actionLabel(x) {
    switch (x.action) {
      case 'toggle-autoclicker': return 'Activa/desactiva el Auto Clicker';
      case 'toggle-crosshair': return 'Muestra/oculta la mira';
      case 'profile': { const m = S.profiles.find((p) => p.id === x.value); return 'Cambia al perfil ' + (m ? m.name : '—'); }
      case 'open': return 'Abre ' + (x.value || 'un programa');
      case 'url': return 'Abre ' + (x.value || 'una web');
      case 'type': return 'Escribe un texto';
      case 'stop-all': return 'Detiene todas las herramientas';
    }
    return '';
  }

  function toolsFor(c) {
    const p = prof();
    if (STATIC_TOOLS[c]) return STATIC_TOOLS[c];
    if (c === 'macros') return p.macros.map((m) => toolDef('macro:' + m.id));
    if (c === 'automation') return [...p.sequences.map((q) => toolDef('seq:' + q.id)), ...p.shortcuts.map((x) => toolDef('sc:' + x.id))];
    return [];
  }

  function activeCount(c) { return toolsFor(c).filter((t) => !['activity', 'counter'].includes(t.kind) && isOn(t.key)).length; }

  // ---------- Barra superior con apartados ----------
  const VIEWS = [['mouse', 'mouse', 'Mi mouse'], ['cheats', 'bolt', 'CHEATS'], ['training', 'target', 'Entrenamiento'], ['cursors', 'pointer', 'Punteros'], ['windows', 'monitor', 'Windows'], ['settings', 'gear', 'Ajustes']];
  function renderEngine() {
    const e = S.engine;
    const st = { ready: ['ok', 'Motor activo'], starting: ['warn pulse', 'Iniciando motor…'], error: ['bad', 'Motor con error'], unsupported: ['bad', 'No compatible'], stopped: ['', 'Detenido'] }[e.state] || ['', e.state];
    const a = prof().autoclicker;
    $('#topnav').innerHTML = `
      <img src="../icon.png" alt=""><b class="brand-name">FPSmouse</b>
      <div class="vtabs">${VIEWS.map(([id, ic, name]) => `<button class="vtab ${id === appView ? 'on' : ''}" data-view-tab="${id}">${icon(ic)}<span>${name}</span></button>`).join('')}</div>
      <div class="grow"></div>
      <div class="chip" title="${esc(st[1] + (e.error ? ': ' + e.error : ''))}"><span class="dot ${st[0]}"></span></div>
      ${e.state === 'ready' && !e.admin ? `<button class="icon-btn" data-admin title="Ejecutar como administrador (necesario para juegos que se abren como admin)">${icon('shield')}</button>` : ''}
      <span class="sep"></span>
      <button class="chip btn ghost" data-counter title="Contador de clics">${icon('mouse')} <b data-cnt="today">${fmtN(sum5(S.clicks && S.clicks.today))}</b> clics hoy</button>
      <button class="btn sm ${S.runtime.auto ? 'primary' : ''}" data-quickauto title="Auto Click">${icon('click')} ${S.runtime.auto ? 'Detener' : 'Auto Click' + (a.hotkey ? ' · ' + esc(a.hotkey) : '')}</button>
      <div class="chip" title="Pausa o reanuda todos los CHEATS. Tecla de pánico: ${esc(S.store.panicKey)}"><label class="sw"><input type="checkbox" data-master ${S.store.master ? 'checked' : ''}><span></span></label></div>
      <button class="icon-btn" data-stopall title="Detener todo ahora">${icon('stop')}</button>`;
  }
  $('#topnav').addEventListener('change', async (e) => {
    if (e.target.matches('[data-master]')) { onState(await api.setMaster(e.target.checked)); if (appView === 'cheats') renderMain(); }
  });
  $('#topnav').addEventListener('click', async (e) => {
    const vt = e.target.closest('[data-view-tab]'); if (vt) { setView(vt.dataset.viewTab); return; }
    if (e.target.closest('[data-stopall]')) { await api.stopAll(); toast('Todo detenido', 'stop'); }
    if (e.target.closest('[data-admin]')) { await api.relaunchAdmin(); }
    if (e.target.closest('[data-counter]')) { setView('training'); return; }
    if (e.target.closest('[data-quickauto]')) {
      if (!isOn('autoclicker')) { setView('cheats'); cat = 'mouse'; sel = 'autoclicker'; setEnabled('autoclicker', true); renderNav(); renderMain(); toast('Auto Clicker activado. Pulsa ' + (prof().autoclicker.hotkey || 'su atajo') + ' para empezar.', 'click'); return; }
      if (S.runtime.auto) api.toggleAuto(); else countdown(3, () => api.toggleAuto());
    }
  });

  function setView(v) {
    appView = v;
    document.getElementById('app').dataset.view = v;
    renderEngine();
    const host = $('#view');
    if (v === 'cheats') { host.innerHTML = ''; renderNav(); renderMain(); return; }
    host.className = 'view anim-in';
    if (v === 'mouse') { host.innerHTML = '<div class="mz" id="mz"></div>'; window.MouseView.mount($('#mz')); }
    if (v === 'training') renderTraining(host);
    if (v === 'windows') window.AppViews.mountWindows(host);
    if (v === 'cursors') window.CursorsView.mount(host);
    if (v === 'settings') window.AppViews.mountSettings(host);
  }
  window.fpsSetView = setView;
  window.fpsToast = (m, i) => toast(m, i);

  // ---------- Entrenamiento ----------
  function renderTraining(host) {
    host.innerHTML = `<div class="vw-head"><h1>Entrenamiento</h1><p>Practica tu puntería y tu velocidad de clic, y mira tus récords.</p></div>
      <div class="tr-grid">${TRAINING.map((t, i) => `<button class="tr-card" data-train="${t.key}" style="animation-delay:${i * 30}ms">
        <div class="ico">${icon(t.icon)}</div><div class="tr-txt"><b>${esc(t.name)}</b><span>${esc(t.desc)}</span><small data-pilltxt="${t.key}">${esc(status(t.key).text)}</small></div>
        <span class="tr-go">${icon('play')}</span></button>`).join('')}</div>
      <div class="vw-head" style="margin-top:22px"><h1 style="font-size:18px">${icon('mouse')} Contador de clics</h1><p>Cuenta tus clics reales en cualquier programa mientras FPSmouse está abierto.</p></div>
      <div class="tr-counter panel-body"></div>`;
    builders.counter($('.tr-counter', host), document.createElement('div'));
    host.onclick = (e) => { const c = e.target.closest('[data-train]'); if (c) startActivity(c.dataset.train); };
  }

  // ---------- Riel de perfiles ----------
  function renderTop() {
    const act = S.store.active;
    $('#rail').innerHTML = S.profiles.map((p) => `<button class="ptile named ${p.id === act ? 'on' : ''}" data-prof="${p.id}">${icon(p.icon || 'star')}<small>${esc(p.name)}</small><span class="lbl">${esc(p.name)}</span></button>`).join('')
      + `<hr><button class="ptile add" data-newprof>${icon('plus')}<span class="lbl">Nuevo perfil</span></button>
         <button class="ptile add" data-profmenu>${icon('dots')}<span class="lbl">Opciones del perfil</span></button>`;
  }
  $('#rail').addEventListener('click', async (e) => {
    const p = e.target.closest('[data-prof]');
    if (p && p.dataset.prof !== S.store.active) {
      clearTimeout(saveTimer);
      onState(await api.setActive(p.dataset.prof));
      sel = null; renderMain();
      toast('Perfil: ' + S.profiles.find((x) => x.id === S.store.active).name, 'layers');
    }
    if (e.target.closest('[data-newprof]')) profileModal(null);
    const m = e.target.closest('[data-profmenu]');
    if (m) profileMenu(m);
  });

  function profileModal(meta) {
    const editing = !!meta;
    let chosen = meta ? meta.icon : 'bolt';
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal">
      <h3>${editing ? 'Editar perfil' : 'Nuevo perfil de mouse'}</h3>
      <input class="inp" data-name maxlength="30" placeholder="Nombre del perfil" value="${esc(meta ? meta.name : '')}">
      <div class="icon-pick">${S.icons.map((i) => `<button data-ic="${i}" class="${i === chosen ? 'on' : ''}">${icon(i)}</button>`).join('')}</div>
      ${editing ? '' : `<label class="row2"><span style="color:var(--muted)">Copiar configuración de</span>
        <select class="inp" data-from><option value="">Valores predeterminados</option>${S.profiles.map((p) => `<option value="${p.id}" ${p.id === S.store.active ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>`}
      <div class="acts"><button class="btn ghost" data-cancel>Cancelar</button><button class="btn primary" data-ok>${editing ? 'Guardar' : 'Crear perfil'}</button></div>
    </div>`;
    document.body.appendChild(bg);
    const nameI = $('[data-name]', bg); nameI.focus();
    bg.addEventListener('click', async (e) => {
      if (e.target === bg || e.target.closest('[data-cancel]')) bg.remove();
      const ic = e.target.closest('[data-ic]');
      if (ic) { chosen = ic.dataset.ic; bg.querySelectorAll('[data-ic]').forEach((b) => b.classList.toggle('on', b === ic)); }
      if (e.target.closest('[data-ok]')) {
        const name = nameI.value.trim() || 'Nuevo perfil';
        if (editing) onState(await api.editProfile(meta.id, name, chosen));
        else { clearTimeout(saveTimer); onState(await api.createProfile(name, chosen, $('[data-from]', bg).value)); sel = null; renderMain(); toast('Perfil creado'); }
        bg.remove();
      }
    });
    nameI.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('[data-ok]', bg).click(); if (e.key === 'Escape') bg.remove(); });
  }

  function profileMenu(anchor) {
    closeMenus();
    const meta = S.profiles.find((p) => p.id === S.store.active);
    const r = anchor.getBoundingClientRect();
    const m = document.createElement('div'); m.className = 'menu';
    m.innerHTML = `
      <div class="sub">PERFIL: ${esc(meta.name).toUpperCase()}</div>
      <button data-a="edit">${icon('edit')} Renombrar / cambiar ícono</button>
      <div class="sub">COPIAR CONFIGURACIÓN DE</div>
      ${S.profiles.filter((p) => p.id !== meta.id).map((p) => `<button data-copy="${p.id}">${icon(p.icon)} ${esc(p.name)}</button>`).join('')}
      <hr>
      <button data-a="reset">${icon('reset')} Restaurar perfil a predeterminado</button>
      ${meta.builtin ? '' : `<button class="danger" data-a="delete">${icon('trash')} Eliminar perfil</button>`}`;
    m.style.top = Math.min(r.top, innerHeight - 380) + 'px'; m.style.left = r.right + 10 + 'px';
    document.body.appendChild(m);
    setTimeout(() => document.addEventListener('click', closeMenus, { once: true }), 0);
    m.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      clearTimeout(saveTimer);
      if (b.dataset.a === 'edit') profileModal(meta);
      if (b.dataset.copy) { draftDirtyReset = true; onState(await api.copyProfile(b.dataset.copy, meta.id)); renderMain(); toast('Configuración copiada'); }
      if (b.dataset.a === 'reset' && confirmBox('¿Restaurar "' + meta.name + '" a los valores predeterminados? Se borrarán sus macros y automatizaciones.')) {
        draftDirtyReset = true; onState(await api.resetProfile(meta.id)); sel = null; renderMain(); toast('Perfil restaurado', 'reset');
      }
      if (b.dataset.a === 'delete' && confirmBox('¿Eliminar el perfil "' + meta.name + '"?')) {
        onState(await api.deleteProfile(meta.id)); sel = null; renderMain(); toast('Perfil eliminado', 'trash');
      }
      closeMenus();
    });
  }
  function closeMenus() { document.querySelectorAll('.menu').forEach((m) => m.remove()); }
  function confirmBox(msg) { return window.confirm(msg); }

  // ---------- Fila de categorías y lista lateral ----------
  function renderNav() {
    $('#strip').innerHTML = CATS.map((c) => {
      const n = activeCount(c.id);
      return `<button class="ctile ${c.id === cat ? 'on' : ''}" data-cat="${c.id}">${n ? `<span class="cnt">${n} ON</span>` : ''}<div class="big">${icon(c.icon)}</div><span>${c.name}</span></button>`;
    }).join('');
    renderLeft();
  }
  $('#strip').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b || b.dataset.cat === cat) return;
    cat = b.dataset.cat; sel = null;
    if (cat === 'macros' && prof().macros.length) sel = 'macro:' + prof().macros[0].id;
    renderNav(); renderMain();
  });

  function renderLeft() {
    const c = CATS.find((x) => x.id === cat);
    const tools = toolsFor(cat);
    const st = (t) => { const s = status(t.key); return s.cls === 'run' ? 'ok pulse' : s.cls === 'ok' ? 'ok' : s.cls === 'bad' ? 'bad' : s.cls === 'warn' ? 'warn' : ''; };
    $('#left').innerHTML = `
      <div class="lt"><h2>${c.name}</h2></div>
      <div class="lt-prof">${icon((S.profiles.find((p) => p.id === S.store.active) || {}).icon || 'star')} Perfil: <b>${esc((S.profiles.find((p) => p.id === S.store.active) || {}).name || '')}</b></div>
      <div class="mm"><span>${S.store.master ? 'Herramientas activas' : 'En pausa'}</span><label class="sw"><input type="checkbox" data-master2 ${S.store.master ? 'checked' : ''}><span></span></label></div>
      <div class="list">${tools.map((t) => `<button class="litem ${sel === t.key ? 'on' : ''}" data-key="${esc(t.key)}">${icon(t.icon)}<span class="nm">${esc(t.name)}</span>${t.kind === 'activity' ? '' : `<span class="dot ${st(t)}"></span>`}</button>`).join('')
        || '<div class="hint" style="padding:6px 14px;color:var(--faint)">Todavía no hay nada aquí.</div>'}
      </div>
      ${cat === 'macros' ? `<div class="addrow"><button class="addbar" data-add="macro">${icon('plus')}</button></div>` : ''}
      ${cat === 'automation' ? `<div class="addrow"><button class="btn sm" data-add="sequence">${icon('seq')} Nueva secuencia</button><button class="btn sm" data-add="shortcut">${icon('keyboard')} Nuevo atajo</button></div>` : ''}`;
  }
  $('#left').addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]'); if (add) { addItem(add.dataset.add); return; }
    const it = e.target.closest('[data-key]'); if (it) select(it.dataset.key);
  });
  $('#left').addEventListener('change', async (e) => {
    if (e.target.matches('[data-master2]')) { onState(await api.setMaster(e.target.checked)); renderMain(); }
  });

  function select(key) {
    sel = key;
    document.querySelectorAll('[data-key]').forEach((x) => x.classList.toggle('on', x.dataset.key === key));
    document.querySelectorAll('.tile[data-key]').forEach((x) => x.classList.toggle('sel', x.dataset.key === key));
    renderPanel();
    highlightMouse();
  }

  // ---------- Escenario: herramientas + mouse ----------
  const PHYS = [['L', 'Clic izquierdo'], ['R', 'Clic derecho'], ['M', 'Clic central'], ['X2', 'Lateral adelante'], ['X1', 'Lateral atrás']];

  function buttonAssignments() {
    const p = prof();
    const a = { L: [], R: [], M: [], X1: [], X2: [] };
    if (p.rapidfire.enabled || sel === 'rapidfire') a[p.rapidfire.trigger].push({ key: 'rapidfire', name: 'Rapid Fire', on: p.rapidfire.enabled });
    if (p.sniper.enabled) a[p.sniper.trigger].push({ key: 'sensitivity', name: 'Sniper', on: true });
    p.macros.filter((m) => m.triggerType === 'mouse').forEach((m) => a[m.button].push({ key: 'macro:' + m.id, name: m.name, on: m.enabled }));
    if (p.autoclicker.enabled) a[p.autoclicker.button].push({ key: 'autoclicker', name: 'Auto Clicker (salida)', on: true, out: true });
    return a;
  }

  function renderMain() {
    if (sel && !toolDef(sel)) sel = null;
    const tools = toolsFor(cat);
    let tiles = '';
    if (cat === 'macros') {
      const asg = buttonAssignments();
      tiles = PHYS.map(([b, n]) => {
        const list = asg[b].filter((x) => x.key.startsWith('macro:'));
        const m = list.find((x) => x.on) || list[0];
        const locked = b === 'L' || b === 'R';
        return `<button class="tile ${m && sel === m.key ? 'sel' : ''} ${m && m.on ? 'on' : ''} ${locked ? 'locked' : ''} ${list.filter((x) => x.on).length > 1 ? 'conflict' : ''}" data-phys="${b}" ${m ? `data-key="${esc(m.key)}"` : ''} data-region="${b}">
          <span class="tico">${icon(locked ? 'shield' : m ? 'macro' : 'plus')}</span><span class="tname">${n}<small>${locked ? 'Protegido (clic normal)' : m ? esc(m.name) : 'Asignar macro'}</small></span></button>`;
      }).join('');
      tiles += tools.filter((t) => { const m = prof().macros.find((x) => 'macro:' + x.id === t.key); return m && m.triggerType === 'key'; })
        .map((t) => tile(t)).join('');
    } else {
      tiles = tools.map((t) => tile(t)).join('');
      if (cat === 'automation') tiles += `<button class="tile add" data-add="sequence">${icon('plus')} Secuencia</button><button class="tile add" data-add="shortcut">${icon('plus')} Atajo</button>`;
    }
    $('#stage').innerHTML = `
      <div class="tiles">${S.store.master ? '' : `<div class="paused-banner" style="grid-column:1/-1;margin:0">${icon('alert')}<span>Herramientas en pausa.</span><button class="btn sm" data-resume>Reanudar</button></div>`}${tiles}</div>
      <div class="mouse-wrap">${mouseSvg(view)}</div>
      <div class="views">${['top', 'side', 'front'].map((v) => `<button data-mview="${v}" class="${v === view ? 'on' : ''}">${mouseSvg(v, true)}</button>`).join('')}</div>
      <div class="hint-line">${cat === 'macros' ? 'CLIC EN UN BOTÓN PARA ASIGNARLE UNA MACRO' : 'SELECCIONA UNA HERRAMIENTA PARA CONFIGURARLA'}</div>`;
    renderLeft();
    renderPanel();
    highlightMouse();
  }
  let view = 'top';

  function tile(t) {
    const st = status(t.key);
    const on = !['activity', 'counter'].includes(t.kind) && isOn(t.key);
    return `<button class="tile ${sel === t.key ? 'sel' : ''} ${on ? 'on' : ''}" data-key="${esc(t.key)}" ${regionFor(t.key) ? `data-region="${regionFor(t.key)}"` : ''}>
      <span class="tico">${icon(t.icon)}</span><span class="tname">${esc(t.name)}<small data-pilltxt="${esc(t.key)}">${esc(st.text)}</small></span></button>`;
  }

  function regionFor(key) {
    const p = prof();
    if (key === 'rapidfire') return p.rapidfire.trigger;
    if (key === 'autoclicker') return p.autoclicker.button;
    if (key === 'sensitivity' && p.sniper.enabled) return p.sniper.trigger;
    if (key.startsWith('macro:')) { const m = p.macros.find((x) => 'macro:' + x.id === key); if (m && m.triggerType === 'mouse') return m.button; }
    return null;
  }

  // Mouse genérico dibujado a mano (vistas superior, lateral y frontal)
  function mouseSvg(v, mini) {
    const body = '#e9e9ec', shade = '#c9cacf', line = '#a9aab0';
    if (v === 'side') return `<svg viewBox="0 0 220 120"><path d="M14 92c0-30 30-62 96-62 52 0 86 22 96 52 3 10-3 16-12 16H24c-6 0-10-2-10-6z" fill="${body}"/>
      <rect class="reg" data-r="X1" x="84" y="60" width="26" height="12" rx="5" fill="${shade}"/><rect class="reg" data-r="X2" x="114" y="58" width="26" height="12" rx="5" fill="${shade}"/>
      <path d="M150 36c10 4 18 9 24 16" stroke="${line}" stroke-width="2" fill="none"/><path d="M20 98h186" stroke="#b8b9be" stroke-width="3"/></svg>`;
    if (v === 'front') return `<svg viewBox="0 0 220 120"><path d="M40 100c-6-40 20-80 70-80s76 40 70 80z" fill="${body}"/><rect class="reg" data-r="M" x="104" y="22" width="12" height="24" rx="6" fill="#55565d"/>
      <path d="M110 20v28" stroke="${line}" stroke-width="2"/><path d="M42 104h136" stroke="#b8b9be" stroke-width="3"/></svg>`;
    return `<svg viewBox="0 0 200 300" ${mini ? '' : 'style="filter:drop-shadow(0 18px 30px rgba(0,0,0,.55))"'}>
      <path d="M100 18c-48 0-70 40-70 100v70c0 60 30 96 70 96s70-36 70-96v-70c0-60-22-100-70-100z" fill="${body}"/>
      <path class="reg" data-r="L" d="M97 20c-44 3-64 42-64 96v8h64z" fill="${body}" stroke="${line}" stroke-width="1.5"/>
      <path class="reg" data-r="R" d="M103 20c44 3 64 42 64 96v8h-64z" fill="${body}" stroke="${line}" stroke-width="1.5"/>
      <rect class="reg" data-r="M" x="92" y="52" width="16" height="38" rx="8" fill="#55565d"/>
      <rect class="reg" data-r="X2" x="22" y="126" width="11" height="30" rx="5" fill="${shade}"/>
      <rect class="reg" data-r="X1" x="22" y="160" width="11" height="30" rx="5" fill="${shade}"/>
      ${mini ? '' : `<text x="100" y="250" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11" fill="#9a9ba1" letter-spacing="2">FPSMOUSE</text>`}
    </svg>`;
  }

  function highlightMouse(hover) {
    const asg = buttonAssignments();
    const selRegion = sel ? regionFor(sel) : null;
    document.querySelectorAll('.mouse-wrap .reg, .views .reg').forEach((r) => {
      const b = r.dataset.r;
      const active = asg[b] && asg[b].some((x) => x.on);
      let fill = b === 'M' ? '#55565d' : (b === 'L' || b === 'R') ? '#e9e9ec' : '#c9cacf';
      if (active) fill = 'rgba(255,138,42,.55)';
      if (b === selRegion || b === hover) fill = '#ff8a2a';
      r.setAttribute('fill', fill);
    });
  }

  $('#stage').addEventListener('mouseover', (e) => { const t = e.target.closest('[data-region]'); highlightMouse(t ? t.dataset.region : null); });
  $('#stage').addEventListener('mouseleave', () => highlightMouse());
  $('#stage').addEventListener('click', (e) => {
    if (e.target.closest('[data-resume]')) { api.setMaster(true).then((s) => { onState(s); renderMain(); }); return; }
    const v = e.target.closest('[data-mview]'); if (v) { view = v.dataset.mview; renderMain(); return; }
    const add = e.target.closest('[data-add]'); if (add) { addItem(add.dataset.add); return; }
    const ph = e.target.closest('[data-phys]');
    if (ph && !ph.dataset.key) {
      const b = ph.dataset.phys;
      if (b === 'L' || b === 'R') { toast('El clic izquierdo y derecho no se pueden reasignar para que nunca pierdas el control del mouse', 'shield'); return; }
      addItem('macro', b); return;
    }
    const t = e.target.closest('[data-key]'); if (t) select(t.dataset.key);
  });

  function setEnabled(key, on) {
    const p = prof();
    if (key.startsWith('macro:')) p.macros.find((x) => 'macro:' + x.id === key).enabled = on;
    else if (key.startsWith('seq:')) p.sequences.find((x) => 'seq:' + x.id === key).enabled = on;
    else if (key.startsWith('sc:')) p.shortcuts.find((x) => 'sc:' + x.id === key).enabled = on;
    else p[key].enabled = on;
    save(true);
    document.querySelectorAll(`[data-toggle="${CSS.escape(key)}"]`).forEach((i) => { i.checked = on; });
    document.querySelectorAll(`.tile[data-key="${CSS.escape(key)}"]`).forEach((c) => c.classList.toggle('on', on));
    renderNav(); highlightMouse();
  }

  function updateStatuses() {
    document.querySelectorAll('[data-pilltxt]').forEach((n) => { n.textContent = status(n.dataset.pilltxt).text; });
    document.querySelectorAll('.litem[data-key] .dot').forEach((d) => {
      const s = status(d.parentElement.dataset.key);
      d.className = 'dot ' + (s.cls === 'run' ? 'ok pulse' : s.cls === 'ok' ? 'ok' : s.cls === 'bad' ? 'bad' : s.cls === 'warn' ? 'warn' : '');
    });
    const ph = $('.panel [data-panel-pill]');
    if (ph) ph.innerHTML = pill(status(ph.dataset.panelPill));
    const issue = $('.panel [data-issue]');
    if (issue) {
      const k = issue.dataset.issue;
      const msgs = [S.issues[k], k === 'sensitivity' ? S.issues.sniper : null].filter(Boolean);
      issue.innerHTML = msgs.map((m) => `<div class="note ${m.type === 'config' || m.type === 'starting' ? 'warn' : 'bad'}">${icon('alert')}<span>${esc(m.msg)}</span></div>`).join('');
    }
    const auto = $('.panel [data-auto-btn]');
    if (auto) auto.innerHTML = S.runtime.auto ? icon('stop') + ' Detener (' + esc(prof().autoclicker.hotkey) + ')' : icon('play') + ' Iniciar en 3 s';
  }

  function addItem(kind, button) {
    const p = prof();
    if (kind === 'macro') {
      const used = new Set(p.macros.filter((m) => m.triggerType === 'mouse').map((m) => m.button));
      const b = button || ['X1', 'X2', 'M'].find((x) => !used.has(x)) || 'X1';
      const m = { id: uid(), name: 'Macro ' + (p.macros.length + 1), enabled: false, triggerType: 'mouse', button: b, hotkey: '', mode: 'once', block: true, steps: [{ t: 'click', b: 'L' }, { t: 'wait', ms: 50 }, { t: 'click', b: 'L' }] };
      p.macros.push(m); sel = 'macro:' + m.id;
    } else if (kind === 'sequence') {
      const q = { id: uid(), name: 'Secuencia ' + (p.sequences.length + 1), enabled: false, hotkey: '', repeat: 1, points: [] };
      p.sequences.push(q); sel = 'seq:' + q.id;
    } else if (kind === 'shortcut') {
      const x = { id: uid(), name: 'Atajo ' + (p.shortcuts.length + 1), enabled: false, hotkey: '', action: 'toggle-crosshair', value: '' };
      p.shortcuts.push(x); sel = 'sc:' + x.id;
    }
    save(true);
    renderNav(); renderMain();
  }

  function startActivity(kind) {
    if (kind === 'aimlab') {
      if (!window.AimLab) { toast('Cargando Aim Lab…', 'info'); setTimeout(() => startActivity(kind), 400); return; }
      // Si el perfil activo es de un juego, el Aim Lab abre con ese juego
      const gameOf = { minecraft: 'minecraft', fortnite: 'fortnite', valorant: 'valorant', cs2: 'cs2', cod: 'cod', apex: 'apex' }[S.store.active];
      if (gameOf) { try { const c = JSON.parse(localStorage.getItem('fpsmouse.aimlab.v1') || '{}'); c.game = gameOf; localStorage.setItem('fpsmouse.aimlab.v1', JSON.stringify(c)); } catch {} }
      window.AimLab.open(document.body, () => updateStatuses(), prof().crosshair.enabled ? prof().crosshair : null);
      return;
    }
    window.Activities.open(kind, document.body, () => { updateStatuses(); });
  }

  // ---------- Paneles inferiores ----------
  function renderPanel() {
    // Reemplazar el contenedor elimina los listeners del render anterior
    const oldB = $('#bottom'); const bottom = oldB.cloneNode(false); oldB.replaceWith(bottom);
    const def = sel && toolDef(sel);
    if (cat === 'macros') { renderMacroPanels(bottom, def && def.kind === 'macro' ? def : null); updateStatuses(); return; }
    if (!def) {
      bottom.innerHTML = `<div class="bp-empty">${icon('mouse')}<div style="margin-top:8px">Selecciona una herramienta de la lista o del escenario para ver su configuración.</div></div>`;
      return;
    }
    const toggle = !['activity', 'counter'].includes(def.kind)
      ? `<label class="sw"><input type="checkbox" data-toggle="${esc(def.key)}" ${isOn(def.key) ? 'checked' : ''}><span></span></label>` : '';
    bottom.innerHTML = `
      <div class="bp info">
        <h4>Herramienta</h4>
        <div class="bpb">
          <div class="panel-head"><div class="row"><div class="ico ${isOn(def.key) ? 'on' : ''}">${icon(def.icon)}</div>
            <div style="flex:1;min-width:0"><h2 style="font-size:15px;margin:0">${esc(def.name)}</h2><span data-panel-pill="${esc(def.key)}">${pill(status(def.key))}</span></div>${toggle}</div></div>
          <div class="hint" style="color:var(--muted)">${esc(def.desc)}</div>
          <div data-issue="${esc(def.key)}" style="display:grid;gap:8px"></div>
          <div class="acts panel-foot" style="border:none;padding:0;display:grid"></div>
        </div>
      </div>
      <div class="bp wide"><h4>${def.kind === 'activity' ? 'Actividad' : 'Configuración'}</h4><div class="bpb panel-body"></div></div>`;
    const body = $('.panel-body', bottom), foot = $('.panel-foot', bottom);
    bottom.querySelector('.bp.info').addEventListener('change', (e) => {
      const t = e.target.closest('[data-toggle]');
      if (t) { setEnabled(t.dataset.toggle, t.checked); $('.bp.info .ico', bottom).classList.toggle('on', t.checked); }
    });
    const B = builders[def.kind === 'tool' ? def.key : def.kind];
    B(body, foot, def);
    if (!foot.isConnected || !foot.children.length) { if (foot.isConnected) foot.remove(); }
    updateStatuses();
  }

  // ---------- Macros: Asignaciones · Tipo · Activación · Macro ----------
  let macroTab = 'rec';
  let recording = false, recEvents = [];

  function renderMacroPanels(bottom, def) {
    const p = prof();
    const list = p.macros.map((m) => `<button class="mrow ${def && def.key === 'macro:' + m.id ? 'on' : ''}" data-key="macro:${esc(m.id)}">${icon('macro')}<span class="nm">${esc(m.name)}</span><span class="tag">${m.triggerType === 'mouse' ? esc({ M: 'Central', X1: 'Lat. 1', X2: 'Lat. 2' }[m.button]) : esc(m.hotkey || '—')}</span><span class="dot ${m.enabled ? 'ok' : ''}"></span></button>`).join('');
    const assign = `<div class="bp assign"><h4>Asignaciones <span class="grow"></span><span title="Cada macro se guarda en el perfil activo">${icon('info')}</span></h4>
      <div class="bpb"><button class="addbar" data-add="macro">${icon('plus')}</button>${list || '<div class="hint" style="color:var(--faint)">Sin macros en este perfil.</div>'}</div></div>`;
    if (!def) {
      bottom.innerHTML = assign + `<div class="bp-empty">${icon('macro')}<div style="margin-top:8px">Crea una macro con <b style="color:var(--accent)">+</b> o haz clic en un botón del mouse en el escenario.</div></div>`;
      bindAssign(bottom);
      return;
    }
    const id = def.key.slice(6);
    const get = () => prof().macros.find((x) => x.id === id);
    const m = get();
    const isMouse = m.triggerType === 'mouse';
    const triggerLabel = isMouse ? { M: 'Central', X1: 'Lateral 1', X2: 'Lateral 2' }[m.button] : (m.hotkey || 'Asignar tecla');
    const T = (t, ic, l) => `<button class="tbtn" data-addstep="${t}"><span class="bx">${icon(ic)}</span>${l}</button>`;
    bottom.innerHTML = assign + `
      <div class="bp types"><h4>Tipo de paso</h4><div class="bpb">
        <div class="tgrp">RATÓN</div><div class="tgrid">${T('click', 'click', 'Clic')}${T('dclick', 'mouse', 'Doble clic')}${T('down', 'down', 'Mantener')}${T('up', 'up', 'Soltar')}${T('move', 'drag', 'Mover')}</div>
        <div class="tgrp">TECLADO</div><div class="tgrid">${T('key', 'keyboard', 'Tecla')}${T('keydown', 'down', 'Presionar')}${T('keyup', 'up', 'Soltar')}</div>
        <div class="tgrp">TIEMPO</div><div class="tgrid">${T('wait', 'timer', 'Espera')}</div>
      </div></div>
      <div class="bp trigger"><h4>Activación</h4><div class="bpb" style="text-align:center">
        <div class="seg" data-ttype style="justify-content:center"><button data-v="mouse" class="${isMouse ? 'on' : ''}">Mouse</button><button data-v="key" class="${!isMouse ? 'on' : ''}">Tecla</button></div>
        <button class="keybox" data-keybox>${esc(triggerLabel)}</button>
        <div class="hint">${isMouse ? 'Haz clic en el recuadro para cambiar el botón' : 'Haz clic en el recuadro y pulsa la tecla'}</div>
        <select class="inp" data-mode>${(isMouse ? [['once', 'Una vez'], ['held', 'Mientras se mantiene'], ['toggle', 'Activar / desactivar']] : [['once', 'Una vez'], ['toggle', 'Activar / desactivar']]).map(([v, l]) => `<option value="${v}" ${v === m.mode ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </div></div>
      <div class="bp macro"><h4>Macro <span class="grow"></span><span data-panel-pill="${esc(def.key)}">${pill(status(def.key))}</span>
        <label class="sw"><input type="checkbox" data-toggle="${esc(def.key)}" ${m.enabled ? 'checked' : ''}><span></span></label></h4>
        <div class="bpb" style="grid-template-rows:auto 1fr;min-height:0">
          <div class="mtabs">${[['rec', 'Grabación'], ['gen', 'General'], ['adv', 'Avanzado']].map(([v, l]) => `<button data-tab="${v}" class="${v === macroTab ? 'on' : ''}">${l}</button>`).join('')}</div>
          <div data-tabbody style="min-height:0;display:grid"></div>
        </div></div>`;
    bindAssign(bottom);
    const tb = $('[data-tabbody]', bottom);
    const drawTab = () => {
      if (macroTab === 'rec') {
        tb.innerHTML = `<div class="recbox"><div class="recbar"><button class="recbtn ${recording ? 'on' : ''}" data-rec title="Grabar"><i></i></button>
          <span class="rinfo ${recording ? 'live' : ''}" data-rinfo>${recording ? '● GRABANDO… pulsa ■ para terminar' : get().steps.length + ' pasos · ● graba teclas y clics de cualquier programa'}</span>
          <button class="btn sm ghost" data-clear>${icon('trash')} Vaciar</button><button class="btn sm" data-test>${icon('play')} Probar en 3 s</button></div>
          <div class="steps" data-steps></div></div>`;
        renderSteps($('[data-steps]', tb), get, def.key);
      } else if (macroTab === 'gen') {
        tb.innerHTML = `<div style="display:grid;gap:10px;align-content:start">
          <div class="field"><div class="fl"><label>Nombre</label></div><input class="inp" data-name maxlength="40" value="${esc(get().name)}"></div>
          <div data-issue="${esc(def.key)}" style="display:grid;gap:8px"></div>
          ${note(ENGINE_NOTE)}${note(FAIR_NOTE, 'warn', 'alert')}
          <div class="row2"><button class="btn danger" data-del>${icon('trash')} Eliminar macro</button></div></div>`;
      } else {
        tb.innerHTML = `<div style="display:grid;gap:10px;align-content:start">
          ${isMouse ? swField('block', 'Bloquear la acción normal del botón', get().block, 'Si lo apagas, el botón hace su acción normal además de la macro.') : '<div class="hint">Las macros con tecla no bloquean la tecla en otros programas.</div>'}
          ${swField('recwait', 'Grabar las pausas entre acciones', recOpts.waits, 'Si lo apagas, se usa una espera fija.')}
          ${slider('recfix', 'Espera fija al grabar sin pausas', 0, 500, 5, recOpts.fixed, (v) => v + ' ms')}
        </div>`;
      }
      updateStatuses();
    };
    drawTab();

    bottom.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-tab]'); if (tab) { macroTab = tab.dataset.tab; bottom.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b === tab)); drawTab(); return; }
      const a = e.target.closest('[data-addstep]');
      if (a) {
        const st = { click: { t: 'click', b: 'L' }, dclick: { t: 'dclick', b: 'L' }, wait: { t: 'wait', ms: 100 }, key: { t: 'key', vk: 32, label: 'Space' }, keydown: { t: 'keydown', vk: 160, label: 'Shift Izq' }, keyup: { t: 'keyup', vk: 160, label: 'Shift Izq' }, move: { t: 'move', dx: 0, dy: 10 }, down: { t: 'down', b: 'L' }, up: { t: 'up', b: 'L' } }[a.dataset.addstep];
        get().steps.push(st); save(true);
        if (macroTab !== 'rec') { macroTab = 'rec'; bottom.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === 'rec')); drawTab(); }
        else renderSteps($('[data-steps]', bottom), get, def.key);
        const sc = $('[data-steps]', bottom); if (sc) sc.scrollTop = sc.scrollHeight;
        refreshMacroInfo(); return;
      }
      const seg = e.target.closest('[data-ttype] button');
      if (seg) {
        const mm = get(); mm.triggerType = seg.dataset.v;
        if (mm.triggerType === 'key' && mm.mode === 'held') mm.mode = 'once';
        save(true); renderMain(); return;
      }
      const kb = e.target.closest('[data-keybox]');
      if (kb) {
        const mm = get();
        if (mm.triggerType === 'mouse') {
          const order = ['X1', 'X2', 'M']; mm.button = order[(order.indexOf(mm.button) + 1) % order.length];
          save(true); renderMain();
        } else {
          kb.classList.add('cap');
          captureHotkey(kb, (acc) => { kb.classList.remove('cap'); if (acc != null) { get().hotkey = acc; save(true); } renderMain(); });
        }
        return;
      }
      if (e.target.closest('[data-rec]')) { toggleRecord(get, def.key); return; }
      if (e.target.closest('[data-clear]')) { if (get().steps.length && confirmBox('¿Vaciar todos los pasos?')) { get().steps = []; save(true); drawTab(); refreshMacroInfo(); } return; }
      if (e.target.closest('[data-test]')) { save(true); setTimeout(() => countdown(3, () => api.testRun('macro', id).then((ok) => { if (!ok) toast('No se pudo ejecutar (¿motor activo y con pasos?)', 'alert'); })), 250); return; }
      if (e.target.closest('[data-del]')) { if (!confirmBox('¿Eliminar la macro "' + get().name + '"?')) return; prof().macros = prof().macros.filter((x) => x.id !== id); sel = prof().macros.length ? 'macro:' + prof().macros[0].id : null; save(true); renderNav(); renderMain(); }
    });
    bottom.addEventListener('change', (e) => {
      if (e.target.matches('[data-mode]')) { get().mode = e.target.value; save(true); refreshMacroInfo(); }
      if (e.target.matches('[data-s="block"]')) { get().block = e.target.checked; save(true); }
      if (e.target.matches('[data-s="recwait"]')) { recOpts.waits = e.target.checked; saveRecOpts(); }
      const t = e.target.closest('[data-toggle]'); if (t) setEnabled(t.dataset.toggle, t.checked);
    });
    bottom.addEventListener('input', (e) => {
      if (e.target.matches('[data-name]')) { get().name = e.target.value; save(); refreshMacroInfo(); }
      if (e.target.matches('[data-r="recfix"]')) {
        recOpts.fixed = +e.target.value; saveRecOpts();
        e.target.style.setProperty('--p', (recOpts.fixed / 500) * 100 + '%');
        const o = bottom.querySelector('[data-out="recfix"]'); if (o) o.textContent = recOpts.fixed + ' ms';
      }
    });
  }

  function bindAssign(bottom) {
    const a = $('.bp.assign', bottom);
    a.addEventListener('click', (e) => {
      if (e.target.closest('[data-add]')) { addItem('macro'); return; }
      const r = e.target.closest('[data-key]'); if (r) { sel = r.dataset.key; renderMain(); }
    });
  }

  function refreshMacroInfo() {
    const m = sel && prof().macros.find((x) => 'macro:' + x.id === sel);
    if (!m) return;
    document.querySelectorAll(`.mrow[data-key="${CSS.escape(sel)}"] .nm`).forEach((n) => { n.textContent = m.name; });
    document.querySelectorAll(`.litem[data-key="${CSS.escape(sel)}"] .nm`).forEach((n) => { n.textContent = m.name; });
    document.querySelectorAll(`.tile[data-key="${CSS.escape(sel)}"] small`).forEach((n) => { n.textContent = m.name; });
    const ri = $('[data-rinfo]'); if (ri && !recording) ri.textContent = m.steps.length + ' pasos · ● graba teclas y clics de cualquier programa';
  }

  let recOpts = { waits: true, fixed: 30 };
  try { recOpts = Object.assign(recOpts, JSON.parse(localStorage.getItem('fpsmouse.rec')) || {}); } catch {}
  function saveRecOpts() { try { localStorage.setItem('fpsmouse.rec', JSON.stringify(recOpts)); } catch {} }

  async function toggleRecord(get, key) {
    if (!recording) {
      const ok = await api.record(true);
      if (!ok) { toast('El motor de entrada no está disponible para grabar', 'alert'); return; }
      recEvents = []; recording = true; recordTarget = get;
      const ri = $('[data-rinfo]'); if (ri) { ri.textContent = '● GRABANDO… pulsa ■ para terminar'; ri.classList.add('live'); }
      const rb = $('[data-rec]'); if (rb) rb.classList.add('on');
      return;
    }
    await api.record(false);
    recording = false;
    // Quitar el clic con el que se detuvo la grabación (últimos eventos del botón izquierdo)
    while (recEvents.length && recEvents[recEvents.length - 1].dev === 'm' && recEvents[recEvents.length - 1].code === 0) recEvents.pop();
    const steps = eventsToSteps(recEvents);
    if (steps.length) { get().steps.push(...steps); save(true); toast('Grabados ' + steps.length + ' pasos', 'check'); }
    else toast('No se grabó nada', 'info');
    macroTab = 'rec'; renderPanel();
  }
  let recordTarget = null;

  const VK_LABEL = (vk) => {
    if (vk >= 65 && vk <= 90) return String.fromCharCode(vk);
    if (vk >= 48 && vk <= 57) return String(vk - 48);
    if (vk >= 112 && vk <= 135) return 'F' + (vk - 111);
    if (vk >= 96 && vk <= 105) return 'Num' + (vk - 96);
    const n = Object.entries(VK).find(([, v]) => v === vk);
    return n ? n[0].replace('Left', ' Izq').replace('Right', ' Der').replace('Arrow', 'Flecha ') : 'VK ' + vk;
  };
  const BTN_BY_CODE = ['L', 'R', 'M', 'X1', 'X2'];

  function eventsToSteps(evs) {
    const out = [];
    let lastT = null;
    const pushWait = (t) => {
      if (lastT == null) { lastT = t; return; }
      const ms = recOpts.waits ? Math.max(0, Math.round(t - lastT)) : recOpts.fixed;
      if (ms > 0) out.push({ t: 'wait', ms: Math.min(ms, 600000) });
      lastT = t;
    };
    const held = new Set();
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      const id = e.dev + e.code;
      if (!e.down && !held.has(id)) continue; // soltar sin presionar (p. ej. el clic que inició la grabación)
      if (e.down) held.add(id); else held.delete(id);
      pushWait(e.t);
      if (e.dev === 'm') {
        const b = BTN_BY_CODE[e.code] || 'L';
        // bajar+soltar seguidos -> un clic
        const n = evs[i + 1];
        if (e.down && n && n.dev === 'm' && n.code === e.code && !n.down && n.t - e.t < 250) { out.push({ t: 'click', b }); lastT = n.t; held.delete(id); i++; continue; }
        out.push({ t: e.down ? 'down' : 'up', b });
      } else {
        const n = evs[i + 1];
        if (e.down && n && n.dev === 'k' && n.code === e.code && !n.down && n.t - e.t < 250) { out.push({ t: 'key', vk: e.code, label: VK_LABEL(e.code) }); lastT = n.t; held.delete(id); i++; continue; }
        out.push({ t: e.down ? 'keydown' : 'keyup', vk: e.code, label: VK_LABEL(e.code) });
      }
    }
    return out.slice(0, 200);
  }

  if (api.onRec) api.onRec((ev) => {
    if (!recording) return;
    recEvents.push(ev);
    const ri = $('[data-rinfo]'); if (ri) ri.textContent = '● GRABANDO… ' + recEvents.length + ' eventos · pulsa ■ para terminar';
  });

  // Pequeños constructores de controles
  function about(text) { return `<div class="about">${text}</div>`; }
  function note(text, cls = '', ico = 'info') { return `<div class="note ${cls}">${icon(ico)}<span>${text}</span></div>`; }
  function issueSlot() { return ''; }
  function sec(title, inner) { return `<div class="sec"><div class="sec-t">${title}</div>${inner}</div>`; }
  function adv(inner) { return `<details class="adv"><summary>${icon('chev')} OPCIONES AVANZADAS</summary><div class="in">${inner}</div></details>`; }
  function slider(id, label, min, max, step, val, fmt, hint) {
    const p = ((val - min) / (max - min)) * 100;
    return `<div class="field"><div class="fl"><label>${label}</label><span class="val" data-out="${id}">${fmt(val)}</span></div>
      <input type="range" data-r="${id}" min="${min}" max="${max}" step="${step}" value="${val}" style="--p:${p}%">
      ${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
  }
  function swField(id, label, val, hint) {
    return `<div class="field"><div class="fl"><label>${label}</label><label class="sw"><input type="checkbox" data-s="${id}" ${val ? 'checked' : ''}><span></span></label></div>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
  }
  function segField(id, label, opts, val, hint) {
    return `<div class="field"><div class="fl"><label>${label}</label></div><div class="seg" data-g="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(val) ? 'on' : ''}">${l}</button>`).join('')}</div>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
  }
  function hkField(id, label, val, hint) {
    return `<div class="field"><div class="fl"><label>${label}</label><button class="hk ${val ? '' : 'empty'}" data-hk="${id}">${esc(val || 'Asignar')}</button></div>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
  }

  // Enlaza controles a un objeto (obtenido con get())
  function bindControls(root, get, map, after) {
    root.addEventListener('input', (e) => {
      const r = e.target.closest('[data-r]');
      if (!r) return;
      const def = map[r.dataset.r]; if (!def) return;
      const v = +r.value;
      get()[def.k] = v;
      r.style.setProperty('--p', ((v - r.min) / (r.max - r.min)) * 100 + '%');
      const out = root.querySelector(`[data-out="${r.dataset.r}"]`);
      if (out) out.textContent = def.fmt(v);
      save(); after && after();
    });
    root.addEventListener('change', (e) => {
      const s = e.target.closest('[data-s]');
      if (s && map[s.dataset.s]) { get()[map[s.dataset.s].k] = s.checked; save(true); after && after(); }
    });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-g] button');
      if (b) {
        const g = b.closest('[data-g]'); const def = map[g.dataset.g]; if (!def) return;
        g.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        const v = b.dataset.v; get()[def.k] = def.num ? +v : v;
        save(true); after && after(def.k);
      }
      const h = e.target.closest('[data-hk]');
      if (h && map[h.dataset.hk]) {
        captureHotkey(h, (acc) => { if (acc != null) { get()[map[h.dataset.hk].k] = acc; save(true); after && after(); } });
      }
    });
  }

  function resetBtn(foot, key, extra) {
    foot.innerHTML = `<button class="btn ghost" data-reset>${icon('reset')} Restaurar valores predeterminados</button>${extra || ''}`;
    foot.querySelector('[data-reset]').onclick = () => {
      const d = clone(S.defaults[key]);
      d.enabled = prof()[key].enabled;
      const preset = (S.presets[draftId] || {})[key];
      if (preset) Object.assign(d, preset);
      prof()[key] = d;
      save(true); renderPanel(); toast('Valores restaurados', 'reset');
    };
  }

  const builders = {
    // ----- Sensibilidad -----
    sensitivity(body, foot) {
      const s = prof().sensitivity, sn = prof().sniper;
      const mult = (v) => v + ' · ' + (SPEED_MULT[v] >= 1 ? SPEED_MULT[v].toFixed(2) : SPEED_MULT[v].toFixed(3)) + 'x';
      body.innerHTML = about('Aplica a Windows la sensibilidad de este perfil mientras está activo. Al apagarlo, cambiar a un perfil sin esta opción o cerrar FPSmouse, se restaura la configuración original.')
        + issueSlot('sensitivity') + note(ENGINE_NOTE)
        + sec('Puntero', slider('speed', 'Sensibilidad', 1, 20, 1, s.speed, mult, '10 = 1:1 (sin escalar), lo ideal para juegos. Para cambiar el DPI usa el Panel del mouse.')
          + swField('precision', 'Mejorar precisión del puntero', s.precision, 'Es la aceleración de Windows. Para jugar se recomienda apagarla.'))
        + sec('Rueda y clic', slider('scroll', 'Líneas por giro de rueda', 1, 20, 1, s.scroll, (v) => v)
          + slider('dbl', 'Velocidad de doble clic', 200, 900, 10, s.doubleClick, (v) => v + ' ms', 'Menos ms = hay que hacer doble clic más rápido.'))
        + sec('Botón sniper', `<div class="field"><div class="fl"><label>Bajar sensibilidad al mantener un botón</label><label class="sw"><input type="checkbox" data-sniper-on ${sn.enabled ? 'checked' : ''}><span></span></label></div>
            <div class="hint">Mientras mantienes el botón, la sensibilidad baja; al soltarlo vuelve. El botón no hace su acción normal.</div></div>
            <div data-sniper>${segField('strig', 'Botón', [['M', 'Central'], ['X1', 'Lateral 1'], ['X2', 'Lateral 2']], sn.trigger)}
            ${slider('sspeed', 'Sensibilidad mientras se mantiene', 1, 20, 1, sn.speed, mult)}</div>`)
        + adv(calculator());
      const sensMap = { speed: { k: 'speed', fmt: mult }, precision: { k: 'precision' }, scroll: { k: 'scroll', fmt: (v) => v }, dbl: { k: 'doubleClick', fmt: (v) => v + ' ms' } };
      bindControls(body, () => prof().sensitivity, sensMap);
      bindControls($('[data-sniper]', body), () => prof().sniper, { strig: { k: 'trigger' }, sspeed: { k: 'speed', fmt: mult } });
      body.querySelector('[data-sniper-on]').addEventListener('change', (e) => { prof().sniper.enabled = e.target.checked; save(true); });
      bindCalculator(body);
      foot.innerHTML = `<button class="btn ghost" data-reset>${icon('reset')} Restaurar valores predeterminados</button>`;
      foot.querySelector('[data-reset]').onclick = () => {
        const p = prof();
        p.sensitivity = Object.assign(clone(S.defaults.sensitivity), (S.presets[draftId] || {}).sensitivity || {}, { enabled: p.sensitivity.enabled });
        p.sniper = Object.assign(clone(S.defaults.sniper), { enabled: p.sniper.enabled });
        save(true); renderPanel(); toast('Valores restaurados', 'reset');
      };
    },

    // ----- Mira -----
    crosshair(body, foot) {
      const c = prof().crosshair;
      const COLORS = ['#ff8a2a', '#3dff8a', '#00e5ff', '#ffffff', '#ff3b3b', '#ffe600', '#ff4dff'];
      const px = (v) => v + ' px';
      body.innerHTML = about('Dibuja una mira fija en el centro de la pantalla, encima de cualquier ventana. No interfiere con el mouse ni con los clics.')
        + issueSlot('crosshair')
        + `<div class="xh-preview" data-bg="0"><canvas></canvas><div class="bgs"><button data-bgi="0" style="background:linear-gradient(#5f7a8c,#6b5a45)"></button><button data-bgi="1" style="background:#111"></button><button data-bgi="2" style="background:#ddd"></button></div></div>`
        + `<div class="field" data-full><div class="fl"><label>Estilos rápidos</label><span class="hint">un clic y queda en pantalla</span></div><div class="row2" data-presets>${XH_PRESETS.map((p, i) => `<button class="btn sm" data-preset="${i}" title="${esc(p.name)}" style="padding:3px"><canvas width="44" height="44" style="width:44px;height:44px;border-radius:5px;background:#2b3a44"></canvas></button>`).join('')}</div></div>`
        + segField('shape', 'Tipo de mira', [['cross', 'Cruz'], ['t', 'T'], ['dot', 'Punto'], ['circle', 'Círculo'], ['crosscircle', 'Cruz + círculo'], ['x', 'X'], ['chevron', 'Chevron'], ['square', 'Cuadro'], ['diamond', 'Rombo']], c.shape)
        + `<div class="field"><div class="fl"><label>Color</label><input type="color" data-color value="${c.color}"></div><div class="swatches">${COLORS.map((col) => `<button data-sw="${col}" style="background:${col}" class="${col === c.color ? 'on' : ''}"></button>`).join('')}</div></div>`
        + slider('size', 'Largo', 1, 60, 1, c.size, px) + slider('thickness', 'Grosor', 1, 12, 1, c.thickness, px)
        + slider('gap', 'Separación', 0, 40, 1, c.gap, px) + slider('opacity', 'Opacidad', 10, 100, 1, c.opacity, (v) => v + '%')
        + swField('outline', 'Contorno', c.outline) + swField('dot', 'Punto central', c.dot)
        + hkField('hotkey', 'Atajo mostrar/ocultar', c.hotkey)
        + note('Se ve sobre juegos en modo ventana o pantalla completa sin bordes. En pantalla completa exclusiva Windows no permite superponer ventanas.')
        + adv(`<div class="field"><div class="fl"><label>Color del contorno</label><input type="color" data-ocolor value="${c.outlineColor}"></div></div>`
          + slider('ox', 'Desplazamiento horizontal', -200, 200, 1, c.offsetX, px) + slider('oy', 'Desplazamiento vertical', -200, 200, 1, c.offsetY, px));
      const cv = $('.xh-preview canvas', body);
      const draw = () => {
        const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
        cv.width = r.width * dpr; cv.height = r.height * dpr;
        const ctx = cv.getContext('2d');
        window.drawCrosshair(ctx, cv.width / 2, cv.height / 2, prof().crosshair, dpr * 1.6);
      };
      const map = { shape: { k: 'shape' }, size: { k: 'size', fmt: px }, thickness: { k: 'thickness', fmt: px }, gap: { k: 'gap', fmt: px }, opacity: { k: 'opacity', fmt: (v) => v + '%' }, outline: { k: 'outline' }, dot: { k: 'dot' }, hotkey: { k: 'hotkey' }, ox: { k: 'offsetX', fmt: px }, oy: { k: 'offsetY', fmt: px } };
      bindControls(body, () => prof().crosshair, map, draw);
      body.addEventListener('input', (e) => {
        if (e.target.matches('[data-color]')) { prof().crosshair.color = e.target.value; body.querySelectorAll('[data-sw]').forEach((b) => b.classList.remove('on')); save(); draw(); }
        if (e.target.matches('[data-ocolor]')) { prof().crosshair.outlineColor = e.target.value; save(); draw(); }
      });
      body.addEventListener('click', (e) => {
        const sw = e.target.closest('[data-sw]');
        if (sw) { prof().crosshair.color = sw.dataset.sw; $('[data-color]', body).value = sw.dataset.sw; body.querySelectorAll('[data-sw]').forEach((b) => b.classList.toggle('on', b === sw)); save(true); draw(); }
        const bgi = e.target.closest('[data-bgi]');
        if (bgi) { const bgs = ['linear-gradient(180deg,#5f7a8c 0%,#a7b6bd 45%,#6b5a45 46%,#4a3d30 100%)', '#111', '#ddd']; $('.xh-preview', body).style.background = bgs[+bgi.dataset.bgi]; }
      });
      body.querySelectorAll('[data-preset]').forEach((b) => {
        const p = XH_PRESETS[+b.dataset.preset];
        const cv2 = b.querySelector('canvas');
        window.drawCrosshair(cv2.getContext('2d'), 22, 22, Object.assign({}, S.defaults.crosshair, p.cfg), 1);
        b.onclick = () => {
          const cur = prof().crosshair;
          prof().crosshair = Object.assign({}, cur, S.defaults.crosshair, p.cfg, { enabled: true, hotkey: cur.hotkey });
          save(true); renderPanel(); renderNav(); toast('Mira "' + p.name + '" en pantalla', 'crosshair');
        };
      });
      requestAnimationFrame(draw);
      resetBtn(foot, 'crosshair');
    },

    // ----- Auto clicker -----
    autoclicker(body, foot) {
      const a = prof().autoclicker;
      body.innerHTML = about('Hace clics automáticos con el botón y la velocidad que elijas. Pulsa el atajo para empezar y otra vez para parar; funciona aunque FPSmouse esté en segundo plano.')
        + issueSlot('autoclicker') + note(ENGINE_NOTE) + note(FAIR_NOTE, 'warn', 'alert')
        + hkField('hotkey', 'Atajo iniciar/detener', a.hotkey)
        + segField('button', 'Botón', [['L', 'Izquierdo'], ['R', 'Derecho'], ['M', 'Central']], a.button)
        + slider('cps', 'Clics por segundo', 1, 50, 1, a.cps, (v) => v + ' CPS')
        + `<div class="field"><div class="fl"><label>Probar</label><button class="btn sm" data-auto-btn></button></div>
            <div class="test-zone" data-zone><div><b data-zcps>0.0</b>Deja el cursor aquí: se cuentan los clics que recibe esta zona</div></div></div>`
        + adv(`<div class="field"><div class="fl"><label>Límite de clics</label><input class="inp" type="number" min="0" max="1000000" data-limit value="${a.limit}"></div><div class="hint">0 = sin límite. Al llegar al límite se detiene solo.</div></div>`
          + slider('hold', 'Duración de cada clic', 1, 60, 1, a.hold, (v) => v + ' ms', 'Algunos juegos necesitan clics más largos para registrarlos.'));
      bindControls(body, () => prof().autoclicker, { hotkey: { k: 'hotkey' }, button: { k: 'button' }, cps: { k: 'cps', fmt: (v) => v + ' CPS' }, hold: { k: 'hold', fmt: (v) => v + ' ms' } });
      body.addEventListener('change', (e) => { if (e.target.matches('[data-limit]')) { prof().autoclicker.limit = Math.max(0, Math.round(+e.target.value || 0)); save(true); } });
      body.querySelector('[data-auto-btn]').onclick = () => {
        if (!isOn('autoclicker')) { toast('Primero activa el Auto Clicker', 'alert'); return; }
        if (S.runtime.auto) api.toggleAuto();
        else countdown(3, () => api.toggleAuto());
      };
      // Zona de prueba: mide CPS reales recibidos
      const times = [];
      const zone = $('[data-zone]', body), out = $('[data-zcps]', body);
      zone.addEventListener('mousedown', () => { const now = performance.now(); times.push(now); while (times.length && times[0] < now - 1000) times.shift(); out.textContent = times.length.toFixed(1); });
      const zt = setInterval(() => { if (!out.isConnected) { clearInterval(zt); return; } const now = performance.now(); while (times.length && times[0] < now - 1000) times.shift(); out.textContent = times.length.toFixed(1); }, 250);
      resetBtn(foot, 'autoclicker');
    },

    // ----- Rapid fire -----
    rapidfire(body, foot) {
      const r = prof().rapidfire;
      body.innerHTML = about('Mientras mantienes el botón elegido, se envían clics repetidos del botón de salida. Al soltarlo, se detiene al instante.')
        + issueSlot('rapidfire') + note(ENGINE_NOTE) + note(FAIR_NOTE, 'warn', 'alert')
        + segField('trigger', 'Botón que se mantiene', [['M', 'Central'], ['X1', 'Lateral 1'], ['X2', 'Lateral 2']], r.trigger, 'El izquierdo y el derecho no se pueden usar como gatillo para no bloquear tus clics normales.')
        + segField('output', 'Clic que se repite', [['L', 'Izquierdo'], ['R', 'Derecho'], ['M', 'Central']], r.output)
        + slider('cps', 'Velocidad', 1, 50, 1, r.cps, (v) => v + ' CPS')
        + adv(swField('block', 'Bloquear la acción normal del botón', r.block, 'Si lo apagas, el botón también hará lo de siempre (por ejemplo, "atrás" en el navegador).'));
      bindControls(body, () => prof().rapidfire, { trigger: { k: 'trigger' }, output: { k: 'output' }, cps: { k: 'cps', fmt: (v) => v + ' CPS' }, block: { k: 'block' } });
      resetBtn(foot, 'rapidfire');
    },

    // ----- Contador de clics -----
    counter(body, foot) {
      const row = (k, n) => `<div class="kv" style="font-size:12px"><span>${n}</span><b data-cnt="${k}">0</b></div>`;
      const block = (scope, title) => `<div class="field"><div class="fl"><label>${title}</label><b class="val" style="font-size:20px" data-cnt="${scope}-sum">0</b></div>
        ${row(scope + '-0', 'Izquierdo')}${row(scope + '-1', 'Derecho')}${row(scope + '-2', 'Central')}${row(scope + '-3', 'Lateral 1')}${row(scope + '-4', 'Lateral 2')}
        <button class="btn sm ghost" data-resetc="${scope === 'total' ? 'all' : scope}">${icon('reset')} Reiniciar</button></div>`;
      body.innerHTML = about('Cuenta cada clic físico que haces en cualquier programa mientras FPSmouse está abierto. Los clics que hace FPSmouse (Auto Clicker, macros) se cuentan aparte.')
        + `<div class="field"><div class="fl"><label>Ahora</label></div>
            <div style="display:flex;align-items:baseline;gap:10px"><b data-cnt="cps" style="font:600 46px var(--mono);color:var(--accent)">0</b><span style="color:var(--muted)">CPS en vivo</span></div>
            <div class="kv"><span>MEJOR CPS</span><b data-cnt="best">0</b></div>
            <div class="kv"><span>CLICS DE FPSMOUSE (HOY)</span><b data-cnt="auto">0</b></div></div>`
        + block('today', 'Hoy') + block('session', 'Esta sesión') + block('total', 'Total')
        + (S.engine.state !== 'ready' ? note('El contador necesita el motor de entrada de Windows activo.', 'warn', 'alert') : '');
      body.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-resetc]'); if (!b) return;
        const sc = b.dataset.resetc;
        if (sc === 'all' && !confirmBox('¿Borrar todo el historial de clics?')) return;
        S.clicks = await api.resetClicks(sc); paintClicks(); toast('Contador reiniciado', 'reset');
      });
      foot.remove();
      paintClicks();
    },

    // ----- Actividades -----
    activity(body, foot, def) {
      const r = window.Activities.records();
      let rec = '';
      if (def.key === 'aimlab') {
        const games = { cs2: 'CS2', valorant: 'Valorant', fortnite: 'Fortnite', minecraft: 'Minecraft', cod: 'COD', apex: 'Apex', ow2: 'Overwatch 2' };
        const rows = Object.entries(r).filter(([k]) => k.startsWith('aimlab_')).slice(0, 8)
          .map(([k, v]) => { const [, g, m, d] = k.split('_'); return `<span>${games[g] || g} · ${m} · ${d} s: <b>${Number(v).toLocaleString('es-CL')}</b></span>`; });
        rec = `<div class="calc-out">${rows.join('') || '<span>Sin récords todavía.</span>'}</div>`;
      } else if (def.key === 'aimtrainer') rec = `<div class="calc-out"><span>Récord 30 s: <b>${r.flick_30 != null ? r.flick_30 + ' pts' : '—'}</b></span><span>Récord 60 s: <b>${r.flick_60 != null ? r.flick_60 + ' pts' : '—'}</b></span></div>`;
      else if (def.key === 'aimtracking') rec = `<div class="calc-out">${[1, 2, 3].map((v) => `<span>Velocidad ${['', 'lenta', 'media', 'rápida'][v]}: <b>${r['track_' + v] != null ? r['track_' + v] + '%' : '—'}</b></span>`).join('')}</div>`;
      else {
        const mode = { cpstest: 'normal', jitter: 'jitter', butterfly: 'butterfly', drag: 'drag' }[def.key];
        rec = `<div class="calc-out">${[5, 10, 15].map((d) => `<span>${d} s: <b>${r['cps_' + mode + '_' + d] != null ? r['cps_' + mode + '_' + d] + ' CPS' : '—'}</b></span>`).join('')}</div>`;
      }
      const extra = { jitter: 'Técnica: ' + window.Activities.MODES_CPS.jitter.tip, butterfly: 'Técnica: ' + window.Activities.MODES_CPS.butterfly.tip, drag: 'Técnica: ' + window.Activities.MODES_CPS.drag.tip }[def.key];
      body.innerHTML = about(esc(def.desc)) + (extra ? note(esc(extra), '', 'info') : '')
        + sec('Récords', rec)
        + (['jitter', 'butterfly', 'drag'].includes(def.key) ? note('Esto entrena y mide la técnica con tu mano. Si quieres clics automáticos, usa Auto Clicker o Rapid Fire.') : '')
        + `<button class="btn primary" data-go>${icon('play')} Iniciar ${esc(def.name)}</button>`;
      body.querySelector('[data-go]').onclick = () => startActivity(def.key);
      foot.remove();
    },

    // ----- Macros -----
    macro(body, foot, def) {
      const id = def.key.slice(6);
      const get = () => prof().macros.find((x) => x.id === id);
      const m = get();
      const isMouse = m.triggerType === 'mouse';
      body.innerHTML = issueSlot(def.key) + note(ENGINE_NOTE)
        + `<div class="field"><div class="fl"><label>Nombre</label></div><input class="inp" data-name maxlength="40" value="${esc(m.name)}"></div>`
        + sec('Activación', segField('ttype', 'Se activa con', [['mouse', 'Botón del mouse'], ['key', 'Tecla / atajo']], m.triggerType)
          + (isMouse ? segField('button', 'Botón', [['M', 'Central'], ['X1', 'Lateral 1'], ['X2', 'Lateral 2']], m.button) : hkField('hotkey', 'Atajo', m.hotkey))
          + segField('mode', 'Modo', isMouse ? [['once', 'Una vez'], ['held', 'Mientras se mantiene'], ['toggle', 'Activar/desactivar']] : [['once', 'Una vez'], ['toggle', 'Activar/desactivar']], m.mode,
            'Una vez: ejecuta la secuencia y termina. Mantener: repite mientras mantienes el botón. Activar/desactivar: repite hasta que lo pulses de nuevo.'))
        + sec('Secuencia', '<div class="steps" data-steps></div>' + `<div class="row2">
            <button class="btn sm" data-addstep="click">${icon('click')} Clic</button>
            <button class="btn sm" data-addstep="wait">${icon('timer')} Espera</button>
            <button class="btn sm" data-addstep="key">${icon('keyboard')} Tecla</button>
            <button class="btn sm" data-addstep="move">${icon('drag')} Mover</button>
            <button class="btn sm" data-addstep="down">Mantener botón</button>
            <button class="btn sm" data-addstep="up">Soltar botón</button></div>`)
        + adv(isMouse ? swField('block', 'Bloquear la acción normal del botón', m.block) : '<div class="hint">Las macros con tecla no bloquean la tecla en otros programas.</div>');
      foot.innerHTML = `<button class="btn danger" data-del>${icon('trash')} Eliminar</button><button class="btn" data-test>${icon('play')} Probar en 3 s</button>`;
      bindControls(body, get, { ttype: { k: 'triggerType' }, button: { k: 'button' }, hotkey: { k: 'hotkey' }, mode: { k: 'mode' }, block: { k: 'block' } }, (k) => {
        if (k === 'triggerType') { const mm = get(); if (mm.triggerType === 'key' && mm.mode === 'held') mm.mode = 'once'; save(true); renderPanel(); }
        refreshCardText(def.key);
      });
      body.querySelector('[data-name]').addEventListener('input', (e) => { get().name = e.target.value; save(); refreshCardText(def.key); });
      renderSteps($('[data-steps]', body), get, def.key);
      body.addEventListener('click', (e) => {
        const a = e.target.closest('[data-addstep]'); if (!a) return;
        const t = a.dataset.addstep;
        const st = { click: { t: 'click', b: 'L' }, wait: { t: 'wait', ms: 100 }, key: { t: 'key', vk: 32, label: 'Space' }, move: { t: 'move', dx: 0, dy: 10 }, down: { t: 'down', b: 'L' }, up: { t: 'up', b: 'L' } }[t];
        get().steps.push(st); save(true); renderSteps($('[data-steps]', body), get, def.key); refreshCardText(def.key);
      });
      foot.querySelector('[data-del]').onclick = () => { if (!confirmBox('¿Eliminar la macro "' + get().name + '"?')) return; prof().macros = prof().macros.filter((x) => x.id !== id); sel = null; save(true); renderMain(); };
      foot.querySelector('[data-test]').onclick = () => { save(true); setTimeout(() => countdown(3, () => api.testRun('macro', id).then((ok) => { if (!ok) toast('No se pudo ejecutar (¿motor activo y con pasos?)', 'alert'); })), 250); };
    },

    // ----- Secuencias -----
    sequence(body, foot, def) {
      const id = def.key.slice(4);
      const get = () => prof().sequences.find((x) => x.id === id);
      const q = get();
      body.innerHTML = issueSlot(def.key) + about('Mueve el cursor a posiciones guardadas y hace clic en cada una. Útil para tareas repetitivas. Pulsa el atajo para iniciar y otra vez para detener.') + note(ENGINE_NOTE)
        + `<div class="field"><div class="fl"><label>Nombre</label></div><input class="inp" data-name maxlength="40" value="${esc(q.name)}"></div>`
        + hkField('hotkey', 'Atajo iniciar/detener', q.hotkey)
        + `<div class="field"><div class="fl"><label>Repeticiones</label><input class="inp" type="number" min="0" max="100000" data-repeat value="${q.repeat}"></div><div class="hint">0 = repetir hasta que pulses el atajo otra vez.</div></div>`
        + sec('Puntos', '<div class="steps" data-points></div>' + `<div class="row2"><button class="btn sm primary" data-capture>${icon('pin')} Capturar posición del cursor (3 s)</button><button class="btn sm" data-addpt>${icon('plus')} Punto manual</button></div>
          <div class="hint">Al capturar, tienes 3 segundos para poner el cursor donde quieras.</div>`);
      foot.innerHTML = `<button class="btn danger" data-del>${icon('trash')} Eliminar</button><button class="btn" data-test>${icon('play')} Probar en 3 s</button>`;
      bindControls(body, get, { hotkey: { k: 'hotkey' } }, () => refreshCardText(def.key));
      body.querySelector('[data-name]').addEventListener('input', (e) => { get().name = e.target.value; save(); refreshCardText(def.key); });
      body.querySelector('[data-repeat]').addEventListener('change', (e) => { get().repeat = Math.max(0, Math.round(+e.target.value || 0)); save(true); refreshCardText(def.key); });
      const list = $('[data-points]', body);
      renderPoints(list, get, def.key);
      body.querySelector('[data-capture]').onclick = () => countdown(3, async () => {
        const p = await api.cursor();
        if (!p) { toast('No se pudo leer el cursor (motor no disponible)', 'alert'); return; }
        get().points.push({ x: p.x, y: p.y, moveMs: 150, action: 'click', wait: 200 });
        save(true); renderPoints(list, get, def.key); refreshCardText(def.key); toast('Punto capturado: ' + p.x + ', ' + p.y, 'pin');
      });
      body.querySelector('[data-addpt]').onclick = () => { get().points.push({ x: 100, y: 100, moveMs: 150, action: 'click', wait: 200 }); save(true); renderPoints(list, get, def.key); refreshCardText(def.key); };
      foot.querySelector('[data-del]').onclick = () => { if (!confirmBox('¿Eliminar la secuencia "' + get().name + '"?')) return; prof().sequences = prof().sequences.filter((x) => x.id !== id); sel = null; save(true); renderMain(); };
      foot.querySelector('[data-test]').onclick = () => { save(true); setTimeout(() => countdown(3, () => api.testRun('sequence', id).then((ok) => { if (!ok) toast('No se pudo ejecutar (¿motor activo y con puntos?)', 'alert'); })), 250); };
    },

    // ----- Atajos -----
    shortcut(body, foot, def) {
      const id = def.key.slice(3);
      const get = () => prof().shortcuts.find((x) => x.id === id);
      const draw = () => {
        const x = get();
        let valueField = '';
        if (x.action === 'profile') valueField = `<div class="field"><div class="fl"><label>Perfil</label><select class="inp" data-val>${S.profiles.map((p) => `<option value="${p.id}" ${p.id === x.value ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div></div>`;
        else if (x.action === 'open') valueField = `<div class="field"><div class="fl"><label>Programa, archivo o carpeta</label></div><input class="inp" data-val placeholder="C:\\Juegos\\juego.exe" value="${esc(x.value)}"></div>`;
        else if (x.action === 'url') valueField = `<div class="field"><div class="fl"><label>Dirección web</label></div><input class="inp" data-val placeholder="https://" value="${esc(x.value)}"></div>`;
        else if (x.action === 'type') valueField = `<div class="field"><div class="fl"><label>Texto a escribir</label></div><input class="inp" data-val maxlength="2000" placeholder="gg wp" value="${esc(x.value)}"><div class="hint">Se escribe en la ventana que tenga el foco.</div></div>`;
        body.innerHTML = issueSlot(def.key)
          + `<div class="field"><div class="fl"><label>Nombre</label></div><input class="inp" data-name maxlength="40" value="${esc(x.name)}"></div>`
          + hkField('hotkey', 'Atajo', x.hotkey, 'Funciona en cualquier programa mientras FPSmouse esté abierto.')
          + `<div class="field"><div class="fl"><label>Acción</label><select class="inp" data-action>
              ${[['toggle-crosshair', 'Mostrar/ocultar mira'], ['toggle-autoclicker', 'Iniciar/detener Auto Clicker'], ['profile', 'Cambiar de perfil'], ['open', 'Abrir programa o archivo'], ['url', 'Abrir página web'], ['type', 'Escribir texto'], ['stop-all', 'Detener todas las herramientas']]
                .map(([v, l]) => `<option value="${v}" ${v === x.action ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>`
          + valueField
          + (x.action === 'type' ? note(ENGINE_NOTE) : '');
        updateStatuses();
      };
      draw();
      bindControls(body, get, { hotkey: { k: 'hotkey' } }, () => refreshCardText(def.key));
      body.addEventListener('input', (e) => {
        if (e.target.matches('[data-name]')) { get().name = e.target.value; save(); refreshCardText(def.key); }
        if (e.target.matches('input[data-val]')) { get().value = e.target.value; save(); refreshCardText(def.key); }
      });
      body.addEventListener('change', (e) => {
        if (e.target.matches('[data-action]')) {
          const x = get(); x.action = e.target.value; x.value = x.action === 'profile' ? S.store.active : '';
          save(true); draw(); refreshCardText(def.key);
        }
        if (e.target.matches('select[data-val]')) { get().value = e.target.value; save(true); refreshCardText(def.key); }
      });
      foot.innerHTML = `<button class="btn danger" data-del>${icon('trash')} Eliminar</button>`;
      foot.querySelector('[data-del]').onclick = () => { if (!confirmBox('¿Eliminar el atajo "' + get().name + '"?')) return; prof().shortcuts = prof().shortcuts.filter((y) => y.id !== id); sel = null; save(true); renderMain(); };
    },
  };

  function refreshCardText(key) {
    const def = toolDef(key); if (!def) return;
    const c = document.querySelector(`.card[data-key="${CSS.escape(key)}"]`);
    if (c) { $('h3', c).textContent = def.name; $('.desc', c).textContent = def.desc; }
    const h = $('.panel-head h2'); if (h) h.textContent = def.name;
  }

  // ---------- Editor de pasos de macro ----------
  function renderSteps(root, get, key) {
    const steps = get().steps;
    if (!steps.length) { root.innerHTML = '<div class="empty-list">Sin pasos. Agrega clics, esperas o teclas.</div>'; return; }
    const bsel = (v, i) => `<select class="inp" data-f="b" data-i="${i}">${Object.entries(BTN_NAMES).map(([k, n]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
    root.innerHTML = steps.map((s, i) => {
      let f = '';
      const tsel = `<select class="inp" data-f="t" data-i="${i}">${[['click', 'Clic'], ['dclick', 'Doble clic'], ['down', 'Mantener'], ['up', 'Soltar'], ['wait', 'Esperar'], ['key', 'Tecla'], ['keydown', 'Presionar tecla'], ['keyup', 'Soltar tecla'], ['move', 'Mover']].map(([v, l]) => `<option value="${v}" ${v === s.t ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
      if (['click', 'dclick', 'down', 'up'].includes(s.t)) f = bsel(s.b, i);
      if (s.t === 'wait') f = `<input class="inp" type="number" min="0" max="600000" data-f="ms" data-i="${i}" value="${s.ms}"> ms`;
      if (['key', 'keydown', 'keyup'].includes(s.t)) f = `<button class="hk" data-keycap="${i}">${esc(s.label)}</button>`;
      if (s.t === 'move') f = `X <input class="inp" type="number" data-f="dx" data-i="${i}" value="${s.dx}"> Y <input class="inp" type="number" data-f="dy" data-i="${i}" value="${s.dy}">`;
      return `<div class="step"><span class="n">${i + 1}</span><div class="grow">${tsel}${f}</div>
        <button class="x" data-mv="-1" data-i="${i}" title="Subir">${icon('up')}</button><button class="x" data-mv="1" data-i="${i}" title="Bajar">${icon('down')}</button><button class="x" data-rm="${i}" title="Quitar">${icon('x')}</button></div>`;
    }).join('');
    root.onchange = (e) => {
      const f = e.target.dataset.f; if (!f) return;
      const s = get().steps[+e.target.dataset.i];
      if (f === 't') {
        const t = e.target.value; const keep = { t };
        if (['click', 'dclick', 'down', 'up'].includes(t)) keep.b = s.b || 'L';
        if (t === 'wait') keep.ms = s.ms || 100;
        if (['key', 'keydown', 'keyup'].includes(t)) { keep.vk = s.vk || 32; keep.label = s.label || 'Space'; }
        if (t === 'move') { keep.dx = s.dx || 0; keep.dy = s.dy || 0; }
        get().steps[+e.target.dataset.i] = keep;
        save(true); renderSteps(root, get, key); return;
      }
      s[f] = f === 'b' ? e.target.value : Math.round(+e.target.value || 0);
      save(true);
    };
    root.onclick = (e) => {
      const rm = e.target.closest('[data-rm]');
      if (rm) { get().steps.splice(+rm.dataset.rm, 1); save(true); renderSteps(root, get, key); refreshCardText(key); return; }
      const mv = e.target.closest('[data-mv]');
      if (mv) {
        const i = +mv.dataset.i, j = i + +mv.dataset.mv, arr = get().steps;
        if (j < 0 || j >= arr.length) return;
        [arr[i], arr[j]] = [arr[j], arr[i]]; save(true); renderSteps(root, get, key); return;
      }
      const kc = e.target.closest('[data-keycap]');
      if (kc) captureKey(kc, (k) => { if (!k) return; const s = get().steps[+kc.dataset.keycap]; s.vk = k.vk; s.label = k.label; save(true); renderSteps(root, get, key); });
    };
  }

  function renderPoints(root, get, key) {
    const pts = get().points;
    if (!pts.length) { root.innerHTML = '<div class="empty-list">Sin puntos. Captura la posición del cursor para empezar.</div>'; return; }
    root.innerHTML = pts.map((p, i) => `<div class="step"><span class="n">${i + 1}</span><div class="grow">
        X <input class="inp" type="number" data-f="x" data-i="${i}" value="${p.x}"> Y <input class="inp" type="number" data-f="y" data-i="${i}" value="${p.y}">
        <select class="inp" data-f="action" data-i="${i}">${[['click', 'Clic'], ['dclick', 'Doble clic'], ['rclick', 'Clic derecho'], ['move', 'Solo mover']].map(([v, l]) => `<option value="${v}" ${v === p.action ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <span title="Duración del movimiento">${icon('drag')}</span><input class="inp" type="number" min="0" max="10000" data-f="moveMs" data-i="${i}" value="${p.moveMs}">
        <span title="Espera después">${icon('timer')}</span><input class="inp" type="number" min="0" max="600000" data-f="wait" data-i="${i}" value="${p.wait}"></div>
        <button class="x" data-mv="-1" data-i="${i}">${icon('up')}</button><button class="x" data-mv="1" data-i="${i}">${icon('down')}</button><button class="x" data-rm="${i}">${icon('x')}</button></div>`).join('');
    root.onchange = (e) => {
      const f = e.target.dataset.f; if (!f) return;
      const p = get().points[+e.target.dataset.i];
      p[f] = f === 'action' ? e.target.value : Math.round(+e.target.value || 0);
      save(true);
    };
    root.onclick = (e) => {
      const rm = e.target.closest('[data-rm]');
      if (rm) { get().points.splice(+rm.dataset.rm, 1); save(true); renderPoints(root, get, key); refreshCardText(key); return; }
      const mv = e.target.closest('[data-mv]');
      if (mv) { const i = +mv.dataset.i, j = i + +mv.dataset.mv, arr = get().points; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; save(true); renderPoints(root, get, key); }
    };
  }

  // ---------- Calculadora de sensibilidad ----------
  function calculator() {
    let c = {};
    try { c = JSON.parse(localStorage.getItem('fpsmouse.calc')) || {}; } catch {}
    const dpi = c.dpi || 800, game = c.game || 'cs2', sens = c.sens || 1.5, to = c.to || 'valorant';
    const opts = (v) => Object.entries(GAMES).map(([k, [n]]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${n}</option>`).join('');
    return `<div class="sec-t">${icon('calc')} CALCULADORA DE SENSIBILIDAD</div>
      <div class="field" data-calc>
        <div class="fl"><label>DPI del mouse</label><input class="inp" type="number" min="50" max="64000" data-c="dpi" value="${dpi}"></div>
        <div class="fl"><label>Juego</label><select class="inp" data-c="game">${opts(game)}</select></div>
        <div class="fl"><label>Sensibilidad en el juego</label><input class="inp" type="number" step="0.001" min="0.001" data-c="sens" value="${sens}"></div>
        <div class="fl"><label>Convertir a</label><select class="inp" data-c="to">${opts(to)}</select></div>
        <div class="calc-out" data-cout></div>
        <div class="hint">Calcula con la sensibilidad de Windows en 10 y sin aceleración (raw input).</div>
      </div>`;
  }
  function bindCalculator(root) {
    const box = $('[data-calc]', root); if (!box) return;
    const calc = () => {
      const v = {}; box.querySelectorAll('[data-c]').forEach((i) => { v[i.dataset.c] = i.value; });
      try { localStorage.setItem('fpsmouse.calc', JSON.stringify(v)); } catch {}
      const dpi = +v.dpi, sens = +v.sens, yaw = GAMES[v.game][1], yaw2 = GAMES[v.to][1];
      if (!(dpi > 0 && sens > 0)) { $('[data-cout]', box).innerHTML = 'Revisa los valores.'; return; }
      const cm = (360 / (sens * yaw * dpi)) * 2.54;
      const conv = (sens * yaw) / yaw2;
      $('[data-cout]', box).innerHTML = `<span>eDPI: <b>${(dpi * sens).toFixed(0)}</b></span><span>cm/360°: <b>${cm.toFixed(2)} cm</b> (${(cm / 2.54).toFixed(2)} in)</span><span>Equivalente en ${GAMES[v.to][0]}: <b>${conv.toFixed(3)}</b></span>`;
    };
    box.addEventListener('input', calc); box.addEventListener('change', calc); calc();
  }

  // ---------- Captura de atajos ----------
  const CODE_KEY = { Space: 'Space', Tab: 'Tab', Enter: 'Enter', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`', Backslash: '\\', NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec' };
  function accelFromEvent(e) {
    let k = null;
    if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3);
    else if (/^Digit\d$/.test(e.code)) k = e.code.slice(5);
    else if (/^F([1-9]|1\d|2[0-4])$/.test(e.code)) k = e.code;
    else if (/^Numpad\d$/.test(e.code)) k = 'num' + e.code.slice(6);
    else if (CODE_KEY[e.code]) k = CODE_KEY[e.code];
    if (!k) return null;
    const mods = [];
    if (e.ctrlKey) mods.push('Ctrl'); if (e.altKey) mods.push('Alt'); if (e.shiftKey) mods.push('Shift');
    return [...mods, k].join('+');
  }

  function captureHotkey(btn, done) {
    btn.classList.add('cap'); btn.classList.remove('empty');
    const prev = btn.textContent;
    btn.textContent = 'Presiona…';
    api.capture && api.capture(true);
    const onKey = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      if (e.key === 'Escape') { finish(null); btn.textContent = prev; return; }
      if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey && !e.shiftKey) { finish(''); btn.textContent = 'Asignar'; btn.classList.add('empty'); return; }
      const acc = accelFromEvent(e);
      if (!acc) return;
      // Evita teclas sueltas que romperían la escritura normal
      if (!/^(F\d+|num|Insert|Delete|Home|End|PageUp|PageDown|Pause)/.test(acc) && !/\+/.test(acc)) {
        toast('Usa una tecla F, del teclado numérico, o combínala con Ctrl/Alt/Shift', 'alert'); return;
      }
      btn.textContent = acc; finish(acc);
    };
    const finish = (v) => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onAway, true);
      btn.classList.remove('cap');
      api.capture && api.capture(false);
      done(v);
    };
    const onAway = (e) => { if (e.target !== btn) { finish(null); btn.textContent = prev; } };
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => document.addEventListener('mousedown', onAway, true), 0);
  }

  const VK = { Space: 32, Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, Insert: 45, Home: 36, End: 35, PageUp: 33, PageDown: 34, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, ShiftLeft: 160, ShiftRight: 161, ControlLeft: 162, ControlRight: 163, AltLeft: 164, AltRight: 165, CapsLock: 20, Minus: 189, Equal: 187, BracketLeft: 219, BracketRight: 221, Semicolon: 186, Quote: 222, Comma: 188, Period: 190, Slash: 191, Backquote: 192, Backslash: 220 };
  function vkFromEvent(e) {
    if (/^Key[A-Z]$/.test(e.code)) return { vk: e.code.charCodeAt(3), label: e.code.slice(3) };
    if (/^Digit\d$/.test(e.code)) return { vk: 48 + +e.code.slice(5), label: e.code.slice(5) };
    if (/^F(\d+)$/.test(e.code)) { const n = +e.code.slice(1); if (n >= 1 && n <= 24) return { vk: 111 + n, label: e.code }; }
    if (/^Numpad\d$/.test(e.code)) return { vk: 96 + +e.code.slice(6), label: 'Num' + e.code.slice(6) };
    if (VK[e.code]) return { vk: VK[e.code], label: e.code.replace('Left', ' Izq').replace('Right', ' Der').replace('Arrow', 'Flecha ') };
    return null;
  }
  function captureKey(btn, done) {
    btn.classList.add('cap'); const prev = btn.textContent; btn.textContent = 'Presiona…';
    const onKey = (e) => {
      e.preventDefault(); e.stopPropagation();
      const k = vkFromEvent(e);
      document.removeEventListener('keydown', onKey, true);
      btn.classList.remove('cap');
      if (!k) { btn.textContent = prev; toast('Tecla no soportada', 'alert'); done(null); return; }
      btn.textContent = k.label; done(k);
    };
    document.addEventListener('keydown', onKey, true);
  }

  // ---------- Contador en vivo ----------
  function paintClicks() {
    const c = S && S.clicks; if (!c) return;
    const set = (k, v) => document.querySelectorAll(`[data-cnt="${k}"]`).forEach((n) => { n.textContent = v; });
    set('today', fmtN(sum5(c.today))); set('cps', c.cps); set('best', c.best); set('auto', fmtN(c.today[5]));
    for (const sc of ['today', 'session', 'total']) {
      set(sc + '-sum', fmtN(sum5(c[sc])));
      for (let i = 0; i < 5; i++) set(sc + '-' + i, fmtN(c[sc][i]));
    }
    document.querySelectorAll('[data-pilltxt="clickcounter"]').forEach((n) => { n.textContent = fmtN(sum5(c.today)) + ' hoy'; });
  }
  if (api.onClicks) api.onClicks((c) => { if (S) { S.clicks = c; paintClicks(); } });

  // ---------- Inicio ----------
  api.onUpdate((st) => onState(st, true));
  api.state().then((st) => { onState(st); setView(appView); });
  if (api.onView) api.onView((v) => setView(v));
})();
