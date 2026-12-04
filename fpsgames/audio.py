"""
Audio para grabaciones y clips, sin configurar nada en Windows:
- Sonido del PC: captura directa de lo que suena (WASAPI loopback, igual que OBS).
- Microfono: opcional, se mezcla con el sonido del PC.
Se le entrega a FFmpeg como audio crudo (48 kHz, estereo, 16 bits) por su entrada estandar.
Si no hay sonido sonando, manda silencio para que el video no se trabe.
"""
import threading
import time

RATE = 48000
CHANNELS = 2


def available():
    import importlib.util
    try:
        return all(importlib.util.find_spec(m) is not None for m in ("soundcard", "numpy"))
    except Exception:
        return False


class AudioFeeder:
    def __init__(self, mic=False, notify=None):
        self.mic = mic
        self.notify = notify or (lambda m: None)
        self.proc = None
        self.stop_flag = threading.Event()
        self.thread = None
        self.ok = False                 # True si de verdad se esta capturando el sonido del PC

    def start(self, proc):
        self.proc = proc
        self.stop_flag.clear()
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def stop(self):
        """Corta el audio: FFmpeg ve el fin del audio y termina el archivo (con -shortest)."""
        self.stop_flag.set()
        if self.thread:
            self.thread.join(timeout=3)
        try:
            if self.proc and self.proc.stdin:
                self.proc.stdin.close()
        except Exception:
            pass

    def _recorders(self, sc):
        recs = []
        try:
            spk = sc.default_speaker()
            loop = sc.get_microphone(str(spk.name), include_loopback=True)
            recs.append(loop.recorder(samplerate=RATE, channels=CHANNELS, blocksize=RATE // 100))
        except Exception as e:
            print(f"[audio] sin sonido del PC: {e!r}", flush=True)
        if self.mic:
            try:
                recs.append(sc.default_microphone().recorder(samplerate=RATE, channels=CHANNELS, blocksize=RATE // 100))
            except Exception as e:
                print(f"[audio] sin microfono: {e!r}", flush=True)
        return recs

    def _run(self):
        try:
            import ctypes
            ctypes.windll.ole32.CoInitializeEx(None, 0)
        except Exception:
            pass
        np = None
        recs = []
        try:
            import numpy as np
            import soundcard as sc
            recs = self._recorders(sc)
        except Exception as e:
            print(f"[audio] no se pudo iniciar la captura: {e!r}", flush=True)
        opened = []
        try:
            for r in recs:
                opened.append(r.__enter__())
        except Exception as e:
            print(f"[audio] no se pudo abrir un dispositivo: {e!r}", flush=True)
        self.ok = bool(opened)
        t0 = time.perf_counter()
        written = 0
        try:
            while not self.stop_flag.is_set():
                expected = int((time.perf_counter() - t0) * RATE)
                chunks = []
                for r in opened:
                    try:
                        d = r.record(numframes=None)
                    except Exception:
                        d = None
                    if d is not None and len(d):
                        chunks.append(d)
                if np is not None and chunks:
                    n = max(len(c) for c in chunks)
                    mix = np.zeros((n, CHANNELS), dtype=np.float32)
                    for c in chunks:
                        c = c[:, :CHANNELS] if c.shape[1] >= CHANNELS else np.repeat(c, CHANNELS, axis=1)
                        mix[:len(c)] += c
                    frames = mix
                else:
                    frames = None
                have = written + (len(frames) if frames is not None else 0)
                # si no llego sonido (nada sonando), rellenar con silencio para seguir al ritmo del reloj
                missing = expected - have - RATE // 20
                if missing > 0:
                    pad = b"\x00" * (missing * CHANNELS * 2)
                else:
                    pad = b""
                out = b""
                if frames is not None:
                    out = (np.clip(frames, -1, 1) * 32767).astype("<i2").tobytes()
                    written += len(frames)
                if pad:
                    written += missing
                try:
                    if out:
                        self.proc.stdin.write(out)
                    if pad:
                        self.proc.stdin.write(pad)
                except (BrokenPipeError, OSError, ValueError):
                    break
                time.sleep(0.01)
        finally:
            for r, rec in zip(opened, recs):
                try:
                    rec.__exit__(None, None, None)
                except Exception:
                    pass
