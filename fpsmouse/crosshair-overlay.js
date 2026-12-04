const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
let cfg = null;

function render() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  canvas.style.width = innerWidth + 'px';
  canvas.style.height = innerHeight + 'px';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!cfg) return;
  // Se dibuja en píxeles físicos para que la mira quede nítida
  window.drawCrosshair(ctx, canvas.width / 2, canvas.height / 2, cfg, 1);
}

window.overlay.onConfig((c) => { cfg = c; render(); });
window.addEventListener('resize', render);
