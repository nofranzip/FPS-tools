# Generador de transiciones de FPSedit: cada una es un paquete fps.t-*.
import math

T = []  # (id, name, category, xfade, description, wgsl)

HEAD = """
fn fps_aspect() -> f32 { return frame.size.x / frame.size.y; }
// Un punto en alturas de cuadro respecto del centro.
fn fps_c(uv: vec2<f32>) -> vec2<f32> { return (uv - vec2<f32>(0.5)) * vec2<f32>(fps_aspect(), 1.0); }
fn fps_uc(d: vec2<f32>) -> vec2<f32> { return d / vec2<f32>(fps_aspect(), 1.0) + vec2<f32>(0.5); }
fn fps_ease(p: f32) -> f32 { let q = clamp(p, 0.0, 1.0); return q * q * (3.0 - 2.0 * q); }
fn fps_in(uv: vec2<f32>) -> bool { return all(uv >= vec2<f32>(0.0)) && all(uv <= vec2<f32>(1.0)); }
fn fps_fold(uv: vec2<f32>) -> vec2<f32> {
    let m = abs(uv - 2.0 * floor(uv * 0.5 + vec2<f32>(0.5)));
    return clamp(m, vec2<f32>(0.0), vec2<f32>(1.0));
}
fn fps_rot(d: vec2<f32>, a: f32) -> vec2<f32> {
    let c = cos(a); let s = sin(a);
    return vec2<f32>(c * d.x - s * d.y, s * d.x + c * d.y);
}
fn fps_vnoise(p: vec2<f32>, seed: f32) -> f32 {
    let i = floor(p); let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let a = hash(i, seed); let b = hash(i + vec2<f32>(1.0, 0.0), seed);
    let c = hash(i + vec2<f32>(0.0, 1.0), seed); let d = hash(i + vec2<f32>(1.0, 1.0), seed);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
fn fps_fbm(p: vec2<f32>, seed: f32) -> f32 {
    var v = 0.0; var amp = 0.5; var q = p;
    for (var i = 0; i < 4; i = i + 1) {
        v = v + amp * fps_vnoise(q, seed + f32(i) * 7.0);
        q = q * 2.03; amp = amp * 0.5;
    }
    return v / 0.9375;
}
fn fps_black() -> vec4<f32> { return vec4<f32>(0.0, 0.0, 0.0, 1.0); }
"""

def add(id_, name, cat, xfade, desc, body):
    T.append((id_, name, cat, xfade, desc, HEAD + body))

DIRS8 = [
    ("derecha", "→", (1, 0), "right"), ("izquierda", "←", (-1, 0), "left"),
    ("abajo", "↓", (0, 1), "down"), ("arriba", "↑", (0, -1), "up"),
    ("abajo-derecha", "↘", (0.7071, 0.7071), "br"), ("abajo-izquierda", "↙", (-0.7071, 0.7071), "bl"),
    ("arriba-derecha", "↗", (0.7071, -0.7071), "tr"), ("arriba-izquierda", "↖", (-0.7071, -0.7071), "tl"),
]
DIRS4 = DIRS8[:4]
XW = {"right": "wiperight", "left": "wipeleft", "down": "wipedown", "up": "wipeup",
      "br": "wipebr", "bl": "wipebl", "tr": "wipetr", "tl": "wipetl"}
XS = {"right": "slideright", "left": "slideleft", "down": "slidedown", "up": "slideup",
      "br": "slideright", "bl": "slideleft", "tr": "slideright", "tl": "slideleft"}
XC = {"right": "coverright", "left": "coverleft", "down": "coverdown", "up": "coverup"}
XR = {"right": "revealright", "left": "revealleft", "down": "revealdown", "up": "revealup"}

def v2(t):
    return f"vec2<f32>({float(t[0]):.4f}, {float(t[1]):.4f})"

# 1. Barridos con borde duro, suave y difuminado: 24
for soft, sname, sw in [(0.003, "", "con borde nítido"), (0.12, " suave", "con borde suave"), (0.4, " difuminado", "con un borde muy difuminado")]:
    for dn, arrow, dv, key in DIRS8:
        add(f"fps.t-wipe{sname.strip() and '-' + sname.strip()[:4]}-{key}", f"Barrido{sname} {arrow}", "Wipe", XW[key],
            f"La siguiente toma barre el cuadro hacia {dn}, {sw}.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let dir = normalize({v2(dv)});
    let e = 0.5 * (abs(dir.x) * fps_aspect() + abs(dir.y));
    let t = (dot(fps_c(uv), dir) + e) / (2.0 * e);
    let s = {soft:.4f};
    let edge = progress * (1.0 + s);
    let w = 1.0 - smoothstep(edge - s, edge, t);
    return mix(from_at(uv), to_at(uv), w);
}}
""")

# 2. Deslizar, empujar y descubrir: 8 + 8 + 4 + 4 bounce = 24
for dn, arrow, dv, key in DIRS8:
    add(f"fps.t-slide-{key}", f"Deslizar {arrow}", "Slide", XS[key],
        f"La siguiente toma entra deslizándose hacia {dn} por encima de la anterior.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let e = fps_ease(progress);
    let t = uv + {v2(dv)} * (1.0 - e) * 1.0001;
    if (fps_in(t) && progress > 0.0) {{ return to_at(t); }}
    return from_at(uv);
}}
""")
    add(f"fps.t-push-{key}", f"Empujar {arrow}", "Slide", XS[key],
        f"La siguiente toma empuja a la anterior fuera del cuadro hacia {dn}.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let e = fps_ease(progress);
    let dir = {v2(dv)};
    let t = uv + dir * (1.0 - e) * 1.0001;
    if (fps_in(t) && progress > 0.0) {{ return to_at(t); }}
    let f = uv - dir * e;
    if (fps_in(f)) {{ return from_at(f); }}
    return to_at(uv);
}}
""")
for dn, arrow, dv, key in DIRS4:
    add(f"fps.t-reveal-{key}", f"Descubrir {arrow}", "Slide", XR[key],
        f"La toma anterior se va hacia {dn} y deja ver la siguiente debajo.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let e = fps_ease(progress);
    let f = uv - {v2(dv)} * e;
    if (fps_in(f) && progress < 1.0) {{ return from_at(f); }}
    return to_at(uv);
}}
""")
    add(f"fps.t-bounce-{key}", f"Rebote {arrow}", "Slide", XC[key],
        f"La siguiente toma entra hacia {dn}, se pasa un poco y vuelve con rebote.", f"""
fn back_out(p: f32) -> f32 {{
    let c1 = 1.70158; let c3 = c1 + 1.0; let q = clamp(p, 0.0, 1.0) - 1.0;
    return 1.0 + c3 * q * q * q + c1 * q * q;
}}
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let e = back_out(progress);
    let t = uv + {v2(dv)} * (1.0 - e) * 1.0001;
    if (fps_in(t) && progress > 0.0) {{ return to_at(t); }}
    if (!fps_in(t) && progress > 0.0 && e > 1.0) {{ return to_at(fps_fold(t)); }}
    return from_at(uv);
}}
""")

# 3. Iris con formas: 15 formas x abrir/cerrar = 30
SHAPES = [
    ("circle", "Círculo", "length(d)", 1.0),
    ("ellipse", "Óvalo", "length(d / vec2<f32>(fps_aspect(), 1.0))", 1.0),
    ("diamond", "Rombo", "abs(d.x) + abs(d.y)", 1.0),
    ("square", "Cuadrado", "max(abs(d.x), abs(d.y))", 1.0),
    ("rect", "Rectángulo", "max(abs(d.x) / fps_aspect(), abs(d.y))", 1.0),
    ("triangle", "Triángulo", "ngon(d, 3.0)", 1.05),
    ("pentagon", "Pentágono", "ngon(d, 5.0)", 1.05),
    ("hexagon", "Hexágono", "ngon(d, 6.0)", 1.05),
    ("octagon", "Octágono", "ngon(d, 8.0)", 1.05),
    ("star5", "Estrella", "star(d, 5.0, 0.45)", 1.3),
    ("star8", "Estrella de 8", "star(d, 8.0, 0.6)", 1.3),
    ("heart", "Corazón", "heart(d)", 1.4),
    ("plus", "Cruz", "min(max(abs(d.x) / 0.35, abs(d.y)), max(abs(d.x), abs(d.y) / 0.35))", 1.3),
    ("x", "Equis", "xcross(d)", 1.3),
    ("flower", "Flor", "flower(d)", 1.3),
]
SHAPE_FNS = """
fn ngon(d: vec2<f32>, n: f32) -> f32 {
    let seg = 6.28318531 / n;
    var a = atan2(d.x, -d.y) + 6.28318531;
    a = a - seg * floor(a / seg);
    let rho = cos(3.14159265 / n) / cos(a - 3.14159265 / n);
    return length(d) / rho;
}
fn star(d: vec2<f32>, n: f32, inner: f32) -> f32 {
    let a = fract((atan2(d.x, -d.y) / 6.28318531 + 1.0) * n);
    let rho = mix(1.0, inner, abs(a - 0.5) * 2.0);
    return length(d) / rho;
}
fn heart(d0: vec2<f32>) -> f32 {
    let d = vec2<f32>(d0.x, -(d0.y + 0.12)) * vec2<f32>(1.0, 1.0);
    let t = atan2(d.y, d.x);
    let s = sin(t); let c = cos(t);
    let rho = max((s * sqrt(abs(c))) / (s + 1.4) - 2.0 * s + 2.0, 0.05);
    return length(d) / rho * 3.0;
}
fn xcross(d: vec2<f32>) -> f32 {
    let r = vec2<f32>(d.x + d.y, d.y - d.x) * 0.7071;
    return min(max(abs(r.x) / 0.35, abs(r.y)), max(abs(r.x), abs(r.y) / 0.35));
}
fn flower(d: vec2<f32>) -> f32 {
    let a = atan2(d.x, -d.y);
    return length(d) / (0.72 + 0.28 * cos(6.0 * a));
}
"""
for key, label, gauge, margin in SHAPES:
    for mode in ("open", "close"):
        nm = f"Iris {label}" + (" (cerrar)" if mode == "close" else "")
        desc = (f"La siguiente toma aparece dentro de un {label.lower()} que crece desde el centro."
                if mode == "open" else
                f"La toma anterior se encoge dentro de un {label.lower()} hasta desaparecer.")
        add(f"fps.t-iris-{key}-{mode}", nm, "Shape", "circleopen" if mode == "open" else "circleclose", desc, SHAPE_FNS + f"""
fn gauge(d: vec2<f32>) -> f32 {{ return {gauge}; }}
fn reach() -> f32 {{
    let h = vec2<f32>(fps_aspect() * 0.5, 0.5);
    var r = max(max(gauge(h), gauge(-h)), max(gauge(vec2<f32>(h.x, -h.y)), gauge(vec2<f32>(-h.x, h.y))));
    r = max(r, max(max(gauge(vec2<f32>(h.x, 0.0)), gauge(vec2<f32>(-h.x, 0.0))), max(gauge(vec2<f32>(0.0, h.y)), gauge(vec2<f32>(0.0, -h.y)))));
    {"r = max(max(gauge(h), gauge(vec2<f32>(-h.x, h.y))), max(gauge(vec2<f32>(h.x, -0.1)), gauge(vec2<f32>(-h.x, -0.1))));" if key == "heart" else ""}
    return r * {margin:.3f};
}}
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let v = gauge(fps_c(uv));
    let s = 0.01 * reach();
    let e = fps_ease(progress);
    {"let r = e * (reach() + s); var w = 1.0 - smoothstep(r - s, r, v);" if mode == "open" else
     "let r = (1.0 - e) * (reach() + s); var w = smoothstep(r - s, r, v);"}
    w = select(w, 1.0, progress >= 1.0);
    w = select(w, 0.0, progress <= 0.0);
    return mix(from_at(uv), to_at(uv), w);
}}
""")
for key, label, gauge, rot in [("spinstar", "Estrella giratoria", "star(fps_rot(d, -progress * 3.1416), 5.0, 0.45)", 1),
                               ("spinsquare", "Cuadrado giratorio", "max(abs(fps_rot(d, progress * 3.1416).x), abs(fps_rot(d, progress * 3.1416).y))", 1)]:
    add(f"fps.t-iris-{key}", f"Iris {label}", "Shape", "circleopen",
        f"Un iris con forma de {label.lower()} que gira mientras crece y deja ver la siguiente toma.", SHAPE_FNS + f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let d = fps_c(uv);
    let v = {gauge};
    let R = length(vec2<f32>(fps_aspect() * 0.5, 0.5)) * 2.3;
    let r = fps_ease(progress) * R;
    var w = 1.0 - smoothstep(r - 0.01, r, v);
    w = select(w, 1.0, progress >= 1.0);
    w = select(w, 0.0, progress <= 0.0);
    return mix(from_at(uv), to_at(uv), w);
}}
""")

# 4. Persianas: 12
for axis, aname, coord, xf in [("v", "verticales", "uv.x", "hlslice"), ("h", "horizontales", "uv.y", "vuslice")]:
    for n in (4, 8, 16, 32):
        add(f"fps.t-blinds-{axis}{n}", f"Persianas {aname} ×{n}", "Wipe", xf,
            f"{n} lamas {aname} que se abren a la vez y dejan ver la siguiente toma.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let f = fract({coord} * {n}.0);
    let s = 0.04;
    let edge = progress * (1.0 + s);
    var w = 1.0 - smoothstep(edge - s, edge, f);
    w = select(w, 1.0, progress >= 1.0);
    return mix(from_at(uv), to_at(uv), w);
}}
""")
for sign, sname in [(1, "↘"), (-1, "↙")]:
    for n in (6, 12):
        add(f"fps.t-blinds-d{'a' if sign > 0 else 'b'}{n}", f"Persianas diagonales {sname} ×{n}", "Wipe", "diagtl",
            f"{n} lamas diagonales que se abren y dejan ver la siguiente toma.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let x = select(1.0 - uv.x, uv.x, {sign}.0 > 0.0);
    let c = (x * fps_aspect() + uv.y) / (fps_aspect() + 1.0);
    let f = fract(c * {n}.0);
    let s = 0.04;
    let edge = progress * (1.0 + s);
    var w = 1.0 - smoothstep(edge - s, edge, f);
    w = select(w, 1.0, progress >= 1.0);
    return mix(from_at(uv), to_at(uv), w);
}}
""")

# 5. Cuadrículas: forma x orden x tamaño
ORDERS = [("rand", "al azar", "hash(cell, 4.1)"),
          ("diag", "en diagonal", "(cell.x + cell.y) / max(cells.x + cells.y - 2.0, 1.0)"),
          ("center", "desde el centro", "distance(cell + vec2<f32>(0.5), cells * 0.5) / length(cells * 0.5)")]
CELLS = [("fade", "Cuadros que se funden", "lp"),
         ("square", "Cuadros que crecen", "1.0 - smoothstep(lp * 0.52 - 0.02, lp * 0.52, max(abs(local.x - 0.5), abs(local.y - 0.5)))"),
         ("circle", "Burbujas", "1.0 - smoothstep(lp * 0.72 - 0.02, lp * 0.72, length(local - vec2<f32>(0.5)))"),
         ("diamond", "Rombos", "1.0 - smoothstep(lp * 1.02 - 0.03, lp * 1.02, abs(local.x - 0.5) + abs(local.y - 0.5))")]
for ck, cname, cexpr in CELLS:
    for ok, oname, oexpr in ORDERS:
        for n in ((6, 12) if ck != "diamond" else (8,)):
            add(f"fps.t-grid-{ck}-{ok}-{n}", f"{cname} {oname} ×{n}", "Pattern", "dissolve",
                f"El cuadro se divide en {n} filas de celdas que pasan a la siguiente toma {oname}.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let n = {n}.0;
    let cells = vec2<f32>(ceil(n * fps_aspect()), n);
    let at = vec2<f32>(uv.x * fps_aspect(), uv.y) * n;
    let cell = floor(at);
    let local = fract(at);
    let o = clamp({oexpr}, 0.0, 1.0);
    let win = 0.35;
    let lp = clamp((progress - o * (1.0 - win)) / win, 0.0, 1.0);
    var w = clamp({cexpr}, 0.0, 1.0);
    w = select(w, 1.0, progress >= 1.0);
    return mix(from_at(uv), to_at(uv), w);
}}
""")

# 6. Disoluciones de ruido: 17
for b in (1, 2, 4, 8, 16, 32):
    add(f"fps.t-noise-{b}", f"Disolver píxeles {b}px" if b > 1 else "Disolver granulado", "Dissolve", "dissolve",
        f"La siguiente toma aparece en bloques de {b} píxeles al azar.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let cell = floor(uv * frame.size / {b}.0);
    let h = hash(cell, 2.3);
    let w = smoothstep(h, h + 0.1, progress * 1.1);
    return mix(from_at(uv), to_at(uv), w);
}}
""")
for dn, arrow, dv, key in DIRS4:
    add(f"fps.t-noisewipe-{key}", f"Barrido de arena {arrow}", "Dissolve", XW[key],
        f"Un barrido hacia {dn} con el borde deshecho en granos.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let dir = {v2(dv)};
    let e = 0.5 * (abs(dir.x) * fps_aspect() + abs(dir.y));
    let t = (dot(fps_c(uv), dir) + e) / (2.0 * e);
    let h = hash(floor(uv * frame.size / 3.0), 5.5);
    let o = mix(t, h, 0.35);
    let w = smoothstep(o, o + 0.05, progress * 1.05);
    return mix(from_at(uv), to_at(uv), w);
}}
""")
for sc, sname in [(3.0, "grande"), (7.0, ""), (15.0, " fino")]:
    add(f"fps.t-smoke-{int(sc)}", f"Humo{(' ' + sname) if sname == 'grande' else sname}", "Dissolve", "dissolve",
        "La siguiente toma aparece entre nubes de humo.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let n = fps_fbm(vec2<f32>(uv.x * fps_aspect(), uv.y) * {sc}, 1.7);
    let w = smoothstep(n - 0.15, n + 0.15, progress * 1.3 - 0.15);
    return mix(from_at(uv), to_at(uv), w);
}}
""")
for key, name, col in [("fire", "Quemar", (4.0, 1.4, 0.25)), ("ice", "Quemar azul", (0.4, 1.6, 4.0)),
                       ("toxic", "Quemar tóxico", (0.8, 4.0, 0.3)), ("magic", "Quemar mágico", (3.0, 0.5, 4.0))]:
    add(f"fps.t-burn-{key}", name, "Dissolve", "dissolve",
        "La toma anterior se quema desde manchas que crecen, con un borde que brilla.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let n = fps_fbm(vec2<f32>(uv.x * fps_aspect(), uv.y) * 5.0, 9.1);
    let p = progress * 1.12;
    let w = smoothstep(n, n + 0.02, p);
    let rim = clamp(smoothstep(n - 0.08, n, p) - w, 0.0, 1.0);
    let c = mix(from_at(uv), to_at(uv), w);
    return vec4<f32>(c.rgb + rim * vec3<f32>({col[0]}, {col[1]}, {col[2]}), c.a);
}}
""")

# 7. Zooms: 8
add("fps.t-zoom-in", "Zoom adentro", "Zoom", "zoomin", "La toma anterior se agranda hacia el espectador mientras se funde con la siguiente.", """
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {
    let e = fps_ease(progress);
    let f = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / (1.0 + e * 2.0);
    return mix(from_at(f), to_at(uv), smoothstep(0.2, 0.9, progress));
}
""")
add("fps.t-zoom-out", "Zoom afuera", "Zoom", "fade", "La siguiente toma llega desde muy cerca y se aleja hasta su tamaño.", """
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {
    let e = fps_ease(progress);
    let t = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / (1.0 + (1.0 - e) * 2.0);
    return mix(from_at(uv), to_at(t), smoothstep(0.1, 0.8, progress));
}
""")
add("fps.t-zoom-through", "Atravesar", "Zoom", "zoomin", "Entra de cabeza en la toma anterior y sale ya en la siguiente.", """
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {
    let a = smoothstep(0.0, 0.5, progress);
    let b = smoothstep(0.5, 1.0, progress);
    let f = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / (1.0 + a * a * 6.0);
    let t = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / (1.0 + (1.0 - b) * (1.0 - b) * 6.0);
    return mix(from_at(f), to_at(t), smoothstep(0.4, 0.6, progress));
}
""")
for key, name, sign in [("blur-in", "Zoom borroso adentro", 1), ("blur-out", "Zoom borroso afuera", -1)]:
    add(f"fps.t-zoom-{key}", name, "Zoom", "zoomin", "Un zoom con desenfoque de movimiento hacia el centro que cambia de toma en el punto más rápido.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let s = sin(progress * 3.14159265) * 0.25;
    let k = smoothstep(0.45, 0.55, progress);
    var acc = vec4<f32>(0.0);
    for (var i = 0; i < 12; i = i + 1) {{
        let z = 1.0 + {sign}.0 * s * f32(i) / 12.0;
        let q = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / max(z, 0.2);
        acc = acc + mix(from_at(fps_fold(q)), to_at(fps_fold(q)), k);
    }}
    return acc / 12.0;
}}
""")
for key, name, sign in [("spin-cw", "Zoom giratorio ↻", 1), ("spin-ccw", "Zoom giratorio ↺", -1)]:
    add(f"fps.t-zoom-{key}", name, "Zoom", "zoomin", "La toma anterior gira y se agranda hasta convertirse en la siguiente.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let a = smoothstep(0.0, 0.5, progress);
    let b = 1.0 - smoothstep(0.5, 1.0, progress);
    let d = fps_c(uv);
    let f = fps_uc(fps_rot(d, -({sign}.0) * a * 1.6) / (1.0 + a * 3.0));
    let t = fps_uc(fps_rot(d, {sign}.0 * b * 1.6) / (1.0 + b * 3.0));
    return mix(from_at(fps_fold(f)), to_at(fps_fold(t)), smoothstep(0.42, 0.58, progress));
}}
""")
add("fps.t-zoom-elastic", "Zoom elástico", "Zoom", "fade", "La siguiente toma aparece pequeña en el centro y crece con un rebote elástico.", """
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {
    let p = clamp(progress, 0.0, 1.0);
    let el = select(pow(2.0, -10.0 * p) * sin((p * 10.0 - 0.75) * 2.0944) + 1.0, 1.0, p >= 1.0);
    let s = max(el, 0.001);
    let t = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / s;
    if (fps_in(t) && p > 0.0) { return to_at(t); }
    return from_at(uv);
}
""")

# 8. Giros: 6 + 2 volteos
for ang, aname in [(90, "90°"), (180, "180°"), (360, "360°")]:
    for sign, sname in [(1, "↻"), (-1, "↺")]:
        add(f"fps.t-spin{ang}-{'cw' if sign > 0 else 'ccw'}", f"Girar {aname} {sname}", "Spin", "fade",
            f"La toma anterior gira {aname} y se aleja; la siguiente llega girando.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let A = {math.radians(ang) / 2:.5f} * {sign}.0;
    let d = fps_c(uv);
    if (progress < 0.5) {{
        let q = fps_ease(progress * 2.0);
        let f = fps_uc(fps_rot(d, -A * q) * (1.0 + q * 1.5));
        if (!fps_in(f)) {{ return fps_black(); }}
        return mix(from_at(f), fps_black(), smoothstep(0.3, 0.5, progress));
    }}
    let q = fps_ease((1.0 - progress) * 2.0);
    let t = fps_uc(fps_rot(d, A * q) * (1.0 + q * 1.5));
    if (!fps_in(t)) {{ return fps_black(); }}
    return mix(fps_black(), to_at(t), smoothstep(0.5, 0.7, progress));
}}
""")
for axis, aname in [("h", "horizontal"), ("v", "vertical")]:
    comp = "x" if axis == "h" else "y"
    add(f"fps.t-flip-{axis}", f"Voltear {aname}", "Spin", "squeezeh" if axis == "h" else "squeezev",
        f"El cuadro se da vuelta como una carta sobre su eje {aname} y muestra la siguiente toma.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let c = cos(fps_ease(progress) * 3.14159265);
    let k = max(abs(c), 0.0001);
    var q = uv;
    q.{comp} = 0.5 + (uv.{comp} - 0.5) / k;
    if (!fps_in(q)) {{ return fps_black(); }}
    let shade = 0.55 + 0.45 * k;
    let col = select(to_at(q), from_at(q), c > 0.0);
    return vec4<f32>(col.rgb * shade, col.a);
}}
""")

# 9. Destellos de color: 12
FLASH = [("white", "Destello blanco", (1.0, 1.0, 1.0)), ("black", "Pasar por negro", (0.0, 0.0, 0.0)),
         ("red", "Destello rojo", (0.9, 0.02, 0.02)), ("blue", "Destello azul", (0.02, 0.1, 0.9)),
         ("gold", "Destello dorado", (1.0, 0.55, 0.08)), ("pink", "Destello rosa", (1.0, 0.2, 0.55)),
         ("cyan", "Destello cian", (0.05, 0.8, 0.9)), ("green", "Destello verde", (0.1, 0.85, 0.12)),
         ("purple", "Destello morado", (0.45, 0.05, 0.85)), ("orange", "Destello naranja", (1.0, 0.3, 0.02)),
         ("grey", "Pasar por gris", (0.18, 0.18, 0.18)), ("bright", "Flash fotográfico", (4.0, 4.0, 4.0))]
for key, name, col in FLASH:
    add(f"fps.t-flash-{key}", name, "Light", "fadewhite" if key != "black" else "fadeblack",
        "La toma anterior se llena de un color y la siguiente sale de él.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let C = vec4<f32>({col[0]}, {col[1]}, {col[2]}, 1.0);
    if (progress < 0.5) {{ return mix(from_at(uv), C, smoothstep(0.0, 0.5, progress)); }}
    return mix(C, to_at(uv), smoothstep(0.5, 1.0, progress));
}}
""")
add("fps.t-flash-double", "Doble destello", "Light", "fadewhite", "Dos flashes blancos rápidos con el corte en el segundo.", """
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {
    let f1 = exp(-pow((progress - 0.25) * 14.0, 2.0));
    let f2 = exp(-pow((progress - 0.55) * 10.0, 2.0));
    let c = select(from_at(uv), to_at(uv), progress >= 0.55);
    return vec4<f32>(c.rgb + vec3<f32>(f1 * 1.5 + f2 * 3.0), c.a);
}
""")

# 10. Deformaciones: 10
DIST = [
    ("ripple", "Ondas de agua", "let r = length(d); let off = select(d / r, vec2<f32>(0.0), r < 0.0001) * sin(r * 40.0 - progress * 30.0) * 0.03 * g;"),
    ("ripple-big", "Ondas grandes", "let r = length(d); let off = select(d / r, vec2<f32>(0.0), r < 0.0001) * sin(r * 14.0 - progress * 18.0) * 0.06 * g;"),
    ("swirl-cw", "Remolino ↻", "let r = length(d); let off = fps_rot(d, g * 4.0 * max(0.0, 1.0 - r / 0.9)) - d;"),
    ("swirl-ccw", "Remolino ↺", "let r = length(d); let off = fps_rot(d, -g * 4.0 * max(0.0, 1.0 - r / 0.9)) - d;"),
    ("wave-h", "Ola horizontal", "let off = vec2<f32>(sin(d.y * 18.0 + progress * 12.0) * 0.05 * g, 0.0);"),
    ("wave-v", "Ola vertical", "let off = vec2<f32>(0.0, sin(d.x * 18.0 + progress * 12.0) * 0.05 * g);"),
    ("liquid", "Líquido", "let off = (vec2<f32>(fps_fbm(d * 4.0 + vec2<f32>(progress * 2.0), 1.0), fps_fbm(d * 4.0 + vec2<f32>(3.1, progress * 2.0), 2.0)) - vec2<f32>(0.5)) * 0.25 * g;"),
    ("heat", "Calor", "let off = (vec2<f32>(fps_vnoise(d * 30.0 + vec2<f32>(0.0, progress * 25.0), 3.0), fps_vnoise(d * 30.0 + vec2<f32>(5.0, progress * 25.0), 4.0)) - vec2<f32>(0.5)) * 0.04 * g;"),
    ("bulge", "Burbuja", "let r = length(d); let off = d * (pow(min(r / 0.9, 1.0), 0.0 + 1.0 - 0.6 * g) - 1.0) * select(1.0, 0.0, r > 0.9);"),
    ("pinch", "Pellizco", "let r = length(d); let off = d * (pow(min(r / 0.9, 1.0), 0.6 * g) - 1.0) * select(1.0, 0.0, r > 0.9);"),
]
for key, name, code in DIST:
    add(f"fps.t-{key}", name, "Distort", "fade", f"{name}: el cuadro se deforma, cambia de toma y vuelve a su forma.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let g = sin(clamp(progress, 0.0, 1.0) * 3.14159265);
    let d = fps_c(uv);
    {code}
    let q = fps_fold(fps_uc(d + off));
    return mix(from_at(q), to_at(q), smoothstep(0.35, 0.65, progress));
}}
""")

# 11. Glitch: 8
GL = [
    ("slice-h", "Glitch de cortes", """
    let band = floor(uv.y * 24.0);
    let h = hash(vec2<f32>(band, floor(progress * 18.0)), 1.3);
    let q = vec2<f32>(fract(uv.x + (h - 0.5) * 0.35 * g), uv.y);
    let pick = step(hash(vec2<f32>(band, 7.0), 2.2), progress);
    return mix(from_at(q), to_at(q), pick);"""),
    ("slice-v", "Glitch de columnas", """
    let band = floor(uv.x * 30.0);
    let h = hash(vec2<f32>(band, floor(progress * 18.0)), 3.3);
    let q = vec2<f32>(uv.x, fract(uv.y + (h - 0.5) * 0.35 * g));
    let pick = step(hash(vec2<f32>(band, 9.0), 4.2), progress);
    return mix(from_at(q), to_at(q), pick);"""),
    ("rgb", "Glitch RGB", """
    let o = vec2<f32>(0.06 * g, 0.0);
    let k = smoothstep(0.45, 0.55, progress);
    let r = mix(from_at(fps_fold(uv + o)), to_at(fps_fold(uv + o)), k).r;
    let gg = mix(from_at(uv), to_at(uv), k);
    let b = mix(from_at(fps_fold(uv - o)), to_at(fps_fold(uv - o)), k).b;
    return vec4<f32>(r, gg.g, b, gg.a);"""),
    ("blocks", "Glitch de bloques", """
    let cell = floor(uv * vec2<f32>(16.0, 9.0));
    let h = hash(cell, floor(progress * 12.0));
    let q = fps_fold(uv + (vec2<f32>(hash(cell, 5.0), hash(cell, 6.0)) - vec2<f32>(0.5)) * 0.2 * g * step(0.6, h));
    return mix(from_at(q), to_at(q), step(hash(cell, 8.0), progress));"""),
    ("noise", "Interferencia", """
    let n = hash(floor(uv * frame.size / 2.0), floor(progress * 30.0));
    let c = mix(from_at(uv), to_at(uv), smoothstep(0.4, 0.6, progress));
    return vec4<f32>(mix(c.rgb, vec3<f32>(n), g * 0.85), c.a);"""),
    ("scan", "Barrido de TV", """
    let line = floor(uv.y * frame.size.y / 2.0);
    let j = (hash(vec2<f32>(line, floor(progress * 40.0)), 2.0) - 0.5) * 0.15 * g;
    let q = vec2<f32>(fract(uv.x + j), uv.y);
    let c = mix(from_at(q), to_at(q), smoothstep(0.45, 0.55, progress));
    return vec4<f32>(c.rgb * (0.75 + 0.25 * step(0.5, fract(uv.y * frame.size.y / 4.0))) , c.a);"""),
    ("mosh", "Datamosh", """
    let f = from_at(uv);
    let q = fps_fold(uv + (vec2<f32>(luma(f.rgb), luma(f.rgb) * 0.5) - vec2<f32>(0.25)) * 0.25 * g);
    return mix(from_at(q), to_at(q), smoothstep(0.3, 0.7, progress));"""),
    ("chroma-zoom", "Zoom cromático", """
    let k = smoothstep(0.45, 0.55, progress);
    let s = 1.0 + g * 0.6;
    let pr = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / (s * 1.04);
    let pg = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / s;
    let pb = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / (s * 0.96);
    let r = mix(from_at(pr), to_at(pr), k).r;
    let cg = mix(from_at(pg), to_at(pg), k);
    let b = mix(from_at(pb), to_at(pb), k).b;
    return vec4<f32>(r, cg.g, b, cg.a);"""),
]
for key, name, code in GL:
    add(f"fps.t-glitch-{key}", name, "Glitch", "pixelize", f"{name}: un corte con fallas digitales.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let g = sin(clamp(progress, 0.0, 1.0) * 3.14159265);
    {code.strip()}
}}
""")

# 12. Reloj: 10
CLOCK = [("ccw", "Reloj ↺", 0.0, -1.0, 1.0), ("3", "Reloj desde las 3", 0.25, 1.0, 1.0),
         ("6", "Reloj desde las 6", 0.5, 1.0, 1.0), ("9", "Reloj desde las 9", 0.75, 1.0, 1.0),
         ("double", "Reloj doble", 0.0, 1.0, 2.0), ("quad", "Reloj cuádruple", 0.0, 1.0, 4.0),
         ("octo", "Hélice", 0.0, 1.0, 8.0), ("double-ccw", "Reloj doble ↺", 0.0, -1.0, 2.0)]
for key, name, a0, sgn, k in CLOCK:
    add(f"fps.t-clock-{key}", name, "Wipe", "radial", "Una manecilla barre el cuadro en círculo y deja la siguiente toma detrás.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let p = clamp(progress, 0.0, 1.0);
    let d = (uv - vec2<f32>(0.5)) * frame.size;
    let a = fract(({sgn} * atan2(d.x, -d.y) / 6.28318531) - {a0} * {sgn} + 2.0);
    let t = fract(a * {k});
    let behind = (p - t) * 6.28318531 * length(d) / {k};
    var w = smoothstep(-0.75, 0.75, behind);
    w = select(w, 1.0, p >= 1.0);
    return mix(from_at(uv), to_at(uv), w);
}}
""")
for key, name, flip in [("fan-top", "Abanico desde arriba", 1.0), ("fan-bottom", "Abanico desde abajo", -1.0)]:
    add(f"fps.t-{key}", name, "Wipe", "radial", "La siguiente toma se abre como un abanico por los dos lados a la vez.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let d = (uv - vec2<f32>(0.5)) * frame.size;
    let t = abs(atan2(d.x, ({flip}) * d.y)) / 3.14159265;
    var w = 1.0 - smoothstep(progress * 1.02 - 0.02, progress * 1.02, t);
    w = select(w, 1.0, progress >= 1.0);
    return mix(from_at(uv), to_at(uv), w);
}}
""")

# 13. Espirales y rayos: 5
for key, name, sgn in [("spiral-cw", "Espiral ↻", 1.0), ("spiral-ccw", "Espiral ↺", -1.0)]:
    add(f"fps.t-{key}", name, "Wipe", "radial", "La siguiente toma aparece en una espiral desde el centro hacia afuera.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let d = fps_c(uv);
    let R = length(vec2<f32>(fps_aspect() * 0.5, 0.5));
    let a = fract({sgn} * atan2(d.x, -d.y) / 6.28318531 + 1.0);
    let N = 4.0;
    let ring = length(d) / R * N;
    let o = (floor(ring - a) + a + 1.0) / (N + 1.0);
    var w = 1.0 - smoothstep(progress - 0.01, progress, o);
    w = select(w, 1.0, progress >= 1.0);
    w = select(w, 0.0, progress <= 0.0);
    return mix(from_at(uv), to_at(uv), w);
}}
""")
for n in (6, 12):
    add(f"fps.t-rays-{n}", f"Rayos ×{n}", "Wipe", "radial", f"{n} rayos que giran desde el centro y descubren la siguiente toma.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let d = (uv - vec2<f32>(0.5)) * frame.size;
    let t = fract((atan2(d.x, -d.y) / 6.28318531 + 1.0) * {n}.0);
    var w = 1.0 - smoothstep(progress * 1.02 - 0.02, progress * 1.02, t);
    w = select(w, 1.0, progress >= 1.0);
    return mix(from_at(uv), to_at(uv), w);
}}
""")
add("fps.t-sunburst", "Estallido solar", "Wipe", "radial", "Rayos que nacen del centro y se abren hacia los bordes.", """
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {
    let d = fps_c(uv);
    let R = length(vec2<f32>(fps_aspect() * 0.5, 0.5));
    let t = fract((atan2(d.x, -d.y) / 6.28318531 + 1.0) * 10.0);
    let o = mix(abs(t - 0.5) * 2.0, length(d) / R, 0.6);
    var w = 1.0 - smoothstep(progress * 1.05 - 0.05, progress * 1.05, o);
    w = select(w, 1.0, progress >= 1.0);
    return mix(from_at(uv), to_at(uv), w);
}
""")

# 14. Puertas: 8
DOORS = [("v-open", "Puertas que se abren", "abs(uv.x - 0.5) * 2.0", "vertopen"),
         ("v-close", "Puertas que se cierran", "1.0 - abs(uv.x - 0.5) * 2.0", "vertclose"),
         ("h-open", "Telón que se abre", "abs(uv.y - 0.5) * 2.0", "horzopen"),
         ("h-close", "Telón que se cierra", "1.0 - abs(uv.y - 0.5) * 2.0", "horzclose"),
         ("d-open", "Diagonal que se abre", "abs((uv.x - 0.5) + (uv.y - 0.5))", "diagtl"),
         ("d2-open", "Diagonal inversa", "abs((uv.x - 0.5) - (uv.y - 0.5))", "diagtr"),
         ("rect-open", "Marco que se abre", "max(abs(uv.x - 0.5), abs(uv.y - 0.5)) * 2.0", "rectcrop"),
         ("rect-close", "Marco que se cierra", "1.0 - max(abs(uv.x - 0.5), abs(uv.y - 0.5)) * 2.0", "rectcrop")]
for key, name, expr, xf in DOORS:
    add(f"fps.t-doors-{key}", name, "Wipe", xf, f"{name}: la siguiente toma aparece entre dos bordes que se mueven.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let t = {expr};
    let e = fps_ease(progress) * 1.01;
    var w = 1.0 - smoothstep(e - 0.01, e, t);
    w = select(w, 1.0, progress >= 1.0);
    return mix(from_at(uv), to_at(uv), w);
}}
""")

# 15. Por luz: 4
for key, name, src, inv in [("dark", "Por sombras", "from_at(uv)", False), ("light", "Por luces", "from_at(uv)", True),
                            ("to-dark", "Desde lo oscuro", "to_at(uv)", False), ("to-light", "Desde lo claro", "to_at(uv)", True)]:
    add(f"fps.t-luma-{key}", name, "Dissolve", "fade", "El cambio de toma sigue el brillo de la imagen.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let l = clamp(sqrt(max(luma({src}.rgb), 0.0)), 0.0, 1.0);
    let o = {'1.0 - l' if inv else 'l'};
    let w = smoothstep(o, o + 0.1, progress * 1.1);
    return mix(from_at(uv), to_at(uv), w);
}}
""")

# 16. Franjas entrelazadas: 4
for axis, aname in [("h", "horizontales"), ("v", "verticales")]:
    for n in (6, 12):
        c, o = ("y", "x") if axis == "h" else ("x", "y")
        add(f"fps.t-stripes-{axis}{n}", f"Franjas {aname} ×{n}", "Slide", "hlslice" if axis == "h" else "vuslice",
            f"{n} franjas que entran desde lados opuestos, una y una.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let i = floor(uv.{c} * {n}.0);
    let side = select(-1.0, 1.0, (i - 2.0 * floor(i * 0.5)) < 0.5);
    let e = fps_ease(progress);
    var t = uv;
    t.{o} = uv.{o} + side * (1.0 - e) * 1.0001;
    if (fps_in(t) && progress > 0.0) {{ return to_at(t); }}
    return from_at(uv);
}}
""")

# 17. Viento: 4
WIND = {"right": "hrwind", "left": "hlwind", "down": "vdwind", "up": "vuwind"}
for dn, arrow, dv, key in DIRS4:
    horiz = abs(dv[0]) > 0
    along = ("uv.x" if dv[0] > 0 else "1.0 - uv.x") if horiz else ("uv.y" if dv[1] > 0 else "1.0 - uv.y")
    row = "floor(uv.y * frame.size.y)" if horiz else "floor(uv.x * frame.size.x)"
    add(f"fps.t-wind-{key}", f"Viento {arrow}", "Wipe", WIND[key], f"La toma anterior se deshace en hilos que el viento arrastra hacia {dn}.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let o = hash(vec2<f32>({row}, 1.0), 6.6) * 0.5 + ({along}) * 0.5;
    let w = smoothstep(o, o + 0.05, progress * 1.55);
    return mix(from_at(uv), to_at(uv), w);
}}
""")

# 18. Aplastar y cubo: 4 + 4 + 2 puertas
SQ = [("right", "→", "x", False), ("left", "←", "x", True), ("down", "↓", "y", False), ("up", "↑", "y", True)]
for key, arrow, c, rev in SQ:
    for cube in (False, True):
        name = ("Cubo " if cube else "Aplastar ") + arrow
        shade_f = "* (1.0 - 0.6 * e)" if cube else ""
        shade_t = "* (0.4 + 0.6 * e)" if cube else ""
        x = f"(1.0 - uv.{c})" if rev else f"uv.{c}"
        add(f"fps.t-{'cube' if cube else 'squeeze'}-{key}", name, "Slide", "squeezeh" if c == "x" else "squeezev",
            ("La toma anterior gira como la cara de un cubo y la siguiente entra." if cube else
             "La toma anterior se aplasta contra un borde mientras la siguiente se estira desde el otro."), f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let e = fps_ease(progress);
    let x = {x};
    var q = uv;
    if (x < e) {{
        let k = x / max(e, 0.0001);
        q.{c} = {'1.0 - k' if rev else 'k'};
        let col = to_at(q);
        return vec4<f32>(col.rgb {shade_t}, col.a);
    }}
    let k = (x - e) / max(1.0 - e, 0.0001);
    q.{c} = {'1.0 - k' if rev else 'k'};
    let col = from_at(q);
    return vec4<f32>(col.rgb {shade_f}, col.a);
}}
""")
for axis, name in [("h", "Puertas corredizas"), ("v", "Compuertas")]:
    c = "x" if axis == "h" else "y"
    add(f"fps.t-sliding-{axis}", name, "Slide", "vertopen" if axis == "h" else "horzopen",
        "La toma anterior se parte por la mitad y cada mitad se va hacia su lado, con la siguiente acercándose detrás.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let e = fps_ease(progress);
    let side = select(-1.0, 1.0, uv.{c} >= 0.5);
    var f = uv;
    f.{c} = uv.{c} - side * e * 0.5;
    let inside = select((f.{c} < 0.5), (f.{c} >= 0.5), side > 0.0);
    if (inside && progress < 1.0) {{ return from_at(f); }}
    let t = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / (0.85 + 0.15 * e);
    return to_at(t);
}}
""")

# 19. Mosaico y desenfoque: 5
for peak in (16, 48, 96):
    add(f"fps.t-mosaic-{peak}", f"Mosaico {peak}px", "Dissolve", "pixelize", f"La imagen se pixela hasta bloques de {peak} píxeles, cambia de toma y se vuelve a enfocar.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let px = max(1.0, {peak}.0 * sin(clamp(progress, 0.0, 1.0) * 3.14159265));
    let q = (floor(uv * frame.size / px) + vec2<f32>(0.5)) * px / frame.size;
    return mix(from_at(q), to_at(q), smoothstep(0.4, 0.6, progress));
}}
""")
for r, rn in [(0.02, "suave"), (0.06, "fuerte")]:
    add(f"fps.t-blur-{rn}", f"Desenfocar {rn}", "Dissolve", "hblur", "La imagen se desenfoca, cambia de toma y se vuelve a enfocar.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let r = {r} * sin(clamp(progress, 0.0, 1.0) * 3.14159265);
    let k = smoothstep(0.35, 0.65, progress);
    var acc = vec4<f32>(0.0);
    for (var i = 0; i < 4; i = i + 1) {{
        for (var j = 0; j < 4; j = j + 1) {{
            let o = (vec2<f32>(f32(i), f32(j)) / 3.0 - vec2<f32>(0.5)) * 2.0 * r * vec2<f32>(1.0, fps_aspect());
            let q = fps_fold(uv + o);
            acc = acc + mix(from_at(q), to_at(q), k);
        }}
    }}
    return acc / 16.0;
}}
""")

# 20. Caleidoscopio y espejo: 4
for n in (6, 10):
    add(f"fps.t-kaleido-{n}", f"Caleidoscopio ×{n}", "Distort", "fade", "La imagen se vuelve un caleidoscopio que gira, y de él sale la siguiente toma.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let g = sin(clamp(progress, 0.0, 1.0) * 3.14159265);
    let d = fps_c(uv);
    let seg = 6.28318531 / {n}.0;
    var a = atan2(d.y, d.x) + progress * 3.0;
    a = abs(a - seg * floor(a / seg + 0.5));
    let k = vec2<f32>(cos(a), sin(a)) * length(d);
    let q = fps_fold(fps_uc(mix(d, k, g)));
    return mix(from_at(q), to_at(q), smoothstep(0.4, 0.6, progress));
}}
""")
for axis, name in [("h", "Espejo horizontal"), ("v", "Espejo vertical")]:
    c = "x" if axis == "h" else "y"
    add(f"fps.t-mirror-{axis}", name, "Distort", "fade", "La imagen se dobla en espejo por la mitad y se despliega en la siguiente toma.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let g = sin(clamp(progress, 0.0, 1.0) * 3.14159265);
    var q = uv;
    q.{c} = mix(uv.{c}, 0.5 - abs(uv.{c} - 0.5), g);
    return mix(from_at(q), to_at(q), smoothstep(0.4, 0.6, progress));
}}
""")

# 21. Pantalla dividida: 4
for k in (2, 3, 4, 6):
    add(f"fps.t-split-{k}", f"Barras ×{k}", "Slide", "vuslice", f"La toma anterior se parte en {k} barras que salen hacia arriba y abajo, una y una.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let i = floor(uv.x * {k}.0);
    let side = select(-1.0, 1.0, (i - 2.0 * floor(i * 0.5)) < 0.5);
    let delay = i / {k}.0 * 0.3;
    let e = fps_ease(clamp((progress - delay) / 0.7, 0.0, 1.0));
    let f = vec2<f32>(uv.x, uv.y - side * e);
    if (fps_in(f) && progress < 1.0) {{ return from_at(f); }}
    return to_at(uv);
}}
""")

# 22. Barrido de luz: 4
for dn, arrow, dv, key in DIRS4:
    add(f"fps.t-lightsweep-{key}", f"Barrido de luz {arrow}", "Light", XW[key], f"Una franja de luz cruza hacia {dn} y deja la siguiente toma detrás.", f"""
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {{
    let dir = {v2(dv)};
    let e = 0.5 * (abs(dir.x) * fps_aspect() + abs(dir.y));
    let t = (dot(fps_c(uv), dir) + e) / (2.0 * e);
    let edge = progress * 1.3 - 0.15;
    let w = 1.0 - smoothstep(edge - 0.02, edge, t);
    let glow = exp(-pow((t - edge) * 25.0, 2.0)) * sin(clamp(progress, 0.0, 1.0) * 3.14159265);
    let c = mix(from_at(uv), to_at(uv), w);
    return vec4<f32>(c.rgb + vec3<f32>(1.0, 0.95, 0.85) * glow * 1.5, c.a);
}}
""")

# 23. Fundidos extra: 4
add("fps.t-fade-slow", "Fundido lento", "Dissolve", "fadeslow", "Un fundido que se toma su tiempo al principio y al final.", """
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {
    let e = fps_ease(fps_ease(progress));
    return mix(from_at(uv), to_at(uv), e);
}
""")
add("fps.t-fade-gray", "Fundido en gris", "Dissolve", "fadegrays", "La toma anterior pierde el color, se funde con la siguiente y el color vuelve.", """
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {
    let g = sin(clamp(progress, 0.0, 1.0) * 3.14159265);
    let c = mix(from_at(uv), to_at(uv), fps_ease(progress));
    return vec4<f32>(mix(c.rgb, vec3<f32>(luma(c.rgb)), g), c.a);
}
""")
add("fps.t-fade-add", "Fundido aditivo", "Light", "fade", "Las dos tomas se suman a la luz en el medio, como en una exposición doble.", """
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {
    let a = from_at(uv); let b = to_at(uv);
    let p = clamp(progress, 0.0, 1.0);
    return vec4<f32>(a.rgb * min(1.0, 2.0 - 2.0 * p) + b.rgb * min(1.0, 2.0 * p), mix(a.a, b.a, p));
}
""")
add("fps.t-fade-ghost", "Fantasma", "Dissolve", "fade", "La siguiente toma aparece como un doble desplazado que se alinea al llegar.", """
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {
    let e = fps_ease(progress);
    let t = fps_fold(uv + vec2<f32>(0.08 * (1.0 - e), 0.0));
    return mix(from_at(uv), to_at(t), e);
}
""")
