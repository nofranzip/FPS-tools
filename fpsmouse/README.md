<p align="center"><img src="assets/logo.svg" width="128" alt="FPSmouse"></p>

# FPSmouse

Programa de configuración de mouse para Windows, de la familia **FPS tools**. Junta en un solo lugar el panel del mouse (DPI, botones, polling rate), los ajustes de Windows y el apartado **CHEATS**: herramientas de clic, macros, automatización, mira en pantalla, contador de clics y un Aim Lab 3D. **Funciona sin internet.**

![Mi mouse con cualquier mouse](docs/cualquier-mouse.png)

| CHEATS | Entrenamiento |
|---|---|
| ![CHEATS](docs/cheats.png) | ![Entrenamiento](docs/entrenamiento.png) |

| Punteros | Ajustes (colores) |
|---|---|
| ![Punteros](docs/punteros.png) | ![Ajustes](docs/ajustes.png) |

| Windows | |
|---|---|
| ![Windows](docs/windows.png) | |

<!-- -->
| Ajustes (colores) | Windows |
|---|---|
| ![Ajustes](docs/ajustes.png) | ![Windows](docs/windows.png) |

## Qué hace

El programa tiene seis apartados, cada uno con su botón arriba:

| Apartado | |
|---|---|
| **Mi mouse** | **Con cualquier mouse, aunque no tenga marca ni drivers:** DPI virtual por niveles (con botón lateral para cambiarlos), reasignar botones laterales y rueda (teclas, volumen, copiar/pegar, cambiar DPI…), arreglar el doble clic fantasma y medidor de polling rate. **Con mouse de marca gamer** además detecta tu mouse (y lo recuerda). DPI por niveles con botones rápidos, polling rate, sensibilidad de clic (debounce), altura de levantado, botones e iluminación. Los cambios se guardan en el mouse con un botón. Sin internet. |
| **CHEATS** | **Clics**: Auto Clicker y Rapid Fire. **Puntería**: mira en pantalla (9 tipos y estilos rápidos) y sensibilidad por perfil con botón sniper. **Macros** con grabación, y **Automatización** (secuencias de clics y atajos). |
| **Entrenamiento** | Aim Lab 3D con la sensibilidad y FOV de tu juego, Aim Trainer, Aim Tracking, Test de CPS con gráfico AVG/RT, práctica de jitter/butterfly/drag y contador de clics (hoy, sesión, total). |
| **Punteros** | Cambia el puntero del mouse de Windows: catálogo propio con buscador (18 diseños originales, sin internet), importar cualquier pack (.zip, .inf, .cur, .ani; arrastrando o con un botón), crear el tuyo con colores o desde una imagen (eligiendo la punta), tamaños y exportar como .zip con install.inf para compartir. Sigue funcionando aunque cierres FPSmouse. |
| **Windows** | Velocidad del puntero, aceleración, doble clic, rueda y botón principal. |
| **Ajustes** | Color de toda la interfaz (9 colores o personalizado), fondo (Oscuro, Negro OLED, Grafito), animaciones, modo compacto, iniciar con Windows y bandeja. |

**Perfiles por juego** ya creados: Uso general, Gaming, FPS, Minecraft, Fortnite, Valorant, CS2, Call of Duty, Apex Legends, Roblox y Personalizado, más los que crees. Cada uno guarda toda su configuración de CHEATS.

**Seguridad**: avisa de conflictos de atajos y botones, detecta si tu mouse no tiene un botón, tecla de pánico (Ctrl+Alt+X) y los clics izquierdo/derecho nunca se bloquean.

> Muchos juegos y servidores online prohíben auto clickers y macros. Úsalos solo donde esté permitido.

## Instalar

Descarga **`FPSmouse-Setup-1.4.0.exe`** desde [Releases](../../releases) e instálalo, o usa **`FPSmouse-Portable-1.4.0.exe`** sin instalar. Para que las herramientas funcionen en juegos que se ejecutan como administrador, abre FPSmouse como administrador (hay un botón en CHEATS).

## Compilar

Requiere Node.js 20+.

```bash
cd fpsmouse
npm install
OPENMOUSE_DIR=../openmouse npm run core   # solo si cambias los drivers (mouse-core.js ya viene compilado)
npm start        # probar
npm run dist     # dist/win-unpacked y FPSmouse-Portable.exe
makensis installer/fpsmouse.nsi   # FPSmouse-Setup.exe
```

## Cómo está hecho

- **Electron** con interfaz propia. Los drivers HID de cada marca vienen de OpenMouse, compilados sin su interfaz en `mouse/mouse-core.js` (sin analíticas ni internet).
- **Motor de entrada** (`engine/`): programa propio en C# (`FPSmouseEngine.exe`, se compila con `npm run engine`; si falla, se usa la versión con PowerShell). Solo mira los clics, no los movimientos del mouse, para no añadir latencia ni CPU en los juegos. Usa `SendInput` para clics y teclas, y hooks `WH_MOUSE_LL` / `WH_KEYBOARD_LL` para los botones laterales, la grabación y el contador de clics.
- **Aim Lab** con Three.js (`cheats/vendor`, MIT), empaquetado con esbuild.

## Rendimiento

- Al cerrar la ventana, la interfaz se quita de la memoria; en la bandeja solo quedan los atajos, el motor y la mira.
- Iniciado con Windows, no crea la ventana hasta que la abres.
- Prioridad baja para no quitarle CPU a los juegos, y el temporizador de alta precisión de Windows solo se activa mientras hay algo clicando.
- La mira es una ventana pequeña alrededor del centro, no una capa a pantalla completa.

## Licencia

AGPL-3.0, igual que [OpenMouse](https://github.com/OpenMouse-Project/openmouse), de donde vienen los drivers de los mouse.
