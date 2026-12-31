//! One trailing Hann window per update. PCM and transforms stay on the
//! capture thread. Only a quantized spectrum or bass level leaves it.
use rustfft::{algorithm::Radix4, num_complex::Complex32, Fft, FftDirection};
use serde_json::{json, Value};
use std::f32::consts::TAU;

const BANDS: usize = 32;

// The full transform serves both types of reader when leases overlap.
#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub(super) enum Mode {
    Beat,
    Spectrum,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Frame {
    Beat(u8),
    Spectrum(Spectrum),
}

impl Frame {
    pub(super) fn silent(mode: Mode) -> Self {
        match mode {
            Mode::Beat => Self::Beat(0),
            Mode::Spectrum => Self::Spectrum(Spectrum::default()),
        }
    }

    pub(super) fn bass(self) -> u8 {
        match self {
            Self::Beat(bass) => bass,
            Self::Spectrum(frame) => frame.bass(),
        }
    }
}

#[derive(Clone, Copy, Default, PartialEq, Eq, Debug)]
pub(super) struct Spectrum {
    bands: [u8; BANDS],
    level: u8,
}

impl Spectrum {
    /// Average the lowest three Mel bands, already quantized to 0..100.
    /// No second FFT or raw audio history is needed for a beat visualizer.
    pub(super) fn bass(self) -> u8 {
        let sum = self.bands[..3].iter().map(|&x| u16::from(x)).sum::<u16>();
        ((sum + 1) / 3) as u8
    }

    pub(super) fn json(self) -> Value {
        json!({
            "bands": self.bands.map(|x| x as f64 / 100.0),
            "level": self.level as f64 / 100.0,
        })
    }
}

// Map -60..0 dBFS to 0..100 for legible quiet passages without noise flutter.
fn percent(amplitude: f32) -> u8 {
    let db = 20.0 * amplitude.max(0.001).log10();
    ((1.0 + db / 60.0).clamp(0.0, 1.0) * 100.0).round() as u8
}

pub(super) struct Analyzer {
    fft: Option<Radix4<f32>>,
    samples: Vec<f32>,
    cursor: usize,
    hann: Vec<f32>,
    bins: Vec<Complex32>,
    scratch: Vec<Complex32>,
    edges: [usize; BANDS + 1],
}

impl Analyzer {
    pub(super) fn new(rate: u32) -> Self {
        // About 43 ms at 48 kHz. A power-of-two transform avoids shipping
        // a planner for arbitrary sizes in the wallpaper executable.
        let size = (rate as usize / 30).next_power_of_two().clamp(512, 8192);
        let hann = (0..size)
            .map(|i| 0.5 - 0.5 * (TAU * i as f32 / size as f32).cos())
            .collect();
        // Mel spacing leaves more resolution near the bass. Exclude DC.
        let top = (rate as f32 / 2.0).min(16_000.0);
        let edges = std::array::from_fn(|i| {
            let hz = 700.0 * ((1.0 + top / 700.0).powf(i as f32 / BANDS as f32) - 1.0);
            ((hz * size as f32 / rate as f32).round() as usize).clamp(1, size / 2)
        });
        Self {
            fft: None,
            samples: vec![0.0; size],
            cursor: 0,
            hann,
            bins: vec![Complex32::default(); size],
            scratch: Vec::new(),
            edges,
        }
    }

    pub(super) fn clear(&mut self) {
        self.samples.fill(0.0);
        self.cursor = 0;
    }

    pub(super) fn silence(&mut self, frames: usize) {
        // A silent packet may be shorter than the FFT window. Preserve a
        // neighboring transient until it leaves the trailing window naturally.
        if frames >= self.samples.len() {
            return self.clear();
        }
        for _ in 0..frames {
            self.push(0.0);
        }
    }

    pub(super) fn push(&mut self, sample: f32) {
        self.samples[self.cursor] = if sample.is_finite() {
            sample.clamp(-1.0, 1.0)
        } else {
            0.0
        };
        self.cursor = (self.cursor + 1) & (self.samples.len() - 1);
    }

    pub(super) fn analyze(&mut self, mode: Mode) -> Frame {
        let size = self.samples.len();
        let mut energy = 0.0;
        for (i, bin) in self.bins.iter_mut().enumerate() {
            let sample = self.samples[(i + self.cursor) & (size - 1)];
            energy += sample * sample;
            *bin = Complex32::new(sample * self.hann[i], 0.0);
        }
        let level = percent((energy / size as f32).sqrt());
        if level == 0 {
            return Frame::silent(mode);
        }
        if mode == Mode::Beat {
            return Frame::Beat(self.low_bands());
        }
        let fft = self.fft.get_or_insert_with(|| {
            let fft = Radix4::new(size, FftDirection::Forward);
            self.scratch
                .resize(fft.get_inplace_scratch_len(), Complex32::default());
            fft
        });
        fft.process_with_scratch(&mut self.bins, &mut self.scratch);
        let bands = std::array::from_fn(|i| {
            let peak_power = self.bins[self.edges[i]..self.edges[i + 1]]
                .iter()
                .map(|bin| bin.norm_sqr())
                .fold(0.0_f32, f32::max);
            // Hann coherent gain 1/2, single-sided amplitude gain 2.
            percent(4.0 * peak_power.sqrt() / size as f32)
        });
        Frame::Spectrum(Spectrum { bands, level })
    }

    fn low_bands(&self) -> u8 {
        // RustFFT computes all bins. A beat reader only needs the first
        // three Mel bands. Their upper edge is <= 242.5 Hz and the bin
        // spacing is >= 15 Hz, so the exclusive end rounds to at most 16.
        // Use Goertzel on the same window, with f64 for the near-DC poles.
        const N: usize = 16;
        let size = self.bins.len();
        let coefficient: [f64; N] =
            std::array::from_fn(|i| 2.0 * (std::f64::consts::TAU * i as f64 / size as f64).cos());
        let mut a = [0.; N];
        let mut b = [0.; N];
        // Half a window shifts odd bins by pi and leaves even bins unchanged.
        // Fold opposite samples together to halve the recurrence count.
        let (first, second) = self.bins.split_at(size / 2);
        for (x, y) in first.iter().zip(second) {
            let even = f64::from(x.re) + f64::from(y.re);
            let odd = f64::from(x.re) - f64::from(y.re);
            for i in 0..N {
                let sample = if i % 2 == 0 { even } else { odd };
                let next = sample + coefficient[i] * a[i] - b[i];
                b[i] = a[i];
                a[i] = next;
            }
        }
        let mut low = Spectrum::default();
        for i in 0..3 {
            let peak = (self.edges[i]..self.edges[i + 1])
                .map(|j| a[j] * a[j] + b[j] * b[j] - coefficient[j] * a[j] * b[j])
                .fold(0.0_f64, f64::max);
            low.bands[i] = percent(4.0 * peak.sqrt() as f32 / size as f32);
        }
        low.bass()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    impl Analyzer {
        fn full(&mut self) -> Spectrum {
            let Frame::Spectrum(frame) = self.analyze(Mode::Spectrum) else {
                panic!()
            };
            frame
        }
    }

    #[test]
    fn bass_uses_only_the_lowest_three_bands() {
        let mut frame = Spectrum::default();
        frame.bands[3..].fill(100);
        assert_eq!(frame.bass(), 0);
        frame.bands[..3].copy_from_slice(&[10, 32, 90]);
        assert_eq!(frame.bass(), 44);
        frame.bands[..3].fill(100);
        assert_eq!(frame.bass(), 100);
    }

    #[test]
    fn beat_only_avoids_fft_and_matches_the_full_spectrum() {
        for rate in [
            8_000, 16_000, 32_000, 44_100, 48_000, 96_000, 128_000, 192_000,
        ] {
            let mut analyzer = Analyzer::new(rate);
            assert_eq!(analyzer.analyze(Mode::Beat), Frame::Beat(0));
            for hz in [56., 122., 215., 880., 3450.] {
                for i in 0..analyzer.samples.len() + 63 {
                    analyzer.push((TAU * i as f32 * hz / rate as f32).sin() * 0.6);
                }
                let Frame::Beat(low) = analyzer.analyze(Mode::Beat) else {
                    panic!()
                };
                if hz == 56. {
                    assert!(analyzer.fft.is_none());
                }
                assert!(low.abs_diff(analyzer.full().bass()) <= 1);
            }
        }
    }

    #[test]
    fn a_short_silent_packet_keeps_audio_in_the_same_window() {
        let mut analyzer = Analyzer::new(48_000);
        for i in 0..2048 {
            analyzer.push((TAU * i as f32 / 32.0).sin());
        }
        analyzer.silence(480);
        assert!(analyzer.full().level > 0);
        analyzer.silence(2048);
        assert_eq!(analyzer.full(), Spectrum::default());
    }

    #[test]
    fn bands_follow_tones_and_have_no_out_of_range_values() {
        for rate in [8_000, 44_100, 48_000, 96_000, 192_000] {
            let mut analyzer = Analyzer::new(rate);
            let mut last = None;
            for hz in [100.0, 800.0, 3000.0] {
                for i in 0..analyzer.samples.len() + 63 {
                    analyzer.push((TAU * i as f32 * hz / rate as f32).sin() * 0.6);
                }
                let frame = analyzer.full();
                let peak = frame
                    .bands
                    .iter()
                    .enumerate()
                    .max_by_key(|x| x.1)
                    .unwrap()
                    .0;
                assert!(last.is_none_or(|previous| previous < peak));
                last = Some(peak);
                assert!(frame.bands[peak] > 75);
                assert!(frame.bands.iter().all(|&x| x <= 100));
                assert!((78..=95).contains(&frame.level));
            }
        }
    }

    #[test]
    fn silence_and_reset_clear_all_bands() {
        let mut analyzer = Analyzer::new(48_000);
        for _ in 0..3000 {
            analyzer.push(f32::NAN);
        }
        assert_eq!(analyzer.full(), Spectrum::default());
        for _ in 0..3000 {
            analyzer.push(1.0);
        }
        analyzer.clear();
        let frame = analyzer.full().json();
        assert_eq!(frame.as_object().unwrap().len(), 2);
        assert_eq!(frame["level"], 0.0);
        let bands = frame["bands"].as_array().unwrap();
        assert_eq!(bands.len(), 32);
        assert!(bands.iter().all(|x| x == &0.0));
    }
}
