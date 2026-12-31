//! Recorre voces y sonidos como lo haría la ventana, en una carpeta aparte.
use fpsvoice::{efectos::Receta, nucleo::Core, rutas, voces};

/// Una vocal sintética: pulsos a `hz` por tres resonancias, con la garganta escalada.
fn vocal(hz: f32, garganta: f32) -> Vec<f32> {
    let (mut fase, mut y) = (0f32, vec![0f32; 48000 * 6]);
    let mut e = [[0f32; 2]; 3];
    for (i, o) in y.iter_mut().enumerate() {
        let t = i as f32 / 48000.0;
        fase += hz * (1.0 + 0.03 * (t * 9.0).sin()) / 48000.0;
        let mut x = if fase >= 1.0 { fase -= 1.0; 1.0 } else { 0.0 };
        for (k, (f, b)) in [(650.0, 90.0), (1250.0, 120.0), (2700.0, 180.0f32)].into_iter().enumerate() {
            let r = (-std::f32::consts::PI * b / 48000.0).exp();
            let v = (1.0 - r) * 4.0 * x + 2.0 * r * (std::f32::consts::TAU * f * garganta / 48000.0).cos() * e[k][0] - r * r * e[k][1];
            e[k] = [v, e[k][0]];
            x = v;
        }
        *o = x;
    }
    let pico = y.iter().fold(0f32, |m, v| m.max(v.abs()));
    y.iter_mut().for_each(|v| *v *= 0.5 / pico);
    y
}

#[test]
fn todo() {
    let dir = std::env::temp_dir().join(format!("fpsvoice-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::env::set_var("FPSVOICE_DATOS", &dir);
    let c = Core::new();
    assert_eq!(c.sonidos.lock().unwrap().len(), 8);

    // sonidos: agregar, repetir nombre, renombrar con su tecla, archivo que no es audio, borrar
    let bocina = rutas::sonidos().join("Bocina.wav");
    c.agregar(&[bocina.clone()]);
    assert!(c.sonidos.lock().unwrap().contains(&"Bocina 2.wav".to_string()));
    c.editar(|a| { a.volumenes.insert("Bocina.wav".into(), 1.5); });
    assert_eq!(c.renombrar("Bocina.wav", "Ga/nó: el?").as_deref(), Some("Ga nó  el.wav"));
    let a = c.get();
    assert_eq!((a.teclas["sonido:Ga nó  el.wav"].as_str(), a.volumenes["Ga nó  el.wav"]), ("Ctrl+Alt+1", 1.5));
    let falso = dir.join("falso.mp3");
    std::fs::write(&falso, b"hola").unwrap();
    c.agregar(&[falso]);
    assert!(c.motor.error().contains("falso.mp3") && c.sonidos.lock().unwrap().len() == 9);
    c.borrar_sonido("Ga nó  el.wav");
    assert!(!c.get().teclas.contains_key("sonido:Ga nó  el.wav"));

    // voces: crear, retocar, exportar, importar; las raras o rotas no pasan
    c.nueva_voz("CON", Receta { tono: 5.0, ..Default::default() }).unwrap();
    c.retocar(|v| v.receta.robot = 9.0);
    let v = c.voces.lock().unwrap()[0].clone();
    assert_eq!((v.receta.robot, v.archivo.as_str()), (1.0, "_CON.fpsvoz"));
    let fuera = dir.join("para un amigo.fpsvoz");
    voces::exportar(&v, &fuera).unwrap();
    c.importar_voces(&[fuera.clone()]).unwrap();
    assert_eq!(c.voces.lock().unwrap().len(), 2);
    std::fs::write(&fuera, r#"{"fpsvoice":1,"nombre":"x","receta":{"tono":1e30,"timbre":[1,2]}}"#).unwrap();
    assert!(c.importar_voces(&[fuera]).is_err());
    c.borrar_voz();
    assert!(c.get().voz.is_empty() && voces::cargar().len() == 1);
    c.poner_voz("f:noexiste");
    assert!(c.get().voz.is_empty());

    // tecla de voz: pone y quita
    c.accion("voz:f:demon");
    assert_eq!(c.get().voz, "f:demon");
    c.accion("voz");
    assert!(c.get().voz.is_empty());
    c.accion("voz");
    assert_eq!(c.get().voz, "f:demon");

    // imitar: tono y garganta van hacia la otra persona, en ambos sentidos
    let (yo, otra) = (vocal(118.0, 1.0), vocal(205.0, 1.17));
    assert!((voces::medir(&yo).unwrap().tono - 118.0).abs() < 4.0);
    let r = voces::imitar(&yo, &otra).unwrap();
    assert!((r.tono - 9.56).abs() < 1.0 && r.garganta > 1.0, "{r:?}");
    let r = voces::imitar(&otra, &yo).unwrap();
    assert!((r.tono + 9.56).abs() < 1.0 && r.garganta < -1.0, "{r:?}");
    assert!(voces::medir(&vec![0.0; 48000 * 5]).is_err());
    let _ = std::fs::remove_dir_all(&dir);
}

/// Las teclas simuladas salen por el micrófono virtual, cada una por su lado, y repetir no suma.
#[test]
fn clics() {
    use fpsvoice::clics::{Clicador, Clics, Golpe};
    use fpsvoice::motor;
    let a = fpsvoice::ajustes::Ajustes { ruido: 0, clics: Clics { teclado: true, ..Default::default() }, ..Default::default() };
    let (mut m, motor) = motor::suelto_con_mando(&a);
    let c = Clicador::new(&a.clics);
    let mut suena = |g: &[Golpe]| {
        g.iter().for_each(|g| c.golpe(&motor, *g));
        let mut e = [0f32; 2];
        for _ in 0..30 {
            let mut o = [[0f32; 480]; 4];
            let [l, r, ml, mr] = &mut o;
            m.render([&[0.0; 480], &[0.0; 480]], [l, r, ml, mr]);
            (0..2).for_each(|k| e[k] += o[k].iter().map(|v| v * v).sum::<f32>());
        }
        e
    };
    let q = suena(&[Golpe::Tecla { vk: b'Q' as u16, baja: true }]);
    assert!(q[0] > 0.05 && q[0] > 3.0 * q[1], "{q:?}");
    assert!(suena(&[Golpe::Tecla { vk: b'Q' as u16, baja: true }])[0] < 1e-9); // sostenida
    let suelta = suena(&[Golpe::Tecla { vk: b'Q' as u16, baja: false }]);
    assert!(suelta[0] > 0.0 && suelta[0] < q[0]);
    let p = suena(&[Golpe::Tecla { vk: b'P' as u16, baja: true }]);
    assert!(p[1] > 3.0 * p[0], "{p:?}");
    assert!(suena(&[Golpe::Mouse { boton: 0, baja: true }])[0] < 1e-9); // el mouse está apagado
}
