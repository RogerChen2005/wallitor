//! Synthetic only. No Windows or audio access from previews.
use super::registry::{ready, status};
use serde_json::{json, Value};
use std::f64::consts::TAU;

pub(super) fn demo(name: &str, frame: u64) -> Value {
    let t = frame as f64 / 20.;
    match name {
        "system.accentColor" => ready("#397FE8"),
        "system.timeFormat" => ready("24h"),
        "system.accessibility" => ready(json!({"highContrast":false,"reducedMotion":false})),
        "system.uptime" => ready(json!({"seconds":7200+frame/20})),
        "display.workArea" => ready(json!({"x":0,"y":0,"width":1,"height":0.95})),
        "audio.beat" => {
            // A 100 BPM pulse for the in-app preview. The first frame is
            // also the fixed snapshot used by the offline authoring tool.
            let phase = frame % 12;
            let bass = [65, 56, 48, 41, 35, 31, 28, 26, 25, 25, 25, 25][phase as usize];
            ready(json!({"strength":if phase == 0 {0.4} else {0.0},"bass":f64::from(bass)/100.0}))
        }
        "playback.fps" => ready(json!({"target":30,"actual":30})),
        "playback.viewport" => ready(json!({"width":1280,"height":720,"scaleFactor":1.0,
            "zoom":1.0,"visibleRect":{"x":0.0,"y":0.0,"width":1.0,"height":1.0}})),
        "system.theme" => ready("dark"),
        "system.language" => ready("zh-CN"),
        "system.power" => ready(json!({"source":"battery","battery":0.76})),
        "system.load" => ready(json!({"cpu":0.29+0.1*(t*0.6).sin(),"memory":0.53})),
        "desktop.icons" => ready(
            [(0.33, 0.31), (0.33, 0.43), (0.33, 0.55), (0.47, 0.81)]
                .map(|(x, y)| json!({"x":x,"y":y,"width":0.065,"height":0.10})),
        ),
        "audio.spectrum" => {
            let bands: [f64; 32] = std::array::from_fn(|i| {
                let x = i as f64 / 32.;
                let ripple = (x * TAU * 3. + t * 5.).sin() * 0.21 + (x * TAU + t * 2.).cos() * 0.16;
                ((0.52 + ripple) * (1. - x * 0.45) * 1000.).round() / 1000.
            });
            ready(json!({"bands":bands,"level":0.41}))
        }
        "clock" => ready(json!({"unixMs":1_798_610_400_000_u64+(frame/20)*1000})),
        "playback" => ready(json!({"paused":false})),
        "params" => ready(json!({})),
        _ => status("denied"),
    }
}
