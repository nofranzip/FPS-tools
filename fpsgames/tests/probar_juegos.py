"""Prueba en Windows (CI): deteccion de juegos y bajada de portadas reales."""
import os
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import covers  # noqa: E402
import gamescan  # noqa: E402

t = time.time()
extra, apps = gamescan.detect_all([])
print(f"Deteccion: {len(extra)} juegos extra, {len(apps)} apps de Inicio en {time.time() - t:.1f}s")
for g in extra[:20]:
    print("  -", g["source"], g["name"], "->", g["launch"])

fails = []
c, h = covers.steam_images(230410)                       # Warframe
print("Warframe (Steam):", bool(c), bool(h))
if not c:
    fails.append("Warframe")
c, h = covers.msstore_images("Microsoft.MinecraftUWP_8wekyb3d8bbwe")
print("Minecraft (Microsoft Store):", bool(c), bool(h))
if not c:
    fails.append("Minecraft MS Store")
print("Steam busca 'Warframe' ->", covers.steam_search("Warframe"))
w = covers.wikipedia_image("Fortnite")
print("Fortnite (Wikipedia):", bool(w))
if not w:
    fails.append("Fortnite")
d = covers.steam_details(280680)                          # Krita: es un programa
print("Krita en Steam:", d and d.get("type"), [g["description"] for g in (d or {}).get("genres", [])], "-> programa:", d and covers.is_software(d))
d2 = covers.steam_details(230410)
print("Warframe es programa:", d2 and covers.is_software(d2))
if d2 and covers.is_software(d2):
    fails.append("Warframe marcado como programa")

cv = covers.Covers(tempfile.mkdtemp())
cv.request([{"id": "steam:230410", "name": "Warframe", "source": "steam"},
            {"id": "xbox:Fortnite", "name": "Fortnite", "source": "xbox", "pfn": None},
            {"id": "steam:280680", "name": "Krita", "source": "steam"}])
for _ in range(60):
    if not cv.busy:
        break
    time.sleep(1)
print("Administrador:", {k: (bool(cv.path(k)), cv.kind(k)) for k in ("steam:230410", "xbox:Fortnite", "steam:280680")})
if not cv.path("steam:230410") or not cv.path("xbox:Fortnite"):
    fails.append("administrador de portadas")
if cv.kind("steam:280680") != "app":
    fails.append("Krita no marcado como programa")
if fails:
    sys.exit("FALLO: " + ", ".join(fails))
print("PORTADAS OK")
