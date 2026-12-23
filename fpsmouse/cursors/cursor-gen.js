// Generador de punteros de FPSmouse: dibuja cada tipo de puntero, crea archivos .cur/.ani
// de Windows y lee .cur/.ani para las vistas previas.
(() => {
  // Orden y nombres de los punteros de Windows (claves del registro)
  const ROLES = [
    ['Arrow', 'Normal'], ['Hand', 'Enlace'], ['IBeam', 'Texto'], ['Wait', 'Ocupado'], ['AppStarting', 'En segundo plano'],
    ['Help', 'Ayuda'], ['Crosshair', 'Precisión'], ['No', 'No disponible'], ['NWPen', 'Escritura a mano'],
    ['SizeNS', 'Tamaño vertical'], ['SizeWE', 'Tamaño horizontal'], ['SizeNWSE', 'Diagonal 1'], ['SizeNESW', 'Diagonal 2'],
    ['SizeAll', 'Mover'], ['UpArrow', 'Alternativo'],
  ];
  const ANIMATED = new Set(['Wait', 'AppStarting']);
  const SIZES = [32, 48, 64, 96, 128];

  // ---------- Formas (lienzo de 32x32) ----------
  const ARROW = 'M4 2.5 L4 25 L9.6 19.8 L13.4 28.2 L17.4 26.4 L13.6 18.2 L21 18.2 Z';
  const SMALL_ARROW = 'M3 2 L3 20 L7.4 15.8 L10.4 22.6 L13.6 21.2 L10.6 14.6 L16.6 14.6 Z';
  const HAND = 'M11.2 3.2c0-1.3 1-2.3 2.3-2.3s2.3 1 2.3 2.3v8.6l.9-.2c1.2-.2 2.3.7 2.3 1.9v.6l.7-.1c1.2-.2 2.3.7 2.3 1.9v.8l.4-.1c1.2-.1 2.2.8 2.2 2v5.6c0 3.4-2.8 6.2-6.2 6.2h-3.4c-2 0-3.9-1-5-2.6l-4.1-5.9c-.7-1-.5-2.4.5-3.1 1-.8 2.4-.6 3.1.4l1.5 2.1Z';
  const DOUBLE = 'M16 2 L22 9 L18.2 9 L18.2 23 L22 23 L16 30 L10 23 L13.8 23 L13.8 9 L10 9 Z';
  const MOVE = 'M16 1.5 L20.5 6.5 L17.6 6.5 L17.6 14.4 L25.5 14.4 L25.5 11.5 L30.5 16 L25.5 20.5 L25.5 17.6 L17.6 17.6 L17.6 25.5 L20.5 25.5 L16 30.5 L11.5 25.5 L14.4 25.5 L14.4 17.6 L6.5 17.6 L6.5 20.5 L1.5 16 L6.5 11.5 L6.5 14.4 L14.4 14.4 L14.4 6.5 L11.5 6.5 Z';
  const UP = 'M16 2 L25 13 L19.2 13 L19.2 29 L12.8 29 L12.8 13 L7 13 Z';
  const PEN = 'M3 29 L5 21.5 L21.5 5 C22.7 3.8 24.6 3.8 25.8 5 L27 6.2 C28.2 7.4 28.2 9.3 27 10.5 L10.5 27 Z';
  const ACCENTS = {
    heart: 'M22 21.2c-1.5-1.6-4.2-.6-4.2 1.6 0 2 2.4 3.4 4.2 5 1.8-1.6 4.2-3 4.2-5 0-2.2-2.7-3.2-4.2-1.6z',
    star: 'M22.5 18.6l1.4 2.9 3.2.4-2.3 2.2.6 3.2-2.9-1.5-2.9 1.5.6-3.2-2.3-2.2 3.2-.4z',
    paw: 'M22.6 22.4c-2 0-3.6 1.7-3.6 3.2 0 1.2 1 1.6 1.9 1.6.7 0 1.1-.3 1.7-.3s1 .3 1.7.3c.9 0 1.9-.4 1.9-1.6 0-1.5-1.6-3.2-3.6-3.2zm-3.4-1.2a1.1 1.4 0 1 0 0 .01zm2.2-1.6a1.1 1.4 0 1 0 0 .01zm2.6 0a1.1 1.4 0 1 0 0 .01zm2.2 1.6a1.1 1.4 0 1 0 0 .01z',
    bolt: 'M23.4 17.6l-4 5.6h2.6l-1.2 5 4.4-6.2h-2.7z',
  };

  const HOT = { Arrow: [4, 2.5], Hand: [13.5, 1], IBeam: [16, 16], Wait: [16, 16], AppStarting: [3, 2], Help: [4, 2.5], Crosshair: [16, 16], No: [16, 16], NWPen: [3, 29], SizeNS: [16, 16], SizeWE: [16, 16], SizeNWSE: [16, 16], SizeNESW: [16, 16], SizeAll: [16, 16], UpArrow: [16, 2] };

  // ---------- Catálogo (diseños originales de FPSmouse) ----------
  const CATALOG = [
    { id: 'fps-naranja', name: 'FPS Naranja', tags: 'naranja gamer fps', fill: '#ff8a2a', stroke: '#1a0c02', accent2: '#ffffff' },
    { id: 'clasico', name: 'Clásico limpio', tags: 'blanco simple windows', fill: '#ffffff', stroke: '#111111', accent2: '#ff8a2a' },
    { id: 'noche', name: 'Noche', tags: 'negro oscuro simple', fill: '#111214', stroke: '#ffffff', accent2: '#ff8a2a' },
    { id: 'neon-cian', name: 'Neón cian', tags: 'neon azul brillo gamer', fill: '#0b1a1f', stroke: '#22e6ff', glow: '#22e6ff', accent2: '#22e6ff' },
    { id: 'neon-rosa', name: 'Neón rosa', tags: 'neon rosa brillo', fill: '#1f0b16', stroke: '#ff4da6', glow: '#ff4da6', accent2: '#ff4da6' },
    { id: 'galaxia', name: 'Galaxia', tags: 'morado azul degradado espacio', grad: ['#a855f7', '#3b82f6'], stroke: '#ffffff', accent2: '#ffffff', accent: 'star' },
    { id: 'fuego', name: 'Fuego', tags: 'rojo amarillo degradado', grad: ['#ffd23f', '#ff3b1f'], stroke: '#2b0a00', accent2: '#2b0a00' },
    { id: 'hielo', name: 'Hielo', tags: 'celeste azul frio', grad: ['#e0f7ff', '#5cc8ff'], stroke: '#0a3550', accent2: '#0a3550' },
    { id: 'oro', name: 'Oro', tags: 'dorado amarillo lujo', grad: ['#fff1a8', '#d4a017'], stroke: '#4a3500', accent2: '#4a3500' },
    { id: 'matrix', name: 'Matrix', tags: 'verde hacker negro', fill: '#050805', stroke: '#39ff6a', glow: '#39ff6a', accent2: '#39ff6a' },
    { id: 'rgb', name: 'Gamer RGB', tags: 'arcoiris rgb colores gamer', grad: ['#ff3b3b', '#ffd23f', '#3dff8a', '#3b82f6', '#a855f7'], stroke: '#ffffff', accent2: '#ffffff', accent: 'bolt' },
    { id: 'kawaii', name: 'Pastel kawaii', tags: 'rosa pastel tierno corazon', fill: '#ffc2dc', stroke: '#ffffff', outline2: '#e26aa0', accent: 'heart', accent2: '#ff5c9d' },
    { id: 'menta', name: 'Menta', tags: 'verde pastel suave', fill: '#9ff2cf', stroke: '#13523a', accent2: '#13523a' },
    { id: 'lavanda', name: 'Lavanda', tags: 'morado pastel suave', fill: '#cdb8ff', stroke: '#ffffff', outline2: '#6b4fd1', accent: 'star', accent2: '#6b4fd1' },
    { id: 'gatito', name: 'Huellita', tags: 'gato huella tierno animal', fill: '#ffe3c2', stroke: '#5a3a1e', accent: 'paw', accent2: '#ff8fb1' },
    { id: 'pixel', name: 'Pixel retro', tags: 'pixel retro 8 bits minecraft', fill: '#ffffff', stroke: '#000000', pixel: true, accent2: '#ff3b3b' },
    { id: 'pixel-verde', name: 'Pixel bloque', tags: 'pixel retro verde bloque', fill: '#62d36b', stroke: '#173d1a', pixel: true, accent2: '#173d1a' },
    { id: 'chicle', name: 'Chicle', tags: 'rosa celeste degradado', grad: ['#ff9ad5', '#8ad8ff'], stroke: '#ffffff', outline2: '#5a3d7a', accent2: '#5a3d7a', accent: 'heart' },
  ];

  function esc(s) { return String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])); }

  // SVG de un puntero. frame: 0..1 para los animados.
  function svgFor(style, role, frame) {
    const st = style;
    const fillId = 'g' + Math.random().toString(36).slice(2, 7);
    const defs = [];
    let fill = st.fill || '#ffffff';
    if (st.grad) {
      defs.push(`<linearGradient id="${fillId}" x1="0" y1="0" x2="1" y2="1">${st.grad.map((c, i) => `<stop offset="${i / (st.grad.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`);
      fill = `url(#${fillId})`;
    }
    const stroke = st.stroke || '#000';
    const sw = 1.6;
    const glow = st.glow ? `filter="url(#gl${fillId})"` : '';
    if (st.glow) defs.push(`<filter id="gl${fillId}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.1" result="b"/><feFlood flood-color="${st.glow}"/><feComposite in2="b" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>`);
    const outer = st.outline2 ? (d, extra) => `<path d="${d}" fill="none" stroke="${st.outline2}" stroke-width="${sw + 1.8}" stroke-linejoin="round" ${extra || ''}/>` : () => '';
    const shape = (d, extra) => outer(d, extra) + `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" ${extra || ''} ${glow}/>`;
    const line = (d, w) => (st.outline2 ? `<path d="${d}" fill="none" stroke="${st.outline2}" stroke-width="${w + 3.4}" stroke-linecap="round"/>` : '')
      + `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w + 1.8}" stroke-linecap="round" ${glow}/><path d="${d}" fill="none" stroke="${st.grad ? `url(#${fillId})` : fill}" stroke-width="${w}" stroke-linecap="round"/>`;
    const ring = (cx, cy, r, a0) => {
      const a1 = a0 + Math.PI * 1.35;
      const p = (a) => (cx + r * Math.cos(a)).toFixed(2) + ' ' + (cy + r * Math.sin(a)).toFixed(2);
      const w = Math.max(2, r * 0.26);
      const arc = st.grad ? `url(#${fillId})` : (luma(fill.startsWith('#') ? fill : '#888888') < 60 ? (st.accent2 || '#ff8a2a') : fill);
      const d = `M${p(a0)} A${r} ${r} 0 1 1 ${p(a1)}`;
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${stroke}" stroke-opacity=".35" stroke-width="${w + 1.6}"/>`
        + `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w + 2}" stroke-linecap="round"/>`
        + `<path d="${d}" fill="none" stroke="${arc}" stroke-width="${w}" stroke-linecap="round" ${glow}/>`;
    };
    const accent = st.accent && ACCENTS[st.accent] ? `<path d="${ACCENTS[st.accent]}" fill="${st.accent2 || '#ff5c9d'}" stroke="${stroke === '#ffffff' ? (st.outline2 || '#000') : stroke}" stroke-width=".9"/>` : '';
    let body = '';
    const a = (frame || 0) * Math.PI * 2;
    switch (role) {
      case 'Arrow': body = shape(ARROW) + accent; break;
      case 'Hand': body = shape(HAND); break;
      case 'IBeam': body = line('M11.5 4.5 Q16 5.5 16 8 L16 24 Q16 26.5 11.5 27.5 M20.5 4.5 Q16 5.5 16 8 M20.5 27.5 Q16 26.5 16 24', 1.6); break;
      case 'Wait': body = ring(16, 16, 10, a - Math.PI / 2); break;
      case 'AppStarting': body = shape(SMALL_ARROW) + ring(23, 23, 5.6, a - Math.PI / 2); break;
      case 'Help': body = shape(SMALL_ARROW) + `<circle cx="23" cy="22" r="7" fill="${st.accent2 || '#ff8a2a'}" stroke="${stroke}" stroke-width="1.4"/><text x="23" y="26" font-family="Arial Black,Arial" font-weight="900" font-size="11" text-anchor="middle" fill="${stroke === '#ffffff' ? '#ffffff' : (st.fill && luma(st.accent2 || '#ff8a2a') > 140 ? '#111' : '#fff')}">?</text>`; break;
      case 'Crosshair': body = line('M16 3 L16 12 M16 20 L16 29 M3 16 L12 16 M20 16 L29 16', 1.6) + `<circle cx="16" cy="16" r="1.6" fill="${st.accent2 || stroke}"/>`; break;
      case 'No': body = `<circle cx="16" cy="16" r="11" fill="none" stroke="${stroke}" stroke-width="6.6"/><circle cx="16" cy="16" r="11" fill="none" stroke="${st.grad ? st.grad[0] : (st.accent2 || '#ff3b3b')}" stroke-width="3.8" ${glow}/>` + `<path d="M8.2 23.8 L23.8 8.2" stroke="${stroke}" stroke-width="6.6" stroke-linecap="round"/><path d="M8.2 23.8 L23.8 8.2" stroke="${st.grad ? st.grad[0] : (st.accent2 || '#ff3b3b')}" stroke-width="3.8" stroke-linecap="round"/>`; break;
      case 'NWPen': body = shape(PEN) + `<path d="M3 29 L5 21.5 L10.5 27 Z" fill="${stroke}"/>`; break;
      case 'SizeNS': body = shape(DOUBLE); break;
      case 'SizeWE': body = shape(DOUBLE, 'transform="rotate(90 16 16)"'); break;
      case 'SizeNWSE': body = shape(DOUBLE, 'transform="rotate(-45 16 16)"'); break;
      case 'SizeNESW': body = shape(DOUBLE, 'transform="rotate(45 16 16)"'); break;
      case 'SizeAll': body = shape(MOVE); break;
      case 'UpArrow': body = shape(UP); break;
      default: body = shape(ARROW);
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32"><defs>${defs.join('')}</defs>${body}</svg>`;
  }
  function luma(h) { const n = parseInt(h.slice(1), 16); return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); }

  function loadSvg(svg) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }

  // Dibuja un puntero en un canvas del tamaño pedido
  async function render(style, role, size, frame) {
    const img = await loadSvg(svgFor(style, role, frame));
    const c = document.createElement('canvas'); c.width = c.height = size;
    const ctx = c.getContext('2d');
    if (style.pixel) {
      // Estilo pixel: dibujar pequeño y ampliar sin suavizado
      const low = document.createElement('canvas'); low.width = low.height = 16;
      const lx = low.getContext('2d'); lx.drawImage(img, 0, 0, 16, 16);
      // umbral de transparencia para bordes nítidos
      const id = lx.getImageData(0, 0, 16, 16);
      for (let i = 3; i < id.data.length; i += 4) id.data[i] = id.data[i] > 90 ? 255 : 0;
      lx.putImageData(id, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(low, 0, 0, size, size);
    } else {
      ctx.drawImage(img, 0, 0, size, size);
    }
    return c;
  }

  // ---------- Escritura de .cur y .ani ----------
  // Cada imagen va como DIB de 32 bits (BGRA) + máscara AND: compatible con todas las versiones de Windows.
  function dibFromCanvas(c) {
    const w = c.width, h = c.height;
    const data = c.getContext('2d').getImageData(0, 0, w, h).data;
    const maskRow = Math.ceil(w / 32) * 4;
    const size = 40 + w * h * 4 + maskRow * h;
    const buf = new Uint8Array(size);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, 40, true); dv.setInt32(4, w, true); dv.setInt32(8, h * 2, true);
    dv.setUint16(12, 1, true); dv.setUint16(14, 32, true); dv.setUint32(20, w * h * 4 + maskRow * h, true);
    let o = 40;
    for (let y = h - 1; y >= 0; y--) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        buf[o++] = data[i + 2]; buf[o++] = data[i + 1]; buf[o++] = data[i]; buf[o++] = data[i + 3];
      }
    }
    // Máscara AND en 0 (el canal alfa manda)
    return buf;
  }

  function buildCur(images) {
    // images: [{ canvas, hx, hy }]
    const dibs = images.map((im) => dibFromCanvas(im.canvas));
    const head = 6 + 16 * images.length;
    const total = head + dibs.reduce((a, d) => a + d.length, 0);
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint16(0, 0, true); dv.setUint16(2, 2, true); dv.setUint16(4, images.length, true);
    let off = head;
    images.forEach((im, i) => {
      const e = 6 + i * 16, w = im.canvas.width, h = im.canvas.height;
      out[e] = w >= 256 ? 0 : w; out[e + 1] = h >= 256 ? 0 : h; out[e + 2] = 0; out[e + 3] = 0;
      dv.setUint16(e + 4, Math.round(im.hx), true); dv.setUint16(e + 6, Math.round(im.hy), true);
      dv.setUint32(e + 8, dibs[i].length, true); dv.setUint32(e + 12, off, true);
      out.set(dibs[i], off); off += dibs[i].length;
    });
    return out;
  }

  function buildAni(curFrames, jiffies) {
    // RIFF 'ACON' con 'anih' + LIST 'fram' de cursores
    const enc = (s) => new TextEncoder().encode(s);
    const chunks = [];
    const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); return b; };
    const anih = new Uint8Array(36); const dv = new DataView(anih.buffer);
    dv.setUint32(0, 36, true); dv.setUint32(4, curFrames.length, true); dv.setUint32(8, curFrames.length, true);
    dv.setUint32(28, jiffies, true); dv.setUint32(32, 1, true);
    const frames = [];
    for (const f of curFrames) { frames.push(enc('icon'), u32(f.length), f); if (f.length % 2) frames.push(new Uint8Array(1)); }
    const framLen = frames.reduce((a, b) => a + b.length, 0);
    chunks.push(enc('anih'), u32(36), anih, enc('LIST'), u32(4 + framLen), enc('fram'), ...frames);
    const bodyLen = chunks.reduce((a, b) => a + b.length, 0);
    const parts = [enc('RIFF'), u32(4 + bodyLen), enc('ACON'), ...chunks];
    const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
    let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  // Crea todos los archivos de un estilo: { Arrow: {ext:'cur', bytes}, Wait: {ext:'ani', bytes}, ... }
  async function buildPack(style, onProgress) {
    const files = {};
    let n = 0;
    for (const [role] of ROLES) {
      const [hx, hy] = HOT[role];
      if (ANIMATED.has(role)) {
        const frames = [];
        for (let f = 0; f < 12; f++) {
          const imgs = [];
          for (const s of [32, 48, 64]) imgs.push({ canvas: await render(style, role, s, f / 12), hx: hx * s / 32, hy: hy * s / 32 });
          frames.push(buildCur(imgs));
        }
        files[role] = { ext: 'ani', bytes: buildAni(frames, 4) };
      } else {
        const imgs = [];
        for (const s of SIZES) imgs.push({ canvas: await render(style, role, s, 0), hx: hx * s / 32, hy: hy * s / 32 });
        files[role] = { ext: 'cur', bytes: buildCur(imgs) };
      }
      n++; onProgress && onProgress(n / ROLES.length);
    }
    return files;
  }

  // Puntero desde una imagen del usuario (PNG/JPG/GIF): ajusta a cuadrado y crea .cur multi-tamaño
  async function curFromImage(img, hotspot01) {
    const imgs = [];
    for (const s of SIZES) {
      const c = document.createElement('canvas'); c.width = c.height = s;
      const ctx = c.getContext('2d');
      const k = Math.min(s / img.naturalWidth, s / img.naturalHeight);
      const w = img.naturalWidth * k, h = img.naturalHeight * k;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      imgs.push({ canvas: c, hx: Math.min(s - 1, hotspot01[0] * w), hy: Math.min(s - 1, hotspot01[1] * h) });
    }
    return buildCur(imgs);
  }

  // ---------- Lectura de .cur / .ico / .ani (para vistas previas de packs importados) ----------
  async function decodeCursor(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const tag = String.fromCharCode(u8[0], u8[1], u8[2], u8[3]);
    if (tag === 'RIFF') {
      // primer cuadro de un .ani
      let o = 12;
      while (o + 8 <= u8.length) {
        const id = String.fromCharCode(u8[o], u8[o + 1], u8[o + 2], u8[o + 3]);
        const len = dv.getUint32(o + 4, true);
        if (id === 'LIST') { o += 12; continue; }
        if (id === 'icon') return decodeCursor(u8.subarray(o + 8, o + 8 + len));
        o += 8 + len + (len % 2);
      }
      return null;
    }
    const count = dv.getUint16(4, true);
    if (!count) return null;
    // elegir la imagen más grande hasta 64
    let best = 0, bestW = 0;
    for (let i = 0; i < count; i++) {
      const w = u8[6 + i * 16] || 256;
      if ((w > bestW && w <= 64) || (bestW === 0)) { best = i; bestW = w; }
    }
    const e = 6 + best * 16;
    const hx = dv.getUint16(e + 4, true), hy = dv.getUint16(e + 6, true);
    const len = dv.getUint32(e + 8, true), off = dv.getUint32(e + 12, true);
    const img = u8.subarray(off, off + len);
    if (img[0] === 0x89 && img[1] === 0x50) {
      const bmp = await createImageBitmap(new Blob([img], { type: 'image/png' }));
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0);
      return { canvas: c, hx, hy };
    }
    const idv = new DataView(img.buffer, img.byteOffset, img.byteLength);
    const w = idv.getInt32(4, true), h = Math.abs(idv.getInt32(8, true)) / 2, bpp = idv.getUint16(14, true);
    const hsz = idv.getUint32(0, true);
    const palN = bpp <= 8 ? (idv.getUint32(32, true) || (1 << bpp)) : 0;
    const palOff = hsz;
    const pix = palOff + palN * 4;
    const rowBytes = Math.ceil((w * bpp) / 32) * 4;
    const maskOff = pix + rowBytes * h, maskRow = Math.ceil(w / 32) * 4;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); const out = ctx.createImageData(w, h);
    let hasAlpha = false;
    for (let y = 0; y < h; y++) {
      const sy = h - 1 - y;
      for (let x = 0; x < w; x++) {
        const d = (y * w + x) * 4; let r, g, b, a = 255;
        if (bpp === 32) { const p = pix + sy * rowBytes + x * 4; b = img[p]; g = img[p + 1]; r = img[p + 2]; a = img[p + 3]; if (a) hasAlpha = true; }
        else if (bpp === 24) { const p = pix + sy * rowBytes + x * 3; b = img[p]; g = img[p + 1]; r = img[p + 2]; }
        else { const bitPos = x * bpp, byte = img[pix + sy * rowBytes + (bitPos >> 3)]; const idx = (byte >> (8 - bpp - (bitPos & 7))) & ((1 << bpp) - 1); const q = palOff + idx * 4; b = img[q]; g = img[q + 1]; r = img[q + 2]; }
        out.data[d] = r; out.data[d + 1] = g; out.data[d + 2] = b; out.data[d + 3] = a;
      }
    }
    if (bpp !== 32 || !hasAlpha) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const m = img[maskOff + (h - 1 - y) * maskRow + (x >> 3)] & (0x80 >> (x & 7));
        out.data[(y * w + x) * 4 + 3] = m ? 0 : 255;
      }
    }
    ctx.putImageData(out, 0, 0);
    return { canvas: c, hx, hy };
  }

  function toDataUrl(bytes, mime) {
    let s = ''; const u8 = new Uint8Array(bytes);
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return 'data:' + (mime || 'image/x-icon') + ';base64,' + btoa(s);
  }

  window.CursorGen = { ROLES, ANIMATED, CATALOG, HOT, svgFor, render, buildPack, buildCur, curFromImage, decodeCursor, toDataUrl };
})();
