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
    let b = 0.04 + params.amount * 0.0006; let edge = step(uv.y, b) + step(1.0 - b, uv.y); let hole = step(0.35, fract(uv.x * frame.size.x / (frame.size.y * 0.06))) * step(abs(fract(uv.y / b) - 0.5), 0.0) ; let yy = select(uv.y / b, (1.0 - uv.y) / b, uv.y > 0.5); let perf = step(0.3, yy) * step(yy, 0.7) * step(0.5, fract(uv.x * frame.size.x / (frame.size.y * 0.05))); let q = vec2<f32>(uv.x, b + (uv.y - b) * 1.0); let col = select(sample(q).rgb, vec3<f32>(0.05) + vec3<f32>(0.9) * perf, edge > 0.5); return vec4<f32>(col, max(c.a, min(edge, 1.0)) + hole * 0.0);
}
