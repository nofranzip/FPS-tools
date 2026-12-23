//! What FPSgames' replay needs from Windows to record with FFmpeg:
//!
//! - [`outputs`]: the monitors of the main graphics card in DXGI's order,
//!   which is the `output_idx` of FFmpeg's `ddagrab` (Desktop Duplication);
//! - [`gpu_vendor`]: whose card it is, to pick NVENC, AMF or Quick Sync;
//! - [`window_output`]: the monitor a window is on;
//! - [`Loopback`]: what the PC plays (WASAPI loopback of the default output,
//!   no driver, no "Stereo Mix"), written to a named pipe FFmpeg reads. When
//!   nothing plays Windows sends nothing, so silence is written in its place
//!   and the sound stays in step with the video.
//!
//! Nothing here opens the game's process: the screen and the sound are taken
//! from Windows, not from the game, so anti-cheats have nothing to object to.

use std::fs::File;
use std::io::{self, Write};
use std::os::windows::io::FromRawHandle;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use windows::core::GUID;
use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIAdapter1, IDXGIFactory1};
use windows::Win32::Media::Audio::{
    eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_SHAREMODE_SHARED,
    AUDCLNT_STREAMFLAGS_LOOPBACK, WAVEFORMATEX, WAVEFORMATEXTENSIBLE,
};
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED};
use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;
use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITORINFOEXW, MONITOR_DEFAULTTONEAREST};
use windows_sys::Win32::Storage::FileSystem::PIPE_ACCESS_OUTBOUND;
use windows_sys::Win32::System::Pipes::{ConnectNamedPipe, CreateNamedPipeW, PIPE_TYPE_BYTE, PIPE_WAIT};

use crate::com::Com;

/// A monitor FFmpeg can record.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Output {
    /// `DISPLAY1` (Windows' `\\.\DISPLAY1` without the prefix).
    pub name: String,
    /// Its place among the card's monitors: `ddagrab`'s `output_idx`.
    pub index: u32,
    pub width: u32,
    pub height: u32,
}

fn wide_name(raw: &[u16]) -> String {
    let end = raw.iter().position(|&c| c == 0).unwrap_or(raw.len());
    let name = String::from_utf16_lossy(&raw[..end]);
    name.trim_start_matches(r"\\.\").to_string()
}

fn first_adapter() -> Option<IDXGIAdapter1> {
    // SAFETY: plain DXGI enumeration; the objects are released when dropped.
    unsafe {
        let factory: IDXGIFactory1 = CreateDXGIFactory1().ok()?;
        factory.EnumAdapters1(0).ok()
    }
}

/// The monitors of the first graphics card (the one `ddagrab` uses), in its
/// order. Empty when DXGI cannot be asked.
pub fn outputs() -> Vec<Output> {
    let Some(adapter) = first_adapter() else { return Vec::new() };
    let mut out = Vec::new();
    for index in 0u32.. {
        // SAFETY: a valid adapter; DXGI_ERROR_NOT_FOUND ends the list.
        let Ok(output) = (unsafe { adapter.EnumOutputs(index) }) else { break };
        // SAFETY: a valid output.
        let Ok(desc) = (unsafe { output.GetDesc() }) else { continue };
        if !desc.AttachedToDesktop.as_bool() {
            continue;
        }
        let r = desc.DesktopCoordinates;
        out.push(Output {
            name: wide_name(&desc.DeviceName),
            index,
            width: (r.right - r.left).unsigned_abs(),
            height: (r.bottom - r.top).unsigned_abs(),
        });
    }
    out
}

/// PCI vendor id of the first card: 0x10DE NVIDIA, 0x1002 AMD, 0x8086 Intel.
pub fn gpu_vendor() -> Option<u32> {
    let adapter = first_adapter()?;
    // SAFETY: a valid adapter.
    unsafe { adapter.GetDesc1() }.ok().map(|d| d.VendorId)
}

/// The monitor (`DISPLAY1`) the window `hwnd` is on.
pub fn window_output(hwnd: isize) -> Option<String> {
    // SAFETY: any window handle; a gone window gives the nearest monitor.
    unsafe {
        let monitor = MonitorFromWindow(hwnd as _, MONITOR_DEFAULTTONEAREST);
        if monitor.is_null() {
            return None;
        }
        let mut info: MONITORINFOEXW = std::mem::zeroed();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if GetMonitorInfoW(monitor, &mut info as *mut MONITORINFOEXW as *mut MONITORINFO) == 0 {
            return None;
        }
        Some(wide_name(&info.szDevice))
    }
}

/// The sound format FFmpeg is told to read from the pipe.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AudioFormat {
    /// FFmpeg's raw format: `f32le`, `s16le`, `s24le` or `s32le`.
    pub sample: &'static str,
    pub rate: u32,
    pub channels: u16,
    /// Bytes per frame (all channels).
    pub block: u16,
}

/// `KSDATAFORMAT_SUBTYPE_IEEE_FLOAT`.
const SUBTYPE_FLOAT: GUID = GUID::from_u128(0x00000003_0000_0010_8000_00aa00389b71);
const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;
/// `AUDCLNT_BUFFERFLAGS_SILENT`.
const SILENT: u32 = 2;

/// # Safety
/// `fmt` points to a valid `WAVEFORMATEX` (and the extensible one when it says so).
unsafe fn read_format(fmt: *const WAVEFORMATEX) -> Option<AudioFormat> {
    let f = std::ptr::read_unaligned(fmt);
    let tag = f.wFormatTag;
    let bits = f.wBitsPerSample;
    let float = match tag {
        WAVE_FORMAT_IEEE_FLOAT => true,
        WAVE_FORMAT_EXTENSIBLE => {
            let ext = std::ptr::read_unaligned(fmt as *const WAVEFORMATEXTENSIBLE);
            let sub = ext.SubFormat;
            sub == SUBTYPE_FLOAT
        }
        _ => false,
    };
    let sample = match (float, bits) {
        (true, 32) => "f32le",
        (false, 16) => "s16le",
        (false, 24) => "s24le",
        (false, 32) => "s32le",
        _ => return None,
    };
    Some(AudioFormat { sample, rate: f.nSamplesPerSec, channels: f.nChannels, block: f.nBlockAlign })
}

/// The PC's sound going into a named pipe until FFmpeg closes it or
/// [`Loopback::stop`].
pub struct Loopback {
    pipe: String,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Loopback {
    /// Creates the pipe `\\.\pipe\<name>` and starts listening to the
    /// default output; returns once the format is known (FFmpeg needs it on
    /// its command line) and the pipe waits for FFmpeg.
    pub fn start(name: &str) -> io::Result<(Loopback, AudioFormat)> {
        let pipe = format!(r"\\.\pipe\{name}");
        let wide: Vec<u16> = pipe.encode_utf16().chain(std::iter::once(0)).collect();
        // SAFETY: a NUL-terminated name; outbound byte pipe, one client.
        let handle = unsafe { CreateNamedPipeW(wide.as_ptr(), PIPE_ACCESS_OUTBOUND, PIPE_TYPE_BYTE | PIPE_WAIT, 1, 1 << 20, 0, 0, std::ptr::null()) };
        if handle == INVALID_HANDLE_VALUE || handle.is_null() {
            return Err(io::Error::last_os_error());
        }
        let raw = handle as usize;
        let stop = Arc::new(AtomicBool::new(false));
        let (tx, rx) = mpsc::channel::<io::Result<AudioFormat>>();
        let stop_t = stop.clone();
        let thread = std::thread::Builder::new().name("replay-loopback".into()).spawn(move || {
            // SAFETY: the pipe handle created above, owned by this thread from now on.
            let file = unsafe { File::from_raw_handle(raw as _) };
            capture(file, raw, &stop_t, tx);
        })?;
        match rx.recv_timeout(Duration::from_secs(10)) {
            Ok(Ok(format)) => Ok((Loopback { pipe, stop, thread: Some(thread) }, format)),
            Ok(Err(e)) => {
                stop.store(true, Ordering::Relaxed);
                let _ = thread.join();
                Err(e)
            }
            Err(_) => {
                stop.store(true, Ordering::Relaxed);
                Err(io::Error::other("the sound device did not answer"))
            }
        }
    }

    /// Stops it and waits for its thread.
    pub fn stop(mut self) {
        self.end();
    }

    fn end(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        // Still waiting for FFmpeg (it never opened the pipe): connect to it
        // ourselves so the wait ends.
        let _ = std::fs::OpenOptions::new().read(true).open(&self.pipe);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

impl Drop for Loopback {
    fn drop(&mut self) {
        self.end();
    }
}

fn capture(mut pipe: File, raw: usize, stop: &AtomicBool, ready: mpsc::Sender<io::Result<AudioFormat>>) {
    let _com = Com::init(COINIT_MULTITHREADED);
    // SAFETY: COM is up on this thread; every interface stays on it.
    let opened = unsafe { open_loopback() };
    let (client, capture_client, format) = match opened {
        Ok(v) => v,
        Err(e) => {
            let _ = ready.send(Err(io::Error::other(e)));
            return;
        }
    };
    let _ = ready.send(Ok(format));
    // SAFETY: the pipe created by `Loopback::start`; blocks until FFmpeg opens it.
    let connected = unsafe { ConnectNamedPipe(raw as _, std::ptr::null_mut()) } != 0
        || io::Error::last_os_error().raw_os_error() == Some(535); // ERROR_PIPE_CONNECTED
    if !connected || stop.load(Ordering::Relaxed) {
        return;
    }
    // SAFETY: an initialized client.
    if let Err(e) = unsafe { client.Start() } {
        log::warn!("replay: the sound could not start: {e}");
        return;
    }
    let block = usize::from(format.block);
    let rate = u64::from(format.rate);
    let started = Instant::now();
    let mut frames_written: u64 = 0;
    let mut silence = Vec::new();
    'outer: while !stop.load(Ordering::Relaxed) {
        loop {
            // SAFETY: a started capture client.
            let packet = match unsafe { capture_client.GetNextPacketSize() } {
                Ok(n) => n,
                Err(_) => break 'outer,
            };
            if packet == 0 {
                break;
            }
            let mut data: *mut u8 = std::ptr::null_mut();
            let mut frames = 0u32;
            let mut flags = 0u32;
            // SAFETY: out pointers to locals; released below.
            if unsafe { capture_client.GetBuffer(&mut data, &mut frames, &mut flags, None, None) }.is_err() {
                break 'outer;
            }
            let bytes = frames as usize * block;
            let result = if flags & SILENT != 0 || data.is_null() {
                silence.resize(bytes, 0);
                pipe.write_all(&silence)
            } else {
                // SAFETY: Windows gives `frames` frames of `block` bytes at `data` until ReleaseBuffer.
                pipe.write_all(unsafe { std::slice::from_raw_parts(data, bytes) })
            };
            // SAFETY: the buffer taken above.
            let _ = unsafe { capture_client.ReleaseBuffer(frames) };
            if result.is_err() {
                break 'outer; // FFmpeg ended
            }
            frames_written += u64::from(frames);
        }
        // Nothing plays: Windows sends nothing, so keep the time with silence.
        let due = started.elapsed().as_millis() as u64 * rate / 1000;
        if due > frames_written + rate / 25 {
            let missing = (due - frames_written) as usize;
            silence.resize(missing * block, 0);
            if pipe.write_all(&silence).is_err() {
                break;
            }
            frames_written += missing as u64;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    // SAFETY: a started client.
    let _ = unsafe { client.Stop() };
    let _ = pipe.flush();
}

/// # Safety
/// COM must be initialized on this thread.
unsafe fn open_loopback() -> Result<(IAudioClient, IAudioCaptureClient, AudioFormat), String> {
    let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
    let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).map_err(|e| format!("no sound output: {e}"))?;
    let client: IAudioClient = device.Activate(CLSCTX_ALL, None).map_err(|e| e.to_string())?;
    let mix = client.GetMixFormat().map_err(|e| e.to_string())?;
    let format = read_format(mix);
    // 200 ms of buffer, in 100 ns units.
    let init = client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 2_000_000, 0, mix, None);
    CoTaskMemFree(Some(mix as *const _));
    init.map_err(|e| e.to_string())?;
    let format = format.ok_or_else(|| "unsupported sound format".to_string())?;
    let capture: IAudioCaptureClient = client.GetService().map_err(|e| e.to_string())?;
    Ok((client, capture, format))
}

/// FPSgames steps aside while a game runs: its own process goes to "below
/// normal" priority and asks Windows to run it on the efficient cores at a
/// low clock (EcoQoS / execution-speed throttling), so the game gets the
/// CPU. `false` puts it back. Only FPSgames' own process: the game's is never
/// touched.
pub fn launcher_steps_aside(on: bool) {
    use windows_sys::Win32::System::Threading::{
        GetCurrentProcess, ProcessPowerThrottling, SetPriorityClass, SetProcessInformation, BELOW_NORMAL_PRIORITY_CLASS, NORMAL_PRIORITY_CLASS,
        PROCESS_POWER_THROTTLING_CURRENT_VERSION, PROCESS_POWER_THROTTLING_EXECUTION_SPEED, PROCESS_POWER_THROTTLING_STATE,
    };
    // SAFETY: our own process' pseudo-handle and a local struct.
    unsafe {
        let me = GetCurrentProcess();
        SetPriorityClass(me, if on { BELOW_NORMAL_PRIORITY_CLASS } else { NORMAL_PRIORITY_CLASS });
        let state = PROCESS_POWER_THROTTLING_STATE {
            Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
            ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
            StateMask: if on { PROCESS_POWER_THROTTLING_EXECUTION_SPEED } else { 0 },
        };
        SetProcessInformation(
            me,
            ProcessPowerThrottling,
            &state as *const _ as *const core::ffi::c_void,
            std::mem::size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
        );
    }
}
