use sqlx::{FromRow, PgConnection, PgPool};
use uuid::Uuid;

use super::dto::{Language, MediaType, Tag};

#[derive(FromRow)]
pub struct PublishedWallpaper {
    pub id: Uuid,
    pub title_zh: String,
    pub title_en: String,
    pub description_zh: String,
    pub description_en: String,
    pub tags_zh: Vec<String>,
    pub tags_en: Vec<String>,
    pub tag_keys: Vec<String>,
    pub downloads: i64,
    pub today_downloads: i64,
    pub author: String,
    pub cover_key: String,
    pub media_type: MediaType,
    pub version: String,
    pub notes: String,
    pub format: String,
    pub sha256: Option<String>,
    pub min_app_version: String,
    pub permissions: Vec<String>,
    pub rating_average: Option<f64>,
    pub rating_count: i64,
}

pub async fn find_by_id(
    db: &PgPool,
    id: Uuid,
    version: Option<&str>,
) -> Result<Option<PublishedWallpaper>, sqlx::Error> {
    let Some(version) = version else {
        return sqlx::query_as("SELECT * FROM discovery_catalog WHERE id = $1")
            .bind(id)
            .fetch_optional(db)
            .await;
    };
    // Keep catalog visibility, ratings and tags. Select every release-specific field
    // from the requested version in one snapshot, without loading its payload.
    sqlx::query_as(
        "SELECT c.id, c.title_zh, c.title_en, c.description_zh, c.description_en,
                c.tags_zh, c.tags_en, c.tag_keys, c.downloads, c.today_downloads,
                c.author, c.cover_key, c.media_type, c.rating_average, c.rating_count,
                v.version, v.notes, v.format, v.sha256, v.min_app_version, v.permissions
         FROM discovery_catalog c JOIN wallpaper_versions v ON v.wallpaper_id = c.id
         WHERE c.id = $1 AND v.version = $2 AND v.published_at <= now()
           AND v.sha256 IS NOT NULL",
    )
    .bind(id)
    .bind(version)
    .fetch_optional(db)
    .await
}

pub async fn by_owner(
    db: &PgPool,
    user_id: i64,
    cursor: Option<Uuid>,
    count: i64,
) -> Result<Vec<PublishedWallpaper>, sqlx::Error> {
    sqlx::query_as(
        "SELECT c.* FROM authors a
         JOIN wallpapers w ON w.author_id = a.id
         JOIN discovery_catalog c ON c.id = w.id
         WHERE a.user_id = $1 AND ($2::uuid IS NULL OR c.id > $2)
         ORDER BY c.id LIMIT $3",
    )
    .bind(user_id)
    .bind(cursor)
    .bind(count)
    .fetch_all(db)
    .await
}

pub async fn search(
    db: &PgPool,
    query: &str,
    tag: &str,
    cursor: Option<Uuid>,
    count: i64,
) -> Result<Vec<PublishedWallpaper>, sqlx::Error> {
    // strpos treats %, _ and backslashes as literal characters.
    sqlx::query_as(
        "SELECT * FROM discovery_catalog
         WHERE ($1::uuid IS NULL OR id > $1)
           AND ($2::text = '' OR strpos(lower(concat_ws(chr(10),
                title_zh, title_en, description_zh, description_en, author,
                array_to_string(tags_zh, chr(10)), array_to_string(tags_en, chr(10))
           )), lower($2)) > 0 OR tags_en && ARRAY(
               SELECT label_en FROM workshop_tags WHERE $2 = ANY(aliases)
           ))
           AND ($4::text = '' OR tags_en && ARRAY(
               SELECT label_en FROM workshop_tags
               WHERE key = lower($4) OR lower(label_en) = lower($4)
                  OR lower(label_zh) = lower($4) OR $4 = ANY(aliases)
           ))
         ORDER BY id LIMIT $3",
    )
    .bind(cursor)
    .bind(query)
    .bind(count)
    .bind(tag)
    .fetch_all(db)
    .await
}

pub async fn tags(db: &PgPool, lang: Language) -> Result<Vec<Tag>, sqlx::Error> {
    // Include empty categories for first-time publishers, without counting hidden works.
    sqlx::query_as(
        "SELECT t.key, CASE WHEN $1 THEN t.label_en ELSE t.label_zh END AS label,
                coalesce(n.count,0) AS count
         FROM workshop_tags t
         LEFT JOIN (
             SELECT tag, count(*) AS count FROM published_wallpapers w,
                 unnest(w.tags_en) AS tag GROUP BY tag
         ) n ON n.tag=t.label_en ORDER BY t.position",
    )
    .bind(matches!(lang, Language::En))
    .fetch_all(db)
    .await
}

// Apply both translations in submission order. No partial updates for unknown keys.
pub async fn set_tags(
    db: &mut PgConnection,
    id: Uuid,
    keys: &[String],
) -> Result<bool, sqlx::Error> {
    let result = sqlx::query(
        "UPDATE wallpapers SET tags_zh=t.zh, tags_en=t.en
            FROM (SELECT array_agg(label_zh ORDER BY ord) AS zh,
                         array_agg(label_en ORDER BY ord) AS en,
                         count(*) AS matches
                  FROM unnest($2::text[]) WITH ORDINALITY AS k(key,ord)
                  JOIN workshop_tags USING (key)) t
            WHERE id=$1 AND t.matches=cardinality($2)",
    )
    .bind(id)
    .bind(keys)
    .execute(db)
    .await?;
    Ok(result.rows_affected() == 1)
}

#[derive(sqlx::Type)]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub enum Section {
    Featured,
    Top,
    Popular,
    Latest,
}

#[derive(FromRow)]
pub struct HomePick {
    pub section: Section,
    #[sqlx(flatten)]
    pub work: PublishedWallpaper,
}

pub async fn home(db: &PgPool) -> Result<(String, Vec<HomePick>), sqlx::Error> {
    // CURRENT_TIMESTAMP is transaction-stable, even if the response spans midnight.
    let mut tx = db.begin().await?;
    let day = sqlx::query_scalar("SELECT to_char(workshop_day(), 'YYYY-MM-DD')")
        .fetch_one(&mut *tx)
        .await?;
    // Rank narrow rows. Transfer at most 20 cards regardless of catalog size.
    // Version updates do not reset a wallpaper's original publication date.
    let picks = sqlx::query_as(
        "WITH ranked AS (
             SELECT id,today_downloads,
                    cover_key<>'community' OR bool_and(cover_key='community') OVER () AS recommend,
                    row_number() OVER (ORDER BY cover_key='community',
                        hashtextextended(id::text, workshop_day()-DATE '2000-01-01'),id) AS featured,
                    row_number() OVER (ORDER BY today_downloads DESC, downloads DESC,id) AS daily,
                    row_number() OVER (ORDER BY downloads DESC, rating_count DESC,id) AS popular,
                    row_number() OVER (ORDER BY first_release.published_at DESC,id) AS latest
             FROM discovery_catalog w
             JOIN LATERAL (
                 SELECT published_at FROM wallpaper_versions WHERE wallpaper_id = w.id
                 AND published_at<=CURRENT_TIMESTAMP ORDER BY published_at ASC LIMIT 1
             ) first_release ON true
         ), picks AS (
             SELECT ranked.id, s.section, s.position FROM ranked
             CROSS JOIN LATERAL (VALUES
                ('featured',featured,CASE WHEN recommend THEN 4 ELSE 0 END),
                ('top',daily,CASE WHEN today_downloads>0 THEN 4 ELSE 0 END),
                ('popular',popular,4), ('latest',latest,8)
             ) s(section,position,capacity)
             WHERE s.position<=s.capacity
         )
         SELECT picks.section, w.* FROM picks JOIN discovery_catalog w USING(id)
         ORDER BY picks.position",
    ).fetch_all(&mut *tx).await?;
    tx.commit().await?;
    Ok((day, picks))
}
