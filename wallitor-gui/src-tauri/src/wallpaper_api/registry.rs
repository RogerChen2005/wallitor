//! Fixed API registry. Only the trusted player polls. Script listeners cannot
//! alter the permission set, drive native work, or increase sample rates.
use super::{audio, geometry::Plane, preview::demo, system};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    time::{Duration, Instant},
};

macro_rules! sensors {
    ($($variant:ident => ($name:literal,$period:literal)),+ $(,)?)=>{
        #[derive(Serialize,Deserialize,Clone,Copy,Debug,PartialEq,Eq,Ord,PartialOrd)]
        pub enum Permission { $(#[serde(rename=$name)] $variant),+ }
        const SENSORS:&[(&str,Permission,u64)]=&[$(($name,Permission::$variant,$period)),+];
    }
}
sensors! {
    Theme=>("system.theme",2000),
    Language=>("system.language",5000),
    Load=>("system.load",2000),
    Power=>("system.power",5000),
    Audio=>("audio.spectrum",50),
    Icons=>("desktop.icons",2000),
}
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
    pub next_ms: u64,
}

pub(super) struct Input<'a> {
    pub grants: &'a BTreeSet<Permission>,
    pub options: &'a Value,
    pub paused: bool,
    pub hwnd: Option<usize>,
    pub frame: u64,
}

impl Input<'_> {
    fn read(&self, key: &str, sensor: Permission) -> Value {
        let Some(handle) = self.hwnd else {
            return demo(key, self.frame);
        };
        use Permission::*;
        let result = match sensor {
            Theme => system::theme(),
            Language => system::language(),
            Load => system::load(),
            Power => system::power(),
            Audio => audio::sample(),
            Icons => return Plane::new(self.options).regions(handle, true, self.options),
        };
        result.map(ready).unwrap_or_else(|| status("unavailable"))
    }
}

#[derive(Default)]
pub(super) struct Schedule {
    last: BTreeMap<&'static str, (Value, Instant)>,
    paused: bool,
}

impl Schedule {
    pub fn tick(&mut self, input: Input<'_>, refresh: bool) -> Batch {
        let mut out = Batch {
            snapshots: Map::new(),
            next_ms: 1000,
        };
        let force = refresh || input.paused != self.paused || self.last.is_empty();
        self.paused = input.paused;
        let now = Instant::now();
        let wall = chrono::Utc::now().timestamp_millis();
        let mut publish =
            |key: &'static str, enabled: bool, period: u64, read: &dyn Fn() -> Value| {
                if !force {
                    if let Some((_, due)) = self.last.get(key) {
                        if *due > now {
                            out.next_ms = out
                                .next_ms
                                .min(due.duration_since(now).as_millis() as u64 + 1);
                            return;
                        }
                    }
                }
                let value = if !enabled {
                    status("denied")
                } else if input.paused && key != "playback" {
                    status("paused")
                } else {
                    read()
                };
                let delay = if !enabled || input.paused {
                    60000
                } else if value["status"] == "pending" {
                    100
                } else {
                    period
                };
                // A periodic Shell scan is asynchronous. Keep the previous
                // geometry during that short wait, never across a reset.
                if !force && value["status"] == "pending" {
                    if let Some((previous, due)) = self.last.get_mut(key) {
                        if previous["status"] == "ready" {
                            *due = now + Duration::from_millis(delay);
                            out.next_ms = out.next_ms.min(delay);
                            return;
                        }
                    }
                }
                if force || self.last.get(key).is_none_or(|(prior, _)| prior != &value) {
                    out.snapshots.insert(key.to_owned(), value.clone());
                }
                self.last
                    .insert(key, (value, now + Duration::from_millis(delay)));
                out.next_ms = out.next_ms.min(delay);
            };
        publish("playback", true, 60000, &|| {
            ready(json!({"paused":input.paused}))
        });
        publish("clock", true, 1000 - wall.rem_euclid(1000) as u64, &|| {
            if input.hwnd.is_some() {
                ready(json!({"unixMs":wall}))
            } else {
                demo("clock", input.frame)
            }
        });
        let opts = input.options;
        publish("params", true, 60000, &|| ready(&opts["params"]));
        for &(key, sensor, period) in SENSORS {
            publish(key, input.grants.contains(&sensor), period, &|| {
                input.read(key, sensor)
            });
        }
        let trail = &opts["trail"];
        let custom = trail["kind"] == "custom" && trail["opacity"].as_f64() != Some(0.);
        publish("trail", custom, 60000, &|| {
            ready(json!({
                "kind":"custom","color":trail["color"].as_str().unwrap_or("#70caff"),
                "duration":trail["duration"].as_f64().unwrap_or(420.).round(),
                "opacity":trail["opacity"].as_f64().unwrap_or(80.),
                "count":trail["count"].as_u64().unwrap_or(16)
            }))
        });
        publish(
            "cursor",
            custom && trail["opacity"].as_f64() != Some(0.),
            34,
            &|| {
                input
                    .hwnd
                    .map(|h| Plane::new(opts).point(h))
                    .unwrap_or_else(|| ready(Value::Null))
            },
        );
        publish(
            "layout",
            opts["icon_mode"] == "custom" || opts["sync_displays"] == true,
            2000,
            &|| {
                if let Some(handle) = input.hwnd {
                    Plane::new(opts).regions(handle, false, opts)
                } else {
                    ready(
                        json!({"viewport":{"x":0,"y":0,"width":1,"height":1},"timeOrigin":0,
                "occupiedAreas":if opts["icon_mode"]=="custom" {demo("desktop.icons",0)["value"].clone()}else{json!([])}}),
                    )
                }
            },
        );
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn preview(grants: &BTreeSet<Permission>, paused: bool) -> Batch {
        Schedule::default().tick(
            Input {
                grants,
                paused,
                hwnd: None,
                frame: 0,
                options: &json!({"params":{}}),
            },
            true,
        )
    }
    #[test]
    fn no_implicit_permissions_or_stale_values() {
        let blocked = preview(&BTreeSet::new(), false);
        for &(key, grant, _) in SENSORS {
            assert_eq!(blocked.snapshots[key], status("denied"));
            let set = BTreeSet::from([grant]);
            let only = preview(&set, false);
            for &(other, flag, _) in SENSORS {
                assert_eq!(only.snapshots[other]["status"] == "ready", flag == grant);
            }
            assert_eq!(preview(&set, true).snapshots[key], status("paused"));
        }
        assert_eq!(
            blocked.snapshots["playback"],
            ready(json!({"paused":false}))
        );
        assert!(blocked.next_ms <= 1000);
    }
    #[test]
    fn old_avoidance_does_not_grant_individual_rectangles() {
        let options = json!({"params":{},"icon_mode":"custom"});
        let data = Schedule::default().tick(
            Input {
                grants: &BTreeSet::new(),
                paused: false,
                hwnd: None,
                frame: 0,
                options: &options,
            },
            true,
        );
        assert_eq!(data.snapshots["desktop.icons"], status("denied"));
        assert_eq!(data.snapshots["layout"]["status"], "ready");
    }

    #[test]
    fn author_preview_is_a_fixed_rust_snapshot() {
        let grants = SENSORS.iter().map(|s| s.1).collect();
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
