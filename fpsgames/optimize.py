"""
Optimizar: que esta gastando el PC y ajustes rapidos para jugar mejor.

- Uso de CPU y RAM por programa con la misma fuente que el Administrador de tareas
  (NtQuerySystemInformation): NO abre los procesos, asi no molesta a los anticheats.
- Grabadores en segundo plano duplicados (Game Bar, NVIDIA, SteelSeries, Discord...).
- Ajustes rapidos sin permisos de administrador y reversibles (solo HKEY_CURRENT_USER).
"""
import ctypes
import os
import time

IS_WIN = os.name == "nt"
if IS_WIN:
    import winreg

SYSTEM = {"system idle process", "system", "registry", "smss.exe", "csrss.exe", "wininit.exe", "services.exe",
          "lsass.exe", "svchost.exe", "winlogon.exe", "dwm.exe", "fontdrvhost.exe", "memory compression",
          "secure system", "lsaiso.exe", "spoolsv.exe", "sihost.exe", "ctfmon.exe", "explorer.exe",
          "taskhostw.exe", "runtimebroker.exe", "searchindexer.exe", "msmpeng.exe", "audiodg.exe",
          "wudfhost.exe", "conhost.exe", "dllhost.exe", "startmenuexperiencehost.exe", "shellexperiencehost.exe",
          "searchapp.exe", "searchui.exe", "textinputhost.exe", "applicationframehost.exe", "smartscreen.exe",
          "securityhealthservice.exe", "nissrv.exe", "lockapp.exe", "wmiprvse.exe", "unsecapp.exe",
          "fpsgames.exe", "fpsgames-portable.exe", "python.exe", "pythonw.exe", "taskmgr.exe", "nvdisplay.container.exe"}

FRIENDLY = {"brave.exe": "Brave", "firefox.exe": "Firefox", "chrome.exe": "Chrome", "msedge.exe": "Microsoft Edge",
            "discord.exe": "Discord", "obs64.exe": "OBS Studio", "steam.exe": "Steam", "steamwebhelper.exe": "Steam",
            "epicgameslauncher.exe": "Epic Games", "claude.exe": "Claude", "spotify.exe": "Spotify",
            "msedgewebview2.exe": "Ventanas web (WebView2)", "nvcontainer.exe": "NVIDIA", "nvidia share.exe": "NVIDIA (grabación)",
            "steelseriesgg.exe": "SteelSeries GG", "steelseriesggclient.exe": "SteelSeries GG",
            "steelseriesengine.exe": "SteelSeries GG", "onedrive.exe": "OneDrive", "teams.exe": "Teams",
            "msmpeng.exe": "Antivirus de Windows", "wallpaper64.exe": "Wallpaper Engine", "wallpaper32.exe": "Wallpaper Engine",
            "rainmeter.exe": "Rainmeter", "gamebar.exe": "Xbox Game Bar", "gamebarftserver.exe": "Xbox Game Bar"}


# ------------------------------------------------------------------ uso por programa
class _UStr(ctypes.Structure):
    _fields_ = [("Length", ctypes.c_ushort), ("MaximumLength", ctypes.c_ushort), ("Buffer", ctypes.c_void_p)]


class _SPI(ctypes.Structure):
    _fields_ = [("NextEntryOffset", ctypes.c_ulong), ("NumberOfThreads", ctypes.c_ulong),
                ("WorkingSetPrivateSize", ctypes.c_longlong), ("HardFaultCount", ctypes.c_ulong),
                ("NumberOfThreadsHighWatermark", ctypes.c_ulong), ("CycleTime", ctypes.c_ulonglong),
                ("CreateTime", ctypes.c_longlong), ("UserTime", ctypes.c_longlong), ("KernelTime", ctypes.c_longlong),
                ("ImageName", _UStr), ("BasePriority", ctypes.c_long), ("UniqueProcessId", ctypes.c_void_p),
                ("InheritedFromUniqueProcessId", ctypes.c_void_p), ("HandleCount", ctypes.c_ulong),
                ("SessionId", ctypes.c_ulong), ("UniqueProcessKey", ctypes.c_void_p),
                ("PeakVirtualSize", ctypes.c_size_t), ("VirtualSize", ctypes.c_size_t),
                ("PageFaultCount", ctypes.c_ulong), ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t)]


def _snapshot():
    """{pid: (nombre, sesion, tiempo_cpu_100ns, ram_bytes)} sin abrir ningun proceso."""
    out = {}
    if IS_WIN:
        nt = ctypes.windll.ntdll
        size = 1 << 20
        while True:
            buf = ctypes.create_string_buffer(size)
            ret = ctypes.c_ulong()
            st = nt.NtQuerySystemInformation(5, buf, size, ctypes.byref(ret)) & 0xFFFFFFFF
            if st == 0xC0000004:                    # buffer chico
                size = max(size * 2, ret.value + 65536)
                continue
            if st != 0:
                return out
            break
        base = ctypes.addressof(buf)
        off = 0
        while True:
            spi = _SPI.from_address(base + off)
            pid = spi.UniqueProcessId or 0
            name = ctypes.wstring_at(spi.ImageName.Buffer, spi.ImageName.Length // 2) if spi.ImageName.Buffer else (
                "System Idle Process" if pid == 0 else "System")
            out[pid] = (name, spi.SessionId, spi.UserTime + spi.KernelTime, spi.WorkingSetPrivateSize or spi.WorkingSetSize)
            if not spi.NextEntryOffset:
                break
            off += spi.NextEntryOffset
        return out
    try:
        import psutil
        for p in psutil.process_iter(["name", "cpu_times", "memory_info"]):
            ct = p.info["cpu_times"]
            mi = p.info["memory_info"]
            out[p.pid] = (p.info["name"] or "?", 1, int((ct.user + ct.system) * 1e7) if ct else 0, mi.rss if mi else 0)
    except Exception:
        pass
    return out


class Usage:
    def __init__(self):
        self.prev = None
        self.prev_t = None
        self.cpus = os.cpu_count() or 1

    def top(self, n=14):
        snap = _snapshot()
        now = time.monotonic()
        rows = {}
        for pid, (name, sess, cpu, ram) in snap.items():
            key = name.lower()
            r = rows.setdefault(key, {"name": FRIENDLY.get(key, name.rsplit(".", 1)[0]), "exe": name, "cpu": 0.0,
                                      "ram": 0, "pids": [], "system": key in SYSTEM or sess == 0 or pid in (0, 4)})
            r["ram"] += ram
            r["pids"].append(pid)
            if self.prev and pid in self.prev and self.prev[pid][0] == name:
                dt = (now - self.prev_t) * 1e7 * self.cpus
                r["cpu"] += max(0, cpu - self.prev[pid][2]) / dt * 100 if dt else 0
        self.prev, self.prev_t = snap, now
        rows.pop("system idle process", None)
        lst = sorted(rows.values(), key=lambda r: (r["cpu"], r["ram"]), reverse=True)
        total_cpu = sum(r["cpu"] for r in rows.values())
        for r in lst:
            r["cpu"] = round(r["cpu"], 1)
            r["ram"] = round(r["ram"] / 1e6)
        return {"procs": lst[:n], "cpu_total": round(min(total_cpu, 100), 1)}


# ------------------------------------------------------------------ registro (solo usuario actual)
def _get(path, name):
    if not IS_WIN:
        return None
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, path) as k:
            return winreg.QueryValueEx(k, name)[0]
    except OSError:
        return None


def _set(path, name, value, kind=None):
    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, path, 0, winreg.KEY_SET_VALUE) as k:
        if value is None:
            try:
                winreg.DeleteValue(k, name)
            except OSError:
                pass
        else:
            winreg.SetValueEx(k, name, 0, kind or (winreg.REG_DWORD if isinstance(value, int) else winreg.REG_SZ), value)


GAMEDVR = r"Software\Microsoft\Windows\CurrentVersion\GameDVR"
GCS = r"System\GameConfigStore"
GPUPREF = r"Software\Microsoft\DirectX\UserGpuPreferences"
GAMEBAR = r"Software\Microsoft\GameBar"


def recorders(running_names, videos_dir):
    """Grabadores de clips que pueden estar grabando en segundo plano mientras juegas."""
    names = {n.lower() for n in running_names}
    out = []
    gamebar_on = (_get(GAMEDVR, "AppCaptureEnabled") != 0) and (_get(GCS, "GameDVR_Enabled") != 0)
    if IS_WIN:
        out.append({"id": "gamebar", "name": "Xbox Game Bar", "on": gamebar_on, "can_toggle": True,
                    "how": "FPSgames lo puede apagar con el interruptor."})
    if any(n.startswith("steelseries") for n in names) or os.path.isdir(os.path.join(videos_dir, "SteelSeries Moments")):
        out.append({"id": "steelseries", "name": "SteelSeries GG Moments", "on": any(n.startswith("steelseries") for n in names),
                    "can_toggle": False, "how": "En SteelSeries GG › Moments, apaga la grabación automática."})
    if "nvidia share.exe" in names or os.path.isdir(os.path.join(videos_dir, "NVIDIA")):
        out.append({"id": "nvidia", "name": "NVIDIA (repetición instantánea)", "on": "nvidia share.exe" in names,
                    "can_toggle": False, "how": "Aprieta Alt+Z › Repetición instantánea › Desactivar."})
    if "discord.exe" in names and os.path.isdir(os.path.join(videos_dir, "Discord Clips")):
        out.append({"id": "discord", "name": "Discord Clips", "on": True, "can_toggle": False,
                    "how": "En Discord: Ajustes › Clips › desactiva \"Activar clips\"."})
    if "obs64.exe" in names:
        out.append({"id": "obs", "name": "OBS Studio", "on": True, "can_toggle": False,
                    "how": "Si transmites, en OBS usa el codificador NVIDIA NVENC (no x264) para no cargar la CPU."})
    return out


class Tweaks:
    """Ajustes rapidos reversibles. Guarda el valor anterior para poder deshacer."""

    def __init__(self, cfg):
        self.cfg = cfg

    @property
    def backup(self):
        return self.cfg.data.setdefault("tweaks_backup", {})

    def state(self, game_exes):
        s = {
            "gamebar_off": _get(GAMEDVR, "AppCaptureEnabled") == 0 and _get(GCS, "GameDVR_Enabled") == 0,
            "gamemode_on": _get(GAMEBAR, "AutoGameModeEnabled") != 0,
            "gpu_high": bool(game_exes) and all(
                str(_get(GPUPREF, e) or "").startswith("GpuPreference=2") for e in game_exes),
        }
        return s

    def set(self, which, on, game_exes=()):
        b = self.backup
        if which == "gamebar_off":
            if on:
                b.setdefault("gamebar", {"cap": _get(GAMEDVR, "AppCaptureEnabled"), "dvr": _get(GCS, "GameDVR_Enabled")})
                _set(GAMEDVR, "AppCaptureEnabled", 0)
                _set(GCS, "GameDVR_Enabled", 0)
            else:
                old = b.pop("gamebar", {"cap": 1, "dvr": 1})
                _set(GAMEDVR, "AppCaptureEnabled", old.get("cap") if old.get("cap") is not None else 1)
                _set(GCS, "GameDVR_Enabled", old.get("dvr") if old.get("dvr") is not None else 1)
        elif which == "gamemode_on":
            if on:
                b.setdefault("gamemode", _get(GAMEBAR, "AutoGameModeEnabled"))
                _set(GAMEBAR, "AutoGameModeEnabled", 1)
            else:
                _set(GAMEBAR, "AutoGameModeEnabled", b.pop("gamemode", None) if "gamemode" in b else 0)
        elif which == "gpu_high":
            old = b.setdefault("gpu", {})
            for e in game_exes:
                if on:
                    old.setdefault(e, _get(GPUPREF, e))
                    _set(GPUPREF, e, "GpuPreference=2;")
                else:
                    _set(GPUPREF, e, old.pop(e, None))
        self.cfg.save()
