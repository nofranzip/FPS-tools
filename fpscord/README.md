<p align="center"><img src="assets/logo-1024.png" width="160" alt="FPSCord"></p>

# FPSCord

Cliente de Discord liviano para Windows, de la familia FPS tools.

En vez de traer su propio Chromium como el Discord oficial (Electron), FPSCord abre Discord web dentro del WebView2 que ya viene con Windows, así que pesa mucho menos y abre más rápido.

## Descarga

En [Releases](../../../releases), busca la última `fpscord-v…`:

- **FPSCord-Setup.exe**: el instalador normal. Se instala solo para tu usuario y baja WebView2 si te falta.
- **FPSCord_…_x64_en-US.msi**: el que usa el actualizador de la app.

## Qué trae (versión 0.1)

- **Tema FPS**: el mismo Discord, pero con fondos grafito, azul FPSCord en botones, enlaces y menciones, canal seleccionado con barrita azul, caja de texto y menús más redondos y scroll fino.
- Discord completo: chat, llamadas, video y compartir pantalla.
- Push-to-talk y atajos globales, "Jugando a…" (Rich Presence) y modo stream, heredados de Dorion.
- Bandeja del sistema, inicio con Windows y temas.
- Logo, colores y nombre de FPS tools; sus datos van en `%APPDATA%\fpscord`, aparte de cualquier Dorion instalado.
- Se actualiza desde las releases `fpscord-v*` de este repo.

## Próximo

- Modo juego: baja el consumo cuando detecta un juego abierto.
- Conexión con FPSgames.

## Armarlo uno mismo

Necesitas Rust, Node.js y pnpm. Dentro de `fpscord/`:

```
pnpm install
pnpm shupdate
cargo build --release --manifest-path updater/Cargo.toml
cp updater/target/release/updater.exe src-tauri/updater.exe
pnpm tauri build --bundles nsis
```

GitHub Actions hace lo mismo con [fpscord.yml](../.github/workflows/fpscord.yml) cada vez que cambia esta carpeta.

## Créditos y licencia

FPSCord es un fork de [Dorion](https://github.com/SpikeHD/Dorion) de SpikeHD, con licencia GPL-3.0, y sigue con esa misma licencia ([LICENSE](LICENSE)). Trae [shelter](https://github.com/uwu/shelter) para los plugins.

FPSCord no es un producto oficial de Discord ni tiene relación con Discord Inc. Los clientes alternativos no están permitidos por los términos de Discord, así que úsalo sabiendo eso. FPSCord no automatiza tu cuenta.
