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
    let g = sin(clamp(progress, 0.0, 1.0) * 3.14159265);
    let line = floor(uv.y * frame.size.y / 2.0);
    let j = (hash(vec2<f32>(line, floor(progress * 40.0)), 2.0) - 0.5) * 0.15 * g;
    let q = vec2<f32>(fract(uv.x + j), uv.y);
    let c = mix(from_at(q), to_at(q), smoothstep(0.45, 0.55, progress));
    return vec4<f32>(c.rgb * (0.75 + 0.25 * step(0.5, fract(uv.y * frame.size.y / 4.0))) , c.a);
}
