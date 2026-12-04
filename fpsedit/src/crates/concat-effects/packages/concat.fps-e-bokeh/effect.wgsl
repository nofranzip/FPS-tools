// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 FPSedit
// Generado por FPS-tools (gen/); cambia el generador, no este archivo.
struct Params { amount: f32 }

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
