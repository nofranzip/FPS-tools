"""
Prueba los estilos de musica y chat:
 - todos se dibujan (con y sin portada, sin mensajes, palabras larguisimas, emoji, letra vacia),
 - dibujar es rapido (se hace solo cuando cambia algo, pero igual tiene que ser liviano),
 - en Windows: los overlays de verdad se muestran, se pueden "mover" y guardan la posicion.
"""
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import ovstyles as st  # noqa: E402
from PIL import Image  # noqa: E402

fail = []
art = Image.new("RGB", (300, 168), (200, 80, 40))       # miniatura 16:9 como la de YouTube
snaps = [
    {"title": "Canción", "artist": "Artista", "pos": 10, "dur": 100, "art_id": "a",
     "line": ("antes", "ahora suena esto", "después")},
    {"title": "Sin letra", "artist": "", "plain": True},
    {"title": "Instrumental", "artist": "X", "instrumental": True, "dur": None},
    {"title": "T" * 200, "artist": "A" * 200, "line": ("", "", ""), "art_id": "b"},
]
msgs_list = [
    [],
    [{"id": 1, "name": "a", "color": "#000000", "text": "hola 😀 que tal 🔥"}],
    [{"id": i, "name": f"user{i}", "color": "#ff0000", "text": "x" * 300 if i == 2 else "mensaje normal " * i}
     for i in range(1, 9)],
    [{"id": 1, "name": "raro", "color": "no-es-color", "text": ""}],
]
times = []
for style in st.MUSIC_STYLES:
    for sn in snaps:
        for a in (art, None):
            t = time.perf_counter()
            try:
                img = st.render_music(style, sn, a)
                assert img.size[0] > 50 and img.size[1] > 20, img.size
                st.move_frame(img)
            except Exception as e:
                fail.append(f"musica {style}: {e!r}")
            times.append(time.perf_counter() - t)
for style in st.CHAT_STYLES:
    for size in st.CHAT_SIZES:
        for msgs in msgs_list:
            t = time.perf_counter()
            try:
                img = st.render_chat(style, "TWITCH · canal", msgs, size)
                assert img.size[0] > 50 and img.size[1] > 20, img.size
            except Exception as e:
                fail.append(f"chat {style}/{size}: {e!r}")
            times.append(time.perf_counter() - t)
avg = 1000 * sum(times) / len(times)
print(f"{len(times)} dibujos, promedio {avg:.1f} ms, maximo {1000 * max(times):.1f} ms")
if avg > 60:
    fail.append(f"dibujar es lento: {avg:.0f} ms")
if not os.path.isfile(os.path.join(st.BASE_DIR, "assets", "fonts", "Monocraft.ttf")):
    fail.append("falta la fuente Monocraft")

if os.name == "nt":
    import overlay

    class FakeCfg:
        saved = 0

        def save(self):
            FakeCfg.saved += 1

    class FakeApp:
        settings = {"music_style": "degradado", "chat_style": "minecraft", "chat_size": "normal",
                    "chat_corner": "abajo-izq", "music_corner": "arriba-der", "rec_indicator": False}
        cfg = FakeCfg()

        def perf_text(self):
            return "FPS 60"

        def music_snapshot(self):
            return snaps[0]

        def chat_recent(self):
            return msgs_list[2]

        def chat_title(self):
            return "TWITCH · prueba"

        def rec_text(self):
            return None

    app = FakeApp()
    ov = overlay.Overlays(app)
    ov.show_music = ov.show_chat = True
    time.sleep(2)
    ov.start_move("chat")
    time.sleep(1.5)
    if ov.moving != "chat":
        fail.append("no entro al modo mover")
    ov.end_move()
    time.sleep(1.5)
    if ov.moving or app.settings.get("chat_corner") != "libre" or "chat_x" not in app.settings:
        fail.append(f"no guardo la posicion: {app.settings}")
    else:
        print("posicion guardada:", app.settings["chat_x"], app.settings["chat_y"])

if fail:
    print("FALLA:\n - " + "\n - ".join(fail))
    sys.exit(1)
print("OVERLAYS OK")
