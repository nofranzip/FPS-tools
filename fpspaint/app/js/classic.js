/* FPSpaint — Modo artista antiguo: interfaz clásica de escritorio (estilo Krita), solo en PC.
   Barra de menús, barra de opciones de herramienta, caja de herramientas fija, paneles acoplados
   siempre visibles y barra de estado. El usuario elige qué paneles ver, el lado y las columnas. */
'use strict';

const CLASSIC = {
  on: store.get('uiMode', 'modern') === 'classic',
  DEF: { left: ['color', 'sizes'], right: ['nav', 'layers', 'brush'], cols: 1, wl: 250, wr: 300 },
  cfg: null,
  TITLES: { color: 'Selector de color', sizes: 'Tamaños rápidos', nav: 'Vista general', layers: 'Capas', brush: 'Pinceles', harm: 'Armonía de color' },
  allowed() { return innerWidth >= 900 && !window.FPSAndroid && !matchMedia('(pointer:coarse)').matches; },
  active() { return document.body.classList.contains('classic'); },
  set(on) { this.on = on; store.set('uiMode', on ? 'classic' : 'modern'); this.apply(); UI.toast(on ? 'Modo artista antiguo activado' : 'Interfaz moderna activada'); UI.renderGalleryMode && UI.renderGalleryMode(); },
  apply() {
    const act = this.on && this.allowed(); document.body.classList.toggle('classic', act);
    const ed = $('#editor'); if (!ed || !$('#panel .sh-body')) return;
    if (act) { this.build(); this.layoutPanel(); this.syncOpts(); this.status(); } else this.restorePanel();
    const L = this.cfg.left.length ? this.cfg.wl : 0, R = this.cfg.right.length ? this.cfg.wr : 0;
    ed.style.setProperty('--krw', (this.cfg.cols === 1 ? 40 : 72) + 'px'); ed.style.setProperty('--kwl', L + 'px'); ed.style.setProperty('--kwr', R + 'px');
    if (doc && !ed.classList.contains('hidden')) { resizeView(); if (act) { UI.refreshLayers(); UI.refreshBrushList(); UI.renderHarm && UI.renderHarm(true); } else if (this._was && document.body.classList.contains('wide')) UI.openPanel(UI.panelTab || 'brush'); this._was = act; }
  },
  sec(k) { if (k === 'sizes' || k === 'nav') return this.extra(k); return $(`.psec[data-s="${k}"]`); },
  extra(k) {
    let s = $(`.kx[data-s="${k}"]`); if (s) return s;
    s = el(`<div class="psec kx" data-s="${k}"></div>`);
    if (k === 'sizes') {
      const g = el('<div class="ksz"></div>');
      for (const v of [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150, 200]) { const d = Math.max(2, Math.min(22, Math.sqrt(v) * 2.2)), b = el(`<button title="${v} px"><span>${v} px</span><i style="width:${d}px;height:${d}px"></i></button>`); b.onclick = () => { setToolSize(v); UI.updDock(); UI.syncPanelSliders(); requestRender(); }; g.appendChild(b); }
      s.appendChild(g);
    } else {
      s.innerHTML = '<canvas class="knav"></canvas><div class="knav-row"><span id="knZ"></span><input type="range" id="knZr" min="-3" max="5" step=".01"><button class="ko-btn" id="knFit" title="Ajustar a pantalla">' + ic('fit') + '</button></div>';
      const cv = $('canvas', s), go = e => { if (!this._nav) return; const r = cv.getBoundingClientRect(), n = this._nav, x = (e.clientX - r.left - n.ox) / n.k, y = (e.clientY - r.top - n.oy) / n.k, q = toScr(x, y); V.x += V.w / 2 - q.x; V.y += V.h / 2 - q.y; requestRender(); };
      cv.onpointerdown = e => { go(e); cv.setPointerCapture(e.pointerId); cv.onpointermove = go; }; cv.onpointerup = () => { cv.onpointermove = null; };
      $('#knZr', s).oninput = e => { const t = Math.pow(2, +e.target.value); zoomAt(t / V.s, V.w / 2, V.h / 2); };
      $('#knFit', s).onclick = () => fitView();
    }
    return s;
  },
  layoutPanel() {
    const ed = $('#editor');
    for (const side of ['left', 'right']) {
      let d = $('#kdock' + side); if (!d) { d = el(`<div class="kdock" id="kdock${side}"></div>`); ed.appendChild(d); }
      for (const k of this.cfg[side]) { const s = this.sec(k); if (!s) continue; if (!s._home && !s.classList.contains('kx')) s._home = s.parentNode; s.dataset.title = this.TITLES[k]; s.classList.add('kon'); d.appendChild(s); }
    }
    for (const k of Object.keys(this.TITLES)) if (!this.cfg.left.includes(k) && !this.cfg.right.includes(k)) { const s = this.sec(k); if (s) { s.classList.remove('kon'); if (s._home) s._home.appendChild(s); else if (s.classList.contains('kx')) s.remove(); } }
    this.navThumb(true);
  },
  restorePanel() { $$('.psec').forEach(s => { s.classList.remove('kon'); if (s._home) s._home.appendChild(s); else if (s.classList.contains('kx')) s.remove(); }); $$('.kdock').forEach(d => d.remove()); },
  /* vista general */
  navThumb(force) {
    const s = $('.kx[data-s="nav"]'); if (!s || !s.isConnected || !doc) return; const cv = $('canvas', s), r = cv.getBoundingClientRect(); if (!r.width) return;
    const W = Math.round(r.width), H = Math.round(r.height); if (cv.width !== W * 2) { cv.width = W * 2; cv.height = H * 2; force = true; }
    const k = Math.min(W / doc.w, H / doc.h), ox = (W - doc.w * k) / 2, oy = (H - doc.h * k) / 2; this._nav = { k, ox, oy };
    if (force || !this._thumb) { const t = mkCanvas(Math.max(1, Math.round(doc.w * k * 2)), Math.max(1, Math.round(doc.h * k * 2))), big = mkCanvas(doc.w, doc.h), bx = big.getContext('2d'); bx.fillStyle = '#fff'; bx.fillRect(0, 0, doc.w, doc.h); drawLayers(bx, FR().layers, {}); const tx = t.getContext('2d'); tx.imageSmoothingQuality = 'high'; tx.drawImage(big, 0, 0, t.width, t.height); this._thumb = t; }
    const c = cv.getContext('2d'); c.setTransform(2, 0, 0, 2, 0, 0); c.clearRect(0, 0, W, H); c.drawImage(this._thumb, ox, oy, doc.w * k, doc.h * k);
    const pts = [[0, 0], [V.w, 0], [V.w, V.h], [0, V.h]].map(([x, y]) => toDoc(x, y)); c.beginPath(); pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](ox + p.x * k, oy + p.y * k)); c.closePath(); c.strokeStyle = '#3daee9'; c.lineWidth = 1.5; c.stroke();
    const z = $('#knZ'), zr = $('#knZr'); if (z) z.textContent = Math.round(V.s * 100) + '%'; if (zr && document.activeElement !== zr) zr.value = Math.log2(V.s);
  },

  /* ---------- barra de menús ---------- */
  MENUS() {
    const L = (a) => () => UI.layerAct(a);
    return [
      ['Archivo', [['Guardar', 'Ctrl+S', () => saveDoc()], ['Exportar…', '', () => UI.openExport()], ['Importar imagen como capa…', '', () => UI.importLayer()], '-', ['Cambiar nombre…', '', async () => { const n = await UI.prompt('Nombre', doc.name); if (n) { doc.name = n; S.dirty = true; this.status(); } }], '-', ['Volver a la galería', '', () => UI.exitEditor()]]],
      ['Editar', [['Deshacer', 'Ctrl+Z', () => undo()], ['Rehacer', 'Ctrl+Y', () => redo()], '-', ['Cortar', 'Ctrl+X', () => SEL.copy(true)], ['Copiar', 'Ctrl+C', () => SEL.copy(false)], ['Pegar', 'Ctrl+V', () => SEL.paste()], '-', ['Mover / cambiar tamaño de capa', 'V', () => UI.setTool('move')]]],
      ['Vista', [['Ajustar a pantalla', '0', () => fitView()], ['Acercar', '+', () => zoomAt(1.25, V.w / 2, V.h / 2)], ['Alejar', '−', () => zoomAt(.8, V.w / 2, V.h / 2)], '-',
        ['Cuadrícula', 'Q', () => UI.toggleQV('grid'), () => QV.grid.get()], ['Rejilla de píxeles', 'W', () => UI.toggleQV('pix'), () => QV.pix.get(), () => doc.pixel], ['Espejo', 'F', () => UI.toggleQV('flip'), () => V.flip], ['Ventana de referencia', 'N', () => UI.toggleQV('ref'), () => REF.on], '-',
        ['Rotar 15° a la izquierda', '', () => rotateView(V.r - Math.PI / 12)], ['Rotar 15° a la derecha', '', () => rotateView(V.r + Math.PI / 12)], ['Enderezar', '', () => rotateView(0)], '-', ['Más opciones de vista…', '', () => UI.openViewOpts()]]],
      ['Imagen', [['Materiales…', '', () => UI.openMaterials()], ['Sombreado automático…', '', () => UI.openAutoShade()], ['Figura 3D…', '', () => FIG.open()], '-', ['Filtros…', '', () => FX.open()], ['Quitar fondo…', '', () => BGX.enter()], '-', ['Marcos de manga…', 'K', () => UI.openFrameMenu()], ['Globos de texto…', '', () => UI.openBalloons()], '-', ['Convertir en animación', '', () => structOp(() => { doc.anim = true; UI.renderTimeline(); fitView(); }), null, () => !doc.anim]]],
      ['Capa', [['Nueva capa', 'Ctrl+Mayús+N', L('add')], ['Nueva carpeta', '', L('folder')], ['Nueva figura 3D…', '', () => FIG.open()], ['Editar figura 3D…', '', () => FIG.open(AL()), null, () => !!AL().fig3d], ['Duplicar capa', '', L('dup')], ['Combinar hacia abajo', '', L('merge')], '-', ['Subir capa', '', L('up')], ['Bajar capa', '', L('down')], '-', ['Voltear horizontal', '', () => UI.flipLayer(true)], ['Voltear vertical', '', () => UI.flipLayer(false)], ['Limpiar capa', '', L('clear')], ['Eliminar capa', '', L('del')], '-', ['Más opciones de capa…', '', () => UI.layerMenu()]]],
      ['Seleccionar', [['Todo', 'Ctrl+A', () => SEL.all()], ['Deseleccionar', 'Ctrl+D', () => SEL.none()], ['Invertir', '', () => SEL.invert()], '-', ['Opciones de selección…', 'M', () => UI.openSelect()]]],
      ['Herramientas', () => TOOLS.map(t => [t[1], t[3], () => t[0] === 'frame' ? UI.openFrameMenu() : UI.setTool(t[0]), () => S.tool === t[0]]).concat(['-', ['Estabilizador y trazo…', '', () => UI.openStab()], ['Regla y simetría…', '', () => UI.openRuler()], ['Asistente IA…', '', () => UI.openAI()]])],
      ['Ajustes', [['Configurar el modo artista antiguo…', '', () => this.settings()], ['Atajos de teclado', '', () => UI.shortcuts()], '-', ['Volver a la interfaz moderna', '', () => this.set(false)]]],
    ];
  },
  build() {
    const ed = $('#editor'); if ($('#kmenu')) { this.renderTools(); return; }
    const bar = el('<div id="kmenu"></div>'); ed.appendChild(bar);
    this.MENUS().forEach(([name], i) => { const b = el(`<button class="km">${name}</button>`); b.onclick = e => { e.stopPropagation(); this.openMenu(i, b); }; b.onmouseenter = () => { if (this._menu) this.openMenu(i, b); }; bar.appendChild(b); });
    bar.appendChild(el('<div style="flex:1"></div>'));
    const mode = el('<button class="km kmode">Interfaz moderna</button>'); mode.onclick = () => this.set(false); bar.appendChild(mode);
    ed.appendChild(el(`<div id="kopts">
      <div class="ko-tool"><span id="koIcon"></span><b id="koName"></b></div><i class="ko-sep"></i>
      <button class="ko-btn" id="koBrush" title="Elegir pincel"></button><i class="ko-sep"></i>
      <label>Tamaño <input type="range" id="koSize" min="0" max="1" step=".001"><span id="koSizeV"></span></label>
      <label>Opacidad <input type="range" id="koOp" min="1" max="100" step="1"><span id="koOpV"></span></label>
      <label>Estabilizador <input type="range" id="koStab" min="0" max="10" step="1"><span id="koStabV"></span></label>
      <div style="flex:1"></div>
      <button class="ko-btn" id="koUndo" title="Deshacer (Ctrl+Z)">${ic('undo')}</button><button class="ko-btn" id="koRedo" title="Rehacer (Ctrl+Y)">${ic('redo')}</button>
    </div>`));
    ed.appendChild(el('<div id="kstat"><span id="ksDoc"></span><span id="ksTool"></span><span id="ksSel"></span><div style="flex:1"></div><span id="ksZoom"></span><span id="ksRot"></span></div>'));
    $('#koSize').oninput = e => { setToolSize(SIZE_T.fromT(+e.target.value)); UI.updDock(); UI.syncPanelSliders(); requestRender(); };
    $('#koOp').oninput = e => { const c = S.cfg[S.tool]; if (c) c.op = Math.max(.01, e.target.value / 100); UI.syncPanelSliders(); this.syncOpts(); };
    $('#koStab').oninput = e => { S.stab = +e.target.value; store.set('stab2', S.stab); UI.syncPanelSliders(); this.syncOpts(); };
    $('#koBrush').onclick = () => { const s = $('.psec[data-s="brush"]'); if (s && s.classList.contains('kon')) { s.scrollIntoView({ block: 'nearest' }); s.classList.add('kflash'); setTimeout(() => s.classList.remove('kflash'), 600); } else UI.openTools(); };
    $('#koUndo').onclick = () => undo(); $('#koRedo').onclick = () => redo();
    addEventListener('pointerdown', e => { if (this._menu && !e.target.closest('.kdrop,.km')) this.closeMenu(); }, true);
    addEventListener('keydown', e => { if (e.key === 'Escape' && this._menu) { this.closeMenu(); e.stopPropagation(); } }, true);
    this.renderTools();
  },
  openMenu(i, btn) {
    this.closeMenu(); let items = this.MENUS()[i][1]; if (typeof items === 'function') items = items(); const d = el('<div class="kdrop"></div>');
    for (const it of items) {
      if (it === '-') { d.appendChild(el('<i class="kd-sep"></i>')); continue; }
      const [t, key, fn, chk, show] = it; if (show && !show()) continue;
      const r = el(`<button class="kd-it"><span class="kd-chk">${chk && chk() ? '✓' : ''}</span><span class="kd-t">${t}</span><span class="kd-k">${key || ''}</span></button>`);
      r.onclick = () => { this.closeMenu(); fn(); this.status(); }; d.appendChild(r);
    }
    const rc = btn.getBoundingClientRect(); d.style.left = rc.left + 'px'; d.style.top = rc.bottom + 'px'; document.body.appendChild(d); btn.classList.add('on'); this._menu = { d, btn };
  },
  closeMenu() { if (!this._menu) return; this._menu.d.remove(); this._menu.btn.classList.remove('on'); this._menu = null; },

  /* caja de herramientas */
  renderTools() {},
  markTool() {},

  syncOpts() {
    if (!this.active() || !$('#kopts')) return; const t = TOOLS.find(x => x[0] === S.tool) || ['', S.tool, 'brush'];
    $('#koIcon').innerHTML = ic(t[2]); $('#koName').textContent = t[1];
    const c = S.cfg[S.tool], hasB = S.tool === 'brush' || S.tool === 'eraser';
    $('#koBrush').style.display = hasB ? '' : 'none'; if (hasB) $('#koBrush').textContent = (BR[c.id] && BR[c.id].name) || 'Pincel';
    const sz = toolSize(), op = toolOp();
    $('#koSize').closest('label').style.display = c && 'op' in c ? '' : 'none'; $('#koOp').closest('label').style.display = c && 'op' in c ? '' : 'none';
    $('#koSize').value = SIZE_T.toT(sz); $('#koSizeV').textContent = sizeFmt(sz) + ' px'; $('#koOp').value = Math.round(op * 100); $('#koOpV').textContent = Math.round(op * 100) + '%';
    $('#koStab').value = S.stab; $('#koStabV').textContent = S.stab ? S.stab : 'No';
    this.markTool(); this.status();
  },
  status() {
    if (!this.active() || !$('#kstat') || !doc) return;
    $('#ksDoc').textContent = doc.name + ' · ' + doc.w + ' × ' + doc.h + ' px' + (doc.pixel ? ' · pixel art' : '');
    const t = TOOLS.find(x => x[0] === S.tool); $('#ksTool').textContent = t ? t[1] : '';
    $('#ksSel').textContent = S.sel ? 'Hay una selección' : ''; $('#ksZoom').textContent = 'Zoom ' + Math.round(V.s * 100) + '%';
    const deg = Math.round(V.r * 180 / Math.PI); $('#ksRot').textContent = (deg ? 'Rotación ' + deg + '°' : '') + (V.flip ? '  · espejo' : '');
  },

  /* ---------- personalizar ---------- */
  settings() {
    UI.sheet('classic', 'Modo artista antiguo', body => {
      body.appendChild(el('<div class="hm-note" style="margin:0 4px 10px">Interfaz clásica de escritorio: menús arriba, herramientas a un lado y paneles fijos. Elige dónde va cada panel; se apilan en el orden en que los pongas.</div>'));
      const box = el('<div class="box"></div>');
      for (const k of Object.keys(this.TITLES)) {
        const cur = this.cfg.left.includes(k) ? 'left' : this.cfg.right.includes(k) ? 'right' : 'off', r = el(`<div class="row"><span class="lbl">${this.TITLES[k]}</span></div>`);
        r.appendChild(Seg([['left', 'Izquierda'], ['right', 'Derecha'], ['off', 'Oculto']], cur, v => { this.cfg.left = this.cfg.left.filter(x => x !== k); this.cfg.right = this.cfg.right.filter(x => x !== k); if (v !== 'off') this.cfg[v].push(k); this.save(); }));
        box.appendChild(r);
      }
      body.appendChild(box);
      body.appendChild(el('<div class="sec-t">Caja de herramientas</div>'));
      body.appendChild(Seg([['1', 'Una columna'], ['2', 'Dos columnas']], String(this.cfg.cols), v => { this.cfg.cols = +v; this.save(); }));
      body.appendChild(SRow('Ancho panel izquierdo', { min: 200, max: 480, value: this.cfg.wl, step: 10, unit: 'px', onInput: v => { this.cfg.wl = Math.round(v); this.save(); } }).el);
      body.appendChild(SRow('Ancho panel derecho', { min: 220, max: 520, value: this.cfg.wr, step: 10, unit: 'px', onInput: v => { this.cfg.wr = Math.round(v); this.save(); } }).el);
      const rb = el('<button class="btn" style="width:100%;margin-top:12px">Restablecer distribución</button>'); rb.onclick = () => { this.cfg = JSON.parse(JSON.stringify(this.DEF)); this.save(); UI.closeSheet('classic'); this.settings(); }; body.appendChild(rb);
      const mb = el('<button class="btn" style="width:100%;margin-top:8px">Volver a la interfaz moderna</button>'); mb.onclick = () => { UI.closeSheet('classic'); this.set(false); }; body.appendChild(mb);
    });
  },
};

/* enganches con la interfaz moderna */
CLASSIC.cfg = Object.assign(JSON.parse(JSON.stringify(CLASSIC.DEF)), store.get('classicCfg2', {}));
CLASSIC.save = function () { store.set('classicCfg2', this.cfg); this.apply(); };
(() => {
  const wrap = (name, after) => { const f = UI[name]; UI[name] = function (...a) { const r = f.apply(this, a); try { after.apply(this, a); } catch (e) { console.warn(e); } return r; }; };
  wrap('updDock', () => CLASSIC.syncOpts());
  wrap('updTool', () => CLASSIC.syncOpts());
  wrap('updZoom', () => CLASSIC.status());
  wrap('onChanged', () => { clearTimeout(CLASSIC._nt); CLASSIC._nt = setTimeout(() => CLASSIC.navThumb(true), 500); });
  wrap('openBgx', () => document.body.classList.add('kbgx')); wrap('closeBgx', () => document.body.classList.remove('kbgx'));
  let lv = ''; const loop = () => { if (CLASSIC.active() && doc) { const k = [V.x, V.y, V.s, V.r, V.flip, V.w].join(); if (k !== lv) { lv = k; CLASSIC.navThumb(); CLASSIC.status(); } } requestAnimationFrame(loop); }; loop();
  wrap('onSel', () => CLASSIC.status());
  wrap('syncPanelSliders', () => CLASSIC.syncOpts());
  wrap('enterEditor', () => CLASSIC.apply());
  wrap('buildEditorChrome', () => { $('#kmenu') && $('#kmenu').remove(); $('#kopts') && $('#kopts').remove(); $('#kstat') && $('#kstat').remove(); CLASSIC.apply(); });
  const oh = UI.renderHarm; UI.renderHarm = function (force) { return oh.call(this, force || (CLASSIC.active() && [...CLASSIC.cfg.left, ...CLASSIC.cfg.right].includes('harm'))); };
  addEventListener('resize', () => { const want = CLASSIC.on && CLASSIC.allowed(); if (want !== CLASSIC.active()) CLASSIC.apply(); });

  /* interruptor en la pantalla principal (solo PC) */
  UI.renderGalleryMode = function () {
    let b = $('#gMode'); const head = $('.g-head'); if (!head) return;
    if (!b) { b = el('<button class="pill-btn" id="gMode" title="Cambia toda la interfaz a una clásica de escritorio"></button>'); head.insertBefore(b, $('#gPixel')); b.onclick = () => CLASSIC.set(!CLASSIC.on); }
    b.style.display = CLASSIC.allowed() ? '' : 'none';
    b.innerHTML = `${ic('brush')} Modo artista antiguo <span class="gm-sw ${CLASSIC.on ? 'on' : ''}"><i></i></span>`;
  };
  UI.renderGalleryMode(); addEventListener('resize', () => UI.renderGalleryMode());
  CLASSIC.apply();
})();
