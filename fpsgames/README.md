<p align="center"><img src="assets/logo.svg" width="128" alt="FPSgames"></p>

# FPSgames

Biblioteca y launcher de juegos para Windows, de la familia **FPS tools**. Junta todos tus juegos en un solo lugar **sin iniciar sesión en nada**, te ayuda a que rindan mejor y trae capturas, clips, contador de FPS, modo música, modo stream, Discord y un perfil.

![Biblioteca](docs/biblioteca.jpg)

| Perfil | Overlays en el juego |
|---|---|
| ![Perfil](docs/perfil.jpg) | ![Overlay](docs/overlay.jpg) |

*Capturas de la interfaz con juegos de ejemplo (`--demo`).*

## Qué hace

| | |
|---|---|
| **Biblioteca** | Detecta los juegos de **Steam, Epic y GOG** leyendo los archivos que esas tiendas dejan en tu disco, con portadas de Steam. Puedes agregar cualquier `.exe` a mano, marcar favoritos, ocultar juegos y cambiar portadas. |
| **Modo juego** | Mientras juegas: plan de energía **Alto rendimiento**, **prioridad alta** al juego y cierre de programas en segundo plano. Al salir deja todo como estaba. OBS, Steam y Epic nunca se cierran. |
| **Capturas y clips** | Captura rápida, grabación de pantalla y **clips de los últimos 15 s a 2 min** (repetición instantánea). Con NVIDIA graba con NVENC, así que casi no baja los FPS. Todo queda en `Videos\FPSgames` y lo ves en la sección *Capturas y clips*. |
| **Rendimiento** | Overlay con **FPS reales** (y 1% low), CPU, GPU, temperatura y RAM. |
| **Modo música** | En una esquina muestra la canción que suena (Spotify, YouTube, cualquier reproductor de Windows) con la **letra sincronizada**. 5 estilos: compacto, con portada, portada en degradado, tarjeta grande y solo letra. La portada sale de lo que ya da Windows (no baja nada). |
| **Modo stream** | Chat de **Twitch** encima del juego con solo el nombre del canal, sin iniciar sesión. Para otras plataformas pegas el link del chat y se abre en una ventanita siempre encima. 6 estilos de chat (clásico, burbujas, tarjetas, sin fondo, neón y Minecraft con la fuente Monocraft, licencia OFL). |
| **Mover y cambiar tamaño** | El chat y la música se pueden arrastrar a cualquier parte de la pantalla y agrandar o achicar (60 % a 200 %) con un control o con la rueda del mouse mientras los mueves. |
| **Discord** | Tus amigos ven *"Jugando X · desde FPSgames"*, y en Inicio ves a qué están jugando los de tu servidor. |
| **Perfil** | Foto, banner, color, descripción, horas totales, juego favorito, juegos en rotación, *Quiero jugar*, juegos que te gustan y ranking de horas por juego. |

## Instalar

**Opción fácil:** descarga **`FPSgames-Setup.exe`** desde [Releases](../../releases) e instálalo. El instalador descarga e instala lo que hace falta (FFmpeg, PresentMon y WebView2), activa el contador de FPS y crea los accesos directos. Al terminar cierra sesión en Windows una vez para que funcione el contador de FPS.

También está **`FPSgames-portable.exe`**, que no se instala (FFmpeg se instala desde *Ajustes*).

**Desde el código:** descarga esta carpeta y abre `Iniciar.bat`. La primera vez instala Python, las librerías y FFmpeg (si faltan). Para armar tu propio `.exe` usa `Crear_exe.bat`.

Con el instalador, FFmpeg ya queda listo. En la versión portable, *Ajustes › Capturas* tiene un botón para instalarlo.

## Atajos

| Tecla | Acción |
|---|---|
| `Ctrl+Shift+S` | Captura rápida |
| `Ctrl+Shift+C` | Guardar clip de lo último |
| `Ctrl+Shift+R` | Empezar / detener grabación |
| `Ctrl+Shift+F` | Mostrar / ocultar FPS |
| `Ctrl+Shift+M` | Modo música |
| `Ctrl+Shift+T` | Modo stream |
| `Ctrl+Shift+K` dos veces | Cerrar el juego de emergencia (aunque esté pegado) |

## Configurar

**Contador de FPS.** Usa [PresentMon](https://github.com/GameTechDev/PresentMon) de Intel, que se descarga solo. Windows solo deja leer los FPS a administradores o a los *Usuarios del registro de rendimiento*. En *Ajustes › Rendimiento* toca **Activar contador de FPS**, acepta el aviso de Windows y luego cierra sesión y vuelve a entrar. Es una sola vez.

**Audio en grabaciones y clips.** Activa *Mezcla estéreo*: *Panel de sonido › Grabar › clic derecho › Mostrar dispositivos deshabilitados › Mezcla estéreo › Habilitar*. FPSgames la detecta sola.

**Discord: mostrar lo que juegas.**
1. Entra a <https://discord.com/developers/applications> y toca **New Application**. Ponle de nombre `FPSgames` (ese nombre es el que ven tus amigos).
2. En *Rich Presence › Art Assets* sube `assets/icon.png` con el nombre `logo`.
3. Copia el **Application ID** y pégalo en *Ajustes › Discord* de FPSgames. Activa *Mostrar en Discord lo que juegas*.

**Discord: ver a qué juegan tus amigos.** En tu servidor ve a *Ajustes del servidor › Widget* y activa **Habilitar widget del servidor**. Copia el **ID del servidor** y pégalo en *Ajustes › Discord*. En *Inicio* aparece *Amigos jugando*. Discord no deja que otras apps lean tu lista de amigos (solo se puede con trucos que pueden hacer que te baneen), por eso se hace con el widget del servidor.

## Límites

- Los overlays (FPS, música, chat) se ven en juegos **en ventana o pantalla completa sin bordes**. En pantalla completa exclusiva Windows los tapa.
- Las capturas, clips y overlays son solo para Windows. En Linux (CachyOS) funciona la biblioteca de Steam.
- Si un juego usa un anticheat estricto, el overlay no se mete en el juego: es una ventana aparte, igual que la de Discord u OBS.

## Créditos

- [PresentMon](https://github.com/GameTechDev/PresentMon) (Intel, MIT): medición de FPS.
- [LRCLIB](https://lrclib.net): letras sincronizadas.
- [FFmpeg](https://ffmpeg.org): grabación y clips.
- [pywebview](https://github.com/r0x0r/pywebview), [psutil](https://github.com/giampaolo/psutil), [mss](https://github.com/BoboTiG/python-mss), [pynput](https://github.com/moses-palmer/pynput), [pypresence](https://github.com/qwertyquerty/pypresence) y [pywinrt](https://github.com/pywinrt/pywinrt).

Probar la interfaz con juegos de ejemplo: `python fpsgames.py --demo --window`
