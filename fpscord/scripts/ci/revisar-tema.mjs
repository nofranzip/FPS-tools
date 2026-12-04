// Se conecta al WebView2 de FPSCord (puerto de depuración) y revisa que el tema FPS esté puesto.
const base = 'http://127.0.0.1:9222'
let pages = []
for (let i = 0; i < 20 && !pages.length; i++) {
  try { pages = (await (await fetch(base + '/json')).json()).filter(p => p.type === 'page' && p.url.includes('discord')) } catch {}
  if (!pages.length) await new Promise(r => setTimeout(r, 2000))
}
if (!pages.length) { console.log('TEMA: no encontré la página de Discord'); process.exit(0) }
const ws = new WebSocket(pages[0].webSocketDebuggerUrl)
await new Promise(r => ws.addEventListener('open', r))
const expr = `JSON.stringify({
  url: location.href,
  cssCargado: !!document.getElementById('dorion-extra-css'),
  brand500: getComputedStyle(document.querySelector('.theme-dark') || document.documentElement).getPropertyValue('--brand-500').trim(),
  boton: (() => { const b = document.querySelector('button[type=submit]'); return b ? getComputedStyle(b).backgroundColor : null })()
})`
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
const msg = await new Promise(r => ws.addEventListener('message', e => r(JSON.parse(e.data))))
console.log('TEMA:', msg.result?.result?.value)
ws.close()
