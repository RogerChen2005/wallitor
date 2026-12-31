use axum::extract::Multipart;
use semver::Version;
use serde::Deserialize;
use std::collections::HashSet;
use tokio::sync::Semaphore;
use utoipa::ToSchema;

use crate::{archive, error::ApiError};
use ApiError::InvalidPublication as Invalid;

static PACKERS: Semaphore = Semaphore::const_new(1);

// Multipart has a separate OpenAPI schema because the stream is bounded as it is read.
#[derive(ToSchema)]
#[allow(dead_code)]
pub struct UploadForm {
    pub title: Option<String>,
    pub description: Option<String>,
    /// Up to five comma-separated tag keys from GET /tags. Omit to retain tags on update.
    pub tags: Option<String>,
    pub version: String,
    pub notes: Option<String>,
    pub entry: String,
    #[schema(value_type=String,format=Binary)]
    pub file: Vec<u8>,
}

pub struct Upload {
    pub title: String,
    pub description: String,
    pub tags: Option<Vec<String>>,
    pub version: Version,
    pub notes: String,
    pub format: &'static str,
    pub bytes: Vec<u8>,
    pub permissions: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Manifest {
    api_version: u32,
    uses: Vec<String>,
}

fn declaration(html: &str) -> Result<Vec<String>, ApiError> {
    if html.contains('\0') || !html.contains('<') {
        return Err(Invalid);
    }
    let document = dom_query::Document::from(html);
    let nodes = document.select("script[id='wallitor-api']");
    if nodes.length() == 0 {
        return Ok(vec![]);
    }
    if nodes.length() != 1
        || nodes.attr("src").is_some()
        || !nodes
            .attr("type")
            .is_some_and(|s| s.eq_ignore_ascii_case("application/json"))
        || nodes.text().len() > 4096
    {
        return Err(Invalid);
    }
    let manifest: Manifest = serde_json::from_str(&nodes.text()).map_err(|_| Invalid)?;
    let schema: serde_json::Value =
        serde_json::from_str(include_str!("../../../skills/wallitor/schema.json"))
            .map_err(|_| Invalid)?;
    let channels = schema["channels"].as_array().ok_or(Invalid)?;
    let mut seen = HashSet::new();
    if manifest.api_version != 1
        || !manifest.uses.iter().all(|key| {
            seen.insert(key)
                && channels
                    .iter()
                    .any(|c| c["scope"] == "optional" && c["key"] == *key)
        })
    {
        return Err(Invalid);
    }
    Ok(manifest.uses)
}

fn parse_tags(value: &str) -> Result<Vec<String>, ApiError> {
    if value.trim().is_empty() {
        return Ok(vec!["other".to_owned()]);
    }
    let mut keys = Vec::new();
    for raw in value.split(',') {
        let key = raw.trim().to_ascii_lowercase();
        if key.is_empty() || key.len() > 48 || keys.len() >= 5 || keys.contains(&key) {
            return Err(Invalid);
        }
        keys.push(key);
    }
    Ok(keys)
}

#[test]
fn normalize_upload_tags() {
    assert_eq!(parse_tags(" ").unwrap(), ["other"]);
    assert_eq!(parse_tags(" 3D, anime ").unwrap(), ["3d", "anime"]);
    for bad in [
        "3D,3d",
        "3d,,anime",
        "anime,people,landscape,3d,abstract,music",
    ] {
        assert!(parse_tags(bad).is_err());
    }
}

pub async fn read(
    mut form: Multipart,
    existing: Option<(String, String)>,
) -> Result<Upload, ApiError> {
    // Bound both decompression and the number of in-flight large request bodies.
    let guard = PACKERS.try_acquire().map_err(|_| ApiError::UploadBusy)?;
    let mut fields = std::collections::HashMap::new();
    let mut file = None;
    while let Some(field) = form.next_field().await.map_err(|_| Invalid)? {
        let key = field.name().ok_or(Invalid)?.to_owned();
        if key == "file" && file.is_none() {
            let name = field.file_name().ok_or(Invalid)?.to_lowercase();
            let bytes = field.bytes().await.map_err(|_| Invalid)?;
            if bytes.is_empty() || bytes.len() > 20 * 1024 * 1024 {
                return Err(Invalid);
            }
            file = Some((name, bytes));
        } else if matches!(
            key.as_str(),
            "title" | "description" | "tags" | "version" | "notes" | "entry"
        ) {
            let text = field.text().await.map_err(|_| Invalid)?;
            if text.len() > 2048 || text.contains('\0') || fields.insert(key, text).is_some() {
                return Err(Invalid);
            }
        } else {
            return Err(Invalid);
        }
    }
    let (title, description) = existing.unwrap_or_else(|| {
        (
            fields.remove("title").unwrap_or_default(),
            fields.remove("description").unwrap_or_default(),
        )
    });
    let title = title.trim().to_owned();
    let description = description.trim().to_owned();
    let notes = fields.remove("notes").unwrap_or_default().trim().to_owned();
    let tags = fields.get("tags").map(|s| parse_tags(s)).transpose()?;
    let version = super::parse_release(fields.get("version").ok_or(Invalid)?).ok_or(Invalid)?;
    let entry = fields.remove("entry").ok_or(Invalid)?;
    if !(1..=64).contains(&title.chars().count())
        || title.chars().any(char::is_control)
        || description.chars().count() > 400
        || notes.chars().count() > 400
    {
        return Err(Invalid);
    }
    let (name, raw) = file.ok_or(Invalid)?;
    tokio::task::spawn_blocking(move || {
        let _guard = guard;
        let (bytes, html, format) = if name.ends_with(".zip") {
            let (buf, page) = archive::package(&raw, &entry, &title, &description)?;
            (buf, page, "wallitor")
        } else if (name.ends_with(".html") || name.ends_with(".htm")) && raw.len() <= 1024 * 1024 {
            let page = String::from_utf8(raw.to_vec()).map_err(|_| Invalid)?;
            (raw.to_vec(), page, "html")
        } else {
            return Err(Invalid);
        };
        let permissions = declaration(&html)?;
        Ok(Upload {
            title,
            description,
            tags,
            version,
            notes,
            format,
            bytes,
            permissions,
        })
    })
    .await
    .map_err(|_| Invalid)?
}
