fn main() {
    if std::path::Path::new("ui/app.slint").exists() {
        slint_build::compile("ui/app.slint").unwrap();
    }
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut r = winresource::WindowsResource::new();
        r.set_icon_with_id("assets/fpsvoice.ico", "1");
        r.set("ProductName", "FPS Voice").set("FileDescription", "FPS Voice").set("LegalCopyright", "GPL-3.0");
        r.compile().unwrap();
    }
}
