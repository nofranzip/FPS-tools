//! Cadena de estudio para la voz, tomada de ClearMIC Pro (MIT, ver licenses/).
//!
//! Zero-allocation real-time broadcast studio DSP chain in pure Rust.
//! Features:
//!   - Input Gain + Low-Cut HPF + 50/60Hz Electric Hum Notch Killer (x3 harmonics)
//!   - 4-Band Studio Parametric EQ (Warmth, De-Mud, Clarity, Air) + Fizz Guard LPF
//!   - Analog Tube Warmth / Subtle Harmonic Exciter (SM7B-like vocal body)
//!   - Dual-Band Dynamic De-Harsh / De-Esser (tames 5.8 kHz sibilance + 2.85 kHz harshness)
//!   - Smart Room De-Reverb (envelope-tail echo attenuator)
//!   - Smart Noise Gate / Soft Downward Expander with hysteresis & VAD assist
//!   - Speech-Only Auto-Gain Broadcast Leveler (targets -18.5 dBFS active speech RMS)
//!   - Opto Vocal Compressor + True-Peak Soft-Knee Limiter (-1.0 dBFS)

use std::f64::consts::PI;

const BLOCK_SIZE: usize = 1024;

/// Lo que se puede ajustar del estudio. Se copia entero al hilo de audio.
#[derive(Clone, Copy, Debug)]
pub struct AppSettings {
    pub input_gain_db: f32,
    pub output_gain_db: f32,
    pub low_cut_hz: f32,
    pub hum: u8, // 0, 50 o 60 Hz
    pub declick: f32,
    pub warmth_db: f32,
    pub demud_db: f32,
    pub clarity_db: f32,
    pub air_db: f32,
    pub warmth_drive: f32,
    pub deharsh: f32,
    pub dereverb: f32,
    pub gate_enabled: bool,
    pub gate_threshold_db: f32,
    pub auto_gain_enabled: bool,
    pub compressor: f32,
    pub limiter_enabled: bool,
}

#[inline]
pub fn db_to_lin(db: f32) -> f32 {
    10.0_f32.powf(db / 20.0)
}

#[inline]
pub fn lin_to_db(val: f32) -> f32 {
    if val <= 1e-9 {
        -90.0
    } else {
        (20.0 * val.log10()).max(-90.0)
    }
}

#[derive(Clone, Copy)]
struct Biquad {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    z1: f64,
    z2: f64,
}

impl Biquad {
    fn identity() -> Self {
        Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            z1: 0.0,
            z2: 0.0,
        }
    }

    fn set_coeffs(&mut self, b0: f64, b1: f64, b2: f64, a0: f64, a1: f64, a2: f64) {
        self.b0 = b0 / a0;
        self.b1 = b1 / a0;
        self.b2 = b2 / a0;
        self.a1 = a1 / a0;
        self.a2 = a2 / a0;
    }

    fn reset(&mut self) {
        self.z1 = 0.0;
        self.z2 = 0.0;
    }

    fn highpass(fc: f64, q: f64, sr: f64) -> Self {
        let mut f = Self::identity();
        let w0 = 2.0 * PI * fc / sr;
        let cw = w0.cos();
        let alpha = w0.sin() / (2.0 * q);
        f.set_coeffs(
            (1.0 + cw) * 0.5,
            -(1.0 + cw),
            (1.0 + cw) * 0.5,
            1.0 + alpha,
            -2.0 * cw,
            1.0 - alpha,
        );
        f
    }

    fn lowpass(fc: f64, q: f64, sr: f64) -> Self {
        let mut f = Self::identity();
        let w0 = 2.0 * PI * fc / sr;
        let cw = w0.cos();
        let alpha = w0.sin() / (2.0 * q);
        f.set_coeffs(
            (1.0 - cw) * 0.5,
            1.0 - cw,
            (1.0 - cw) * 0.5,
            1.0 + alpha,
            -2.0 * cw,
            1.0 - alpha,
        );
        f
    }

    fn bandpass(fc: f64, q: f64, sr: f64) -> Self {
        let mut f = Self::identity();
        let w0 = 2.0 * PI * fc / sr;
        let cw = w0.cos();
        let sw = w0.sin();
        let alpha = sw / (2.0 * q);
        f.set_coeffs(alpha, 0.0, -alpha, 1.0 + alpha, -2.0 * cw, 1.0 - alpha);
        f
    }

    fn notch(fc: f64, q: f64, sr: f64) -> Self {
        let mut f = Self::identity();
        let w0 = 2.0 * PI * fc / sr;
        let cw = w0.cos();
        let alpha = w0.sin() / (2.0 * q);
        f.set_coeffs(1.0, -2.0 * cw, 1.0, 1.0 + alpha, -2.0 * cw, 1.0 - alpha);
        f
    }

    fn low_shelf(fc: f64, gain_db: f64, q: f64, sr: f64) -> Self {
        let mut f = Self::identity();
        let a = 10.0_f64.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * fc / sr;
        let cw = w0.cos();
        let alpha = w0.sin() / (2.0 * q);
        let sq = 2.0 * a.sqrt() * alpha;
        f.set_coeffs(
            a * ((a + 1.0) - (a - 1.0) * cw + sq),
            2.0 * a * ((a - 1.0) - (a + 1.0) * cw),
            a * ((a + 1.0) - (a - 1.0) * cw - sq),
            (a + 1.0) + (a - 1.0) * cw + sq,
            -2.0 * ((a - 1.0) + (a + 1.0) * cw),
            (a + 1.0) + (a - 1.0) * cw - sq,
        );
        f
    }

    fn high_shelf(fc: f64, gain_db: f64, q: f64, sr: f64) -> Self {
        let mut f = Self::identity();
        let a = 10.0_f64.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * fc / sr;
        let cw = w0.cos();
        let alpha = w0.sin() / (2.0 * q);
        let sq = 2.0 * a.sqrt() * alpha;
        f.set_coeffs(
            a * ((a + 1.0) + (a - 1.0) * cw + sq),
            -2.0 * a * ((a - 1.0) + (a + 1.0) * cw),
            a * ((a + 1.0) + (a - 1.0) * cw - sq),
            (a + 1.0) - (a - 1.0) * cw + sq,
            2.0 * ((a - 1.0) - (a + 1.0) * cw),
            (a + 1.0) - (a - 1.0) * cw - sq,
        );
        f
    }

    fn peaking(fc: f64, gain_db: f64, q: f64, sr: f64) -> Self {
        let mut f = Self::identity();
        let a = 10.0_f64.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * fc / sr;
        let cw = w0.cos();
        let alpha = w0.sin() / (2.0 * q);
        f.set_coeffs(
            1.0 + alpha * a,
            -2.0 * cw,
            1.0 - alpha * a,
            1.0 + alpha / a,
            -2.0 * cw,
            1.0 - alpha / a,
        );
        f
    }

    #[inline]
    fn tick(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

pub const LOOKAHEAD_SAMPLES: usize = 96; // 2 ms @ 48 kHz ultra-low-latency lookahead limiter

#[derive(Default, Clone, Copy)]
pub struct DspMetrics {
    pub rms_in_db: f32,
    pub rms_out_db: f32,
    pub peak_out_db: f32,
    pub gate_gr_db: f32,
    pub comp_gr_db: f32,
    pub deess_gr_db: f32,
    pub dereverb_gr_db: f32,
    pub agc_gain_db: f32,
    pub declick_count: u32,
}

pub struct StudioDsp {
    sr: f64,
    pub metrics: DspMetrics,

    // Pre-allocated zero-alloc scratch buffers
    sib_buf: Vec<f32>,
    harsh_buf: Vec<f32>,

    // Pre filters
    pre_key: (i32, u8),
    hpf: Biquad,
    notch1: Biquad,
    notch2: Biquad,
    notch3: Biquad,
    hum_active: bool,

    // EQ filters
    eq_key: (i32, i32, i32, i32),
    eq_warmth: Biquad,
    eq_demud: Biquad,
    eq_clarity: Biquad,
    eq_air: Biquad,
    lpf_air_guard: Biquad,

    // Analog Tube warmth DC blocker
    sat_dc_hp: Biquad,

    // Dual-band dynamic De-Esser / De-Harsh split filters
    sib_bp1: Biquad,
    sib_bp2: Biquad,
    harsh_bp: Biquad,
    body_lp: Biquad,
    deess_gain: f32,
    harsh_gain: f32,

    // Smart Room De-Reverb envelopes
    rev_fast_env: f32,
    rev_slow_env: f32,
    rev_gain: f32,

    // Smart gate / soft expander
    gate_open: bool,
    gate_hold_left: i64,
    gate_gain: f32,

    // Speech-only Auto-Gain Leveler (AGC)
    agc_env: f32,
    agc_gain: f32,

    // Compressor & True Lookahead Limiter (4 ms circular delay line)
    comp_env: f32,
    comp_gain: f32,
    lim_gain: f32,
    lim_buf: [f32; LOOKAHEAD_SAMPLES],
    lim_idx: usize,

    // Real-Time De-Click state
    prev_sample: f32,
    diff_ema: f32,

    last_in_gain: f32,
    last_out_gain: f32,
}

impl StudioDsp {
    pub fn new(sample_rate: u32) -> Self {
        let sr = sample_rate as f64;
        Self {
            sr,
            metrics: DspMetrics {
                rms_in_db: -90.0,
                rms_out_db: -90.0,
                peak_out_db: -90.0,
                ..Default::default()
            },
            sib_buf: vec![0.0; BLOCK_SIZE],
            harsh_buf: vec![0.0; BLOCK_SIZE],

            pre_key: (-1, 255),
            hpf: Biquad::highpass(85.0, 0.7071, sr),
            notch1: Biquad::notch(50.0, 18.0, sr),
            notch2: Biquad::notch(100.0, 22.0, sr),
            notch3: Biquad::notch(150.0, 26.0, sr),
            hum_active: true,

            eq_key: (9999, 9999, 9999, 9999),
            eq_warmth: Biquad::identity(),
            eq_demud: Biquad::identity(),
            eq_clarity: Biquad::identity(),
            eq_air: Biquad::identity(),
            lpf_air_guard: Biquad::lowpass(17_500.0, 0.7071, sr),

            sat_dc_hp: Biquad::highpass(22.0, 0.7071, sr),

            sib_bp1: Biquad::bandpass(5800.0, 1.3, sr),
            sib_bp2: Biquad::bandpass(6200.0, 1.4, sr),
            harsh_bp: Biquad::bandpass(2850.0, 1.9, sr),
            body_lp: Biquad::lowpass(2200.0, 0.7071, sr),
            deess_gain: 1.0,
            harsh_gain: 1.0,

            rev_fast_env: 0.0,
            rev_slow_env: 0.0,
            rev_gain: 1.0,

            gate_open: false,
            gate_hold_left: 0,
            gate_gain: 0.25,

            agc_env: 0.08,
            agc_gain: 1.0,

            comp_env: 0.0,
            comp_gain: 1.0,
            lim_gain: 1.0,
            lim_buf: [0.0; LOOKAHEAD_SAMPLES],
            lim_idx: 0,

            prev_sample: 0.0,
            diff_ema: 0.002,

            last_in_gain: 1.0,
            last_out_gain: 1.0,
        }
    }

    pub fn reset(&mut self) {
        self.hpf.reset();
        self.notch1.reset();
        self.notch2.reset();
        self.notch3.reset();
        self.eq_warmth.reset();
        self.eq_demud.reset();
        self.eq_clarity.reset();
        self.eq_air.reset();
        self.lpf_air_guard.reset();
        self.sat_dc_hp.reset();
        self.sib_bp1.reset();
        self.sib_bp2.reset();
        self.harsh_bp.reset();
        self.body_lp.reset();
        self.deess_gain = 1.0;
        self.harsh_gain = 1.0;
        self.rev_fast_env = 0.0;
        self.rev_slow_env = 0.0;
        self.rev_gain = 1.0;
        self.gate_open = false;
        self.gate_hold_left = 0;
        self.gate_gain = 1.0;
        self.agc_env = 0.08;
        self.agc_gain = 1.0;
        self.comp_env = 0.0;
        self.comp_gain = 1.0;
        self.lim_gain = 1.0;
        self.lim_buf = [0.0; LOOKAHEAD_SAMPLES];
        self.lim_idx = 0;
        self.prev_sample = 0.0;
        self.diff_ema = 0.002;
    }

    fn update_pre(&mut self, low_cut_hz: f32, hm: u8) {
        let lc = low_cut_hz.clamp(35.0, 220.0);
        let key = (lc.round() as i32, hm);
        if key == self.pre_key {
            return;
        }
        self.hpf = Biquad::highpass(lc as f64, 0.7071, self.sr);
        if hm > 0 {
            let base = hm as f64;
            self.notch1 = Biquad::notch(base, 18.0, self.sr);
            self.notch2 = Biquad::notch(base * 2.0, 22.0, self.sr);
            self.notch3 = Biquad::notch(base * 3.0, 26.0, self.sr);
            self.hum_active = true;
        } else {
            self.hum_active = false;
        }
        self.pre_key = key;
    }

    fn update_eq(&mut self, w: f32, m: f32, c: f32, a: f32) {
        let wc = w.clamp(-8.0, 10.0);
        let mc = m.clamp(-8.0, 6.0);
        let cc = c.clamp(-8.0, 10.0);
        let ac = a.clamp(-8.0, 10.0);
        let key = (
            (wc * 10.0).round() as i32,
            (mc * 10.0).round() as i32,
            (cc * 10.0).round() as i32,
            (ac * 10.0).round() as i32,
        );
        if key == self.eq_key {
            return;
        }
        self.eq_warmth = Biquad::low_shelf(165.0, wc as f64, 0.72, self.sr);
        self.eq_demud = Biquad::peaking(320.0, mc as f64, 1.4, self.sr);
        self.eq_clarity = Biquad::peaking(3400.0, cc as f64, 1.15, self.sr);
        self.eq_air = Biquad::high_shelf(10_500.0, ac as f64, 0.75, self.sr);
        self.eq_key = key;
    }

    /// Stage 1 (pre AI denoiser): Input Gain + Low-Cut HPF + 50/60Hz Hum Notch killer.
    pub fn process_pre(&mut self, samples: &mut [f32], s: &AppSettings) {
        let n = samples.len();
        if n == 0 {
            return;
        }
        self.update_pre(s.low_cut_hz, s.hum);

        let target_in = db_to_lin(s.input_gain_db);
        let declick = s.declick.clamp(0.0, 100.0) / 100.0;
        let click_mult = 14.0 - 7.5 * declick; // 6.5x (strong) .. 14x (gentle)
        let mut clicks_fixed = 0u32;

        let step = (target_in - self.last_in_gain) / n as f32;
        let mut g = self.last_in_gain;
        let mut sum_sq = 0.0_f64;

        for i in 0..n {
            g += step;
            let mut raw_x = samples[i] * g;

            // Real-Time De-Click / Mouth-Noise Suppressor (catches sharp <0.4ms micro-transients)
            if declick > 0.02 && i + 1 < n {
                let d_prev = (raw_x - self.prev_sample).abs();
                let next_s = samples[i + 1] * (g + step);
                let d_next = (next_s - raw_x).abs();
                let mid = 0.5 * (self.prev_sample + next_s);
                let err_mid = (raw_x - mid).abs();
                let thresh = (self.diff_ema * click_mult).max(0.018);

                if err_mid > thresh && d_prev > thresh * 0.8 && d_next > thresh * 0.8 {
                    // Blend out impulsive lip-smack / click smoothly
                    let blend = 0.65 + 0.32 * declick;
                    raw_x = raw_x * (1.0 - blend) + mid * blend;
                    clicks_fixed += 1;
                } else {
                    self.diff_ema = self.diff_ema * 0.996 + d_prev * 0.004;
                }
            }
            self.prev_sample = raw_x;

            let xg = raw_x as f64;
            sum_sq += xg * xg;
            let mut y = self.hpf.tick(xg);
            if self.hum_active {
                y = self.notch1.tick(y);
                y = self.notch2.tick(y);
                y = self.notch3.tick(y);
            }
            samples[i] = (y as f32).clamp(-1.5, 1.5);
        }
        self.last_in_gain = target_in;
        self.metrics.declick_count = clicks_fixed;
        let rms = (sum_sq / n as f64 + 1e-12).sqrt() as f32;
        self.metrics.rms_in_db = lin_to_db(rms);
    }

    /// Stage 2 (post AI denoiser):
    /// EQ -> Tube Warmth -> Dual-Band De-Harsh -> De-Reverb -> Smart Gate -> Speech AGC -> Compressor -> Gain -> Limiter
    pub fn process_post(&mut self, samples: &mut [f32], s: &AppSettings, speech_prob: Option<f32>) {
        let n = samples.len();
        if n == 0 {
            return;
        }
        let block_sec = n as f32 / self.sr as f32;

        if self.sib_buf.len() < n {
            self.sib_buf.resize(n, 0.0);
            self.harsh_buf.resize(n, 0.0);
        }

        // 1) Studio EQ + Analog Tube Warmth + fizz guard
        self.update_eq(s.warmth_db, s.demud_db, s.clarity_db, s.air_db);
        let deharsh = s.deharsh.clamp(0.0, 100.0) / 100.0;
        let tube = s.warmth_drive.clamp(0.0, 100.0) / 100.0;
        let drive = 1.0 + tube * 1.45;
        let bias = tube * 0.045;
        let comp_norm = drive.tanh().max(0.1);

        let mut sib_sq = 0.0_f64;
        let mut harsh_sq = 0.0_f64;
        let mut body_sq = 0.0_f64;

        for (i, x) in samples.iter_mut().enumerate() {
            let mut y = *x as f64;
            y = self.eq_warmth.tick(y);
            y = self.eq_demud.tick(y);
            y = self.eq_clarity.tick(y);
            y = self.eq_air.tick(y);

            if tube > 0.01 {
                let driven = y * drive as f64 + bias as f64;
                let sat = driven.tanh() / comp_norm as f64;
                let dc_clean = self.sat_dc_hp.tick(sat);
                y = y * (1.0 - 0.55 * tube as f64) + dc_clean * (0.55 * tube as f64);
            }

            y = self.lpf_air_guard.tick(y);
            *x = y as f32;

            if deharsh > 0.01 {
                let s1 = self.sib_bp1.tick(y);
                let s2 = self.sib_bp2.tick(s1);
                let h = self.harsh_bp.tick(y);
                let b = self.body_lp.tick(y);
                self.sib_buf[i] = s2 as f32;
                self.harsh_buf[i] = h as f32;
                sib_sq += s2 * s2;
                harsh_sq += h * h;
                body_sq += b * b;
            }
        }

        // 2) Dual-Band Dynamic De-Harsh / De-Esser
        if deharsh > 0.01 {
            let body_rms = (body_sq / n as f64 + 1e-12).sqrt() as f32;
            let sib_rms = (sib_sq / n as f64 + 1e-12).sqrt() as f32;
            let harsh_rms = (harsh_sq / n as f64 + 1e-12).sqrt() as f32;

            let s_ratio = sib_rms / (body_rms + 1e-4);
            let s_thresh = 0.58 - 0.32 * deharsh;
            let s_target = if s_ratio > s_thresh && sib_rms > 0.008 {
                let excess = (s_ratio - s_thresh) / (s_thresh + 0.25);
                1.0 - (excess * (0.48 + 0.52 * deharsh)).clamp(0.0, 0.85 * deharsh)
            } else {
                1.0
            };

            let h_ratio = harsh_rms / (body_rms + 1e-4);
            let h_thresh = 0.65 - 0.26 * deharsh;
            let h_target = if h_ratio > h_thresh && harsh_rms > 0.01 {
                let excess = (h_ratio - h_thresh) / (h_thresh + 0.3);
                1.0 - (excess * (0.35 + 0.45 * deharsh)).clamp(0.0, 0.58 * deharsh)
            } else {
                1.0
            };

            let sc = if s_target < self.deess_gain { 0.55 } else { 0.16 };
            let hc = if h_target < self.harsh_gain { 0.45 } else { 0.14 };
            let new_deess = self.deess_gain + sc * (s_target - self.deess_gain);
            let new_harsh = self.harsh_gain + hc * (h_target - self.harsh_gain);

            let s_step = (new_deess - self.deess_gain) / n as f32;
            let h_step = (new_harsh - self.harsh_gain) / n as f32;
            let mut sg = self.deess_gain;
            let mut hg = self.harsh_gain;
            for i in 0..n {
                sg += s_step;
                hg += h_step;
                samples[i] -= self.sib_buf[i] * (1.0 - sg);
                samples[i] -= self.harsh_buf[i] * (1.0 - hg);
            }
            self.deess_gain = new_deess;
            self.harsh_gain = new_harsh;
            self.metrics.deess_gr_db = lin_to_db(new_deess.min(new_harsh));
        } else {
            self.deess_gain = 1.0;
            self.harsh_gain = 1.0;
            self.metrics.deess_gr_db = 0.0;
        }

        let mut blk_sq = 0.0_f64;
        for &v in samples.iter() {
            blk_sq += (v as f64) * (v as f64);
        }
        let blk_rms = (blk_sq / n as f64 + 1e-12).sqrt() as f32;
        let blk_db = lin_to_db(blk_rms);

        // 3) Smart Room De-Reverb
        let dereverb = s.dereverb.clamp(0.0, 100.0) / 100.0;
        if dereverb > 0.01 {
            let fast_tau = if blk_rms > self.rev_fast_env { 0.008 } else { 0.055 };
            let slow_tau = if blk_rms > self.rev_slow_env { 0.05 } else { 0.34 };
            self.rev_fast_env += (1.0 - (-block_sec / fast_tau).exp()) * (blk_rms - self.rev_fast_env);
            self.rev_slow_env += (1.0 - (-block_sec / slow_tau).exp()) * (blk_rms - self.rev_slow_env);

            let tail_ratio = self.rev_slow_env / (self.rev_fast_env + 1e-4);
            let target_rev = if tail_ratio > 1.08 && self.rev_fast_env < self.rev_slow_env {
                let excess = ((tail_ratio - 1.08) * 1.45).clamp(0.0, 1.0);
                let max_atten_db = 16.0 * dereverb;
                db_to_lin(-(excess * max_atten_db))
            } else {
                1.0
            };

            let r_tau = if target_rev < self.rev_gain { 0.025 } else { 0.018 };
            let new_rev = self.rev_gain + (1.0 - (-block_sec / r_tau).exp()) * (target_rev - self.rev_gain);
            let step = (new_rev - self.rev_gain) / n as f32;
            let mut rg = self.rev_gain;
            for x in samples.iter_mut() {
                rg += step;
                *x *= rg;
            }
            self.rev_gain = new_rev;
            self.metrics.dereverb_gr_db = lin_to_db(new_rev);
        } else {
            self.rev_gain = 1.0;
            self.metrics.dereverb_gr_db = 0.0;
        }

        // 4) Smart Noise Gate / Soft Downward Expander
        if s.gate_enabled {
            let thresh_db = s.gate_threshold_db.clamp(-68.0, -18.0);
            let close_db = thresh_db - 6.0;
            let vad_open = speech_prob.map(|p| p > 0.62 && blk_db > close_db - 4.0).unwrap_or(false);

            if blk_db >= thresh_db || vad_open {
                self.gate_open = true;
                self.gate_hold_left = (0.16 * self.sr) as i64;
            } else if blk_db < close_db {
                if self.gate_hold_left > 0 {
                    self.gate_hold_left -= n as i64;
                } else {
                    self.gate_open = false;
                }
            }

            let target_gate = if self.gate_open {
                1.0
            } else {
                let over = (close_db - blk_db).max(0.0);
                let atten_db = (over * 1.9 + 6.0).min(34.0);
                db_to_lin(-atten_db)
            };
            let tau = if target_gate > self.gate_gain { 0.004 } else { 0.085 };
            let alpha = 1.0 - (-block_sec / tau).exp();
            let new_gate = self.gate_gain + alpha * (target_gate - self.gate_gain);
            let step = (new_gate - self.gate_gain) / n as f32;
            let mut g = self.gate_gain;
            for x in samples.iter_mut() {
                g += step;
                *x *= g;
            }
            self.gate_gain = new_gate;
            self.metrics.gate_gr_db = lin_to_db(new_gate);
        } else {
            self.gate_gain = 1.0;
            self.metrics.gate_gr_db = 0.0;
        }

        // 5) Speech-Only Broadcast Auto-Gain Leveler (targets -18.5 dBFS RMS)
        if s.auto_gain_enabled {
            // With the gate switched off, `gate_open` keeps whatever value it last had
            let is_speaking = (self.gate_open || !s.gate_enabled)
                && blk_db > -38.0
                && speech_prob.map(|p| p > 0.35).unwrap_or(true);
            if is_speaking {
                let env_a = 1.0 - (-block_sec / 0.45).exp();
                self.agc_env += env_a * (blk_rms - self.agc_env);
            }
            let target_rms = db_to_lin(-18.5);
            let desired_gain = (target_rms / (self.agc_env + 1e-4)).clamp(db_to_lin(-6.0), db_to_lin(9.5));
            let a_tau = if desired_gain < self.agc_gain { 0.18 } else { 0.65 };
            let new_agc = self.agc_gain + (1.0 - (-block_sec / a_tau).exp()) * (desired_gain - self.agc_gain);
            let step = (new_agc - self.agc_gain) / n as f32;
            let mut ag = self.agc_gain;
            for x in samples.iter_mut() {
                ag += step;
                *x *= ag;
            }
            self.agc_gain = new_agc;
            self.metrics.agc_gain_db = lin_to_db(new_agc);
        } else {
            self.agc_gain = 1.0;
            self.metrics.agc_gain_db = 0.0;
        }

        // 6) Opto Broadcast Vocal Compressor
        let comp_amt = s.compressor.clamp(0.0, 100.0) / 100.0;
        if comp_amt > 0.01 {
            let mut c_sq = 0.0_f64;
            for &v in samples.iter() {
                c_sq += (v as f64) * (v as f64);
            }
            let post_rms = (c_sq / n as f64 + 1e-12).sqrt() as f32;

            let env_tau = if post_rms > self.comp_env { 0.012 } else { 0.14 };
            let env_alpha = 1.0 - (-block_sec / env_tau).exp();
            self.comp_env += env_alpha * (post_rms - self.comp_env);
            let env_db = lin_to_db(self.comp_env);

            let thresh_db = -16.0 - 10.0 * comp_amt;
            let ratio = 1.5 + 3.2 * comp_amt;
            let knee_db = 6.0_f32;
            let diff = env_db - thresh_db;

            let gr_db = if diff <= -knee_db * 0.5 {
                0.0
            } else if diff >= knee_db * 0.5 {
                -(diff * (1.0 - 1.0 / ratio))
            } else {
                let xk = diff + knee_db * 0.5;
                -((1.0 - 1.0 / ratio) * xk * xk / (2.0 * knee_db))
            };
            let makeup = db_to_lin(3.8 * comp_amt);
            let target_comp = db_to_lin(gr_db);
            let comp_tau = if target_comp < self.comp_gain { 0.008 } else { 0.095 };
            let comp_alpha = 1.0 - (-block_sec / comp_tau).exp();
            let new_comp = self.comp_gain + comp_alpha * (target_comp - self.comp_gain);
            let step = (new_comp - self.comp_gain) / n as f32;
            let mut g = self.comp_gain;
            for x in samples.iter_mut() {
                g += step;
                *x *= g * makeup;
            }
            self.comp_gain = new_comp;
            self.metrics.comp_gr_db = gr_db;
        } else {
            self.comp_gain = 1.0;
            self.metrics.comp_gr_db = 0.0;
        }

        // 7) Output Makeup Gain (click-free ramp)
        let target_out = db_to_lin(s.output_gain_db);
        let step_out = (target_out - self.last_out_gain) / n as f32;
        let mut go = self.last_out_gain;
        let mut peak = 0.0_f32;
        for x in samples.iter_mut() {
            go += step_out;
            *x *= go;
            let a = x.abs();
            if a > peak {
                peak = a;
            }
        }
        self.last_out_gain = target_out;

        // 8) True 2ms Lookahead Limiter (-1.0 dBFS ceiling, zero harsh clipping!)
        let mut out_sq = 0.0_f64;
        let mut out_peak = 0.0_f32;
        if s.limiter_enabled {
            let ceiling = db_to_lin(-1.0);
            let att_coeff = 1.0 - (-1.0_f32 / (0.0018 * self.sr as f32)).exp();
            let rel_coeff = 1.0 - (-1.0_f32 / (0.065 * self.sr as f32)).exp();

            // Pre-scan incoming block peak to anticipate transients
            let _ = peak;
            for x in samples.iter_mut() {
                let incoming = *x;
                let delayed = self.lim_buf[self.lim_idx];
                self.lim_buf[self.lim_idx] = incoming;
                self.lim_idx = (self.lim_idx + 1) % LOOKAHEAD_SAMPLES;

                let det = incoming.abs().max(delayed.abs());
                let target_lim = if det > ceiling { ceiling / det } else { 1.0 };
                let coeff = if target_lim < self.lim_gain { att_coeff } else { rel_coeff };
                self.lim_gain += coeff * (target_lim - self.lim_gain);

                let y = ceiling * ((delayed * self.lim_gain) / ceiling).tanh();
                *x = y;
                out_sq += (y as f64) * (y as f64);
                let a = y.abs();
                if a > out_peak {
                    out_peak = a;
                }
            }
        } else {
            for x in samples.iter_mut() {
                let y = x.clamp(-1.0, 1.0);
                *x = y;
                out_sq += (y as f64) * (y as f64);
                let a = y.abs();
                if a > out_peak {
                    out_peak = a;
                }
            }
        }

        let out_rms = (out_sq / n as f64 + 1e-12).sqrt() as f32;
        self.metrics.rms_out_db = lin_to_db(out_rms);
        self.metrics.peak_out_db = lin_to_db(out_peak);
    }
}

