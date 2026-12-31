//! Single source for Rust wire names, permissions, polling limits and SDK metadata.
//! A period of zero means event-driven. Only the optional subset can appear in uses.
use serde::{Deserialize, Serialize};

macro_rules! channels {
    (
        $($base:ident => ($key:literal, $scope:literal, $ms:literal, $type:literal)),+ ;
        $($opt:ident => ($name:literal, $period:literal, $ts:literal)),+ $(,)?
    ) => {
        #[derive(Serialize,Deserialize,Clone,Copy,Debug,PartialEq,Eq,Ord,PartialOrd)]
        pub enum Permission { $(#[serde(rename=$name)] $opt),+ }
        #[derive(Serialize,Deserialize,Clone,Copy,Debug,PartialEq,Eq,Ord,PartialOrd)]
        pub enum Channel {
            $(#[serde(rename=$key)] $base,)+
            $(#[serde(rename=$name)] $opt),+
        }
        impl Channel {
            pub fn key(self) -> &'static str {
                match self { $(Self::$base => $key,)+ $(Self::$opt => $name),+ }
            }
            pub fn period(self) -> u64 {
                match self { $(Self::$base => $ms,)+ $(Self::$opt => $period),+ }
            }
            pub fn permission(self) -> Option<Permission> {
                match self { $(Self::$base => None,)+ $(Self::$opt => Some(Permission::$opt)),+ }
            }
        }
        #[cfg(test)]
        pub const ALL: &[Channel] = &[$(Channel::$base,)+ $(Channel::$opt),+];
        #[cfg(test)]
        fn schema() -> serde_json::Value {
            use serde_json::json;
            let mut rows = Vec::new();
            $(rows.push(json!({"key":$key,"scope":$scope,"periodMs":$ms,"type":$type}));)+
            $(rows.push(json!({"key":$name,"scope":"optional","periodMs":$period,"type":$ts,
                                "label":concat!("permissions",stringify!($opt))}));)+
            json!({"apiVersion":1,"channels":rows})
        }
    }
}

channels! {
    Clock => ("clock", "base", 1000, "Readonly<{ unixMs: number }>"),
    Params => ("params", "base", 0, "Readonly<Record<string, string | number | boolean>>"),
    Playback => ("playback", "base", 0, "Readonly<{ paused: boolean }>"),
    Reason => ("playback.reason", "base", 0, "'playing' | 'manual' | 'fullscreen' | 'maximized' | 'battery' | 'unknown'"),
    Fps => ("playback.fps", "base", 1000, "Readonly<{ target: number, actual: number | null }>"),
    Viewport => ("playback.viewport", "base", 0, "Readonly<{ width: number, height: number, scaleFactor: number, zoom: number, visibleRect: Rect }>"),
    Layout => ("layout", "effect", 2000, "Readonly<{ viewport: Rect, timeOrigin: number, occupiedAreas: readonly Rect[] }>"),
    Cursor => ("cursor", "effect", 34, "Readonly<{ x: number, y: number }> | null"),
    Trail => ("trail", "effect", 0, "Readonly<{ kind: 'custom', color: string, duration: number, opacity: number, count: number }>") ;
    Theme => ("system.theme", 2000, "'light' | 'dark'"),
    Language => ("system.language", 5000, "string"),
    Load => ("system.load", 2000, "Readonly<{ cpu: number, memory: number }>"),
    Power => ("system.power", 5000, "Readonly<{ source: 'ac' | 'battery' | 'unknown', battery: number | null }>"),
    Audio => ("audio.spectrum", 50, "Readonly<{ bands: Spectrum, level: number }>"),
    Icons => ("desktop.icons", 2000, "readonly Rect[]"),
    Accent => ("system.accentColor", 2000, "string"),
    TimeFormat => ("system.timeFormat", 5000, "'12h' | '24h'"),
    Accessibility => ("system.accessibility", 2000, "Readonly<{ highContrast: boolean, reducedMotion: boolean }>"),
    Uptime => ("system.uptime", 1000, "Readonly<{ seconds: number }>"),
    WorkArea => ("display.workArea", 2000, "Rect"),
    Beat => ("audio.beat", 50, "Readonly<{ strength: number, bass: number }>")
}

#[cfg(test)]
#[test]
fn sdk_matches_the_registry() {
    use std::{fs, path::Path};
    let schema = schema();
    let rows = schema["channels"].as_array().unwrap();
    let mut types = String::new();
    let mut labels = String::from("// Generated from wallpaper_api/catalog.rs. Run pnpm api:generate.\nexport const channels = {\n");
    for (row, &channel) in rows.iter().zip(ALL) {
        let name = row["key"].as_str().unwrap();
        assert_eq!(channel.key(), name);
        assert!(name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.'));
        assert_eq!(
            serde_json::from_str::<Channel>(&format!("\"{name}\"")).unwrap(),
            channel
        );
        let key = if name.contains('.') {
            format!("'{name}'")
        } else {
            name.to_owned()
        };
        types.push_str(&format!(
            "  readonly {key}: {}\n",
            row["type"].as_str().unwrap()
        ));
        if let Some(label) = row["label"].as_str() {
            labels.push_str(&format!("  '{name}': ['{label}', '{label}Hint'],\n"));
        }
    }
    labels.truncate(labels.len() - 2);
    labels.push_str("\n} as const\n");
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let sdk = root.join("../skills/wallitor");
    for (path, contents) in [
        (
            sdk.join("schema.json"),
            format!("{}\n", serde_json::to_string_pretty(&schema).unwrap()),
        ),
        (
            sdk.join("wallitor.d.ts"),
            include_str!("wallitor.d.ts.in").replace("/* channels */", types.trim_end()),
        ),
        (root.join("src/ts/apiChannels.ts"), labels),
    ] {
        let expected = contents.replace("\r\n", "\n");
        if std::env::var_os("WALLITOR_GENERATE_PREVIEW").is_some() {
            fs::write(&path, &expected).unwrap();
        }
        assert_eq!(
            fs::read_to_string(&path).unwrap().replace("\r\n", "\n"),
            expected,
            "Run pnpm api:generate to update {}",
            path.display()
        );
    }
}
