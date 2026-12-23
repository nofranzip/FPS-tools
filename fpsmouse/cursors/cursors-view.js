// Apartado "Punteros" de FPSmouse: catálogo, mis punteros, crear e importar.
(() => {
  const G = window.CursorGen;
  const icon = window.icon;
  const api = window.cheats;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const svgUrl = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const PREVIEW_ROLES = ['Arrow', 'Hand', 'IBeam', 'Wait'];
  const SIZES = [[32, 'Normal'], [48, 'Grande'], [64, 'Muy grande'], [96, 'Enorme']];

  let root = null, tab = 'catalog', query = '', state = null, busy = false;
  let size = +(localStorage.getItem('fpsmouse.cursorSize') || 32);
  let custom = loadCustom();
  let imgDraft = null;

  function loadCustom() {
    try { return Object.assign({ base: 'fps-naranja', fill: '#ff8a2a', stroke: '#1a0c02', glow: '', accent: '', accent2: '#ffffff', pixel: false, name: 'Mi puntero' }, JSON.parse(localStorage.getItem('fpsmouse.cursorCustom')) || {}); } catch { return { base: 'fps-naranja', fill: '#ff8a2a', stroke: '#1a0c02', glow: '', accent: '', accent2: '#ffffff', pixel: false, name: 'Mi puntero' }; }
  }
  function customStyle() {
    return { id: 'custom', name: custom.name, fill: custom.fill, stroke: custom.stroke, glow: custom.glow || undefined, accent: custom.accent || undefined, accent2: custom.accent2, pixel: custom.pixel };
  }

  async function refresh() { state = await api.cursorsList(); render(); }

  function mount(el) {
    root = el;
    root.onclick = onClick; root.oninput = onInput; root.onchange = onChange;
    root.ondragover = (e) => { if (tab === 'mine') { e.preventDefault(); const z = root.querySelector('.cu-drop'); if (z) z.classList.add('over'); } };
    root.ondragleave = () => { const z = root.querySelector('.cu-drop'); if (z) z.classList.remove('over'); };
    root.ondrop = async (e) => {
      e.preventDefault();
      const paths = [...(e.dataTransfer.files || [])].map((f) => api.pathForFile(f)).filter(Boolean);
      if (paths.length) await doImport(paths);
    };
    root.innerHTML = '<div class="mz-empty">Cargando punteros…</div>';
    refresh();
  }

  function header() {
    const a = state && state.active;
    return `<div class="vw-head"><h1>Punteros</h1><p>Cambia el puntero del mouse de Windows. Funciona en todo el PC, aunque cierres FPSmouse.</p></div>
      <div class="cu-bar">
        <div class="cu-active">${icon('mouse')}<div><small>Puntero en uso</small><b>${a ? esc(a.name) : 'El de Windows'}</b></div></div>
        <div class="cu-size"><span>Tamaño</span><div class="seg">${SIZES.map(([v, l]) => `<button data-size="${v}" class="${v === size ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <div class="grow"></div>
        ${state && state.hasBackup ? `<button class="btn sm" data-restore="prev">${icon('reset')} Volver a los de antes</button>` : ''}
        <button class="btn sm ghost" data-restore="win">Los de Windows</button>
      </div>
      ${state && !state.engine ? `<div class="note warn">${icon('alert')}<span>El motor de FPSmouse no está activo, así que todavía no se pueden aplicar punteros. Puedes verlos, crearlos e importarlos igual.</span></div>` : ''}
      <div class="cu-tabs">${[['catalog', 'search', 'Catálogo'], ['mine', 'layers', 'Mis punteros'], ['create', 'edit', 'Crear']].map(([id, ic, l]) => `<button class="${tab === id ? 'on' : ''}" data-tab="${id}">${icon(ic === 'search' ? 'aim' : ic)} ${l}${id === 'mine' && state ? ` <span class="cnt">${state.packs.length}</span>` : ''}</button>`).join('')}</div>`;
  }

  function previewRow(style) {
    return `<div class="cu-prev">${PREVIEW_ROLES.map((r) => `<img alt="" src="${svgUrl(G.svgFor(style, r, 0.15))}" ${style.pixel ? 'style="image-rendering:pixelated"' : ''}>`).join('')}</div>`;
  }

  function render() {
    if (!root || !root.isConnected || !state) return;
    let body = '';
    const active = state.active ? state.active.id : null;
    if (tab === 'catalog') {
      const q = query.trim().toLowerCase();
      const list = G.CATALOG.filter((s) => !q || (s.name + ' ' + s.tags).toLowerCase().includes(q));
      body = `<div class="cu-search">${icon('aim')}<input class="inp" data-q placeholder="Buscar: neón, pixel, rosa, gamer…" value="${esc(query)}"></div>
        <div class="cu-grid">${list.map((s) => `<div class="cu-card ${active === 'cat_' + s.id ? 'on' : ''}" data-hover="${s.id}">
          ${previewRow(s)}<div class="cu-info"><b>${esc(s.name)}</b><small>${esc(s.tags)}</small></div>
          <div class="cu-acts"><button class="btn sm ${active === 'cat_' + s.id ? '' : 'primary'}" data-use-cat="${s.id}">${active === 'cat_' + s.id ? icon('check') + ' En uso' : 'Usar'}</button>
          <button class="btn sm ghost" data-edit-cat="${s.id}" title="Usar como base para crear el tuyo">${icon('edit')}</button></div></div>`).join('')
          || '<div class="mz-empty">No hay punteros con ese nombre.</div>'}</div>
        <div class="hint" style="margin-top:12px">¿Encontraste un pack en internet (por ejemplo, de tu personaje favorito)? Descárgalo e impórtalo en <b>Mis punteros</b>.</div>`;
    } else if (tab === 'mine') {
      body = `<div class="cu-drop">${icon('plus')}<div><b>Arrastra aquí un pack de punteros</b><span>.zip, .inf, .cur o .ani · o</span></div><button class="btn primary" data-import>${icon('plus')} Importar…</button></div>
        <div class="cu-grid">${state.packs.map((p) => `<div class="cu-card ${active === p.id ? 'on' : ''}">
          <div class="cu-prev" data-mine-prev="${p.id}">${PREVIEW_ROLES.map(() => '<i></i>').join('')}</div>
          <div class="cu-info"><b>${esc(p.name)}</b><small>${Object.keys(p.roles).length} de 15 punteros · ${{ import: 'importado', custom: 'creado por ti', image: 'desde imagen' }[p.source] || ''}</small></div>
          <div class="cu-acts"><button class="btn sm ${active === p.id ? '' : 'primary'}" data-use="${p.id}">${active === p.id ? icon('check') + ' En uso' : 'Usar'}</button>
            <button class="btn sm ghost" data-export="${p.id}" title="Exportar como .zip para compartir">${icon('copy')}</button>
            <button class="btn sm ghost" data-rename="${p.id}" title="Renombrar">${icon('edit')}</button>
            <button class="btn sm ghost danger" data-del="${p.id}" title="Eliminar">${icon('trash')}</button></div></div>`).join('')
          || '<div class="mz-empty">Todavía no tienes punteros propios. Importa un pack o crea uno en la pestaña Crear.</div>'}</div>
        <div class="hint" style="margin-top:12px">Los packs que exportas incluyen un install.inf, así que también se pueden instalar sin FPSmouse (clic derecho → Instalar).</div>`;
    } else {
      const st = customStyle();
      body = `<div class="cu-create">
        <section class="mz-card"><header>${icon('star')}<div><h3>Desde colores</h3><p>Elige una base y cambia los colores.</p></div></header>
          <div class="field"><div class="fl"><label>Base</label><select class="inp" data-c="base">${G.CATALOG.map((s) => `<option value="${s.id}" ${s.id === custom.base ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div></div>
          <div class="cu-colors">
            <label>Relleno<input type="color" data-c="fill" value="${custom.fill}"></label>
            <label>Borde<input type="color" data-c="stroke" value="${custom.stroke}"></label>
            <label>Detalle<input type="color" data-c="accent2" value="${custom.accent2}"></label>
            <label>Brillo neón<input type="color" data-c="glow" value="${custom.glow || '#ff8a2a'}" ${custom.glow ? '' : 'disabled'}><span class="sw"><input type="checkbox" data-c="glowOn" ${custom.glow ? 'checked' : ''}><span></span></span></label>
          </div>
          <div class="field"><div class="fl"><label>Adorno</label></div><div class="seg">${[['', 'Ninguno'], ['heart', 'Corazón'], ['star', 'Estrella'], ['paw', 'Huellita'], ['bolt', 'Rayo']].map(([v, l]) => `<button data-accent="${v}" class="${(custom.accent || '') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
          <div class="st-sw"><span>Estilo pixel (retro)</span><label class="sw"><input type="checkbox" data-c="pixel" ${custom.pixel ? 'checked' : ''}><span></span></label></div>
          <div class="field"><div class="fl"><label>Nombre</label><input class="inp" data-c="name" maxlength="40" value="${esc(custom.name)}"></div></div>
          <div class="cu-all">${G.ROLES.map(([r, n]) => `<div title="${n}"><img alt="" src="${svgUrl(G.svgFor(st, r, 0.15))}" ${st.pixel ? 'style="image-rendering:pixelated"' : ''}><small>${n}</small></div>`).join('')}</div>
          <div class="mz-row"><button class="btn" data-save-custom>${icon('layers')} Guardar en Mis punteros</button><button class="btn primary" data-use-custom>${icon('check')} Guardar y usar</button></div>
        </section>
        <section class="mz-card"><header>${icon('edit')}<div><h3>Desde una imagen</h3><p>PNG, JPG o GIF (se usa el primer cuadro). Mejor con fondo transparente.</p></div></header>
          ${imgDraft ? `<div class="cu-img"><canvas width="192" height="192" data-hot></canvas><div class="hint">Haz clic donde quieres que esté la <b>punta</b> del puntero (el punto naranja).</div></div>
            <div class="field"><div class="fl"><label>Usar como</label></div><div class="cu-roles">${[['Arrow', 'Normal'], ['Hand', 'Enlace'], ['IBeam', 'Texto'], ['Crosshair', 'Precisión'], ['UpArrow', 'Alternativo']].map(([r, n]) => `<label class="cu-chk"><input type="checkbox" data-role="${r}" ${imgDraft.roles.includes(r) ? 'checked' : ''}> ${n}</label>`).join('')}</div>
              <div class="hint">Los demás punteros (ocupado, mover…) quedan como los de Windows.</div></div>
            <div class="field"><div class="fl"><label>Nombre</label><input class="inp" data-img-name maxlength="40" value="${esc(imgDraft.name)}"></div></div>
            <div class="mz-row"><button class="btn ghost" data-img-cancel>Cancelar</button><button class="btn" data-save-img>${icon('layers')} Guardar</button><button class="btn primary" data-use-img>${icon('check')} Guardar y usar</button></div>`
          : `<button class="btn primary mz-big" data-pick-img>${icon('plus')} Elegir imagen…</button>`}
        </section></div>`;
    }
    root.innerHTML = header() + body;
    if (tab === 'mine') paintMine();
    if (tab === 'create' && imgDraft) drawHot();
  }

  async function paintMine() {
    for (const p of state.packs) {
      const box = root.querySelector(`[data-mine-prev="${p.id}"]`); if (!box) continue;
      const roles = PREVIEW_ROLES.map((r) => (p.roles[r] ? r : null));
      const cells = box.querySelectorAll('i');
      roles.forEach(async (r, i) => {
        if (!r) return;
        const bytes = await api.cursorsRead(p.id, r);
        if (!bytes) return;
        try {
          const d = await G.decodeCursor(new Uint8Array(bytes));
          if (d && cells[i]) { const img = new Image(); img.src = d.canvas.toDataURL(); img.alt = ''; cells[i].replaceWith(img); }
        } catch {}
      });
    }
  }

  // Vista previa en vivo: al pasar el mouse por una tarjeta del catálogo, el puntero cambia a ese diseño
  const hoverCache = {};
  async function hoverCursor(card, id) {
    if (!hoverCache[id]) {
      const s = G.CATALOG.find((x) => x.id === id);
      const c = await G.render(s, 'Arrow', 32, 0);
      hoverCache[id] = 'url(' + G.toDataUrl(G.buildCur([{ canvas: c, hx: 4, hy: 2.5 }])) + ') 4 2, auto';
    }
    card.style.cursor = hoverCache[id];
  }

  async function withBusy(label, fn) {
    if (busy) return;
    busy = true;
    window.fpsToast && window.fpsToast(label, 'mouse');
    try { await fn(); } catch (e) { window.fpsToast && window.fpsToast('Error: ' + (e.message || e), 'alert'); }
    busy = false;
  }

  async function applyStyle(style, meta) {
    const files = await G.buildPack(style);
    const plain = {};
    for (const [r, f] of Object.entries(files)) plain[r] = { ext: f.ext, bytes: f.bytes };
    const pack = await api.cursorsSave(meta, plain);
    return pack;
  }

  async function use(id) {
    await api.cursorsApply(id, size);
    await refresh();
    window.fpsToast && window.fpsToast('Puntero aplicado', 'check');
  }

  async function doImport(paths) {
    await withBusy('Importando…', async () => {
      const r = await api.cursorsImport(paths || null);
      if (r.errors && r.errors.length) window.fpsToast && window.fpsToast(r.errors[0], 'alert');
      if (r.packs && r.packs.length) { tab = 'mine'; window.fpsToast && window.fpsToast('Importado: ' + r.packs.map((p) => p.name).join(', '), 'check'); }
      await refresh();
    });
  }

  function drawHot() {
    const c = root.querySelector('[data-hot]'); if (!c || !imgDraft) return;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 192, 192);
    for (let y = 0; y < 192; y += 12) for (let x = 0; x < 192; x += 12) { ctx.fillStyle = ((x + y) / 12) % 2 ? '#2a2b31' : '#1d1e23'; ctx.fillRect(x, y, 12, 12); }
    const im = imgDraft.img, k = Math.min(192 / im.naturalWidth, 192 / im.naturalHeight);
    const w = im.naturalWidth * k, h = im.naturalHeight * k;
    ctx.drawImage(im, 0, 0, w, h);
    imgDraft.box = [w, h];
    const hx = imgDraft.hot[0] * w, hy = imgDraft.hot[1] * h;
    ctx.fillStyle = '#ff8a2a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(hx, hy, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  async function saveImage(andUse) {
    if (!imgDraft.roles.length) { window.fpsToast && window.fpsToast('Elige al menos un uso (por ejemplo, Normal)', 'alert'); return; }
    await withBusy('Creando puntero…', async () => {
      const bytes = await G.curFromImage(imgDraft.img, imgDraft.hot);
      const files = {}; imgDraft.roles.forEach((r) => { files[r] = { ext: 'cur', bytes }; });
      const pack = await api.cursorsSave({ name: imgDraft.name, source: 'image' }, files);
      imgDraft = null;
      if (andUse) await use(pack.id); else { tab = 'mine'; await refresh(); }
    });
  }

  function askName(title, value, done) {
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal"><h3>${esc(title)}</h3><input class="inp" maxlength="40" value="${esc(value)}"><div class="acts"><button class="btn ghost" data-x>Cancelar</button><button class="btn primary" data-ok>Guardar</button></div></div>`;
    document.body.appendChild(bg);
    const inp = bg.querySelector('input'); inp.focus(); inp.select();
    const ok = () => { const v = inp.value.trim(); bg.remove(); if (v) done(v); };
    bg.onclick = (e) => { if (e.target === bg || e.target.closest('[data-x]')) bg.remove(); if (e.target.closest('[data-ok]')) ok(); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') bg.remove(); };
  }

  function saveCustomCfg() { try { localStorage.setItem('fpsmouse.cursorCustom', JSON.stringify(custom)); } catch {} }

  async function onClick(e) {
    const t = (sel) => e.target.closest(sel);
    let b;
    if ((b = t('[data-tab]'))) { tab = b.dataset.tab; render(); return; }
    if ((b = t('[data-size]'))) {
      size = +b.dataset.size; localStorage.setItem('fpsmouse.cursorSize', size);
      if (state.active) await withBusy('Cambiando tamaño…', () => use(state.active.id)); else render();
      return;
    }
    if ((b = t('[data-restore]'))) { await api.cursorsRestore(b.dataset.restore === 'win'); await refresh(); window.fpsToast && window.fpsToast('Punteros restaurados', 'reset'); return; }
    if ((b = t('[data-use-cat]'))) {
      const s = G.CATALOG.find((x) => x.id === b.dataset.useCat);
      await withBusy('Creando "' + s.name + '"…', async () => { const pack = await applyStyle(s, { id: 'cat_' + s.id, name: s.name, source: 'catalog', style: s }); await use(pack.id); });
      return;
    }
    if ((b = t('[data-edit-cat]'))) {
      const s = G.CATALOG.find((x) => x.id === b.dataset.editCat);
      custom = { base: s.id, fill: s.fill || (s.grad ? s.grad[0] : '#ffffff'), stroke: s.stroke, glow: s.glow || '', accent: s.accent || '', accent2: s.accent2 || '#ffffff', pixel: !!s.pixel, name: s.name + ' (mío)' };
      saveCustomCfg(); tab = 'create'; render(); return;
    }
    if ((b = t('[data-use]'))) { await withBusy('Aplicando…', () => use(b.dataset.use)); return; }
    if ((b = t('[data-import]'))) { await doImport(); return; }
    if ((b = t('[data-export]'))) { const p = await api.cursorsExport(b.dataset.export); if (p) window.fpsToast && window.fpsToast('Exportado en ' + p, 'check'); return; }
    if ((b = t('[data-rename]'))) {
      const p = state.packs.find((x) => x.id === b.dataset.rename);
      askName('Renombrar pack', p.name, async (name) => { await api.cursorsRename(p.id, name); await refresh(); });
      return;
    }
    if ((b = t('[data-del]'))) {
      const p = state.packs.find((x) => x.id === b.dataset.del);
      if (window.confirm('¿Eliminar "' + p.name + '"?')) { await api.cursorsDelete(p.id); await refresh(); }
      return;
    }
    if ((b = t('[data-accent]'))) { custom.accent = b.dataset.accent; saveCustomCfg(); render(); return; }
    if (t('[data-save-custom]') || t('[data-use-custom]')) {
      const andUse = !!t('[data-use-custom]');
      await withBusy('Creando puntero…', async () => {
        const pack = await applyStyle(customStyle(), { name: custom.name, source: 'custom', style: customStyle() });
        if (andUse) await use(pack.id); else { tab = 'mine'; await refresh(); }
      });
      return;
    }
    if (t('[data-pick-img]')) {
      try {
        const r = await api.cursorsPickImage(); if (!r) return;
        const url = URL.createObjectURL(new Blob([r.data], { type: r.mime }));
        const img = new Image();
        img.onload = () => { imgDraft = { img, name: r.name, hot: [0, 0], roles: ['Arrow'] }; render(); };
        img.onerror = () => window.fpsToast && window.fpsToast('No se pudo abrir la imagen', 'alert');
        img.src = url;
      } catch (err) { window.fpsToast && window.fpsToast(err.message || String(err), 'alert'); }
      return;
    }
    if ((b = t('[data-hot]'))) {
      const r = b.getBoundingClientRect();
      const x = (e.clientX - r.left) * (192 / r.width), y = (e.clientY - r.top) * (192 / r.height);
      imgDraft.hot = [Math.max(0, Math.min(1, x / imgDraft.box[0])), Math.max(0, Math.min(1, y / imgDraft.box[1]))];
      drawHot(); return;
    }
    if (t('[data-img-cancel]')) { imgDraft = null; render(); return; }
    if (t('[data-save-img]')) { await saveImage(false); return; }
    if (t('[data-use-img]')) { await saveImage(true); return; }
  }

  function onInput(e) {
    const t = e.target;
    if (t.matches('[data-q]')) { query = t.value; const pos = t.selectionStart; render(); const n = root.querySelector('[data-q]'); n.focus(); n.setSelectionRange(pos, pos); return; }
    if (t.matches('[data-c="fill"],[data-c="stroke"],[data-c="accent2"],[data-c="glow"]')) { custom[t.dataset.c] = t.value; saveCustomCfg(); updateCreatePreview(); return; }
    if (t.matches('[data-c="name"]')) { custom.name = t.value; saveCustomCfg(); return; }
    if (t.matches('[data-img-name]')) { imgDraft.name = t.value; }
  }

  function updateCreatePreview() {
    const st = customStyle();
    root.querySelectorAll('.cu-all img').forEach((img, i) => { img.src = svgUrl(G.svgFor(st, G.ROLES[i][0], 0.15)); });
  }

  function onChange(e) {
    const t = e.target;
    if (t.matches('[data-c="base"]')) {
      const s = G.CATALOG.find((x) => x.id === t.value);
      Object.assign(custom, { base: s.id, fill: s.fill || (s.grad ? s.grad[0] : '#ffffff'), stroke: s.stroke, glow: s.glow || '', accent: s.accent || '', accent2: s.accent2 || '#ffffff', pixel: !!s.pixel });
      saveCustomCfg(); render(); return;
    }
    if (t.matches('[data-c="glowOn"]')) { custom.glow = t.checked ? (custom.glow || '#ff8a2a') : ''; saveCustomCfg(); render(); return; }
    if (t.matches('[data-c="pixel"]')) { custom.pixel = t.checked; saveCustomCfg(); render(); return; }
    if (t.matches('[data-role]')) { const r = t.dataset.role; imgDraft.roles = t.checked ? [...new Set([...imgDraft.roles, r])] : imgDraft.roles.filter((x) => x !== r); }
  }

  document.addEventListener('mouseover', (e) => {
    const card = e.target.closest && e.target.closest('[data-hover]');
    if (card && root && root.contains(card)) hoverCursor(card, card.dataset.hover);
  });

  window.CursorsView = { mount };
})();
