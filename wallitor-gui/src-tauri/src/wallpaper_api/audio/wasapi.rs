//! The only device opened is the default multimedia render endpoint. Mix
//! format, packets and device identity stay within this COM apartment.
use super::spectrum::{Analyzer, Frame, Mode};
use std::{
    ptr,
    time::{Duration, Instant},
};
use windows::Win32::{
    Media::{
        Audio::{
            eMultimedia, eRender, IAudioCaptureClient, IAudioClient, IMMDevice,
            IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY,
            AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK,
            WAVEFORMATEX, WAVEFORMATEXTENSIBLE, WAVE_FORMAT_PCM,
        },
        KernelStreaming::{KSDATAFORMAT_SUBTYPE_PCM, WAVE_FORMAT_EXTENSIBLE},
        Multimedia::{KSDATAFORMAT_SUBTYPE_IEEE_FLOAT, WAVE_FORMAT_IEEE_FLOAT},
    },
    System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED,
    },
};

pub(super) struct Apartment;

impl Apartment {
    pub(super) fn enter() -> Option<Self> {
        // SAFETY: called on a dedicated thread. Keep all COM values on
        // this thread and release them before dropping the guard.
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok().ok()? };
        Some(Self)
    }
}

impl Drop for Apartment {
    fn drop(&mut self) {
        // SAFETY: paired with the successful CoInitializeEx in enter().
        unsafe { CoUninitialize() }
    }
}

#[derive(Clone, Copy)]
enum Encoding {
    Float32,
    Float64,
    Offset8,
    Pcm16,
    Pcm24,
    Pcm32,
}

struct Format {
    encoding: Encoding,
    frame_bytes: usize,
    channels: usize,
    rate: u32,
}

impl Format {
    fn parse(base: WAVEFORMATEX, tag: u32) -> Option<Self> {
        let channels = usize::from(base.nChannels);
        let rate = base.nSamplesPerSec;
        let bits = base.wBitsPerSample;
        let frame_bytes = usize::from(base.nBlockAlign);
        if !(1..=32).contains(&channels)
            || !(8_000..=192_000).contains(&rate)
            || frame_bytes != usize::from(bits / 8) * channels
        {
            return None;
        }
        let encoding = match (tag, bits) {
            (WAVE_FORMAT_IEEE_FLOAT, 32) => Encoding::Float32,
            (WAVE_FORMAT_IEEE_FLOAT, 64) => Encoding::Float64,
            (WAVE_FORMAT_PCM, 8) => Encoding::Offset8,
            (WAVE_FORMAT_PCM, 16) => Encoding::Pcm16,
            (WAVE_FORMAT_PCM, 24) => Encoding::Pcm24,
            (WAVE_FORMAT_PCM, 32) => Encoding::Pcm32,
            _ => return None,
        };
        Some(Self {
            encoding,
            frame_bytes,
            channels,
            rate,
        })
    }

    unsafe fn from_mix(ptr: *const WAVEFORMATEX) -> Option<Self> {
        // SAFETY: caller holds the GetMixFormat allocation. Its cbSize
        // specifies the number of bytes available beyond WAVEFORMATEX.
        let base = unsafe { ptr.as_ref().copied()? };
        let tag = u32::from(base.wFormatTag);
        if tag != WAVE_FORMAT_EXTENSIBLE {
            return Self::parse(base, tag);
        }
        if size_of::<WAVEFORMATEX>() + usize::from(base.cbSize) < size_of::<WAVEFORMATEXTENSIBLE>()
        {
            return None;
        }
        let subtype = unsafe { (*ptr.cast::<WAVEFORMATEXTENSIBLE>()).SubFormat };
        Self::parse(
            base,
            match subtype {
                KSDATAFORMAT_SUBTYPE_IEEE_FLOAT => WAVE_FORMAT_IEEE_FLOAT,
                KSDATAFORMAT_SUBTYPE_PCM => WAVE_FORMAT_PCM,
                _ => return None,
            },
        )
    }

    fn mono(&self, frame: &[u8]) -> f32 {
        // frame_bytes and bits per channel were validated in parse().
        let samples = frame.chunks_exact(self.frame_bytes / self.channels);
        let sum: f32 = samples
            .map(|s| match self.encoding {
                Encoding::Float32 => f32::from_le_bytes(s.try_into().unwrap()),
                Encoding::Float64 => f64::from_le_bytes(s.try_into().unwrap()) as f32,
                Encoding::Offset8 => (s[0] as f32 - 128.0) / 128.0,
                Encoding::Pcm16 => i16::from_le_bytes(s.try_into().unwrap()) as f32 / 32768.0,
                Encoding::Pcm24 => i32::from_le_bytes([0, s[0], s[1], s[2]]) as f32 / 2147483648.0,
                Encoding::Pcm32 => i32::from_le_bytes(s.try_into().unwrap()) as f32 / 2147483648.0,
            })
            .sum();
        sum / self.channels as f32
    }
}

pub(super) struct Stream {
    reader: IAudioCaptureClient,
    client: IAudioClient,
    enumerator: IMMDeviceEnumerator,
    endpoint_id: Vec<u16>,
    checked: Instant,
    format: Format,
    max_frames: u32,
    analyzer: Analyzer,
}

fn endpoint_id(device: &IMMDevice) -> Option<Vec<u16>> {
    // SAFETY: GetId returns a NUL-terminated COM allocation. Copy it for
    // internal equality checks only and free that allocation on this thread.
    unsafe {
        let id = device.GetId().ok()?;
        if id.is_null() {
            return None;
        }
        let owned = id.as_wide().to_vec();
        CoTaskMemFree(Some(id.0.cast()));
        Some(owned)
    }
}

impl Stream {
    pub(super) fn open() -> Option<Self> {
        // SAFETY: the capture worker has initialized COM. The mix format
        // is passed back to the originating client before being freed.
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eRender, eMultimedia)
                .ok()?;
            let endpoint_id = endpoint_id(&device)?;
            let client: IAudioClient = device.Activate(CLSCTX_ALL, None).ok()?;
            let mix = client.GetMixFormat().ok()?;
            let format = Format::from_mix(mix).and_then(|format| {
                // 150 ms holds three analysis periods even under timer jitter.
                client
                    .Initialize(
                        AUDCLNT_SHAREMODE_SHARED,
                        AUDCLNT_STREAMFLAGS_LOOPBACK,
                        1_500_000,
                        0,
                        mix,
                        None,
                    )
                    .ok()?;
                Some(format)
            });
            CoTaskMemFree(Some(mix.cast()));
            let format = format?;
            let max_frames = client.GetBufferSize().ok()?;
            if max_frames == 0 || max_frames > format.rate * 2 {
                return None;
            }
            let reader: IAudioCaptureClient = client.GetService().ok()?;
            let analyzer = Analyzer::new(format.rate);
            client.Start().ok()?;
            Some(Self {
                reader,
                client,
                enumerator,
                endpoint_id,
                checked: Instant::now(),
                format,
                max_frames,
                analyzer,
            })
        }
    }

    pub(super) fn read(&mut self, mode: Mode) -> Option<Frame> {
        // SAFETY: confined to the owning thread. A nonempty packet is always
        // released before the next GetBuffer, even on unexpected frame data.
        unsafe {
            if self.checked.elapsed() >= Duration::from_secs(1) {
                let device = self
                    .enumerator
                    .GetDefaultAudioEndpoint(eRender, eMultimedia)
                    .ok()?;
                if endpoint_id(&device)? != self.endpoint_id {
                    return None;
                }
                self.checked = Instant::now();
            }
            let mut received = false;
            // Never spin on a driver continuously reporting available data.
            for _ in 0..64 {
                let mut data = ptr::null_mut();
                let mut frames = 0;
                let mut flags = 0;
                self.reader
                    .GetBuffer(&mut data, &mut frames, &mut flags, None, None)
                    .ok()?;
                if frames == 0 {
                    break;
                }
                let silent = flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0;
                if frames > self.max_frames || (!silent && data.is_null()) {
                    let _ = self.reader.ReleaseBuffer(frames);
                    return None;
                }
                if flags & AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY.0 as u32 != 0 {
                    self.analyzer.clear();
                }
                if silent {
                    // WASAPI may leave the buffer undefined when silent.
                    self.analyzer.silence(frames as usize);
                } else {
                    let bytes = frames as usize * self.format.frame_bytes;
                    let packet = std::slice::from_raw_parts(data, bytes);
                    for frame in packet.chunks_exact(self.format.frame_bytes) {
                        self.analyzer.push(self.format.mono(frame));
                    }
                }
                self.reader.ReleaseBuffer(frames).ok()?;
                received = true;
            }
            // Some devices stop delivering loopback packets completely when idle.
            if !received {
                self.analyzer.clear();
                return Some(Frame::silent(mode));
            }
            Some(self.analyzer.analyze(mode))
        }
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        // SAFETY: the stream is only constructed after Start succeeds.
        unsafe {
            let _ = self.client.Stop();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stereo(bits: u16) -> WAVEFORMATEX {
        WAVEFORMATEX {
            nSamplesPerSec: 48_000,
            nChannels: 2,
            nBlockAlign: bits / 4,
            wBitsPerSample: bits,
            ..Default::default()
        }
    }

    #[test]
    fn accepts_extensible_float_and_rejects_an_unknown_subtype() {
        let mut descriptor = WAVEFORMATEXTENSIBLE {
            Format: WAVEFORMATEX {
                wFormatTag: WAVE_FORMAT_EXTENSIBLE as u16,
                cbSize: (size_of::<WAVEFORMATEXTENSIBLE>() - size_of::<WAVEFORMATEX>()) as u16,
                ..stereo(32)
            },
            SubFormat: KSDATAFORMAT_SUBTYPE_IEEE_FLOAT,
            ..Default::default()
        };
        // SAFETY: the pointer is derived from the complete live descriptor.
        let parse = |d: &WAVEFORMATEXTENSIBLE| unsafe { Format::from_mix(ptr::from_ref(d).cast()) };
        assert!(matches!(
            parse(&descriptor).unwrap().encoding,
            Encoding::Float32
        ));
        descriptor.SubFormat = Default::default();
        assert!(parse(&descriptor).is_none());
    }

    #[test]
    fn decoded_stereo_is_mixed_and_sign_extended() {
        let pcm = Format::parse(stereo(16), WAVE_FORMAT_PCM).unwrap();
        assert_eq!(pcm.mono(&[0, 0x40, 0, 0xc0]), 0.0);
        let pcm = Format::parse(stereo(24), WAVE_FORMAT_PCM).unwrap();
        assert_eq!(pcm.mono(&[0, 0, 0x80, 0, 0, 0]), -0.5);
        let float = Format::parse(stereo(32), WAVE_FORMAT_IEEE_FLOAT).unwrap();
        assert_eq!(float.mono(&[0, 0, 0, 0x3f, 0, 0, 0, 0]), 0.25);
    }

    #[test]
    fn invalid_mix_descriptors_are_rejected_before_reading_any_data() {
        let mut base = stereo(32);
        base.wFormatTag = WAVE_FORMAT_EXTENSIBLE as u16;
        assert!(unsafe { Format::from_mix(&base) }.is_none());
        base.nBlockAlign = 6;
        assert!(Format::parse(base, WAVE_FORMAT_IEEE_FLOAT).is_none());
        assert!(Format::parse(stereo(16), WAVE_FORMAT_IEEE_FLOAT).is_none());
        assert!(Format::parse(stereo(32), 0).is_none());
    }
}
