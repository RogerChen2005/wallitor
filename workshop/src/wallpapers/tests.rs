use crate::app::router;
use crate::tests::{CLOCK, HARBOR, desktop_download, json_response, offline, register};
use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Method, Request},
    response::Response,
};
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

async fn request(router: &Router, method: Method, path: &str) -> Response {
    let req = Request::builder()
        .uri(path)
        .method(method)
        .body(Body::empty())
        .unwrap();
    router.clone().oneshot(req).await.unwrap()
}

async fn get(router: &Router, path: &str) -> Value {
    let resp = request(router, Method::GET, path).await;
    assert_eq!(resp.status(), 200, "{path}");
    let bytes = to_bytes(resp.into_body(), 256 * 1024).await.unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

async fn seed(db: &PgPool) {
    sqlx::raw_sql(include_str!("../../fixtures/examples.sql"))
        .execute(db)
        .await
        .unwrap();
    super::seed_downloads(db).await.unwrap();
}

#[tokio::test]
async fn desktop_marker_is_checked_before_fetching_file_bytes() {
    let app = offline().await;
    let path = format!("/api/v1/wallpapers/{CLOCK}/versions/1.0.0/download");
    for values in [vec![], vec!["browser"], vec!["desktop", "browser"]] {
        let mut request = Request::get(&path);
        for value in values {
            request = request.header("X-Wallitor-Client", value);
        }
        let req = request.body(Body::empty()).unwrap();
        assert_eq!(json_response(&app, req, 403).await.1["code"], "forbidden");
    }
}

async fn mine(app: &Router, cookie: &str, query: &str, status: u16) -> Value {
    let req = Request::get(format!("/api/v1/me/wallpapers{query}"))
        .header("cookie", cookie)
        .body(Body::empty())
        .unwrap();
    let (headers, body) = json_response(app, req, status).await;
    assert_eq!(headers["cache-control"], "private, no-store");
    body
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn my_wallpapers_uses_session_ownership_and_publication_rules(db: PgPool) {
    seed(&db).await;
    let app = router(db.clone());
    assert_eq!(mine(&app, "", "", 401).await["code"], "unauthorized");
    let owner = register(&app, "gallery_owner").await;
    let other = register(&app, "gallery_other").await;
    // Give the second account the first one's display name. Ownership is based on user_id.
    sqlx::raw_sql(
        "INSERT INTO authors(id, name, user_id)
         SELECT gen_random_uuid(), 'gallery_owner', id FROM users;
         UPDATE wallpapers w SET author_id=a.id
         FROM authors a JOIN users u ON u.id=a.user_id
         WHERE (u.username='gallery_owner' AND w.cover_key IN ('tide-clock','fishing-village','bloom','aurora'))
            OR (u.username='gallery_other' AND w.cover_key='gargantua');
         UPDATE wallpapers SET published=false WHERE cover_key='bloom';
         UPDATE wallpaper_versions SET published_at=NULL
         WHERE wallpaper_id=(SELECT id FROM wallpapers WHERE cover_key='aurora');",
    )
    .execute(&db).await.unwrap();
    for invalid in [
        "?userId=2",
        "?author=gallery_other",
        "?limit=0",
        "?limit=49",
        "?cursor=bad",
    ] {
        assert_eq!(
            mine(&app, &owner, invalid, 400).await["code"],
            "invalid_query"
        );
    }
    let first = mine(&app, &owner, "?lang=en&limit=1", 200).await;
    assert_eq!(first["items"].as_array().unwrap().len(), 1);
    assert_eq!(first["items"][0]["title"], "Tide Clock");
    assert_eq!(first["nextCursor"], CLOCK);
    let last = mine(&app, &owner, &format!("?cursor={CLOCK}"), 200).await;
    assert_eq!(last["items"].as_array().unwrap().len(), 1);
    assert_eq!(last["items"][0]["id"], HARBOR);
    assert!(last["nextCursor"].is_null());
    let theirs = mine(&app, &other, "?lang=en", 200).await;
    assert_eq!(theirs["items"].as_array().unwrap().len(), 1);
    assert_eq!(theirs["items"][0]["title"], "Gargantua");
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn pinned_details_never_mix_metadata_or_fall_back_to_latest(db: PgPool) {
    seed(&db).await;
    let app = router(db.clone());
    let path = format!("/api/v1/wallpapers/{CLOCK}?lang=en");
    let first = get(&app, &path).await;
    sqlx::query(
        "INSERT INTO wallpaper_versions (wallpaper_id,version,min_app_version,format,notes,published_at,payload)
         SELECT w.id, v.version, '1.5.0', 'wallitor', 'Updated app', v.date, v.payload
         FROM wallpapers w CROSS JOIN (VALUES
           ('1.1.0',now()-interval '1 hour',NULL::bytea),
           ('2.0.0',now(),'published'::bytea),
           ('3.0.0',now()+interval '1 day','future'::bytea),
           ('4.0.0',NULL,'draft'::bytea)
         ) v(version,date,payload) WHERE w.cover_key='tide-clock'",
    )
    .execute(&db).await.unwrap();
    let latest = get(&app, &path).await;
    assert_eq!(latest["version"], "2.0.0");
    assert_eq!(latest["format"], "wallitor");
    assert_eq!(latest["minAppVersion"], "1.5.0");
    assert_eq!(get(&app, &format!("{path}&version=1.0.0")).await, first);
    assert_eq!(get(&app, &format!("{path}&version=2.0.0")).await, latest);
    for version in ["1.1.0", "3.0.0", "4.0.0", "5.0.0"] {
        let url = format!("{path}&version={version}");
        assert_eq!(request(&app, Method::GET, &url).await.status(), 404);
    }
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn tag_keys_are_localized_exact_and_combined_with_search(db: PgPool) {
    seed(&db).await;
    let app = router(db.clone());
    let tags = get(&app, "/api/v1/tags?lang=en").await;
    let tags = tags.as_array().unwrap();
    assert!(tags.contains(&json!({"key":"landscape","label":"Landscape","count":4})));
    assert!(tags.contains(&json!({"key":"anime","label":"Anime","count":0})));
    for tag in ["landscape", "LANDSCAPE", "%E9%A3%8E%E6%99%AF"] {
        let url = format!("/api/v1/wallpapers?tag={tag}&query=harbor&lang=en");
        let page = get(&app, &url).await;
        let rows = page["items"].as_array().unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["title"], "Harbor Breeze");
        assert_eq!(rows[0]["tagKeys"][0], "landscape");
    }
    for tag in ["lands", "%25", "_", "unknown"] {
        assert_eq!(
            get(&app, &format!("/api/v1/wallpapers?tag={tag}")).await["items"],
            json!([])
        );
    }
    // Keep bookmarks for the original Chinese "Space" label valid.
    for param in ["query", "tag"] {
        let url = format!("/api/v1/wallpapers?{param}=%E5%A4%AA%E7%A9%BA&lang=en");
        assert_eq!(get(&app, &url).await["items"][0]["title"], "Gargantua");
    }
    let page = get(&app, "/api/v1/wallpapers?tag=music&limit=1").await;
    let next = get(
        &app,
        &format!(
            "/api/v1/wallpapers?tag=music&cursor={}",
            page["nextCursor"].as_str().unwrap()
        ),
    )
    .await;
    assert_eq!(next["items"].as_array().unwrap().len(), 2);
    assert_eq!(
        request(&app, Method::GET, "/api/v1/wallpapers?tag=%00")
            .await
            .status(),
        400
    );
    sqlx::query("UPDATE wallpapers SET published=false WHERE cover_key='fishing-village'")
        .execute(&db)
        .await
        .unwrap();
    let tags = get(&app, "/api/v1/tags").await;
    assert!(
        tags.as_array()
            .unwrap()
            .contains(&json!({"key":"landscape","label":"风景","count":3}))
    );
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn publication_tags_keep_order_and_reject_unknown_keys(db: PgPool) {
    seed(&db).await;
    let id = sqlx::query_scalar("SELECT id FROM wallpapers WHERE cover_key='bloom'")
        .fetch_one(&db)
        .await
        .unwrap();
    let mut tx = db.begin().await.unwrap();
    assert!(
        super::repository::set_tags(&mut tx, id, &["3d".into(), "anime".into()])
            .await
            .unwrap()
    );
    assert!(
        !super::repository::set_tags(&mut tx, id, &["pixel".into(), "unknown".into()])
            .await
            .unwrap()
    );
    tx.commit().await.unwrap();
    let row = super::repository::find_by_id(&db, id, None)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(row.tag_keys, ["3d", "anime"]);
    assert_eq!(row.tags_en, ["3D", "Anime"]);
    assert_eq!(row.tags_zh, ["3D", "动漫"]);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn daily_ranking_tracks_only_visible_successful_gets(db: PgPool) {
    let app = router(db.clone());
    let home = "/api/v1/home?lang=en";
    let empty = get(&app, home).await;
    for section in ["featured", "top", "popular", "latest"] {
        assert_eq!(empty[section], json!([]));
    }
    seed(&db).await;
    let original = get(&app, home).await;
    let day: String = sqlx::query_scalar(
        "SELECT to_char((now() AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD')",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(original["day"], day);
    assert_eq!(original["top"], json!([]));
    assert_eq!(original["featured"].as_array().unwrap().len(), 4);
    assert_eq!(original["featured"], get(&app, home).await["featured"]);
    assert_eq!(original["latest"][0]["title"], "Tide Clock");
    let work = &original["latest"][3];
    let url = work["downloadUrl"].as_str().unwrap();
    assert_eq!(request(&app, Method::HEAD, url).await.status(), 200);
    assert_eq!(request(&app, Method::GET, url).await.status(), 403);
    json_response(&app, desktop_download(&url.replace("1.0.0", "4.0.0")), 404).await;
    assert_eq!(get(&app, home).await["top"], json!([]));
    sqlx::query("INSERT INTO wallpaper_downloads SELECT id,workshop_day()-1,4 FROM wallpapers WHERE cover_key='aurora'").execute(&db).await.unwrap();
    for _ in 0..2 {
        let response = app.clone().oneshot(desktop_download(url)).await.unwrap();
        assert_eq!(response.status(), 200);
        assert_eq!(response.headers()["cache-control"], "no-store");
    }
    sqlx::query("INSERT INTO wallpaper_versions(wallpaper_id,version,min_app_version,published_at) SELECT id,'2.0.0','1.4.1',now() FROM wallpapers WHERE cover_key='bloom'").execute(&db).await.unwrap();
    let after = get(&app, home).await;
    assert_eq!(after["top"].as_array().unwrap().len(), 1);
    assert_eq!(after["top"][0]["todayDownloads"], 2);
    assert_eq!(after["popular"][0]["downloads"], 4);
    assert_eq!(after["popular"][0]["todayDownloads"], 0);
    assert_eq!(after["latest"][3]["id"], work["id"]);
    sqlx::query("UPDATE wallpapers SET published=false WHERE cover_key='bloom'")
        .execute(&db)
        .await
        .unwrap();
    json_response(&app, desktop_download(url), 404).await;
    let hidden = get(&app, home).await;
    for section in ["featured", "top", "popular", "latest"] {
        assert!(
            hidden[section]
                .as_array()
                .unwrap()
                .iter()
                .all(|r| r["id"] != work["id"])
        );
    }
    let n: i64 =
        sqlx::query_scalar("SELECT downloads FROM wallpaper_downloads WHERE day=workshop_day()")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(n, 2);
    sqlx::query("UPDATE wallpapers SET cover_key='community' WHERE cover_key<>'aurora'")
        .execute(&db)
        .await
        .unwrap();
    let mixed = get(&app, home).await;
    assert_eq!(mixed["featured"].as_array().unwrap().len(), 1);
    assert_eq!(mixed["featured"][0]["title"], "Aurora Lake");
    sqlx::query("UPDATE wallpapers SET cover_key='community' WHERE cover_key='aurora'")
        .execute(&db)
        .await
        .unwrap();
    assert_eq!(
        get(&app, home).await["featured"].as_array().unwrap().len(),
        4
    );
}
