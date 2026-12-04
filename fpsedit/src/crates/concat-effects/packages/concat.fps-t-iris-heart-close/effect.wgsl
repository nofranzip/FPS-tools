// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 FPSedit
// Generado por FPS-tools (gen/); cambia el generador, no este archivo.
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

fn gauge(d: vec2<f32>) -> f32 { return heart(d); }
fn reach() -> f32 {
    let h = vec2<f32>(fps_aspect() * 0.5, 0.5);
    var r = max(max(gauge(h), gauge(-h)), max(gauge(vec2<f32>(h.x, -h.y)), gauge(vec2<f32>(-h.x, h.y))));
    r = max(r, max(max(gauge(vec2<f32>(h.x, 0.0)), gauge(vec2<f32>(-h.x, 0.0))), max(gauge(vec2<f32>(0.0, h.y)), gauge(vec2<f32>(0.0, -h.y)))));
    r = max(max(gauge(h), gauge(vec2<f32>(-h.x, h.y))), max(gauge(vec2<f32>(h.x, -0.1)), gauge(vec2<f32>(-h.x, -0.1))));
    return r * 1.400;
}
fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {
    let v = gauge(fps_c(uv));
    let s = 0.01 * reach();
    let e = fps_ease(progress);
    let r = (1.0 - e) * (reach() + s); var w = smoothstep(r - s, r, v);
    w = select(w, 1.0, progress >= 1.0);
    w = select(w, 0.0, progress <= 0.0);
    return mix(from_at(uv), to_at(uv), w);
}
