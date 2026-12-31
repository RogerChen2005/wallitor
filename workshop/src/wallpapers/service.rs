use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{Language, ListQuery, MyQuery, Wallpaper, WallpaperPage, WorkshopHome},
    repository::{self, PublishedWallpaper},
};
use crate::error::ApiError;

fn localize(row: PublishedWallpaper, lang: &Language) -> Wallpaper {
    let (title, description, tags) = match lang {
        Language::Zh => (row.title_zh, row.description_zh, row.tags_zh),
        Language::En => (row.title_en, row.description_en, row.tags_en),
    };
    Wallpaper {
        id: row.id,
        title,
        description,
        tags,
        tag_keys: row.tag_keys,
        downloads: row.downloads,
        today_downloads: row.today_downloads,
        author: row.author,
        cover_url: if row.cover_key == "community" {
            "/covers/community.svg".into()
        } else {
            format!("/covers/{}.jpg", row.cover_key)
        },
        media_type: row.media_type,
        download_url: row.sha256.as_ref().map(|_| {
            format!(
                "/api/v1/wallpapers/{}/versions/{}/download",
                row.id, row.version
            )
        }),
        sha256: row.sha256,
        notes: row.notes,
        format: row.format,
        version: row.version,
        min_app_version: row.min_app_version,
        permissions: row.permissions,
        rating_average: row.rating_average,
        rating_count: row.rating_count,
    }
}

pub async fn detail(
    db: &PgPool,
    id: Uuid,
    lang: Language,
    version: Option<&str>,
) -> Result<Wallpaper, ApiError> {
    if version.is_some_and(|value| super::parse_release(value).is_none()) {
        return Err(ApiError::InvalidQuery);
    }
    let row = repository::find_by_id(db, id, version)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(localize(row, &lang))
}

fn page_limit(limit: Option<u16>) -> Result<u16, ApiError> {
    let limit = limit.unwrap_or(24);
    if !(1..=48).contains(&limit) {
        return Err(ApiError::InvalidQuery);
    }
    Ok(limit)
}

pub async fn list(db: &PgPool, params: ListQuery) -> Result<WallpaperPage, ApiError> {
    let limit = page_limit(params.limit)?;
    let query = params.query.as_deref().unwrap_or_default();
    let tag = params.tag.as_deref().unwrap_or_default();
    if query.chars().count() > 80
        || query.contains('\0')
        || tag.chars().count() > 48
        || tag.contains('\0')
    {
        return Err(ApiError::InvalidQuery);
    }
    let lang = params.lang.unwrap_or_default();
    // Fetch one extra row so the last page needs no second COUNT query.
    let rows = repository::search(
        db,
        query.trim(),
        tag.trim(),
        params.cursor,
        i64::from(limit) + 1,
    )
    .await?;
    Ok(page(rows, limit, lang))
}

pub async fn my_wallpapers(
    db: &PgPool,
    user_id: i64,
    params: MyQuery,
) -> Result<WallpaperPage, ApiError> {
    let limit = page_limit(params.limit)?;
    let rows = repository::by_owner(db, user_id, params.cursor, i64::from(limit) + 1).await?;
    Ok(page(rows, limit, params.lang.unwrap_or_default()))
}

fn page(mut rows: Vec<PublishedWallpaper>, limit: u16, lang: Language) -> WallpaperPage {
    let next_cursor = if rows.len() > usize::from(limit) {
        rows.pop();
        rows.last().map(|row| row.id)
    } else {
        None
    };
    let items = rows.into_iter().map(|row| localize(row, &lang)).collect();
    WallpaperPage { items, next_cursor }
}

pub async fn home(db: &PgPool, lang: Language) -> Result<WorkshopHome, ApiError> {
    let (day, picks) = repository::home(db).await?;
    let mut home = WorkshopHome {
        day,
        featured: Vec::new(),
        top: Vec::new(),
        popular: Vec::new(),
        latest: Vec::new(),
    };
    for pick in picks {
        let section = match pick.section {
            repository::Section::Featured => &mut home.featured,
            repository::Section::Top => &mut home.top,
            repository::Section::Popular => &mut home.popular,
            repository::Section::Latest => &mut home.latest,
        };
        section.push(localize(pick.work, &lang));
    }
    Ok(home)
}
