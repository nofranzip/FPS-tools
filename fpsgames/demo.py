"""Datos de prueba para ver la interfaz sin juegos instalados:  python fpsgames.py --demo"""
import math
import os
import random
import tempfile
import time

DIR = os.path.join(tempfile.gettempdir(), "fpsgames_demo")
os.environ.setdefault("FPSGAMES_OUT", os.path.join(DIR, "salida"))

GAMES = [
    ("Nebula Drift", "steam", (40, 30, 120), (240, 90, 200)),
    ("Ironvale", "steam", (20, 30, 40), (200, 120, 60)),
    ("Pixel Raiders", "xbox", (20, 120, 90), (250, 230, 90)),
    ("Hollow Peaks", "steam", (30, 40, 70), (170, 210, 255)),
    ("Neon Circuit", "steam", (10, 10, 40), (0, 230, 255)),
    ("Frostbound", "gog", (180, 220, 245), (30, 60, 110)),
    ("Skyforge", "steam", (240, 140, 50), (60, 20, 40)),
    ("Dust & Echoes", "pc", (150, 100, 60), (40, 25, 20)),
    ("Tidebreaker", "steam", (10, 70, 110), (120, 240, 220)),
    ("Last Ember", "steam", (60, 10, 10), (255, 150, 40)),
    ("Gearheart", "manual", (60, 60, 60), (230, 180, 70)),
    ("Moonlit Harbor", "steam", (20, 20, 60), (250, 240, 200)),
    ("Bloque Mundo", "manual", (60, 120, 40), (140, 90, 50)),
    ("Velocity X", "epic", (200, 20, 40), (20, 20, 30)),
    ("Arcane Tides", "steam", (70, 20, 110), (90, 200, 255)),
    ("Rust Runners", "steam", (90, 50, 30), (220, 200, 160)),
    ("Starfall Arena", "xbox", (20, 20, 30), (255, 220, 80)),
    ("Quiet Woods", "gog", (25, 60, 35), (200, 230, 150)),
]


def _font(size):
    from PIL import ImageFont
    for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "C:/Windows/Fonts/segoeuib.ttf",
              "C:/Windows/Fonts/arialbd.ttf"):
        if os.path.isfile(f):
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()


def _art(path, name, c1, c2, w, h, seed, title=True):
    from PIL import Image, ImageDraw, ImageFilter
    rnd = random.Random(seed)
    im = Image.new("RGB", (w, h))
    px = im.load()
    for y in range(h):
        t = y / h
        for x in range(0, w):
            k = t * 0.8 + (x / w) * 0.2
            px[x, y] = tuple(int(c1[i] * (1 - k) + c2[i] * k) for i in range(3))
    d = ImageDraw.Draw(im, "RGBA")
    # sol / luna
    cx, cy, r = rnd.randint(w // 4, 3 * w // 4), rnd.randint(h // 6, h // 3), rnd.randint(w // 10, w // 5)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=c2 + (150,))
    # montañas en capas
    for layer in range(4):
        base = int(h * (0.45 + layer * 0.13))
        pts = [(0, h)]
        x = 0
        while x <= w:
            pts.append((x, base - rnd.randint(0, int(h * 0.18))))
            x += rnd.randint(w // 10, w // 5)
        pts += [(w, h)]
        shade = 0.85 - layer * 0.2
        col = tuple(int(c1[i] * shade * 0.6) for i in range(3)) + (230,)
        d.polygon(pts, fill=col)
    im = im.filter(ImageFilter.GaussianBlur(0.6))
    if title:
        d = ImageDraw.Draw(im, "RGBA")
        words = name.upper().split()
        size = int(w / max(6, max(len(x) for x in words) * 0.75))
        f = _font(size)
        y = int(h * 0.12)
        for wd in words:
            tw = d.textlength(wd, font=f)
            d.text(((w - tw) / 2 + 3, y + 3), wd, font=f, fill=(0, 0, 0, 120))
            d.text(((w - tw) / 2, y), wd, font=f, fill=(255, 255, 255, 240))
            y += int(size * 1.05)
    im.save(path, quality=88)


def games():
    os.makedirs(DIR, exist_ok=True)
    out = []
    for i, (name, src, c1, c2) in enumerate(GAMES):
        cover = os.path.join(DIR, f"c{i}.jpg")
        hero = os.path.join(DIR, f"h{i}.jpg")
        if not os.path.isfile(cover):
            _art(cover, name, c1, c2, 600, 900, i)
        if i == 0 and not os.path.isfile(hero):
            _art(hero, name, c1, c2, 1920, 620, 100 + i, title=False)
        out.append({"id": f"{src}:{i}", "name": name, "source": src, "dir": DIR, "launch": "",
                    "cover": None if src in ("gog",) and i % 2 else cover,
                    "hero": hero if i == 0 else None})
    _gallery()
    return out


def _gallery():
    root = os.environ["FPSGAMES_OUT"]
    items = [("Capturas", "Nebula Drift_2026-12-03_12-10-04.png", 0), ("Clips", "Neon Circuit_2026-12-03_11-58-40.mp4", 4),
             ("Capturas", "Hollow Peaks_2026-12-02_22-31-10.png", 3), ("Grabaciones", "Ironvale_2026-12-02_21-02-55.mp4", 1),
             ("Clips", "Skyforge_2026-12-01_19-44-12.mp4", 6), ("Capturas", "Tidebreaker_2026-11-30_18-20-00.png", 8)]
    now = time.time()
    for n, (folder, fname, gi) in enumerate(items):
        d = os.path.join(root, folder)
        os.makedirs(d, exist_ok=True)
        p = os.path.join(d, fname)
        if not os.path.isfile(p):
            _art(p if p.endswith(".png") else p + ".jpg", "", GAMES[gi][2], GAMES[gi][3], 960, 540, 50 + n, title=False)
            if p.endswith(".mp4"):
                os.replace(p + ".jpg", p)
            ago = [180, 1500, 50000, 54000, 150000, 250000][n]
            os.utime(p, (now - ago, now - ago))


def patch(app):
    """Valores falsos para FPS, musica y uso del PC."""
    t0 = time.time()

    class FakeStats:
        @property
        def data(self):
            k = time.time() - t0
            return {"cpu": 31 + int(6 * math.sin(k)), "ram": 54, "gpu": 87 + int(4 * math.sin(k / 2)), "gpu_temp": 66}

    app.stats = FakeStats()
    app.fps.fps, app.fps.low1 = 142, 98
    app.fps.available = lambda: True
    app.cap.ff.path = "ffmpeg"
    app.cap.ff.nvenc = True
    app.cap.ff.audio_devices = ["Mezcla estéreo (Realtek(R) Audio)", "Micrófono (USB Audio)"]
    app.cap.buffering = lambda: True
    orig_play = app.api_play

    def demo_play(a):
        r = orig_play(a)
        app.active, app.active_since = a.get("id"), time.time() - 1325
        return r

    def demo_kill(_):
        name = app.games.get(app.active, {}).get("name")
        app.active = app.active_since = None
        app.toast(f"Se cerró {name}")
        return {"ok": True}
    app.api_play, app.api_kill = demo_play, demo_kill
    rec = {"on": False, "t": 0}

    def toggle():
        rec["on"] = not rec["on"]
        rec["t"] = time.time() - 754          # como si llevara 12:34 grabando
        return True
    app.cap.toggle_record = toggle
    app.cap.recording = lambda: rec["on"]
    app.cap.rec_seconds = lambda: int(time.time() - rec["t"]) if rec["on"] else None
    app.cap.disk_free_gb = lambda: 312.4
    app.cap.rec_audio = True
    app.cap.thumbnail = lambda src, dst: (__import__("shutil").copyfile(src, dst), True)[1]
    app.music.available = True
    art = os.path.join(DIR, "portada_demo.png")
    if not os.path.isfile(art):
        try:                                   # portada inventada para la demo
            from PIL import Image, ImageDraw
            im = Image.new("RGB", (256, 256))
            dr = ImageDraw.Draw(im)
            for y in range(256):
                dr.line([(0, y), (256, y)], fill=(255 - y // 2, 60 + y // 3, 140 + y // 3))
            dr.ellipse([50, 40, 206, 196], fill=(255, 210, 90))
            dr.rectangle([0, 180, 256, 256], fill=(30, 20, 70))
            for i in range(0, 256, 20):
                dr.rectangle([i, 150 + (i * 7) % 36, i + 12, 256], fill=(20, 14, 50))
            im.save(art)
        except Exception:
            art = None
    app.music.snapshot = lambda: {"title": "Luces de Neón", "artist": "Los Pixeles", "playing": True,
                                  "pos": (time.time() % 200), "dur": 200, "art": art, "art_id": "demo",
                                  "line": ("y la ciudad se apaga", "pero tú sigues brillando en mi pantalla", "otra partida más")}
    app.cfg.data["settings"].update(music_mode=True, stream_mode=True, twitch_channel="nova_323")
    lp = app.cfg.data["last_played"]
    for i, ago in ((0, 600), (4, 4000), (3, 90000), (1, 200000), (6, 400000), (8, 600000)):
        lp.setdefault(f"{GAMES[i][1]}:{i}", int(time.time() - ago))
    pt = app.cfg.data["playtime"]
    pt.setdefault("steam:0", 3600 * 42 + 900)
    for gid in ("steam:0", "steam:4", "steam:3", "gog:5"):
        if gid not in app.cfg.data["favorites"]:
            app.cfg.data["favorites"].append(gid)


def patch_profile(app):
    from PIL import Image, ImageDraw
    os.makedirs(DIR, exist_ok=True)
    av = os.path.join(DIR, "avatar.png")
    ban = os.path.join(DIR, "banner.jpg")
    if not os.path.isfile(av):
        im = Image.new("RGB", (256, 256), (139, 123, 255))
        d = ImageDraw.Draw(im)
        for i, c in enumerate([(110, 95, 230), (90, 75, 210), (70, 60, 180)]):
            d.rectangle([40 + i * 20, 150 - i * 30, 216 - i * 20, 256], fill=c)
        d.ellipse([88, 50, 168, 130], fill=(245, 240, 255))
        im.save(av)
    if not os.path.isfile(ban):
        _art(ban, "", (40, 30, 110), (139, 123, 255), 800, 300, 77, title=False)
    p = app.cfg.data["profile"]
    p.update(name="Nova_323", bio="Minecraft, shooters y streams los fines de semana.\nServidores Permaquistán y Oblivion 🎮",
             avatar=av, banner=ban, fav_game="steam:0", want=["epic:2", "steam:14", "epic:16"],
             since=int(time.time()) - 86400 * 40)
    pt = app.cfg.data["playtime"]
    for gid, h in (("steam:4", 18.5), ("steam:3", 11), ("steam:1", 7.2), ("steam:6", 4.4), ("gog:5", 2.1)):
        pt.setdefault(gid, int(h * 3600))
    app.settings.update(discord_server_id="1", discord_rpc=True)
    members = [("bri", "online", "Minecraft"), ("noa", "online", None), ("Kevo", "dnd", "Neon Circuit"),
               ("Dani", "online", "Fortnite"), ("Mati", "idle", None), ("Sofi", "online", "Hollow Peaks")]
    app.api_friends = lambda _: {"enabled": True, "server": "Permaquistán", "online": 6, "error": None,
                                 "members": [{"name": n, "avatar": None, "status": s, "game": g} for n, s, g in members]}
    app.rpc.status = "conectado"
    app.start_apps = [{"Name": n, "AppID": a} for n, a in (
        ("Fortnite", "EpicGames.Fortnite_8wekyb3d8bbwe!Game"),
        ("Minecraft for Windows", "Microsoft.MinecraftUWP_8wekyb3d8bbwe!Game"),
        ("Minecraft Launcher", "Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft"),
        ("Roblox Player", "C:\\Users\\franc\\AppData\\Local\\Roblox\\Versions\\RobloxPlayerBeta.exe"),
        ("Delta Force", "C:\\Delta Force\\launcher\\DeltaForceLauncher.exe"),
        ("Geometry Dash", "steam://rungameid/322170"),
        ("Calculadora", "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"),
        ("Spotify", "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"))]


def patch_optimize(app):
    procs = [("Warframe", "Warframe.x64.exe", 41.2, 3900, True, False), ("Brave", "brave.exe", 9.8, 1406, False, False),
             ("Claude", "claude.exe", 6.4, 853, False, False), ("Firefox", "firefox.exe", 3.1, 548, False, False),
             ("SteelSeries GG", "SteelSeriesGG.exe", 2.6, 310, False, False), ("Discord", "discord.exe", 1.9, 388, False, False),
             ("Antivirus de Windows", "MsMpEng.exe", 1.2, 210, False, True), ("GridCraft spreadsheet", "gridcraft.exe", 0.4, 224, False, False),
             ("FPSmouse", "fpsmouse.exe", 0.2, 8, False, False), ("Ventanas web (WebView2)", "msedgewebview2.exe", 0.1, 120, False, False)]
    app.api_opt_usage = lambda _: {"cpu_pc": 85, "cpu_total": 67, "ram_used": 11.6, "ram_total": 16.0,
                                   "procs": [{"name": n, "exe": e, "cpu": c, "ram": r, "game": g, "system": s,
                                              "can_close": not (g or s)} for n, e, c, r, g, s in procs]}
    app.api_opt_state = lambda _: {"windows": True, "games_with_exe": 14,
                                   "tweaks": {"gpu_high": False, "gamemode_on": True, "gamebar_off": False},
                                   "recorders": [
                                       {"id": "fpsgames", "name": "FPSgames (clips)", "on": True, "can_toggle": True, "how": "Los clips de FPSgames graban con la tarjeta de video."},
                                       {"id": "gamebar", "name": "Xbox Game Bar", "on": True, "can_toggle": True, "how": "FPSgames lo puede apagar con el interruptor."},
                                       {"id": "steelseries", "name": "SteelSeries GG Moments", "on": True, "can_toggle": False, "how": "En SteelSeries GG › Moments, apaga la grabación automática."},
                                       {"id": "nvidia", "name": "NVIDIA (repetición instantánea)", "on": False, "can_toggle": False, "how": "Aprieta Alt+Z › Repetición instantánea › Desactivar."},
                                       {"id": "discord", "name": "Discord Clips", "on": True, "can_toggle": False, "how": "En Discord: Ajustes › Clips › desactiva \"Activar clips\"."}]}
