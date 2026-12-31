use super::*;
use regex::Regex;
use std::collections::BTreeMap;
use std::sync::LazyLock;

pub(super) type Properties = BTreeMap<String, Property>;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Property {
    #[serde(rename = "type")]
    kind: String,
    label: String,
    pub(super) default: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    max: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    step: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    options: Option<Vec<String>>,
}

fn color(value: &Value) -> bool {
    value.as_str().is_some_and(|v| {
        v.len() == 7 && v.starts_with('#') && v[1..].bytes().all(|b| b.is_ascii_hexdigit())
    })
}

impl Property {
    pub(super) fn accepts(&self, value: &Value) -> bool {
        match self.kind.as_str() {
            "color" => color(value),
            "toggle" => value.is_boolean(),
            "select" => self.options.as_ref().is_some_and(|choices| {
                choices
                    .iter()
                    .any(|choice| Some(choice.as_str()) == value.as_str())
            }),
            "range" => {
                let min = self.min.unwrap_or(0.);
                let max = self.max.unwrap_or(100.);
                let step = self.step.unwrap_or(1.);
                step > 0.
                    && min < max
                    && step <= max - min
                    && value.as_f64().is_some_and(|n| (min..=max).contains(&n))
            }
            _ => false,
        }
    }

    fn valid(&self) -> bool {
        !self.label.trim().is_empty()
            && self.label.chars().count() <= 100
            && self.accepts(&self.default)
            && (self.kind == "range"
                || (self.min.is_none() && self.max.is_none() && self.step.is_none()))
            && match &self.options {
                Some(choices) => {
                    self.kind == "select"
                        && choices.len() <= 64
                        && choices.iter().enumerate().all(|(i, s)| {
                            !s.trim().is_empty()
                                && s.encode_utf16().count() <= 256
                                && !choices[..i].contains(s)
                        })
                }
                None => self.kind != "select",
            }
    }
}

// Metadata is inert. Never evaluate author JavaScript or request an external resource.
// The payload is deliberately small so controls can be enumerated without rendering.
pub(super) fn from_html(bytes: &[u8]) -> io::Result<Properties> {
    crate::wallpaper_api::validate_manifest(bytes)?;
    static SCRIPT: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)<script\s+([^>]{1,2048})>").unwrap());
    static ID: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?i)(?:^|\s)id\s*=\s*["']wallitor-properties["']"#).unwrap()
    });
    static TYPE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r#"(?i)(?:^|\s)type\s*=\s*["']application/json["']"#).unwrap());
    static END: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)</script\s*>").unwrap());
    let invalid = || io::Error::new(io::ErrorKind::InvalidData, "wallitor:badProperties");
    let html = std::str::from_utf8(bytes).map_err(|_| invalid())?;
    let mut declarations = SCRIPT.captures_iter(html).filter(|c| ID.is_match(&c[1]));
    let Some(tag) = declarations.next() else {
        return Ok(Properties::new());
    };
    if !TYPE.is_match(&tag[1]) || declarations.next().is_some() {
        return Err(invalid());
    }
    let body = &html[tag.get(0).unwrap().end()..];
    let length = END.find(body).ok_or_else(invalid)?.start();
    if length > 64 * 1024 {
        return Err(invalid());
    }
    let props: Properties = serde_json::from_str(&body[..length]).map_err(|_| invalid())?;
    if !valid(&props) {
        return Err(invalid());
    }
    Ok(props)
}

pub(super) fn valid(props: &Properties) -> bool {
    static KEY: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^[a-zA-Z][a-zA-Z0-9_-]{0,63}$").unwrap());
    props.len() <= 64
        && props.iter().all(|(name, prop)| {
            KEY.is_match(name)
                && !matches!(name.as_str(), "constructor" | "prototype")
                && prop.valid()
        })
}

pub(super) fn check_options(
    option: &Opt,
    properties: &Properties,
    kind: &str,
) -> Result<(), String> {
    let in_range =
        |v: &Value, min: f64, max: f64| v.as_f64().is_some_and(|n| (min..=max).contains(&n));
    for (key, value) in &option.extra {
        let valid = match key.as_str() {
            "volume" | "x" | "y" => in_range(value, 0., 100.),
            "speed" => in_range(value, 0.25, 4.),
            "zoom" => in_range(value, 1., 3.),
            "fit" => matches!(value.as_str(), Some("cover" | "contain" | "fill" | "none")),
            "icon_mode" => {
                matches!(value.as_str(), Some("off" | "dim"))
                    || (kind == "html" && value == "custom")
            }
            "sync_displays" | "pointer" => value.as_bool().is_some_and(|on| !on || kind == "html"),
            "trail" => value.as_object().is_some_and(|fields| {
                fields.iter().all(|(name, v)| match name.as_str() {
                    "kind" => {
                        matches!(v.as_str(), Some("off" | "light" | "stars" | "fireflies"))
                            || (kind == "html" && v == "custom")
                    }
                    "color" => color(v),
                    "duration" => in_range(v, 100., 1500.),
                    "opacity" => in_range(v, 0., 100.),
                    "count" => v.as_u64().is_some_and(|n| (4..=64).contains(&n)),
                    _ => false,
                })
            }),
            "params" => value.as_object().is_some_and(|params| {
                params
                    .iter()
                    .all(|(name, v)| properties.get(name).is_some_and(|prop| prop.accepts(v)))
            }),
            _ => false,
        };
        if !valid {
            return Err("wallitor:badOptions".into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn document(value: Value) -> String {
        format!(r#"<script id='wallitor-properties' type="application/json">{value}</script>"#)
    }

    #[test]
    fn only_html_can_opt_in_to_custom_cursor_events() {
        let option =
            serde_json::from_value(json!({"mute":true,"trail":{"kind":"custom"}})).unwrap();
        assert!(check_options(&option, &Properties::new(), "html").is_ok());
        assert!(check_options(&option, &Properties::new(), "video").is_err());
        assert!(check_options(&option, &Properties::new(), "Video").is_err());
    }

    #[test]
    fn desktop_options_are_typed_and_only_html_can_receive_data() {
        let accepts = |options: Value, kind| {
            let opt: Opt = serde_json::from_value(options).unwrap();
            check_options(&opt, &Properties::new(), kind).is_ok()
        };
        for kind in ["html", "video"] {
            for mode in ["off", "dim"] {
                assert!(accepts(
                    json!({"mute":true,"icon_mode":mode,"sync_displays":false,"pointer":false}),
                    kind
                ));
            }
            for invalid in [
                json!({"mute":true,"icon_mode":"show"}),
                json!({"mute":true,"icon_mode":true}),
                json!({"mute":true,"sync_displays":1}),
                json!({"mute":true,"sync_displays":"true"}),
                json!({"mute":true,"pointer":1}),
                json!({"mute":true,"pointer":"true"}),
            ] {
                assert!(!accepts(invalid, kind));
            }
            for sensitive in [
                json!({"mute":true,"icon_mode":"custom"}),
                json!({"mute":true,"sync_displays":true}),
                json!({"mute":true,"pointer":true}),
            ] {
                assert_eq!(accepts(sensitive, kind), kind == "html");
            }
        }
    }

    #[test]
    fn metadata_is_optional_and_constrains_overrides() {
        assert!(from_html(b"<html></html>").unwrap().is_empty());
        let page = document(json!({
            "a":{"label":"Size","type":"range","min":0,"max":12,"default":4},
            "b":{"label":"Color","type":"color","default":"#ff1245"},
            "c":{"label":"Sparkle","type":"toggle","default":true},
            "d":{"label":"Theme","type":"select","options":["day","night"],"default":"day"}
        }));
        let props = from_html(page.as_bytes()).unwrap();
        let options =
            |params: Value| serde_json::from_value(json!({"mute":true,"params":params})).unwrap();
        assert!(check_options(
            &options(json!({"a":5,"b":"#aeff11","c":false,"d":"night"})),
            &props,
            "html"
        )
        .is_ok());
        for value in [
            json!({"a":13}),
            json!({"b":"bad"}),
            json!({"c":2}),
            json!({"d":"bad"}),
            json!({"e":1}),
        ] {
            assert!(check_options(&options(value), &props, "html").is_err());
        }
        assert!(from_html(page.repeat(2).as_bytes()).is_err());
        assert!(from_html(
            document(json!({"constructor":{"label":"x","type":"toggle","default":false}}))
                .as_bytes()
        )
        .is_err());
        assert!(from_html(
            document(json!({"x":{"type":"range","label":"x","min":5,"max":1,"default":1}}))
                .as_bytes()
        )
        .is_err());
    }
}
