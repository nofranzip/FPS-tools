# Generador de efectos y filtros de FPSedit: paquetes fps.f-* (filtros) y fps.e-* (efectos).
E = []  # dict(id, name, kind, category, desc, params, wgsl, space, intensity)

HELP = """
fn fps_aspect() -> f32 { return frame.size.x / frame.size.y; }
fn fps_c(uv: vec2<f32>) -> vec2<f32> { return (uv - vec2<f32>(0.5)) * vec2<f32>(fps_aspect(), 1.0); }
fn fps_uc(d: vec2<f32>) -> vec2<f32> { return d / vec2<f32>(fps_aspect(), 1.0) + vec2<f32>(0.5); }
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
fn fps_l(c: vec3<f32>) -> f32 { return clamp(luma(c), 0.0, 1.0); }
"""

def P(key, label, mn, mx, df, step=1, unit="%"):
    return dict(key=key, label=label, min=mn, max=mx, default=df, step=step, unit=unit)

def add(id_, name, kind, cat, desc, wgsl, params=(), space="display", intensity=None):
    params = list(params)
    struct = ""
    if params:
        struct = "struct Params { " + ", ".join(f"{p['key']}: f32" for p in params) + " }\n"
    E.append(dict(id=id_, name=name, kind=kind, category=cat, desc=desc, params=params,
                  wgsl=struct + HELP + wgsl, space=space,
                  intensity=intensity if intensity is not None else (params[0]["key"] if params and kind == "effect" else None)))

def c3(c):
    return f"vec3<f32>({c[0]:.3f}, {c[1]:.3f}, {c[2]:.3f})"

def hexc(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))

# ── Filtros: duotonos (20)
DUO = [("Azul y rosa", "1b1464", "ff6fb5"), ("Morado y amarillo", "2d0a4e", "ffd23f"), ("Verde y crema", "0b3d2e", "f4ecd0"),
       ("Rojo y negro", "120202", "ff2a2a"), ("Cian y magenta", "0a2a6a", "ff3df2"), ("Naranja y azul", "0a1f44", "ffa62b"),
       ("Menta", "103b3a", "aef5d8"), ("Lavanda", "2b1e4f", "e3d1ff"), ("Café con leche", "2b1a10", "f0d9b5"),
       ("Neón verde", "001a0a", "39ff14"), ("Atardecer", "3a0838", "ff9e3d"), ("Océano", "011627", "41ead4"),
       ("Fresa", "4a0418", "ffc2d1"), ("Lima y azul", "0b1a4a", "c6ff3d"), ("Oro viejo", "1c1404", "e8c170"),
       ("Hielo", "0d1b2a", "e0fbfc"), ("Sangre", "0a0000", "b3001b"), ("Pop", "ff006e", "ffbe0b"),
       ("Bosque", "0f2a12", "b7e4a0"), ("Uva", "1a0526", "c77dff")]
for i, (nm, a, b) in enumerate(DUO):
    add(f"fps.f-duo-{i + 1:02d}", f"Duotono {nm}", "filter", "Color",
        f"La imagen en dos colores: #{a} en las sombras y #{b} en las luces.", f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    let c = sample(uv);
    let l = smoothstep(0.0, 1.0, fps_l(c.rgb));
    return vec4<f32>(mix({c3(hexc(a))}, {c3(hexc(b))}, l), c.a);
}}
""")

# ── Filtros: mapas de degradado de tres tonos (15)
TRI = [("Fuego", "100000", "d62828", "fcbf49"), ("Aurora", "03071e", "2ec4b6", "e0ff4f"), ("Vapor", "240046", "ff4d6d", "ffd6ff"),
       ("Térmico suave", "000033", "c1121f", "fdf0d5"), ("Selva", "081c15", "52b788", "d8f3dc"), ("Cobre", "1a0f0a", "b5651d", "ffe8c2"),
       ("Galaxia", "050014", "7209b7", "4cc9f0"), ("Retro sunset", "2b0f54", "ff2e63", "ffd460"), ("Glaciar", "02111b", "3f88c5", "f2f7f2"),
       ("Toxic", "0b090a", "70e000", "f4ff7a"), ("Rosa chicle", "3d0a2a", "ff5ca8", "fff0f6"), ("Arena", "2e1f0f", "c69c6d", "fff4e0"),
       ("Noche azul", "000814", "003566", "ffd60a"), ("Lava", "0d0000", "ff3c00", "ffe066"), ("Pastel", "6d597a", "e56b6f", "eaac8b")]
for i, (nm, a, b, c) in enumerate(TRI):
    add(f"fps.f-map-{i + 1:02d}", f"Degradado {nm}", "filter", "Color",
        f"Las sombras, los medios y las luces llevados a tres colores: #{a}, #{b} y #{c}.", f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    let c = sample(uv);
    let l = fps_l(c.rgb);
    let lo = mix({c3(hexc(a))}, {c3(hexc(b))}, smoothstep(0.0, 0.5, l));
    return vec4<f32>(mix(lo, {c3(hexc(c))}, smoothstep(0.5, 1.0, l)), c.a);
}}
""")

# ── Filtros: looks de color (40)
# (nombre, sombras, luces, cant, sat, contraste, levantar negros, giro de tono, multiplicador)
LOOKS = [
    ("Verano dorado", (0.04, 0.0, -0.06), (0.1, 0.05, -0.08), 1.0, 1.15, 1.08, 0.0, 0, (1.04, 1.0, 0.94), "Cinematic"),
    ("Invierno ártico", (-0.04, 0.02, 0.1), (-0.03, 0.03, 0.08), 1.0, 0.85, 1.05, 0.02, 0, (0.95, 1.0, 1.06), "Cinematic"),
    ("Bóveda", (0.02, 0.0, 0.06), (0.06, 0.04, 0.0), 1.0, 0.8, 1.2, 0.04, 0, (1, 1, 1), "Cinematic"),
    ("Blockbuster", (-0.04, 0.04, 0.1), (0.12, 0.05, -0.08), 1.2, 1.1, 1.18, 0.0, 0, (1, 1, 1), "Cinematic"),
    ("Thriller", (0.0, 0.06, 0.04), (0.02, 0.06, -0.02), 1.0, 0.75, 1.15, 0.02, 0, (0.96, 1.02, 0.98), "Cinematic"),
    ("Western", (0.06, 0.02, -0.04), (0.12, 0.06, -0.1), 1.0, 0.8, 1.15, 0.03, 0, (1.05, 0.98, 0.86), "Cinematic"),
    ("Matrix", (0.0, 0.08, 0.0), (0.0, 0.1, -0.02), 1.2, 0.7, 1.2, 0.0, 0, (0.9, 1.05, 0.9), "Cinematic"),
    ("Dune", (0.06, 0.02, -0.04), (0.14, 0.06, -0.12), 1.0, 0.9, 1.1, 0.02, 0, (1.06, 0.98, 0.84), "Cinematic"),
    ("Neo noir", (0.0, 0.0, 0.1), (0.1, -0.02, 0.08), 1.2, 1.1, 1.25, 0.0, 0, (1, 0.95, 1.05), "Cinematic"),
    ("Documental", (0.0, 0.0, 0.0), (0.03, 0.02, 0.0), 1.0, 0.9, 1.05, 0.03, 0, (1, 1, 1), "Cinematic"),
    ("Polaroid", (0.02, 0.0, 0.06), (0.08, 0.06, -0.04), 1.0, 0.85, 0.95, 0.08, 0, (1.03, 1.0, 0.95), "Film"),
    ("Kodachrome", (0.0, 0.02, 0.04), (0.08, 0.02, -0.06), 1.0, 1.25, 1.12, 0.0, 0, (1.04, 1.0, 0.95), "Film"),
    ("Fuji verde", (-0.02, 0.06, 0.02), (0.02, 0.04, -0.02), 1.0, 1.05, 1.08, 0.02, 0, (0.98, 1.03, 0.98), "Film"),
    ("Cine viejo", (0.06, 0.03, 0.0), (0.1, 0.06, -0.02), 1.0, 0.55, 0.95, 0.07, 0, (1.04, 1.0, 0.9), "Film"),
    ("Expirado", (0.0, 0.08, 0.06), (0.1, 0.02, 0.08), 1.0, 0.9, 0.9, 0.1, 8, (1, 1, 1), "Film"),
    ("Cruzado", (0.0, 0.06, 0.12), (0.12, 0.1, -0.1), 1.3, 1.3, 1.2, 0.0, 0, (1, 1, 1), "Film"),
    ("Vlog limpio", (0.0, 0.0, 0.02), (0.04, 0.02, 0.0), 0.6, 1.1, 1.06, 0.0, 0, (1.02, 1.01, 1.0), "Everyday"),
    ("Piel cálida", (0.03, 0.01, 0.0), (0.06, 0.03, -0.02), 0.8, 1.05, 1.03, 0.01, 0, (1.03, 1.0, 0.97), "Portrait"),
    ("Porcelana", (0.0, 0.0, 0.03), (0.03, 0.03, 0.03), 0.8, 0.85, 0.95, 0.04, 0, (1.03, 1.03, 1.04), "Portrait"),
    ("Durazno", (0.04, 0.0, 0.02), (0.1, 0.04, 0.0), 1.0, 1.0, 1.0, 0.03, 0, (1.05, 1.0, 0.97), "Portrait"),
    ("Comida rica", (0.02, 0.0, -0.02), (0.06, 0.03, -0.04), 0.8, 1.25, 1.1, 0.0, 0, (1.05, 1.0, 0.94), "Food"),
    ("Café", (0.05, 0.02, -0.02), (0.08, 0.04, -0.04), 1.0, 0.8, 1.1, 0.02, 0, (1.05, 0.98, 0.9), "Food"),
    ("Playa", (0.0, 0.04, 0.08), (0.08, 0.06, 0.0), 1.0, 1.2, 1.05, 0.0, -4, (1.02, 1.02, 1.0), "Scenery"),
    ("Montaña", (-0.02, 0.02, 0.08), (0.04, 0.04, 0.02), 1.0, 1.1, 1.12, 0.0, 0, (0.98, 1.0, 1.04), "Scenery"),
    ("Bosque húmedo", (-0.02, 0.06, 0.02), (0.02, 0.06, -0.02), 1.0, 1.0, 1.1, 0.02, 6, (0.97, 1.04, 0.97), "Scenery"),
    ("Desierto de Atacama", (0.06, 0.02, -0.02), (0.14, 0.06, -0.1), 1.0, 1.1, 1.12, 0.0, 0, (1.07, 0.99, 0.86), "Scenery"),
    ("Ciudad nocturna", (0.0, 0.02, 0.12), (0.12, 0.04, -0.06), 1.2, 1.15, 1.15, 0.0, 0, (1, 1, 1.04), "Space"),
    ("Neón Tokio", (0.06, -0.02, 0.14), (-0.04, 0.1, 0.12), 1.3, 1.3, 1.15, 0.0, 0, (1, 1, 1), "Space"),
    ("Miami", (0.08, 0.0, 0.1), (-0.02, 0.1, 0.08), 1.2, 1.25, 1.05, 0.02, 0, (1, 1, 1), "Vibe"),
    ("Sueño", (0.04, 0.0, 0.08), (0.06, 0.04, 0.06), 1.0, 0.8, 0.85, 0.1, 0, (1.04, 1.02, 1.06), "Vibe"),
    ("Melancolía", (-0.02, 0.0, 0.06), (0.0, 0.0, 0.04), 1.0, 0.6, 1.0, 0.05, 0, (0.96, 0.98, 1.02), "Vibe"),
    ("Gamer RGB", (0.08, -0.02, 0.14), (0.0, 0.12, 0.06), 1.3, 1.4, 1.2, 0.0, 0, (1, 1, 1), "Vibe"),
    ("Minecraft", (0.0, 0.04, 0.02), (0.06, 0.06, -0.02), 1.0, 1.3, 1.1, 0.0, 0, (1, 1.03, 0.97), "Vibe"),
    ("Terror", (0.0, 0.04, 0.02), (-0.02, 0.04, 0.02), 1.0, 0.45, 1.3, 0.0, 0, (0.9, 0.98, 0.95), "Cinematic"),
    ("Apocalipsis", (0.08, 0.04, -0.02), (0.14, 0.04, -0.12), 1.2, 0.7, 1.3, 0.0, 0, (1.05, 0.95, 0.8), "Cinematic"),
    ("Pastel suave", (0.04, 0.02, 0.06), (0.06, 0.06, 0.06), 1.0, 0.75, 0.85, 0.12, 0, (1.04, 1.03, 1.05), "Tone"),
    ("Alto contraste color", (0.0, 0.0, 0.0), (0.0, 0.0, 0.0), 0.0, 1.35, 1.4, 0.0, 0, (1, 1, 1), "Tone"),
    ("Mate", (0.0, 0.0, 0.0), (0.02, 0.02, 0.02), 1.0, 0.9, 0.9, 0.12, 0, (0.98, 0.98, 0.98), "Tone"),
    ("Invertir tono", (0.0, 0.0, 0.0), (0.0, 0.0, 0.0), 0.0, 1.0, 1.0, 0.0, 180, (1, 1, 1), "Color"),
    ("Mundo marciano", (0.08, 0.0, -0.04), (0.1, 0.0, -0.08), 1.0, 1.1, 1.1, 0.0, -25, (1.1, 0.9, 0.85), "Color"),
]
for i, (nm, sh, hi, amt, sat, con, lift, hue, mul, cat) in enumerate(LOOKS):
    add(f"fps.f-look-{i + 1:02d}", nm, "filter", cat, f"Look de color «{nm}».", f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    let c = sample(uv);
    var t = split_tone(c.rgb, {c3(sh)}, {c3(hi)}, {amt:.3f});
    t = hue_rotate(t, {float(hue):.1f});
    t = contrast(saturation(t * {c3(mul)}, {sat:.3f}), {con:.3f});
    t = fade(t, {lift:.3f});
    return vec4<f32>(t, c.a);
}}
""")

# ── Efectos con parámetros
A = P("amount", "Cantidad", 0, 100, 50)
SPEED = P("speed", "Velocidad", 0, 100, 50)

def eff(id_, name, cat, desc, body, params=(A,), space="display"):
    add(f"fps.e-{id_}", name, "effect", cat, desc, body, params, space)

# Glitch (8)
eff("rgb-split", "Separación RGB", "Glitch", "Los canales rojo y azul se separan hacia los lados.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let o = vec2<f32>(params.amount * 0.0004, 0.0);
    let c = sample(uv);
    return vec4<f32>(sample(fps_fold(uv + o)).r, c.g, sample(fps_fold(uv - o)).b, c.a);
}
""")
eff("rgb-radial", "Aberración radial", "Glitch", "Los colores se separan más cuanto más lejos del centro.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let d = uv - vec2<f32>(0.5);
    let k = params.amount * 0.0008;
    let c = sample(uv);
    return vec4<f32>(sample(fps_fold(uv + d * k)).r, c.g, sample(fps_fold(uv - d * k)).b, c.a);
}
""")
eff("block-glitch", "Glitch de bloques", "Glitch", "Bloques del cuadro que saltan de lugar al azar, cambiando varias veces por segundo.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let tick = floor(frame.time * (4.0 + params.speed * 0.2));
    let cell = floor(uv * vec2<f32>(12.0, 8.0));
    let on = step(1.0 - params.amount * 0.006, hash(cell, tick));
    let off = (vec2<f32>(hash(cell, tick + 1.0), hash(cell, tick + 2.0)) - vec2<f32>(0.5)) * 0.15 * on;
    let q = fps_fold(uv + off);
    let c = sample(q);
    return vec4<f32>(sample(fps_fold(q + vec2<f32>(0.01 * on, 0.0))).r, c.g, c.b, sample(uv).a);
}
""", (A, SPEED))
eff("scan-jitter", "Líneas temblorosas", "Glitch", "Cada línea del cuadro tiembla de lado, como una señal mal sintonizada.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let line = floor(uv.y * frame.size.y / 2.0);
    let j = (hash(vec2<f32>(line, floor(frame.time * 30.0)), 1.0) - 0.5) * params.amount * 0.0006;
    let c = sample(vec2<f32>(fract(uv.x + j), uv.y));
    return vec4<f32>(c.rgb, sample(uv).a);
}
""")
eff("digital-noise", "Ruido digital", "Glitch", "Bloques de ruido de colores encima de la imagen.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let c = sample(uv);
    let cell = floor(uv * frame.size / 4.0);
    let t = floor(frame.time * 24.0);
    let n = vec3<f32>(hash(cell, t), hash(cell, t + 3.0), hash(cell, t + 5.0));
    return vec4<f32>(mix(c.rgb, n, params.amount * 0.006), c.a);
}
""")
eff("slice-shift", "Cortes desplazados", "Glitch", "Franjas horizontales del cuadro corridas a los lados.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let band = floor(uv.y * 18.0);
    let t = floor(frame.time * 6.0);
    let h = hash(vec2<f32>(band, t), 2.0);
    let off = select(0.0, (hash(vec2<f32>(band, t), 3.0) - 0.5) * 0.3, h > 0.7) * params.amount * 0.01;
    let c = sample(vec2<f32>(fract(uv.x + off), uv.y));
    return vec4<f32>(c.rgb, sample(uv).a);
}
""")
eff("chroma-wave", "Onda cromática", "Glitch", "Una onda que recorre el cuadro y separa los colores a su paso.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let w = sin(uv.y * 20.0 + frame.time * 4.0) * params.amount * 0.0003;
    let c = sample(uv);
    return vec4<f32>(sample(fps_fold(uv + vec2<f32>(w, 0.0))).r, c.g, sample(fps_fold(uv - vec2<f32>(w, 0.0))).b, c.a);
}
""")
eff("pixel-sort", "Píxeles arrastrados", "Glitch", "Las zonas claras se arrastran hacia abajo como en un glitch de píxeles ordenados.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    var best = sample(uv);
    let reach = params.amount * 0.003;
    for (var i = 1; i < 12; i = i + 1) {
        let s = sample(fps_fold(uv - vec2<f32>(0.0, reach * f32(i) / 11.0)));
        if (luma(s.rgb) > luma(best.rgb) && luma(s.rgb) > 0.6) { best = s; }
    }
    return vec4<f32>(best.rgb, sample(uv).a);
}
""")

# Distorsión (21)
DIS = [
    ("wave-h", "Ondulación horizontal", "Las filas del cuadro ondulan de lado a lado.",
     "let q = vec2<f32>(uv.x + sin(uv.y * 12.0 + frame.time * 3.0) * params.amount * 0.0006, uv.y);"),
    ("wave-v", "Ondulación vertical", "Las columnas del cuadro ondulan hacia arriba y abajo.",
     "let q = vec2<f32>(uv.x, uv.y + sin(uv.x * 12.0 + frame.time * 3.0) * params.amount * 0.0006);"),
    ("ripple", "Ondas", "Ondas circulares que salen del centro como en el agua.",
     "let d = fps_c(uv); let r = length(d); let q = fps_uc(d + select(d / r, vec2<f32>(0.0), r < 0.0001) * sin(r * 40.0 - frame.time * 6.0) * params.amount * 0.0003);"),
    ("swirl", "Remolino", "El centro del cuadro gira en un remolino.",
     "let d = fps_c(uv); let r = length(d); let q = fps_uc(fps_rot(d, params.amount * 0.05 * max(0.0, 1.0 - r / 0.7) * max(0.0, 1.0 - r / 0.7)));"),
    ("bulge", "Ojo de pez central", "El centro se infla hacia el espectador.",
     "let d = fps_c(uv); let r = length(d); let k = 1.0 - params.amount * 0.006 * max(0.0, 1.0 - r / 0.6); let q = fps_uc(d * k);"),
    ("pinch", "Pellizcar", "El centro se encoge hacia adentro.",
     "let d = fps_c(uv); let r = length(d); let k = 1.0 + params.amount * 0.01 * max(0.0, 1.0 - r / 0.6); let q = fps_uc(d * k);"),
    ("heat", "Calor del asfalto", "La imagen tiembla como el aire sobre el pavimento caliente.",
     "let q = uv + (vec2<f32>(fps_vnoise(uv * 40.0 + vec2<f32>(0.0, frame.time * 6.0), 1.0), fps_vnoise(uv * 40.0 + vec2<f32>(9.0, frame.time * 6.0), 2.0)) - vec2<f32>(0.5)) * params.amount * 0.0002;"),
    ("jelly", "Gelatina", "El cuadro se bambolea como una gelatina.",
     "let d = uv - vec2<f32>(0.5); let s = sin(frame.time * 6.0) * params.amount * 0.0015; let q = vec2<f32>(0.5) + d * vec2<f32>(1.0 + s, 1.0 - s) + vec2<f32>(sin(uv.y * 6.0 + frame.time * 5.0), 0.0) * s * 0.3;"),
    ("polar", "Planeta pequeño", "La imagen enrollada en círculo, como un mundo diminuto.",
     "let d = fps_c(uv); let a = atan2(d.x, d.y) / 6.28318531 + 0.5; let pol = vec2<f32>(a, 1.0 - clamp(length(d) * 2.0, 0.0, 1.0)); let q = mix(uv, pol, params.amount * 0.01);"),
    ("glass", "Vidrio esmerilado", "La imagen vista a través de un vidrio rugoso.",
     "let q = uv + (vec2<f32>(hash(floor(uv * frame.size), 1.0), hash(floor(uv * frame.size), 2.0)) - vec2<f32>(0.5)) * params.amount * 0.0003;"),
    ("tiles-glass", "Vidrio de cuadros", "La imagen vista a través de un vidrio de baldosas.",
     "let cell = 20.0 + (100.0 - params.amount) * 0.6; let f = fract(uv * frame.size / cell) - vec2<f32>(0.5); let q = uv + f * cell / frame.size * 0.3;"),
    ("shear", "Inclinar", "El cuadro inclinado de lado, como en itálica.",
     "let q = vec2<f32>(uv.x + (uv.y - 0.5) * (params.amount - 50.0) * 0.008, uv.y);"),
]
for key, nm, desc, code in DIS:
    eff(key, nm, "Distort", desc, f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    {code}
    let c = sample(fps_fold(q));
    return vec4<f32>(c.rgb, sample(uv).a);
}}
""")
for n in (4, 6, 8, 12):
    eff(f"kaleido-{n}", f"Caleidoscopio ×{n}", "Distort", f"La imagen repetida en {n} gajos de espejo alrededor del centro.", f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    let d = fps_c(uv);
    let seg = 6.28318531 / {n}.0;
    var a = atan2(d.y, d.x) + frame.time * params.speed * 0.01;
    a = abs(a - seg * floor(a / seg + 0.5));
    let q = fps_uc(vec2<f32>(cos(a), sin(a)) * length(d) * (0.5 + params.zoom * 0.01));
    let c = sample(fps_fold(q));
    return vec4<f32>(c.rgb, sample(uv).a);
}}
""", (P("zoom", "Zoom", 10, 200, 100), P("speed", "Giro", 0, 100, 0)))
MIR = [("left", "Espejo izquierda", "vec2<f32>(min(uv.x, 1.0 - uv.x), uv.y)"),
       ("right", "Espejo derecha", "vec2<f32>(max(uv.x, 1.0 - uv.x), uv.y)"),
       ("top", "Espejo arriba", "vec2<f32>(uv.x, min(uv.y, 1.0 - uv.y))"),
       ("bottom", "Espejo abajo", "vec2<f32>(uv.x, max(uv.y, 1.0 - uv.y))"),
       ("quad", "Espejo cuádruple", "min(uv, vec2<f32>(1.0) - uv)")]
for key, nm, q in MIR:
    add(f"fps.f-mirror-{key}", nm, "filter", "Distort", f"{nm}: una mitad del cuadro reflejada sobre la otra.", f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    let c = sample({q});
    return vec4<f32>(c.rgb, sample(uv).a);
}}
""")
for n in (2, 3, 4):
    add(f"fps.f-tile-{n}", f"Mosaico {n}×{n}", "filter", "Distort", f"La imagen repetida en una cuadrícula de {n} por {n}.", f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    let c = sample(fract(uv * {n}.0));
    return vec4<f32>(c.rgb, sample(uv).a);
}}
""")

# Desenfoques (5)
BL = [
    ("zoom-blur", "Desenfoque de zoom", "Un desenfoque que sale del centro, como un zoom rápido.",
     "let q = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) * (1.0 - params.amount * 0.002 * t);"),
    ("spin-blur", "Desenfoque giratorio", "Un desenfoque en círculos alrededor del centro.",
     "let q = fps_uc(fps_rot(fps_c(uv), params.amount * 0.0015 * (t - 0.5)));"),
    ("dir-blur", "Desenfoque direccional", "Un barrido de movimiento de lado a lado.",
     "let q = uv + vec2<f32>(params.amount * 0.0006 * (t - 0.5), 0.0);"),
    ("vblur", "Desenfoque vertical", "Un barrido de movimiento de arriba a abajo.",
     "let q = uv + vec2<f32>(0.0, params.amount * 0.0006 * (t - 0.5));"),
    ("tilt-shift", "Miniatura (tilt-shift)", "Arriba y abajo desenfocados para que la escena parezca una maqueta.",
     "let m = smoothstep(0.1, 0.45, abs(uv.y - 0.5)); let q = uv + (vec2<f32>(cos(t * 37.7), sin(t * 37.7)) * t) * params.amount * 0.00012 * m;"),
]
for key, nm, desc, code in BL:
    eff(key, nm, "Blur", desc, f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    var acc = vec3<f32>(0.0);
    for (var i = 0; i < 16; i = i + 1) {{
        let t = f32(i) / 15.0;
        {code}
        acc = acc + sample(fps_fold(q)).rgb;
    }}
    return vec4<f32>(acc / 16.0, sample(uv).a);
}}
""", space="linear")

# Estilizar (20)
EDGE = """
fn sobel(uv: vec2<f32>) -> f32 {
    let t = texel();
    let a = fps_l(sample(uv + vec2<f32>(-t.x, -t.y)).rgb); let b = fps_l(sample(uv + vec2<f32>(0.0, -t.y)).rgb);
    let c = fps_l(sample(uv + vec2<f32>(t.x, -t.y)).rgb); let d = fps_l(sample(uv + vec2<f32>(-t.x, 0.0)).rgb);
    let f = fps_l(sample(uv + vec2<f32>(t.x, 0.0)).rgb); let g = fps_l(sample(uv + vec2<f32>(-t.x, t.y)).rgb);
    let h = fps_l(sample(uv + vec2<f32>(0.0, t.y)).rgb); let i = fps_l(sample(uv + vec2<f32>(t.x, t.y)).rgb);
    let gx = (c + 2.0 * f + i) - (a + 2.0 * d + g);
    let gy = (g + 2.0 * h + i) - (a + 2.0 * b + c);
    return sqrt(gx * gx + gy * gy);
}
"""
STY = [
    ("edges", "Contornos", "Solo los bordes de la imagen, blancos sobre negro.",
     "let e = clamp(sobel(uv) * params.amount * 0.04, 0.0, 1.0); return vec4<f32>(vec3<f32>(e), c.a);"),
    ("sketch", "Boceto a lápiz", "La imagen dibujada a lápiz sobre papel blanco.",
     "let e = clamp(sobel(uv) * params.amount * 0.04, 0.0, 1.0); let paper = 0.95 - 0.05 * hash(floor(uv * frame.size), 3.0); return vec4<f32>(vec3<f32>(paper * (1.0 - e)), c.a);"),
    ("neon-edges", "Bordes de neón", "Los bordes brillan en neón sobre la imagen oscurecida.",
     "let e = clamp(sobel(uv) * params.amount * 0.04, 0.0, 1.0); let col = 0.5 + 0.5 * cos(6.2831 * (uv.x + uv.y + frame.time * 0.2) + vec3<f32>(0.0, 2.1, 4.2)); return vec4<f32>(c.rgb * 0.25 + col * e * 1.5, c.a);"),
    ("comic", "Cómic", "Colores planos con contornos negros, como una viñeta.",
     "let e = clamp(sobel(uv) * 4.0, 0.0, 1.0); let n = 3.0 + (100.0 - params.amount) * 0.05; let flat = floor(c.rgb * n + 0.5) / n; return vec4<f32>(saturation(flat, 1.3) * (1.0 - step(0.35, e)), c.a);"),
    ("emboss", "Relieve", "La imagen grabada en relieve sobre metal gris.",
     "let t = texel() * (1.0 + params.amount * 0.03); let e = fps_l(sample(uv - t).rgb) - fps_l(sample(uv + t).rgb); return vec4<f32>(vec3<f32>(0.5 + e * 2.0), c.a);"),
    ("cel", "Dibujo animado", "Colores en pocas capas planas, como un dibujo animado.",
     "let n = 2.0 + (100.0 - params.amount) * 0.08; let l = fps_l(c.rgb); let q = floor(l * n + 0.5) / n; return vec4<f32>(saturation(c.rgb * (q / max(l, 0.001)), 1.2), c.a);"),
    ("crosshatch", "Plumilla", "Sombras hechas de rayas cruzadas de tinta.",
     "let l = fps_l(c.rgb); let p = uv * frame.size / (4.0 + params.amount * 0.08); var ink = 0.0; if (l < 0.75) { ink = max(ink, step(fract(p.x + p.y), 0.15)); } if (l < 0.5) { ink = max(ink, step(fract(p.x - p.y), 0.15)); } if (l < 0.3) { ink = max(ink, step(fract(p.x), 0.15)); } if (l < 0.15) { ink = 1.0; } return vec4<f32>(vec3<f32>(0.97 * (1.0 - ink)), c.a);"),
    ("dither", "Tramado 1-bit", "La imagen en puntos blancos y negros, como una pantalla antigua.",
     "let px = floor(uv * frame.size / (1.0 + params.amount * 0.03)); let m = fract(sin(dot(px, vec2<f32>(12.9898, 78.233))) * 0.0 + (fract(px.x * 0.5) * 0.5 + fract(px.y * 0.5) * 0.25 + fract((px.x + px.y) * 0.25) * 0.125 + 0.0625)); return vec4<f32>(vec3<f32>(step(m, fps_l(c.rgb))), c.a);"),
    ("threshold", "Blanco y negro puro", "Cada punto, blanco o negro según su brillo.",
     "return vec4<f32>(vec3<f32>(step(params.amount * 0.01, fps_l(c.rgb))), c.a);"),
    ("solarize", "Solarizar", "Las luces se invierten como en una foto revelada a la luz.",
     "let k = params.amount * 0.01; let s = select(c.rgb, vec3<f32>(1.0) - c.rgb, c.rgb > vec3<f32>(1.0 - k * 0.5)); return vec4<f32>(s, c.a);"),
    ("invert", "Negativo", "Los colores invertidos, como un negativo de película.",
     "return vec4<f32>(mix(c.rgb, vec3<f32>(1.0) - clamp(c.rgb, vec3<f32>(0.0), vec3<f32>(1.0)), params.amount * 0.01), c.a);"),
    ("thermal", "Cámara térmica", "Colores de cámara de calor: azul lo frío, amarillo lo caliente.",
     "let l = fps_l(c.rgb); let k = params.amount * 0.01; var h = mix(vec3<f32>(0.0, 0.0, 0.4), vec3<f32>(0.6, 0.0, 0.7), smoothstep(0.0, 0.3, l)); h = mix(h, vec3<f32>(1.0, 0.2, 0.0), smoothstep(0.3, 0.6, l)); h = mix(h, vec3<f32>(1.0, 1.0, 0.3), smoothstep(0.6, 1.0, l)); return vec4<f32>(mix(c.rgb, h, k), c.a);"),
    ("night-vision", "Visión nocturna", "Verde fosforescente con grano, como unos lentes de visión nocturna.",
     "let l = fps_l(c.rgb) * (1.0 + params.amount * 0.02); let n = hash(floor(uv * frame.size), floor(frame.time * 24.0)) * 0.15; let v = 1.0 - smoothstep(0.35, 0.75, length(fps_c(uv))); return vec4<f32>(vec3<f32>(0.1, 1.0, 0.2) * (l + n) * v, c.a);"),
    ("xray", "Rayos X", "La imagen como una radiografía azulada.",
     "let l = 1.0 - fps_l(c.rgb); let k = params.amount * 0.01; return vec4<f32>(mix(c.rgb, vec3<f32>(0.75, 0.9, 1.0) * pow(l, 1.4), k), c.a);"),
    ("infrared", "Infrarrojo", "El follaje blanco y el cielo oscuro de una foto infrarroja.",
     "let ir = clamp(c.g * 1.6 - c.b * 0.4, 0.0, 1.0); let k = params.amount * 0.01; return vec4<f32>(mix(c.rgb, vec3<f32>(ir * 1.05, ir * 0.85, ir * 0.95), k), c.a);"),
    ("hex", "Mosaico hexagonal", "La imagen hecha de celdas hexagonales.",
     "let s = 6.0 + params.amount * 0.4; let p = uv * frame.size / s; let r = vec2<f32>(1.0, 1.7320508); let h = r * 0.5; let a = (p - r * floor(p / r)) - h; let b = (p - h - r * floor((p - h) / r)) - h; let g = select(p - b, p - a, dot(a, a) < dot(b, b)); return vec4<f32>(sample(g * s / frame.size).rgb, c.a);"),
    ("triangles", "Mosaico de triángulos", "La imagen hecha de triángulos de un solo color.",
     "let s = 8.0 + params.amount * 0.4; let p = uv * frame.size / s; let cell = floor(p); let f = fract(p); let up = step(f.x, f.y); let centre = cell + select(vec2<f32>(0.66, 0.33), vec2<f32>(0.33, 0.66), up > 0.5); return vec4<f32>(sample(centre * s / frame.size).rgb, c.a);"),
    ("oil", "Pintura al óleo", "Pinceladas suaves que aplanan los detalles, como un cuadro.",
     "let r = 1.0 + params.amount * 0.04; var best = c.rgb; var lowest = 99.0; for (var k = 0; k < 4; k = k + 1) { let dir = vec2<f32>(select(-1.0, 1.0, (k & 1) == 1), select(-1.0, 1.0, (k & 2) == 2)); var m = vec3<f32>(0.0); var m2 = vec3<f32>(0.0); for (var i = 0; i < 3; i = i + 1) { for (var j = 0; j < 3; j = j + 1) { let s = sample(uv + dir * vec2<f32>(f32(i), f32(j)) * r * texel()).rgb; m = m + s; m2 = m2 + s * s; } } m = m / 9.0; let v = m2 / 9.0 - m * m; let var_ = v.r + v.g + v.b; if (var_ < lowest) { lowest = var_; best = m; } } return vec4<f32>(best, c.a);"),
    ("color-pencil", "Lápices de colores", "Trazos de colores sobre papel, con los bordes marcados.",
     "let e = clamp(sobel(uv) * 3.0, 0.0, 1.0); let paper = vec3<f32>(0.98, 0.96, 0.92); let stroke = step(0.4, hash(floor(vec2<f32>(uv.x * frame.size.x / 3.0 + uv.y * frame.size.y / 3.0, uv.y * frame.size.y / 9.0)), 2.0)); let k = params.amount * 0.01; let col = mix(paper, c.rgb, (0.55 + 0.45 * stroke) * k); return vec4<f32>(col * (1.0 - e * 0.8), c.a);"),
    ("posterize-pop", "Pop art", "Colores planos y saturados, al estilo de los carteles pop.",
     "let n = 2.0 + (100.0 - params.amount) * 0.04; let q = floor(saturation(c.rgb, 1.8) * n + 0.5) / n; return vec4<f32>(q, c.a);"),
]
for key, nm, desc, code in STY:
    eff(key, nm, "Stylize", desc, EDGE + f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    let c = sample(uv);
    {code}
}}
""", (P("amount", "Cantidad", 0, 100, 100),) if key in ("invert", "thermal", "xray", "infrared") else (A,))

# Luz (10)
LEAK = [("warm", "Fuga de luz cálida", (1.0, 0.45, 0.1)), ("pink", "Fuga de luz rosa", (1.0, 0.25, 0.6)),
        ("blue", "Fuga de luz azul", (0.2, 0.45, 1.0)), ("rainbow", "Fuga de luz arcoíris", None)]
for key, nm, col in LEAK:
    colexpr = c3(col) if col else "(0.25 + 0.25 * cos(6.2831 * (uv.x * 0.6 + frame.time * 0.1) + vec3<f32>(0.0, 2.1, 4.2)))"
    eff(f"leak-{key}", nm, "Light", "Manchas de luz que entran por un borde y se mueven despacio, como en una cámara vieja.", f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    let c = sample(uv);
    let p = vec2<f32>(uv.x * fps_aspect(), uv.y) * 1.5 + vec2<f32>(frame.time * 0.15, frame.time * 0.05);
    let n = fps_fbm(p, 4.0);
    let m = smoothstep(0.45, 0.9, n) * smoothstep(0.9, 0.0, uv.x * 0.8 + uv.y * 0.4);
    return vec4<f32>(c.rgb + {colexpr} * m * params.amount * 0.02, c.a);
}}
""", space="linear")
eff("flare", "Destello de lente", "Light", "Un sol en la esquina con sus reflejos de lente cruzando el cuadro.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let c = sample(uv);
    let sun = vec2<f32>(0.2, 0.2);
    let d = fps_c(uv) - fps_c(sun);
    var light = vec3<f32>(1.0, 0.85, 0.6) * exp(-length(d) * 6.0) * 1.5;
    for (var i = 1; i < 5; i = i + 1) {
        let at = mix(sun, vec2<f32>(1.0) - sun, f32(i) * 0.25);
        let r = length(fps_c(uv) - fps_c(at));
        let size = 0.02 + f32(i) * 0.015;
        light = light + vec3<f32>(0.5 + 0.1 * f32(i), 0.6, 1.0 - 0.15 * f32(i)) * (1.0 - smoothstep(size * 0.8, size, r)) * 0.25;
    }
    return vec4<f32>(c.rgb + light * params.amount * 0.02, c.a);
}
""", space="linear")
eff("god-rays", "Rayos de luz", "Light", "Haces de luz que bajan desde arriba a través de la escena.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let c = sample(uv);
    let src = vec2<f32>(0.5, -0.1);
    var acc = 0.0;
    for (var i = 0; i < 16; i = i + 1) {
        let q = mix(uv, src, f32(i) / 16.0 * 0.6);
        acc = acc + max(luma(sample(clamp(q, vec2<f32>(0.0), vec2<f32>(1.0))).rgb) - 0.7, 0.0);
    }
    return vec4<f32>(c.rgb + vec3<f32>(1.0, 0.95, 0.85) * acc / 16.0 * params.amount * 0.05, c.a);
}
""", space="linear")
eff("sparkle", "Destellos", "Light", "Pequeñas estrellas que titilan sobre las partes más brillantes.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let c = sample(uv);
    let cell = floor(uv * frame.size / 24.0);
    let f = fract(uv * frame.size / 24.0) - vec2<f32>(0.5);
    let on = step(0.85, hash(cell, 1.0));
    let tw = 0.5 + 0.5 * sin(frame.time * 6.0 + hash(cell, 2.0) * 6.28);
    let star = max(0.0, 1.0 - abs(f.x) * 12.0 - abs(f.y) * 2.0) + max(0.0, 1.0 - abs(f.y) * 12.0 - abs(f.x) * 2.0);
    let bright = smoothstep(0.5, 1.0, luma(sample((cell + vec2<f32>(0.5)) * 24.0 / frame.size).rgb));
    return vec4<f32>(c.rgb + vec3<f32>(star * on * tw * bright * params.amount * 0.04), c.a);
}
""", space="linear")
eff("bokeh", "Bokeh", "Light", "Círculos de luz desenfocados flotando delante de la imagen.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let c = sample(uv);
    var light = vec3<f32>(0.0);
    for (var i = 0; i < 12; i = i + 1) {
        let fi = f32(i);
        let at = vec2<f32>(hash(vec2<f32>(fi, 1.0), 3.0), fract(hash(vec2<f32>(fi, 2.0), 3.0) - frame.time * 0.02 * (0.5 + hash(vec2<f32>(fi, 4.0), 3.0))));
        let r = length(fps_c(uv) - fps_c(at));
        let size = 0.03 + hash(vec2<f32>(fi, 5.0), 3.0) * 0.06;
        let col = 0.6 + 0.4 * cos(6.2831 * hash(vec2<f32>(fi, 6.0), 3.0) + vec3<f32>(0.0, 2.1, 4.2));
        light = light + col * (1.0 - smoothstep(size * 0.85, size, r)) * 0.35;
    }
    return vec4<f32>(c.rgb + light * params.amount * 0.02, c.a);
}
""", space="linear")
eff("sun-glow", "Sol de tarde", "Light", "Una luz cálida que entra desde la esquina superior.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let c = sample(uv);
    let g = exp(-length(fps_c(uv) - vec2<f32>(fps_aspect() * 0.5, -0.5)) * 2.0);
    return vec4<f32>(c.rgb * (1.0 + g * 0.3 * params.amount * 0.02) + vec3<f32>(1.0, 0.6, 0.25) * g * params.amount * 0.012, c.a);
}
""", space="linear")
eff("soft-glow", "Resplandor suave", "Light", "Las luces se derraman en un brillo suave y soñador.", """
fn effect(uv: vec2<f32>) -> vec4<f32> {
    let c = sample(uv);
    var acc = vec3<f32>(0.0);
    for (var i = 0; i < 4; i = i + 1) {
        for (var j = 0; j < 4; j = j + 1) {
            let o = (vec2<f32>(f32(i), f32(j)) / 3.0 - vec2<f32>(0.5)) * texel() * 24.0;
            acc = acc + max(sample(uv + o).rgb - vec3<f32>(0.6), vec3<f32>(0.0));
        }
    }
    return vec4<f32>(c.rgb + acc / 16.0 * params.amount * 0.03, c.a);
}
""", space="linear")

# Retro (8)
RET = [
    ("crt", "Televisor CRT", "Pantalla curva con líneas de barrido y el brillo de un tubo viejo.",
     "let d = uv - vec2<f32>(0.5); let k = params.amount * 0.002; let q = vec2<f32>(0.5) + d * (1.0 + k * dot(d, d) * 2.0); if (any(q < vec2<f32>(0.0)) || any(q > vec2<f32>(1.0))) { return vec4<f32>(0.0, 0.0, 0.0, c.a); } let s = sample(q).rgb; let line = 0.75 + 0.25 * sin(q.y * frame.size.y * 3.14159); let mask = vec3<f32>(1.0 + 0.1 * sin(q.x * frame.size.x * 2.0944), 1.0 + 0.1 * sin(q.x * frame.size.x * 2.0944 + 2.0944), 1.0 + 0.1 * sin(q.x * frame.size.x * 2.0944 + 4.1888)); return vec4<f32>(s * line * mask * (1.0 - dot(d, d) * k * 4.0), c.a);"),
    ("gameboy", "Game Boy", "Cuatro tonos de verde y píxeles grandes, como la consola portátil.",
     "let px = max(1.0, params.amount * 0.08); let q = (floor(uv * frame.size / px) + vec2<f32>(0.5)) * px / frame.size; let l = fps_l(sample(q).rgb); let i = floor(clamp(l, 0.0, 0.999) * 4.0); var col = vec3<f32>(0.06, 0.22, 0.06); if (i >= 1.0) { col = vec3<f32>(0.19, 0.38, 0.19); } if (i >= 2.0) { col = vec3<f32>(0.55, 0.67, 0.06); } if (i >= 3.0) { col = vec3<f32>(0.61, 0.74, 0.06); } return vec4<f32>(col, c.a);"),
    ("cga", "CGA", "La paleta de cuatro colores de los primeros PC: negro, cian, magenta y blanco.",
     "let px = max(1.0, params.amount * 0.08); let q = (floor(uv * frame.size / px) + vec2<f32>(0.5)) * px / frame.size; let s = sample(q).rgb; var best = vec3<f32>(0.0); var dist = 9.0; let pal = array<vec3<f32>, 4>(vec3<f32>(0.0), vec3<f32>(0.33, 1.0, 1.0), vec3<f32>(1.0, 0.33, 1.0), vec3<f32>(1.0)); for (var i = 0; i < 4; i = i + 1) { let dd = distance(s, pal[i]); if (dd < dist) { dist = dd; best = pal[i]; } } return vec4<f32>(best, c.a);"),
    ("8bit", "8 bits", "Píxeles grandes y pocos colores, como un juego de los 80.",
     "let px = max(1.0, params.amount * 0.15); let q = (floor(uv * frame.size / px) + vec2<f32>(0.5)) * px / frame.size; let s = sample(q).rgb; return vec4<f32>(floor(s * vec3<f32>(7.0, 7.0, 3.0) + 0.5) / vec3<f32>(7.0, 7.0, 3.0), c.a);"),
    ("old-film", "Película antigua", "Sepia, rayas, polvo y parpadeo de un rollo de cine viejo.",
     "let t = floor(frame.time * 18.0); let l = fps_l(c.rgb); var s = vec3<f32>(l * 1.07, l * 0.9, l * 0.7); let flick = 1.0 + (hash(vec2<f32>(t, 1.0), 1.0) - 0.5) * 0.15; let xs = hash(vec2<f32>(t, 2.0), 1.0); let scratch = 1.0 - (1.0 - smoothstep(0.0, 0.002, abs(uv.x - xs))) * 0.6 * step(0.5, hash(vec2<f32>(t, 3.0), 1.0)); let dust = step(0.9993, hash(floor(uv * frame.size / 2.0), t)); let k = params.amount * 0.01; let v = 1.0 - dot(uv - vec2<f32>(0.5), uv - vec2<f32>(0.5)) * 1.2; return vec4<f32>(mix(c.rgb, s * flick * scratch * v * (1.0 - dust), k), c.a);"),
    ("vcr", "Rebobinar VHS", "Franjas de interferencia que bajan por la imagen, como al rebobinar una cinta.",
     "let band = fract(uv.y * 0.7 - frame.time * 0.6); let tear = smoothstep(0.0, 0.05, band) * (1.0 - smoothstep(0.05, 0.12, band)); let off = tear * params.amount * 0.001 * (hash(vec2<f32>(floor(uv.y * frame.size.y), floor(frame.time * 30.0)), 1.0) - 0.3); let s = sample(vec2<f32>(fract(uv.x + off), uv.y)).rgb; return vec4<f32>(s + vec3<f32>(tear * 0.3 * params.amount * 0.01), c.a);"),
    ("static", "Estática de TV", "Nieve de televisor sin señal mezclada con la imagen.",
     "let n = hash(floor(uv * frame.size / 1.5), floor(frame.time * 30.0)); return vec4<f32>(mix(c.rgb, vec3<f32>(n), params.amount * 0.01), c.a);"),
    ("sepia-tone", "Sepia", "Tonos cafés de una fotografía antigua.",
     "let l = fps_l(c.rgb); let s = vec3<f32>(l * 1.1, l * 0.92, l * 0.72); return vec4<f32>(mix(c.rgb, s, params.amount * 0.01), c.a);"),
]
for key, nm, desc, code in RET:
    eff(key, nm, "Retro", desc, f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    let c = sample(uv);
    {code}
}}
""")

# Movimiento (8)
MOV = [
    ("handheld", "Cámara en mano", "Un movimiento suave y orgánico, como grabado a pulso.",
     "let t = frame.time * 0.8; let off = (vec2<f32>(fps_vnoise(vec2<f32>(t, 0.0), 1.0), fps_vnoise(vec2<f32>(t, 5.0), 2.0)) - vec2<f32>(0.5)) * params.amount * 0.0008; let z = 1.0 + params.amount * 0.0009; let q = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / z + off;"),
    ("earthquake", "Terremoto", "Una sacudida violenta y rápida del cuadro.",
     "let t = floor(frame.time * 30.0); let off = (vec2<f32>(hash(vec2<f32>(t, 1.0), 1.0), hash(vec2<f32>(t, 2.0), 1.0)) - vec2<f32>(0.5)) * params.amount * 0.0012; let z = 1.0 + params.amount * 0.0013; let q = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / z + off;"),
    ("zoom-pulse", "Pulso de zoom", "El cuadro late acercándose y alejándose al ritmo.",
     "let b = fract(frame.clip_time * (60.0 + params.speed * 1.2) / 60.0); let z = 1.0 + params.amount * 0.0015 * exp(-b * 6.0); let q = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / z;"),
    ("wobble", "Balanceo", "El cuadro se inclina de un lado a otro, como en un barco.",
     "let a = sin(frame.time * (1.0 + params.speed * 0.04)) * params.amount * 0.0006; let z = 1.0 + params.amount * 0.0006; let q = fps_uc(fps_rot(fps_c(uv), a) / z);"),
    ("bounce", "Rebote", "El cuadro salta hacia arriba y cae, una y otra vez.",
     "let b = fract(frame.clip_time * (0.5 + params.speed * 0.02)); let h = 4.0 * b * (1.0 - b) * params.amount * 0.0008; let z = 1.0 + params.amount * 0.0017; let q = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / z + vec2<f32>(0.0, h);"),
    ("heartbeat", "Latido", "Dos golpes de zoom seguidos, como un corazón.",
     "let b = fract(frame.clip_time * 1.1); let z = 1.0 + params.amount * 0.001 * (exp(-pow((b - 0.1) * 25.0, 2.0)) + 0.7 * exp(-pow((b - 0.3) * 25.0, 2.0))); let q = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / z;"),
    ("drift", "Paneo lento", "Un acercamiento lento con desplazamiento, al estilo documental.",
     "let t = frame.clip_time * (0.02 + params.speed * 0.001); let z = 1.0 + params.amount * 0.001 + t * 0.2; let q = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / z + vec2<f32>(t * 0.05, 0.0);"),
    ("strobe-zoom", "Golpe de zoom", "Saltos bruscos de zoom en cada tiempo, como en un video de música.",
     "let b = floor(frame.clip_time * (60.0 + params.speed * 1.2) / 60.0); let z = 1.0 + params.amount * 0.003 * step(0.5, fract(b * 0.5)); let q = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / z;"),
]
for key, nm, desc, code in MOV:
    eff(key, nm, "Shake", desc, f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    {code}
    let c = sample(fps_fold(q));
    return vec4<f32>(c.rgb, sample(uv).a);
}}
""", (A, SPEED), space="linear")

# Marcos (5)
FR = [
    ("letterbox", "Barras de cine", "Franjas negras arriba y abajo, como en el cine.",
     "let h = params.amount * 0.0025; let bar = step(uv.y, h) + step(1.0 - h, uv.y); return vec4<f32>(c.rgb * (1.0 - min(bar, 1.0)), max(c.a, min(bar, 1.0)));"),
    ("pillarbox", "Barras laterales", "Franjas negras a los lados, para enmarcar en vertical.",
     "let h = params.amount * 0.0035; let bar = step(uv.x, h) + step(1.0 - h, uv.x); return vec4<f32>(c.rgb * (1.0 - min(bar, 1.0)), max(c.a, min(bar, 1.0)));"),
    ("rounded", "Esquinas redondeadas", "El cuadro con las esquinas redondeadas.",
     "let r = params.amount * 0.004 * frame.size.y; let p = abs(uv - vec2<f32>(0.5)) * frame.size - frame.size * 0.5 + vec2<f32>(r); let d = length(max(p, vec2<f32>(0.0))) - r; let m = 1.0 - smoothstep(-0.75, 0.75, d); return vec4<f32>(c.rgb, c.a * m);"),
    ("white-border", "Borde blanco", "Un marco blanco alrededor, como una foto impresa.",
     "let b = params.amount * 0.0015; let inside = step(b, uv.x) * step(uv.x, 1.0 - b) * step(b * fps_aspect(), uv.y) * step(uv.y, 1.0 - b * fps_aspect()); let q = vec2<f32>(0.5) + (uv - vec2<f32>(0.5)) / (1.0 - 2.0 * b); return vec4<f32>(mix(vec3<f32>(0.97), sample(q).rgb, inside), max(c.a, 1.0 - inside));"),
    ("film-strip", "Tira de película", "Bordes negros con perforaciones, como un negativo de 35 mm.",
     "let b = 0.04 + params.amount * 0.0006; let edge = step(uv.y, b) + step(1.0 - b, uv.y); let hole = step(0.35, fract(uv.x * frame.size.x / (frame.size.y * 0.06))) * step(abs(fract(uv.y / b) - 0.5), 0.0) ; let yy = select(uv.y / b, (1.0 - uv.y) / b, uv.y > 0.5); let perf = step(0.3, yy) * step(yy, 0.7) * step(0.5, fract(uv.x * frame.size.x / (frame.size.y * 0.05))); let q = vec2<f32>(uv.x, b + (uv.y - b) * 1.0); let col = select(sample(q).rgb, vec3<f32>(0.05) + vec3<f32>(0.9) * perf, edge > 0.5); return vec4<f32>(col, max(c.a, min(edge, 1.0)) + hole * 0.0);"),
]
for key, nm, desc, code in FR:
    eff(key, nm, "Frame", desc, f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    let c = sample(uv);
    {code}
}}
""")

# Fiesta (5)
PAR = [
    ("rainbow", "Arcoíris", "Los colores giran por todo el arcoíris.",
     "return vec4<f32>(mix(c.rgb, hue_rotate(c.rgb, frame.time * (30.0 + params.speed * 3.0)), params.amount * 0.01), c.a);"),
    ("disco", "Disco", "Luces de colores que cambian con el ritmo sobre la imagen.",
     "let b = floor(frame.time * (1.0 + params.speed * 0.06)); let col = 0.5 + 0.5 * cos(6.2831 * hash(vec2<f32>(b, 1.0), 2.0) + vec3<f32>(0.0, 2.1, 4.2)); let spot = smoothstep(0.6, 0.0, length(fps_c(uv) - (vec2<f32>(hash(vec2<f32>(b, 3.0), 2.0), hash(vec2<f32>(b, 4.0), 2.0)) - vec2<f32>(0.5)))); return vec4<f32>(c.rgb * mix(vec3<f32>(1.0), col * (0.6 + spot), params.amount * 0.01), c.a);"),
    ("strobe", "Estroboscopio", "Destellos blancos rápidos y regulares.",
     "let f = step(0.85, fract(frame.time * (2.0 + params.speed * 0.12))); return vec4<f32>(mix(c.rgb, vec3<f32>(1.0), f * params.amount * 0.01), c.a);"),
    ("hue-pulse", "Pulso de color", "El tono de la imagen salta a otro color en cada tiempo.",
     "let b = floor(frame.time * (1.0 + params.speed * 0.04)); return vec4<f32>(mix(c.rgb, hue_rotate(c.rgb, b * 90.0), params.amount * 0.01), c.a);"),
    ("ghost-trail", "Doble fantasma", "Dos copias de colores desplazadas alrededor de la imagen.",
     "let o = vec2<f32>(sin(frame.time * (1.0 + params.speed * 0.05)), cos(frame.time * (1.0 + params.speed * 0.05))) * params.amount * 0.0004; let a = sample(fps_fold(uv + o)).rgb * vec3<f32>(1.0, 0.2, 0.6); let b = sample(fps_fold(uv - o)).rgb * vec3<f32>(0.2, 0.8, 1.0); return vec4<f32>(c.rgb * 0.6 + (a + b) * 0.3, c.a);"),
]
for key, nm, desc, code in PAR:
    eff(key, nm, "Party", desc, f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    let c = sample(uv);
    {code}
}}
""", (A, SPEED))

# Clima (5)
WEA = [
    ("rain", "Lluvia", "Gotas de lluvia que caen en diagonal sobre la imagen.",
     "var m = 0.0; for (var l = 0; l < 3; l = l + 1) { let fl = f32(l); let s = 40.0 + fl * 30.0; let p = vec2<f32>(uv.x * fps_aspect() * s + uv.y * s * 0.15, uv.y * s * 0.12 - frame.time * (6.0 + fl * 3.0)); let cell = floor(p); let f = fract(p); let on = step(1.0 - params.amount * 0.004, hash(cell, fl)); m = m + on * (1.0 - smoothstep(0.0, 0.08, abs(f.x - 0.5))) * smoothstep(0.0, 0.8, f.y) * (0.5 - fl * 0.12); } return vec4<f32>(c.rgb * (1.0 - params.amount * 0.002) + vec3<f32>(0.8, 0.85, 0.9) * m, c.a);"),
    ("snow", "Nieve", "Copos de nieve que caen despacio, en capas.",
     "var m = 0.0; for (var l = 0; l < 3; l = l + 1) { let fl = f32(l); let s = 8.0 + fl * 6.0; let p = vec2<f32>(uv.x * fps_aspect() * s + sin(frame.time * 0.7 + uv.y * 4.0 + fl) * 0.4, uv.y * s - frame.time * (0.6 + fl * 0.3)); let cell = floor(p); let f = fract(p) - vec2<f32>(hash(cell, fl + 1.0), hash(cell, fl + 2.0)) * 0.6 - vec2<f32>(0.2); let on = step(1.0 - params.amount * 0.007, hash(cell, fl)); m = m + on * (1.0 - smoothstep(0.04, 0.08 - fl * 0.012, length(f))); } return vec4<f32>(mix(c.rgb, vec3<f32>(1.0), clamp(m, 0.0, 1.0)), c.a);"),
    ("stars", "Estrellas brillantes", "Estrellitas que aparecen y titilan por todo el cuadro.",
     "let s = 30.0; let p = vec2<f32>(uv.x * fps_aspect(), uv.y) * s; let cell = floor(p); let f = fract(p) - vec2<f32>(0.5); let on = step(1.0 - params.amount * 0.004, hash(cell, 7.0)); let tw = pow(0.5 + 0.5 * sin(frame.time * 4.0 + hash(cell, 8.0) * 6.28), 3.0); let star = max(0.0, 1.0 - (abs(f.x) * abs(f.y)) * 300.0) * (1.0 - smoothstep(0.0, 0.5, length(f))); return vec4<f32>(c.rgb + vec3<f32>(1.0, 0.95, 0.8) * star * on * tw * 1.5, c.a);"),
    ("fog", "Niebla", "Bancos de niebla que se mueven lentamente.",
     "let n = fps_fbm(vec2<f32>(uv.x * fps_aspect(), uv.y) * 3.0 + vec2<f32>(frame.time * 0.08, 0.0), 2.0); let k = params.amount * 0.01 * smoothstep(0.3, 0.8, n) * (0.5 + uv.y * 0.5); return vec4<f32>(mix(c.rgb, vec3<f32>(0.85, 0.87, 0.9), k), c.a);"),
    ("dust", "Polvo en el aire", "Partículas de polvo flotando en la luz.",
     "let s = 50.0; let p = vec2<f32>(uv.x * fps_aspect(), uv.y) * s + vec2<f32>(frame.time * 0.6, sin(frame.time * 0.3) * 2.0); let cell = floor(p); let f = fract(p) - vec2<f32>(hash(cell, 1.0), hash(cell, 2.0)); let on = step(1.0 - params.amount * 0.003, hash(cell, 3.0)); let m = on * (1.0 - smoothstep(0.02, 0.07, length(f))); return vec4<f32>(c.rgb + vec3<f32>(1.0, 0.9, 0.7) * m * 0.7, c.a);"),
]
for key, nm, desc, code in WEA:
    eff(key, nm, "Weather", desc, f"""
fn effect(uv: vec2<f32>) -> vec4<f32> {{
    let c = sample(uv);
    {code}
}}
""")
