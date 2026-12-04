"""Prueba en Windows (CI): abrir FPSgames dos veces deja una sola copia."""
import os
import subprocess
import sys
import time

import psutil

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cmd = [sys.executable, os.path.join(here, "fpsgames.py"), "--sin-ventana"]
first = subprocess.Popen(cmd, cwd=here)
time.sleep(20)
t = time.time()
second = subprocess.run(cmd, cwd=here, timeout=60)
tarda = time.time() - t
vivas = [p for p in psutil.process_iter(["cmdline"])
         if any("fpsgames.py" in c for c in (p.info["cmdline"] or [])) and "--ui" not in (p.info["cmdline"] or [])]
print(f"segunda copia se cerro en {tarda:.1f}s con codigo {second.returncode} | copias vivas: {len(vivas)} | primera viva: {first.poll() is None}")
for p in vivas:
    try:
        p.kill()
    except psutil.Error:
        pass
if len(vivas) != 1 or first.poll() is not None:
    sys.exit("FALLO: una sola copia")
print("UNA SOLA COPIA OK")
