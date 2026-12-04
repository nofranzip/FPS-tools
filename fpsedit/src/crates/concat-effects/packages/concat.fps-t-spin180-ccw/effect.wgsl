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

fn transition(uv: vec2<f32>, progress: f32) -> vec4<f32> {
    let A = 1.57080 * -1.0;
    let d = fps_c(uv);
    if (progress < 0.5) {
        let q = fps_ease(progress * 2.0);
        let f = fps_uc(fps_rot(d, -A * q) * (1.0 + q * 1.5));
        if (!fps_in(f)) { return fps_black(); }
        return mix(from_at(f), fps_black(), smoothstep(0.3, 0.5, progress));
    }
    let q = fps_ease((1.0 - progress) * 2.0);
    let t = fps_uc(fps_rot(d, A * q) * (1.0 + q * 1.5));
    if (!fps_in(t)) { return fps_black(); }
    return mix(fps_black(), to_at(t), smoothstep(0.5, 0.7, progress));
}
