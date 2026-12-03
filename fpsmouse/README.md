<p align="center"><img src="assets/logo.svg" width="128" alt="FPSmouse"></p>

# FPSmouse

Programa de configuración de mouse para Windows, de la familia **FPS tools**. Junta en un solo lugar el panel del mouse (DPI, botones, polling rate), los ajustes de Windows y el apartado **CHEATS**: herramientas de clic, macros, automatización, mira en pantalla, contador de clics y un Aim Lab 3D. **Funciona sin internet.**

![CHEATS · mira](docs/cheats-mira.png)

| Macros | Aim Lab 3D |
|---|---|
| ![Macros](docs/cheats-macros.png) | ![Aim Lab](docs/aimlab.png) |

| Test de CPS | Contador de clics |
|---|---|
| ![CPS](docs/test-cps.png) | ![Contador](docs/contador.png) |

## Qué hace

| | |
|---|---|
| **Panel del mouse** | DPI, polling rate, debounce de clics y asignación de botones del propio mouse (según el modelo). Es el panel de [OpenMouse](https://github.com/OpenMouse-Project/openmouse) incluido dentro del programa, en español y en naranja. |
| **Ajustes de Windows** | Sensibilidad del puntero, aceleración, doble clic, líneas de scroll e intercambio de botones (F2). |
| **Aim Tools** | **Aim Lab 3D** con la sensibilidad y el FOV de tu juego (Fortnite, Minecraft, COD, CS2, Valorant, Apex, Overwatch 2 o cm/360 a mano), Aim Trainer, Aim Tracking, **Sensitivity Controller** por perfil con botón *sniper* y calculadora de cm/360, y **mira en pantalla** con 9 tipos y estilos rápidos. |
| **Mouse Tools** | **Auto Clicker** (atajo, CPS, botón, límite), **Rapid Fire** en botones laterales, **contador de clics** (hoy, sesión, total, por botón, CPS en vivo), **Test de CPS** con gráfico AVG / RT (3 a 180 s) y práctica de jitter, butterfly y drag click. |
| **Macros** | Pasos de clic, tecla, mover y espera; **grabación** de teclas y clics; asignables a los botones central y laterales o a un atajo; modos una vez, mantener o activar/desactivar. |
| **Automation** | Secuencias de clics en posiciones guardadas y atajos (cambiar perfil, abrir programa o web, escribir texto, mostrar mira…). |
| **Perfiles** | Gaming, FPS, Minecraft, Uso general, Personalizado y los que crees. Cada uno guarda toda su configuración. |
| **Seguridad** | Detecta conflictos de atajos y botones, avisa si tu mouse no tiene un botón, tecla de pánico (Ctrl+Alt+X) que pausa todo, y los clics izquierdo/derecho nunca se bloquean. |
| **Bandeja** | Al cerrar sigue activo junto al reloj; opción de iniciar con Windows. |

> Muchos juegos y servidores online prohíben auto clickers y macros. Úsalos solo donde esté permitido.

## Instalar

Descarga **`FPSmouse-Setup-1.0.0.exe`** desde [Releases](../../releases) e instálalo, o usa **`FPSmouse-Portable-1.0.0.exe`** sin instalar. Para que las herramientas funcionen en juegos que se ejecutan como administrador, abre FPSmouse como administrador (hay un botón en CHEATS).

## Compilar

Requiere Node.js 20+.

```bash
cd fpsmouse
npm install
npm start        # probar
npm run dist     # dist/win-unpacked y FPSmouse-Portable.exe
makensis installer/fpsmouse.nsi   # FPSmouse-Setup.exe
```

## Cómo está hecho

- **Electron** con el panel de OpenMouse (compilado en `panel/`) servido por un protocolo propio, sin internet.
- **Motor de entrada** (`engine/`): C# compilado al vuelo por PowerShell. Usa `SendInput` para clics y teclas, y hooks `WH_MOUSE_LL` / `WH_KEYBOARD_LL` para los botones laterales, la grabación y el contador de clics.
- **Aim Lab** con Three.js (`cheats/vendor`, MIT), empaquetado con esbuild.

## Licencia

AGPL-3.0, igual que [OpenMouse](https://github.com/OpenMouse-Project/openmouse), en el que se basa el panel del mouse.
