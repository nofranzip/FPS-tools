"""
FPSgames - biblioteca y launcher de juegos de la familia FPS tools.

- Detecta juegos de Steam, Epic y GOG leyendo archivos del disco (sin iniciar sesion).
- Agrega juegos a mano (.exe).
- Modo juego: plan de energia al maximo, prioridad alta y cierre de apps en segundo plano.
- Capturas, grabacion de pantalla y clips de los ultimos segundos (FFmpeg + NVENC).
- Overlay de rendimiento con FPS reales (PresentMon), CPU, GPU y RAM.
- Modo musica: cancion que suena + letra sincronizada (LRCLIB).
- Modo stream: chat de Twitch con solo el nombre del canal, u otro chat por URL.

Uso:   python fpsgames.py            abre la app
       python fpsgames.py --demo     datos de prueba (sirve para probar la interfaz)
"""
import glob
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    import psutil
except ImportError:
    psutil = None

import capture
import covers
import gamescan
import discord_link
import media
import optimize
import overlay
import twitch
import winui

IS_WIN = os.name == "nt"
if IS_WIN:
    import winreg

APP_NAME = "FPSgames"
VERSION = "1.9.0"
BASE_DIR = getattr(sys, "_MEIPASS", None) or os.path.dirname(os.path.abspath(__file__))
if IS_WIN:
    DATA_DIR = os.path.join(os.environ.get("APPDATA", os.path.expanduser("~")), "FPSgames")
else:
    DATA_DIR = os.path.join(os.path.expanduser("~"), ".config", "fpsgames")
CONFIG_PATH = os.path.join(DATA_DIR, "config.json")
NO_WINDOW = 0x08000000 if IS_WIN else 0

STEAM_SKIP = {228980, 1070560, 1391110, 1628350, 1493710, 1826330, 2180100, 2348590, 961940, 1245040}
STEAM_SKIP_WORDS = ("proton", "steam linux runtime", "steamworks", "redistributable")
HIGH_PERF_GUID = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c"
NEVER_CLOSE = {"obs64.exe", "obs32.exe", "steam.exe", "epicgameslauncher.exe", "fpsgames.exe", "explorer.exe"}

DEFAULT_CONFIG = {
    "favorites": [], "hidden": [], "shown": [], "manual": [], "covers": {}, "playtime": {}, "last_played": {},
    "settings": {
        "game_mode": True, "power_plan": True, "high_priority": True,
        "close_apps": True, "apps_to_close": ["OneDrive.exe", "msedge.exe", "Teams.exe"], "reopen_apps": True,
        "clips": True, "clips_cpu": False, "clip_seconds": 30, "rec_fps": 60, "audio_device": "auto",
        "rec_mic": False,          # mezclar el microfono en grabaciones y clips
        "rec_max_min": 0,          # limite de cada grabacion en minutos (0 = sin limite)
        "rec_indicator": True,     # aviso "REC" encima del juego mientras graba
        "rec_corner": "abajo-der",
        "perf_auto": True, "perf_corner": "arriba-izq",
        "music_mode": False, "music_corner": "arriba-der", "music_style": "portada", "music_x": 0, "music_y": 0, "music_scale": 100,
        "stream_mode": False, "twitch_channel": "", "chat_url": "", "chat_corner": "abajo-izq",
        "chat_style": "clasico", "chat_size": "normal", "chat_x": 0, "chat_y": 0, "chat_scale": 100,   # corner "libre" = donde lo arrastraste
        "discord_rpc": False, "discord_app_id": "", "discord_server_id": "",
        "ui_mode": "auto",
        "hide_in_game": True,       # cerrar la ventana mientras juegas (queda el icono junto al reloj)
        "reopen_after_game": True,
        "game_folders": [],       # carpetas extra donde buscar juegos (sueltos, piratas, etc.)
        "covers_online": True,    # bajar portadas de internet (lo unico que se baja para la biblioteca)        # auto = ventana propia y, si falla, ventana del navegador | navegador
    },
    "profile": {"name": "", "bio": "", "avatar": "", "banner": "", "color": "#8b7bff",
                "since": 0, "fav_game": "", "want": []},
}


class Config:
    def __init__(self):
        self.lock = threading.Lock()
        self.data = json.loads(json.dumps(DEFAULT_CONFIG))
        try:
            with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                saved = json.load(f)
            for k, v in saved.items():
                if k in ("settings", "profile"):
                    self.data[k].update(v)
                else:
                    self.data[k] = v
        except (OSError, ValueError):
            pass

    def save(self):
        with self.lock:
            os.makedirs(DATA_DIR, exist_ok=True)
            tmp = CONFIG_PATH + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(self.data, f, indent=2, ensure_ascii=False)
            os.replace(tmp, CONFIG_PATH)


# ================================================================ detectores
def parse_vdf(text):
    tokens = re.findall(r'"((?:[^"\\]|\\.)*)"|([{}])', text)
    stack, cur, key = [], {}, None
    for s, brace in tokens:
        if brace == "{":
            new = {}
            if key is not None:
                cur[key] = new
            stack.append(cur)
            cur, key = new, None
        elif brace == "}":
            cur = stack.pop() if stack else cur
            key = None
        elif key is None:
            key = s
        else:
            cur[key] = s.replace("\\\\", "\\")
            key = None
    return cur


def read_text(path):
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        return f.read()


def steam_root():
    if IS_WIN:
        for hive, sub in ((winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam"),
                          (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam")):
            for val in ("SteamPath", "InstallPath"):
                try:
                    with winreg.OpenKey(hive, sub) as k:
                        p = winreg.QueryValueEx(k, val)[0]
                        if p and os.path.isdir(p):
                            return os.path.normpath(p)
                except OSError:
                    pass
        p = r"C:\Program Files (x86)\Steam"
        return p if os.path.isdir(p) else None
    for p in ("~/.local/share/Steam", "~/.steam/steam", "~/.var/app/com.valvesoftware.Steam/data/Steam"):
        p = os.path.expanduser(p)
        if os.path.isdir(p):
            return p
    return None


def steam_art(root, appid, kind):
    cache = os.path.join(root, "appcache", "librarycache")
    for pattern in (f"{appid}_{kind}.jpg", f"{appid}/{kind}.jpg", f"{appid}/*/{kind}.jpg",
                    f"{appid}/{kind}*.jpg", f"{appid}/*/{kind}*.jpg"):
        hits = glob.glob(os.path.join(cache, pattern))
        if hits:
            return hits[0]
    return None


def detect_steam():
    root = steam_root()
    if not root:
        return []
    libs = {os.path.join(root, "steamapps")}
    lf = os.path.join(root, "steamapps", "libraryfolders.vdf")
    if os.path.isfile(lf):
        try:
            for v in parse_vdf(read_text(lf)).get("libraryfolders", {}).values():
                if isinstance(v, dict) and v.get("path"):
                    libs.add(os.path.join(v["path"], "steamapps"))
        except Exception:
            pass
    games = []
    for lib in libs:
        for acf in glob.glob(os.path.join(lib, "appmanifest_*.acf")):
            try:
                st = parse_vdf(read_text(acf)).get("AppState", {})
                appid = int(st.get("appid", 0))
                name = st.get("name", "")
                if not appid or appid in STEAM_SKIP or any(w in name.lower() for w in STEAM_SKIP_WORDS):
                    continue
                games.append({
                    "id": f"steam:{appid}", "name": name, "source": "steam",
                    "dir": os.path.join(lib, "common", st.get("installdir", "")),
                    "launch": f"steam://rungameid/{appid}",
                    "cover": steam_art(root, appid, "library_600x900"),
                    "hero": steam_art(root, appid, "library_hero"),
                })
            except Exception:
                continue
    return games


def detect_epic():
    if not IS_WIN:
        return []
    base = os.path.join(os.environ.get("PROGRAMDATA", r"C:\ProgramData"),
                        "Epic", "EpicGamesLauncher", "Data", "Manifests")
    games = []
    for item in glob.glob(os.path.join(base, "*.item")):
        try:
            with open(item, "r", encoding="utf-8") as f:
                m = json.load(f)
            cats = [c.lower() for c in m.get("AppCategories", [])]
            if (cats and "games" not in cats) or m.get("bIsIncompleteInstall"):
                continue
            app = m.get("AppName", "")
            ident = f"{m.get('CatalogNamespace', '')}:{m.get('CatalogItemId', '')}:{app}"
            games.append({
                "id": f"epic:{app}", "name": m.get("DisplayName", app), "source": "epic",
                "dir": m.get("InstallLocation", ""),
                "launch": "com.epicgames.launcher://apps/" + urllib.parse.quote(ident, safe="") + "?action=launch&silent=true",
                "cover": None, "hero": None,
            })
        except Exception:
            continue
    return games


def detect_gog():
    if not IS_WIN:
        return []
    games = []
    try:
        root = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\GOG.com\Games")
    except OSError:
        return games
    i = 0
    while True:
        try:
            gid = winreg.EnumKey(root, i)
        except OSError:
            break
        i += 1
        try:
            with winreg.OpenKey(root, gid) as k:
                def val(n):
                    try:
                        return winreg.QueryValueEx(k, n)[0]
                    except OSError:
                        return ""
                exe = val("exe")
                if exe and os.path.isfile(exe):
                    games.append({"id": f"gog:{gid}", "name": val("gameName") or gid, "source": "gog",
                                  "dir": val("path") or os.path.dirname(exe), "launch": exe,
                                  "cover": None, "hero": None})
        except OSError:
            continue
    return games


# ================================================================ estadisticas
class Stats:
    """CPU, RAM y tarjeta de video. Solo mide cuando algo lo esta mostrando (la ventana o el
    overlay de FPS); el resto del tiempo duerme. La NVIDIA se lee directo (NVML), sin abrir programas."""

    def __init__(self, needed=lambda: True):
        self.needed = needed
        self.data = {"cpu": 0, "ram": 0, "gpu": None, "gpu_temp": None}
        self._nvml = None
        try:
            import pynvml
            pynvml.nvmlInit()
            self._nvml = (pynvml, pynvml.nvmlDeviceGetHandleByIndex(0))
        except Exception:
            self._nvml = None
        self.nvsmi = None if self._nvml else (shutil.which("nvidia-smi") or (
            r"C:\Windows\System32\nvidia-smi.exe" if IS_WIN and os.path.isfile(r"C:\Windows\System32\nvidia-smi.exe") else None))
        self._last_smi = 0
        threading.Thread(target=self._loop, daemon=True).start()

    def _gpu(self):
        if self._nvml:
            nv, h = self._nvml
            try:
                self.data["gpu"] = int(nv.nvmlDeviceGetUtilizationRates(h).gpu)
                self.data["gpu_temp"] = int(nv.nvmlDeviceGetTemperature(h, nv.NVML_TEMPERATURE_GPU))
            except Exception:
                pass
        elif self.nvsmi and time.time() - self._last_smi > 10:     # respaldo: como mucho cada 10 s
            self._last_smi = time.time()
            try:
                out = subprocess.run([self.nvsmi, "--query-gpu=utilization.gpu,temperature.gpu",
                                      "--format=csv,noheader,nounits"], capture_output=True, text=True,
                                     timeout=4, creationflags=NO_WINDOW).stdout
                u, t = [x.strip() for x in out.splitlines()[0].split(",")]
                self.data["gpu"], self.data["gpu_temp"] = int(u), int(t)
            except Exception:
                pass

    def _loop(self):
        while True:
            if self.needed():
                if psutil:
                    self.data["cpu"] = round(psutil.cpu_percent(interval=None))
                    self.data["ram"] = round(psutil.virtual_memory().percent)
                self._gpu()
                time.sleep(2)
            else:
                time.sleep(2)


# ================================================================ app
OPT_KEEP = {"fpsgames.exe", "fpsgames-portable.exe", "python.exe", "pythonw.exe", "explorer.exe", "dwm.exe",
            "msedgewebview2.exe", "taskmgr.exe", "claude.exe"}


def _audio_label(a):
    if not a:
        return None
    return "sonido del PC" if a[0] == "pipe" else a[1]


class _Nada:
    """Reemplazo inofensivo para una pieza que no pudo arrancar."""
    def __init__(self, **kw):
        self.__dict__.update(kw)

    def __getattr__(self, name):
        return lambda *a, **k: None


def _safe(nombre, crear, reemplazo):
    try:
        print(f"[arranque] {nombre}", flush=True)
        return crear()
    except Exception:
        import traceback
        print(f"[arranque] {nombre} FALLO, se desactiva:\n{traceback.format_exc()}", flush=True)
        return reemplazo


class App:
    def __init__(self, demo=False):
        self.demo = demo
        self.cfg = Config()
        self.games = {}
        self.toasts = []
        self.window = None
        self.chat_proc = None
        self.ui_seen = None              # cuando la interfaz cargo por ultima vez
        self.last_poll = 0
        self.url = ""
        self.ui_kind = "ninguna"
        self.ui = None
        self.active = None              # id del juego abierto
        self.active_since = None
        self.token = secrets.token_hex(16)
        self.ov = _Nada()                # hasta que carguen los overlays
        # Cada pieza arranca por separado: si una falla en este PC, se desactiva y la app sigue
        self.stats = _safe("estadisticas", lambda: Stats(self._stats_needed),
                           _Nada(data={"cpu": 0, "ram": 0, "gpu": None, "gpu_temp": None}))
        self.cap = _safe("capturas", lambda: capture.Capture(self.cfg, self.toast), None)
        if self.cap is None:
            self.cap = capture.Capture.__new__(capture.Capture)
            self.cap.__dict__.update(cfg=self.cfg, notify=self.toast, ff=_Nada(path=None, nvenc=False, ddagrab=False,
                                     audio_devices=[], pick_audio=lambda s: None, refresh=lambda: None),
                                     rec_proc=None, rec_file=None, rec_start=0, rec_audio=False, buf_proc=None,
                                     buf_dir="", game_name=None, lock=threading.Lock())
        self.fps = _safe("contador de FPS", lambda: capture.FpsMeter(os.path.join(DATA_DIR, "herramientas"), self.toast),
                         _Nada(fps=None, low1=None, error=None, available=lambda: False, start=lambda n=(): None,
                               stop=lambda: None, download=lambda: None, set_pids=lambda p: None,
                               has_permission=lambda: False))
        self.music = _safe("musica", lambda: media.NowPlaying(DATA_DIR, self._music_needed),
                           _Nada(available=False, snapshot=lambda: {"title": None}))
        self.chat = twitch.TwitchChat()
        self.rpc = _safe("discord", lambda: discord_link.RichPresence(lambda: self.settings),
                         _Nada(status="apagado", set_game=lambda n: None))
        self.widget = discord_link.ServerWidget()
        self.covers = covers.Covers(DATA_DIR)
        self.start_apps = []
        self.appx = []
        self.scanning = False
        if not self.cfg.data["profile"].get("since"):
            self.cfg.data["profile"]["since"] = int(time.time())
            self.cfg.save()
        self.ov = _safe("overlays", lambda: overlay.Overlays(self), _Nada(show_perf=False, show_music=False,
                                                                          show_chat=False, flash=lambda m: None))
        if demo:
            import demo as demo_mod
            demo_mod.patch(self)
            demo_mod.patch_profile(self)
            demo_mod.patch_optimize(self)
        s = self.settings
        self.ov.show_music = s.get("music_mode", False)
        self._apply_stream()
        print("[arranque] buscando juegos", flush=True)
        self.scan()
        print(f"[arranque] {len(self.games)} juegos", flush=True)

    @property
    def settings(self):
        return self.cfg.data["settings"]

    def _ui_watching(self):
        """La ventana esta abierta y a la vista (pide datos seguido)."""
        return time.time() - getattr(self, "last_poll", 0) < 6

    def _stats_needed(self):
        return self._ui_watching() or getattr(self.ov, "show_perf", False)

    def _music_needed(self):
        return bool(self.settings.get("music_mode")) or self._ui_watching()

    def ui_url(self):
        return self.url

    def toast(self, msg):
        self.toasts.append(msg)
        self.ov.flash(msg)

    def _manual_games(self):
        out = []
        for m in self.cfg.data["manual"]:
            launch = m.get("launch") or m.get("exe")
            out.append({"id": m["id"], "name": m["name"], "source": "manual",
                        "dir": m.get("dir") or (os.path.dirname(launch) if launch and not launch.startswith("shell:") else None),
                        "launch": launch, "pfn": m.get("pfn"), "cover": None, "hero": None})
        return out

    def scan(self, wait=False):
        """Steam/Epic/GOG al tiro; el resto (Xbox, otros clientes, juegos sueltos) en segundo plano."""
        if self.demo:
            import demo as demo_mod
            self.games = {g["id"]: g for g in demo_mod.games() + self._manual_games()}
            return len(self.games)
        quick = detect_steam() + detect_epic() + detect_gog()
        self.games = {g["id"]: g for g in quick + self._manual_games()}
        t = threading.Thread(target=self._scan_more, args=(quick,), daemon=True)
        t.start()
        if wait:
            t.join()
        return len(self.games)

    def _scan_more(self, quick):
        if self.scanning:
            return
        self.scanning = True
        try:
            extra, apps = gamescan.detect_all([g["dir"] for g in quick], self.settings.get("game_folders", []))
            self.start_apps = apps
            print(f"[juegos] {len(quick)} de Steam/Epic/GOG + {len(extra)} de otros lados", flush=True)
            games = {g["id"]: g for g in quick + extra + self._manual_games()}
            self.games = games
        except Exception:
            import traceback
            print("[juegos] fallo la busqueda extra:\n" + traceback.format_exc(), flush=True)
        finally:
            self.scanning = False
            self.covers.rev += 1
        self.fetch_covers()

    def fetch_covers(self, force=False):
        if self.demo or not self.settings.get("covers_online", True):
            return
        self.covers.request(list(self.games.values()), force=force)

    # ---------------------------------------------------- textos overlay
    def perf_text(self):
        d = self.stats.data
        parts = []
        if self.fps.fps is not None:
            parts.append(f"FPS {self.fps.fps}" + (f"  (1% {self.fps.low1})" if self.fps.low1 else ""))
        elif self.fps.error == "permiso":
            parts.append("FPS: reinicia sesión en Windows una vez")
        parts.append(f"CPU {d['cpu']}%")
        if d["gpu"] is not None:
            parts.append(f"GPU {d['gpu']}%  {d['gpu_temp']}°C")
        parts.append(f"RAM {d['ram']}%")
        return "\n".join(parts)

    def rec_text(self):
        """Texto del aviso de grabacion encima del juego (o None si no hay que mostrar nada)."""
        sec = self.cap.rec_seconds()
        if sec is not None:
            lim = int(self.settings.get("rec_max_min", 0) or 0)
            t = f"REC  {sec // 3600}:{sec // 60 % 60:02d}:{sec % 60:02d}" if sec >= 3600 else f"REC  {sec // 60}:{sec % 60:02d}"
            return t + (f"  / {lim} min" if lim else "")
        return None

    def music_snapshot(self):
        return self.music.snapshot()

    def chat_recent(self):
        if self.settings.get("twitch_channel") and self.chat.channel:
            return self.chat.recent()
        return None

    def chat_title(self):
        st = {"conectado": "", "conectando": " · conectando…", "error": " · sin conexión"}.get(self.chat.status, "")
        return f"TWITCH · {self.chat.channel}{st}"

    def _apply_stream(self):
        s = self.settings
        on = s.get("stream_mode")
        if on and s.get("twitch_channel"):
            self.chat.start(s["twitch_channel"])
        else:
            self.chat.stop()
        self.ov.show_chat = bool(on and s.get("twitch_channel"))
        # chat de otra plataforma: ventanita aparte, siempre encima
        want = bool(on and s.get("chat_url") and not self.demo)
        alive = self.chat_proc is not None and self.chat_proc.poll() is None
        if want and not alive:
            url = s["chat_url"]
            if url.startswith(("http://", "https://")):
                self.chat_proc = winui.open_app_window(url, os.path.join(DATA_DIR, "navegador-chat"),
                                                       width=380, height=560, x=16, y=280)
        elif not want and alive:
            try:
                self.chat_proc.terminate()
            except Exception:
                pass
            self.chat_proc = None

    # ---------------------------------------------------- modo juego
    def _powercfg(self, *args):
        try:
            return subprocess.run(["powercfg", *args], capture_output=True, text=True,
                                  creationflags=NO_WINDOW).stdout
        except OSError:
            return ""

    def _game_mode_on(self):
        s = self.settings
        state = {"plan": None, "closed": []}
        if not (IS_WIN and s.get("game_mode")):
            return state
        if s.get("power_plan"):
            m = re.search(r"([0-9a-fA-F-]{36})", self._powercfg("/getactivescheme"))
            if m and m.group(1).lower() != HIGH_PERF_GUID:
                state["plan"] = m.group(1)
                self._powercfg("/setactive", HIGH_PERF_GUID)
        if s.get("close_apps") and psutil:
            targets = {n.lower() for n in s.get("apps_to_close", []) if n.strip()} - NEVER_CLOSE
            for p in psutil.process_iter(["name", "exe"]):
                try:
                    if (p.info["name"] or "").lower() in targets:
                        if p.info["exe"] and p.info["exe"] not in state["closed"]:
                            state["closed"].append(p.info["exe"])
                        p.terminate()
                except (psutil.Error, OSError):
                    pass
        return state

    def _game_mode_off(self, state):
        if state.get("plan"):
            self._powercfg("/setactive", state["plan"])
        if self.settings.get("reopen_apps"):
            for exe in state.get("closed", []):
                try:
                    subprocess.Popen([exe], creationflags=NO_WINDOW)
                except OSError:
                    pass

    # ---------------------------------------------------- cierre de emergencia
    PROTECTED = {"explorer.exe", "dwm.exe", "winlogon.exe", "csrss.exe", "svchost.exe", "lsass.exe", "services.exe",
                 "fpsgames.exe", "fpsgames-portable.exe", "python.exe", "pythonw.exe", "obs64.exe", "obs32.exe",
                 "discord.exe", "brave.exe", "msedge.exe", "msedgewebview2.exe", "chrome.exe", "firefox.exe",
                 "steam.exe", "steamwebhelper.exe", "epicgameslauncher.exe", "claude.exe", "taskmgr.exe",
                 "searchui.exe", "searchapp.exe", "startmenuexperiencehost.exe", "shellexperiencehost.exe",
                 "applicationframehost.exe", "textinputhost.exe", "lockapp.exe", "sihost.exe", "ctfmon.exe"}

    def _game_procs(self):
        """Procesos del juego abierto desde FPSgames (y sus hijos)."""
        folder = getattr(self, "active_dir", None)
        if not (psutil and self.active and folder):
            return []
        out = []
        for p in psutil.process_iter(["exe"]):
            try:
                if p.info["exe"] and os.path.normcase(p.info["exe"]).startswith(folder + os.sep):
                    out.append(p)
            except (psutil.Error, OSError):
                pass
        return out

    def _foreground_proc(self):
        """El programa de la ventana que esta al frente (si no es algo protegido)."""
        if not (IS_WIN and psutil):
            return None
        import ctypes
        hwnd = ctypes.windll.user32.GetForegroundWindow()
        pid = ctypes.c_ulong()
        ctypes.windll.user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        try:
            p = psutil.Process(pid.value)
            mine = {os.getpid(), os.getppid()}
            if p.pid in mine or (p.name() or "").lower() in self.PROTECTED:
                return None
            return p
        except (psutil.Error, OSError):
            return None

    def _kill_target(self):
        if self.active:
            procs = self._game_procs()
            if procs:
                return self.games.get(self.active, {}).get("name", "el juego"), procs
        p = self._foreground_proc()
        if p:
            try:
                name = gamescan.file_product_name(p.exe()) or p.name()
            except (psutil.Error, OSError):
                name = p.name()
            return name, [p]
        return None, []

    def _kill(self, procs):
        allp = []
        for p in procs:
            try:
                allp.append(p)
                allp += p.children(recursive=True)
            except (psutil.Error, OSError):
                pass
        allp = [p for p in {p.pid: p for p in allp}.values() if p.pid not in (os.getpid(), os.getppid())]
        for p in allp:
            try:
                p.kill()
            except (psutil.Error, OSError):
                pass
        _, alive = psutil.wait_procs(allp, timeout=3)
        for p in alive:                     # ultimo recurso
            if IS_WIN:
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(p.pid)], capture_output=True, creationflags=NO_WINDOW)
        return len(allp)

    def api_kill(self, _):
        """Cierre de emergencia desde la app (ya confirmado en la interfaz)."""
        name, procs = self._kill_target() if self.active else (None, [])
        if not procs:
            return {"ok": False, "msg": "No hay un juego abierto desde FPSgames"}
        self._kill(procs)
        self.toast(f"Se cerró {name}")
        return {"ok": True}

    def hotkey_kill(self):
        """Ctrl+Shift+K dos veces seguidas: cierra el juego (o la ventana del frente)."""
        name, procs = self._kill_target()
        if not procs:
            self.toast("No hay un juego para cerrar")
            return
        pids = tuple(sorted(p.pid for p in procs))
        armed = getattr(self, "_kill_armed", None)
        if armed and armed[0] == pids and time.time() - armed[1] < 4:
            self._kill_armed = None
            self._kill(procs)
            self.toast(f"Se cerró {name}")
        else:
            self._kill_armed = (pids, time.time())
            self.toast(f"Aprieta Ctrl+Shift+K otra vez para cerrar {name}")

    def _watch(self, game):
        state = self._game_mode_on()
        folder = os.path.normcase(os.path.abspath(game["dir"])) if game.get("dir") else None
        self.active_dir = folder
        started = None
        try:
            if not (psutil and folder):
                return
            deadline = time.time() + 150
            while True:
                procs = []
                # solo nombre y ruta (permiso minimo): nunca se abre el juego para leer su memoria,
                # porque los anticheat (Easy Anti-Cheat de Fortnite, etc.) cierran el juego si alguien lo hace
                for p in psutil.process_iter(["exe", "name"]):
                    try:
                        exe = p.info["exe"]
                        if exe and os.path.normcase(exe).startswith(folder + os.sep):
                            procs.append(p)
                    except (psutil.Error, OSError):
                        pass
                if procs:
                    if started is None:
                        started = time.time()
                        self.active_since = started
                        protected = gamescan.has_anticheat(game.get("dir"))
                        if protected:
                            print(f"[juego] {game['name']} tiene anticheat: no se toca su proceso", flush=True)
                        if IS_WIN and not protected and self.settings.get("game_mode") and self.settings.get("high_priority"):
                            for p in procs:
                                try:
                                    p.nice(psutil.HIGH_PRIORITY_CLASS)
                                except (psutil.Error, OSError):
                                    pass
                        self.cap.start_buffer(game["name"])
                        self.rpc.set_game(game["name"])
                        if self.settings.get("hide_in_game", True) and getattr(self, "ui", None):
                            self.ui.close(for_game=True)      # la ventana no gasta nada mientras juegas
                        self.fps.start({p.pid for p in procs})
                        if self.settings.get("perf_auto"):
                            self.ov.show_perf = True
                    else:
                        self.fps.set_pids({p.pid for p in procs})   # el juego puede abrir procesos nuevos
                elif started is not None or time.time() > deadline:
                    break
                time.sleep(3)
        finally:
            if started:
                pt = self.cfg.data["playtime"]
                pt[game["id"]] = pt.get(game["id"], 0) + int(time.time() - started)
                self.cfg.save()
            self.cap.stop_buffer()
            self.rpc.set_game(None)
            self.fps.stop()
            if self.settings.get("perf_auto"):
                self.ov.show_perf = False
            self._game_mode_off(state)
            self.active = self.active_since = None
            ui = getattr(self, "ui", None)
            if ui and ui.hidden_for_game and self.settings.get("reopen_after_game", True):
                ui.open()
            if started:
                self.toast(f"Cerraste {game['name']}. Todo volvió a la normalidad.")

    # ================================================= API (desde la interfaz)
    def api_games(self, _):
        self.ui_seen = time.time()
        c = self.cfg.data
        out = []
        for g in list(self.games.values()):
            not_game = self.covers.kind(g["id"]) == "app" and g["id"] not in c.get("shown", [])
            out.append({"id": g["id"], "name": g["name"], "source": g["source"],
                        "cover": bool(self.image_path(g["id"], "cover")),
                        "hero": bool(self.image_path(g["id"], "hero")),
                        "fav": g["id"] in c["favorites"], "hidden": g["id"] in c["hidden"] or not_game,
                        "app": not_game,
                        "playtime": c["playtime"].get(g["id"], 0), "last": c["last_played"].get(g["id"], 0)})
        return {"games": out, "playing": self.active, "rev": self.covers.rev, "scanning": self.scanning}

    def api_play(self, a):
        g = self.games.get(a.get("id"))
        if not g:
            return {"ok": False}
        if self.active:
            return {"ok": False, "msg": "Ya hay un juego abierto."}
        self.cfg.data["last_played"][g["id"]] = int(time.time())
        self.cfg.save()
        if not self.demo:
            target = g["launch"]
            try:
                if IS_WIN:
                    gamescan.launch_target(target)
                elif target.startswith(("steam://", "com.epicgames")):
                    subprocess.Popen(["xdg-open", target])
                else:
                    subprocess.Popen([target], cwd=os.path.dirname(target) or None)
            except OSError as e:
                return {"ok": False, "msg": f"No se pudo abrir: {e}"}
            self.active = g["id"]
            threading.Thread(target=self._watch, args=(g,), daemon=True).start()
        on = self.settings.get("game_mode") and IS_WIN
        return {"ok": True, "msg": f"Abriendo {g['name']}" + (" · Modo juego activado" if on else "")}

    def api_toggle(self, a):
        gid = a.get("id")
        c = self.cfg.data
        if a.get("what") != "fav" and self.covers.kind(gid) == "app":
            shown = c.setdefault("shown", [])         # programa marcado por Steam: mostrar/ocultar a mano
            shown.remove(gid) if gid in shown else shown.append(gid)
            if gid in c["hidden"]:
                c["hidden"].remove(gid)
            self.cfg.save()
            return {"ok": True}
        lst = c["favorites" if a.get("what") == "fav" else "hidden"]
        lst.remove(gid) if gid in lst else lst.append(gid)
        self.cfg.save()
        return {"ok": True}

    def _open(self, path):
        if self.demo or not path:
            return
        if IS_WIN:
            os.startfile(path)
        else:
            subprocess.Popen(["xdg-open", path])

    def api_folder(self, a):
        g = self.games.get(a.get("id"))
        if g and g.get("dir") and os.path.isdir(g["dir"]):
            self._open(g["dir"])
        return {"ok": True}

    def _pick_file(self, title, filters):
        if self.demo:
            return None
        return winui.open_file(title, filters)

    def api_apps(self, _):
        """Apps del menu Inicio (incluye Microsoft Store) para agregar a mano."""
        if not self.start_apps and IS_WIN and not self.demo:
            self.start_apps = gamescan.start_apps()
        have = {g.get("launch") for g in self.games.values()}
        junk = re.compile(r"(uninstall|desinstalar|readme|help|ayuda|manual|website|sitio web|license|licencia|"
                          r"settings|configuraci|\.url$|\.txt$|\.pdf$|\.html?$)", re.I)
        out = []
        for a in self.start_apps:
            name, aid = a.get("Name", ""), a.get("AppID", "")
            if not name or junk.search(name) or junk.search(aid):
                continue
            out.append({"name": name, "appid": aid, "store": "!" in aid and "\\" not in aid,
                        "added": f"shell:AppsFolder\\{aid}" in have})
        out.sort(key=lambda x: x["name"].lower())
        return {"apps": out}

    def _add_manual(self, name, launch, gdir=None, pfn=None):
        gid = "manual:" + hashlib.md5(launch.lower().encode()).hexdigest()[:10]
        if not any(m["id"] == gid for m in self.cfg.data["manual"]):
            self.cfg.data["manual"].append({"id": gid, "name": name, "launch": launch, "dir": gdir, "pfn": pfn})
            self.cfg.save()
        self.games[gid] = {"id": gid, "name": name, "source": "manual", "dir": gdir, "launch": launch,
                           "pfn": pfn, "cover": None, "hero": None}
        self.fetch_covers()
        return {"ok": True, "msg": f"Agregado: {name}"}

    def api_add(self, a):
        if a.get("appid"):                        # app del menu Inicio / Microsoft Store
            aid = a["appid"]
            name = a.get("name") or aid
            pfn = aid.split("!")[0] if "!" in aid else None
            gdir = None
            if pfn:
                if not self.appx and IS_WIN:
                    self.appx = gamescan.appx_packages()
                for p in self.appx:
                    if p.get("PackageFamilyName") == pfn:
                        gdir = p.get("InstallLocation")
                        cfg = os.path.join(gdir or "", "MicrosoftGame.config")
                        if gdir and not os.path.isfile(cfg):    # juegos Xbox: la carpeta real esta en XboxGames
                            for x in gamescan.detect_xbox(self.appx, self.start_apps):
                                if x.get("pfn") == pfn:
                                    gdir = x["dir"]
                        break
            elif os.path.exists(aid):
                gdir = os.path.dirname(aid)
            return self._add_manual(name, f"shell:AppsFolder\\{aid}", gdir, pfn)
        path = self._pick_file("Elige el juego", [("Juegos y accesos directos", "*.exe;*.lnk;*.url"),
                                                  ("Todos los archivos", "*.*")])
        if not path:
            return {"ok": False}
        name = os.path.splitext(os.path.basename(path))[0]
        gdir = os.path.dirname(path)
        if path.lower().endswith(".exe"):
            name = gamescan.file_product_name(path) or gamescan.clean_name(name)
        return self._add_manual(name, path, gdir)

    def api_rename(self, a):
        for m in self.cfg.data["manual"]:
            if m["id"] == a.get("id"):
                m["name"] = str(a.get("name", m["name"]))[:80]
        self.cfg.save()
        self.scan()
        return {"ok": True}

    def api_remove(self, a):
        self.cfg.data["manual"] = [m for m in self.cfg.data["manual"] if m["id"] != a.get("id")]
        self.cfg.save()
        self.scan()
        return {"ok": True}

    def api_cover(self, a):
        img = self._pick_file("Elige la portada", [("Imágenes", "*.jpg;*.jpeg;*.png;*.webp")])
        if not img:
            return {"ok": False}
        self.cfg.data["covers"][a["id"]] = img
        self.cfg.save()
        return {"ok": True}

    def api_rescan(self, _):
        self.scan(wait=True)
        return {"ok": True, "msg": f"Se encontraron {len(self.games)} juegos"}

    def api_covers_refresh(self, _):
        if not self.settings.get("covers_online", True):
            return {"ok": False, "msg": "Activa \"Bajar portadas de internet\" en Ajustes"}
        self.fetch_covers(force=True)
        return {"ok": True, "msg": "Buscando portadas…"}

    def api_settings(self, a):
        changed = set()
        if "set" in a:
            for k, v in a["set"].items():
                if k in self.settings:
                    self.settings[k] = v
                    changed.add(k)
            self.cfg.save()
        if changed & {"stream_mode", "twitch_channel", "chat_url"}:
            self._apply_stream()
        if "game_folders" in changed:
            threading.Thread(target=self.scan, kwargs={"wait": True}, daemon=True).start()
        if "covers_online" in changed and self.settings["covers_online"]:
            self.fetch_covers()
        if "music_mode" in changed:
            self.ov.show_music = self.settings["music_mode"]
        if changed & {"clips", "rec_fps", "audio_device", "clip_seconds"} and self.active:
            self.cap.stop_buffer()
            self.cap.start_buffer(self.games.get(self.active, {}).get("name"))
        return {"settings": self.settings, "windows": IS_WIN}

    # ---- capturas
    def api_capture(self, a):
        act = a.get("what")
        if act == "shot":
            threading.Thread(target=self.cap.screenshot, daemon=True).start()
        elif act == "clip":
            threading.Thread(target=self.cap.save_clip, daemon=True).start()
        elif act == "rec":
            self.cap.toggle_record()
        return {"ok": True}

    def api_overlay(self, a):
        w = a.get("what")
        if w == "perf":
            on = not self.ov.show_perf
            self.ov.show_perf = on
            return {"on": on}
        if w in ("music", "stream"):
            key = w + "_mode"
            return self.api_settings({"set": {key: not self.settings.get(key)}})
        if w == "move":                     # arrastrar el chat o la musica donde quieras
            what = a.get("target")
            if a.get("done") or getattr(self.ov, "moving", None) == what:
                getattr(self.ov, "end_move", lambda: None)()
                return {"moving": None}
            getattr(self.ov, "start_move", lambda t: None)(what)
            return {"moving": what}
        return {}

    def overlay_preview(self, what, style, size="normal", scale=100):
        """PNG de muestra de un estilo para verlo en Ajustes (se dibuja una vez y se guarda)."""
        cache = self.__dict__.setdefault("_ovprev", {})
        k = (what, style, size, scale)
        sc = max(0.6, min(2.0, int(scale or 100) / 100))
        if k in cache:
            return cache[k]
        try:
            import io
            import ovstyles
            from PIL import Image
            if what == "music":
                snap = {"title": "Tu canción favorita", "artist": "Artista", "pos": 50, "dur": 120, "art_id": "prev",
                        "line": ("la línea anterior", "la línea que está sonando", "y la que viene")}
                img = ovstyles.render_music(style, snap, ovstyles._placeholder(128, (120, 60, 160)), sc)
            elif what == "chat":
                msgs = [{"id": 1, "name": "Nova_323", "color": "#9b8cff", "text": "hola chat!"},
                        {"id": 2, "name": "espectador", "color": "#1e90ff", "text": "buena partida"},
                        {"id": 3, "name": "luna_gg", "color": "#ff69b4", "text": "GG"}]
                img = ovstyles.render_chat(style, "TWITCH · tu_canal", msgs, size, sc)
            else:
                return None
            rgba = img.convert("RGBA")
            px = [(0, 0, 0, 0) if p[:3] == ovstyles.KEY else p for p in rgba.getdata()]
            rgba.putdata(px)
            buf = io.BytesIO()
            rgba.save(buf, "PNG")
            cache[k] = buf.getvalue()
            return cache[k]
        except Exception as e:
            print(f"[overlay] vista previa: {e!r}", flush=True)
            return None

    def api_gallery(self, a):
        root = capture.out_root()
        items = []
        for kind, folder in capture.FOLDERS.items():
            for f in glob.glob(os.path.join(root, folder, "*")):
                if os.path.splitext(f)[1].lower() in (".png", ".jpg", ".mp4", ".mkv"):
                    st = os.stat(f)
                    items.append({"kind": kind, "f": os.path.relpath(f, root).replace("\\", "/"),
                                  "name": os.path.splitext(os.path.basename(f))[0], "t": int(st.st_mtime),
                                  "size": st.st_size})
        items.sort(key=lambda x: -x["t"])
        return {"items": items, "folder": root}

    def _media_path(self, rel):
        root = os.path.realpath(capture.out_root())
        p = os.path.realpath(os.path.join(root, rel or ""))
        return p if p.startswith(root + os.sep) and os.path.isfile(p) else None

    def api_media_open(self, a):
        self._open(self._media_path(a.get("f")))
        return {"ok": True}

    def api_media_show(self, a):
        p = self._media_path(a.get("f"))
        if p and IS_WIN and not self.demo:
            subprocess.Popen(["explorer", "/select,", p])
        return {"ok": True}

    def api_media_delete(self, a):
        p = self._media_path(a.get("f"))
        if p and not self.demo:
            try:
                os.remove(p)
            except OSError:
                return {"ok": False, "msg": "No se pudo borrar"}
        return {"ok": True}

    def api_media_folder(self, _):
        os.makedirs(capture.out_root(), exist_ok=True)
        self._open(capture.out_root())
        return {"ok": True}

    # ---- herramientas
    def api_tools(self, _):
        f = self.cap.ff
        import audio as audio_mod
        enc = getattr(f, "encoder", None)
        enc = enc if isinstance(enc, str) else None
        return {"ffmpeg": bool(f.path), "nvenc": f.nvenc, "encoder": enc, "loopback": audio_mod.available(), "ddagrab": f.ddagrab, "audio": f.audio_devices,
                "audio_pick": _audio_label(f.pick_audio(self.settings.get("audio_device", "auto"))),
                "presentmon": self.fps.available(), "fps_error": self.fps.error,
                "fps_permission": bool(self.fps.has_permission()) if IS_WIN else False,
                "music": self.music.available, "windows": IS_WIN, "discord": self.rpc.status, "version": VERSION,
                "folder": capture.out_root()}

    def api_install_ffmpeg(self, _):
        if IS_WIN and not self.demo:
            subprocess.Popen(["cmd", "/c", "winget install -e --id Gyan.FFmpeg --accept-source-agreements "
                              "--accept-package-agreements & echo. & echo Listo, vuelve a FPSgames & pause"],
                             creationflags=0x00000010)
            threading.Thread(target=self._wait_ffmpeg, daemon=True).start()
        return {"ok": True, "msg": "Instalando FFmpeg en una ventana aparte…"}

    def _wait_ffmpeg(self):
        for _ in range(120):
            time.sleep(5)
            self.cap.ff.refresh()
            if self.cap.ff.path:
                self.toast("FFmpeg listo: ya puedes grabar y guardar clips")
                return

    def api_fps_setup(self, _):
        if not self.fps.available():
            threading.Thread(target=self.fps.download, daemon=True).start()
        ok = capture.FpsMeter.grant_permission()
        return {"ok": ok, "msg": "Permiso pedido. Cierra sesión en Windows y vuelve a entrar para que funcione."
                if ok else "No se pudo pedir el permiso"}

    # ---- optimizar
    def _game_exes(self):
        if getattr(self, "_exes_cache", None) is None:
            exes = []
            for g in self.games.values():
                l = g.get("launch") or ""
                if l.lower().endswith(".exe") and os.path.isfile(l):
                    exes.append(l)
                elif g.get("source") in ("steam", "epic", "gog") and g.get("dir"):
                    e = gamescan.pick_exe(g["dir"])
                    if e:
                        exes.append(e)
            self._exes_cache = sorted(set(exes))
        return self._exes_cache

    def api_opt_usage(self, _):
        if not hasattr(self, "usage"):
            self.usage = optimize.Usage()
        self.last_poll = time.time()
        data = self.usage.top()
        game_pids = {p.pid for p in self._game_procs()} if self.active else set()
        for r in data["procs"]:
            r["game"] = bool(game_pids & set(r["pids"]))
            r["can_close"] = not (r["system"] or r["game"] or r["exe"].lower() in OPT_KEEP)
            r.pop("pids", None)
        mem = psutil.virtual_memory() if psutil else None
        data["ram_used"] = round(mem.used / 1e9, 1) if mem else None
        data["ram_total"] = round(mem.total / 1e9, 1) if mem else None
        data["cpu_pc"] = round(psutil.cpu_percent(interval=None)) if psutil else None
        return data

    def api_opt_close(self, a):
        exe = str(a.get("exe", "")).lower()
        if not exe or exe in OPT_KEEP or exe in optimize.SYSTEM:
            return {"ok": False, "msg": "Ese programa no se puede cerrar desde aquí"}
        game_pids = {p.pid for p in self._game_procs()} if self.active else set()
        ui = getattr(self, "ui", None)                   # nunca cerrar la ventana de FPSgames
        if ui and ui.alive() and psutil:
            try:
                root = psutil.Process(ui.proc.pid)
                game_pids |= {root.pid} | {c.pid for c in root.children(recursive=True)}
            except psutil.Error:
                pass
        n = 0
        for pid, (name, sess, _, _) in optimize._snapshot().items():
            if name.lower() == exe and pid not in game_pids and sess != 0:
                try:
                    psutil.Process(pid).kill()
                    n += 1
                except (psutil.Error, OSError):
                    pass
        return {"ok": bool(n), "msg": f"Se cerró {a.get('name') or exe}" if n else "No se pudo cerrar"}

    def api_opt_state(self, _):
        if not hasattr(self, "tweaks"):
            self.tweaks = optimize.Tweaks(self.cfg)
        names = {v[0] for v in optimize._snapshot().values()}
        videos = os.path.dirname(capture.out_root())
        recs = optimize.recorders(names, videos)
        if self.settings.get("clips"):
            recs.insert(0, {"id": "fpsgames", "name": "FPSgames (clips)", "on": True, "can_toggle": True,
                            "how": "Los clips de FPSgames graban con la tarjeta de video."})
        return {"recorders": recs, "tweaks": self.tweaks.state(self._game_exes() if IS_WIN else []),
                "windows": IS_WIN, "games_with_exe": len(self._game_exes()) if IS_WIN else 0}

    def api_opt_set(self, a):
        if not hasattr(self, "tweaks"):
            self.tweaks = optimize.Tweaks(self.cfg)
        w, on = a.get("which"), bool(a.get("on"))
        if w == "rec_fpsgames":
            return self.api_settings({"set": {"clips": on}})
        if w == "rec_gamebar":
            w, on = "gamebar_off", not on
        if not IS_WIN:
            return {"ok": False}
        try:
            self.tweaks.set(w, on, self._game_exes() if w == "gpu_high" else ())
        except OSError as e:
            return {"ok": False, "msg": f"No se pudo cambiar: {e}"}
        return {"ok": True}

    def api_friends(self, _):
        sid = self.settings.get("discord_server_id")
        if not sid:
            return {"enabled": False}
        d = self.widget.fetch(sid) or {"server": None, "online": 0, "members": [], "error": "ID de servidor no válido"}
        return {"enabled": True, **d}

    # ---- perfil
    def api_profile(self, _):
        p = dict(self.cfg.data["profile"])
        c = self.cfg.data
        pt = c["playtime"]
        def mini(gid):
            g = self.games.get(gid)
            if not g:
                return None
            return {"id": gid, "name": g["name"], "source": g["source"], "playtime": pt.get(gid, 0),
                    "cover": bool(self.image_path(gid, "cover"))}
        ranking = sorted((gid for gid in pt if gid in self.games and pt[gid] > 0), key=lambda g: -pt[g])
        recent = sorted((gid for gid in c["last_played"] if gid in self.games), key=lambda g: -c["last_played"][g])
        p.update(
            has_avatar=bool(p.get("avatar") and os.path.isfile(p["avatar"])),
            has_banner=bool(p.get("banner") and os.path.isfile(p["banner"])),
            total=sum(pt.get(g, 0) for g in self.games), count=len(self.games),
            fav=mini(p.get("fav_game")) if p.get("fav_game") else (mini(ranking[0]) if ranking else None),
            fav_auto=not p.get("fav_game"),
            rotation=[mini(g) for g in recent[:4]],
            want=[x for x in (mini(g) for g in p.get("want", [])) if x],
            liked=[x for x in (mini(g) for g in c["favorites"]) if x][:8],
            top=[mini(g) for g in ranking[:6]],
        )
        p.pop("avatar", None)
        p.pop("banner", None)
        return p

    def api_profile_set(self, a):
        p = self.cfg.data["profile"]
        for k in ("name", "bio", "color", "fav_game"):
            if k in a:
                p[k] = str(a[k])[:300 if k == "bio" else 60]
        if "want_toggle" in a:
            gid = a["want_toggle"]
            p["want"].remove(gid) if gid in p["want"] else p["want"].append(gid)
        self.cfg.save()
        return {"ok": True}

    def api_profile_image(self, a):
        what = "banner" if a.get("what") == "banner" else "avatar"
        img = self._pick_file("Elige la imagen", [("Imágenes", "*.jpg;*.jpeg;*.png;*.webp;*.gif")])
        if not img:
            return {"ok": False}
        self.cfg.data["profile"][what] = img
        self.cfg.save()
        return {"ok": True}

    def api_show(self, _):
        """Otra copia de FPSgames pidio mostrar la ventana."""
        if getattr(self, "ui", None):
            threading.Thread(target=self.ui.open, daemon=True).start()
        return {"ok": True}

    def api_poll(self, _):
        self.last_poll = time.time()
        msgs, self.toasts = self.toasts, []
        np = self.music.snapshot()
        pg = self.games.get(self.active) if self.active else None
        return {"stats": self.stats.data, "fps": self.fps.fps, "toasts": msgs, "playing": self.active,
                "playing_name": pg["name"] if pg else None,
                "playing_for": int(time.time() - self.active_since) if self.active and self.active_since else None,
                "rev": self.covers.rev, "scanning": self.scanning, "covers_busy": self.covers.busy,
                "rec": self.cap.rec_seconds(), "rec_audio": self.cap.rec_audio,
                "clip_seconds": self.settings.get("clip_seconds", 30), "rec_max_min": self.settings.get("rec_max_min", 0),
                "disk_gb": self.cap.disk_free_gb() if self.cap.recording() else None,
                "buffer_gb": self.cap.buffer_gb() if self.cap.buffering() else None,
                "buffer": self.cap.buffering(), "perf": self.ov.show_perf,
                "music": self.settings.get("music_mode"), "stream": self.settings.get("stream_mode"),
                "now": {"title": np.get("title"), "artist": np.get("artist"), "playing": np.get("playing"),
                        "line": (np.get("line") or [None, None, None])[1]},
                "chat": self.chat.status if self.chat.channel else None}

    # ---- archivos servidos a la interfaz
    def image_path(self, gid, kind):
        g = self.games.get(gid)
        if not g:
            return None
        if kind == "hero":
            local = g.get("hero")
            return local if local and os.path.isfile(local) else self.covers.path(gid, "hero")
        custom = self.cfg.data["covers"].get(gid)
        if custom and os.path.isfile(custom):
            return custom
        local = g.get("cover")
        return local if local and os.path.isfile(local) else self.covers.path(gid)

    def thumb_path(self, rel):
        p = self._media_path(rel)
        if not p:
            return None
        ext = os.path.splitext(p)[1].lower()
        tdir = os.path.join(DATA_DIR, "miniaturas")
        os.makedirs(tdir, exist_ok=True)
        st = os.stat(p)
        t = os.path.join(tdir, hashlib.md5(f"{p}|{st.st_mtime}".encode()).hexdigest() + ".jpg")
        if os.path.isfile(t):
            return t
        if self.cap.ff.path and self.cap.thumbnail(p, t):
            return t
        return p if ext in (".png", ".jpg") else None


# ================================================================ servidor
def make_handler(app):
    mime = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
            ".svg": "image/svg+xml", ".mp4": "video/mp4", ".gif": "image/gif"}

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, code, body, ctype, cache=True):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "max-age=600" if cache else "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _file(self, p):
            if p and os.path.isfile(p):
                with open(p, "rb") as f:
                    return self._send(200, f.read(), mime.get(os.path.splitext(p)[1].lower(), "application/octet-stream"))
            return self._send(404, b"", "text/plain")

        def do_GET(self):
            u = urllib.parse.urlparse(self.path)
            q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
            if q.get("t") != app.token:
                return self._send(403, b"", "text/plain")
            if u.path == "/":
                with open(os.path.join(BASE_DIR, "ui.html"), "rb") as f:
                    return self._send(200, f.read(), "text/html; charset=utf-8", cache=False)
            if u.path == "/logo":
                return self._file(os.path.join(BASE_DIR, "assets", "logo.svg"))
            if u.path == "/img":
                return self._file(app.image_path(q.get("id", ""), q.get("k", "cover")))
            if u.path == "/pimg":
                return self._file(app.cfg.data["profile"].get("banner" if q.get("k") == "banner" else "avatar"))
            if u.path == "/thumb":
                return self._file(app.thumb_path(q.get("f", "")))
            if u.path == "/ovprev":
                data = app.overlay_preview(q.get("what"), q.get("style"), q.get("size", "normal"),
                                           int(q.get("scale", "100") or 100))
                return self._send(200, data, "image/png") if data else self._send(404, b"", "text/plain")
            self._send(404, b"", "text/plain")

        def do_POST(self):
            if self.headers.get("X-Token") != app.token:
                return self._send(403, b"", "text/plain")
            fn = getattr(app, "api_" + self.path.strip("/").replace("api/", ""), None)
            if not fn:
                return self._send(404, b"", "text/plain")
            n = int(self.headers.get("Content-Length", 0) or 0)
            try:
                res = fn(json.loads(self.rfile.read(n) or b"{}"))
            except Exception as e:
                res = {"ok": False, "msg": str(e)}
            self._send(200, json.dumps(res).encode(), "application/json", cache=False)

    return H


_MUTEX = None


def _instance_file():
    return os.path.join(DATA_DIR, "instancia.json")


def _write_instance(port, token):
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(_instance_file(), "w", encoding="utf-8") as fh:
            json.dump({"port": port, "token": token, "pid": os.getpid()}, fh)
    except OSError:
        pass


def _already_running():
    """Una sola copia de FPSgames: si ya hay una abierta, le pide que muestre su ventana y devuelve True."""
    global _MUTEX
    if not IS_WIN or "--smoke" in sys.argv:
        return False
    import ctypes
    import urllib.request
    _MUTEX = ctypes.windll.kernel32.CreateMutexW(None, False, "Local\\FPSgames_una_sola_copia")
    if ctypes.windll.kernel32.GetLastError() != 183:          # 183 = ya existe
        return False
    for _ in range(10):
        try:
            with open(_instance_file(), encoding="utf-8") as fh:
                info = json.load(fh)
            req = urllib.request.Request(f"http://127.0.0.1:{info['port']}/api/show", data=b"{}", method="POST",
                                         headers={"X-Token": info["token"], "Content-Type": "application/json"})
            urllib.request.urlopen(req, timeout=3).read()
            return True
        except Exception:
            time.sleep(0.5)                                     # la otra copia todavia esta arrancando
    return True                                                 # hay otra copia viva: no abrir una segunda


def main():
    global DATA_DIR, CONFIG_PATH
    print(f"[arranque] FPSgames {VERSION} · Python {sys.version.split()[0]} · {sys.platform}", flush=True)
    demo = "--demo" in sys.argv
    if demo:
        import demo as demo_mod
        DATA_DIR = os.path.join(demo_mod.DIR, "datos")      # no toca tu configuracion real
        CONFIG_PATH = os.path.join(DATA_DIR, "config.json")
    if not demo and _already_running():
        print("[arranque] FPSgames ya estaba abierto: se trae al frente y esta copia se cierra", flush=True)
        return
    app = App(demo=demo)
    server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_address[1]}/?t={app.token}"
    if not demo:
        _write_instance(server.server_address[1], app.token)

    print("[arranque] atajos", flush=True)
    if IS_WIN:
        capture.start_hotkeys({
            "shot": lambda: app.api_capture({"what": "shot"}),
            "clip": lambda: app.api_capture({"what": "clip"}),
            "rec": lambda: app.api_capture({"what": "rec"}),
            "overlay": lambda: app.api_overlay({"what": "perf"}),
            "music": lambda: app.api_overlay({"what": "music"}),
            "stream": lambda: app.api_overlay({"what": "stream"}),
            "kill": app.hotkey_kill,
        })

    if demo and "--window" not in sys.argv:
        print(url, flush=True)
        try:
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            return

    app.url = url
    if "--smoke" in sys.argv:
        threading.Thread(target=_smoke_watch, args=(app,), daemon=True).start()
    try:
        _run_ui(app, url)
    finally:
        app.cap.shutdown()
        app.fps.stop()
        if app.chat_proc and app.chat_proc.poll() is None:
            app.chat_proc.terminate()
    print("[arranque] fin", flush=True)


def _smoke_watch(app):
    """Prueba automatica: la interfaz tiene que cargar de verdad (pide la lista de juegos)."""
    t0 = time.time()
    while time.time() - t0 < 80:
        if app.ui_seen:
            print(f"SMOKE OK (interfaz: {getattr(getattr(app, 'ui', None), 'kind', '?')})", flush=True)
            break
        time.sleep(1)
    else:
        print("SMOKE FALLO: la interfaz nunca cargo", flush=True)
    os._exit(0 if app.ui_seen else 2)


class UI:
    """La ventana de FPSgames. Mientras juegas se cierra entera (no gasta nada) y queda un icono
    junto al reloj; al cerrar el juego vuelve sola."""

    def __init__(self, app, url):
        self.app, self.url = app, url
        self.proc = None
        self.kind = None                # "webview" | "navegador"
        self.started = 0
        self.closing = False            # la cerramos nosotros (no el usuario)
        self.hidden_for_game = False
        self.want_exit = False
        self.lock = threading.Lock()
        self.tray = None

    # ---- modo de ventana
    def _mode(self):
        s = self.app.settings
        if "--navegador" in sys.argv:
            return "navegador"
        # si una version anterior tuvo que usar el navegador, la ventana propia se reintenta en cada version nueva
        if s.get("ui_mode") == "navegador" and s.get("ui_mode_version") != VERSION:
            return "auto"
        return s.get("ui_mode", "auto")

    def alive(self):
        return self.proc is not None and self.proc.poll() is None

    def open(self):
        with self.lock:
            self.hidden_for_game = False
            if self.alive():
                winui.focus_window(APP_NAME)
                return
            self.app.ui_seen = None
            self.closing = False
            if self._mode() != "navegador":
                print("[ventana] abriendo ventana propia (WebView2)", flush=True)
                self.kind = "webview"
                self.proc = subprocess.Popen(winui.self_command() + ["--ui", self.url, "--data", DATA_DIR])
            else:
                self._open_browser()
            self.started = time.time()

    def _open_browser(self):
        print(f"[ventana] navegador: {winui.find_browser()}", flush=True)
        self.kind = "navegador"
        self.proc = winui.open_app_window(self.url, os.path.join(DATA_DIR, "navegador"))
        self.started = time.time()

    def close(self, for_game=False):
        with self.lock:
            self.hidden_for_game = for_game
            if not self.alive():
                return
            self.closing = True
            winui.kill_tree(self.proc.pid)
            print("[ventana] cerrada" + (" mientras juegas" if for_game else ""), flush=True)

    # ---- bucle principal (hilo principal)
    def run(self):
        if "--sin-ventana" in sys.argv:          # como mientras juegas: solo lo de fondo
            self.hidden_for_game = True
        else:
            self.open()
        self._start_tray()
        while not self.want_exit:
            time.sleep(0.5)
            with self.lock:
                if self.proc is None:
                    if self.kind == "navegador" and not self.hidden_for_game:   # sin navegador: queda en el predeterminado
                        continue
                    continue
                rc = self.proc.poll()
                failed_webview = self.kind == "webview" and not self.closing and (
                    (rc is not None and (rc != 0 or not self.app.ui_seen)) or
                    (rc is None and self.app.ui_seen is None and time.time() - self.started > 25))
                if failed_webview:
                    print(f"[ventana] WebView2 fallo (codigo {rc}); se usa la ventana del navegador", flush=True)
                    if rc is None:
                        winui.kill_tree(self.proc.pid)
                    self.app.settings["ui_mode"] = "navegador"
                    self.app.settings["ui_mode_version"] = VERSION
                    self.app.cfg.save()
                    self.app.ui_seen = None
                    self._open_browser()
                    continue
                if rc is None:
                    continue
                if self.closing:                       # la cerramos para el juego: seguir en segundo plano
                    self.proc = None
                    continue
                # el usuario cerro la ventana
                if self.kind == "navegador" and time.time() - self.app.last_poll < 5:
                    continue                           # algunos navegadores sueltan el proceso antes de cerrar
                if self.app.active:
                    print("[ventana] cerrada por el usuario con un juego abierto: sigue en segundo plano", flush=True)
                    self.proc = None
                    self.hidden_for_game = True
                    continue
                break
        if self.tray:
            try:
                self.tray.stop()
            except Exception:
                pass

    # ---- icono junto al reloj
    def _start_tray(self):
        if not IS_WIN or "--smoke" in sys.argv:
            return
        try:
            import pystray
            from PIL import Image
        except ImportError:
            return
        try:
            img = Image.open(os.path.join(BASE_DIR, "assets", "icon.png"))

            def quit_all(icon, item):
                self.want_exit = True
                self.close()

            menu = pystray.Menu(
                pystray.MenuItem("Abrir FPSgames", lambda i, it: self.open(), default=True),
                pystray.MenuItem("Cerrar el juego (emergencia)",
                                 lambda i, it: self.app.api_kill({}), enabled=lambda it: bool(self.app.active)),
                pystray.Menu.SEPARATOR,
                pystray.MenuItem("Salir de FPSgames", quit_all))
            self.tray = pystray.Icon("FPSgames", img, "FPSgames", menu)
            self.tray.run_detached()
        except Exception as e:
            print(f"[ventana] sin icono en la bandeja: {e!r}", flush=True)
            self.tray = None


def _run_ui(app, url):
    app.ui = UI(app, url)
    app.ui_kind = "ui"
    app.ui.run()


def run_window(url):
    """Proceso hijo: solo la ventana de WebView2 (con registro detallado si algo falla)."""
    import logging
    logging.basicConfig(level=logging.INFO, stream=sys.stdout, format="[webview] %(levelname)s %(message)s")
    print("[ventana-hija] importando pywebview", flush=True)
    import webview
    print(f"[ventana-hija] pywebview {getattr(webview, '__version__', '?')}", flush=True)
    w = webview.create_window(APP_NAME, url, width=1440, height=880, min_size=(1000, 640),
                              background_color="#0d0e10")
    w.events.loaded += lambda: print("[ventana-hija] pagina cargada", flush=True)
    print("[ventana-hija] abriendo (edgechromium)", flush=True)
    webview.start(gui="edgechromium")
    print("[ventana-hija] cerrada", flush=True)


def _crash(exc_text):
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(os.path.join(DATA_DIR, "error.log"), "a", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S") + "\n" + exc_text + "\n")
    except OSError:
        pass
    sys.__stderr__ and sys.__stderr__.write(exc_text)
    if IS_WIN and "--smoke" not in sys.argv:
        import ctypes
        ctypes.windll.user32.MessageBoxW(
            None, "FPSgames no pudo abrirse.\n\n" + exc_text[-1500:] +
            "\n\nEl detalle quedó en " + os.path.join(DATA_DIR, "error.log"), "FPSgames", 0x10)


if __name__ == "__main__":
    _child = "--ui" in sys.argv
    if _child and "--data" in sys.argv:
        DATA_DIR = sys.argv[sys.argv.index("--data") + 1]
    _sfx = "-ventana" if _child else ""
    # En el .exe sin consola, stdout/stderr no existen y algunas librerias fallan al escribir ahi
    if sys.stdout is None or sys.stderr is None:
        try:
            os.makedirs(DATA_DIR, exist_ok=True)
            _log = open(os.path.join(DATA_DIR, f"salida{_sfx}.log"), "w", encoding="utf-8", buffering=1)
        except OSError:
            _log = open(os.devnull, "w")
        sys.stdout = sys.stdout or _log
        sys.stderr = sys.stderr or _log
    try:
        import faulthandler
        os.makedirs(DATA_DIR, exist_ok=True)
        _crashf = open(os.path.join(DATA_DIR, f"crash{_sfx}.log"), "w", encoding="utf-8")
        faulthandler.enable(_crashf, all_threads=True)
    except Exception:
        pass
    if _child:
        try:
            run_window(sys.argv[sys.argv.index("--ui") + 1])
        except BaseException:
            import traceback
            print(traceback.format_exc(), flush=True)
            sys.exit(3)
        sys.exit(0)
    try:
        main()
    except SystemExit:
        raise
    except BaseException:
        import traceback
        _crash(traceback.format_exc())
        sys.exit(1)
