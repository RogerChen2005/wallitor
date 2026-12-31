use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;

#[derive(Debug, Default, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    #[default]
    Zh,
    En,
}

#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ListQuery {
    /// Literal search across both translations, tags and author.
    #[param(max_length = 80)]
    pub query: Option<String>,
    /// Exact tag key or label in either language, combined with the text query.
    #[param(max_length = 48)]
    pub tag: Option<String>,
    pub lang: Option<Language>,
    #[param(minimum = 1, maximum = 48, default = 24)]
    pub limit: Option<u16>,
    /// Last returned wallpaper ID. Omit for the first page.
    pub cursor: Option<Uuid>,
}

#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
#[serde(deny_unknown_fields)]
pub struct MyQuery {
    pub lang: Option<Language>,
    #[param(minimum = 1, maximum = 48, default = 24)]
    pub limit: Option<u16>,
    /// Last returned wallpaper ID. Omit for the first page.
    pub cursor: Option<Uuid>,
}

#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct LanguageQuery {
    pub lang: Option<Language>,
}

#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct DetailQuery {
    pub lang: Option<Language>,
    /// Exact downloadable release (major.minor.patch). Omit to select the latest publication.
    #[param(max_length = 32)]
    pub version: Option<String>,
}

#[derive(Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub enum MediaType {
    Html,
    Video,
}

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Wallpaper {
    pub id: Uuid,
    pub title: String,
    pub description: String,
    pub author: String,
    pub cover_url: String,
    pub tags: Vec<String>,
    pub tag_keys: Vec<String>,
    pub downloads: i64,
    pub today_downloads: i64,
    pub media_type: MediaType,
    pub version: String,
    pub notes: String,
    pub format: String,
    #[schema(required)]
    pub sha256: Option<String>,
    /// Desktop download path. GET requires the X-Wallitor-Client header with value desktop.
    #[schema(required)]
    pub download_url: Option<String>,
    pub min_app_version: String,
    /// Optional channels declared by this version, never the user's local grants.
    pub permissions: Vec<String>,
    /// Arithmetic mean over all reviews of this wallpaper, null when unrated.
    #[schema(required)]
    pub rating_average: Option<f64>,
    pub rating_count: i64,
}

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperPage {
    pub items: Vec<Wallpaper>,
    pub next_cursor: Option<Uuid>,
}

#[derive(Serialize, ToSchema)]
pub struct WorkshopHome {
    /// YYYY-MM-DD in Asia/Shanghai.
    pub day: String,
    pub featured: Vec<Wallpaper>,
    /// Only works with at least one successful download today.
    pub top: Vec<Wallpaper>,
    pub popular: Vec<Wallpaper>,
    pub latest: Vec<Wallpaper>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub struct Tag {
    pub key: String,
    pub label: String,
    /// Number of publicly visible works.
    pub count: i64,
}
