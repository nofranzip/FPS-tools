"""Prueba en Windows (CI): el cierre de emergencia mata el juego y sus procesos hijos."""
import os
import shutil
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import psutil  # noqa: E402
import fpsgames  # noqa: E402

folder = os.path.join(tempfile.mkdtemp(), "JuegoPrueba")
os.makedirs(folder)
exe = os.path.join(folder, "juego.exe")
shutil.copy(os.path.join(os.environ["SystemRoot"], "System32", "cmd.exe"), exe)


def lanzar():
    # el "juego" abre un proceso hijo (como hacen los launchers)
    p = subprocess.Popen([exe, "/c", "ping -n 300 127.0.0.1 > nul"], creationflags=0x08000000)
    time.sleep(2)
    return psutil.Process(p.pid)


msgs = []
app = fpsgames.App.__new__(fpsgames.App)
app.games = {"pc:prueba": {"id": "pc:prueba", "name": "Juego de prueba", "dir": folder}}
app.toast = msgs.append

# 1) boton de la app
proc = lanzar()
hijos = proc.children(recursive=True)
app.active, app.active_dir = "pc:prueba", os.path.normcase(folder)
r = app.api_kill({})
time.sleep(1)
vivos = [p for p in [proc] + hijos if p.is_running() and p.status() != psutil.STATUS_ZOMBIE]
print("boton:", r, "| hijos:", len(hijos), "| siguen vivos:", len(vivos), "|", msgs)
if vivos:
    sys.exit("FALLO: el boton no cerro el juego")

# 2) atajo apretado dos veces
msgs.clear()
proc = lanzar()
app.hotkey_kill()
time.sleep(0.5)
primero = proc.is_running()
app.hotkey_kill()
time.sleep(1)
print("atajo: tras 1ra vez sigue abierto:", primero, "| tras 2da:", proc.is_running(), "|", msgs)
if not primero or proc.is_running():
    sys.exit("FALLO: el atajo no pidio confirmar o no cerro")

# 3) nunca se cierra algo protegido
app.active = None
print("protegidos incluyen explorer y fpsgames:", "explorer.exe" in app.PROTECTED, "fpsgames.exe" in app.PROTECTED)
print("CIERRE OK")
