//! Main-window only. Fetch metadata on launch, never fetch or run code until confirmed.
use super::*;
use crate::wallpaper_api::{declaration, Permission};
use reqwest::{redirect, Client, StatusCode, Url};
use semver::Version;
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, sync::LazyLock, time::Duration};
use uuid::Uuid;

mod catalog;
mod origin;
pub(crate) use catalog::*;
pub(crate) use origin::*;

const HOST: &str = "https://wallitor.cast1e.top";
const COVER_LIMIT: usize = 1024 * 1024;
const INVALID: &str = "wallitor:workshopInvalid";
const OFFLINE: &str = "wallitor:workshopOffline";
const MISMATCH: &str = "wallitor:workshopMismatch";
const CHANGED: &str = "wallitor:workshopChanged";
const INCOMPATIBLE: &str = "wallitor:workshopIncompatible";

static CLIENT: LazyLock<Result<Client, reqwest::Error>> = LazyLock::new(|| {
    // Share the TLS provider already used by the updater, even on portable installs.
    #[allow(
        deprecated,
        reason = "Keep the updater's existing ring provider until both migrate"
    )]
    let _ = rustls::crypto::ring::default_provider().install_default();
    Client::builder()
        .https_only(true)
        .redirect(redirect::Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .build()
});

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Source {
    #[serde(default = "origin::official")]
    base_url: String,
    id: Uuid,
    version: Version,
    sha256: String,
    // ZIP bytes differ from the deterministic WLP1 snapshot served to the sandbox.
    content_sha256: String,
}

fn digest(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

impl Source {
    pub(super) fn verify(&self, bytes: &[u8]) -> Result<(), &'static str> {
        if digest(bytes) != self.content_sha256 {
            return Err(MISMATCH);
        }
        Ok(())
    }

    // Verify the complete prior generation under the library writer lock.
    pub(super) fn check_previous(&self, dir: &Path, config: &Config) -> Result<(), String> {
        let old = config.workshop.as_ref().ok_or(CHANGED)?;
        if old.base_url != self.base_url || old.id != self.id || old.version >= self.version {
            return Err(CHANGED.into());
        }
        let (media, _) = media_path(dir, config)?;
        let bytes = if project::entry_directory(&config.info.entry_point).is_some() {
            project_bundle::snapshot(media.parent().ok_or(CHANGED)?).map(|s| s.bytes)
        } else {
            read_html(&media)
        };
        old.verify(&bytes.map_err(|_| CHANGED)?)
            .map_err(|_| CHANGED.into())
    }
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Format {
    Html,
    Wallitor,
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Release {
    #[serde(default = "origin::official")]
    base_url: String,
    id: Uuid,
    version: Version,
    sha256: String,
    format: Format,
    media_type: String,
    min_app_version: Version,
    download_url: String,
    title: String,
    description: String,
    #[serde(default)]
    notes: String,
    #[serde(default)]
    cover_url: String,
    #[serde(default)]
    tags: Vec<String>,
    permissions: BTreeSet<Permission>,
}

fn workshop_id(input: &str, base: &str) -> Result<Uuid, String> {
    let input = input.trim();
    if let Ok(id) = Uuid::parse_str(input) {
        return Ok(id);
    }
    let url = Url::parse(input).map_err(|_| INVALID)?;
    let location = format!("{}{}", url.origin().ascii_serialization(), url.path());
    if url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || ![base, HOST].iter().any(|src| {
            location.strip_prefix(*src).is_some_and(|path| {
                matches!(
                    path,
                    "/workshop/" | "/en/workshop/" | "/workshop/all/" | "/workshop/mine/"
                )
            })
        })
    {
        return Err(INVALID.into());
    }
    let mut id = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "id" if id.is_none() => id = Some(Uuid::parse_str(&value).map_err(|_| INVALID)?),
            "lang" | "q" | "tag" => (),
            _ => return Err(INVALID.into()),
        }
    }
    id.ok_or_else(|| INVALID.into())
}

async fn fetch(url: &str, limit: usize, seconds: u64) -> Result<Vec<u8>, String> {
    let mut response = CLIENT
        .as_ref()
        .map_err(|_| OFFLINE)?
        .get(url)
        .header("X-Wallitor-Client", "desktop")
        .timeout(Duration::from_secs(seconds))
        .send()
        .await
        .map_err(|_| OFFLINE)?;
    match response.status() {
        StatusCode::OK => (),
        StatusCode::NOT_FOUND => return Err(INVALID.into()),
        _ => return Err(OFFLINE.into()),
    }
    if response.content_length().is_some_and(|n| n > limit as u64) {
        return Err(MISMATCH.into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| OFFLINE)? {
        if chunk.len() > limit - bytes.len() {
            return Err(MISMATCH.into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

impl Release {
    fn check(&self, id: Uuid) -> Result<(), String> {
        if self.id != id
            || self.media_type != "html"
            || self.title.trim().is_empty()
            || self.title.chars().any(char::is_control)
            || !self.version.pre.is_empty()
            || !self.version.build.is_empty()
            || self.sha256.len() != 64
            || !self.sha256.bytes().all(|c| c.is_ascii_hexdigit())
            || self.download_url
                != format!("/api/v1/wallpapers/{id}/versions/{}/download", self.version)
        {
            return Err(INVALID.into());
        }
        if self.min_app_version > Version::parse(crate::VERSION).map_err(|_| INVALID)? {
            return Err(INCOMPATIBLE.into());
        }
        Ok(())
    }

    fn limit(&self) -> usize {
        match self.format {
            Format::Html => 1024 * 1024,
            Format::Wallitor => 24 * 1024 * 1024,
        }
    }

    // Only first installs need artwork. Do not persist the site's generic SVG,
    // and let a missing or slow cover fall back to the library placeholder.
    async fn fetch_cover(&self) -> Option<Vec<u8>> {
        let url = catalog::jpeg_cover_url(&self.base_url, &self.cover_url)?;
        fetch(&url, COVER_LIMIT, 5).await.ok()
    }

    fn install(
        self,
        root: &Path,
        local_id: Option<String>,
        bytes: Vec<u8>,
        cover: Option<Vec<u8>>,
    ) -> Result<String, String> {
        if bytes.is_empty()
            || bytes.len() > self.limit()
            || !digest(&bytes).eq_ignore_ascii_case(&self.sha256)
        {
            return Err(MISMATCH.into());
        }
        let stage = tempfile::tempdir().map_err(|e| e.to_string())?;
        let file = stage.path().join(match self.format {
            Format::Html => "wallpaper.html",
            Format::Wallitor => "project.wallitor",
        });
        fs::write(&file, &bytes).map_err(|e| e.to_string())?;
        let (media, source) = match self.format {
            Format::Html => {
                self.verify_permissions(&bytes)?;
                (file, self.source(digest(&bytes)))
            }
            Format::Wallitor => {
                drop(bytes);
                package::unpack(&file, stage.path(), true).map_err(|_| "wallitor:badPackage")?;
                let base = stage.path().join("res/project");
                let snapshot = project_bundle::snapshot(&base).map_err(|_| MISMATCH)?;
                self.verify_permissions(&snapshot.bytes[snapshot.entry])?;
                (base, self.source(digest(&snapshot.bytes)))
            }
        };
        if let Some(id) = local_id {
            library::replace(root, &id, &media, Some(source))?;
            return Ok(id);
        }
        let preview = cover
            .filter(|bytes| bytes.len() <= COVER_LIMIT && library::has_jpeg_markers(bytes))
            .and_then(|bytes| {
                let path = stage.path().join("cover.jpg");
                fs::write(&path, bytes).ok()?;
                path.to_str().map(str::to_owned)
            })
            .unwrap_or_default();
        let info = AddInfo {
            media: media.to_string_lossy().into_owned(),
            name: self.title,
            description: self.description,
            tags: self.tags,
            preview,
        };
        import_with_source(root, info, Some(source)).map_err(|e| e.to_string())
    }

    fn source(&self, content_sha256: String) -> Source {
        Source {
            base_url: self.base_url.clone(),
            id: self.id,
            version: self.version.clone(),
            sha256: self.sha256.clone(),
            content_sha256,
        }
    }

    fn verify_permissions(&self, html: &[u8]) -> Result<(), String> {
        if declaration(html)?.unwrap_or_default() != self.permissions {
            return Err(MISMATCH.into());
        }
        Ok(())
    }
}

// The selected base comes only from the local preference. Pin it through the
// confirmation, fresh metadata check, content fetch and library commit.
async fn lookup(
    base: &str,
    id: Uuid,
    language: &str,
    version: Option<&Version>,
) -> Result<Release, String> {
    let url = catalog::detail_url(base, id, language, version)?;
    let data = fetch(url.as_str(), 64 * 1024, 18).await?;
    let mut release: Release = serde_json::from_slice(&data).map_err(|_| INVALID)?;
    release.base_url = base.to_owned();
    release.check(id)?;
    if version.is_some_and(|pin| pin != &release.version) {
        return Err(MISMATCH.into());
    }
    Ok(release)
}

#[tauri::command]
pub(crate) async fn workshop_release(
    input: String,
    language: String,
    installed: Option<Version>,
    expected_base_url: Option<String>,
    version: Option<Version>,
) -> Result<Option<Release>, String> {
    let base = workshop_source()?;
    if expected_base_url
        .as_ref()
        .is_some_and(|expected| expected != &base)
    {
        return Err(MISMATCH.into());
    }
    let release = lookup(
        &base,
        workshop_id(&input, &base)?,
        &language,
        version.as_ref(),
    )
    .await?;
    Ok(installed
        .is_none_or(|version| release.version > version)
        .then_some(release))
}

#[tauri::command]
pub(crate) async fn install_workshop(
    release: Release,
    language: String,
    local_id: Option<String>,
    version: Option<Version>,
) -> Result<String, String> {
    let base = workshop_source()?;
    if base != release.base_url || (local_id.is_some() && version.is_some()) {
        return Err(MISMATCH.into());
    }
    // Re-read the publisher's record. Never use a URL or checksum supplied solely by IPC.
    let current = lookup(&base, release.id, &language, version.as_ref()).await?;
    if current != release || base != workshop_source()? {
        return Err(MISMATCH.into());
    }
    let bytes = fetch(
        &format!("{base}{}", current.download_url),
        current.limit(),
        50,
    )
    .await?;
    if base != workshop_source()? {
        return Err(MISMATCH.into());
    }
    let cover = if local_id.is_none() {
        let cover = current.fetch_cover().await;
        if base != workshop_source()? {
            return Err(MISMATCH.into());
        }
        cover
    } else {
        None
    };
    tauri::async_runtime::spawn_blocking(move || {
        current.install(&resource_dir()?, local_id, bytes, cover)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests;
