//! Draws every music and chat style over a picture, for a look at them:
//! `cargo run -p heronite-overlay --example stream_preview -- <background> <out_dir>`.

use heronite_overlay::stream::render::{self, Message, Song, CHAT_STYLES, MUSIC_STYLES};
use image::{Rgba, RgbaImage};
use tiny_skia::Pixmap;

fn paste(bg: &mut RgbaImage, p: &Pixmap, x: u32, y: u32) {
    for (i, px) in p.pixels().iter().enumerate() {
        let (px_x, px_y) = (x + i as u32 % p.width(), y + i as u32 / p.width());
        if px_x >= bg.width() || px_y >= bg.height() || px.alpha() == 0 {
            continue;
        }
        let a = px.alpha() as f32 / 255.;
        let d = bg.get_pixel_mut(px_x, px_y);
        // Premultiplied over.
        for (k, s) in [px.red(), px.green(), px.blue()].into_iter().enumerate() {
            d.0[k] = (s as f32 + d.0[k] as f32 * (1. - a)).round().min(255.) as u8;
        }
        d.0[3] = 255;
    }
}

fn label(bg: &mut RgbaImage, text: &str, x: u32, y: u32) {
    let t = render::Txt::new(render::Face::Black, 22.);
    let mut p = Pixmap::new(t.width(text) as u32 + 20, 34).unwrap();
    let pw = p.width() as f32;
    render::fill_round(&mut p, 0., 0., pw, 34., 8., (20, 18, 30), 0.9);
    t.draw(&mut p, 10., 3., text, (255, 255, 255), 1.);
    paste(bg, &p, x, y);
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let bg = image::open(&args[1]).unwrap().to_rgba8();
    let out = std::path::Path::new(&args[2]);
    // An invented cover: a sunset made of shapes, no real album.
    let mut cover = Pixmap::new(256, 256).unwrap();
    for y in 0..256u32 {
        let c = (255 - y / 2, 60 + y / 3, 140 + y / 3);
        render::fill_round(&mut cover, 0., y as f32, 256., 1., 0., (c.0 as u8, c.1 as u8, c.2 as u8), 1.);
    }
    render::fill_round(&mut cover, 50., 40., 156., 156., 78., (255, 210, 90), 1.);
    render::fill_round(&mut cover, 0., 180., 256., 76., 0., (30, 20, 70), 1.);
    let song = Song {
        title: "Luces de Neón".into(),
        artist: "Los Pixeles".into(),
        lines: Some(("y la ciudad se apaga".into(), "pero tú sigues brillando en mi pantalla".into(), "otra partida más".into())),
        note: String::new(),
        progress: Some(0.36),
    };
    let msgs: Vec<Message> = [
        ("Nova_323", "#9b8cff", "buenas a todos!! hoy toca warframe"),
        ("pixelfan", "#1E90FF", "vamos esa partida"),
        ("darkxd", "#0000aa", "ese ultimo clip estuvo buenisimo, súbelo a youtube porfa"),
        ("luna_gg", "#FF69B4", "GG"),
        ("elprofe", "#2E8B57", "cuantos fps te da con la 1050 ti?"),
    ]
    .iter()
    .map(|(n, c, t)| Message { name: n.to_string(), color: c.to_string(), text: t.to_string() })
    .collect();

    for (name, items) in [("estilos-musica", true), ("estilos-chat", false)] {
        let list: Vec<(&str, &str)> = if items { MUSIC_STYLES.to_vec() } else { CHAT_STYLES.to_vec() };
        let rows = list.len().div_ceil(3) as u32;
        let mut sheet = image::imageops::resize(&bg, 1600, rows * 480 + 20, image::imageops::FilterType::Triangle);
        for (i, (id, title)) in list.iter().enumerate() {
            let (x, y) = ((i as u32 % 3) * 530 + 24, (i as u32 / 3) * 480 + 20);
            label(&mut sheet, title, x, y);
            let p = if items { render::music(id, &song, Some(&cover), 1.) } else { render::chat(id, "TWITCH · nova_323", &msgs, 1.) };
            paste(&mut sheet, &p, x, y + 48);
        }
        sheet.save(out.join(format!("{name}.png"))).unwrap();
    }
    let mut game = bg.clone();
    let m = render::music("degradado", &song, Some(&cover), 1.15);
    let w = game.width();
    paste(&mut game, &m, w - m.width() - 24, 24);
    paste(&mut game, &render::move_frame(&render::chat("minecraft", "TWITCH · nova_323", &msgs, 1.3)), 60, 430);
    paste(&mut game, &render::chat("burbujas", "TWITCH · nova_323", &msgs[..3], 0.8), 1420, 640);
    let _ = Rgba([0u8; 4]);
    game.save(out.join("en-juego.png")).unwrap();
}
