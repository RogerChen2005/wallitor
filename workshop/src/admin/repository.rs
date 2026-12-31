use super::{AdminStats, AdminWork};
use crate::error::ApiError;
use sqlx::PgPool;
use uuid::Uuid;

pub(super) async fn stats(db: &PgPool) -> Result<AdminStats, sqlx::Error> {
    sqlx::query_as(
        "WITH calendar AS (SELECT workshop_day() AS today),
           week AS (SELECT today - n AS day FROM calendar CROSS JOIN generate_series(0,6) AS n),
           daily AS (SELECT w.day, coalesce(sum(d.downloads),0)::bigint AS downloads
                     FROM week w LEFT JOIN wallpaper_downloads d USING(day) GROUP BY w.day)
         SELECT
           (SELECT count(*) FROM users) AS users,
           (SELECT count(*) FROM published_wallpapers) AS published,
           (SELECT count(*) FROM wallpapers WHERE deleted_at IS NOT NULL) AS removed,
           (SELECT count(*) FROM wallpaper_reviews) AS reviews,
           (SELECT coalesce(sum(downloads),0)::bigint FROM wallpaper_downloads) AS downloads,
           (SELECT downloads FROM daily,calendar WHERE day=today) AS today_downloads,
           (SELECT coalesce(sum(octet_length(payload)),0) FROM wallpaper_versions) AS storage_bytes,
           (SELECT json_agg(json_build_object('date', to_char(day,'YYYY-MM-DD'), 'downloads', downloads)
                            ORDER BY day) FROM daily) AS days")
        .fetch_one(db).await
}

pub(super) async fn list(
    db: &PgPool,
    query: &str,
    cursor: Option<Uuid>,
    count: i64,
) -> Result<Vec<AdminWork>, sqlx::Error> {
    sqlx::query_as(
        "SELECT w.id,w.title_zh AS title,a.name AS author,v.version,
             CASE WHEN w.cover_key='community' THEN '/covers/community.svg'
                  ELSE '/covers/'||w.cover_key||'.jpg' END AS cover_url,
             w.deleted_at IS NOT NULL AS removed,
             (SELECT coalesce(sum(downloads),0)::bigint FROM wallpaper_downloads d WHERE d.wallpaper_id=w.id) AS downloads
         FROM wallpapers w JOIN authors a ON w.author_id=a.id
         JOIN LATERAL (
            SELECT version FROM wallpaper_versions
            WHERE wallpaper_id=w.id AND published_at<=now()
            ORDER BY published_at DESC, version DESC LIMIT 1
         ) v ON true
         WHERE (w.published OR w.deleted_at IS NOT NULL) AND ($1::uuid IS NULL OR w.id>$1)
           AND ($2::text = '' OR strpos(lower(concat_ws(chr(10),w.id::text,w.title_zh,w.title_en,a.name)),lower($2))>0)
         ORDER BY w.id LIMIT $3")
        .bind(cursor).bind(query).bind(count).fetch_all(db).await
}

pub(super) async fn moderate(
    db: &PgPool,
    id: Uuid,
    actor: i64,
    remove: bool,
) -> Result<(), ApiError> {
    // Conditional transitions avoid publishing a private draft via the restore endpoint.
    let changed = sqlx::query(
        "UPDATE wallpapers w SET published=NOT $3,
                 deleted_at=CASE WHEN $3 THEN now() END,
                 deleted_by=CASE WHEN $3 THEN $2::bigint END
         WHERE id=$1 AND w.published=$3 AND ($3 OR w.deleted_at IS NOT NULL)
           AND EXISTS(SELECT FROM wallpaper_versions WHERE wallpaper_id=w.id AND published_at<=now())
           AND EXISTS(SELECT FROM users WHERE id=$2 AND is_admin)",
    )
    .bind(id)
    .bind(actor)
    .bind(remove)
    .execute(db)
    .await?;
    if changed.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(())
}
