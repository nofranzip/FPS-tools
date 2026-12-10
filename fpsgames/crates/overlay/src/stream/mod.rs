//! FPSgames' music mode (the song playing, its cover and its lyrics) and
//! stream mode (a Twitch chat) over the game, each in several styles, any
//! size, in a corner or wherever it is dragged.
//!
//! [`render`] draws the boxes (on every system, so they can be tested and
//! previewed), [`lyrics`] asks LRCLIB, [`twitch`] reads a chat; on Windows
//! [`window`] shows a box over the game and [`service`] runs them.

pub mod lyrics;
pub mod render;
#[cfg(windows)]
pub mod service;
pub mod twitch;
#[cfg(windows)]
pub mod window;
