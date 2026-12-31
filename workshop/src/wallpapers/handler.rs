use axum::{
    Json,
    extract::{
        Path, Query, State,
        rejection::{PathRejection, QueryRejection},
    },
    http::{HeaderMap, header::CACHE_CONTROL},
    response::{IntoResponse, Response},
};
use uuid::Uuid;

use super::{
    dto::{
        DetailQuery, LanguageQuery, ListQuery, MyQuery, Tag, Wallpaper, WallpaperPage, WorkshopHome,
    },
    repository, service,
};
use crate::{
    app::AppState,
    auth,
    error::{ApiError, ErrorBody},
};

/// Daily recommendations, ranked downloads and newly published works.
#[utoipa::path(
    get, path = "/home", operation_id = "workshopHome",
    params(LanguageQuery),
    responses((status = 200, body = WorkshopHome), (status = 400, body = ErrorBody),
              (status = 503, body = ErrorBody))
)]
pub async fn home(
    State(state): State<AppState>,
    params: Result<Query<LanguageQuery>, QueryRejection>,
) -> Result<Json<WorkshopHome>, ApiError> {
    let Query(query) = params.map_err(|_| ApiError::InvalidQuery)?;
    service::home(&state.db, query.lang.unwrap_or_default())
        .await
        .map(Json)
}

/// All allowed publication tags with localized names and live counts.
#[utoipa::path(
    get, path = "/tags", operation_id = "listTags",
    params(LanguageQuery),
    responses((status = 200, body = [Tag]), (status = 400, body = ErrorBody),
              (status = 503, body = ErrorBody))
)]
pub async fn tags(
    State(state): State<AppState>,
    params: Result<Query<LanguageQuery>, QueryRejection>,
) -> Result<Json<Vec<Tag>>, ApiError> {
    let Query(query) = params.map_err(|_| ApiError::InvalidQuery)?;
    Ok(Json(
        repository::tags(&state.db, query.lang.unwrap_or_default()).await?,
    ))
}

/// Search published wallpapers in ascending ID order.
#[utoipa::path(
    get, path = "/wallpapers", operation_id = "listWallpapers",
    params(ListQuery),
    responses(
        (status = 200, body = WallpaperPage),
        (status = 400, body = ErrorBody),
        (status = 503, body = ErrorBody)
    )
)]
pub async fn list(
    State(state): State<AppState>,
    params: Result<Query<ListQuery>, QueryRejection>,
) -> Result<Json<WallpaperPage>, ApiError> {
    let Query(query) = params.map_err(|_| ApiError::InvalidQuery)?;
    service::list(&state.db, query).await.map(Json)
}

/// List published wallpapers owned by the current session's account in ascending ID order.
#[utoipa::path(
    get, path = "/me/wallpapers", operation_id = "myWallpapers",
    params(MyQuery),
    responses(
        (status = 200, body = WallpaperPage),
        (status = 400, body = ErrorBody),
        (status = 401, body = ErrorBody),
        (status = 503, body = ErrorBody)
    )
)]
pub async fn my_wallpapers(
    State(state): State<AppState>,
    headers: HeaderMap,
    params: Result<Query<MyQuery>, QueryRejection>,
) -> Response {
    let result: Result<Json<WallpaperPage>, ApiError> = async {
        let user = auth::current_user(&state.db, &headers)
            .await?
            .ok_or(ApiError::Unauthorized)?;
        let Query(query) = params.map_err(|_| ApiError::InvalidQuery)?;
        service::my_wallpapers(&state.db, user.id, query)
            .await
            .map(Json)
    }
    .await;
    ([(CACHE_CONTROL, "private, no-store")], result).into_response()
}

/// Get one wallpaper at its latest or a specified public version.
/// A missing or unavailable pinned version returns 404 without falling back to another version.
#[utoipa::path(
    get, path = "/wallpapers/{id}", operation_id = "getWallpaper",
    params(("id" = Uuid, Path), DetailQuery),
    responses(
        (status = 200, body = Wallpaper),
        (status = 400, body = ErrorBody),
        (status = 404, body = ErrorBody),
        (status = 503, body = ErrorBody)
    )
)]
pub async fn detail(
    State(state): State<AppState>,
    path: Result<Path<Uuid>, PathRejection>,
    params: Result<Query<DetailQuery>, QueryRejection>,
) -> Result<Json<Wallpaper>, ApiError> {
    let Path(id) = path.map_err(|_| ApiError::InvalidId)?;
    let Query(query) = params.map_err(|_| ApiError::InvalidQuery)?;
    service::detail(
        &state.db,
        id,
        query.lang.unwrap_or_default(),
        query.version.as_deref(),
    )
    .await
    .map(Json)
}
