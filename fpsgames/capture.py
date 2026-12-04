"""
Capturas, clips, grabacion de pantalla, contador de FPS y overlay de FPSgames.
Solo Windows. Usa FFmpeg (captura con Desktop Duplication + NVENC si hay NVIDIA)
y PresentMon (de Intel, el mismo que usan las herramientas de benchmark) para los FPS.
"""
import ctypes
import glob
import json
import math
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
from collections import deque
from datetime import datetime

IS_WIN = os.name == "nt"
# carpeta donde esta instalado FPSgames (ahi el instalador deja ffmpeg\bin y tools\PresentMon.exe)
APP_DIR = os.path.dirname(sys.executable) if getattr(sys, "frozen", False) else os.path.dirname(os.path.abspath(__file__))
NO_WINDOW = 0x08000000 if IS_WIN else 0

try:
    import psutil
except ImportError:
    psutil = None


def out_root():
    return os.environ.get("FPSGAMES_OUT") or os.path.join(os.path.expanduser("~"), "Videos", "FPSgames")


FOLDERS = {"shot": "Capturas", "clip": "Clips", "rec": "Grabaciones"}


def out_dir(kind):
    d = os.path.join(out_root(), FOLDERS[kind])
    os.makedirs(d, exist_ok=True)
    return d


def stamp():
    return datetime.now().strftime("%Y-%m-%d_%H-%M-%S")


def safe_name(s):
    s = re.sub(r'[^\w\- ]+', "", s or "").strip()
    return s[:40] or "Escritorio"


# ------------------------------------------------------------- FFmpeg
def find_ffmpeg():
    bundled = os.path.join(APP_DIR, "ffmpeg", "bin", "ffmpeg.exe" if IS_WIN else "ffmpeg")
    if os.path.isfile(bundled):
        return bundled
    p = shutil.which("ffmpeg")
    if p:
        return p
    if IS_WIN:
        local = os.environ.get("LOCALAPPDATA", "")
        cands = [os.path.join(local, "Microsoft", "WinGet", "Links", "ffmpeg.exe")]
        cands += glob.glob(os.path.join(local, "Microsoft", "WinGet", "Packages", "Gyan.FFmpeg*", "*", "bin", "ffmpeg.exe"))
        cands += [r"C:\ffmpeg\bin\ffmpeg.exe"]
        for c in cands:
            if os.path.isfile(c):
                return c
    return None


class FFmpeg:
    def __init__(self):
        self.path = find_ffmpeg()
        self.ddagrab = False
        self.nvenc = False
        self.audio_devices = []
        if self.path:
            self._probe()

    def refresh(self):
        self.path = find_ffmpeg()
        if self.path:
            self._probe()

    def _run(self, args, timeout=15):
        try:
            r = subprocess.run([self.path, "-hide_banner", *args], capture_output=True, text=True,
                               errors="ignore", timeout=timeout, creationflags=NO_WINDOW)
            return r.stdout + r.stderr
        except (OSError, subprocess.TimeoutExpired):
            return ""

    # codificadores en orden de preferencia: (nombre, argumentos, formato de imagen)
    ENCODERS = [
        ("h264_nvenc", ["-preset", "p4", "-rc", "vbr", "-cq", "23", "-b:v", "0"], "yuv420p"),   # NVIDIA
        ("h264_amf", ["-quality", "balanced", "-rc", "cqp", "-qp_i", "22", "-qp_p", "24"], "nv12"),  # AMD
        ("h264_qsv", ["-preset", "veryfast", "-global_quality", "23"], "nv12"),                 # Intel
        ("h264_mf", ["-b:v", "12M", "-rate_control", "cbr"], "nv12"),                           # Windows
        ("libx264", ["-preset", "ultrafast", "-crf", "24"], "yuv420p"),
        ("mpeg4", ["-q:v", "4"], "yuv420p"),                                                    # siempre esta
    ]

    def _probe(self):
        self.ddagrab = "ddagrab" in self._run(["-filters"])
        enc = self._run(["-encoders"])
        has_nv = shutil.which("nvidia-smi") is not None or os.path.isfile(r"C:\Windows\System32\nvidia-smi.exe")
        self.encoders = [e for e in self.ENCODERS if re.search(rf"\s{e[0]}\s", enc) and (e[0] != "h264_nvenc" or has_nv)]
        if not self.encoders:
            self.encoders = [self.ENCODERS[-1]]
        self.nvenc = self.encoders[0][0] == "h264_nvenc"
        out = self._run(["-list_devices", "true", "-f", "dshow", "-i", "dummy"])
        devs = []
        for line in out.splitlines():
            m = re.search(r'"([^"]+)"\s*\(audio\)', line)
            if m:
                devs.append(m.group(1))
        self.audio_devices = devs

    @property
    def encoder(self):
        return self.encoders[0][0] if getattr(self, "encoders", None) else "mpeg4"

    def drop_encoder(self):
        """El codificador actual fallo: pasar al siguiente. False si ya no quedan."""
        if len(getattr(self, "encoders", [])) > 1:
            self.encoders.pop(0)
            self.nvenc = self.encoders[0][0] == "h264_nvenc"
            return True
        return False

    def pick_audio(self, setting):
        """None (sin audio) | ("pipe",) sonido del PC capturado directo | ("dshow", nombre) un dispositivo."""
        if setting == "none":
            return None
        if setting and setting not in ("auto", "pc"):
            return ("dshow", setting) if setting in self.audio_devices else None
        import audio
        if audio.available():
            return ("pipe",)
        for d in self.audio_devices:                     # respaldo: Mezcla estereo si esta activada
            if re.search(r"mezcla est|stereo mix|what u hear|cable output|loopback", d, re.I):
                return ("dshow", d)
        return None

    def input_args(self, fps, audio):
        """Argumentos de entrada + codificacion de video (y audio si hay)."""
        name, enc_args, pix = (self.encoders[0] if getattr(self, "encoders", None) else self.ENCODERS[-1])
        a = []
        vf = []
        if self.ddagrab:
            a += ["-f", "lavfi", "-i", f"ddagrab=output_idx=0:framerate={fps}"]
            if name != "h264_nvenc":                  # NVENC toma la imagen directo de la GPU
                vf = ["hwdownload", "format=bgra", f"format={pix}"]
        else:
            a += ["-f", "gdigrab", "-framerate", str(fps), "-draw_mouse", "1", "-i", "desktop"]
            vf = ["scale=trunc(iw/2)*2:trunc(ih/2)*2", f"format={pix}"]
        if audio and audio[0] == "pipe":
            a += ["-f", "s16le", "-ar", "48000", "-ac", "2", "-i", "{AUDIO_PIPE}"]
        elif audio:
            a += ["-f", "dshow", "-i", f"audio={audio[1]}"]
        a += ["-map", "0:v"] + (["-map", "1:a", "-c:a", "aac", "-b:a", "160k"] if audio else [])
        if audio and audio[0] == "pipe":
            a += ["-af", "aresample=async=1000"]  # rellena huecos y mantiene el audio al ritmo del video
        if vf:
            a += ["-vf", ",".join(vf)]
        a += ["-c:v", name, *enc_args, "-g", str(fps * 2)]
        return a


# --------------------------------------------------------- Capturador
class Capture:
    def __init__(self, cfg, notify):
        self.cfg = cfg
        self.notify = notify
        self.ff = FFmpeg()
        self.rec_proc = None
        self.rec_file = None
        self.rec_start = 0
        self.rec_audio = False
        self.buf_proc = None
        self.buf_dir = os.path.join(os.environ.get("TEMP", "/tmp"), "fpsgames_replay")
        self.game_name = None
        self.lock = threading.Lock()

    @property
    def s(self):
        return self.cfg.data["settings"]

    def _need_ffmpeg(self):
        if not self.ff.path:
            self.notify("Falta FFmpeg. Instálalo desde Ajustes > Capturas.")
            return False
        return True

    def _spawn(self, args, tag="grabacion"):
        """Lanza FFmpeg dejando sus errores en un registro (para saber que paso si falla)."""
        log_dir = os.path.join(out_root(), ".registros")
        os.makedirs(log_dir, exist_ok=True)
        log = open(os.path.join(log_dir, f"ffmpeg-{tag}.log"), "w", encoding="utf-8", errors="ignore")
        p = subprocess.Popen([self.ff.path, "-hide_banner", "-loglevel", "error", "-y", *args],
                             stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=log,
                             creationflags=NO_WINDOW)
        p._log_path = log.name
        return p

    def _spawn_av(self, args, audio, tag):
        """Lanza FFmpeg y, si el audio viene del PC, le conecta la captura de sonido."""
        f = None
        if audio and audio[0] == "pipe":
            import audio as audio_mod
            f = audio_mod.AudioFeeder(mic=bool(self.s.get("rec_mic")))
            pipe = f.create_pipe()
            args = [pipe if x == "{AUDIO_PIPE}" else x for x in args]
            f.start()
        p = self._spawn(args, tag)
        p._feeder = f
        return p

    def last_error(self, tag="grabacion"):
        try:
            with open(os.path.join(out_root(), ".registros", f"ffmpeg-{tag}.log"), encoding="utf-8", errors="ignore") as f:
                return f.read()[-600:].strip()
        except OSError:
            return ""

    def _fallback_gdi(self, tag):
        """La grabacion murio al partir: segun el error, dejar la captura rapida (ddagrab)
        o pasar al siguiente codificador. True si hay algo nuevo que probar."""
        err = self.last_error(tag)
        print(f"[captura] FFmpeg fallo al partir ({tag}, {self.ff.encoder}, ddagrab={self.ff.ddagrab}): {err[-300:]!r}", flush=True)
        if self.ff.ddagrab and re.search(r"ddagrab|d3d11|duplicat|output pad", err, re.I):
            self.ff.ddagrab = False
            return True
        if re.search(r"encoder|nvenc|amf|qsv|_mf|mfx|cuda|cannot load|no capable devices|openencode", err, re.I) \
                and self.ff.drop_encoder():
            return True
        if self.ff.ddagrab:
            self.ff.ddagrab = False
            return True
        return self.ff.drop_encoder()

    # ---- captura de pantalla
    def screenshot(self):
        path = os.path.join(out_dir("shot"), f"{safe_name(self.game_name)}_{stamp()}.png")
        ok = False
        if self.ff.path and self.ff.ddagrab:
            try:
                subprocess.run([self.ff.path, "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi",
                                "-i", "ddagrab=output_idx=0:framerate=10", "-vf", "hwdownload,format=bgra",
                                "-frames:v", "1", path], timeout=8, creationflags=NO_WINDOW,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                ok = os.path.isfile(path)
            except (OSError, subprocess.TimeoutExpired):
                ok = False
        if not ok:
            try:
                import mss
                import mss.tools
                with mss.mss() as sct:
                    shot = sct.grab(sct.monitors[1])
                    mss.tools.to_png(shot.rgb, shot.size, output=path)
                ok = True
            except Exception:
                ok = False
        self.notify("Captura guardada" if ok else "No se pudo sacar la captura")
        _beep()
        return ok

    # ---- grabacion
    def recording(self):
        return self.rec_proc is not None and self.rec_proc.poll() is None

    def rec_seconds(self):
        return int(time.time() - self.rec_start) if self.recording() else None

    def toggle_record(self):
        with self.lock:
            if self.recording():
                return self._stop_record()
            if not self._need_ffmpeg():
                return False
            fps = int(self.s.get("rec_fps", 60))
            audio = self.ff.pick_audio(self.s.get("audio_device", "auto"))
            name = f"{safe_name(self.game_name)}_{stamp()}"
            # se graba en MKV (si algo se corta, el video igual sirve) y al terminar se pasa a MP4
            self.rec_file = os.path.join(out_dir("rec"), name + ".mkv")
            self.rec_args = self.ff.input_args(fps, audio) + [self.rec_file]
            self.rec_proc = self._spawn_av(self.rec_args, audio, "grabacion")
            self.rec_start = time.time()
            time.sleep(0.6)
            fd = getattr(self.rec_proc, "_feeder", None)
            self.rec_audio = bool(audio) and (fd is None or fd.ok)
            threading.Thread(target=self._watch_record, args=(self.rec_proc,), daemon=True).start()
            mic = " + micrófono" if self.rec_audio and self.s.get("rec_mic") else ""
            self.notify("Grabando" + (f" con audio{mic}" if self.rec_audio else " (sin audio del PC)"))
            _beep()
            return True

    def _watch_record(self, proc):
        """Corta sola al llegar al limite y avisa si FFmpeg se detuvo por su cuenta."""
        while proc is self.rec_proc:
            if proc.poll() is not None and time.time() - self.rec_start < 6 and self._fallback_gdi("grabacion"):
                fps = int(self.s.get("rec_fps", 60))
                audio = self.ff.pick_audio(self.s.get("audio_device", "auto"))
                _quit(proc)
                self.rec_args = self.ff.input_args(fps, audio) + [self.rec_file]
                proc = self.rec_proc = self._spawn_av(self.rec_args, audio, "grabacion")
                self.rec_start = time.time()
                continue
            if proc.poll() is not None:
                self.rec_proc = None
                self._finish(self.rec_file, time.time() - self.rec_start, cut=True)
                return
            limit = int(self.s.get("rec_max_min", 0) or 0) * 60
            if limit and time.time() - self.rec_start >= limit:
                with self.lock:
                    if proc is self.rec_proc:
                        self._stop_record(reason="Llegó al límite de tiempo. ")
                return
            time.sleep(1)

    def _stop_record(self, reason=""):
        p = self.rec_proc
        self.rec_proc = None
        _quit(p)
        dur = time.time() - self.rec_start
        threading.Thread(target=self._finish, args=(self.rec_file, dur, False, reason), daemon=True).start()
        return True

    def _finish(self, mkv, dur, cut=False, reason=""):
        mp4 = mkv[:-4] + ".mp4"
        ok = False
        if os.path.isfile(mkv) and os.path.getsize(mkv) > 0:
            subprocess.run([self.ff.path, "-hide_banner", "-loglevel", "error", "-y", "-i", mkv, "-c", "copy",
                            "-movflags", "+faststart", mp4], creationflags=NO_WINDOW,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if os.path.isfile(mp4) and os.path.getsize(mp4) > 0:
                os.remove(mkv)
                ok = True
            else:
                ok = True                       # queda el .mkv, que igual se puede ver
        mins, secs = int(dur // 60), int(dur % 60)
        if not ok:
            self.notify("La grabación no se pudo guardar")
        elif cut:
            self.notify(f"La grabación se detuvo sola ({mins}:{secs:02d}). Quedó guardada.")
        else:
            self.notify(f"{reason}Grabación guardada ({mins}:{secs:02d})")
        _beep()

    def buffer_gb(self):
        """Espacio que ocupan ahora los clips en segundo plano."""
        try:
            return round(sum(os.path.getsize(f) for f in glob.glob(os.path.join(self.buf_dir, "buf_*.ts"))) / 1e9, 1)
        except OSError:
            return 0

    def disk_free_gb(self):
        try:
            return round(shutil.disk_usage(out_dir("rec")).free / 1e9, 1)
        except OSError:
            return None

    # ---- clips (repeticion instantanea)
    def buffering(self):
        return self.buf_proc is not None and self.buf_proc.poll() is None

    def gpu_path(self):
        """True si se graba entero con la tarjeta de video (captura ddagrab + codificador de la GPU)."""
        return bool(self.ff.ddagrab) and self.ff.encoder in ("h264_nvenc", "h264_amf", "h264_qsv")

    def start_buffer(self, game_name=None):
        self.game_name = game_name
        if not (IS_WIN and self.s.get("clips") and self.ff.path) or self.buffering():
            return
        if not self.gpu_path() and not self.s.get("clips_cpu"):
            # grabar todo el rato con el procesador le quita rendimiento al juego: mejor no
            self.notify("Clips en pausa: en este PC se grabarían con el procesador y bajarían tus FPS")
            return
        shutil.rmtree(self.buf_dir, ignore_errors=True)
        os.makedirs(self.buf_dir, exist_ok=True)
        fps = int(self.s.get("rec_fps", 60))
        seg = 5
        secs = int(self.s.get("clip_seconds", 30))
        # clip_seconds <= 0: guardar todo desde que se abrio el juego (sin reciclar pedazos)
        wrap = ["-segment_wrap", str(math.ceil(secs / seg) + 3)] if secs > 0 else []
        audio = self.ff.pick_audio(self.s.get("audio_device", "auto"))
        args = self.ff.input_args(fps, audio) + [
            "-force_key_frames", f"expr:gte(t,n_forced*{seg})",
            "-f", "segment", "-segment_time", str(seg), *wrap,
            "-segment_format", "mpegts", "-reset_timestamps", "1",
            os.path.join(self.buf_dir, "buf_%06d.ts")]
        self.buf_proc = self._spawn_av(args, audio, "clips")
        threading.Thread(target=self._watch_buffer, args=(self.buf_proc, game_name), daemon=True).start()

    def _watch_buffer(self, proc, game_name):
        time.sleep(5)
        if proc is self.buf_proc and proc.poll() is not None:
            self.buf_proc = None
            if self._fallback_gdi("clips"):
                self.start_buffer(game_name)          # vuelve a revisar si sigue siendo con la GPU
            else:
                self.notify("Los clips no pudieron arrancar (revisa Ajustes › Capturas)")

    def stop_buffer(self):
        p, self.buf_proc = self.buf_proc, None
        _quit(p)
        if p:                                  # liberar el espacio que ocupaban los clips en segundo plano
            shutil.rmtree(self.buf_dir, ignore_errors=True)
        self.game_name = None if not self.recording() else self.game_name

    def save_clip(self):
        if not self.buffering():
            self.notify("Los clips se graban mientras juegas (actívalos en Ajustes).")
            return False
        segs = sorted(glob.glob(os.path.join(self.buf_dir, "buf_*.ts")), key=os.path.getmtime)
        segs = segs[:-1]                     # el ultimo todavia se esta escribiendo
        secs = int(self.s.get("clip_seconds", 30))
        if secs > 0:
            segs = segs[-math.ceil(secs / 5):]
        if not segs:
            self.notify("Espera unos segundos y vuelve a intentar.")
            return False
        lst = os.path.join(self.buf_dir, "list.txt")
        with open(lst, "w", encoding="utf-8") as f:
            for s in segs:
                f.write("file '" + s.replace("\\", "/").replace("'", "'\\''") + "'\n")
        out = os.path.join(out_dir("clip"), f"{safe_name(self.game_name)}_{stamp()}.mp4")
        subprocess.run([self.ff.path, "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0",
                        "-i", lst, "-c", "copy", "-movflags", "+faststart", out],
                       creationflags=NO_WINDOW, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        ok = os.path.isfile(out)
        dur = len(segs) * 5
        txt = f"{dur // 60} min {dur % 60:02d} s" if dur >= 60 else f"{dur} s"
        self.notify(f"Clip guardado (últimos {txt})" if ok else "No se pudo guardar el clip")
        _beep()
        return ok

    def thumbnail(self, video, dest):
        if not self.ff.path:
            return False
        subprocess.run([self.ff.path, "-hide_banner", "-loglevel", "error", "-y", "-ss", "1", "-i", video,
                        "-frames:v", "1", "-vf", "scale=480:-2", dest], creationflags=NO_WINDOW,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)
        return os.path.isfile(dest)

    def shutdown(self):
        if self.recording():
            self._stop_record()
        self.stop_buffer()


def _quit(p):
    if not p:
        return
    try:
        if p.poll() is None:
            p.stdin.write(b"q")
            p.stdin.flush()
        p.wait(timeout=10)
        feeder = getattr(p, "_feeder", None)
        if feeder:
            feeder.stop()
    except Exception:
        try:
            p.kill()
        except Exception:
            pass
        feeder = getattr(p, "_feeder", None)
        if feeder:
            feeder.stop()


def _beep():
    if IS_WIN:
        try:
            import winsound
            winsound.MessageBeep(winsound.MB_OK)
        except Exception:
            pass


# ----------------------------------------------------- FPS (PresentMon)
class FpsMeter:
    RELEASES = "https://api.github.com/repos/GameTechDev/PresentMon/releases/latest"

    def __init__(self, tools_dir, notify):
        self.tools_dir = tools_dir
        self.notify = notify
        self.proc = None
        self.frames = deque(maxlen=4000)   # (t, ms)
        self.fps = None
        self.low1 = None
        self.error = None
        self.downloading = False

    @property
    def exe(self):
        bundled = os.path.join(APP_DIR, "tools", "PresentMon.exe")
        if os.path.isfile(bundled):
            return bundled
        return os.path.join(self.tools_dir, "PresentMon.exe")

    def available(self):
        return os.path.isfile(self.exe)

    def download(self):
        if self.downloading or self.available():
            return
        self.downloading = True
        try:
            url = None
            try:
                req = urllib.request.Request(self.RELEASES, headers={"User-Agent": "FPSgames"})
                rel = json.load(urllib.request.urlopen(req, timeout=20))
                url = next(a["browser_download_url"] for a in rel["assets"]
                           if re.fullmatch(r"PresentMon-[\d.]+-x64\.exe", a["name"]))
            except Exception:
                # respaldo sin la API de GitHub: la pagina "latest" redirige a la ultima etiqueta
                req = urllib.request.Request("https://github.com/GameTechDev/PresentMon/releases/latest",
                                             headers={"User-Agent": "FPSgames"})
                tag = urllib.request.urlopen(req, timeout=20).geturl().rstrip("/").split("/")[-1]
                url = f"https://github.com/GameTechDev/PresentMon/releases/download/{tag}/PresentMon-{tag.lstrip('v')}-x64.exe"
            os.makedirs(self.tools_dir, exist_ok=True)
            tmp = self.exe + ".part"
            urllib.request.urlretrieve(url, tmp)
            os.replace(tmp, self.exe)
            self.notify("Contador de FPS listo")
        except Exception:
            self.notify("No se pudo descargar PresentMon (revisa tu internet)")
        finally:
            self.downloading = False

    @staticmethod
    def has_permission():
        """True si Windows ya deja leer los FPS (sin pedir nada): administrador o grupo
        'Usuarios del registro de rendimiento' activo en la sesion."""
        if not IS_WIN:
            return False
        try:
            out = subprocess.run(["whoami", "/groups", "/fo", "csv", "/nh"], capture_output=True, text=True,
                                 errors="ignore", timeout=5, creationflags=NO_WINDOW).stdout
            return "S-1-5-32-559" in out or "S-1-16-12288" in out
        except Exception:
            return True                  # si no se puede saber, intentar igual

    def set_pids(self, pids):
        self.pids = set(pids)

    def start(self, pids=()):
        """Mide los FPS del juego: escucha todas las ventanas y se queda con el proceso del juego
        que mas cuadros dibuja (no el launcher ni otra cosa que vaya a los Hz del monitor)."""
        self.stop()
        self.fps = self.low1 = None
        self.error = None
        self.pids = set(pids)
        self._frames = {}
        if not IS_WIN:
            return
        if not self.available():
            threading.Thread(target=self.download, daemon=True).start()
            return
        if not self.has_permission():
            self.error = "permiso"
            return
        try:
            self.proc = subprocess.Popen(
                [self.exe, "--output_stdout", "--stop_existing_session", "--session_name", "FPSgames",
                 "--no_console_stats", "--exclude", "dwm.exe"],
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="ignore",
                creationflags=NO_WINDOW)
        except OSError:
            self.error = "permiso"
            return
        threading.Thread(target=self._read, args=(self.proc,), daemon=True).start()
        threading.Thread(target=self._compute, args=(self.proc,), daemon=True).start()

    def _read(self, proc):
        """Por cada cuadro solo guarda (hora, ms) del proceso del juego: casi no gasta CPU."""
        col = pidcol = None
        got_any = False
        for line in proc.stdout:
            if col is None:
                parts = line.strip().split(",")
                for name in ("MsBetweenPresents", "FrameTime", "msBetweenPresents"):
                    if name in parts:
                        col = parts.index(name)
                        break
                if "ProcessID" in parts:
                    pidcol = parts.index("ProcessID")
                if col is None and re.search(r"access|denied|privilege|administrator", line, re.I):
                    self.error = "permiso"
                continue
            parts = line.split(",", max(col, pidcol or 0) + 1)
            try:
                pid = int(parts[pidcol]) if pidcol is not None else 0
                if self.pids and pid not in self.pids:
                    continue
                ms = float(parts[col])
            except (ValueError, IndexError):
                continue
            if ms > 0:
                got_any = True
                q = self._frames.get(pid)
                if q is None:
                    q = self._frames[pid] = deque(maxlen=3000)
                q.append((time.monotonic(), ms))
        if not got_any and self.error is None and proc is self.proc:
            self.error = "sin datos"

    def _compute(self, proc):
        """Dos veces por segundo calcula FPS y 1% low del proceso que mas cuadros dibuja."""
        while proc is self.proc:
            time.sleep(0.5)
            now = time.monotonic()
            best, best_n = None, 0
            for pid, q in list(self._frames.items()):
                n = sum(1 for t, _ in reversed(q) if now - t <= 1.0)
                if n > best_n:
                    best, best_n = pid, n
            if not best:
                continue
            q = self._frames[best]
            last = [m for t, m in q if now - t <= 1.0]
            if last:
                self.fps = round(1000 * len(last) / sum(last))
            window = sorted((m for t, m in q if now - t <= 10), reverse=True)
            if len(window) >= 50:
                self.low1 = round(1000 / window[max(0, len(window) // 100 - 1)])

    def stop(self):
        p, self.proc = self.proc, None
        if p:
            try:
                p.terminate()
            except Exception:
                pass
        self.fps = self.low1 = None

    @staticmethod
    def grant_permission():
        """Agrega al usuario al grupo 'Usuarios del registro de rendimiento' (SID S-1-5-32-559)
        para que PresentMon pueda leer los FPS sin abrir la app como administrador."""
        if not IS_WIN:
            return False
        user = f"{os.environ.get('USERDOMAIN', '')}\\{os.environ.get('USERNAME', '')}"
        ps = f"Add-LocalGroupMember -SID 'S-1-5-32-559' -Member '{user}' -ErrorAction SilentlyContinue"
        r = ctypes.windll.shell32.ShellExecuteW(None, "runas", "powershell.exe",
                                                f'-NoProfile -WindowStyle Hidden -Command "{ps}"', None, 0)
        return r > 32


# --------------------------------------------------------- Atajos
HOTKEYS = {
    "shot": "<ctrl>+<shift>+s",
    "clip": "<ctrl>+<shift>+c",
    "rec": "<ctrl>+<shift>+r",
    "overlay": "<ctrl>+<shift>+f",
    "music": "<ctrl>+<shift>+m",
    "stream": "<ctrl>+<shift>+t",
    "kill": "<ctrl>+<shift>+k",
}


def start_hotkeys(actions):
    try:
        from pynput import keyboard
    except ImportError:
        return None

    def wrap(fn):
        return lambda: threading.Thread(target=fn, daemon=True).start()

    h = keyboard.GlobalHotKeys({HOTKEYS[k]: wrap(fn) for k, fn in actions.items() if k in HOTKEYS})
    h.daemon = True
    h.start()
    return h
