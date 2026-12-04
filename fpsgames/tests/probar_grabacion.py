"""Prueba en Windows (CI): grabar 6 segundos de pantalla y que quede un .mp4."""
import glob
import os
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["FPSGAMES_OUT"] = tempfile.mkdtemp()
import capture  # noqa: E402

ffdir = sys.argv[1] if len(sys.argv) > 1 else None
if ffdir:
    os.environ["PATH"] = ffdir + os.pathsep + os.environ["PATH"]


class Cfg:
    data = {"settings": {"rec_fps": 30, "audio_device": "none", "rec_max_min": 0, "clips": True, "clip_seconds": 15}}


msgs = []
cap = capture.Capture(Cfg(), msgs.append)
print("ffmpeg:", cap.ff.path, "| ddagrab:", cap.ff.ddagrab, "| nvenc:", cap.ff.nvenc)
print("codificadores disponibles:", [e[0] for e in cap.ff.encoders])
cap.toggle_record()
for _ in range(40):                      # da tiempo a que pruebe otros metodos si el primero falla
    time.sleep(1)
    if (cap.rec_seconds() or 0) >= 5:
        break
print("segundos grabados:", cap.rec_seconds(), "| con:", cap.ff.encoder, "| ddagrab:", cap.ff.ddagrab)
if not cap.recording():
    print("avisos:", msgs)
    print("error ffmpeg:", cap.last_error())
    sys.exit("FALLO: la grabacion se corto")
cap.toggle_record()
for _ in range(30):
    if any("Grabación" in m or "grabación" in m for m in msgs):
        break
    time.sleep(1)
files = glob.glob(os.path.join(os.environ["FPSGAMES_OUT"], "Grabaciones", "*"))
print("avisos:", msgs)
print("ddagrab despues:", cap.ff.ddagrab, "| error ffmpeg:", cap.last_error()[-400:])
print("archivos:", [(os.path.basename(f), os.path.getsize(f)) for f in files])
if not any(f.endswith(".mp4") and os.path.getsize(f) > 10000 for f in files):
    sys.exit("FALLO: no quedó el video")
print("GRABACION OK")

# ---- clips: "todo desde que abriste el juego"
Cfg.data["settings"]["clip_seconds"] = -1
Cfg.data["settings"]["clips_cpu"] = True        # el PC de prueba no tiene GPU: permitir clips con CPU
msgs.clear()
cap.start_buffer("Prueba")
time.sleep(17)
print("clips activos:", cap.buffering(), "| ocupan:", cap.buffer_gb(), "GB")
cap.save_clip()
time.sleep(3)
cap.stop_buffer()
clips = glob.glob(os.path.join(os.environ["FPSGAMES_OUT"], "Clips", "*.mp4"))
print("avisos clips:", msgs, "| archivos:", [(os.path.basename(f), os.path.getsize(f)) for f in clips])
if not clips or os.path.isdir(cap.buf_dir):
    sys.exit("FALLO: clip sin limite")
print("CLIPS OK")

# ---- grabacion con el sonido del PC (captura directa por la entrada de FFmpeg)
import json  # noqa: E402
import subprocess  # noqa: E402

Cfg.data["settings"]["audio_device"] = "auto"
msgs.clear()
print("audio elegido:", cap.ff.pick_audio("auto"))
cap.toggle_record()
time.sleep(7)
print("segundos grabados (con audio):", cap.rec_seconds(), "| audio ok:", cap.rec_audio)
import importlib  # noqa: E402
try:
    importlib.import_module("soundcard")
    print("soundcard se carga bien")
except Exception as e:
    sys.exit(f"FALLO: soundcard no carga: {e!r}")
cap.toggle_record()
for _ in range(30):
    if any("guardada" in m for m in msgs):
        break
    time.sleep(1)
vids = sorted(glob.glob(os.path.join(os.environ["FPSGAMES_OUT"], "Grabaciones", "*.mp4")), key=os.path.getmtime)
probe = os.path.join(os.path.dirname(cap.ff.path), "ffprobe.exe")
info = json.loads(subprocess.run([probe, "-v", "error", "-show_streams", "-show_format", "-of", "json", vids[-1]],
                                 capture_output=True, text=True).stdout or "{}")
tipos = [s.get("codec_type") for s in info.get("streams", [])]
dur = float(info.get("format", {}).get("duration", 0))
print("avisos audio:", msgs, "| pistas:", tipos, "| duracion:", round(dur, 1))
durs = {s.get("codec_type"): float(s.get("duration", 0) or 0) for s in info.get("streams", [])}
print("duracion por pista:", durs)
if "audio" not in tipos or not 4 <= dur <= 20:
    sys.exit("FALLO: grabacion con audio")
print("AUDIO OK")
