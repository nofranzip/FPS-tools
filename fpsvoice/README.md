# FPS Voice

Micrófono limpio, cambiador de voz y sonidos para Windows 10 y 11. Parte de [FPS tools](../README.md).

- **Micrófono:** quita ruido con IA (suave o fuerte), "Solo mi voz", sonido de estudio con 4 ajustes listos, y comparación de antes y después.
- **Voces:** 14 de fábrica, 12 efectos, voces propias que se crean, exportan e importan (`.fpsvoz`), y voces sacadas de la grabación de una persona (con su permiso).
- **Sonidos:** tus mp3, wav, ogg, flac o m4a, con volumen y tecla para cada uno.
- **Teclado y mouse:** simula el sonido de cada tecla y clic (ASMR, videos): mecánico, suave, máquina de escribir o tu propio audio, de lado a lado según la tecla.
- Sigue en la bandeja al cerrar. Todo pasa en tu PC: nada de tu voz sale a internet.

## Usarlo

1. Instala `FPSVoice-Setup-x86_64.exe` desde [Releases](../../../releases).
2. Aprieta **Instalar ahora** para poner el micrófono virtual (VB-CABLE). Lo descarga de la página de VB-Audio y comprueba su firma.
3. En Discord, OBS o el juego, elige **CABLE Output** como micrófono.

## Compilar

`cargo build --release`. Fuera de Windows compila una versión de prueba sin dispositivos: `FPSVOICE_MIC=voz.wav cargo run`.
`cargo run --release --example probar` pasa un WAV por el mezclador.

## Licencia

GPL-3.0. Hecho con partes de [PalMix](https://github.com/PalMath4213/PalMix) (GPL-3.0: audio de Windows, efectos),
[ClearMIC Pro](https://github.com/D-Moki/ClearMIC-Pro) (MIT: cadena de estudio),
[DeepFilterNet](https://github.com/Rikorose/DeepFilterNet) (MIT/Apache-2.0: filtro fuerte) y RNNoise por nnnoiseless (BSD: filtro suave).
