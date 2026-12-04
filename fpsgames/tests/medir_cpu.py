"""Mide cuanto CPU y RAM usa FPSgames (la app + su ventana) en Windows (CI).
Uso: python tests/medir_cpu.py [--navegador] [--segundos 20] [--sin-ventana]"""
import os
import subprocess
import sys
import time

import psutil

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
extra = [a for a in sys.argv[1:] if a in ("--navegador", "--sin-ventana")]
secs = int(sys.argv[sys.argv.index("--segundos") + 1]) if "--segundos" in sys.argv else 20
# cerrar lo que haya quedado de una medicion anterior
for q in psutil.process_iter(["cmdline"]):
    try:
        if any("fpsgames" in c.lower() for c in (q.info["cmdline"] or [])) and q.pid != os.getpid():
            q.kill()
    except psutil.Error:
        pass
time.sleep(2)
proc = subprocess.Popen([sys.executable, os.path.join(here, "fpsgames.py"), *extra], cwd=here)
time.sleep(30)                                     # que termine de arrancar y de buscar juegos
root = psutil.Process(proc.pid)


def tree():
    ps = [root]
    try:
        ps += root.children(recursive=True)
    except psutil.Error:
        pass
    # el navegador en modo app se separa del arbol: buscarlo por su carpeta de perfil
    for p in psutil.process_iter(["cmdline"]):
        try:
            if any("fpsgames" in c.lower() for c in (p.info["cmdline"] or [])) and p.pid != os.getpid():
                ps.append(p)
        except psutil.Error:
            pass
    return list({p.pid: p for p in ps}.values())


ps = tree()
for p in ps:
    try:
        p.cpu_percent(None)
    except psutil.Error:
        pass
time.sleep(secs)
cpu = ram = 0.0
detalle = []
for p in tree():
    try:
        c = p.cpu_percent(None) / psutil.cpu_count()
        m = p.memory_info().rss / 1e6
        cpu += c
        ram += m
        detalle.append(f"{p.name()} {c:.1f}% {m:.0f}MB")
    except psutil.Error:
        pass
modo = " ".join(extra) or "normal"
print(f"MEDICION [{modo}] CPU total: {cpu:.2f}% del PC | RAM: {ram:.0f} MB | procesos: {len(detalle)}")
print("  " + " · ".join(sorted(detalle)))
for p in tree():
    try:
        p.kill()
    except psutil.Error:
        pass
