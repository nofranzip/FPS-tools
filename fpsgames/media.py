"""
Modo musica: lee lo que esta sonando en Windows (Spotify, YouTube en el navegador,
reproductor de Windows... cualquier app que salga en los controles multimedia de Windows)
y busca la letra sincronizada en LRCLIB (https://lrclib.net, gratis y de codigo abierto).
"""
import asyncio
import json
import os
import re
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

UA = "FPSgames/1.0 (https://github.com/nofranzip/FPS-tools)"

_wmc = None
_streams = None
for _pkg in ("winrt", "winsdk"):
    try:
        _wmc = __import__(_pkg + ".windows.media.control", fromlist=["GlobalSystemMediaTransportControlsSessionManager"])
    except Exception:
        continue
    try:
        _streams = __import__(_pkg + ".windows.storage.streams", fromlist=["DataReader"])
    except Exception:
        _streams = None
    break

JUNK = re.compile(r"\s*[\(\[](official|oficial|lyric|letra|audio|video|visualizer|hd|4k|mv|m/v)[^\)\]]*[\)\]]", re.I)


def clean(title, artist):
    title = JUNK.sub("", title or "").strip()
    artist = re.sub(r"\s*-\s*Topic$", "", artist or "").strip()
    artist = re.sub(r"VEVO$", "", artist).strip()
    # titulos de YouTube tipo "Artista - Cancion"
    if " - " in title and (not artist or artist.lower() in title.lower() or len(title.split(" - ")) == 2):
        a, t = title.split(" - ", 1)
        if not artist or artist.lower() in a.lower() or a.lower() in artist.lower() or len(a) < 40:
            artist, title = a.strip(), t.strip()
    title = re.sub(r"\s*\((ft|feat)\.?[^)]*\)", "", title, flags=re.I).strip()
    return title, artist


def parse_lrc(text):
    lines = []
    for raw in (text or "").splitlines():
        stamps = re.findall(r"\[(\d+):(\d+(?:\.\d+)?)\]", raw)
        words = re.sub(r"\[[^\]]*\]", "", raw).strip()
        for m, s in stamps:
            lines.append((int(m) * 60 + float(s), words))
    lines.sort()
    return lines


class Lyrics:
    def __init__(self, cache_dir):
        self.cache_path = os.path.join(cache_dir, "letras.json")
        try:
            with open(self.cache_path, "r", encoding="utf-8") as f:
                self.cache = json.load(f)
        except (OSError, ValueError):
            self.cache = {}
        self.lock = threading.Lock()

    def _get(self, path, params):
        url = "https://lrclib.net/api/" + path + "?" + urllib.parse.urlencode(params)
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return json.load(r)
        except Exception:
            return None

    def find(self, title, artist, duration=None):
        key = f"{artist}|{title}".lower()
        if key in self.cache:
            return self.cache[key]
        res = None
        if artist and duration:
            res = self._get("get", {"track_name": title, "artist_name": artist, "duration": int(duration)})
        if not res or not res.get("syncedLyrics"):
            found = self._get("search", {"track_name": title, "artist_name": artist} if artist else {"q": title}) or []
            if not found and artist:
                found = self._get("search", {"q": f"{artist} {title}"}) or []
            synced = [x for x in found if x.get("syncedLyrics")]
            pool = synced or found
            if duration and pool:
                pool.sort(key=lambda x: abs((x.get("duration") or 0) - duration))
            res = pool[0] if pool else res
        data = {"synced": (res or {}).get("syncedLyrics"), "plain": (res or {}).get("plainLyrics"),
                "instrumental": bool((res or {}).get("instrumental"))}
        with self.lock:
            self.cache[key] = data
            try:
                with open(self.cache_path, "w", encoding="utf-8") as f:
                    json.dump(self.cache, f, ensure_ascii=False)
            except OSError:
                pass
        return data


class NowPlaying:
    """Hilo que mantiene 'que esta sonando' y la linea de letra actual."""

    def __init__(self, cache_dir, needed=lambda: True):
        self.needed = needed
        self.lyrics = Lyrics(cache_dir)
        self.available = _wmc is not None
        self.art_dir = cache_dir
        self.state = {"title": None, "artist": None, "app": None, "playing": False,
                      "pos": 0.0, "dur": None, "lines": [], "plain": False, "instrumental": False,
                      "art": None, "art_id": None}
        self._art_tries = 0
        self._pos_at = time.time()
        self._key = None
        if self.available:
            threading.Thread(target=self._loop, daemon=True).start()

    async def _read(self):
        mgr = await _wmc.GlobalSystemMediaTransportControlsSessionManager.request_async()
        s = mgr.get_current_session()
        if not s:
            return None
        props = await s.try_get_media_properties_async()
        tl = s.get_timeline_properties()
        info = s.get_playback_info()
        pos = tl.position.total_seconds() if tl and tl.position else 0.0
        dur = tl.end_time.total_seconds() if tl and tl.end_time else None
        upd = tl.last_updated_time if tl else None
        playing = int(info.playback_status) == 4
        if playing and upd:
            try:
                pos += (datetime.now(timezone.utc) - upd).total_seconds()
            except Exception:
                pass
        return {"title": props.title, "artist": props.artist, "app": s.source_app_user_model_id,
                "playing": playing, "pos": max(0.0, pos), "dur": dur if dur and dur > 1 else None,
                "thumb": getattr(props, "thumbnail", None)}

    async def _thumb_bytes(self, ref):
        """Lee la portada que Windows ya tiene de la cancion (Spotify, YouTube...). Sin internet."""
        stream = await ref.open_read_async()
        size = int(stream.size)
        if not size or size > 8_000_000:
            return None
        reader = _streams.DataReader(stream.get_input_stream_at(0))
        await reader.load_async(size)
        try:
            buf = bytearray(size)
            reader.read_bytes(buf)
            return bytes(buf)
        except Exception:
            ibuf = reader.read_buffer(size)
            return bytes(memoryview(ibuf))

    def _save_art(self, loop, ref, key):
        """Una vez por cancion: guarda la portada chiquita (256 px) en el cache."""
        if ref is None or _streams is None:
            return False
        try:
            data = loop.run_until_complete(self._thumb_bytes(ref))
            if not data:
                return False
            import io
            from PIL import Image
            img = Image.open(io.BytesIO(data)).convert("RGB")
            # YouTube manda la miniatura 16:9 con la portada al centro: recortar cuadrado
            w, h = img.size
            if w > h * 1.2:
                img = img.crop(((w - h) // 2, 0, (w - h) // 2 + h, h))
            img.thumbnail((256, 256))
            path = os.path.join(self.art_dir, "portada_actual.png")
            img.save(path)
            self.state.update(art=path, art_id=f"{key}|{time.time():.0f}")
            return True
        except Exception as e:
            if not getattr(self, "_art_warned", False):
                print(f"[musica] sin portada: {e!r}", flush=True)
                self._art_warned = True
            return False

    def _loop(self):
        loop = asyncio.new_event_loop()
        while True:
            if not self.needed():           # nadie lo esta mostrando: no preguntar a Windows
                self.state.update(title=None, playing=False)
                self._key = None
                time.sleep(2)
                continue
            try:
                d = loop.run_until_complete(self._read())
            except Exception as e:
                if not getattr(self, "_warned", False):
                    print(f"[musica] no se pudo leer lo que suena: {e!r}", flush=True)
                    self._warned = True
                d = None
            if d and d["title"]:
                title, artist = clean(d["title"], d["artist"])
                key = f"{artist}|{title}"
                self.state.update(title=title, artist=artist, app=d["app"], playing=d["playing"], dur=d["dur"])
                self.state["pos"] = d["pos"]
                self._pos_at = time.time()
                if key != self._key:
                    self._key = key
                    self._art_tries = 0
                    self.state.update(lines=[], plain=False, instrumental=False, art=None, art_id=None)
                    threading.Thread(target=self._fetch, args=(key, title, artist, d["dur"]), daemon=True).start()
                # la portada a veces llega un par de segundos despues del titulo: probar hasta 3 veces
                if self.state["art"] is None and self._art_tries < 3:
                    self._art_tries += 1
                    self._save_art(loop, d.get("thumb"), key)
            else:
                self.state.update(title=None, playing=False)
                self._key = None
            time.sleep(1)

    def _fetch(self, key, title, artist, dur):
        data = self.lyrics.find(title, artist, dur)
        if key != self._key:
            return
        lines = parse_lrc(data.get("synced"))
        self.state.update(lines=lines, plain=bool(not lines and data.get("plain")),
                          instrumental=data.get("instrumental", False))

    def position(self):
        p = self.state["pos"]
        if self.state["playing"]:
            p += time.time() - self._pos_at
        return p

    def current(self):
        """(anterior, actual, siguiente) lineas de letra."""
        lines = self.state["lines"]
        if not lines:
            return None
        p = self.position() + 0.25
        i = -1
        for n, (t, _) in enumerate(lines):
            if t <= p:
                i = n
            else:
                break
        get = lambda k: lines[k][1] if 0 <= k < len(lines) else ""
        return get(i - 1), get(i), get(i + 1)

    def snapshot(self):
        s = dict(self.state)
        cur = self.current()
        s.pop("lines", None)
        s["line"] = cur
        s["pos"] = self.position()
        return s
