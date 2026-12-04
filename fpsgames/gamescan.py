"""
Deteccion de juegos mas alla de Steam / Epic / GOG, sin iniciar sesion en nada:

- Xbox / Microsoft Store (Fortnite, Minecraft for Windows, Game Pass...): carpetas XboxGames
  y paquetes con MicrosoftGame.config. Se abren con su ID de app (shell:AppsFolder).
- Otros clientes y juegos con instalador (Riot, Ubisoft, EA, Battle.net, Rockstar, HoYoverse,
  Delta Force, etc.): programas instalados de Windows filtrados por editor y carpeta.
- Juegos que Windows ya reconocio como juegos al jugarlos (base de datos de la Game Bar).
- Juegos sueltos / piratas: carpetas de juegos (Games, Juegos, discos secundarios y las que
  agregues en Ajustes), reconocidos por su motor (Unity, Unreal, GameMaker, RPG Maker...).
"""
import ctypes
import glob
import hashlib
import json
import os
import re
import string
import subprocess

IS_WIN = os.name == "nt"
NO_WINDOW = 0x08000000 if IS_WIN else 0
if IS_WIN:
    import winreg

# ------------------------------------------------------------------ utilidades
BAD_EXE = re.compile(
    r"(unins|uninstall|setup|install|redist|vc_?redist|vcredist|dxsetup|directx|dotnet|crash|report|"
    r"updater|update|patcher|helper|service|svc|easyanticheat|eac_|battleye|beservice|anticheat|"
    r"prereq|touchup|cleanup|config|settings|server|dedicated|editor|benchmark|dxwebsetup|"
    r"notification|overlay|webhelper|cefprocess|unitycrashhandler|ue4prereq|elevate|7z|winrar)", re.I)
NOT_GAME_NAMES = re.compile(
    r"(launcher$|^steam$|epic games launcher|ea app|^origin$|ubisoft connect|uplay|battle\.net|"
    r"riot client|rockstar games launcher|xbox|gaming services|amazon games|gog galaxy|itch$|"
    r"redistributable|runtime|directx|physx|\.net|visual c\+\+|anticheat|anti-cheat|easyanticheat|"
    r"battleye|vanguard|driver|sdk|update|helper|overwolf|curseforge|discord|nvidia|geforce|"
    r"obs studio|wallpaper engine|game bar|uninstall)", re.I)
GAME_PUBLISHERS = re.compile(
    r"(riot games|blizzard|electronic arts|ubisoft|rockstar|activision|bethesda|mojang|roblox|"
    r"epic games|hoyoverse|mihoyo|cognosphere|level infinite|proxima beta|tencent|timi|team jade|"
    r"netease|garena|krafton|pubg|wargaming|gaijin|grinding gear|digital extremes|nexon|smilegate|"
    r"pearl abyss|square enix|bandai namco|capcom|sega|2k|take-two|cd projekt|paradox|innersloth|"
    r"robtop|mediatonic|supercell|ncsoft|gameloft|kakao|kuro games|infold|papergames|hypergryph|"
    r"yostar|nintendo|sony interactive|playstation|valve|bungie|respawn|treyarch|infinity ward|"
    r"io interactive|remedy|focus|devolver|team17|frontier|creative assembly|bohemia|"
    r"facepunch|re-logic|mojang studios|xbox game studios|microsoft studios|playtonic)", re.I)
GAME_DIRS = re.compile(r"[\\/](riot games|ubisoft game launcher[\\/]games|ea games|origin games|rockstar games|"
                       r"amazon games[\\/]library|itch[\\/]apps|gog galaxy[\\/]games|epic games|"
                       r"games|juegos|jogos|xboxgames|hoyoplay[\\/]games|wuthering waves|"
                       r"genshin impact|delta ?force|warframe)[\\/]", re.I)
SKIP_ROOT_DIRS = {"windows", "program files", "program files (x86)", "programdata", "users", "$recycle.bin",
                  "system volume information", "recovery", "perflogs", "intel", "amd", "nvidia",
                  "steamlibrary", "steam", "xboxgames", "found.000", "msocache", "inetpub", "drivers",
                  "epic games", "gog games", "onedrive", "windowsapps", "config.msi", "boot", "efi"}


def _norm(p):
    return os.path.normcase(os.path.abspath(p)) if p else ""


def clean_name(s):
    s = re.sub(r"[\[\(][^\]\)]*(repack|fitgirl|dodi|gog|codex|plaza|empress|rune|elamigos|build|v\d)[^\]\)]*[\]\)]", "", s, flags=re.I)
    s = re.sub(r"[._]+", " ", s)
    s = re.sub(r"\s+(v|version\s*)\d[\d.]*\w*$", "", s, flags=re.I)
    s = re.sub(r"\s*-\s*(gog|steam|repack|portable|codex|plaza|empress)$", "", s, flags=re.I)
    return re.sub(r"\s{2,}", " ", s).strip(" -_")


def file_product_name(path):
    """Nombre del producto desde los datos del .exe (ProductName / FileDescription)."""
    if not IS_WIN:
        return None
    try:
        ver = ctypes.windll.version
        size = ver.GetFileVersionInfoSizeW(path, None)
        if not size:
            return None
        buf = ctypes.create_string_buffer(size)
        if not ver.GetFileVersionInfoW(path, 0, size, buf):
            return None
        lp = ctypes.c_void_p()
        ln = ctypes.c_uint()
        if not ver.VerQueryValueW(buf, "\\VarFileInfo\\Translation", ctypes.byref(lp), ctypes.byref(ln)) or not ln.value:
            langs = ["040904b0", "040904e4", "000004b0"]
        else:
            arr = (ctypes.c_ushort * 2).from_address(lp.value)
            langs = [f"{arr[0]:04x}{arr[1]:04x}", "040904b0"]
        for lang in langs:
            for key in ("ProductName", "FileDescription"):
                if ver.VerQueryValueW(buf, f"\\StringFileInfo\\{lang}\\{key}", ctypes.byref(lp), ctypes.byref(ln)) and ln.value:
                    val = ctypes.wstring_at(lp.value, ln.value - 1).strip()
                    if val and len(val) < 60 and not re.search(r"(unity|unreal|launcher|bootstrap|game engine|^game$)", val, re.I):
                        return val
    except Exception:
        return None
    return None


def pick_exe(folder, max_depth=3):
    """El .exe principal de un juego dentro de su carpeta."""
    if not folder or not os.path.isdir(folder):
        return None
    base = re.sub(r"[^a-z0-9]", "", os.path.basename(folder.rstrip("\\/")).lower())
    best, best_score = None, -1e9
    root_depth = folder.rstrip("\\/").count(os.sep)
    for dirpath, dirnames, files in os.walk(folder):
        depth = dirpath.count(os.sep) - root_depth
        if depth >= max_depth:
            dirnames[:] = []
        dirnames[:] = [d for d in dirnames if not re.search(r"(redist|_commonredist|directx|vcredist|support|prereq|"
                                                            r"crashreport|easyanticheat|battleye|__installer|"
                                                            r"engine[\\/]?$|_data$|mono|plugins)", d, re.I)]
        for f in files:
            if not f.lower().endswith(".exe") or BAD_EXE.search(f):
                continue
            p = os.path.join(dirpath, f)
            try:
                size = os.path.getsize(p)
            except OSError:
                continue
            stem = re.sub(r"[^a-z0-9]", "", f[:-4].lower())
            score = min(size, 400_000_000) / 4_000_000 - depth * 15
            if stem and base and (stem in base or base in stem):
                score += 60
            if stem.endswith("shipping"):
                score += 25
            if "launcher" in stem:
                score -= 10
            if score > best_score:
                best, best_score = p, score
    return best


ENGINE_HINTS = ("unityplayer.dll", "gameassembly.dll", "steam_api.dll", "steam_api64.dll", "data.win",
                "nw.dll", "package.nw", "rgss3a.dll", "rgss104e.dll", "fmod.dll", "fmodex.dll", "fmodstudio.dll",
                "bink2w64.dll", "binkw32.dll", "binkw64.dll", "d3dx9_43.dll", "xinput1_3.dll", "openal32.dll",
                "sdl2.dll", "game.rgss3a", "physx3_x64.dll", "galaxy64.dll", "eossdk-win64-shipping.dll")


def looks_like_game(folder):
    """True si la carpeta tiene huellas de un juego (motor, librerias de juegos, .pak...)."""
    hits = 0
    root_depth = folder.rstrip("\\/").count(os.sep)
    try:
        for dirpath, dirnames, files in os.walk(folder):
            depth = dirpath.count(os.sep) - root_depth
            if depth >= 3:
                dirnames[:] = []
            low = {f.lower() for f in files}
            if any(h in low for h in ENGINE_HINTS):
                hits += 2
            if any(f.endswith((".pak", ".ucas", ".utoc", ".assets", ".bundle", ".bsa", ".ba2", ".vpk", ".rpf", ".forge")) for f in low):
                hits += 2
            if any(d.lower().endswith("_data") for d in dirnames) or "engine" in {d.lower() for d in dirnames}:
                hits += 1
            if hits >= 2:
                return True
    except OSError:
        return False
    return False


ANTICHEAT = re.compile(r"(easyanticheat|eac_launcher|start_protected_game|battleye|beservice|be_launcher|vanguard|vgc|"
                       r"gameguard|xigncode|nprotect|anticheatexpert|\bace[-_]|sguard|mhyprot|eaanticheat|ricochet|"
                       r"faceit|punkbuster|hackshield|equ8|wellbia|anticheat)", re.I)


def has_anticheat(folder, max_depth=3):
    """True si el juego trae un anticheat (Fortnite, Valorant, Delta Force, CoD...).
    A esos juegos FPSgames no les toca el proceso para nada."""
    if not folder or not os.path.isdir(folder):
        return False
    root_depth = folder.rstrip("\\/").count(os.sep)
    try:
        for dirpath, dirnames, files in os.walk(folder):
            if dirpath.count(os.sep) - root_depth >= max_depth:
                dirnames[:] = []
            if any(ANTICHEAT.search(n) for n in dirnames) or any(ANTICHEAT.search(n) for n in files):
                return True
    except OSError:
        return False
    return False


def gid_for(prefix, key):
    return f"{prefix}:" + hashlib.md5(key.lower().encode("utf-8", "ignore")).hexdigest()[:12]


# ------------------------------------------------------------------ PowerShell
def _ps_json(cmd, timeout=40):
    if not IS_WIN:
        return []
    full = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; " + cmd + " | ConvertTo-Json -Compress -Depth 3"
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", full],
                             capture_output=True, timeout=timeout, creationflags=NO_WINDOW).stdout
        data = json.loads(out.decode("utf-8", "ignore") or "[]")
        return data if isinstance(data, list) else [data]
    except Exception:
        return []


def start_apps():
    """Apps del menu Inicio (incluye Microsoft Store): [{'Name','AppID'}]"""
    return [a for a in _ps_json("Get-StartApps | Select-Object Name,AppID") if a.get("Name") and a.get("AppID")]


def appx_packages():
    return _ps_json("Get-AppxPackage | Where-Object { -not $_.IsFramework -and $_.SignatureKind -ne 'System' } | "
                    "Select-Object Name,PackageFamilyName,InstallLocation")


# ------------------------------------------------------------------ Xbox / Microsoft Store
def _read_game_config(path):
    try:
        with open(path, "r", encoding="utf-8-sig", errors="ignore") as f:
            x = f.read()
    except OSError:
        return None
    name = re.search(r'<Identity[^>]*\bName="([^"]+)"', x)
    disp = re.search(r'DefaultDisplayName="([^"]+)"', x)
    tag = re.search(r"<Executable\s[^>]*>", re.sub(r"<!--.*?-->", "", x, flags=re.S))
    title_id = re.search(r"<TitleId>([0-9A-Fa-f]+)</TitleId>", x)
    if not name:
        return None
    exe_name = exe_id = None
    if tag:
        n = re.search(r'\bName="([^"]+)"', tag.group(0))
        i = re.search(r'\bId="([^"]+)"', tag.group(0))
        exe_name = n.group(1).replace("/", "\\") if n else None
        exe_id = i.group(1) if i else None
    return {"identity": name.group(1), "display": disp.group(1) if disp else None,
            "exe": exe_name, "app_id": exe_id or "Game", "title_id": title_id.group(1) if title_id else None}


def detect_xbox(packages=None, apps=None):
    if not IS_WIN:
        return []
    packages = packages if packages is not None else appx_packages()
    apps = apps if apps is not None else start_apps()
    by_name = {p.get("Name", "").lower(): p for p in packages}
    found = {}
    configs = []
    for d in string.ascii_uppercase:
        root = f"{d}:\\XboxGames"
        if os.path.isdir(root):
            configs += glob.glob(os.path.join(root, "*", "Content", "MicrosoftGame.config"))
    for p in packages:
        loc = p.get("InstallLocation") or ""
        cfg = os.path.join(loc, "MicrosoftGame.config")
        if loc and os.path.isfile(cfg):
            configs.append(cfg)
    for cfg in configs:
        info = _read_game_config(cfg)
        if not info:
            continue
        content = os.path.dirname(cfg)
        pkg = by_name.get(info["identity"].lower())
        pfn = pkg.get("PackageFamilyName") if pkg else None
        name = info["display"] if info["display"] and not info["display"].startswith("ms-resource") else None
        aumid = None
        if pfn:
            aumid = f"{pfn}!{info['app_id']}"
            for a in apps:                       # el ID real que usa el menu Inicio
                if str(a.get("AppID", "")).startswith(pfn + "!"):
                    aumid = a["AppID"]
                    name = name or a.get("Name")
                    break
        if not name:
            name = os.path.basename(os.path.dirname(content)) if os.path.basename(content).lower() == "content" else info["identity"]
        exe = os.path.join(content, info["exe"]) if info["exe"] else None
        launch = f"shell:AppsFolder\\{aumid}" if aumid else (exe if exe and os.path.isfile(exe) else None)
        if not launch:
            continue
        key = _norm(content)
        found[key] = {"id": f"xbox:{info['identity']}", "name": name, "source": "xbox", "dir": content,
                      "launch": launch, "pfn": pfn, "cover": None, "hero": None}
    return list(found.values())


# ------------------------------------------------------------------ programas instalados
def _uninstall_entries():
    if not IS_WIN:
        return []
    out = []
    for hive, base in ((winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
                       (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
                       (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall")):
        try:
            root = winreg.OpenKey(hive, base)
        except OSError:
            continue
        i = 0
        while True:
            try:
                sub = winreg.EnumKey(root, i)
            except OSError:
                break
            i += 1
            try:
                with winreg.OpenKey(root, sub) as k:
                    def v(n):
                        try:
                            return str(winreg.QueryValueEx(k, n)[0] or "")
                        except OSError:
                            return ""
                    if v("SystemComponent") == "1" or v("ParentKeyName"):
                        continue
                    out.append({"key": sub, "name": v("DisplayName"), "publisher": v("Publisher"),
                                "location": v("InstallLocation"), "icon": v("DisplayIcon"),
                                "uninstall": v("UninstallString")})
            except OSError:
                continue
    return out


def _riot_launch(e):
    m = re.search(r'"?([^"]*RiotClientServices\.exe)"?.*--uninstall-product=(\S+).*--uninstall-patchline=(\S+)', e["uninstall"], re.I)
    if m:
        return f'"{m.group(1)}" --launch-product={m.group(2)} --launch-patchline={m.group(3)}'
    return None


def _ubisoft_installs():
    res = {}
    if not IS_WIN:
        return res
    try:
        root = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs")
    except OSError:
        return res
    i = 0
    while True:
        try:
            gid = winreg.EnumKey(root, i)
        except OSError:
            break
        i += 1
        try:
            with winreg.OpenKey(root, gid) as k:
                d = winreg.QueryValueEx(k, "InstallDir")[0]
                res[_norm(d)] = gid
        except OSError:
            pass
    return res


def detect_installed():
    """Juegos con instalador propio (Riot, Ubisoft, EA, Battle.net, Rockstar, etc.)."""
    games = []
    ubi = _ubisoft_installs()
    for e in _uninstall_entries():
        name, pub, loc = e["name"], e["publisher"], e["location"]
        if not name or NOT_GAME_NAMES.search(name) or e["key"].startswith("Steam App") or \
                re.search(r"\(remove only\)|^steam app", name, re.I):
            continue
        icon = e["icon"].split(",")[0].strip('" ')
        where = loc or (os.path.dirname(icon) if icon else "")
        is_game = bool(GAME_PUBLISHERS.search(pub)) or bool(GAME_DIRS.search(where + "\\"))
        if not is_game:
            continue
        launch = None
        if "riot" in pub.lower():
            launch = _riot_launch(e)
        elif _norm(where) in ubi:
            launch = f"uplay://launch/{ubi[_norm(where)]}/0"
        if not launch:
            if icon.lower().endswith(".exe") and os.path.isfile(icon) and not BAD_EXE.search(os.path.basename(icon)):
                launch = icon
            else:
                launch = pick_exe(where)
        if not launch:
            continue
        games.append({"id": gid_for("pc", name), "name": clean_name(name), "source": "pc",
                      "dir": where or os.path.dirname(launch), "launch": launch, "cover": None, "hero": None})
    return games


# ------------------------------------------------------------------ Game Bar de Windows
def detect_gamebar():
    """Juegos que Windows reconocio como juegos cuando los jugaste (Game Bar / GameConfigStore)."""
    games = []
    if not IS_WIN:
        return games
    try:
        root = winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"System\GameConfigStore\Children")
    except OSError:
        return games
    i = 0
    while True:
        try:
            sub = winreg.EnumKey(root, i)
        except OSError:
            break
        i += 1
        try:
            with winreg.OpenKey(root, sub) as k:
                exe = winreg.QueryValueEx(k, "MatchedExeFullPath")[0]
        except OSError:
            continue
        if not exe or not os.path.isfile(exe) or re.search(r"\\(windows|windowsapps)\\", exe, re.I):
            continue
        base = os.path.basename(exe)
        if BAD_EXE.search(base) or re.search(r"(chrome|msedge|brave|firefox|discord|obs|explorer|code|spotify|"
                                             r"steamwebhelper|launcher)", base, re.I):
            continue
        folder = os.path.dirname(exe)
        # subir hasta la carpeta del juego (Binaries\Win64 -> raiz)
        top = folder
        for _ in range(3):
            if re.search(r"[\\/](binaries|win64|win32|bin|x64|x86)$", top, re.I):
                top = os.path.dirname(top)
        name = file_product_name(exe) or clean_name(os.path.basename(top))
        games.append({"id": gid_for("pc", top), "name": name, "source": "pc", "dir": top, "launch": exe,
                      "cover": None, "hero": None})
    return games


# ------------------------------------------------------------------ carpetas de juegos
def game_roots(extra=()):
    roots = []
    if IS_WIN:
        sysdrive = os.environ.get("SYSTEMDRIVE", "C:").upper()
        for d in string.ascii_uppercase:
            drive = f"{d}:\\"
            if ctypes.windll.kernel32.GetDriveTypeW(drive) != 3:      # solo discos fijos
                continue
            try:
                tops = os.listdir(drive)
            except OSError:
                continue
            for t in tops:
                if re.fullmatch(r"(games?|juegos?|jogos|pc ?games|my ?games|gamez|juegos pc)", t, re.I):
                    roots.append(os.path.join(drive, t))
            if f"{d}:" != sysdrive:          # discos de juegos: cada carpeta de la raiz es candidata
                roots.append(drive)
    for e in extra:
        if e and os.path.isdir(e):
            roots.append(e)
    seen, out = set(), []
    for r in roots:
        n = _norm(r)
        if n not in seen:
            seen.add(n)
            out.append(r)
    return out


def detect_folders(extra=()):
    games = []
    for root in game_roots(extra):
        try:
            subs = [os.path.join(root, s) for s in os.listdir(root)]
        except OSError:
            continue
        for folder in subs:
            if not os.path.isdir(folder) or os.path.basename(folder).lower() in SKIP_ROOT_DIRS or \
                    os.path.basename(folder).startswith(("$", ".")):
                continue
            if os.path.isdir(os.path.join(folder, "steamapps")) or not looks_like_game(folder):
                continue
            exe = pick_exe(folder)
            if not exe:
                continue
            name = file_product_name(exe) or clean_name(os.path.basename(folder))
            games.append({"id": gid_for("pc", folder), "name": name, "source": "pc", "dir": folder,
                          "launch": exe, "cover": None, "hero": None})
    return games


# ------------------------------------------------------------------ todo junto
def detect_all(known_dirs, extra_folders=()):
    """Devuelve los juegos extra que no estan ya en known_dirs (carpetas de Steam/Epic/GOG)."""
    seen = {_norm(d) for d in known_dirs if d}
    out = []

    def inside_known(d):
        n = _norm(d)
        return any(n == s or n.startswith(s + os.sep) or s.startswith(n + os.sep) for s in seen)

    packages = appx_packages() if IS_WIN else []
    apps = start_apps() if IS_WIN else []
    for detector in (lambda: detect_xbox(packages, apps), detect_installed, detect_gamebar,
                     lambda: detect_folders(extra_folders)):
        try:
            found = detector()
        except Exception as e:
            print(f"[juegos] un detector fallo: {e!r}", flush=True)
            continue
        for g in found:
            if not g.get("dir") or inside_known(g["dir"]):
                continue
            seen.add(_norm(g["dir"]))
            out.append(g)
    return out, apps


def launch_target(launch):
    """Como abrir algo detectado: shell:AppsFolder, uplay://, linea con argumentos o .exe/.lnk."""
    if launch.startswith("shell:AppsFolder"):
        subprocess.Popen(["explorer.exe", launch])
    elif re.match(r"^[a-z][a-z0-9+.-]*://", launch, re.I):
        os.startfile(launch)
    elif launch.startswith('"'):
        exe = launch.split('"')[1]
        subprocess.Popen(launch, cwd=os.path.dirname(exe) or None)
    elif launch.lower().endswith((".lnk", ".url")):
        os.startfile(launch)
    else:
        subprocess.Popen([launch], cwd=os.path.dirname(launch) or None)
