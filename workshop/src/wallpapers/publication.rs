use super::{
    dto::{Language, Wallpaper},
    repository, service,
    upload::{self, UploadForm},
};
use crate::{
    app::AppState,
    auth,
    error::{ApiError, ErrorBody},
};
use axum::{
    Json,
    extract::{Multipart, Path, State, rejection::PathRejection},
    http::{HeaderMap, Method, header},
    response::{IntoResponse, Response},
};
use serde::Serialize;
use sqlx::{FromRow, PgPool};
use utoipa::ToSchema;
use uuid::Uuid;

pub async fn seed_downloads(db: &PgPool) -> Result<(), sqlx::Error> {
    macro_rules! sample {
        ($name:literal) => {
            (
                $name,
                include_bytes!(concat!("../../../examples/", $name, ".html")).as_slice(),
            )
        };
    }
    let mut tx = db.begin().await?;
    for (key, bytes) in [
        sample!("tide-clock"),
        sample!("fishing-village"),
        sample!("gargantua"),
        sample!("bloom"),
        sample!("spring-creek"),
        sample!("autumn-canal"),
        sample!("aurora"),
    ] {
        sqlx::query("UPDATE wallpaper_versions v SET payload=$2 FROM wallpapers w
            WHERE v.wallpaper_id=w.id AND w.cover_key=$1 AND w.author_id='00000000-0000-4000-8000-100000000001'
              AND v.version='1.0.0' AND v.payload IS NULL")
            .bind(key).bind(bytes).execute(&mut *tx).await?;
    }
    tx.commit().await
}

#[derive(Serialize, ToSchema, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    version: String,
    notes: String,
    format: String,
    sha256: String,
    /// Desktop download path. GET requires the X-Wallitor-Client header with value desktop.
    download_url: String,
}

#[utoipa::path(get,path="/wallpapers/{id}/versions",operation_id="listVersions",params(("id"=Uuid,Path)),
    responses((status=200,body=[Release]),(status=400,body=ErrorBody),(status=404,body=ErrorBody),(status=503,body=ErrorBody)))]
pub async fn history(
    State(state): State<AppState>,
    path: Result<Path<Uuid>, PathRejection>,
) -> Result<Json<Vec<Release>>, ApiError> {
    let Path(id) = path.map_err(|_| ApiError::InvalidId)?;
    let rows = sqlx::query_as(
        "SELECT version,notes,format,sha256,
        '/api/v1/wallpapers/'||wallpaper_id||'/versions/'||version||'/download' AS download_url
        FROM wallpaper_versions WHERE wallpaper_id=$1 AND published_at<=now() AND sha256 IS NOT NULL
        AND EXISTS (SELECT FROM wallpapers WHERE id=$1 AND published) ORDER BY published_at DESC",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    if rows.is_empty() {
        return Err(ApiError::NotFound);
    }
    Ok(Json(rows))
}

/// Download one published release for the desktop app without signing in.
/// The client marker discourages ordinary browser downloads. It does not authenticate a client.
#[utoipa::path(get,path="/wallpapers/{id}/versions/{version}/download",operation_id="downloadVersion",
    params(("id"=Uuid,Path),("version"=String,Path),
           ("X-Wallitor-Client"=String, Header, description="Required value: desktop")),
    responses((status=200,body=Vec<u8>, content_type="application/octet-stream"),(status=400,body=ErrorBody),
              (status=403,body=ErrorBody),(status=404,body=ErrorBody),(status=503,body=ErrorBody)))]
pub async fn download(
    State(state): State<AppState>,
    path: Result<Path<(Uuid, String)>, PathRejection>,
    method: Method,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    if method == Method::GET
        && headers
            .get_all("X-Wallitor-Client")
            .iter()
            .map(|v| v.as_bytes())
            .ne([b"desktop".as_slice()])
    {
        return Err(ApiError::Forbidden);
    }
    let Path((id, version)) = path.map_err(|_| ApiError::InvalidId)?;
    let version = super::parse_release(&version).ok_or(ApiError::InvalidQuery)?;
    // Axum also dispatches HEAD to this handler. Only an eligible GET increments
    // a counter; the unique daily key and upsert avoid lost updates.
    let (format, bytes, length): (String, Option<Vec<u8>>, i32) = sqlx::query_as(
        "WITH available AS (
           SELECT w.id,v.format,CASE WHEN $3 THEN v.payload END AS payload,
                  octet_length(v.payload) AS length
           FROM wallpaper_versions v JOIN wallpapers w ON w.id=v.wallpaper_id
           WHERE w.id=$1 AND v.version=$2 AND v.published_at<=now()
             AND v.payload IS NOT NULL AND w.published FOR SHARE OF w
         ), counted AS (
           INSERT INTO wallpaper_downloads(wallpaper_id,day,downloads)
           SELECT id,workshop_day(),1 FROM available WHERE $3
           ON CONFLICT (wallpaper_id,day)
           DO UPDATE SET downloads=wallpaper_downloads.downloads+1
         ) SELECT format,payload,length FROM available",
    )
    .bind(id)
    .bind(version.to_string())
    .bind(method == Method::GET)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)?;
    let name = format!("attachment; filename=\"wallitor-{id}-{version}.{format}\"");
    let length = length.to_string();
    Ok((
        [
            (header::CONTENT_DISPOSITION, name.as_str()),
            (header::CONTENT_LENGTH, length.as_str()),
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CACHE_CONTROL, "no-store"),
            (header::VARY, "X-Wallitor-Client"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (
                header::CONTENT_SECURITY_POLICY,
                "sandbox; default-src 'none'",
            ),
        ],
        bytes.unwrap_or_default(),
    )
        .into_response())
}

#[utoipa::path(post,path="/wallpapers",operation_id="publishWallpaper",
    request_body(content=UploadForm, content_type="multipart/form-data"),
    responses((status=200,body=Wallpaper),(status=400,body=ErrorBody),(status=401,body=ErrorBody),(status=403,body=ErrorBody),(status=413,body=ErrorBody),(status=429,body=ErrorBody),(status=503,body=ErrorBody)))]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Result<Multipart, axum::extract::multipart::MultipartRejection>,
) -> Result<Json<Wallpaper>, ApiError> {
    publish(&state.db, headers, None, body.ok()).await
}

#[utoipa::path(post,path="/wallpapers/{id}/versions",operation_id="publishVersion",params(("id"=Uuid,Path)),
    request_body(content=UploadForm, content_type="multipart/form-data"),
    responses((status=200,body=Wallpaper),(status=400,body=ErrorBody),(status=401,body=ErrorBody),(status=403,body=ErrorBody),(status=404,body=ErrorBody),(status=409,body=ErrorBody),(status=413,body=ErrorBody),(status=429,body=ErrorBody),(status=503,body=ErrorBody)))]
pub async fn update(
    State(state): State<AppState>,
    path: Result<Path<Uuid>, PathRejection>,
    headers: HeaderMap,
    body: Result<Multipart, axum::extract::multipart::MultipartRejection>,
) -> Result<Json<Wallpaper>, ApiError> {
    let Path(id) = path.map_err(|_| ApiError::InvalidId)?;
    publish(&state.db, headers, Some(id), body.ok()).await
}

async fn publish(
    db: &PgPool,
    headers: HeaderMap,
    id: Option<Uuid>,
    body: Option<Multipart>,
) -> Result<Json<Wallpaper>, ApiError> {
    auth::same_origin(&headers)?;
    let user = auth::current_user(db, &headers)
        .await?
        .ok_or(ApiError::Unauthorized)?;
    let existing = if let Some(id) = id {
        let (owner,title,description):(Option<i64>,String,String)=sqlx::query_as(
            "SELECT a.user_id,w.title_zh,w.description_zh FROM wallpapers w JOIN authors a ON a.id=w.author_id WHERE w.id=$1 AND w.published")
            .bind(id).fetch_optional(db).await?.ok_or(ApiError::NotFound)?;
        if owner != Some(user.id) {
            return Err(ApiError::Forbidden);
        }
        Some((title, description))
    } else {
        None
    };
    let data = upload::read(body.ok_or(ApiError::InvalidPublication)?, existing).await?;
    // Lock this author's row so concurrent requests cannot bypass the version or quota checks.
    let mut tx = db.begin().await?;
    let author: Uuid = sqlx::query_scalar(
        "INSERT INTO authors (id,name,user_id) VALUES ($1,$2,$3)
        ON CONFLICT(user_id) DO UPDATE SET name=EXCLUDED.name RETURNING id",
    )
    .bind(Uuid::new_v4())
    .bind(&user.username)
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await?;
    let used: i64 = sqlx::query_scalar(
        "SELECT coalesce(sum(octet_length(v.payload)),0) FROM wallpaper_versions v
       JOIN wallpapers w ON w.id=v.wallpaper_id WHERE w.author_id=$1",
    )
    .bind(author)
    .fetch_one(&mut *tx)
    .await?;
    if used + data.bytes.len() as i64 > 100 * 1024 * 1024 {
        return Err(ApiError::QuotaExceeded);
    }
    let key = if let Some(id) = id {
        let latest: String = sqlx::query_scalar(
            "SELECT version FROM wallpaper_versions v
             JOIN wallpapers w ON w.id=v.wallpaper_id
             WHERE w.id=$1 AND w.author_id=$2 AND w.published
             ORDER BY v.published_at DESC LIMIT 1 FOR UPDATE OF w",
        )
        .bind(id)
        .bind(author)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(ApiError::Forbidden)?;
        if data.version <= semver::Version::parse(&latest).map_err(|_| ApiError::VersionConflict)? {
            return Err(ApiError::VersionConflict);
        }
        id
    } else {
        let key = Uuid::new_v4();
        sqlx::query("INSERT INTO wallpapers (id,author_id,title_zh,title_en,description_zh,description_en,cover_key,media_type,published)
             VALUES ($1,$2,$3,$3,$4,$4,'community','html',true)")
             .bind(key).bind(author).bind(data.title).bind(data.description).execute(&mut *tx).await?;
        key
    };
    if let Some(keys) = data.tags
        && !repository::set_tags(&mut tx, key, &keys).await?
    {
        return Err(ApiError::InvalidPublication);
    }
    sqlx::query("INSERT INTO wallpaper_versions (wallpaper_id,version,min_app_version,permissions,published_at,notes,format,payload)
          VALUES ($1,$2,'1.4.1',$3,clock_timestamp(),$4,$5,$6)")
        .bind(key).bind(data.version.to_string()).bind(data.permissions).bind(data.notes)
        .bind(data.format).bind(data.bytes).execute(&mut *tx).await?;
    tx.commit().await?;
    service::detail(db, key, Language::Zh, None).await.map(Json)
}
