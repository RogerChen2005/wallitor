use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use utoipa::ToSchema;

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ReviewInput {
    #[schema(minimum = 1, maximum = 5)]
    pub stars: i16,
    /// Optional plain text. Omit or send null or whitespace to remove a comment.
    #[schema(max_length = 500)]
    pub comment: Option<String>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct Review {
    pub username: String,
    pub stars: i16,
    #[schema(required)]
    pub comment: Option<String>,
}

#[derive(Serialize, FromRow, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ReviewSummary {
    /// Arithmetic mean including star-only votes, null when unrated.
    #[schema(required)]
    pub rating_average: Option<f64>,
    pub rating_count: i64,
    /// The signed-in account's review, if any. Null for anonymous visitors.
    #[schema(required)]
    #[sqlx(json(nullable))]
    pub my_review: Option<Review>,
    /// Up to 20 recent reviews with a non-empty comment, newest first.
    #[sqlx(json)]
    pub comments: Vec<Review>,
}
