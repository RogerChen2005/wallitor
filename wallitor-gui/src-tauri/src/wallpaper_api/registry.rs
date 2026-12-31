//! Only active channels are sampled. A read is a single snapshot; a watch
//! remains scheduled until its last listener leaves the private frame port.
use super::{
    audio,
    catalog::{Channel, Permission},
    geometry::Plane,
    preview::demo,
    system,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    time::{Duration, Instant},
};

pub(super) fn status(code: &str) -> Value {
    json!({"status":code,"value":null})
}
pub(super) fn ready(value: impl Serialize) -> Value {
    json!({"status":"ready","value":value})
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    pub snapshots: Map<String, Value>,
    // Zero means no timer. Paused, denied and event-only keys never poll.
    pub next_ms: u64,
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct Metrics {
    pub preview: Option<super::geometry::PreviewBox>,
    pub reason: Option<String>,
    pub target: Option<u32>,
    pub actual: Option<f64>,
}

pub(super) struct Input<'a> {
    pub grants: &'a BTreeSet<Permission>,
    pub options: &'a Value,
    pub paused: bool,
    pub hwnd: Option<usize>,
    pub frame: u64,
    pub metrics: &'a Metrics,
}

#[cfg(test)]
thread_local! {
    static READS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

impl Input<'_> {
    fn enabled(&self, key: Channel) -> bool {
        let opts = self.options;
        match key {
            Channel::Layout => opts["icon_mode"] == "custom" || opts["sync_displays"] == true,
            Channel::Cursor if opts["pointer"] == true => true,
            Channel::Trail | Channel::Cursor => {
                opts["trail"]["kind"] == "custom" && opts["trail"]["opacity"].as_f64() != Some(0.)
            }
            _ => key.permission().is_none_or(|p| self.grants.contains(&p)),
        }
    }

    fn read(&self, key: Channel, audio: &audio::Demand) -> Value {
        #[cfg(test)]
        READS.set(READS.get() + 1);
        use Channel::*;
        let opts = self.options;
        match key {
            Playback => return ready(json!({"paused":self.paused})),
            Reason => {
                let reason = if !self.paused {
                    "playing"
                } else {
                    self.metrics
                        .reason
                        .as_deref()
                        .filter(|v| matches!(*v, "manual" | "fullscreen" | "maximized" | "battery"))
                        .unwrap_or("unknown")
                };
                return ready(reason);
            }
            Fps if self.hwnd.is_some() => {
                let target = self
                    .metrics
                    .target
                    .filter(|n| matches!(n, 15 | 24 | 30 | 60))
                    .unwrap_or(0);
                let actual = self
                    .metrics
                    .actual
                    .filter(|v| !self.paused && v.is_finite() && (0.0..=1000.).contains(v));
                return ready(json!({"target":target,"actual":actual}));
            }
            Params => return ready(&opts["params"]),
            Viewport => {
                return match (self.hwnd, &self.metrics.preview) {
                    (Some(h), _) => Plane::new(opts).player_viewport(h),
                    (None, Some(rect)) => rect.snapshot(),
                    (None, None) => demo(key.key(), self.frame),
                }
            }
            Trail => {
                let trail = &opts["trail"];
                return ready(json!({
                    "kind":"custom","color":trail["color"].as_str().unwrap_or("#70caff"),
                    "duration":trail["duration"].as_f64().unwrap_or(420.).round(),
                    "opacity":trail["opacity"].as_f64().unwrap_or(80.),
                    "count":trail["count"].as_u64().unwrap_or(16)
                }));
            }
            Cursor => {
                return self
                    .hwnd
                    .map(|h| Plane::new(opts).point(h))
                    .unwrap_or_else(|| ready(Value::Null))
            }
            Layout => {
                return if let Some(h) = self.hwnd {
                    Plane::new(opts).regions(h, false, opts)
                } else {
                    ready(
                        json!({"viewport":{"x":0,"y":0,"width":1,"height":1},"timeOrigin":0,
                    "occupiedAreas":if opts["icon_mode"]=="custom" {demo("desktop.icons",0)["value"].clone()}else{json!([])}}),
                    )
                }
            }
            _ => {}
        }
        let Some(handle) = self.hwnd else {
            return demo(key.key(), self.frame);
        };
        let result = match key {
            Clock => return ready(json!({"unixMs":chrono::Utc::now().timestamp_millis()})),
            Theme => system::theme(),
            Language => system::language(),
            // CPU usage needs two observations, including for a single get().
            Load => {
                return system::load()
                    .map(ready)
                    .unwrap_or_else(|| status("pending"))
            }
            Power => system::power(),
            Audio => {
                return audio
                    .sample()
                    .map(ready)
                    .unwrap_or_else(|| status("pending"))
            }
            Icons => return Plane::new(opts).regions(handle, true, opts),
            Beat => return audio.beat().map(ready).unwrap_or_else(|| status("pending")),
            Accent => system::accent_color(),
            TimeFormat => system::time_format(),
            Accessibility => system::accessibility(),
            Uptime => system::uptime(),
            WorkArea => Plane::new(opts).work_area(handle),
            Playback | Reason | Fps | Params | Cursor | Trail | Layout | Viewport => unreachable!(),
        };
        result.map(ready).unwrap_or_else(|| status("unavailable"))
    }
}

struct Cached {
    value: Value,
    due: Option<Instant>,
    pending_since: Option<Instant>,
}
#[derive(Default)]
pub(super) struct Schedule {
    last: BTreeMap<Channel, Cached>,
    watching: BTreeSet<Channel>,
    paused: bool,
    audio: audio::Demand,
}
impl Schedule {
    pub fn tick(
        &mut self,
        input: Input<'_>,
        refresh: bool,
        watch: BTreeSet<Channel>,
        once: BTreeSet<Channel>,
    ) -> Batch {
        let mut out = Batch {
            snapshots: Map::new(),
            next_ms: 0,
        };
        let force = refresh || self.paused != input.paused;
        self.paused = input.paused;
        if force {
            self.last.clear();
        }
        let now = Instant::now();
        let mut next: Option<Instant> = None;
        let mut keep_spectrum = false;
        let mut keep_beat = false;
        for &key in watch.union(&once) {
            let enabled = input.enabled(key);
            let report = matches!(key, Channel::Playback | Channel::Reason | Channel::Fps);
            let allowed = enabled && (!input.paused || report);
            let repeat = allowed && !input.paused && watch.contains(&key);
            let deliver = force || once.contains(&key) || !self.watching.contains(&key);
            let cached = self.last.get(&key);
            // A one-shot read or a new subscription may follow an unobserved
            // resize. A viewport has no timer that could invalidate the cache.
            let sample = (key == Channel::Viewport && deliver)
                || cached.is_none_or(|c| c.due.is_some_and(|due| due <= now));
            if sample {
                let mut value = if !enabled {
                    status("denied")
                } else if !allowed {
                    status("paused")
                } else {
                    input.read(key, &self.audio)
                };
                let mut waiting = None;
                // A preview has no HWND. Only these fixtures change with
                // frame time. Option and permission changes force a refresh.
                let mut delay = if input.hwnd.is_none()
                    && !matches!(
                        key,
                        Channel::Clock
                            | Channel::Uptime
                            | Channel::Load
                            | Channel::Audio
                            | Channel::Beat
                    ) {
                    0
                } else {
                    key.period()
                };
                if key == Channel::Clock {
                    if let Some(ms) = value["value"]["unixMs"].as_i64() {
                        delay = 1000 - ms.rem_euclid(1000) as u64;
                    }
                }
                if value["status"] == "pending" {
                    let start = cached.and_then(|c| c.pending_since).unwrap_or(now);
                    if now.duration_since(start) >= Duration::from_secs(2) {
                        value = status("unavailable");
                    } else {
                        waiting = Some(start);
                        delay = if key == Channel::Load {
                            key.period()
                        } else {
                            100
                        };
                        // Avoid flicker while a background shell scan finishes.
                        if let Some(prior) =
                            cached.filter(|p| repeat && !deliver && p.value["status"] == "ready")
                        {
                            value = prior.value.clone();
                        }
                    }
                }
                if deliver || cached.is_none_or(|p| p.value != value) {
                    out.snapshots.insert(key.key().to_owned(), value.clone());
                }
                let due = (allowed && delay > 0).then(|| now + Duration::from_millis(delay));
                self.last.insert(
                    key,
                    Cached {
                        value,
                        due,
                        pending_since: waiting,
                    },
                );
            } else if deliver {
                out.snapshots
                    .insert(key.key().to_owned(), self.last[&key].value.clone());
            }
            let entry = &self.last[&key];
            if repeat || entry.value["status"] == "pending" {
                if let Some(due) = entry.due {
                    next = Some(next.map_or(due, |n| n.min(due)));
                }
                keep_spectrum |= key == Channel::Audio;
                keep_beat |= key == Channel::Beat;
            }
        }
        self.audio.retain(keep_spectrum, keep_beat);
        self.watching = watch;
        if let Some(due) = next {
            out.next_ms = (due.saturating_duration_since(now).as_millis() as u64).max(1);
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::super::catalog::ALL;
    use super::*;
    fn preview(grants: &BTreeSet<Permission>, paused: bool) -> Batch {
        Schedule::default().tick(
            Input {
                grants,
                paused,
                hwnd: None,
                frame: 0,
                options: &json!({"params":{}}),
                metrics: &Metrics::default(),
            },
            true,
            ALL.iter().copied().collect(),
            BTreeSet::new(),
        )
    }

    #[test]
    fn no_implicit_permissions_or_stale_values() {
        let blocked = preview(&BTreeSet::new(), false);
        for &key in ALL {
            let Some(grant) = key.permission() else {
                continue;
            };
            assert_eq!(blocked.snapshots[key.key()], status("denied"));
            let set = BTreeSet::from([grant]);
            let only = preview(&set, false);
            for &other in ALL {
                if let Some(flag) = other.permission() {
                    assert_eq!(
                        only.snapshots[other.key()]["status"] == "ready",
                        flag == grant
                    );
                }
            }
            assert_eq!(preview(&set, true).snapshots[key.key()], status("paused"));
        }
        assert_eq!(
            blocked.snapshots["playback"],
            ready(json!({"paused":false}))
        );
    }

    #[test]
    fn only_active_readers_schedule_work() {
        use Channel::*;
        let grants = ALL.iter().filter_map(|k| k.permission()).collect();
        let opt = json!({"icon_mode":"custom","sync_displays":true,"pointer":true,"params":{}});
        let metrics = Metrics::default();
        let input = |paused| Input {
            grants: &grants,
            options: &opt,
            hwnd: None,
            paused,
            frame: 0,
            metrics: &metrics,
        };
        let mut s = Schedule::default();
        READS.set(0);
        let idle = s.tick(input(false), true, BTreeSet::new(), BTreeSet::new());
        assert_eq!(READS.get(), 0);
        assert!(idle.snapshots.is_empty() && s.last.is_empty());
        assert_eq!(idle.next_ms, 0);
        let single = s.tick(
            input(false),
            false,
            BTreeSet::new(),
            BTreeSet::from([Theme]),
        );
        assert_eq!(single.next_ms, 0);
        assert_eq!(single.snapshots.len(), 1);
        assert_eq!(s.last.len(), 1);
        assert_eq!(READS.get(), 1);
        let watch = BTreeSet::from([Audio, Layout]);
        let running = s.tick(input(false), false, watch.clone(), BTreeSet::new());
        assert_eq!(running.next_ms, 50);
        assert!(!running.snapshots.contains_key("desktop.icons"));
        assert_eq!(running.snapshots["layout"]["status"], "ready");
        assert_eq!(READS.get(), 3);
        let paused = s.tick(input(true), false, watch.clone(), BTreeSet::new());
        assert_eq!(paused.next_ms, 0);
        assert_eq!(paused.snapshots["audio.spectrum"], status("paused"));
        let stopped = s.tick(input(false), false, BTreeSet::new(), BTreeSet::new());
        assert_eq!(stopped.next_ms, 0);
        assert!(stopped.snapshots.is_empty());
        assert_eq!(READS.get(), 3);
    }

    #[test]
    fn preview_beat_has_its_own_pulse_and_stops_on_unsubscribe() {
        let grants = BTreeSet::from([Permission::Beat]);
        let metrics = Metrics::default();
        let input = || Input {
            grants: &grants,
            options: &Value::Null,
            hwnd: None,
            paused: false,
            frame: 0,
            metrics: &metrics,
        };
        let mut s = Schedule::default();
        let first = s.tick(
            input(),
            true,
            BTreeSet::from([Channel::Beat]),
            BTreeSet::new(),
        );
        assert_eq!(first.next_ms, 50);
        assert_eq!(first.snapshots.len(), 1);
        assert_eq!(first.snapshots["audio.beat"], demo("audio.beat", 0));
        assert_ne!(demo("audio.beat", 0), demo("audio.beat", 6));
        assert_eq!(demo("audio.beat", 0), demo("audio.beat", 12));
        assert_eq!(
            s.tick(input(), false, BTreeSet::new(), BTreeSet::new())
                .next_ms,
            0
        );
    }

    #[test]
    fn preview_static_channels_wait_for_refresh_without_polling() {
        use Channel::*;
        let grants = ALL.iter().filter_map(|k| k.permission()).collect();
        let opt = json!({"icon_mode":"custom","trail":{"kind":"custom"},"params":{}});
        let metrics = Metrics::default();
        let input = || Input {
            grants: &grants,
            options: &opt,
            hwnd: None,
            paused: false,
            frame: 0,
            metrics: &metrics,
        };
        let mut s = Schedule::default();
        let watch = BTreeSet::from([Accent, Cursor, Layout, Icons, Theme, Power, Fps, Viewport]);
        READS.set(0);
        let first = s.tick(input(), false, watch.clone(), BTreeSet::new());
        assert_eq!(first.next_ms, 0);
        assert_eq!(first.snapshots.len(), watch.len());
        assert!(first.snapshots.values().all(|v| v["status"] == "ready"));
        let idle = s.tick(input(), false, watch.clone(), BTreeSet::new());
        assert_eq!(idle.next_ms, 0);
        assert!(idle.snapshots.is_empty());
        assert_eq!(READS.get(), watch.len());
        let refresh = s.tick(input(), true, watch, BTreeSet::new());
        assert_eq!(refresh.snapshots, first.snapshots);
        assert_eq!(refresh.next_ms, 0);
    }

    #[test]
    fn pointer_and_trail_grants_are_independent_and_reads_remain_demand_driven() {
        use Channel::{Cursor, Trail};
        let metrics = Metrics::default();
        let grants = BTreeSet::new();
        let mut schedule = Schedule::default();
        let mut tick = |options: Value, paused, watch, once| {
            schedule.tick(
                Input {
                    grants: &grants,
                    options: &options,
                    hwnd: Some(0), // no player, so a permitted read never samples real input
                    paused,
                    frame: 0,
                    metrics: &metrics,
                },
                true,
                watch,
                once,
            )
        };
        let both = BTreeSet::from([Cursor, Trail]);
        let empty = BTreeSet::new();
        READS.set(0);
        for options in [
            json!({}),
            json!({"trail":{"kind":"stars"}}),
            json!({"pointer":false,"trail":{"kind":"custom","opacity":0}}),
        ] {
            let denied = tick(options, false, both.clone(), empty.clone());
            assert_eq!(denied.next_ms, 0);
            assert_eq!(denied.snapshots["cursor"], status("denied"));
            assert_eq!(denied.snapshots["trail"], status("denied"));
        }
        let opt = json!({"pointer":true,"trail":{"kind":"light"}});
        let idle = tick(opt.clone(), false, empty.clone(), empty.clone());
        assert_eq!(idle.next_ms, 0);
        assert_eq!(READS.get(), 0);
        let once = tick(opt.clone(), false, empty.clone(), both.clone());
        assert_eq!(once.next_ms, 0);
        assert_eq!(once.snapshots["cursor"], status("unavailable"));
        assert_eq!(once.snapshots["trail"], status("denied"));
        assert_eq!(READS.get(), 1);
        let active = tick(opt.clone(), false, both.clone(), empty.clone());
        assert_eq!(active.next_ms, Cursor.period());
        let paused = tick(opt.clone(), true, both.clone(), empty.clone());
        assert_eq!(paused.snapshots["cursor"], status("paused"));
        assert_eq!(paused.next_ms, 0);
        let stopped = tick(opt, false, empty.clone(), empty.clone());
        assert_eq!(stopped.next_ms, 0);
        assert_eq!(READS.get(), 2);
        let zero = tick(
            json!({"pointer":true,"trail":{"kind":"custom","opacity":0}}),
            false,
            both.clone(),
            empty.clone(),
        );
        assert_eq!(zero.next_ms, Cursor.period());
        assert_eq!(zero.snapshots["trail"], status("denied"));
        let legacy = tick(json!({"trail":{"kind":"custom"}}), false, both, empty);
        assert_eq!(legacy.next_ms, Cursor.period());
        assert_eq!(legacy.snapshots["trail"]["status"], "ready");
        let revoked = tick(json!({}), false, BTreeSet::from([Cursor]), BTreeSet::new());
        assert_eq!(revoked.next_ms, 0);
        assert_eq!(revoked.snapshots["cursor"], status("denied"));
    }

    #[test]
    fn viewport_resamples_after_a_gap_without_polling_or_leaking_preview_metrics() {
        let mut schedule = Schedule::default();
        let mut read = |width: u32, subscribed: bool, paused: bool, hwnd| {
            let metrics: Metrics = serde_json::from_value(json!({
                "preview":{"width":width,"height":360,"scaleFactor":1.5,"zoom":2.0,"x":0.5,"y":0.5}
            }))
            .unwrap();
            let input = Input {
                grants: &BTreeSet::new(),
                paused,
                options: &Value::Null,
                frame: 0,
                metrics: &metrics,
                hwnd,
            };
            let key = BTreeSet::from([Channel::Viewport]);
            let (watch, once) = if subscribed {
                (key, BTreeSet::new())
            } else {
                (BTreeSet::new(), key)
            };
            let batch = schedule.tick(input, false, watch, once);
            assert_eq!(batch.next_ms, 0);
            batch.snapshots.get("playback.viewport").cloned()
        };
        assert_eq!(
            read(640, false, false, None).unwrap()["value"]["width"],
            640
        );
        assert_eq!(
            read(800, false, false, None).unwrap()["value"]["width"],
            800
        );
        assert_eq!(read(880, true, false, None).unwrap()["value"]["width"], 880);
        assert_eq!(read(880, true, false, None), None);
        assert_eq!(read(880, true, true, None), Some(status("paused")));
        assert_eq!(read(880, true, false, Some(0)), Some(status("unavailable")));
    }

    #[test]
    fn event_only_and_denied_keys_do_not_schedule_a_timer() {
        let metrics = Metrics::default();
        let grants = BTreeSet::new();
        let input = || Input {
            grants: &grants,
            options: &Value::Null,
            hwnd: Some(1),
            paused: false,
            frame: 0,
            metrics: &metrics,
        };
        let watch = BTreeSet::from([
            Channel::Reason,
            Channel::Params,
            Channel::Icons,
            Channel::Audio,
        ]);
        let mut s = Schedule::default();
        READS.set(0);
        let batch = s.tick(input(), true, watch.clone(), BTreeSet::new());
        assert_eq!(batch.next_ms, 0);
        assert_eq!(batch.snapshots["audio.spectrum"], status("denied"));
        assert_eq!(batch.snapshots["desktop.icons"], status("denied"));
        assert_eq!(READS.get(), 2);
        let repeat = s.tick(input(), false, watch, BTreeSet::new());
        assert!(repeat.snapshots.is_empty());
        assert_eq!(repeat.next_ms, 0);
        assert_eq!(READS.get(), 2);
    }

    #[test]
    fn playback_does_not_echo_untrusted_metrics() {
        let grants = BTreeSet::new();
        let metrics = Metrics {
            preview: None,
            reason: Some("window name".into()),
            target: Some(75),
            actual: Some(5000.),
        };
        let batch = Schedule::default().tick(
            Input {
                grants: &grants,
                options: &Value::Null,
                paused: true,
                hwnd: Some(1),
                frame: 0,
                metrics: &metrics,
            },
            false,
            BTreeSet::from([Channel::Reason, Channel::Fps]),
            BTreeSet::new(),
        );
        assert_eq!(batch.snapshots["playback.reason"], ready("unknown"));
        assert_eq!(
            batch.snapshots["playback.fps"],
            ready(json!({"target":0,"actual":null}))
        );
        assert_eq!(batch.next_ms, 0);
    }

    #[test]
    fn author_preview_is_a_fixed_rust_snapshot() {
        let grants = ALL.iter().filter_map(|k| k.permission()).collect();
        let values = preview(&grants, false).snapshots;
        assert_eq!(
            values["audio.spectrum"]["value"]["bands"]
                .as_array()
                .unwrap()
                .len(),
            32
        );
        let path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../video/demoSnapshots.json");
        if std::env::var_os("WALLITOR_GENERATE_PREVIEW").is_some() {
            std::fs::write(
                &path,
                format!("{}\n", serde_json::to_string_pretty(&values).unwrap()),
            )
            .unwrap();
        }
        let expected: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        assert_eq!(Value::Object(values), expected);
    }
}
