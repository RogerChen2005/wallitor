use crate::app::router;
use axum::{
    Router,
    body::{Body, to_bytes},
    http::{
        HeaderMap, Request,
        header::{CACHE_CONTROL, CONTENT_DISPOSITION, CONTENT_TYPE, COOKIE, SET_COOKIE},
    },
};
use serde_json::{Value, json};
use sqlx::{PgPool, postgres::PgPoolOptions};
use tower::ServiceExt;

pub(crate) const CLOCK: &str = "00000000-0000-4000-8000-000000000001";
pub(crate) const HARBOR: &str = "00000000-0000-4000-8000-000000000002";

pub(crate) fn desktop_download(path: &str) -> Request<Body> {
    Request::get(path)
        .header("X-Wallitor-Client", "desktop")
        .body(Body::empty())
        .unwrap()
}

pub(crate) async fn get(app: &Router, path: &str, status: u16) -> Value {
    let request = Request::get(format!("/api/v1/{path}"))
        .body(Body::empty())
        .unwrap();
    json_response(app, request, status).await.1
}

pub(crate) async fn json_response(
    app: &Router,
    request: Request<Body>,
    status: u16,
) -> (HeaderMap, Value) {
    let path = request.uri().clone();
    let response = app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), status, "{path}");
    let (parts, body) = response.into_parts();
    let bytes = to_bytes(body, 128 * 1024).await.unwrap();
    (parts.headers, serde_json::from_slice(&bytes).unwrap())
}

// A closed lazy pool proves schema generation and parameter validation need no DB access.
pub(crate) async fn offline() -> Router {
    let db = PgPoolOptions::new().connect_lazy_with(Default::default());
    db.close().await;
    router(db)
}

#[tokio::test]
async fn cover_images_are_served_without_the_docs_or_database() {
    let request = Request::get("/covers/tide-clock.jpg")
        .body(Body::empty())
        .unwrap();
    let response = offline().await.oneshot(request).await.unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(response.headers()[CONTENT_TYPE], "image/jpeg");
}

#[tokio::test]
async fn served_contract_matches_the_sdk_input_and_defines_language() {
    let schema = get(&offline().await, "openapi.json", 200).await;
    let checked_in: Value = serde_json::from_str(include_str!("../openapi.json")).unwrap();
    assert_eq!(
        schema["components"]["schemas"]["Language"]["enum"],
        json!(["zh", "en"])
    );
    assert_eq!(schema, checked_in);
}

#[tokio::test]
async fn invalid_arguments_fail_before_sql_and_database_errors_are_opaque() {
    let app = offline().await;
    for args in [
        "limit=0",
        "limit=49",
        "limit=x",
        "cursor=bad",
        "lang=fr",
        "query=%00",
    ] {
        let body = get(&app, &format!("wallpapers?{args}"), 400).await;
        assert_eq!(body, json!({"code": "invalid_query"}));
    }
    let long = format!("wallpapers?query={}", "a".repeat(81));
    assert_eq!(get(&app, &long, 400).await["code"], "invalid_query");
    assert_eq!(get(&app, "wallpapers/bad", 400).await["code"], "invalid_id");
    for version in [
        "",
        "1.0",
        "01.2.3",
        "1.2.3-beta",
        "1.2.3%2Babc",
        "1.2.3%00",
        "1.2.3&version=2.0.0",
    ] {
        let path = format!("wallpapers/{CLOCK}?version={version}");
        assert_eq!(get(&app, &path, 400).await["code"], "invalid_query");
    }
    assert_eq!(
        get(&app, "wallpapers", 503).await,
        json!({"code": "database_unavailable"})
    );
}

pub(crate) async fn seed(db: &PgPool) {
    sqlx::raw_sql(include_str!("../fixtures/examples.sql"))
        .execute(db)
        .await
        .unwrap();
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn pages_use_the_last_visible_id_and_never_repeat_it(db: PgPool) {
    seed(&db).await;
    seed(&db).await;
    let app = router(db);
    let first = get(&app, "wallpapers?limit=2", 200).await;
    assert_eq!(first["items"].as_array().unwrap().len(), 2);
    assert_eq!(first["items"][0]["id"], CLOCK);
    assert_eq!(first["items"][0]["ratingCount"], 0);
    assert!(first["items"][0].get("ratingAverage").unwrap().is_null());
    assert_eq!(first["items"][1]["id"], HARBOR);
    assert_eq!(first["nextCursor"], HARBOR);
    let last = get(&app, &format!("wallpapers?cursor={HARBOR}&limit=5"), 200).await;
    assert_eq!(last["items"].as_array().unwrap().len(), 5);
    assert_eq!(last["items"][0]["title"], "卡冈图雅");
    assert_eq!(last["nextCursor"], Value::Null);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn search_is_literal_and_independent_of_the_output_language(db: PgPool) {
    seed(&db).await;
    let app = router(db);
    let page = get(&app, "wallpapers?query=+TiDe+ClOcK+", 200).await;
    assert_eq!(page["items"][0]["title"], "潮汐时钟");
    let page = get(&app, "wallpapers?query=%E9%9F%B3%E4%B9%90&lang=en", 200).await;
    assert_eq!(page["items"].as_array().unwrap().len(), 3);
    assert_eq!(page["items"][0]["title"], "Tide Clock");
    for literal in ["%25", "_", "%5C", "%27"] {
        let page = get(&app, &format!("wallpapers?query={literal}"), 200).await;
        assert_eq!(page["items"], json!([]));
    }
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn list_and_detail_share_publication_rules(db: PgPool) {
    seed(&db).await;
    sqlx::raw_sql(
        "UPDATE wallpapers SET published = FALSE WHERE cover_key = 'fishing-village';
         INSERT INTO wallpaper_versions (wallpaper_id, version, min_app_version, published_at)
         SELECT id, '2.0.0', '1.4.1', now() FROM wallpapers WHERE cover_key = 'tide-clock'
         UNION ALL
         SELECT id, '3.0.0', '1.4.1', now() + interval '1 day' FROM wallpapers
         UNION ALL
         SELECT id, '4.0.0', '1.4.1', NULL FROM wallpapers;",
    )
    .execute(&db)
    .await
    .unwrap();
    let app = router(db.clone());
    let page = get(&app, "wallpapers?lang=en", 200).await;
    assert_eq!(page["items"].as_array().unwrap().len(), 6);
    let detail = get(&app, &format!("wallpapers/{CLOCK}?lang=en"), 200).await;
    assert_eq!(detail, page["items"][0]);
    assert_eq!(detail["version"], "2.0.0");
    assert_eq!(detail["permissions"], json!([]));
    assert_eq!(detail["coverUrl"], "/covers/tide-clock.jpg");
    let cookie = register(&app, "tester1").await;
    for id in [HARBOR, "00000000-0000-4000-8000-000000000099"] {
        let error = get(&app, &format!("wallpapers/{id}"), 404).await;
        assert_eq!(error, json!({"code": "not_found"}));
        get(&app, &format!("wallpapers/{id}/reviews"), 404).await;
        let (headers, _) = json_response(&app, put(id, &cookie, json!({"stars":5})), 404).await;
        assert!(!headers.contains_key(SET_COOKIE));
    }
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM wallpaper_reviews")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(count, 0);
}

pub(crate) fn post(path: &str, cookie: &str, body: Value) -> Request<Body> {
    Request::post(format!("/api/v1/{path}"))
        .header(CONTENT_TYPE, "application/json")
        .header(COOKIE, cookie)
        .body(Body::from(body.to_string()))
        .unwrap()
}

pub(crate) fn session_cookie(headers: &HeaderMap) -> String {
    let set = headers[SET_COOKIE].to_str().unwrap();
    assert!(set.contains("HttpOnly"));
    set.split(';').next().unwrap().to_owned()
}

pub(crate) async fn registration(app: &Router, username: &str) -> Value {
    let email = format!("{}@example.com", uuid::Uuid::new_v4().simple());
    let response = app
        .clone()
        .oneshot(post("auth/register-code", "", json!({"email":email})))
        .await
        .unwrap();
    assert_eq!(response.status(), 204);
    let code = crate::mail::test_code(&email).unwrap();
    json!({"username":username, "password":"demo-password-123","email":email,"code":code})
}

pub(crate) async fn register(app: &Router, username: &str) -> String {
    let credentials = registration(app, username).await;
    let (headers, user) = json_response(app, post("auth/register", "", credentials), 200).await;
    assert_eq!(
        user,
        json!({"username":username,"isAdmin":false,"hasEmail":true})
    );
    session_cookie(&headers)
}

pub(crate) fn put(id: &str, cookie: &str, input: Value) -> Request<Body> {
    Request::put(format!("/api/v1/wallpapers/{id}/reviews/me"))
        .header(CONTENT_TYPE, "application/json")
        .header(COOKIE, cookie)
        .body(Body::from(input.to_string()))
        .unwrap()
}

#[tokio::test]
async fn bad_or_cross_origin_reviews_are_rejected_before_accessing_the_database() {
    let app = offline().await;
    for body in [
        json!({}),
        json!({"stars":0}),
        json!({"stars":6}),
        json!({"stars":3.5}),
        json!({"stars":5,"reviewerId":123}),
        json!({"stars":4,"comment":"💫".repeat(501)}),
        json!({"stars":4,"comment":"\0"}),
    ] {
        let (headers, error) = json_response(&app, put(CLOCK, "", body), 400).await;
        assert_eq!(error["code"], "invalid_review");
        assert!(!headers.contains_key(SET_COOKIE));
    }
    let mut request = put(CLOCK, "", json!({"stars":3}));
    request.headers_mut().remove(CONTENT_TYPE);
    json_response(&app, request, 400).await;
    let mut request = put(CLOCK, "", json!({"stars":3}));
    request
        .headers_mut()
        .insert("sec-fetch-site", "cross-site".parse().unwrap());
    json_response(&app, request, 403).await;
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn reviewers_can_change_their_own_vote_without_double_counting(db: PgPool) {
    seed(&db).await;
    let app = router(db);
    let path = format!("wallpapers/{CLOCK}/reviews");
    let empty = json!({"ratingCount":0,"ratingAverage":null,"myReview":null,"comments":[]});
    assert_eq!(get(&app, &path, 200).await, empty);

    let (_, error) = json_response(&app, put(CLOCK, "", json!({"stars":5})), 401).await;
    assert_eq!(error["code"], "unauthorized");
    let token = register(&app, "tester1").await;
    let (_, first) = json_response(&app, put(CLOCK, &token, json!({"stars":5})), 200).await;
    assert_eq!(
        first,
        json!({"ratingCount":1,"ratingAverage":5.0,"myReview":{"username":"tester1","stars":5,"comment":null},"comments":[]})
    );

    let other = register(&app, "tester2").await;
    let (_, second) = json_response(
        &app,
        put(CLOCK, &other, json!({"stars":2,"comment":"  晚霞  "})),
        200,
    )
    .await;
    assert_ne!(token, other);
    assert_eq!(second["ratingAverage"], 3.5);
    assert_eq!(
        second["comments"],
        json!([{"username":"tester2","stars":2,"comment":"晚霞"}])
    );
    assert_eq!(get(&app, &path, 200).await["myReview"], Value::Null);

    let request = Request::get(format!("/api/v1/{path}"))
        .header(COOKIE, format!("other=x; {token}"))
        .body(Body::empty())
        .unwrap();
    let (headers, own) = json_response(&app, request, 200).await;
    assert_eq!(headers[CACHE_CONTROL], "private, no-store");
    assert_eq!(own["myReview"], first["myReview"]);
    let (headers, edited) = json_response(
        &app,
        put(CLOCK, &other, json!({"stars":4,"comment":" \n "})),
        200,
    )
    .await;
    assert!(!headers.contains_key(SET_COOKIE));
    assert_eq!(
        edited,
        json!({"ratingCount":2,"ratingAverage":4.5,"myReview":{"username":"tester2","stars":4,"comment":null},"comments":[]})
    );
    let page = get(&app, "wallpapers?limit=1", 200).await;
    let detail = get(&app, &format!("wallpapers/{CLOCK}"), 200).await;
    assert_eq!(page["items"][0], detail);
    assert_eq!(detail["ratingAverage"], 4.5);
    assert_eq!(detail["ratingCount"], 2);
    assert_eq!(
        get(&app, &format!("wallpapers/{HARBOR}/reviews"), 200).await,
        empty
    );
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn only_comment_history_is_limited_and_ratings_survive_a_release(db: PgPool) {
    seed(&db).await;
    let app = router(db.clone());
    // Only the final account needs a live login. Seed older comments directly.
    sqlx::query(
        "WITH authors AS (
             INSERT INTO users (username, password_hash)
             SELECT 'writer' || n, 'disabled' FROM generate_series(0,20) n
             RETURNING id, username
         )
         INSERT INTO wallpaper_reviews (wallpaper_id, reviewer_id, stars, comment, updated_at)
         SELECT $1, id, 5, substr(username,7),
                now() - (21 - substr(username,7)::int) * interval '1 day'
         FROM authors",
    )
    .bind(CLOCK.parse::<uuid::Uuid>().unwrap())
    .execute(&db)
    .await
    .unwrap();
    let token = register(&app, "tester1").await;
    let body = json!({"stars":1, "comment":null});
    json_response(&app, put(CLOCK, &token, body), 200).await;
    sqlx::query(
        "INSERT INTO wallpaper_versions (wallpaper_id, version, min_app_version, published_at)
                 SELECT id, '2.0.0', '1.4.1', now() FROM wallpapers WHERE cover_key = 'tide-clock'",
    )
    .execute(&db)
    .await
    .unwrap();
    let current = get(&app, &format!("wallpapers/{CLOCK}"), 200).await;
    assert_eq!(current["version"], "2.0.0");
    assert_eq!(current["ratingCount"], 22);
    let summary = get(&app, &format!("wallpapers/{CLOCK}/reviews"), 200).await;
    assert!((summary["ratingAverage"].as_f64().unwrap() - 106.0 / 22.0).abs() < 1e-10);
    let comments = summary["comments"].as_array().unwrap();
    assert_eq!(comments.len(), 20);
    assert_eq!(comments[0]["comment"], "20");
    assert_eq!(comments[19]["comment"], "1");
}

pub(crate) async fn session(app: &Router, cookie: &str) -> Value {
    let request = Request::get("/api/v1/auth/session")
        .header(COOKIE, cookie)
        .body(Body::empty())
        .unwrap();
    let (headers, body) = json_response(app, request, 200).await;
    assert_eq!(headers[CACHE_CONTROL], "private, no-store");
    body
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn login_rotates_the_session_and_logout_revokes_it(db: PgPool) {
    seed(&db).await;
    let app = router(db);
    let anonymous = json!({"user":null});
    let member = json!({"username":"tester1","isAdmin":false,"hasEmail":true});
    let signed_in = json!({"user":member});
    assert_eq!(session(&app, "").await, anonymous);
    let original = register(&app, "tester1").await;
    assert_eq!(session(&app, &original).await, signed_in);

    let credentials = json!({"username":"Tester1", "password":"demo-password-123"});
    let duplicate = post("auth/register", "", registration(&app, "Tester1").await);
    assert_eq!(
        json_response(&app, duplicate, 409).await.1["code"],
        "username_taken"
    );
    let wrong = post(
        "auth/login",
        &original,
        json!({"username":"tester1","password":"bad-password-123"}),
    );
    let (headers, error) = json_response(&app, wrong, 401).await;
    assert_eq!(error["code"], "login_failed");
    assert!(!headers.contains_key(SET_COOKIE));
    assert_eq!(session(&app, &original).await, signed_in);

    let login = post("auth/login", &original, credentials);
    let (headers, account) = json_response(&app, login, 200).await;
    assert_eq!(account, member);
    let current = session_cookie(&headers);
    assert_ne!(current, original);
    assert_eq!(session(&app, &original).await, anonymous);
    assert_eq!(session(&app, &current).await, signed_in);
    json_response(&app, put(CLOCK, &original, json!({"stars":3})), 401).await;
    json_response(&app, put(CLOCK, &current, json!({"stars":3})), 200).await;

    let logout = Request::delete("/api/v1/auth/session")
        .header(COOKIE, &current)
        .body(Body::empty())
        .unwrap();
    let response = app.clone().oneshot(logout).await.unwrap();
    assert_eq!(response.status(), 204);
    assert_eq!(session(&app, &current).await, anonymous);
    json_response(&app, put(CLOCK, &current, json!({"stars":1})), 401).await;
    let summary = get(&app, &format!("wallpapers/{CLOCK}/reviews"), 200).await;
    assert_eq!(summary["ratingAverage"], 3.0);
}

const FIRST_HTML: &str = r#"<!doctype html><html><head><meta charset="utf-8">
<script type="application/json" id="wallitor-api">{"apiVersion":1,"uses":["system.theme"]}</script>
</head><body>初版</body></html>"#;
const SECOND_HTML: &str = "<!doctype html><html><body>第二版</body></html>";
// The server deliberately rejects concurrent uploads across router instances.
static PUBLICATION_TEST: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn upload(path: &str, cookie: &str, version: &str, notes: &str, html: &str) -> Request<Body> {
    let mut fields = vec![
        ("version", version),
        ("notes", notes),
        ("entry", "page.html"),
    ];
    if path == "wallpapers" {
        fields.extend([("title", "潮声"), ("description", "An ocean at sunset")]);
    }
    let mut body = String::new();
    for (key, value) in fields {
        body.push_str(&format!(
            "--unit-test\r\nContent-Disposition: form-data; name=\"{key}\"\r\n\r\n{value}\r\n"
        ));
    }
    body.push_str("--unit-test\r\nContent-Disposition: form-data; name=\"file\"; filename=\"page.html\"\r\nContent-Type: text/html\r\n\r\n");
    body.push_str(html);
    body.push_str("\r\n--unit-test--\r\n");
    Request::post(format!("/api/v1/{path}"))
        .header(CONTENT_TYPE, "multipart/form-data; boundary=unit-test")
        .header("sec-fetch-site", "same-origin")
        .header(COOKIE, cookie)
        .body(Body::from(body))
        .unwrap()
}

fn publication(cookie: &str, html: &str) -> Request<Body> {
    upload("wallpapers", cookie, "1.9.0", "First release", html)
}

async fn assert_anonymous_download(app: &Router, db: &PgPool, entry: &Value, html: &str) {
    let path = entry["downloadUrl"].as_str().unwrap();
    let request = desktop_download(path);
    let response = app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(response.headers()[CONTENT_TYPE], "application/octet-stream");
    assert!(
        response.headers()[CONTENT_DISPOSITION]
            .to_str()
            .unwrap()
            .starts_with("attachment")
    );
    let bytes = to_bytes(response.into_body(), 128 * 1024).await.unwrap();
    assert_eq!(bytes.as_ref(), html.as_bytes());
    let digest: String = sqlx::query_scalar("SELECT encode(sha256($1), 'hex')")
        .bind(html.as_bytes())
        .fetch_one(db)
        .await
        .unwrap();
    assert_eq!(entry["sha256"], digest);
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn publishing_requires_a_member_and_valid_permission_declarations(db: PgPool) {
    let _upload = PUBLICATION_TEST.lock().await;
    let app = router(db);
    json_response(&app, publication("", FIRST_HTML), 401).await;
    let owner = register(&app, "creator1").await;
    for bad in [
        FIRST_HTML.replace("system.theme", "unknown.permission"),
        FIRST_HTML.replace(r#""apiVersion":1"#, r#""apiVersion":"#),
    ] {
        let (_, error) = json_response(&app, publication(&owner, &bad), 400).await;
        assert_eq!(error["code"], "invalid_publication");
    }
    assert_eq!(get(&app, "wallpapers", 200).await["items"], json!([]));
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn only_the_author_can_upgrade_and_desktop_downloads_need_no_account(db: PgPool) {
    let _upload = PUBLICATION_TEST.lock().await;
    let app = router(db.clone());
    let owner = register(&app, "creator1").await;
    let other = register(&app, "creator2").await;
    let create = publication(&owner, FIRST_HTML);
    let (_, first) = json_response(&app, create, 200).await;
    assert_eq!(first["author"], "creator1");
    assert_eq!(first["permissions"], json!(["system.theme"]));
    assert_eq!(first["version"], "1.9.0");
    assert_eq!(first["notes"], "First release");
    let path = format!("wallpapers/{}", first["id"].as_str().unwrap());
    let versions = format!("{path}/versions");
    let upgrade =
        |cookie: &str, version: &str| upload(&versions, cookie, version, "New sky", SECOND_HTML);
    json_response(&app, upgrade("", "1.10.0"), 401).await;
    json_response(&app, upgrade(&other, "1.10.0"), 403).await;
    for version in ["1.9.0", "1.8.9"] {
        let (_, error) = json_response(&app, upgrade(&owner, version), 409).await;
        assert_eq!(error["code"], "version_conflict");
    }
    assert_eq!(get(&app, &path, 200).await["version"], "1.9.0");
    // Semantic ordering must permit 1.10.0 after 1.9.0 despite lexical ordering.
    let (_, second) = json_response(&app, upgrade(&owner, "1.10.0"), 200).await;
    assert_eq!(second["id"], first["id"]);
    assert_eq!(second["version"], "1.10.0");
    assert_eq!(second["notes"], "New sky");
    assert_ne!(second["sha256"], first["sha256"]);
    json_response(&app, upgrade(&owner, "1.9.9"), 409).await;
    assert_eq!(get(&app, &path, 200).await["version"], "1.10.0");

    let history = get(&app, &versions, 200).await;
    let entries = history.as_array().unwrap();
    assert_eq!(entries.len(), 2);
    for (release, html) in [(&first, FIRST_HTML), (&second, SECOND_HTML)] {
        let entry = entries
            .iter()
            .find(|v| v["version"] == release["version"])
            .unwrap();
        for key in ["notes", "sha256", "downloadUrl"] {
            assert_eq!(entry[key], release[key]);
        }
        let version = release["version"].as_str().unwrap();
        let pinned = get(&app, &format!("{path}?version={version}"), 200).await;
        for key in [
            "version",
            "notes",
            "format",
            "sha256",
            "downloadUrl",
            "permissions",
            "minAppVersion",
        ] {
            assert_eq!(pinned[key], release[key], "{version} field {key}");
        }
        assert_eq!(
            entry["downloadUrl"],
            format!("/api/v1/{versions}/{version}/download")
        );
        assert_anonymous_download(&app, &db, entry, html).await;
    }
}
