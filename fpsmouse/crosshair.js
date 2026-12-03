// Dibujo de la mira (compartido por la ventana superpuesta y la vista previa del panel).
(function (root) {
  function hexToRgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function drawCrosshair(ctx, cx, cy, c, scale) {
    scale = scale || 1;
    const col = hexToRgba(c.color, c.opacity / 100);
    const oc = hexToRgba(c.outlineColor, Math.min(1, c.opacity / 100));
    const t = Math.max(1, c.thickness * scale);
    const s = c.size * scale;
    const g = c.gap * scale;
    const o = c.outline ? Math.max(1, Math.round(scale)) : 0;
    cx = Math.round(cx + c.offsetX * scale);
    cy = Math.round(cy + c.offsetY * scale);
    const rects = [];
    const bar = (x, y, w, h) => rects.push([x, y, w, h]);
    const half = t / 2;

    if (c.shape === 'cross' || c.shape === 't' || c.shape === 'crosscircle') {
      if (c.shape !== 't') bar(cx - half, cy - g - s, t, s); // arriba
      bar(cx - half, cy + g, t, s);                              // abajo
      bar(cx - g - s, cy - half, s, t);                          // izquierda
      bar(cx + g, cy - half, s, t);                              // derecha
    }
    if (c.shape === 'dot' || c.dot) {
      const d = Math.max(t, c.shape === 'dot' ? s / 2 : t);
      bar(cx - d / 2, cy - d / 2, d, d);
    }

    if (o) {
      ctx.fillStyle = oc;
      rects.forEach((r) => ctx.fillRect(r[0] - o, r[1] - o, r[2] + o * 2, r[3] + o * 2));
    }
    ctx.fillStyle = col;
    rects.forEach((r) => ctx.fillRect(r[0], r[1], r[2], r[3]));

    if (c.shape === 'circle') {
      const r = Math.max(2, s / 2 + g);
      if (o) { ctx.strokeStyle = oc; ctx.lineWidth = t + o * 2; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); }
      ctx.strokeStyle = col; ctx.lineWidth = t; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    }
    if (c.shape === 'chevron' || c.shape === 'square' || c.shape === 'diamond' || c.shape === 'crosscircle') {
      const r = Math.max(3, s / 2 + g);
      const path = () => {
        ctx.beginPath();
        if (c.shape === 'chevron') { ctx.moveTo(cx - r, cy + r * 0.7); ctx.lineTo(cx, cy - r * 0.3); ctx.lineTo(cx + r, cy + r * 0.7); }
        else if (c.shape === 'square') ctx.rect(cx - r, cy - r, r * 2, r * 2);
        else if (c.shape === 'diamond') { ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath(); }
        else ctx.arc(cx, cy, s + g + t * 2, 0, Math.PI * 2);
      };
      ctx.lineJoin = 'miter';
      if (o) { path(); ctx.strokeStyle = oc; ctx.lineWidth = t + o * 2; ctx.stroke(); }
      path(); ctx.strokeStyle = col; ctx.lineWidth = t; ctx.stroke();
    }
    if (c.shape === 'x') {
      const lines = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
      const draw = (w, style) => {
        ctx.strokeStyle = style; ctx.lineWidth = w; ctx.lineCap = 'butt'; ctx.beginPath();
        lines.forEach(([dx, dy]) => {
          const k = Math.SQRT1_2;
          ctx.moveTo(cx + dx * g * k, cy + dy * g * k);
          ctx.lineTo(cx + dx * (g + s) * k, cy + dy * (g + s) * k);
        });
        ctx.stroke();
      };
      if (o) draw(t + o * 2, oc);
      draw(t, col);
    }
  }

  root.drawCrosshair = drawCrosshair;
})(window);
