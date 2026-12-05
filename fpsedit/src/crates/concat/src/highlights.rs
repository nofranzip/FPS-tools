// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Nova_323 (FPSedit)

//! The window's half of "Destacados de directo" (the work is
//! `concat_host::highlights`): a link in, a search on a thread of its own,
//! and the clips it cut listed, to bring into the project or open.

use std::path::PathBuf;
use std::rc::Rc;

use concat_host::highlights::{self, Request};
use slint::{ComponentHandle, Model, ModelRc, VecModel};

use crate::panes::Msg;
use crate::panes::media_bin::MediaMsg;
use crate::ui::{App, FpsHighlights, HighlightRow};

/// Where the runs go: Videos\FPSedit Destacados.
fn out_root() -> PathBuf {
    let home = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let videos = home.join("Videos");
    let base = if videos.is_dir() { videos } else { home };
    base.join("FPSedit Destacados")
}

/// Brings files into the open project's bin.
fn import(paths: Vec<PathBuf>) {
    let paths: Vec<PathBuf> = paths.into_iter().filter(|p| p.is_file()).collect();
    if paths.is_empty() {
        return;
    }
    crate::host::on_ui(move |studio, _, _| {
        if studio.session.is_some() {
            studio.handle(Msg::Media(MediaMsg::Import(paths)));
        } else {
            // From the launch screen: a project made of them.
            studio.handle(Msg::Start(crate::panes::start::StartMsg::QuickCreate(paths)));
        }
    });
}

fn rows(app: &App) -> Vec<HighlightRow> {
    let model = app.global::<FpsHighlights>().get_results();
    (0..model.row_count()).filter_map(|i| model.row_data(i)).collect()
}

/// Connects the panel.
pub fn wire(app: &App) {
    let global = app.global::<FpsHighlights>();
    let results: Rc<VecModel<HighlightRow>> = Rc::new(VecModel::default());
    global.set_results(ModelRc::from(results.clone()));
    global.set_count(10);
    global.set_vertical(true);

    let weak = app.as_weak();
    global.on_start(move || {
        let Some(app) = weak.upgrade() else { return };
        let global = app.global::<FpsHighlights>();
        if global.get_busy() {
            return;
        }
        let request = Request {
            url: global.get_url().trim().to_owned(),
            count: global.get_count().clamp(1, 50) as usize,
            vertical: global.get_vertical(),
            out_root: out_root(),
        };
        results.set_vec(Vec::new());
        global.set_busy(true);
        global.set_error("".into());
        global.set_folder("".into());
        global.set_progress(0.0);
        global.set_status("Preparando…".into());
        let weak = app.as_weak();
        std::thread::spawn(move || {
            let say = {
                let weak = weak.clone();
                move |text: &str, done: Option<f32>| {
                    let text = text.to_owned();
                    let _ = weak.upgrade_in_event_loop(move |app| {
                        let global = app.global::<FpsHighlights>();
                        global.set_status(text.into());
                        if let Some(done) = done {
                            global.set_progress(done);
                        }
                    });
                }
            };
            let found = highlights::find(&request, &say);
            let _ = weak.upgrade_in_event_loop(move |app| {
                let global = app.global::<FpsHighlights>();
                global.set_busy(false);
                match found {
                    Ok(found) => {
                        global.set_folder(found.folder.to_string_lossy().to_string().into());
                        global.set_status(
                            format!("{} momentos encontrados.", found.highlights.len()).into(),
                        );
                        let list: Vec<HighlightRow> = found
                            .highlights
                            .iter()
                            .map(|h| HighlightRow {
                                time: format!(
                                    "{} – {}",
                                    highlights::clock(h.start),
                                    highlights::clock(h.end)
                                )
                                .into(),
                                score: h.score.round() as i32,
                                reason: h.reason.clone().into(),
                                file: h
                                    .file
                                    .as_ref()
                                    .map(|p| p.to_string_lossy().to_string())
                                    .unwrap_or_default()
                                    .into(),
                                vertical_file: h
                                    .vertical
                                    .as_ref()
                                    .map(|p| p.to_string_lossy().to_string())
                                    .unwrap_or_default()
                                    .into(),
                            })
                            .collect();
                        let model = global.get_results();
                        if let Some(model) = model.as_any().downcast_ref::<VecModel<HighlightRow>>() {
                            model.set_vec(list);
                        }
                    }
                    Err(error) => {
                        global.set_status("".into());
                        global.set_error(error.into());
                    }
                }
            });
        });
    });

    let weak = app.as_weak();
    global.on_import_one(move |index| {
        let Some(app) = weak.upgrade() else { return };
        if let Some(row) = rows(&app).get(index.max(0) as usize) {
            let mut paths = vec![PathBuf::from(row.file.as_str())];
            if !row.vertical_file.is_empty() {
                paths.push(PathBuf::from(row.vertical_file.as_str()));
            }
            import(paths);
        }
    });
    let weak = app.as_weak();
    global.on_import_all(move || {
        let Some(app) = weak.upgrade() else { return };
        import(rows(&app).iter().map(|row| PathBuf::from(row.file.as_str())).collect());
    });
    let weak = app.as_weak();
    global.on_open_folder(move || {
        let Some(app) = weak.upgrade() else { return };
        let folder = app.global::<FpsHighlights>().get_folder();
        let folder = if folder.is_empty() {
            let root = out_root();
            let _ = std::fs::create_dir_all(&root);
            root.to_string_lossy().to_string()
        } else {
            folder.to_string()
        };
        if let Err(error) = opener::open(&folder) {
            log::warn!("highlights: could not open {folder}: {error}");
        }
    });
}
