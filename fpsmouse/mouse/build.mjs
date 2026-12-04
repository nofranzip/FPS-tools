// Compila mouse/mouse-core.js: los drivers HID de OpenMouse sin su interfaz.
// Uso: OPENMOUSE_DIR=/ruta/a/openmouse node mouse/build.mjs
//   (clona https://github.com/OpenMouse-Project/openmouse y ejecuta npm install allí)
import { build } from 'esbuild';
import { copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const om = process.env.OPENMOUSE_DIR;
if (!om) { console.error('Define OPENMOUSE_DIR con la carpeta del repo de OpenMouse'); process.exit(1); }
const entry = path.join(om, 'src', 'fpsmouse-core.ts');
copyFileSync(path.join(here, 'core-src', 'fpsmouse-core.ts'), entry);
const stub = path.join(here, 'core-src', 'analytics-stub.ts');
await build({
  entryPoints: [entry], bundle: true, format: 'iife', minify: true, target: 'chrome120',
  outfile: path.join(here, 'mouse-core.js'), nodePaths: [path.join(om, 'node_modules')],
  define: { __APP_VERSION__: '"2.0.0"', __BUILD_CHANNEL__: '"stable"', __BUILD_ID__: '""', 'import.meta.env': '{"PROD":true,"DEV":false,"MODE":"production"}', 'import.meta.env.PROD': 'true', 'import.meta.env.DEV': 'false' },
  alias: { react: 'preact/compat', 'react-dom': 'preact/compat' },
  loader: { '.png': 'dataurl', '.svg': 'text', '.css': 'empty', '.json': 'json' },
  logLevel: 'warning',
  plugins: [{ name: 'sin-analiticas', setup(b) {
    b.onResolve({ filter: /platform\/analytics(\.ts)?$/ }, () => ({ path: stub }));
    b.onResolve({ filter: /^posthog-js/ }, () => ({ path: stub }));
  } }],
});
console.log('mouse-core.js listo');
