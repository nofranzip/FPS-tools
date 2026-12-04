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

fn effect(uv: vec2<f32>) -> vec4<f32> {
    let c = sample(uv);
    let r = 1.0 + params.amount * 0.04; var best = c.rgb; var lowest = 99.0; for (var k = 0; k < 4; k = k + 1) { let dir = vec2<f32>(select(-1.0, 1.0, (k & 1) == 1), select(-1.0, 1.0, (k & 2) == 2)); var m = vec3<f32>(0.0); var m2 = vec3<f32>(0.0); for (var i = 0; i < 3; i = i + 1) { for (var j = 0; j < 3; j = j + 1) { let s = sample(uv + dir * vec2<f32>(f32(i), f32(j)) * r * texel()).rgb; m = m + s; m2 = m2 + s * s; } } m = m / 9.0; let v = m2 / 9.0 - m * m; let var_ = v.r + v.g + v.b; if (var_ < lowest) { lowest = var_; best = m; } } return vec4<f32>(best, c.a);
}
