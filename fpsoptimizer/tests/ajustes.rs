//! Poner todo y deshacerlo tiene que dejar el PC idéntico.
//! En Windows cambia ajustes de verdad: solo corre con FPSOPT_REAL=1 (en el runner de GitHub).
use fpsoptimizer::{ajustes, catalogo::AJUSTES, limpieza, programas, registro::*};

fn listo() -> bool {
    std::env::set_var("FPSOPT_DATOS", std::env::temp_dir().join("fpsopt-prueba"));
    cfg!(not(windows)) || std::env::var("FPSOPT_REAL").is_ok()
}

#[test]
fn ida_y_vuelta() {
    if !listo() {
        return;
    }
    // algo que el usuario ya tenía distinto, y de otro tipo
    escribir(Raiz::Usuario, r"Software\Microsoft\GameBar", "AllowAutoGameMode", &Dato::texto("raro")).unwrap();
    let antes = ajustes::foto();
    let mut mal = vec![];
    for a in AJUSTES.iter().filter(|a| ajustes::sirve(a)) {
        match ajustes::poner(a) {
            Ok(()) if !ajustes::puesto(a) => mal.push(format!("{}: no quedó puesto", a.id)),
            Err(e) => mal.push(format!("{}: {e}", a.id)),
            _ => {}
        }
        ajustes::poner(a).ok(); // repetir no puede pisar la copia
    }
    println!("puestos {}", ajustes::mios().len());
    for a in ajustes::mios() {
        if let Err(e) = ajustes::quitar(a) {
            mal.push(format!("deshacer {}: {e}", a.id));
        }
    }
    let despues = ajustes::foto();
    for (a, b) in antes.lines().zip(despues.lines()) {
        if a != b {
            mal.push(format!("antes {a}\n  después {b}"));
        }
    }
    assert!(mal.is_empty(), "{}", mal.join("\n"));
    assert!(ajustes::mios().is_empty());
}

#[test]
fn limpia_sin_seguir_enlaces() {
    let d = std::env::temp_dir().join(format!("fpsopt-limpia-{}", std::process::id()));
    let (basura, fuera) = (d.join("a").join("b").join("basura"), d.join("fuera"));
    std::fs::create_dir_all(basura.join("x/y")).unwrap();
    std::fs::create_dir_all(&fuera).unwrap();
    std::fs::write(basura.join("x/y/1.tmp"), [0; 1000]).unwrap();
    std::fs::write(fuera.join("importante.txt"), "no").unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(&fuera, basura.join("enlace")).unwrap();
    #[cfg(windows)]
    assert!(std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(basura.join("enlace")).arg(&fuera).status().unwrap().success());
    let no = std::sync::atomic::AtomicBool::new(false);
    let av = fpsoptimizer::Avance { parar: &no, dice: &|_, _| {} };
    // recién hecho: con 24 horas de gracia no se toca
    assert_eq!(limpieza::pasar(&basura, 24, true, &av), 0);
    assert_eq!(limpieza::pasar(&basura, 0, false, &av), 1000);
    assert_eq!(limpieza::pasar(&basura, 0, true, &av), 1000);
    assert!(fuera.join("importante.txt").exists());
    assert!(basura.exists() && !basura.join("x").exists());
    // nunca una carpeta tan arriba
    assert_eq!(limpieza::pasar(std::path::Path::new(if cfg!(windows) { r"C:\Windows" } else { "/home" }), 0, false, &av), 0);
    std::fs::remove_dir_all(d).unwrap();
}

/// Borra Edge y una app de verdad. Solo en el runner.
#[test]
#[ignore]
fn quita_edge_y_apps() {
    if !listo() {
        return;
    }
    let apps = programas::instalados().unwrap();
    println!("apps: {:?}", apps.iter().map(|a| a.nombre).collect::<Vec<_>>());
    if let Some(a) = apps.first() {
        programas::quitar(a).unwrap();
        assert!(!programas::instalados().unwrap().iter().any(|b| b.id == a.id));
    }
    println!("edge {} otro navegador {:?}", programas::hay_edge(), programas::otro_navegador());
    if programas::hay_edge() {
        programas::quitar_edge().unwrap();
        assert!(!programas::hay_edge());
    }
}
