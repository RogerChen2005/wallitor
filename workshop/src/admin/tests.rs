use super::cli;
use crate::{
    app::router,
    tests::{
        CLOCK, HARBOR, desktop_download, get, json_response, offline, put, register, seed, session,
    },
    wallpapers::seed_downloads,
};
use axum::{
    Router,
    body::Body,
    http::{
        Request,
        header::{CACHE_CONTROL, COOKIE},
    },
};
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

fn request(method: &str, path: &str, cookie: &str) -> Request<Body> {
    Request::builder()
        .method(method)
        .uri(format!("/api/v1/admin/{path}"))
        .header(COOKIE, cookie)
        .body(Body::empty())
        .unwrap()
}

async fn admin_get(app: &Router, path: &str, cookie: &str) -> Value {
    let (headers, body) = json_response(app, request("GET", path, cookie), 200).await;
    assert_eq!(headers[CACHE_CONTROL], "private, no-store");
    body
}

async fn change(app: &Router, cookie: &str, id: &str, restore: bool, status: u16) {
    let req = if restore {
        request("POST", &format!("wallpapers/{id}/restore"), cookie)
    } else {
        request("DELETE", &format!("wallpapers/{id}"), cookie)
    };
    let res = app.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status(), status);
}

#[tokio::test]
async fn anonymous_or_cross_origin_moderation_is_denied_before_db_access() {
    let app = offline().await;
    for (method, path) in [
        ("GET", "stats".to_owned()),
        ("GET", "wallpapers".to_owned()),
        ("DELETE", format!("wallpapers/{CLOCK}")),
        ("POST", format!("wallpapers/{CLOCK}/restore")),
    ] {
        let req = request(method, &path, "isAdmin=true");
        assert_eq!(
            json_response(&app, req, 401).await.1["code"],
            "unauthorized"
        );
        if method != "GET" {
            let mut req = request(method, &path, "");
            req.headers_mut()
                .insert("sec-fetch-site", "cross-site".parse().unwrap());
            assert_eq!(
                json_response(&app, req, 403).await.1["code"],
                "cross_origin"
            );
        }
    }
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn role_changes_take_effect_in_existing_sessions_and_cli_never_overwrites(db: PgPool) {
    let app = router(db.clone());
    let cookie = register(&app, "moderator").await;
    assert!(
        cli::create_account(&db, "MODERATOR", "different-password".into())
            .await
            .is_err()
    );
    assert!(cli::set_role(&db, "nobody", true).await.is_err());
    assert!(
        cli::create_account(&db, "Wallitor", "different-password".into())
            .await
            .is_err()
    );
    json_response(&app, request("GET", "stats", &cookie), 403).await;
    change(&app, &cookie, CLOCK, false, 403).await;
    change(&app, &cookie, CLOCK, true, 403).await;
    cli::set_role(&db, "Moderator", true).await.unwrap();
    assert_eq!(session(&app, &cookie).await["user"]["isAdmin"], true);
    assert_eq!(admin_get(&app, "stats", &cookie).await["users"], 1);
    for path in [
        "wallpapers?limit=0",
        "wallpapers?limit=49",
        "wallpapers?cursor=invalid",
        "wallpapers?query=%00",
    ] {
        json_response(&app, request("GET", path, &cookie), 400).await;
    }
    cli::set_role(&db, "moderator", false).await.unwrap();
    assert_eq!(session(&app, &cookie).await["user"]["isAdmin"], false);
    json_response(&app, request("GET", "wallpapers", &cookie), 403).await;
    change(&app, &cookie, CLOCK, false, 403).await;
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn moderation_preserves_versions_reviews_and_downloads_but_never_publishes_drafts(
    db: PgPool,
) {
    seed(&db).await;
    seed_downloads(&db).await.unwrap();
    let app = router(db.clone());
    let cookie = register(&app, "curator").await;
    cli::set_role(&db, "curator", true).await.unwrap();
    let first = admin_get(&app, "wallpapers?limit=1", &cookie).await;
    assert_eq!(first["nextCursor"], CLOCK);
    let second = admin_get(&app, &format!("wallpapers?cursor={CLOCK}"), &cookie).await;
    assert_eq!(second["items"][0]["id"], HARBOR);
    assert!(second["nextCursor"].is_null());
    sqlx::raw_sql("UPDATE wallpapers SET published=false WHERE cover_key='fishing-village';
        INSERT INTO wallpaper_downloads SELECT id, workshop_day()-8, 7 FROM wallpapers WHERE cover_key='tide-clock';
        INSERT INTO wallpaper_downloads SELECT id, workshop_day()-2, 2 FROM wallpapers WHERE cover_key='tide-clock';
        INSERT INTO wallpaper_downloads SELECT id, workshop_day(), 3 FROM wallpapers WHERE cover_key='tide-clock';")
        .execute(&db).await.unwrap();
    change(&app, &cookie, HARBOR, true, 404).await;
    change(&app, &cookie, HARBOR, false, 404).await;
    assert_eq!(
        admin_get(&app, "wallpapers?query=harbor", &cookie).await["items"],
        json!([])
    );
    json_response(&app, put(CLOCK, &cookie, json!({"stars":4})), 200).await;
    change(&app, &cookie, CLOCK, false, 204).await;
    change(&app, &cookie, CLOCK, false, 404).await;
    for suffix in ["", "?version=1.0.0", "/reviews", "/versions"] {
        get(&app, &format!("wallpapers/{CLOCK}{suffix}"), 404).await;
    }
    let download = format!("/api/v1/wallpapers/{CLOCK}/versions/1.0.0/download");
    json_response(&app, desktop_download(&download), 404).await;
    assert_eq!(
        get(&app, "wallpapers?query=Tide", 200).await["items"],
        json!([])
    );
    let work = admin_get(&app, "wallpapers?query=tIdE", &cookie).await;
    assert_eq!(
        work["items"][0],
        json!({
            "id":CLOCK, "title":"潮汐时钟", "author":"Wallitor", "version":"1.0.0",
            "coverUrl":"/covers/tide-clock.jpg", "removed":true, "downloads":12
        })
    );
    let stats = admin_get(&app, "stats", &cookie).await;
    assert_eq!(stats["published"], 5);
    assert_eq!(stats["removed"], 1);
    assert_eq!(stats["reviews"], 1);
    assert_eq!(stats["downloads"], 12);
    assert_eq!(stats["todayDownloads"], 3);
    assert!(stats["storageBytes"].as_u64().unwrap() > 0);
    let dates: Vec<String> = sqlx::query_scalar(
        "SELECT to_char(workshop_day()-n,'YYYY-MM-DD') FROM generate_series(6,0,-1) n",
    )
    .fetch_all(&db)
    .await
    .unwrap();
    let days: Vec<Value> = dates
        .into_iter()
        .zip([0, 0, 0, 0, 2, 0, 3])
        .map(|(date, downloads)| json!({"date":date,"downloads":downloads}))
        .collect();
    assert_eq!(stats["days"], json!(days));

    change(&app, &cookie, CLOCK, true, 204).await;
    let item = get(&app, &format!("wallpapers/{CLOCK}"), 200).await;
    assert_eq!(item["ratingCount"], 1);
    assert_eq!(item["downloads"], 12);
    let req = desktop_download(item["downloadUrl"].as_str().unwrap());
    assert_eq!(app.clone().oneshot(req).await.unwrap().status(), 200);
    assert_eq!(admin_get(&app, "stats", &cookie).await["removed"], 0);
}
