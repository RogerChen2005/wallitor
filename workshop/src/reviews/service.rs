use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{ReviewInput, ReviewSummary},
    repository,
};
use crate::error::ApiError;

pub async fn list(db: &PgPool, id: Uuid, reviewer: Option<i64>) -> Result<ReviewSummary, ApiError> {
    let mut connection = db.acquire().await?;
    repository::summary(&mut connection, id, reviewer)
        .await?
        .ok_or(ApiError::NotFound)
}

pub fn validate(mut input: ReviewInput) -> Result<ReviewInput, ApiError> {
    let comment = input.comment.as_deref().unwrap_or_default();
    if !(1..=5).contains(&input.stars) || comment.chars().count() > 500 || comment.contains('\0') {
        return Err(ApiError::InvalidReview);
    }
    input.comment = (!comment.trim().is_empty()).then(|| comment.trim().to_owned());
    Ok(input)
}

pub async fn put(
    db: &PgPool,
    id: Uuid,
    reviewer: i64,
    input: ReviewInput,
) -> Result<ReviewSummary, ApiError> {
    let mut tx = db.begin().await?;
    if !repository::upsert(&mut tx, id, reviewer, input).await? {
        return Err(ApiError::NotFound);
    }
    let result = repository::summary(&mut tx, id, Some(reviewer))
        .await?
        .ok_or(ApiError::NotFound)?;
    tx.commit().await?;
    Ok(result)
}
