use rustfft::{num_complex::Complex32, Fft, FftPlanner};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::sync::Arc;

/// Frequency bands in Hz: sub-bass, bass, low-mid, mid, high-mid, treble.
pub const BAND_DEFS: [(&str, f32, f32); 6] = [
    ("subBass", 20.0, 60.0),
    ("bass", 60.0, 250.0),
    ("lowMid", 250.0, 500.0),
    ("mid", 500.0, 2000.0),
    ("highMid", 2000.0, 6000.0),
    ("treble", 6000.0, 16000.0),
];

pub const FFT_SIZE: usize = 4096;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AudioFrame {
    /// Normalised band energy 0..1, order: subBass, bass, lowMid, mid, highMid, treble.
    pub bands: [f32; 6],
    /// Overall loudness (smoothed) 0..1.
    pub level: f32,
    /// Raw RMS amplitude.
    pub rms: f32,
    /// Peak sample value.
    pub peak: f32,
    /// True on a detected beat/transient.
    pub beat: bool,
    /// Bass energy 0..1 (normalised).
    pub bass: f32,
    /// Treble energy 0..1 (normalised).
    pub treble: f32,
    /// Spectral centroid 0..1.
    pub centroid: f32,
    /// True if audio is currently audible.
    pub active: bool,
    /// Monotonic timestamp in milliseconds.
    pub ts: u64,
}

pub struct Analyzer {
    fft_size: usize,
    sample_rate: f32,
    fft: Arc<dyn Fft<f32>>,
    window: Vec<f32>,
    buf: VecDeque<f32>,
    band_bins: Vec<(usize, usize)>,
    band_max: [f32; 6],
    smoothed: [f32; 6],
    level: f32,
    bass_hist: VecDeque<f32>,
    frames_since_beat: u32,
    frame_count: u64,
    silent_frames: u32,
    active: bool,
    scratch: Vec<Complex32>,
}

impl Analyzer {
    pub fn new(sample_rate: u32) -> Self {
        let sample_rate = sample_rate.max(8000) as f32;
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(FFT_SIZE);
        let window = (0..FFT_SIZE)
            .map(|i| {
                0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / (FFT_SIZE as f32 - 1.0)).cos()
            })
            .collect();
        let nyquist = sample_rate / 2.0;
        let bin_hz = sample_rate / FFT_SIZE as f32;
        let band_bins = BAND_DEFS
            .iter()
            .map(|(_, lo, hi)| {
                let lo = lo.min(nyquist - bin_hz).max(bin_hz);
                let hi = hi.min(nyquist);
                let a = ((lo / bin_hz).floor() as usize).max(1);
                let b = ((hi / bin_hz).ceil() as usize).min(FFT_SIZE / 2 - 1);
                (a, b.max(a))
            })
            .collect();
        Self {
            fft_size: FFT_SIZE,
            sample_rate,
            fft,
            window,
            buf: VecDeque::with_capacity(FFT_SIZE * 2),
            band_bins,
            band_max: [0.02; 6],
            smoothed: [0.0; 6],
            level: 0.0,
            bass_hist: VecDeque::with_capacity(48),
            frames_since_beat: 100,
            frame_count: 0,
            silent_frames: 0,
            active: false,
            scratch: vec![Complex32::new(0.0, 0.0); FFT_SIZE],
        }
    }

    pub fn sample_rate(&self) -> f32 {
        self.sample_rate
    }

    /// Append mono samples. Keeps only the most recent FFT_SIZE samples.
    pub fn push(&mut self, samples: &[f32]) {
        for &s in samples {
            if self.buf.len() >= self.fft_size * 2 {
                let drop = self.buf.len() - self.fft_size;
                self.buf.drain(..drop);
            }
            self.buf.push_back(if s.is_finite() { s } else { 0.0 });
        }
    }

    pub fn analyze(&mut self) -> AudioFrame {
        self.frame_count += 1;
        let n = self.buf.len().min(self.fft_size);
        let offset = self.fft_size - n;

        // Time-domain statistics over the most recent window.
        let mut sum_sq = 0.0f32;
        let mut peak = 0.0f32;
        for &s in self.buf.iter().skip(self.buf.len().saturating_sub(n)) {
            sum_sq += s * s;
            peak = peak.max(s.abs());
        }
        let rms = if n > 0 { (sum_sq / n as f32).sqrt() } else { 0.0 };

        // Fill FFT buffer (older samples first, zero pad at start).
        for v in self.scratch.iter_mut() {
            *v = Complex32::new(0.0, 0.0);
        }
        let start = self.buf.len() - n;
        for i in 0..n {
            let s = self.buf[start + i] * self.window[i + offset];
            self.scratch[i + offset] = Complex32::new(s, 0.0);
        }
        let fft = self.fft.clone();
        fft.process(&mut self.scratch);

        let half = self.fft_size / 2;
        let inv = 2.0 / self.fft_size as f32;
        let mut mags = [0.0f32; FFT_SIZE / 2];
        for k in 0..half {
            mags[k] = self.scratch[k].norm() * inv;
        }

        let mut bands = [0.0f32; 6];
        for (i, &(a, b)) in self.band_bins.iter().enumerate() {
            let mut sum_sq_mag = 0.0f32;
            for k in a..=b {
                sum_sq_mag += mags[k] * mags[k];
            }
            // Total energy in the band (not averaged) so a pure tone gives the same
            // level in wide and narrow bands before normalisation.
            let raw = sum_sq_mag.sqrt();
            // Adaptive per-band normalisation so quiet and loud material both react well.
            self.band_max[i] = raw.max(self.band_max[i] * 0.992).max(0.01);
            let norm = (raw / self.band_max[i]).clamp(0.0, 1.0).powf(0.8);
            // Fast attack, slower release.
            self.smoothed[i] = if norm > self.smoothed[i] {
                self.smoothed[i] * 0.35 + norm * 0.65
            } else {
                self.smoothed[i] * 0.78 + norm * 0.22
            };
            bands[i] = self.smoothed[i];
        }

        // Spectral centroid.
        let mut num = 0.0f32;
        let mut den = 0.0f32;
        for k in 1..half {
            num += k as f32 * mags[k];
            den += mags[k];
        }
        let centroid = if den > 1e-6 {
            (num / den / half as f32).clamp(0.0, 1.0)
        } else {
            0.0
        };

        // Loudness 0..1 mapped from -60 dB .. 0 dB.
        let db = if rms > 1e-6 { 20.0 * rms.log10() } else { -100.0 };
        let level_raw = ((db + 60.0) / 60.0).clamp(0.0, 1.0);
        self.level = if level_raw > self.level {
            self.level * 0.4 + level_raw * 0.6
        } else {
            self.level * 0.85 + level_raw * 0.15
        };

        // Beat detection on sub-bass + bass energy against a short moving average.
        let low_energy = self.band_bins[0];
        let mut low_sum = 0.0f32;
        for k in low_energy.0..=low_energy.1 {
            low_sum += mags[k];
        }
        let bass_span_energy = low_sum + {
            let (a, b) = self.band_bins[1];
            let mut s = 0.0f32;
            for k in a..=b {
                s += mags[k];
            }
            s
        };
        let avg = if self.bass_hist.is_empty() {
            0.0
        } else {
            self.bass_hist.iter().sum::<f32>() / self.bass_hist.len() as f32
        };
        if self.bass_hist.len() >= 48 {
            self.bass_hist.pop_front();
        }
        self.bass_hist.push_back(bass_span_energy);
        self.frames_since_beat = self.frames_since_beat.saturating_add(1);
        let beat = self.bass_hist.len() >= 20
            && self.frames_since_beat >= 5
            && bass_span_energy > avg * 1.35
            && bass_span_energy > self.band_max[0] * 2.0
            && rms > 0.004;
        if beat {
            self.frames_since_beat = 0;
        }

        // Audio activity with hysteresis (hold on for ~1.4 s of silence).
        if rms > 0.0035 {
            self.silent_frames = 0;
            self.active = true;
        } else {
            self.silent_frames = self.silent_frames.saturating_add(1);
            if self.silent_frames > 42 {
                self.active = false;
            }
        }

        AudioFrame {
            bands,
            level: self.level,
            rms,
            peak,
            beat,
            bass: ((bands[1] * 0.7 + bands[0] * 0.3)).clamp(0.0, 1.0),
            treble: bands[5],
            centroid,
            active: self.active,
            ts: 0,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(freq: f32, rate: u32, seconds: f32, amp: f32) -> Vec<f32> {
        let n = (rate as f32 * seconds) as usize;
        (0..n)
            .map(|i| (2.0 * std::f32::consts::PI * freq * i as f32 / rate as f32).sin() * amp)
            .collect()
    }

    #[test]
    fn silence_is_quiet_and_inactive() {
        let mut a = Analyzer::new(48000);
        a.push(&vec![0.0f32; 48000]);
        let f = a.analyze();
        assert_eq!(f.level, 0.0);
        assert_eq!(f.rms, 0.0);
        assert!(!f.active);
        assert!(!f.beat);
        assert_eq!(f.bands, [0.0; 6]);
    }

    /// Analyze several frames so the smoothing settles.
    fn settle(a: &mut Analyzer, rate: u32, freq: f32, amp: f32) -> AudioFrame {
        let mut f = AudioFrame::default();
        for _ in 0..10 {
            a.push(&sine(freq, rate, 0.25, amp));
            f = a.analyze();
        }
        f
    }

    #[test]
    fn bass_tone_lands_in_bass_band() {
        let rate = 48000;
        let mut a = Analyzer::new(rate);
        let f = settle(&mut a, rate, 100.0, 0.5);
        assert!(f.bands[1] > 0.8, "bass band {}", f.bands[1]);
        assert!(f.bands[1] > f.bands[3]);
        assert!(f.bands[1] > f.bands[5]);
        assert!(f.level > 0.5, "level {}", f.level);
        assert!((f.rms - 0.353).abs() < 0.05, "rms {}", f.rms);
        assert!(f.active);
    }

    #[test]
    fn treble_tone_lands_in_high_bands() {
        let rate = 48000;
        let mut a = Analyzer::new(rate);
        let f = settle(&mut a, rate, 9000.0, 0.4);
        assert!(f.bands[5] > 0.7, "treble band {}", f.bands[5]);
        assert!(f.bands[5] > f.bands[1]);
        assert!(f.centroid > 0.2, "centroid {}", f.centroid);
    }

    #[test]
    fn mid_tone_lands_in_mid_band() {
        let rate = 48000;
        let mut a = Analyzer::new(rate);
        let f = settle(&mut a, rate, 1000.0, 0.4);
        assert!(f.bands[3] > f.bands[0]);
        assert!(f.bands[3] > f.bands[5]);
    }

    #[test]
    fn beat_detected_on_bass_burst() {
        let rate = 48000;
        let mut a = Analyzer::new(rate);
        // Quiet background frames to build the moving average.
        for _ in 0..30 {
            a.push(&sine(100.0, rate, 0.1, 0.02));
            a.analyze();
        }
        let mut beats = 0;
        for _ in 0..10 {
            a.push(&sine(100.0, rate, 0.1, 0.6));
            if a.analyze().beat {
                beats += 1;
            }
        }
        assert!(beats >= 1, "expected at least one beat, got {beats}");
    }

    #[test]
    fn values_stay_normalised() {
        let rate = 44100;
        let mut a = Analyzer::new(rate);
        for i in 0..20 {
            let amp = 0.05 + 0.05 * i as f32;
            a.push(&sine(80.0 + 400.0 * i as f32, rate, 0.08, amp));
            let f = a.analyze();
            for b in f.bands {
                assert!((0.0..=1.0).contains(&b), "band out of range: {b}");
            }
            assert!((0.0..=1.0).contains(&f.level));
            assert!((0.0..=1.0).contains(&f.centroid));
        }
    }
}
