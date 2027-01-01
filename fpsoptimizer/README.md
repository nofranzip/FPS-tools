# FPS Optimizer

Limpia y acelera Windows 10 y 11, en español y sin PowerShell. Parte de [FPS tools](../README.md).

- **Optimizar mi PC:** borra la basura segura y pone los ajustes recomendados con un botón.
- **Juegos:** precarga un juego en la RAM, borra registros y restos, manda a la papelera las versiones viejas y ordena el disco. No cambia ningún juego.
- **Tarjeta de video (NVIDIA):** temperatura y uso en vivo, energía, ventilador, velocidad, ajustes del panel, y avisa si falta un driver y lo instala con un botón.
- **Limpieza, Quitar programas (Edge y OneDrive incluidos) y Al prender el PC.**
- **Deshacer:** antes de cada ajuste se guarda cómo estaba y se puede devolver igual.

No instala programas, no apaga el antivirus ni Windows Update, y al cerrarlo no queda nada de fondo.
Solo usa internet para preguntarle a NVIDIA cuál es el último driver y, si lo pides, bajarlo. Antes de instalarlo comprueba que venga firmado por NVIDIA.

## Compilar

`cargo build --release`. Fuera de Windows compila una versión de muestra con datos inventados.
`cargo test` no cambia el PC. Las pruebas que sí lo hacen piden `FPSOPT_REAL=1` y corren en GitHub.

## Licencia

GPL-3.0. Los ajustes vienen de [WinUtil](https://github.com/ChrisTitusTech/winutil) y [Win11Debloat](https://github.com/Raphire/Win11Debloat), ambos MIT (ver `licenses/`).
No está afiliado a NVIDIA ni a Microsoft.
