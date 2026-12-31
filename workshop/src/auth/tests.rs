use crate::{
    admin::cli,
    app::router,
    mail::test_code,
    tests::{json_response, offline, post, registration, session, session_cookie},
};
use axum::{Router, http::header::SET_COOKIE};
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;
use uuid::Uuid;

fn address() -> String {
    format!("{}@example.com", Uuid::new_v4().simple())
}

async fn submit(app: &Router, path: &str, cookie: &str, input: Value, status: u16) {
    let req = post(&format!("auth/{path}"), cookie, input);
    let res = app.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status(), status, "{path}");
    assert!(!res.headers().contains_key(SET_COOKIE));
}

#[tokio::test]
async fn credentials_reject_privileged_fields_missing_codes_and_cross_site_requests() {
    let app = offline().await;
    let base = json!({"username":"root","password":"my-very-long-password"});
    submit(&app, "register", "", base.clone(), 400).await;
    let mut forged = base;
    forged["email"] = json!(address());
    forged["code"] = json!("12345678");
    forged["isAdmin"] = json!(true);
    submit(&app, "register", "", forged.clone(), 400).await;
    submit(
        &app,
        "register-code",
        "",
        json!({"email":"missing-domain"}),
        400,
    )
    .await;
    submit(&app, "bind-code", "", json!({"email":address()}), 401).await;
    for path in [
        "register-code",
        "register",
        "reset-code",
        "reset-password",
        "bind-code",
        "bind-email",
    ] {
        let mut req = post(&format!("auth/{path}"), "", forged.clone());
        req.headers_mut()
            .insert("sec-fetch-site", "cross-site".parse().unwrap());
        json_response(&app, req, 403).await;
    }
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn challenges_expire_have_an_attempt_limit_and_stay_scoped_to_their_purpose(db: PgPool) {
    let app = router(db.clone());
    let credentials = registration(&app, "reader").await;
    let email = credentials["email"].as_str().unwrap();
    let code = credentials["code"].as_str().unwrap();
    assert_eq!(code.len(), 8);
    assert!(code.bytes().all(|b| b.is_ascii_digit()));
    let digest: String = sqlx::query_scalar("SELECT code_hash FROM email_challenges")
        .fetch_one(&db)
        .await
        .unwrap();
    assert!(digest.starts_with("$argon2id$"));
    let reset = json!({"email":email,"password":"recovery-password","code":code});
    submit(&app, "reset-password", "", reset, 400).await;
    submit(
        &app,
        "register-code",
        "",
        json!({"email":email.to_uppercase()}),
        429,
    )
    .await;
    let mut wrong = credentials.clone();
    wrong["code"] = json!(if code == "00000000" {
        "11111111"
    } else {
        "00000000"
    });
    for _ in 0..5 {
        submit(&app, "register", "", wrong.clone(), 400).await;
    }
    submit(&app, "register", "", credentials, 400).await;
    let expired = registration(&app, "expired").await;
    sqlx::query("UPDATE email_challenges SET issued_at=now()-interval '10 minutes'")
        .execute(&db)
        .await
        .unwrap();
    submit(&app, "register", "", expired, 400).await;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM users")
            .fetch_one(&db)
            .await
            .unwrap(),
        0
    );
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn issuing_and_consuming_concurrently_are_both_single_use(db: PgPool) {
    let app = router(db.clone());
    let email = address();
    let issue = || {
        app.clone()
            .oneshot(post("auth/register-code", "", json!({"email":email})))
    };
    let (a, b) = tokio::join!(issue(), issue());
    let mut statuses = [a.unwrap().status().as_u16(), b.unwrap().status().as_u16()];
    statuses.sort();
    assert_eq!(statuses, [204, 429]);
    let code = test_code(&email).unwrap();
    let register = |name: &str| {
        let credentials = json!({
            "username": name, "password": "long-password",
            "email": email.to_uppercase(), "code": code
        });
        app.clone().oneshot(post("auth/register", "", credentials))
    };
    let (a, b) = tokio::join!(register("writer_a"), register("writer_b"));
    let mut statuses = [a.unwrap().status().as_u16(), b.unwrap().status().as_u16()];
    statuses.sort();
    assert_eq!(statuses, [200, 400]);
    let saved: Vec<String> = sqlx::query_scalar("SELECT email FROM users")
        .fetch_all(&db)
        .await
        .unwrap();
    assert_eq!(saved, [email.as_str()]);
    submit(&app, "register-code", "", json!({"email":email}), 409).await;
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn password_reset_is_not_an_account_probe_and_revokes_every_session(db: PgPool) {
    let app = router(db);
    let absent = address();
    submit(&app, "reset-code", "", json!({"email":absent}), 204).await;
    assert!(test_code(&absent).is_none());
    submit(&app, "reset-code", "", json!({"email":absent}), 429).await;
    let input = registration(&app, "reader").await;
    let email = input["email"].as_str().unwrap().to_owned();
    let login = json!({"username":"reader","password":input["password"]});
    let (headers, _) = json_response(&app, post("auth/register", "", input), 200).await;
    let cookie = session_cookie(&headers);
    let (headers, _) = json_response(&app, post("auth/login", "", login.clone()), 200).await;
    let other = session_cookie(&headers);
    submit(&app, "reset-code", "", json!({"email":email}), 204).await;
    submit(&app, "reset-code", "", json!({"email":email}), 429).await;
    let reset =
        json!({"email":email,"password":"new-password-123","code":test_code(&email).unwrap()});
    submit(&app, "reset-password", "", reset.clone(), 204).await;
    submit(&app, "reset-password", "", reset, 400).await;
    submit(&app, "reset-code", "", json!({"email":email}), 429).await;
    for token in [&cookie, &other] {
        assert_eq!(session(&app, token).await, json!({"user":null}));
    }
    submit(&app, "login", "", login, 401).await;
    let new_login = json!({"username":"reader","password":"new-password-123"});
    json_response(&app, post("auth/login", "", new_login), 200).await;
}

#[sqlx::test]
#[ignore = "requires a disposable PostgreSQL database with CREATEDB"]
async fn an_administrator_without_email_must_confirm_both_session_and_password(db: PgPool) {
    let app = router(db.clone());
    let mut cookies = Vec::new();
    for name in ["admin_a", "admin_b"] {
        cli::create_account(&db, name, "current-password".into())
            .await
            .unwrap();
        let login = json!({"username":name,"password":"current-password"});
        let (headers, account) = json_response(&app, post("auth/login", "", login), 200).await;
        assert_eq!(
            account,
            json!({"username":name,"isAdmin":true,"hasEmail":false})
        );
        cookies.push(session_cookie(&headers));
    }
    let email = address();
    submit(&app, "bind-code", &cookies[0], json!({"email":email}), 204).await;
    let mut input =
        json!({"email":email,"password":"current-password","code":test_code(&email).unwrap()});
    submit(&app, "bind-email", &cookies[1], input.clone(), 400).await;
    input["password"] = json!("wrong-password");
    submit(&app, "bind-email", &cookies[0], input.clone(), 401).await;
    input["password"] = json!("current-password");
    submit(&app, "bind-email", &cookies[0], input, 204).await;
    assert_eq!(session(&app, &cookies[0]).await["user"]["hasEmail"], true);
    submit(
        &app,
        "bind-code",
        &cookies[0],
        json!({"email":address()}),
        409,
    )
    .await;
    submit(&app, "bind-code", &cookies[1], json!({"email":email}), 409).await;
}
