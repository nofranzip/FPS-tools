//! FPSgames' music and chat boxes, drawn into an image with real
//! transparency (premultiplied RGBA). Drawn only when something changes (a
//! new message, the next line of the song, another track), so while a game
//! runs this costs close to nothing.

use std::sync::OnceLock;

use ab_glyph::{Font, FontArc, GlyphId, PxScale, ScaleFont};
use tiny_skia::{
    Color, FillRule, FilterQuality, GradientStop, LinearGradient, Paint, Path, PathBuilder, Pattern, Pixmap, PixmapPaint, Point, Shader, SpreadMode, Transform,
};

pub type Rgb = (u8, u8, u8);

const BG: Rgb = (21, 19, 29);
pub const ACCENT: Rgb = (155, 140, 255);
const WHITE: Rgb = (255, 255, 255);
const BLACK: Rgb = (0, 0, 0);

/// Music styles: id and Spanish name.
pub const MUSIC_STYLES: [(&str, &str); 5] = [
    ("portada", "Con portada"),
    ("degradado", "Portada en degradado"),
    ("tarjeta", "Tarjeta grande"),
    ("compacto", "Compacto"),
    ("letra", "Solo letra (sin fondo)"),
];
/// Chat styles: id and Spanish name.
pub const CHAT_STYLES: [(&str, &str); 6] = [
    ("clasico", "Clásico"),
    ("burbujas", "Burbujas"),
    ("tarjetas", "Tarjetas"),
    ("minimal", "Sin fondo"),
    ("neon", "Neón"),
    ("minecraft", "Minecraft"),
];

// ------------------------------------------------------------------ fonts

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Face {
    Regular,
    Bold,
    Black,
    Pixel,
}

struct Fonts {
    regular: FontArc,
    bold: FontArc,
    black: FontArc,
    pixel: FontArc,
    fallback: Vec<FontArc>,
}

const MONOCRAFT: &[u8] = include_bytes!("../../assets/Monocraft.ttf");

fn load(names: &[&str]) -> Option<FontArc> {
    let win = std::env::var("WINDIR").map(|w| format!("{w}\\Fonts")).unwrap_or_else(|_| r"C:\Windows\Fonts".into());
    let dirs = [win.as_str(), "/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/TTF"];
    for name in names {
        for dir in dirs {
            let p = std::path::Path::new(dir).join(name);
            if let Ok(bytes) = std::fs::read(&p) {
                if let Ok(f) = FontArc::try_from_vec(bytes) {
                    return Some(f);
                }
            }
        }
    }
    None
}

fn fonts() -> &'static Fonts {
    static FONTS: OnceLock<Fonts> = OnceLock::new();
    FONTS.get_or_init(|| {
        let pixel = FontArc::try_from_slice(MONOCRAFT).expect("Monocraft is a valid font");
        let regular = load(&["segoeui.ttf", "DejaVuSans.ttf"]).unwrap_or_else(|| pixel.clone());
        let bold = load(&["segoeuib.ttf", "DejaVuSans-Bold.ttf"]).unwrap_or_else(|| regular.clone());
        let black = load(&["seguibl.ttf", "segoeuib.ttf", "DejaVuSans-Bold.ttf"]).unwrap_or_else(|| bold.clone());
        let fallback = ["seguisym.ttf", "seguiemj.ttf", "msgothic.ttc", "DejaVuSans.ttf"].iter().filter_map(|n| load(&[n])).collect();
        Fonts { regular, bold, black, pixel, fallback }
    })
}

/// A font at a size.
#[derive(Clone, Copy)]
pub struct Txt {
    face: Face,
    pub size: f32,
}

impl Txt {
    pub fn new(face: Face, size: f32) -> Self {
        Self { face, size }
    }

    fn font(&self) -> &'static FontArc {
        let f = fonts();
        match self.face {
            Face::Regular => &f.regular,
            Face::Bold => &f.bold,
            Face::Black => &f.black,
            Face::Pixel => &f.pixel,
        }
    }

    /// The font that has `c` (the main one, else a fallback).
    fn font_for(&self, c: char) -> &'static FontArc {
        let main = self.font();
        if main.glyph_id(c) != GlyphId(0) || c.is_whitespace() {
            return main;
        }
        fonts().fallback.iter().find(|f| f.glyph_id(c) != GlyphId(0)).unwrap_or(main)
    }

    pub fn line(&self) -> f32 {
        (self.size * 1.3).round()
    }

    pub fn width(&self, text: &str) -> f32 {
        let scale = PxScale::from(self.size);
        text.chars().map(|c| self.font_for(c).as_scaled(scale).h_advance(self.font_for(c).glyph_id(c))).sum()
    }

    /// Draws `text` with its top at `y`; returns the x where it ends.
    pub fn draw(&self, pix: &mut Pixmap, x: f32, y: f32, text: &str, color: Rgb, alpha: f32) -> f32 {
        let scale = PxScale::from(self.size);
        let ascent = self.font().as_scaled(scale).ascent();
        let mut pen = x;
        let (w, h) = (pix.width() as i32, pix.height() as i32);
        for c in text.chars() {
            let font = self.font_for(c);
            let scaled = font.as_scaled(scale);
            let id = font.glyph_id(c);
            let glyph = id.with_scale_and_position(scale, ab_glyph::point(pen, y + ascent));
            pen += scaled.h_advance(id);
            let Some(outline) = font.outline_glyph(glyph) else { continue };
            let b = outline.px_bounds();
            let pixels = pix.pixels_mut();
            outline.draw(|gx, gy, cov| {
                let px = b.min.x as i32 + gx as i32;
                let py = b.min.y as i32 + gy as i32;
                if px < 0 || py < 0 || px >= w || py >= h {
                    return;
                }
                blend(&mut pixels[(py * w + px) as usize], color, (cov * alpha).clamp(0., 1.));
            });
        }
        pen
    }

    /// Text with a dark outline (readable on any game), or a drop shadow.
    pub fn draw_outlined(&self, pix: &mut Pixmap, x: f32, y: f32, text: &str, color: Rgb, outline: f32) {
        let o = outline.max(1.);
        for (dx, dy) in [(-o, 0.), (o, 0.), (0., -o), (0., o), (-o, -o), (o, o), (-o, o), (o, -o)] {
            self.draw(pix, x + dx, y + dy, text, BLACK, 0.85);
        }
        self.draw(pix, x, y, text, color, 1.);
    }

    pub fn draw_shadow(&self, pix: &mut Pixmap, x: f32, y: f32, text: &str, color: Rgb, shadow: Rgb, d: f32) -> f32 {
        self.draw(pix, x + d, y + d, text, shadow, 0.9);
        self.draw(pix, x, y, text, color, 1.)
    }

    /// Lines of `text` that fit `width`; the first may start `indent` in.
    pub fn wrap(&self, text: &str, width: f32, indent: f32) -> Vec<String> {
        let mut lines = Vec::new();
        let mut cur = String::new();
        let mut avail = width - indent;
        for word in text.split_whitespace() {
            let test = if cur.is_empty() { word.to_string() } else { format!("{cur} {word}") };
            if self.width(&test) <= avail {
                cur = test;
                continue;
            }
            if !cur.is_empty() {
                lines.push(std::mem::take(&mut cur));
                avail = width;
            }
            // A word longer than the line is cut.
            let mut rest = word.to_string();
            while self.width(&rest) > avail && rest.chars().count() > 1 {
                let mut n = rest.chars().count();
                while n > 1 && self.width(&rest.chars().take(n).collect::<String>()) > avail {
                    n -= 1;
                }
                lines.push(rest.chars().take(n).collect());
                rest = rest.chars().skip(n).collect();
                avail = width;
            }
            cur = rest;
        }
        if !cur.is_empty() || lines.is_empty() {
            lines.push(cur);
        }
        lines
    }

    /// The first line of `text`, cut with "…" to fit.
    pub fn fit(&self, text: &str, width: f32) -> String {
        if self.width(text) <= width {
            return text.to_string();
        }
        let mut s: String = text.to_string();
        while !s.is_empty() && self.width(&format!("{s}…")) > width {
            s.pop();
        }
        format!("{}…", s.trim_end())
    }
}

fn blend(dst: &mut tiny_skia::PremultipliedColorU8, (r, g, b): Rgb, a: f32) {
    if a <= 0. {
        return;
    }
    let inv = 1. - a;
    let mix = |s: u8, d: u8| (s as f32 * a + d as f32 * inv).round().clamp(0., 255.) as u8;
    let na = (a * 255. + dst.alpha() as f32 * inv).round().clamp(0., 255.) as u8;
    let (nr, ng, nb) = (mix(r, dst.red()), mix(g, dst.green()), mix(b, dst.blue()));
    if let Some(c) = tiny_skia::PremultipliedColorU8::from_rgba(nr.min(na), ng.min(na), nb.min(na), na) {
        *dst = c;
    }
}

// ------------------------------------------------------------------ shapes

pub fn color((r, g, b): Rgb, a: f32) -> Color {
    Color::from_rgba8(r, g, b, (a.clamp(0., 1.) * 255.) as u8)
}

pub fn mix(a: Rgb, b: Rgb, t: f32) -> Rgb {
    let m = |x: u8, y: u8| (x as f32 + (y as f32 - x as f32) * t) as u8;
    (m(a.0, b.0), m(a.1, b.1), m(a.2, b.2))
}

pub fn rounded(x: f32, y: f32, w: f32, h: f32, r: f32) -> Option<Path> {
    let r = r.min(w / 2.).min(h / 2.).max(0.);
    let mut pb = PathBuilder::new();
    pb.move_to(x + r, y);
    pb.line_to(x + w - r, y);
    pb.quad_to(x + w, y, x + w, y + r);
    pb.line_to(x + w, y + h - r);
    pb.quad_to(x + w, y + h, x + w - r, y + h);
    pb.line_to(x + r, y + h);
    pb.quad_to(x, y + h, x, y + h - r);
    pb.line_to(x, y + r);
    pb.quad_to(x, y, x + r, y);
    pb.close();
    pb.finish()
}

pub fn fill_round(pix: &mut Pixmap, x: f32, y: f32, w: f32, h: f32, r: f32, c: Rgb, a: f32) {
    if let Some(path) = rounded(x, y, w, h, r) {
        let mut paint = Paint::default();
        paint.set_color(color(c, a));
        paint.anti_alias = true;
        pix.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
    }
}

fn stroke_round(pix: &mut Pixmap, x: f32, y: f32, w: f32, h: f32, r: f32, c: Rgb, a: f32, width: f32) {
    if let Some(path) = rounded(x, y, w, h, r) {
        let mut paint = Paint::default();
        paint.set_color(color(c, a));
        paint.anti_alias = true;
        let stroke = tiny_skia::Stroke { width, ..Default::default() };
        pix.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
    }
}

/// A vertical (or horizontal) gradient over a rounded area.
fn fill_gradient(pix: &mut Pixmap, area: (f32, f32, f32, f32), r: f32, from: (Point, Color), to: (Point, Color)) {
    let (x, y, w, h) = area;
    let Some(path) = rounded(x, y, w, h, r) else { return };
    let Some(shader) =
        LinearGradient::new(from.0, to.0, vec![GradientStop::new(0., from.1), GradientStop::new(1., to.1)], SpreadMode::Pad, Transform::identity())
    else {
        return;
    };
    let paint = Paint { shader, anti_alias: true, ..Default::default() };
    pix.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
}

/// `img` covering `(x, y, w, h)` (cropped to keep its shape), in rounded corners.
fn draw_image(pix: &mut Pixmap, img: &Pixmap, area: (f32, f32, f32, f32), r: f32, opacity: f32) {
    let (x, y, w, h) = area;
    let (iw, ih) = (img.width() as f32, img.height() as f32);
    let s = (w / iw).max(h / ih);
    let (dx, dy) = (x + (w - iw * s) / 2., y + (h - ih * s) / 2.);
    let Some(path) = rounded(x, y, w, h, r) else { return };
    let shader: Shader = Pattern::new(img.as_ref(), SpreadMode::Pad, FilterQuality::Bilinear, opacity, Transform::from_row(s, 0., 0., s, dx, dy));
    let paint = Paint { shader, anti_alias: true, ..Default::default() };
    pix.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
}

/// A soft, blurred copy of the cover: shrunk to a few pixels and drawn big
/// (bilinear filtering does the blur, for almost nothing).
fn blurred(img: &Pixmap) -> Pixmap {
    let mut small = Pixmap::new(8, 8).expect("8x8");
    let s = 8. / img.width().max(img.height()) as f32;
    small.draw_pixmap(0, 0, img.as_ref(), &PixmapPaint { quality: FilterQuality::Bilinear, ..Default::default() }, Transform::from_scale(s, s), None);
    small
}

/// The average color of the cover, kept dark enough for white text.
pub fn cover_color(img: Option<&Pixmap>) -> Rgb {
    let Some(img) = img else { return (58, 46, 122) };
    let (mut r, mut g, mut b, mut n) = (0u64, 0u64, 0u64, 0u64);
    let px = img.pixels();
    let step = (px.len() / 400).max(1);
    for p in px.iter().step_by(step) {
        let c = p.demultiply();
        // The vivid pixels count more than grey ones.
        let w = 1 + (c.red().max(c.green()).max(c.blue()) - c.red().min(c.green()).min(c.blue())) as u64 / 32;
        r += c.red() as u64 * w;
        g += c.green() as u64 * w;
        b += c.blue() as u64 * w;
        n += w;
    }
    let n = n.max(1);
    let c = ((r / n) as u8, (g / n) as u8, (b / n) as u8);
    let m = c.0.max(c.1).max(c.2).max(1) as f32;
    if m > 150. {
        let k = 150. / m;
        ((c.0 as f32 * k) as u8, (c.1 as f32 * k) as u8, (c.2 as f32 * k) as u8)
    } else {
        c
    }
}

/// Decodes a cover (PNG, JPEG) into an image to draw. YouTube's 16:9
/// thumbnails are cut to the square in their middle.
pub fn decode_cover(bytes: &[u8]) -> Option<Pixmap> {
    let img = image::load_from_memory(bytes).ok()?.to_rgba8();
    let (w, h) = img.dimensions();
    let img = if w as f32 > h as f32 * 1.2 { image::imageops::crop_imm(&img, (w - h) / 2, 0, h, h).to_image() } else { img };
    let img = image::imageops::thumbnail(&img, 256.min(img.width()), 256.min(img.height()));
    let mut pix = Pixmap::new(img.width(), img.height())?;
    for (dst, src) in pix.pixels_mut().iter_mut().zip(img.pixels()) {
        let [r, g, b, a] = src.0;
        *dst = tiny_skia::ColorU8::from_rgba(r, g, b, a).premultiply();
    }
    Some(pix)
}

fn placeholder(c: Rgb) -> Pixmap {
    let mut p = Pixmap::new(64, 64).expect("64x64");
    fill_gradient(
        &mut p,
        (0., 0., 64., 64.),
        0.,
        (Point::from_xy(0., 0.), color(mix(c, WHITE, 0.3), 1.)),
        (Point::from_xy(0., 64.), color(mix(c, BLACK, 0.4), 1.)),
    );
    let t = Txt::new(Face::Bold, 30.);
    let w = t.width("♪");
    t.draw(&mut p, (64. - w) / 2., 12., "♪", WHITE, 1.);
    p
}

fn canvas(w: f32, h: f32) -> Pixmap {
    Pixmap::new(w.ceil().max(1.) as u32, h.ceil().max(1.) as u32).expect("a box of a sane size")
}

// ------------------------------------------------------------------ music

/// What the music box shows.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Song {
    pub title: String,
    pub artist: String,
    /// Previous, current and next lines of the lyrics.
    pub lines: Option<(String, String, String)>,
    /// When there are no synced lyrics: why ("Buscando letra…").
    pub note: String,
    /// 0..1 of the track, when known.
    pub progress: Option<f32>,
}

/// Draws the music box in `style` at `scale`.
pub fn music(style: &str, song: &Song, cover: Option<&Pixmap>, scale: f32) -> Pixmap {
    let s = scale.clamp(0.6, 2.0);
    let col = cover_color(cover);
    let (prev, cur, next) = match &song.lines {
        Some((p, c, n)) => (p.as_str(), if c.is_empty() { "♪ ♪ ♪" } else { c.as_str() }, n.as_str()),
        None => ("", "", song.note.as_str()),
    };
    let cover_px = cover.cloned().unwrap_or_else(|| placeholder(col));

    match style {
        "letra" => {
            let (big, small, head) = (Txt::new(Face::Black, 24. * s), Txt::new(Face::Bold, 15. * s), Txt::new(Face::Bold, 12. * s));
            let w = 620. * s;
            let bl = if cur.is_empty() { Vec::new() } else { big.wrap(cur, w, 0.) };
            let sl = if next.is_empty() { Vec::new() } else { small.wrap(next, w, 0.) };
            let h = 10. * s + head.line() + 4. * s + bl.len() as f32 * big.line() + sl.len() as f32 * small.line() + 10. * s;
            let mut p = canvas(w + 12., h);
            let mut y = 6. * s;
            let title = if song.artist.is_empty() { format!("♪  {}", song.title) } else { format!("♪  {}  ·  {}", song.title, song.artist) };
            head.draw_outlined(&mut p, 6., y, &head.fit(&title, w), (225, 220, 255), 1.5);
            y += head.line() + 4. * s;
            for l in &bl {
                big.draw_outlined(&mut p, 6., y, l, WHITE, 2.5 * s);
                y += big.line();
            }
            for l in &sl {
                small.draw_outlined(&mut p, 6., y, l, (205, 202, 220), 1.5);
                y += small.line();
            }
            p
        }
        "compacto" => {
            let w = 400. * s;
            let pad = 14. * s;
            let (ft, fa, fi) = (Txt::new(Face::Bold, 14. * s), Txt::new(Face::Regular, 12. * s), Txt::new(Face::Bold, 22. * s));
            let (fp, fc, fnx) = (Txt::new(Face::Regular, 13. * s), Txt::new(Face::Bold, 17. * s), Txt::new(Face::Regular, 13. * s));
            let tw = w - 2. * pad;
            let lp = if prev.is_empty() { vec![] } else { fp.wrap(prev, tw, 0.) };
            let lc = if cur.is_empty() { vec![] } else { fc.wrap(cur, tw, 0.) };
            let ln = if next.is_empty() { vec![] } else { fnx.wrap(next, tw, 0.) };
            let h = pad + ft.line() + fa.line() + 8. * s + lp.len() as f32 * fp.line() + lc.len() as f32 * fc.line() + ln.len() as f32 * fnx.line() + pad;
            let mut p = canvas(w, h);
            fill_round(&mut p, 0., 0., w, h, 12. * s, BG, 0.92);
            fi.draw(&mut p, pad, pad - 4. * s, "♪", ACCENT, 1.);
            let x = pad + 30. * s;
            ft.draw(&mut p, x, pad, &ft.fit(&song.title, w - x - pad), WHITE, 1.);
            fa.draw(&mut p, x, pad + ft.line(), &fa.fit(&song.artist, w - x - pad), (169, 166, 184), 1.);
            let mut y = pad + ft.line() + fa.line() + 8. * s;
            for (lines, f, c) in [(&lp, fp, (111, 107, 128)), (&lc, fc, WHITE), (&ln, fnx, (140, 136, 158))] {
                for l in lines.iter() {
                    f.draw(&mut p, pad, y, l, c, 1.);
                    y += f.line();
                }
            }
            p
        }
        "degradado" => {
            let w = 460. * s;
            let (pad, a) = (14. * s, 84. * s);
            let (ft, fa) = (Txt::new(Face::Black, 17. * s), Txt::new(Face::Regular, 13. * s));
            let (fc, fnx) = (Txt::new(Face::Bold, 18. * s), Txt::new(Face::Regular, 13. * s));
            let tw = w - 2. * pad;
            let lc = if cur.is_empty() { vec![] } else { fc.wrap(cur, tw, 0.) };
            let ln = if next.is_empty() { vec![] } else { fnx.wrap(next, tw, 0.) };
            let h = pad + a + 12. * s + lc.len() as f32 * fc.line() + ln.len() as f32 * fnx.line() + pad;
            let mut p = canvas(w, h);
            let r = 16. * s;
            // The blurred cover, darkened towards the left and the bottom.
            draw_image(&mut p, &blurred(&cover_px), (0., 0., w, h), r, 1.);
            let dark = mix(col, BLACK, 0.55);
            fill_gradient(&mut p, (0., 0., w, h), r, (Point::from_xy(0., 0.), color(dark, 0.85)), (Point::from_xy(w, 0.), color(dark, 0.35)));
            fill_gradient(
                &mut p,
                (0., 0., w, h),
                r,
                (Point::from_xy(0., h * 0.45), color(mix(dark, BLACK, 0.4), 0.)),
                (Point::from_xy(0., h), color(mix(dark, BLACK, 0.4), 0.8)),
            );
            draw_image(&mut p, &cover_px, (pad, pad, a, a), 10. * s, 1.);
            let x = pad + a + 14. * s;
            ft.draw_shadow(&mut p, x, pad + 8. * s, &ft.fit(&song.title, w - x - pad), WHITE, BLACK, 1.);
            fa.draw_shadow(&mut p, x, pad + 8. * s + ft.line(), &fa.fit(&song.artist, w - x - pad), (225, 222, 235), BLACK, 1.);
            progress(&mut p, x, pad + a - 10. * s, w - x - pad, song.progress, WHITE, (4. * s).max(3.));
            let mut y = pad + a + 12. * s;
            for (lines, f, c) in [(&lc, fc, WHITE), (&ln, fnx, (205, 200, 222))] {
                for l in lines.iter() {
                    f.draw_shadow(&mut p, pad, y, l, c, BLACK, 1.);
                    y += f.line();
                }
            }
            p
        }
        "tarjeta" => {
            let w = 290. * s;
            let pad = 14. * s;
            let (ft, fa) = (Txt::new(Face::Black, 18. * s), Txt::new(Face::Regular, 13. * s));
            let (fc, fnx) = (Txt::new(Face::Bold, 16. * s), Txt::new(Face::Regular, 12. * s));
            let tw = w - 2. * pad;
            let lc = if cur.is_empty() { vec![] } else { fc.wrap(cur, tw, 0.) };
            let ln = if next.is_empty() { vec![] } else { fnx.wrap(next, tw, 0.) };
            let a = w;
            let h = a + 10. * s + lc.len() as f32 * fc.line() + ln.len() as f32 * fnx.line() + 6. * s + pad;
            let mut p = canvas(w, h);
            let r = 16. * s;
            let dark = mix(col, BLACK, 0.6);
            fill_round(&mut p, 0., 0., w, h, r, dark, 0.96);
            draw_image(&mut p, &cover_px, (0., 0., w, a), r, 1.);
            // The cover melts into the card.
            fill_gradient(&mut p, (0., 0., w, a + 1.), 0., (Point::from_xy(0., a * 0.5), color(dark, 0.)), (Point::from_xy(0., a), color(dark, 1.)));
            let y = a - ft.line() - fa.line() - 14. * s;
            ft.draw_shadow(&mut p, pad, y, &ft.fit(&song.title, tw), WHITE, BLACK, 2.);
            fa.draw_shadow(&mut p, pad, y + ft.line(), &fa.fit(&song.artist, tw), (230, 226, 240), BLACK, 1.);
            progress(&mut p, pad, a - 6. * s, tw, song.progress, WHITE, 3.);
            let mut y = a + 10. * s;
            for (lines, f, c) in [(&lc, fc, WHITE), (&ln, fnx, (200, 195, 215))] {
                for l in lines.iter() {
                    f.draw(&mut p, pad, y, l, c, 1.);
                    y += f.line();
                }
            }
            p
        }
        // "portada"
        _ => {
            let w = 420. * s;
            let (pad, a) = (12. * s, 68. * s);
            let (ft, fa) = (Txt::new(Face::Bold, 15. * s), Txt::new(Face::Regular, 12. * s));
            let (fc, fnx) = (Txt::new(Face::Bold, 17. * s), Txt::new(Face::Regular, 13. * s));
            let tw = w - 2. * pad;
            let lc = if cur.is_empty() { vec![] } else { fc.wrap(cur, tw, 0.) };
            let ln = if next.is_empty() { vec![] } else { fnx.wrap(next, tw, 0.) };
            let h = pad + a + 10. * s + lc.len() as f32 * fc.line() + ln.len() as f32 * fnx.line() + 10. * s + pad;
            let mut p = canvas(w, h);
            fill_round(&mut p, 0., 0., w, h, 14. * s, BG, 0.94);
            fill_round(&mut p, 0., 0., w, 4. * s, 2. * s, mix(col, WHITE, 0.25), 1.);
            draw_image(&mut p, &cover_px, (pad, pad, a, a), 9. * s, 1.);
            let x = pad + a + 12. * s;
            let mut y0 = pad + (a - ft.line() - fa.line() - 10. * s) / 2.;
            ft.draw(&mut p, x, y0, &ft.fit(&song.title, w - x - pad), WHITE, 1.);
            y0 += ft.line();
            fa.draw(&mut p, x, y0, &fa.fit(&song.artist, w - x - pad), (175, 170, 192), 1.);
            y0 += fa.line();
            progress(&mut p, x, y0 + 6. * s, w - x - pad, song.progress, mix(col, WHITE, 0.55), 3.);
            let mut y = pad + a + 10. * s;
            for (lines, f, c) in [(&lc, fc, WHITE), (&ln, fnx, (140, 136, 158))] {
                for l in lines.iter() {
                    f.draw(&mut p, pad, y, l, c, 1.);
                    y += f.line();
                }
            }
            p
        }
    }
}

fn progress(p: &mut Pixmap, x: f32, y: f32, w: f32, t: Option<f32>, fg: Rgb, h: f32) {
    let Some(t) = t else { return };
    fill_round(p, x, y, w, h, h / 2., WHITE, 0.25);
    let t = t.clamp(0., 1.);
    if t > 0. {
        fill_round(p, x, y, (w * t).max(h), h, h / 2., fg, 1.);
    }
}

// ------------------------------------------------------------------ chat

/// A chat message as the box shows it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Message {
    pub name: String,
    /// `#RRGGBB` from Twitch, may be empty.
    pub color: String,
    pub text: String,
}

fn hex(c: &str) -> Rgb {
    let c = c.trim_start_matches('#');
    if c.len() == 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (u8::from_str_radix(&c[0..2], 16), u8::from_str_radix(&c[2..4], 16), u8::from_str_radix(&c[4..6], 16)) {
            return (r, g, b);
        }
    }
    (170, 160, 255)
}

/// Twitch colors too dark to read on a dark box are lightened.
fn readable(c: Rgb) -> Rgb {
    let lum = 0.299 * c.0 as f32 + 0.587 * c.1 as f32 + 0.114 * c.2 as f32;
    if lum < 95. {
        mix(c, WHITE, (95. - lum) / 255. + 0.35)
    } else {
        c
    }
}

/// Draws the chat box in `style` at `scale`; `title` heads it.
pub fn chat(style: &str, title: &str, msgs: &[Message], scale: f32) -> Pixmap {
    let s = scale.clamp(0.6, 2.0);
    let waiting = [Message { name: String::new(), color: String::new(), text: "Esperando mensajes…".into() }];
    let msgs = if msgs.is_empty() { &waiting[..] } else { msgs };

    if style == "minecraft" {
        let f = Txt::new(Face::Pixel, 15. * s);
        let w = 400. * s;
        let pad = 4. * s;
        let step = (f.size * 1.35).round();
        let mut rows: Vec<Vec<(String, Rgb)>> = vec![vec![(format!("[Twitch] {}", title.trim_start_matches("TWITCH · ")), (255, 170, 0))]];
        for m in msgs {
            if m.name.is_empty() {
                rows.push(vec![(m.text.clone(), (170, 170, 170))]);
                continue;
            }
            let pre = format!("<{}> ", m.name);
            let lines = f.wrap(&m.text, w - 2. * pad, f.width(&pre));
            rows.push(vec![(pre, readable(hex(&m.color))), (lines[0].clone(), WHITE)]);
            rows.extend(lines[1..].iter().map(|l| vec![(l.clone(), WHITE)]));
        }
        let h = rows.len() as f32 * step + pad;
        let mut p = canvas(w, h);
        let mut y = 0.;
        for row in rows {
            fill_round(&mut p, 0., y, w, step, 0., BLACK, 0.5);
            let mut x = pad;
            for (t, c) in row {
                // Minecraft's shadow: the same color at a quarter.
                let shadow = (c.0 / 4, c.1 / 4, c.2 / 4);
                x = f.draw_shadow(&mut p, x, y + 2. * s, &t, c, shadow, (2. * s).max(1.));
            }
            y += step;
        }
        return p;
    }

    let (fname, ftext, fhead) = (Txt::new(Face::Bold, 14. * s), Txt::new(Face::Regular, 14. * s), Txt::new(Face::Bold, 11. * s));
    let line = fname.line().max(ftext.line());

    if matches!(style, "burbujas" | "tarjetas") {
        let w = 380. * s;
        let pad = 10. * s;
        let gap = 6. * s;
        let card = style == "tarjetas";
        let bar = if card { 6. * s } else { 0. };
        let blocks: Vec<(&Message, Vec<String>, f32, f32)> = msgs
            .iter()
            .map(|m| {
                let lines = ftext.wrap(&m.text, w - 2. * pad - bar, 0.);
                let name_h = if m.name.is_empty() { 0. } else { fname.line() };
                let h = pad + name_h + lines.len() as f32 * ftext.line() + pad - 3. * s;
                let width = if card {
                    w
                } else {
                    let widest = lines.iter().map(|l| ftext.width(l)).fold(fname.width(&m.name), f32::max);
                    (widest + 2. * pad + 2.).min(w)
                };
                (m, lines, h, width)
            })
            .collect();
        let head_h = fhead.line() + 10. * s;
        let h = head_h + blocks.iter().map(|b| b.2 + gap).sum::<f32>();
        let mut p = canvas(w, h);
        let hw = fhead.width(title) + 20. * s;
        fill_round(&mut p, 0., 0., hw, head_h - 4. * s, 8. * s, (58, 47, 122), 0.95);
        fhead.draw(&mut p, 10. * s, 2. * s, title, WHITE, 1.);
        let mut y = head_h + gap / 2.;
        for (m, lines, bh, bw) in blocks {
            let ncol = readable(hex(&m.color));
            if card {
                fill_round(&mut p, 0., y, bw, bh, 8. * s, (24, 22, 33), 0.93);
                fill_round(&mut p, 0., y, 5. * s, bh, 3. * s, ncol, 1.);
            } else {
                fill_round(&mut p, 0., y, bw, bh, 13. * s, (28, 26, 38), 0.93);
            }
            let x = pad + bar;
            let mut yy = y + pad - 3. * s;
            if !m.name.is_empty() {
                fname.draw(&mut p, x, yy, &m.name, ncol, 1.);
                yy += fname.line();
            }
            for l in &lines {
                ftext.draw(&mut p, x, yy, l, if m.name.is_empty() { (150, 146, 170) } else { (238, 236, 246) }, 1.);
                yy += ftext.line();
            }
            y += bh + gap;
        }
        return p;
    }

    // clasico, neon, minimal: name and message on the same line, like Twitch.
    let w = 380. * s;
    let minimal = style == "minimal";
    let neon = style == "neon";
    let pad = if minimal { 4. * s } else { 12. * s };
    let tw = w - 2. * pad;
    let gap = 5. * s;
    let laid: Vec<(&Message, Vec<String>, f32)> = msgs
        .iter()
        .map(|m| {
            let indent = if m.name.is_empty() { 0. } else { fname.width(&format!("{}  ", m.name)) };
            (m, ftext.wrap(&m.text, tw, indent), indent)
        })
        .collect();
    let h = pad + fhead.line() + 6. * s + laid.iter().map(|(_, l, _)| l.len() as f32 * line + gap).sum::<f32>() + pad - gap;
    let mut p = canvas(w + 4., h + 4.);
    let (hcol, tcol) = if neon {
        fill_round(&mut p, 2., 2., w, h, 14. * s, (10, 8, 18), 0.94);
        // A soft glow inside the border, then the border.
        for i in 1..=4 {
            let k = i as f32 * 2. * s;
            stroke_round(&mut p, 2. + k, 2. + k, w - 2. * k, h - 2. * k, (14. * s - k).max(2.), (150, 90, 255), 0.18 / i as f32, 3. * s);
        }
        stroke_round(&mut p, 3., 3., w - 2., h - 2., 14. * s, (196, 160, 255), 1., (2. * s).max(1.));
        ((230, 200, 255), (232, 228, 255))
    } else if minimal {
        ((225, 220, 255), WHITE)
    } else {
        fill_round(&mut p, 2., 2., w, h, 12. * s, BG, 0.9);
        (ACCENT, (236, 234, 246))
    };
    let head = title.to_uppercase();
    if minimal {
        fhead.draw_outlined(&mut p, pad + 2., pad + 2., &head, hcol, 1.5);
    } else {
        fhead.draw(&mut p, pad + 2., pad + 2., &head, hcol, 1.);
    }
    let mut y = pad + 2. + fhead.line() + 6. * s;
    for (m, lines, indent) in laid {
        let ncol = readable(hex(&m.color));
        let x = pad + 2.;
        if !m.name.is_empty() {
            if neon {
                // The name glows in the user's color.
                for (dx, dy) in [(-1.5, 0.), (1.5, 0.), (0., -1.5), (0., 1.5)] {
                    fname.draw(&mut p, x + dx * s, y + dy * s, &m.name, ncol, 0.25);
                }
            }
            if minimal {
                fname.draw_outlined(&mut p, x, y, &m.name, ncol, 1.5);
            } else {
                fname.draw(&mut p, x, y, &m.name, ncol, 1.);
            }
        }
        let text_col = if m.name.is_empty() { (150, 146, 170) } else { tcol };
        for (i, l) in lines.iter().enumerate() {
            let lx = if i == 0 { x + indent } else { x };
            if minimal {
                ftext.draw_outlined(&mut p, lx, y, l, text_col, 1.5);
            } else {
                ftext.draw(&mut p, lx, y, l, text_col, 1.);
            }
            y += line;
        }
        y += gap;
    }
    p
}

/// A dashed border and a hint over a box, while it is being moved.
pub fn move_frame(img: &Pixmap) -> Pixmap {
    let hint = "Arrastra para moverlo · rueda: tamaño · doble clic: listo";
    let f = Txt::new(Face::Bold, 12.);
    let tw = f.width(hint) + 20.;
    let w = (img.width() as f32).max(tw) + 8.;
    let h = img.height() as f32 + 42.;
    let mut p = canvas(w, h);
    fill_round(&mut p, 0., 0., w, img.height() as f32 + 8., 6., (12, 10, 20), 0.6);
    p.draw_pixmap(4, 4, img.as_ref(), &PixmapPaint::default(), Transform::identity(), None);
    let mut x = 0.;
    while x < w {
        fill_round(&mut p, x, 0., 6., 3., 0., ACCENT, 1.);
        fill_round(&mut p, x, img.height() as f32 + 5., 6., 3., 0., ACCENT, 1.);
        x += 12.;
    }
    fill_round(&mut p, 4., img.height() as f32 + 12., tw, 26., 6., (58, 47, 122), 1.);
    f.draw(&mut p, 14., img.height() as f32 + 16., hint, WHITE, 1.);
    p
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_style_draws() {
        let song = Song {
            title: "Canción".into(),
            artist: "Artista".into(),
            lines: Some(("antes".into(), "ahora suena esto 😀".into(), "después".into())),
            note: String::new(),
            progress: Some(0.3),
        };
        for (id, _) in MUSIC_STYLES {
            let p = music(id, &song, None, 1.);
            assert!(p.width() > 50 && p.height() > 20, "{id}");
        }
        let msgs = vec![
            Message { name: "nova".into(), color: "#9b8cff".into(), text: "hola chat".into() },
            Message { name: "x".into(), color: "".into(), text: "a".repeat(300) },
        ];
        for (id, _) in CHAT_STYLES {
            for scale in [0.6, 1., 2.] {
                let p = chat(id, "TWITCH · canal", &msgs, scale);
                assert!(p.width() > 50 && p.height() > 20, "{id}");
            }
            assert!(chat(id, "TWITCH · canal", &[], 1.).height() > 10);
        }
    }

    #[test]
    fn long_words_are_cut_to_the_line() {
        let t = Txt::new(Face::Regular, 14.);
        let lines = t.wrap(&"x".repeat(200), 100., 0.);
        assert!(lines.len() > 1);
        assert!(lines.iter().all(|l| t.width(l) <= 101.));
    }
}
