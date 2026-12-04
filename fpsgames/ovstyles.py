"""
Estilos de los overlays de musica y chat. Todo se dibuja con Pillow en una sola imagen
y SOLO cuando cambia algo (mensaje nuevo, linea nueva de la letra, otra cancion), asi que
mientras juegas el costo es casi cero. Lo transparente se pinta con KEY.
"""
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageOps

KEY = (1, 1, 1)
BG = (21, 19, 29)
ACCENT = (155, 140, 255)
WHITE = (255, 255, 255)

BASE_DIR = getattr(sys, "_MEIPASS", None) or os.path.dirname(os.path.abspath(__file__))
WIN_FONTS = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts")

MUSIC_STYLES = {"compacto": "Compacto", "portada": "Con portada", "degradado": "Portada en degradado",
                "tarjeta": "Tarjeta grande", "letra": "Solo letra (sin fondo)"}
CHAT_STYLES = {"clasico": "Clásico", "burbujas": "Burbujas", "minimal": "Sin fondo", "tarjetas": "Tarjetas",
               "neon": "Neón", "minecraft": "Minecraft"}
CHAT_SIZES = {"chico": 0.85, "normal": 1.0, "grande": 1.25}
WINDOW_ALPHA = {"clasico": 0.9, "burbujas": 0.94, "minimal": 1.0, "tarjetas": 0.94, "neon": 0.94,
                "minecraft": 0.86, "compacto": 0.92, "portada": 0.94, "degradado": 0.96, "tarjeta": 0.96,
                "letra": 1.0}

_FONT_FILES = {
    "ui": ["segoeui.ttf", "DejaVuSans.ttf"],
    "bold": ["segoeuib.ttf", "DejaVuSans-Bold.ttf"],
    "black": ["seguibl.ttf", "segoeuib.ttf", "DejaVuSans-Bold.ttf"],
    "mc": [os.path.join(BASE_DIR, "assets", "fonts", "Monocraft.ttf"), "consola.ttf", "DejaVuSansMono.ttf"],
    "emoji": ["seguiemj.ttf"],
}
_LINUX = ["/usr/share/fonts/truetype/dejavu"]
_fonts = {}


def font(role, size):
    k = (role, int(size))
    if k in _fonts:
        return _fonts[k]
    f = None
    for name in _FONT_FILES[role]:
        for p in [name, os.path.join(WIN_FONTS, name)] + [os.path.join(d, name) for d in _LINUX]:
            if os.path.isfile(p):
                try:
                    f = ImageFont.truetype(p, int(size))
                    break
                except OSError:
                    pass
        if f:
            break
    if f is None and role != "emoji":
        f = ImageFont.load_default(int(size))
    _fonts[k] = f
    return f


# ---------------------------------------------------------------- texto
def _is_emoji(ch):
    o = ord(ch)
    return o >= 0x1F000 or 0x2600 <= o <= 0x27BF or 0x2B00 <= o <= 0x2BFF or o in (0xFE0F, 0x200D)


def _runs(s):
    """Parte el texto en tramos normales / emoji (los emoji usan la fuente de color de Windows)."""
    out, cur, em = [], "", None
    for ch in s:
        e = _is_emoji(ch)
        if em is None or e == em:
            cur += ch
        else:
            out.append((cur, em))
            cur = ch
        em = e
    if cur:
        out.append((cur, bool(em)))
    return out


def tlen(s, f):
    fe = font("emoji", f.size) if s and any(_is_emoji(c) for c in s) else None
    total = 0
    for part, em in _runs(s):
        total += (fe if em and fe else f).getlength(part)
    return total


def draw_text(d, xy, s, f, fill, outline=None, ow=2, shadow=None, sd=2):
    """Texto con contorno o sombra opcional y emoji a color si existe la fuente."""
    x, y = xy
    fe = font("emoji", f.size) if any(_is_emoji(c) for c in s) else None
    for part, em in _runs(s):
        ff = fe if em and fe else f
        if not (em and fe):
            if shadow:
                d.text((x + sd, y + sd), part, font=ff, fill=shadow)
            if outline:
                d.text((x, y), part, font=ff, fill=fill, stroke_width=ow, stroke_fill=outline)
            else:
                d.text((x, y), part, font=ff, fill=fill)
        else:
            try:
                d.text((x, y), part, font=ff, embedded_color=True)
            except Exception:
                d.text((x, y), part, font=ff, fill=fill)
        x += ff.getlength(part)
    return x


def wrap(s, f, width, first_indent=0):
    """Lineas que caben en width. La primera puede empezar mas a la derecha (despues del nombre)."""
    words = (s or "").split()
    lines, cur, avail = [], "", width - first_indent
    for w in words:
        test = (cur + " " + w) if cur else w
        if tlen(test, f) <= avail or not cur:
            while not cur and tlen(w, f) > avail and len(w) > 1:   # palabra larguisima: cortarla
                lo, hi = 1, len(w)               # busqueda binaria del corte (rapido aunque sea larguisima)
                while lo < hi:
                    mid = (lo + hi + 1) // 2
                    if tlen(w[:mid], f) <= avail:
                        lo = mid
                    else:
                        hi = mid - 1
                n = lo
                lines.append(w[:n])
                w = w[n:]
                avail = width
            cur = (cur + " " + w) if cur else w
        else:
            lines.append(cur)
            cur, avail = w, width
    if cur or not lines:
        lines.append(cur)
    return lines


def lh(f, extra=1.28):
    return int(f.size * extra)


def hexrgb(c, default=(170, 160, 255)):
    try:
        c = c.lstrip("#")
        return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))
    except Exception:
        return default


def readable(c):
    """Colores de Twitch muy oscuros no se leen sobre fondo oscuro: aclararlos."""
    r, g, b = c
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    if lum < 95:
        k = (95 - lum) / 255 + 0.35
        c = tuple(int(v + (255 - v) * k) for v in c)
    return c


def mix(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def _canvas(w, h, fill=KEY):
    img = Image.new("RGB", (max(1, int(w)), max(1, int(h))), fill)
    return img, ImageDraw.Draw(img)


# ---------------------------------------------------------------- portada
def art_color(img):
    """Color dominante (oscurecido) de la portada para fondos y degradados."""
    if img is None:
        return (58, 46, 122)
    small = img.convert("RGB").resize((24, 24))
    px = list(small.getdata())
    px.sort(key=lambda p: max(p) - min(p), reverse=True)       # los mas saturados primero
    top = px[: len(px) // 3] or px
    c = tuple(sum(p[i] for p in top) // len(top) for i in range(3))
    m = max(c) or 1
    if m > 150:
        c = tuple(int(v * 150 / m) for v in c)
    return c


def _placeholder(size, color=(58, 46, 122)):
    img = Image.new("RGB", (size, size), color)
    d = ImageDraw.Draw(img)
    for i in range(size):
        d.line([(0, i), (size, i)], fill=mix(mix(color, WHITE, 0.25), mix(color, (0, 0, 0), 0.45), i / size))
    f = font("bold", size * 0.45)
    w = f.getlength("♪")
    d.text(((size - w) / 2, size * 0.2), "♪", font=f, fill=(255, 255, 255))
    return img


def _rounded(img, r, bg=KEY):
    """Esquinas redondeadas pintando las esquinas con el color de fondo."""
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, img.size[0] - 1, img.size[1] - 1], r, fill=255)
    out = Image.new("RGB", img.size, bg)
    out.paste(img, (0, 0), mask)
    return out


def _cover(img, w, h):
    return ImageOps.fit(img.convert("RGB"), (int(w), int(h)), Image.LANCZOS)


# ---------------------------------------------------------------- musica
def _lyric_bits(snap):
    line = snap.get("line")
    if line:
        return line[0], (line[1] or "♪ ♪ ♪"), line[2]
    if snap.get("instrumental"):
        return "", "", "Instrumental"
    return "", "", ("Letra sin sincronizar" if snap.get("plain") else "Buscando letra…")


def _progress(d, x, y, w, snap, fg=WHITE, bg=(255, 255, 255), h=3):
    dur, pos = snap.get("dur"), snap.get("pos") or 0
    if not dur:
        return
    t = max(0.0, min(1.0, pos / dur))
    d.rounded_rectangle([x, y, x + w, y + h], h // 2, fill=mix((0, 0, 0), bg, 0.28))
    if t > 0:
        d.rounded_rectangle([x, y, x + max(h, int(w * t)), y + h], h // 2, fill=fg)


def music_key(style, snap):
    """Lo que, si cambia, obliga a redibujar (la barra avanza de a 1%)."""
    prog = None
    if style in ("portada", "degradado", "tarjeta") and snap.get("dur"):
        prog = int(100 * (snap.get("pos") or 0) / snap["dur"])
    return (style, snap.get("title"), snap.get("artist"), snap.get("line"), snap.get("plain"),
            snap.get("instrumental"), snap.get("art_id"), prog)


_bg_cache = {}


def render_music(style, snap, art=None, scale=1.0):
    title = (snap.get("title") or "")[:60]
    artist = (snap.get("artist") or "")[:60]
    prev, cur, nxt = _lyric_bits(snap)
    s = scale
    col = art_color(art)
    if style not in MUSIC_STYLES:
        style = "compacto"

    if style == "letra":
        fbig, fsm, fhead = font("black", 24 * s), font("bold", 15 * s), font("bold", 12 * s)
        W = int(620 * s)
        big = wrap(cur, fbig, W) if cur else []
        small = wrap(nxt, fsm, W) if nxt else []
        H = int(8 * s) + lh(fhead) + int(4 * s) + len(big) * lh(fbig, 1.22) + len(small) * lh(fsm) + int(8 * s)
        img, d = _canvas(W + 8, H)
        y = int(6 * s)
        draw_text(d, (4, y), f"♪  {title}" + (f"  ·  {artist}" if artist else ""), fhead, (225, 220, 255),
                  outline=(0, 0, 0), ow=2)
        y += lh(fhead) + int(4 * s)
        for ln in big:
            draw_text(d, (4, y), ln, fbig, WHITE, outline=(0, 0, 0), ow=max(2, int(3 * s)))
            y += lh(fbig, 1.22)
        for ln in small:
            draw_text(d, (4, y), ln, fsm, (205, 202, 220), outline=(0, 0, 0), ow=2)
            y += lh(fsm)
        return img

    if style == "compacto":
        W = int(400 * s)
        pad = int(14 * s)
        ft, fa, fi = font("bold", 14 * s), font("ui", 12 * s), font("bold", 22 * s)
        fp, fc, fn = font("ui", 13 * s), font("bold", 17 * s), font("ui", 13 * s)
        tw = W - 2 * pad
        lp, lc, ln = (wrap(prev, fp, tw) if prev else []), (wrap(cur, fc, tw) if cur else []), wrap(nxt, fn, tw) if nxt else []
        H = pad + lh(ft) + lh(fa) + int(8 * s) + len(lp) * lh(fp) + len(lc) * lh(fc) + len(ln) * lh(fn) + pad
        img, d = _canvas(W, H)
        d.rounded_rectangle([0, 0, W - 1, H - 1], int(12 * s), fill=BG)
        d.text((pad, pad - 2), "♪", font=fi, fill=ACCENT)
        x = pad + int(30 * s)
        draw_text(d, (x, pad), title, ft, WHITE)
        draw_text(d, (x, pad + lh(ft)), artist, fa, (169, 166, 184))
        y = pad + lh(ft) + lh(fa) + int(8 * s)
        for lines, f, c in ((lp, fp, (111, 107, 128)), (lc, fc, WHITE), (ln, fn, (140, 136, 158))):
            for t in lines:
                draw_text(d, (pad, y), t, f, c)
                y += lh(f)
        return img

    if style == "portada":
        W = int(420 * s)
        pad, A = int(12 * s), int(68 * s)
        ft, fa = font("bold", 15 * s), font("ui", 12 * s)
        fc, fn = font("bold", 17 * s), font("ui", 13 * s)
        tw = W - 2 * pad
        lc = wrap(cur, fc, tw) if cur else []
        ln = wrap(nxt, fn, tw) if nxt else []
        H = pad + A + int(10 * s) + len(lc) * lh(fc) + len(ln) * lh(fn) + int(10 * s) + pad
        img, d = _canvas(W, H)
        d.rounded_rectangle([0, 0, W - 1, H - 1], int(14 * s), fill=BG)
        d.rounded_rectangle([0, 0, W - 1, int(4 * s)], int(2 * s), fill=mix(col, WHITE, 0.25))
        cover = _rounded(_cover(art, A, A) if art else _placeholder(A, col), int(9 * s), BG)
        img.paste(cover, (pad, pad))
        x = pad + A + int(12 * s)
        y0 = pad + (A - lh(ft) - lh(fa) - int(10 * s)) // 2
        for ln_, f, c in ((wrap(title, ft, W - x - pad)[0], ft, WHITE), (wrap(artist, fa, W - x - pad)[0], fa, (175, 170, 192))):
            draw_text(d, (x, y0), ln_, f, c)
            y0 += lh(f)
        _progress(d, x, y0 + int(6 * s), W - x - pad, snap, fg=mix(col, WHITE, 0.55))
        y = pad + A + int(10 * s)
        for lines, f, c in ((lc, fc, WHITE), (ln, fn, (140, 136, 158))):
            for t in lines:
                draw_text(d, (pad, y), t, f, c)
                y += lh(f)
        return img

    if style == "degradado":
        W = int(460 * s)
        pad, A = int(14 * s), int(84 * s)
        ft, fa = font("black", 17 * s), font("ui", 13 * s)
        fc, fn = font("bold", 18 * s), font("ui", 13 * s)
        tw = W - 2 * pad
        lc = wrap(cur, fc, tw) if cur else []
        ln = wrap(nxt, fn, tw) if nxt else []
        H = pad + A + int(12 * s) + len(lc) * lh(fc) + len(ln) * lh(fn) + pad
        ck = ("deg", snap.get("art_id"), W, H)
        base = _bg_cache.get(ck)
        if base is None:
            src = art or _placeholder(64, col)
            base = _cover(src, W, H).filter(ImageFilter.GaussianBlur(int(26 * s)))
            dark = mix(col, (0, 0, 0), 0.55)
            # degradado: casi solido a la izquierda/abajo (para leer) y la portada asomando arriba a la derecha
            grad = Image.new("L", (W, H))
            gd = ImageDraw.Draw(grad)
            for x in range(W):
                gd.line([(x, 0), (x, H)], fill=int(215 - 120 * x / W))
            over = Image.new("RGB", (W, H), dark)
            base = Image.composite(over, base, grad)
            vb = Image.new("L", (W, H))
            vd = ImageDraw.Draw(vb)
            for y in range(H):
                vd.line([(0, y), (W, y)], fill=int(max(0, (y / H - 0.45)) * 200))
            base = Image.composite(Image.new("RGB", (W, H), mix(dark, (0, 0, 0), 0.4)), base, vb)
            base = _rounded(base, int(16 * s))
            if len(_bg_cache) > 8:
                _bg_cache.clear()
            _bg_cache[ck] = base
        img = base.copy()
        d = ImageDraw.Draw(img)
        cover = _rounded(_cover(art, A, A) if art else _placeholder(A, col), int(10 * s), mix(col, (0, 0, 0), 0.5))
        img.paste(cover, (pad, pad))
        x = pad + A + int(14 * s)
        y0 = pad + int(8 * s)
        draw_text(d, (x, y0), wrap(title, ft, W - x - pad)[0], ft, WHITE, shadow=(0, 0, 0), sd=1)
        y0 += lh(ft)
        draw_text(d, (x, y0), wrap(artist, fa, W - x - pad)[0], fa, (225, 222, 235), shadow=(0, 0, 0), sd=1)
        _progress(d, x, pad + A - int(10 * s), W - x - pad, snap, fg=WHITE, h=max(3, int(4 * s)))
        y = pad + A + int(12 * s)
        for lines, f, c in ((lc, fc, WHITE), (ln, fn, (205, 200, 222))):
            for t in lines:
                draw_text(d, (pad, y), t, f, c, shadow=(0, 0, 0), sd=1)
                y += lh(f)
        return img

    # tarjeta: portada grande arriba que se funde con la letra
    W = int(290 * s)
    pad = int(14 * s)
    ft, fa = font("black", 18 * s), font("ui", 13 * s)
    fc, fn = font("bold", 16 * s), font("ui", 12 * s)
    tw = W - 2 * pad
    lc = wrap(cur, fc, tw) if cur else []
    ln = wrap(nxt, fn, tw) if nxt else []
    A = W
    H = A + int(4 * s) + len(lc) * lh(fc) + len(ln) * lh(fn) + int(16 * s) + pad
    dark = mix(col, (0, 0, 0), 0.6)
    ck = ("tar", snap.get("art_id"), W, H)
    base = _bg_cache.get(ck)
    if base is None:
        base = Image.new("RGB", (W, H), dark)
        cov = _cover(art, A, A) if art else _placeholder(A, col)
        fade = Image.new("L", (A, A))
        fd = ImageDraw.Draw(fade)
        for y in range(A):
            fd.line([(0, y), (A, y)], fill=int(255 * min(1.0, max(0.0, (A - y) / (A * 0.5)))))
        base.paste(cov, (0, 0), fade)
        base = _rounded(base, int(16 * s))
        if len(_bg_cache) > 8:
            _bg_cache.clear()
        _bg_cache[ck] = base
    img = base.copy()
    d = ImageDraw.Draw(img)
    y = A - lh(ft) - lh(fa) - int(14 * s)
    draw_text(d, (pad, y), wrap(title, ft, tw)[0], ft, WHITE, shadow=(0, 0, 0), sd=2)
    draw_text(d, (pad, y + lh(ft)), wrap(artist, fa, tw)[0], fa, (230, 226, 240), shadow=(0, 0, 0), sd=1)
    _progress(d, pad, A - int(6 * s), tw, snap, fg=WHITE)
    y = A + int(10 * s)
    for lines, f, c in ((lc, fc, WHITE), (ln, fn, (200, 195, 215))):
        for t in lines:
            draw_text(d, (pad, y), t, f, c)
            y += lh(f)
    return img


# ---------------------------------------------------------------- chat
def chat_key(style, size, title, msgs):
    return (style, size, title, tuple((m.get("id") or m.get("t"), m.get("name")) for m in msgs))


def _inline(d, x0, y, name, text, fname, ftext, ncol, tcol, width, outline=None, shadow=None, sep="  "):
    """Nombre y mensaje en la misma linea (como Twitch). Devuelve la y final."""
    nw = tlen(name + sep, fname)
    lines = wrap(text, ftext, width, first_indent=nw)
    step = max(lh(fname), lh(ftext))
    if d is not None:
        draw_text(d, (x0, y), name, fname, ncol, outline=outline, shadow=shadow)
        for i, ln in enumerate(lines):
            draw_text(d, (x0 + (nw if i == 0 else 0), y + (fname.size - ftext.size) * 0.6 if i == 0 else y), ln,
                      ftext, tcol, outline=outline, shadow=shadow)
            y += step
    else:
        y += step * len(lines)
    return y


def render_chat(style, title, msgs, size="normal", scale=1.0):
    s = CHAT_SIZES.get(size, 1.0) * scale
    if style not in CHAT_STYLES:
        style = "clasico"
    empty = not msgs
    if empty:
        msgs = [{"name": "", "color": "#a9a6b8", "text": "Esperando mensajes…"}]

    if style == "minecraft":
        f = font("mc", 15 * s)
        W = int(400 * s)
        pad = int(4 * s)
        step = lh(f, 1.3)
        rows = []
        head = f"[Twitch] {title.replace('TWITCH · ', '')}"
        rows.append([(head, (255, 170, 0))])
        for m in msgs:
            name = m["name"]
            if name:
                pre = f"<{name}> "
                lines = wrap(m["text"], f, W - 2 * pad, first_indent=tlen(pre, f))
                rows.append([(pre, readable(hexrgb(m["color"]))), (lines[0], WHITE)])
                rows += [[(ln, WHITE)] for ln in lines[1:]]
            else:
                rows.append([(m["text"], (170, 170, 170))])
        H = len(rows) * step + pad
        img, d = _canvas(W, H)
        y = 0
        for row in rows:
            d.rectangle([0, y, W - 1, y + step - 1], fill=(14, 14, 14))
            x = pad
            for txt, c in row:
                sh = tuple(v // 4 for v in c)          # sombra como la de Minecraft
                x = draw_text(d, (x, y + int(2 * s)), txt, f, c, shadow=sh, sd=max(1, int(2 * s)))
            y += step
        return img

    fn, ft = font("bold", 14 * s), font("ui", 14 * s)
    fh = font("bold", 11 * s)

    if style in ("clasico", "neon", "minimal"):
        W = int(380 * s)
        pad = int(12 * s) if style != "minimal" else int(4 * s)
        tw = W - 2 * pad
        gap = int(5 * s)
        outline = (0, 0, 0) if style == "minimal" else None
        y = pad + lh(fh) + int(6 * s)
        for m in msgs:
            y = _inline(None, pad, y, m["name"], m["text"], fn, ft, None, None, tw) + gap
        H = y + pad - gap
        img, d = _canvas(W, H)
        if style == "clasico":
            d.rounded_rectangle([0, 0, W - 1, H - 1], int(12 * s), fill=BG)
            hcol, tcol = ACCENT, (236, 234, 246)
        elif style == "neon":
            glow = Image.new("RGB", (W, H), (0, 0, 0))
            gd = ImageDraw.Draw(glow)
            gd.rounded_rectangle([3, 3, W - 4, H - 4], int(14 * s), outline=(150, 90, 255), width=int(6 * s))
            glow = glow.filter(ImageFilter.GaussianBlur(int(6 * s)))
            d.rounded_rectangle([0, 0, W - 1, H - 1], int(14 * s), fill=(10, 8, 18))
            mask = Image.new("L", (W, H), 0)
            ImageDraw.Draw(mask).rounded_rectangle([0, 0, W - 1, H - 1], int(14 * s), fill=255)
            lit = Image.composite(glow, Image.new("RGB", (W, H), (0, 0, 0)), mask)
            img = Image.composite(ImageChops.add(img, lit), img, mask)
            d = ImageDraw.Draw(img)
            d.rounded_rectangle([1, 1, W - 2, H - 2], int(14 * s), outline=(196, 160, 255), width=max(1, int(2 * s)))
            hcol, tcol = (230, 200, 255), (232, 228, 255)
        else:
            hcol, tcol = (225, 220, 255), WHITE
        draw_text(d, (pad, pad), title.upper(), fh, hcol, outline=outline)
        y = pad + lh(fh) + int(6 * s)
        for m in msgs:
            ncol = readable(hexrgb(m["color"]))
            if style == "neon" and m["name"]:
                # resplandor del nombre del color del usuario
                gl = Image.new("RGB", (W, lh(fn) + 8), (0, 0, 0))
                gld = ImageDraw.Draw(gl)
                gld.text((pad, 3), m["name"], font=fn, fill=ncol)
                gl = gl.filter(ImageFilter.GaussianBlur(max(2, int(4 * s)))).point(lambda v: int(v * 0.6))
                region = img.crop((0, y - 3, W, y - 3 + gl.size[1]))
                img.paste(ImageChops.add(region, gl), (0, y - 3))
                d = ImageDraw.Draw(img)
            y = _inline(d, pad, y, m["name"], m["text"], fn, ft, ncol, tcol if m["name"] else (150, 146, 170),
                        tw, outline=outline) + gap
        return img

    # burbujas / tarjetas: cada mensaje en su propio globo
    W = int(380 * s)
    pad = int(10 * s)
    gap = int(6 * s)
    bw = W
    blocks = []
    for m in msgs:
        tw = bw - 2 * pad - (int(6 * s) if style == "tarjetas" else 0)
        lines = wrap(m["text"], ft, tw)
        name_h = lh(fn) if m["name"] else 0
        h = pad + name_h + len(lines) * lh(ft) + pad - int(3 * s)
        width = bw if style == "tarjetas" else min(bw, int(max([tlen(m["name"], fn)] + [tlen(l, ft) for l in lines]) + 2 * pad + 2))
        blocks.append((m, lines, h, width))
    head_h = lh(fh) + int(10 * s)
    H = head_h + sum(b[2] for b in blocks) + gap * len(blocks)
    img, d = _canvas(W, H)
    hw = int(tlen(title, fh) + 20 * s)
    d.rounded_rectangle([0, 0, hw, head_h - int(4 * s)], int(8 * s), fill=(58, 47, 122))
    draw_text(d, (int(10 * s), int(2 * s)), title, fh, WHITE)
    y = head_h + gap // 2
    for m, lines, h, width in blocks:
        ncol = readable(hexrgb(m["color"]))
        if style == "burbujas":
            d.rounded_rectangle([0, y, width, y + h], int(13 * s), fill=(28, 26, 38))
            x = pad
        else:
            d.rounded_rectangle([0, y, width - 1, y + h], int(8 * s), fill=(24, 22, 33))
            d.rounded_rectangle([0, y, int(5 * s), y + h], int(3 * s), fill=ncol)
            x = pad + int(6 * s)
        yy = y + pad - int(3 * s)
        if m["name"]:
            draw_text(d, (x, yy), m["name"], fn, ncol)
            yy += lh(fn)
        for ln in lines:
            draw_text(d, (x, yy), ln, ft, (238, 236, 246) if m["name"] else (150, 146, 170))
            yy += lh(ft)
        y += h + gap
    return img


# ---------------------------------------------------------------- mover
def move_frame(img, label="Arrastra para mover · rueda del mouse: tamaño · doble clic: guardar"):
    """Borde punteado y aviso encima, para el modo 'mover'."""
    f = font("bold", 12)
    W, H = img.size
    tw = int(tlen(label, f)) + 20
    W2 = max(W, tw) + 8
    out = Image.new("RGB", (W2, H + 34 + 8), (12, 10, 20))
    out.paste(img, (4, 4))
    d = ImageDraw.Draw(out)
    for x in range(0, W2, 12):
        d.line([(x, 0), (min(x + 6, W2), 0)], fill=ACCENT, width=3)
        d.line([(x, H + 7), (min(x + 6, W2), H + 7)], fill=ACCENT, width=3)
    for y in range(0, H + 8, 12):
        d.line([(0, y), (0, min(y + 6, H + 8))], fill=ACCENT, width=3)
        d.line([(W2 - 2, y), (W2 - 2, min(y + 6, H + 8))], fill=ACCENT, width=3)
    d.rounded_rectangle([4, H + 12, 4 + tw, H + 38], 6, fill=(58, 47, 122))
    d.text((14, H + 16), label, font=f, fill=WHITE)
    return out
