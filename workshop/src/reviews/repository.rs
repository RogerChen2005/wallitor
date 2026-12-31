use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{ReviewInput, ReviewSummary};

pub async fn upsert(
    db: &mut PgConnection,
    id: Uuid,
    reviewer: i64,
    review: ReviewInput,
) -> Result<bool, sqlx::Error> {
    let result = sqlx::query(
        "INSERT INTO wallpaper_reviews (wallpaper_id, reviewer_id, stars, comment)
         SELECT id, $2, $3, $4 FROM published_wallpapers WHERE id = $1
         ON CONFLICT (wallpaper_id, reviewer_id) DO UPDATE
         SET stars = EXCLUDED.stars, comment = EXCLUDED.comment, updated_at = now()",
    )
    .bind(id)
    .bind(reviewer)
    .bind(review.stars)
    .bind(review.comment)
    .execute(db)
    .await?;
    Ok(result.rows_affected() == 1)
}

// One SQL snapshot for the aggregate, current review and recent comments.
pub async fn summary(
    db: &mut PgConnection,
    id: Uuid,
    reviewer: Option<i64>,
) -> Result<Option<ReviewSummary>, sqlx::Error> {
    sqlx::query_as(
        "SELECT w.rating_average, w.rating_count,
             (SELECT json_build_object('username', u.username, 'stars', r.stars, 'comment', r.comment)
              FROM wallpaper_reviews r JOIN users u ON u.id = r.reviewer_id
              WHERE r.wallpaper_id = w.id AND u.id = $2
             ) AS my_review,
             (SELECT coalesce(json_agg(recent), '[]'::json) FROM (
                 SELECT u.username, r.stars, r.comment FROM wallpaper_reviews r
                 JOIN users u ON u.id = r.reviewer_id
                 WHERE r.wallpaper_id = w.id AND r.comment IS NOT NULL
                 ORDER BY r.updated_at DESC, r.reviewer_id DESC LIMIT 20
             ) recent) AS comments
         FROM catalog_wallpapers w WHERE w.id = $1",
    )
    .bind(id)
    .bind(reviewer)
    .fetch_optional(db)
    .await
}
