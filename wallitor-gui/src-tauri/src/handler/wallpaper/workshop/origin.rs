//! A mirror is a user preference, never an argument accepted from a website.
use super::*;
use crate::handler::get_absolute_path;
const BAD_URL: &str = "wallitor:workshopSourceInvalid";
const READ_WRITE: &str = "wallitor:workshopSourceError";

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Preferences {
    base_url: String,
}

pub(super) fn official() -> String {
    HOST.into()
}

pub(super) fn normalize(input: &str) -> Result<String, String> {
    let value = input.trim();
    if value.is_empty() {
        return Ok(official());
    }
    if value.len() > 512
        || value.contains(['\\', '@', '?', '#'])
        || value.chars().any(|c| c.is_control() || c.is_whitespace())
        || !value
            .get(..8)
            .is_some_and(|s| s.eq_ignore_ascii_case("https://"))
        || value[8..].starts_with('/')
    {
        return Err(BAD_URL.into());
    }
    // Accept a base path, e.g. https://mirror.example/wallitor. Avoid path
    // aliases where the displayed prefix differs from the normalized URL.
    if let Some((_, path)) = value[8..].split_once('/') {
        if path.split('/').any(|s| matches!(s, "." | ".."))
            || !path
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-._~/".contains(&b))
        {
            return Err(BAD_URL.into());
        }
    }
    let url = Url::parse(value).map_err(|_| BAD_URL)?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port() == Some(0)
    {
        return Err(BAD_URL.into());
    }
    Ok(url.as_str().trim_end_matches('/').to_owned())
}

pub(super) fn load(path: &Path) -> Result<String, String> {
    match local_metadata(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(official()),
        Ok(info) if info.is_file() && info.len() <= 2048 => (),
        _ => return Err(READ_WRITE.into()),
    }
    let bytes = fs::read(path).map_err(|_| READ_WRITE)?;
    let prefs: Preferences = serde_json::from_slice(&bytes).map_err(|_| READ_WRITE)?;
    normalize(&prefs.base_url)
}

pub(super) fn save(path: &Path, input: &str) -> Result<String, String> {
    let base_url = normalize(input)?;
    save_json(
        path,
        &Preferences {
            base_url: base_url.clone(),
        },
    )
    .map_err(|_| READ_WRITE)?;
    Ok(base_url)
}

#[tauri::command]
pub(crate) fn workshop_source() -> Result<String, String> {
    load(&get_absolute_path("workshop.json")?)
}

#[tauri::command]
pub(crate) fn set_workshop_source(base_url: String) -> Result<String, String> {
    save(&get_absolute_path("workshop.json")?, &base_url)
}

fn publish_url(base: &str, expected: &str, english: bool) -> Result<String, String> {
    if base != expected {
        return Err(MISMATCH.into());
    }
    let language = if english { "&lang=en" } else { "" };
    Ok(format!("{base}/workshop/?publish=new{language}"))
}

#[tauri::command]
pub(crate) fn open_workshop_publish(
    expected_base_url: String,
    english: bool,
) -> Result<(), String> {
    // Use only the validated on-disk source. The UI's copy is a stale-view check.
    let url = publish_url(&workshop_source()?, &expected_base_url, english)?;
    crate::browser::open_https(&url, "wallitor:workshopPublishError").map_err(String::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn publishing_stays_on_the_selected_source_and_keeps_its_prefix() {
        assert_eq!(
            publish_url(HOST, HOST, false).unwrap(),
            format!("{HOST}/workshop/?publish=new")
        );
        let base = normalize("https://mirror.example/wallitor/").unwrap();
        assert_eq!(
            publish_url(&base, &base, true).unwrap(),
            "https://mirror.example/wallitor/workshop/?publish=new&lang=en"
        );
        assert_eq!(publish_url(HOST, &base, true).unwrap_err(), MISMATCH);
    }

    #[test]
    fn normalizes_https_bases_and_keeps_bad_edits_out_of_preferences() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("workshop.json");
        assert_eq!(load(&path).unwrap(), HOST);
        let expected = "https://mirror.example/path/v2";
        assert_eq!(
            save(&path, " https://MIRROR.EXAMPLE:443/path/v2/ ").unwrap(),
            expected
        );
        for invalid in [
            "http://insecure.example",
            "ftp://example.com",
            "https://x:pass@example.org",
            "https://host.invalid/#test",
            "https://host?key=abc",
            "https://host/../path",
            "https://host/%2e%2e/path",
            "https://host\\path",
            "https:///host",
            "wallitor://workshop",
        ] {
            assert_eq!(save(&path, invalid).unwrap_err(), BAD_URL);
            assert_eq!(load(&path).unwrap(), expected);
        }
        fs::write(&path, "{").unwrap();
        assert!(load(&path).is_err());
        assert_eq!(save(&path, "").unwrap(), HOST);
    }
}
