//! Pasa un WAV por el mezclador, a la velocidad real, y guarda el resultado.
//!   probar entrada.wav salida.wav ruido(0-2) solo(0/1) estudio(0/1) voz [referencia.wav]
//! `voz`: "", "f:demon"… o "persona": se saca de `referencia.wav`.
use fpsvoice::{ajustes::*, decodificar::decode, motor, voces};
use std::time::{Duration, Instant};

fn leer(p: &str) -> Vec<f32> {
    decode(std::fs::read(p).unwrap(), "wav", 48000).ok().unwrap().iter().map(|f| f[0] as f32 / 32768.0).collect()
}
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let x = leer(&a[0]);
    let mut s = Ajustes { ruido: a[2].parse().unwrap(), solo_voz: a[3] == "1", ..Default::default() };
    s.estudio.on = a[4] == "1";
    let mut receta = None;
    if a[5] == "persona" {
        let otra = leer(&a[6]);
        let r = voces::imitar(&x, &otra).unwrap();
        println!("yo {:.0} Hz, persona {:.0} Hz -> tono {:.1} garganta {:.1} timbre {:.2?}", voces::medir(&x).unwrap().tono, voces::medir(&otra).unwrap().tono, r.tono, r.garganta, r.timbre);
        receta = Some(r);
    } else {
        s.voz = a[5].clone();
    }
    let mut m = motor::suelto(&s, receta);
    let (mut out, mut peor, mut total) = (Vec::new(), Duration::ZERO, Duration::ZERO);
    let inicio = Instant::now();
    for (k, c) in x.chunks_exact(480).enumerate() {
        let mut o = [[0f32; 480]; 4];
        let [l, r, ml, mr] = &mut o;
        let t = Instant::now();
        m.render([c, c], [l, r, ml, mr]);
        peor = peor.max(t.elapsed());
        total += t.elapsed();
        out.extend_from_slice(l);
        std::thread::sleep((inicio + Duration::from_millis(10 * k as u64 + 10)).saturating_duration_since(Instant::now()));
    }
    println!("mezclador: medio {:?}, peor {:?} por cada 10 ms", total / (out.len() as u32 / 480), peor);
    let mut w = b"RIFF\xff\xff\xff\x7fWAVEfmt \x10\0\0\0\x01\0\x01\0\x80\xbb\0\0\0\x77\x01\0\x02\0\x10\0data".to_vec();
    w.extend((out.len() as u32 * 2).to_le_bytes());
    w.extend(out.iter().flat_map(|v| ((v * 32767.0) as i16).to_le_bytes()));
    let n = (w.len() as u32 - 8).to_le_bytes();
    w[4..8].copy_from_slice(&n);
    std::fs::write(&a[1], w).unwrap();
}
