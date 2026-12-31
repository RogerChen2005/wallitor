pub mod cli;
mod repository;
#[cfg(test)]
mod tests;

use crate::{
    app::AppState,
    auth,
    error::{ApiError, ErrorBody},
};
use axum::{
    Json,
    extract::{
        FromRequestParts, Path, Query, State,
        rejection::{PathRejection, QueryRejection},
    },
    http::{StatusCode, header::CACHE_CONTROL, request::Parts},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use utoipa::{IntoParams, ToSchema};
use utoipa_axum::{router::OpenApiRouter, routes};
use uuid::Uuid;

pub fn routes() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(stats))
        .routes(routes!(works))
        .routes(routes!(remove))
        .routes(routes!(restore))
}

// Resolve the session and current role on every request. Never trust a client-supplied flag.
pub struct Admin(pub auth::User);

impl FromRequestParts<AppState> for Admin {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        if !parts.method.is_safe() {
            auth::same_origin(&parts.headers)?;
        }
        let user = auth::current_user(&state.db, &parts.headers)
            .await?
            .ok_or(ApiError::Unauthorized)?;
        if !user.is_admin {
            return Err(ApiError::Forbidden);
        }
        Ok(Self(user))
    }
}

#[derive(Serialize, Deserialize, ToSchema)]
struct AdminDay {
    /// Calendar date in Asia/Shanghai.
    date: String,
    downloads: i64,
}

#[derive(Serialize, FromRow, ToSchema)]
#[serde(rename_all = "camelCase")]
struct AdminStats {
    users: i64,
    published: i64,
    removed: i64,
    reviews: i64,
    downloads: i64,
    today_downloads: i64,
    /// Size of saved version files, including older versions and removed works.
    storage_bytes: i64,
    #[sqlx(json)]
    days: Vec<AdminDay>,
}

#[derive(Serialize, FromRow, ToSchema)]
#[serde(rename_all = "camelCase")]
struct AdminWork {
    id: Uuid,
    title: String,
    author: String,
    version: String,
    cover_url: String,
    removed: bool,
    downloads: i64,
}

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
struct AdminPage {
    items: Vec<AdminWork>,
    #[schema(required)]
    next_cursor: Option<Uuid>,
}

#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in=Query)]
struct AdminQuery {
    #[param(max_length = 80)]
    query: Option<String>,
    cursor: Option<Uuid>,
    #[param(minimum = 1, maximum = 48, default = 24)]
    limit: Option<u16>,
}

fn private<T: Serialize>(body: T) -> Response {
    ([(CACHE_CONTROL, "private, no-store")], Json(body)).into_response()
}

#[utoipa::path(get,path="/admin/stats",operation_id="adminStats",
    responses((status=200,body=AdminStats),(status=401,body=ErrorBody),(status=403,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn stats(_: Admin, State(state): State<AppState>) -> Result<Response, ApiError> {
    Ok(private(repository::stats(&state.db).await?))
}

#[utoipa::path(get,path="/admin/wallpapers",operation_id="adminWallpapers",params(AdminQuery),
    responses((status=200,body=AdminPage),(status=400,body=ErrorBody),(status=401,body=ErrorBody),(status=403,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn works(
    _: Admin,
    State(state): State<AppState>,
    params: Result<Query<AdminQuery>, QueryRejection>,
) -> Result<Response, ApiError> {
    let Query(params) = params.map_err(|_| ApiError::InvalidQuery)?;
    let query = params.query.as_deref().unwrap_or_default();
    let limit = params.limit.unwrap_or(24);
    if !(1..=48).contains(&limit) || query.chars().count() > 80 || query.contains('\0') {
        return Err(ApiError::InvalidQuery);
    }
    let mut items =
        repository::list(&state.db, query.trim(), params.cursor, i64::from(limit) + 1).await?;
    let next_cursor = if items.len() > usize::from(limit) {
        items.pop();
        items.last().map(|w| w.id)
    } else {
        None
    };
    Ok(private(AdminPage { items, next_cursor }))
}

#[utoipa::path(delete,path="/admin/wallpapers/{id}",operation_id="removeWallpaper",params(("id"=Uuid,Path)),
    responses((status=204),(status=400,body=ErrorBody),(status=401,body=ErrorBody),(status=403,body=ErrorBody),(status=404,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn remove(
    Admin(user): Admin,
    State(state): State<AppState>,
    path: Result<Path<Uuid>, PathRejection>,
) -> Result<StatusCode, ApiError> {
    let Path(id) = path.map_err(|_| ApiError::InvalidId)?;
    repository::moderate(&state.db, id, user.id, true).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(post,path="/admin/wallpapers/{id}/restore",operation_id="restoreWallpaper",params(("id"=Uuid,Path)),
    responses((status=204),(status=400,body=ErrorBody),(status=401,body=ErrorBody),(status=403,body=ErrorBody),(status=404,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn restore(
    Admin(user): Admin,
    State(state): State<AppState>,
    path: Result<Path<Uuid>, PathRejection>,
) -> Result<StatusCode, ApiError> {
    let Path(id) = path.map_err(|_| ApiError::InvalidId)?;
    repository::moderate(&state.db, id, user.id, false).await?;
    Ok(StatusCode::NO_CONTENT)
}
