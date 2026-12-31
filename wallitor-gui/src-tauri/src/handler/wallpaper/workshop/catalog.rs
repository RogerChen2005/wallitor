//! Public, unauthenticated catalog. The main webview never loads remote application code.
use super::*;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Item {
    id: Uuid,
    title: String,
    description: String,
    author: String,
    cover_url: String,
    tags: Vec<String>,
    tag_keys: Vec<String>,
    downloads: u64,
    today_downloads: u64,
    media_type: String,
    version: Version,
    min_app_version: Version,
    format: String,
    notes: String,
    permissions: Vec<String>,
    rating_average: Option<f64>,
    rating_count: u64,
    download_url: Option<String>,
    sha256: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Page {
    items: Vec<Item>,
    next_cursor: Option<Uuid>,
}

#[derive(Serialize, Deserialize)]
pub(crate) struct Tag {
    key: String,
    label: String,
    count: u64,
}

fn cover(base: &str, path: &str) -> Result<String, String> {
    if path == "/covers/community.svg" {
        return Ok(format!("{base}{path}"));
    }
    jpeg_cover_url(base, path).ok_or_else(|| INVALID.into())
}

pub(super) fn jpeg_cover_url(base: &str, path: &str) -> Option<String> {
    let slug = path.strip_prefix("/covers/")?.strip_suffix(".jpg")?;
    ((1..=80).contains(&slug.len())
        && slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'))
    .then(|| format!("{base}{path}"))
}

fn lang(language: &str) -> &'static str {
    if language == "en" {
        "en"
    } else {
        "zh"
    }
}

pub(super) fn detail_url(
    base: &str,
    id: Uuid,
    language: &str,
    version: Option<&Version>,
) -> Result<Url, String> {
    let mut url = Url::parse(&format!("{base}/api/v1/wallpapers/{id}")).map_err(|_| INVALID)?;
    url.query_pairs_mut().append_pair("lang", lang(language));
    if let Some(version) = version {
        if !version.pre.is_empty() || !version.build.is_empty() || version.to_string().len() > 32 {
            return Err(INVALID.into());
        }
        url.query_pairs_mut()
            .append_pair("version", &version.to_string());
    }
    Ok(url)
}

fn list_url(
    base: &str,
    language: &str,
    query: Option<&str>,
    tag: Option<&str>,
    cursor: Option<Uuid>,
) -> Result<Url, String> {
    let mut url = Url::parse(&format!("{base}/api/v1/wallpapers")).map_err(|_| INVALID)?;
    url.query_pairs_mut()
        .append_pair("lang", lang(language))
        .append_pair("limit", "24");
    for (key, raw, limit) in [("query", query, 80), ("tag", tag, 48)] {
        if let Some(value) = raw.map(str::trim).filter(|v| !v.is_empty()) {
            if value.chars().count() > limit || value.chars().any(char::is_control) {
                return Err(INVALID.into());
            }
            url.query_pairs_mut().append_pair(key, value);
        }
    }
    if let Some(id) = cursor {
        url.query_pairs_mut().append_pair("cursor", &id.to_string());
    }
    Ok(url)
}

#[derive(Serialize, Deserialize)]
pub(crate) struct Home {
    day: String,
    featured: Vec<Item>,
    top: Vec<Item>,
    popular: Vec<Item>,
    latest: Vec<Item>,
}

fn resolve_covers(base: &str, items: &mut [Item], limit: usize) -> Result<(), String> {
    if items.len() > limit {
        return Err(INVALID.into());
    }
    for item in items {
        item.cover_url = cover(base, &item.cover_url)?;
    }
    Ok(())
}

fn parse_home(base: &str, data: &[u8]) -> Result<Home, String> {
    let mut home: Home = serde_json::from_slice(data).map_err(|_| INVALID)?;
    // Keep each section within the server's published limits, including on mirrors.
    resolve_covers(base, &mut home.featured, 4)?;
    resolve_covers(base, &mut home.top, 4)?;
    resolve_covers(base, &mut home.popular, 4)?;
    resolve_covers(base, &mut home.latest, 8)?;
    Ok(home)
}

#[tauri::command]
pub(crate) async fn workshop_home(language: String) -> Result<Home, String> {
    let base = workshop_source()?;
    let url = format!("{base}/api/v1/home?lang={}", lang(&language));
    parse_home(&base, &fetch(&url, 1024 * 1024, 18).await?)
}

#[tauri::command]
pub(crate) async fn workshop_catalog(
    language: String,
    query: Option<String>,
    tag: Option<String>,
    cursor: Option<Uuid>,
) -> Result<Page, String> {
    let base = workshop_source()?;
    let url = list_url(&base, &language, query.as_deref(), tag.as_deref(), cursor)?;
    let data = fetch(url.as_str(), 1024 * 1024, 18).await?;
    let mut page: Page = serde_json::from_slice(&data).map_err(|_| INVALID)?;
    resolve_covers(&base, &mut page.items, 24)?;
    Ok(page)
}

#[tauri::command]
pub(crate) async fn workshop_tags(language: String) -> Result<Vec<Tag>, String> {
    let base = workshop_source()?;
    let data = fetch(
        &format!("{base}/api/v1/tags?lang={}", lang(&language)),
        64 * 1024,
        15,
    )
    .await?;
    serde_json::from_slice(&data).map_err(|_| INVALID.into())
}

#[tauri::command]
pub(crate) async fn workshop_detail(
    id: Uuid,
    language: String,
    version: Option<Version>,
) -> Result<Item, String> {
    let base = workshop_source()?;
    let url = detail_url(&base, id, &language, version.as_ref())?;
    let data = fetch(url.as_str(), 64 * 1024, 15).await?;
    let mut item: Item = serde_json::from_slice(&data).map_err(|_| INVALID)?;
    if item.id != id || version.is_some_and(|v| v != item.version) {
        return Err(MISMATCH.into());
    }
    item.cover_url = cover(&base, &item.cover_url)?;
    Ok(item)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn home_only_returns_bounded_cards_from_the_current_mirror() {
        let base = "https://mirror.example/site";
        let card = serde_json::json!({
            "id": Uuid::nil(), "title":"Lake", "description":"", "author":"Artist",
            "coverUrl":"/covers/lake.jpg", "tags":[], "tagKeys":[], "downloads":0,
            "todayDownloads":0, "mediaType":"html", "version":"1.0.0", "minAppVersion":"1.4.1",
            "format":"html", "notes":"", "permissions":[], "ratingCount":0
        });
        let mut data = serde_json::json!({
            "day":"2026-12-31", "featured":[card], "top":[card], "popular":[card], "latest":[card]
        });
        let read =
            |value: &serde_json::Value| parse_home(base, &serde_json::to_vec(value).unwrap());
        let home = read(&data).unwrap();
        for section in [home.featured, home.top, home.popular, home.latest] {
            assert_eq!(section[0].cover_url, format!("{base}/covers/lake.jpg"));
        }
        data["popular"][0]["coverUrl"] = "https://other.example/covers/lake.jpg".into();
        assert!(read(&data).is_err());
        data["popular"] = serde_json::json!([]);
        data["latest"] = serde_json::json!(vec![card; 9]);
        assert!(read(&data).is_err());
    }

    #[test]
    fn fixed_routes_preserve_prefix_and_encode_user_filters() {
        let base = "https://example.org:8443/catalog";
        let url = list_url(
            base,
            "zh-CN",
            Some("湖 &tag=other"),
            Some("landscape"),
            None,
        )
        .unwrap();
        assert_eq!(url.path(), "/catalog/api/v1/wallpapers");
        assert_eq!(url.query_pairs().count(), 4);
        assert_eq!(url.query_pairs().nth(2).unwrap().1, "湖 &tag=other");
        let id = Uuid::nil();
        let url = detail_url(base, id, "en", Some(&Version::new(1, 2, 3))).unwrap();
        assert_eq!(
            url.as_str(),
            format!("{base}/api/v1/wallpapers/{id}?lang=en&version=1.2.3")
        );
        assert!(detail_url(base, id, "en", Some(&Version::parse("1.0.0-rc1").unwrap())).is_err());
        assert_eq!(
            cover(base, "/covers/tide-clock.jpg").unwrap(),
            format!("{base}/covers/tide-clock.jpg")
        );
        assert!(cover(base, "/covers/community.svg").is_ok());
        assert!(jpeg_cover_url(base, "/covers/community.svg").is_none());
        for value in [
            "https://elsewhere.example/a.jpg",
            "/covers/../x.jpg",
            "/covers/%2e%2e%2fx.jpg",
            "/covers/.jpg",
            "/covers/x.jpg?q=1",
            "/covers/custom.svg",
        ] {
            assert!(cover(base, value).is_err());
        }
    }
}
