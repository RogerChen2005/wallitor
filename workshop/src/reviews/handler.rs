use axum::{
    Json,
    extract::{
        Path, State,
        rejection::{JsonRejection, PathRejection},
    },
    http::{HeaderMap, header::CACHE_CONTROL},
    response::{IntoResponse, Response},
};
use uuid::Uuid;

use super::{
    dto::{ReviewInput, ReviewSummary},
    service,
};
use crate::{
    app::AppState,
    auth,
    error::{ApiError, ErrorBody},
};

fn personal(summary: ReviewSummary) -> Response {
    ([(CACHE_CONTROL, "private, no-store")], Json(summary)).into_response()
}

/// Read ratings and recent comments, including the signed-in user's review if present.
#[utoipa::path(
    get, path = "/wallpapers/{id}/reviews", operation_id = "listReviews",
    params(("id" = Uuid, Path)),
    responses(
        (status = 200, body = ReviewSummary),
        (status = 400, body = ErrorBody),
        (status = 404, body = ErrorBody),
        (status = 503, body = ErrorBody)
    )
)]
pub async fn list(
    State(state): State<AppState>,
    path: Result<Path<Uuid>, PathRejection>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let Path(id) = path.map_err(|_| ApiError::InvalidId)?;
    let reviewer = auth::current_user(&state.db, &headers)
        .await?
        .map(|user| user.id);
    service::list(&state.db, id, reviewer).await.map(personal)
}

/// Save or replace the signed-in user's review.
#[utoipa::path(
    put, path = "/wallpapers/{id}/reviews/me", operation_id = "putReview",
    params(("id" = Uuid, Path)),
    request_body = ReviewInput,
    responses(
        (status = 200, body = ReviewSummary),
        (status = 400, body = ErrorBody),
        (status = 401, body = ErrorBody),
        (status = 403, body = ErrorBody),
        (status = 404, body = ErrorBody),
        (status = 503, body = ErrorBody)
    )
)]
pub async fn put(
    State(state): State<AppState>,
    path: Result<Path<Uuid>, PathRejection>,
    headers: HeaderMap,
    body: Result<Json<ReviewInput>, JsonRejection>,
) -> Result<Response, ApiError> {
    auth::same_origin(&headers)?;
    let Path(id) = path.map_err(|_| ApiError::InvalidId)?;
    let Json(input) = body.map_err(|_| ApiError::InvalidReview)?;
    let input = service::validate(input)?;
    let user = auth::current_user(&state.db, &headers)
        .await?
        .ok_or(ApiError::Unauthorized)?;
    service::put(&state.db, id, user.id, input)
        .await
        .map(personal)
}
