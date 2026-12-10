//! Backend of the in-game overlay (the panel the Guide button opens over a
//! game launched by FPSgames): controller input with grabs, system audio,
//! controller status, media players and the replay buffer. No GPUI; the app draws the
//! overlay.

pub mod audio;
pub mod controller;
// FPSgames: the FPS counter (PresentMon) on Windows.
#[cfg(windows)]
pub mod fps;
pub mod game_window;
pub mod gamescope;
pub mod input;
pub mod mangohud;
pub mod media;
mod procs;
pub mod replay;
// FPSgames: music and chat boxes over the game.
pub mod stream;
