//! Ajustes guardados.
use crate::clics::Clics;
use crate::efectos;
use crate::estudio::AppSettings;
use crate::rutas;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

pub const APAGADO: u8 = 0;
pub const SUAVE: u8 = 1;
pub const FUERTE: u8 = 2;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Estudio {
    pub on: bool,
    pub preset: String, // vacío = tocado a mano
    pub cuerpo: f32,    // dB
    pub claridad: f32,  // dB
    pub brillo: f32,    // dB
    pub compresor: f32, // de aquí para abajo, 0 a 1
    pub eses: f32,
    pub cuarto: f32,
    pub calidez: f32,
    pub nivel: bool,
    pub zumbido: bool,
}

/// nombre, cuerpo, claridad, brillo, compresor, eses, cuarto, calidez
pub const PRESETS: [(&str, [f32; 7]); 4] = [
    ("Natural", [0.0, 1.0, 0.5, 0.25, 0.25, 0.2, 0.0]),
    ("Streamer", [2.5, 3.0, 2.0, 0.6, 0.45, 0.3, 0.2]),
    ("Radio", [5.0, 2.5, 1.5, 0.85, 0.5, 0.3, 0.45]),
    ("Partida", [-2.5, 4.5, 1.0, 0.7, 0.4, 0.35, 0.0]),
];

impl Estudio {
    pub fn usar(&mut self, nombre: &str) {
        if let Some((n, v)) = PRESETS.iter().find(|p| p.0 == nombre) {
            self.on = true;
            self.preset = n.to_string();
            [self.cuerpo, self.claridad, self.brillo, self.compresor, self.eses, self.cuarto, self.calidez] = *v;
        }
    }
}

impl Default for Estudio {
    fn default() -> Self {
        let mut e = Estudio {
            on: true, preset: String::new(), cuerpo: 0.0, claridad: 0.0, brillo: 0.0, compresor: 0.0, eses: 0.0, cuarto: 0.0, calidez: 0.0,
            nivel: true, zumbido: true,
        };
        e.usar("Streamer");
        e
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Ajustes {
    pub mic: String,         // vacío = el predeterminado de Windows
    pub auriculares: String, // ídem
    pub vol_mic: f32,
    pub vol_sonidos: f32,
    pub silencio: bool,
    pub ruido: u8,
    pub ruido_fuerza: f32,
    pub solo_voz: bool,
    pub estudio: Estudio,
    pub voz: String, // "" normal, "f:<id>" de fábrica, "p:<archivo>" propia
    pub efectos: Vec<String>,
    pub intensidad: f32,
    pub oirme: bool,
    pub oir_sonidos: bool,
    pub volumenes: BTreeMap<String, f32>,
    pub teclas: BTreeMap<String, String>, // acción -> combinación
    pub con_windows: bool,
    pub bandeja: bool,
    pub sonidos_puestos: bool,
    pub clics: Clics,
}

impl Default for Ajustes {
    fn default() -> Self {
        Ajustes {
            mic: String::new(), auriculares: String::new(), vol_mic: 1.0, vol_sonidos: 0.7, silencio: false, ruido: FUERTE, ruido_fuerza: 1.0,
            solo_voz: false, estudio: Estudio::default(), voz: String::new(), efectos: vec![], intensidad: 0.5, oirme: false, oir_sonidos: true,
            volumenes: BTreeMap::new(), teclas: BTreeMap::from([("silencio".into(), "Ctrl+Alt+M".into()), ("voz".into(), "Ctrl+Alt+V".into())]),
            con_windows: false, bandeja: true, sonidos_puestos: false, clics: Clics::default(),
        }
    }
}

impl Ajustes {
    pub fn cargar() -> Self {
        Self::leer(&std::fs::read_to_string(rutas::ajustes()).unwrap_or_default())
    }

    fn leer(texto: &str) -> Self {
        // un valor roto no debe hacer perder los demás
        let mut todo = serde_json::to_value(Ajustes::default()).unwrap();
        if let Ok(Value::Object(guardado)) = serde_json::from_str(texto) {
            for (k, v) in guardado {
                let mut intento = todo.clone();
                intento[&k] = v;
                if serde_json::from_value::<Ajustes>(intento.clone()).is_ok() {
                    todo = intento;
                }
            }
        }
        let mut a: Ajustes = serde_json::from_value(todo).unwrap_or_default();
        a.vol_mic = a.vol_mic.clamp(0.0, 2.0);
        a.vol_sonidos = a.vol_sonidos.clamp(0.0, 1.5);
        a.ruido = a.ruido.min(FUERTE);
        a.clics.vol_teclado = a.clics.vol_teclado.clamp(0.0, 1.5);
        a.clics.vol_mouse = a.clics.vol_mouse.clamp(0.0, 1.5);
        a.efectos.retain(|e| efectos::index_of(e).is_some_and(|_| !efectos::is_voice(e)));
        // al abrir nunca aparece mudo ni escuchándose a sí mismo
        (a.silencio, a.oirme) = (false, false);
        a
    }

    pub fn guardar(&self) {
        if let Err(e) = serde_json::to_vec_pretty(self).map_err(std::io::Error::other).and_then(|t| rutas::guardar(&rutas::ajustes(), &t)) {
            eprintln!("ajustes: {e}");
        }
    }

    /// ¿Hay teclas o clics simulados que el usuario quiera oír?
    pub fn oir_clics(&self) -> bool {
        self.clics.oir && (self.clics.teclado || self.clics.mouse)
    }

    pub fn cadena(&self) -> AppSettings {
        let e = &self.estudio;
        AppSettings {
            input_gain_db: 0.0, output_gain_db: 0.0, low_cut_hz: if e.preset == "Partida" { 115.0 } else { 80.0 },
            hum: if e.zumbido { 50 } else { 0 }, // Chile: 50 Hz
            declick: 0.0, warmth_db: e.cuerpo, demud_db: -1.5, clarity_db: e.claridad, air_db: e.brillo, warmth_drive: e.calidez * 100.0,
            deharsh: e.eses * 100.0, dereverb: e.cuarto * 100.0, gate_enabled: false, gate_threshold_db: -50.0, auto_gain_enabled: e.nivel,
            compressor: e.compresor * 100.0, limiter_enabled: true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_valor_roto_no_borra_el_resto() {
        let a = Ajustes::leer(r#"{"vol_mic":"x","ruido":1,"silencio":true,"voz":"f:demon","efectos":["echo","nada"],"otra":3}"#);
        assert_eq!((a.vol_mic, a.ruido, a.silencio, a.voz.as_str()), (1.0, 1, false, "f:demon"));
        assert_eq!(a.efectos, ["echo"]);
        assert_eq!(Ajustes::leer("{roto").estudio.preset, "Streamer");
    }
}
