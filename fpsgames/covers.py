"""
Portadas de los juegos. Lo UNICO que FPSgames baja de internet (aparte de Discord/Twitch/letras
si tu los activas). Se bajan una vez y quedan guardadas; sin internet no se pone portada y se
vuelve a intentar mas tarde.

Fuentes (todas publicas, sin cuenta ni clave):
  1. Steam: imagen de biblioteca 600x900 por ID del juego (para juegos de Steam o que esten en Steam).
  2. Microsoft Store: poster del catalogo publico (juegos Xbox / Store, como Fortnite o Minecraft).
  3. Wikipedia: imagen del articulo del juego (portada de caja) para el resto.
Ademas, para juegos de Steam, guarda si Steam los marca como "programa" (Krita, OBS...) para
no mezclarlos con los juegos.
"""
import hashlib
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

UA = "FPSgames/1.3 (https://github.com/nofranzip/FPS-tools)"
RETRY_AFTER = 3 * 86400          # si no se encontro, reintentar a los 3 dias
OFFLINE_RETRY = 10 * 60          # si no habia internet, reintentar a los 10 min


def _norm_name(s):
    s = (s or "").lower().replace("&", "and")
    s = re.sub(r"[®™©:'’\-–—!.,()\[\]]", " ", s)
    s = re.sub(r"\b(the|edition|game of the year|goty|definitive|remastered|deluxe|standard)\b", " ", s)
    return re.sub(r"\s+", " ", s).strip()


class Offline(Exception):
    pass


def _get(url, as_json=False, timeout=12):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "es-CL,es;q=0.9,en;q=0.8"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            data = r.read()
    except urllib.error.HTTPError as e:
        if e.code in (403, 404, 410):
            return None
        raise Offline(str(e))
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise Offline(str(e))
    return json.loads(data) if as_json else data


def _is_image(b):
    return bool(b) and (b[:3] == b"\xff\xd8\xff" or b[:8] == b"\x89PNG\r\n\x1a\n" or b[:4] == b"RIFF") and len(b) > 3000


# ---------------------------------------------------------------- Steam
def steam_images(appid):
    """(portada, fondo) como bytes, o None."""
    cover = None
    for url in (f"https://shared.steamstatic.com/store_item_assets/steam/apps/{appid}/library_600x900_2x.jpg",
                f"https://shared.steamstatic.com/store_item_assets/steam/apps/{appid}/library_600x900.jpg",
                f"https://cdn.cloudflare.steamstatic.com/steam/apps/{appid}/library_600x900.jpg"):
        b = _get(url)
        if _is_image(b):
            cover = b
            break
    hero = None
    for url in (f"https://shared.steamstatic.com/store_item_assets/steam/apps/{appid}/library_hero.jpg",
                f"https://cdn.cloudflare.steamstatic.com/steam/apps/{appid}/library_hero.jpg"):
        b = _get(url)
        if _is_image(b):
            hero = b
            break
    return cover, hero


def steam_details(appid):
    d = _get(f"https://store.steampowered.com/api/appdetails?appids={appid}&filters=basic,genres&l=english", as_json=True)
    try:
        info = d[str(appid)]
        if info.get("success"):
            return info["data"]
    except (TypeError, KeyError):
        pass
    return None


SOFTWARE_GENRES = {"animation & modeling", "design & illustration", "utilities", "video production",
                   "audio production", "photo editing", "software training", "web publishing", "education",
                   "accounting", "game development", "movie", "documentary"}


def is_software(det):
    """Steam a veces marca programas (Krita, OBS, Wallpaper Engine) como 'game': se mira el genero."""
    if det.get("type") in ("application", "tool", "video", "music", "advertising", "series", "episode"):
        return True
    genres = {g.get("description", "").lower() for g in det.get("genres", [])} - {"indie", "free to play", "early access"}
    return bool(genres) and genres <= SOFTWARE_GENRES


def steam_search(name):
    """ID de Steam del juego con ese nombre (coincidencia exacta normalizada) o None."""
    d = _get("https://store.steampowered.com/api/storesearch/?" +
             urllib.parse.urlencode({"term": name, "l": "spanish", "cc": "CL"}), as_json=True)
    want = _norm_name(name)
    for it in (d or {}).get("items", []):
        if _norm_name(it.get("name")) == want:
            return it.get("id")
    return None


# ---------------------------------------------------------------- Microsoft Store
def msstore_images(pfn):
    url = ("https://displaycatalog.mp.microsoft.com/v7.0/products/lookup?" +
           urllib.parse.urlencode({"alternateId": "PackageFamilyName", "value": pfn, "market": "CL",
                                   "languages": "es-cl,es,en-us,neutral", "fieldsTemplate": "details"}))
    d = _get(url, as_json=True)
    try:
        imgs = d["Products"][0]["LocalizedProperties"][0]["Images"]
    except (TypeError, KeyError, IndexError):
        return None, None

    def pick(*purposes):
        for p in purposes:
            for im in imgs:
                if im.get("ImagePurpose") == p and im.get("Uri"):
                    u = im["Uri"]
                    return ("https:" + u) if u.startswith("//") else u
        return None
    c = pick("Poster", "BoxArt", "Tile")
    h = pick("SuperHeroArt", "TitledHeroArt", "Hero", "ImageGallery")
    cover = _get(c + ("?w=600" if "store-images" in c else "")) if c else None
    hero = _get(h + ("?w=1920" if "store-images" in h else "")) if h else None
    return (cover if _is_image(cover) else None), (hero if _is_image(hero) else None)


# ---------------------------------------------------------------- Wikipedia
def wikipedia_image(name):
    for lang, extra in (("en", " video game"), ("es", " videojuego"), ("en", "")):
        d = _get(f"https://{lang}.wikipedia.org/w/api.php?" + urllib.parse.urlencode({
            "action": "query", "format": "json", "generator": "search", "gsrsearch": name + extra,
            "gsrlimit": 3, "prop": "pageimages", "piprop": "thumbnail", "pithumbsize": 600, "redirects": 1}),
            as_json=True)
        pages = sorted(((d or {}).get("query", {}).get("pages", {}) or {}).values(), key=lambda p: p.get("index", 99))
        want = _norm_name(name)
        for p in pages:
            title = _norm_name(re.sub(r"\s*\(.*?\)", "", p.get("title", "")))
            if p.get("thumbnail") and (title == want or title.startswith(want) or want.startswith(title)):
                b = _get(p["thumbnail"]["source"])
                if _is_image(b):
                    return b
    return None


# ---------------------------------------------------------------- administrador
class Covers:
    def __init__(self, data_dir, on_update=None):
        self.dir = os.path.join(data_dir, "portadas")
        os.makedirs(self.dir, exist_ok=True)
        self.index_path = os.path.join(self.dir, "indice.json")
        try:
            with open(self.index_path, "r", encoding="utf-8") as f:
                self.index = json.load(f)
        except (OSError, ValueError):
            self.index = {}
        self.on_update = on_update
        self.rev = 0
        self.queue = []
        self.lock = threading.Lock()
        self.busy = False
        self.offline = False

    def _file(self, gid, kind):
        return os.path.join(self.dir, hashlib.md5(gid.encode()).hexdigest()[:16] + ("_fondo" if kind == "hero" else "") + ".jpg")

    def path(self, gid, kind="cover"):
        p = self._file(gid, kind)
        return p if os.path.isfile(p) else None

    def kind(self, gid):
        """'app' si Steam dice que es un programa y no un juego."""
        return (self.index.get(gid) or {}).get("type")

    def _save_index(self):
        tmp = self.index_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.index, f, ensure_ascii=False)
        os.replace(tmp, self.index_path)

    def request(self, games, force=False):
        now = time.time()
        with self.lock:
            for g in games:
                if g.get("source") == "steam" and g.get("cover") and not force and \
                        (self.index.get(g["id"]) or {}).get("checked"):
                    continue                                   # Steam ya tiene su portada en el disco
                st = self.index.get(g["id"]) or {}
                if not force:
                    if self.path(g["id"]) and st.get("checked"):
                        continue
                    if st.get("miss") and now - st["miss"] < RETRY_AFTER:
                        continue
                    if st.get("offline") and now - st["offline"] < OFFLINE_RETRY:
                        continue
                if g["id"] not in [q["id"] for q in self.queue]:
                    self.queue.append(g)
            if self.queue and not self.busy:
                self.busy = True
                threading.Thread(target=self._work, daemon=True).start()

    def _work(self):
        try:
            while True:
                with self.lock:
                    if not self.queue:
                        return
                    g = self.queue.pop(0)
                try:
                    self._fetch(g)
                    self.offline = False
                except Offline:
                    self.offline = True
                    with self.lock:
                        for x in [g] + self.queue:
                            self.index.setdefault(x["id"], {})["offline"] = time.time()
                        self.queue.clear()
                    self._save_index()
                    return
                except Exception as e:
                    print(f"[portadas] {g.get('name')}: {e!r}", flush=True)
                time.sleep(0.25)
        finally:
            self.busy = False

    def _fetch(self, g):
        gid, name = g["id"], g.get("name") or ""
        st = {"checked": time.time()}
        cover = hero = None
        appid = None
        if g.get("source") == "steam":
            appid = gid.split(":", 1)[1]
        if g.get("source") == "xbox" and g.get("pfn"):
            cover, hero = msstore_images(g["pfn"])
        if not cover and not appid and name:
            appid = steam_search(name)
        has_local = g.get("source") == "steam" and g.get("cover") and os.path.isfile(g["cover"])
        if appid:
            if not cover and not has_local:
                cover, hero2 = steam_images(appid)
                hero = hero or hero2
            if g.get("source") == "steam":
                det = steam_details(appid)
                if det:
                    st["type"] = "app" if is_software(det) else "game"
                    if not cover and not has_local and det.get("header_image"):
                        b = _get(det["header_image"])
                        cover = b if _is_image(b) else None
        if not cover and not has_local and name:
            cover = wikipedia_image(name)
        if cover:
            with open(self._file(gid, "cover"), "wb") as f:
                f.write(cover)
        elif not has_local:
            st["miss"] = time.time()
        if hero:
            with open(self._file(gid, "hero"), "wb") as f:
                f.write(hero)
        with self.lock:
            self.index[gid] = st
        self._save_index()
        if cover or hero or st.get("type"):
            self.rev += 1
            if self.on_update:
                self.on_update()
