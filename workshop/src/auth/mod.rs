mod challenge;
mod email;
mod password;
#[cfg(test)]
mod tests;

use crate::{
    app::AppState,
    error::{ApiError, ErrorBody},
};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{
        HeaderMap, StatusCode,
        header::{CACHE_CONTROL, COOKIE, SET_COOKIE},
    },
    response::{IntoResponse, Response},
};
use cookie::{Cookie, SameSite, time::Duration};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgPool};
use utoipa::ToSchema;
use utoipa_axum::{router::OpenApiRouter, routes};
use uuid::Uuid;

const COOKIE_NAME: &str = "wallitor_session";

#[derive(Serialize, FromRow, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct User {
    #[serde(skip)]
    pub id: i64,
    pub username: String,
    pub is_admin: bool,
    pub has_email: bool,
}

#[derive(Serialize, ToSchema)]
struct Session {
    #[schema(required)]
    user: Option<User>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
struct Credentials {
    #[schema(min_length = 3, max_length = 24)]
    username: String,
    #[schema(min_length = 10, max_length = 128, write_only)]
    password: String,
}

pub fn routes() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .merge(email::routes())
        .routes(routes!(login))
        .routes(routes!(session))
        .routes(routes!(logout))
}

// Never allow a cross-origin form upload with the user's session cookie.
pub fn same_origin(headers: &HeaderMap) -> Result<(), ApiError> {
    if let Some(origin) = headers.get("origin") {
        let host = headers
            .get("host")
            .and_then(|h| h.to_str().ok())
            .ok_or(ApiError::CrossOrigin)?;
        if origin != format!("https://{host}").as_str()
            && origin != format!("http://{host}").as_str()
        {
            return Err(ApiError::CrossOrigin);
        }
    }
    if let Some(site) = headers.get("sec-fetch-site")
        && site != "same-origin"
    {
        return Err(ApiError::CrossOrigin);
    }
    Ok(())
}

fn token(headers: &HeaderMap) -> Option<Uuid> {
    headers
        .get_all(COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(Cookie::split_parse)
        .flatten()
        .find(|c| c.name() == COOKIE_NAME)
        .and_then(|c| c.value().parse().ok())
}

pub async fn current_user(db: &PgPool, headers: &HeaderMap) -> Result<Option<User>, ApiError> {
    let Some(id) = token(headers) else {
        return Ok(None);
    };
    Ok(sqlx::query_as(
        "SELECT u.id,u.username,u.is_admin,u.email IS NOT NULL AS has_email
        FROM users u JOIN sessions s ON u.id=s.user_id
        WHERE s.token_hash=sha256(uuid_send($1)) AND s.expires_at>now()",
    )
    .bind(id)
    .fetch_optional(db)
    .await?)
}

fn session_cookie(value: String, ttl: Duration) -> String {
    // HTTPS is terminated by nginx, which adds Secure. Local development uses loopback HTTP.
    Cookie::build((COOKIE_NAME, value))
        .http_only(true)
        .same_site(SameSite::Lax)
        .path("/api/v1")
        .max_age(ttl)
        .build()
        .to_string()
}

fn validate_password(password: &str) -> Result<(), ApiError> {
    if !(10..=128).contains(&password.chars().count()) {
        return Err(ApiError::InvalidCredentials);
    }
    Ok(())
}

fn validate(name: &str, password: &str) -> Result<(), ApiError> {
    if !(3..=24).contains(&name.len())
        || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
    {
        return Err(ApiError::InvalidCredentials);
    }
    validate_password(password)
}

pub(crate) async fn registration_hash(name: &str, password: String) -> Result<String, ApiError> {
    validate(name, &password)?;
    if name.eq_ignore_ascii_case("Wallitor") {
        return Err(ApiError::UsernameTaken);
    }
    password::hash(password).await
}

async fn start_session(
    mut tx: sqlx::Transaction<'_, sqlx::Postgres>,
    headers: &HeaderMap,
    user: User,
) -> Result<Response, ApiError> {
    let raw = Uuid::new_v4();
    sqlx::query("DELETE FROM sessions WHERE expires_at<=now() OR token_hash=sha256(uuid_send($1))")
        .bind(token(headers))
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO sessions (user_id,token_hash) VALUES ($1,sha256(uuid_send($2)))")
        .bind(user.id)
        .bind(raw)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    let cookie = session_cookie(raw.to_string(), Duration::days(30));
    Ok((
        [(SET_COOKIE, cookie), (CACHE_CONTROL, "no-store".into())],
        Json(user),
    )
        .into_response())
}

#[utoipa::path(post,path="/auth/login",operation_id="loginAccount",request_body=Credentials,
  responses((status=200,body=User),(status=400,body=ErrorBody),(status=401,body=ErrorBody),(status=403,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Result<Json<Credentials>, JsonRejection>,
) -> Result<Response, ApiError> {
    same_origin(&headers)?;
    let Json(input) = body.map_err(|_| ApiError::InvalidCredentials)?;
    let name = input.username.trim();
    validate(name, &input.password)?;
    let hash: Option<String> =
        sqlx::query_scalar("SELECT password_hash FROM users WHERE lower(username)=lower($1)")
            .bind(name)
            .fetch_optional(&state.db)
            .await?;
    let Some(hash) = hash else {
        password::hash(input.password).await?;
        return Err(ApiError::LoginFailed);
    };
    password::verify(input.password, hash.clone()).await?;
    // Serialize login with reset. A stale password must not mint a session after a reset.
    let mut tx = state.db.begin().await?;
    let user = sqlx::query_as(
        "SELECT id,username,is_admin,email IS NOT NULL AS has_email FROM users
        WHERE lower(username)=lower($1) AND password_hash=$2 FOR UPDATE",
    )
    .bind(name)
    .bind(hash)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError::LoginFailed)?;
    start_session(tx, &headers, user).await
}

#[utoipa::path(get,path="/auth/session",operation_id="getSession",responses((status=200,body=Session),(status=503,body=ErrorBody)))]
async fn session(State(state): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    let user = current_user(&state.db, &headers).await?;
    Ok((
        [(CACHE_CONTROL, "private, no-store")],
        Json(Session { user }),
    )
        .into_response())
}

#[utoipa::path(delete,path="/auth/session",operation_id="logoutAccount",
    responses((status=204),(status=403,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn logout(State(state): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    same_origin(&headers)?;
    if let Some(raw) = token(&headers) {
        sqlx::query("DELETE FROM sessions WHERE token_hash=sha256(uuid_send($1))")
            .bind(raw)
            .execute(&state.db)
            .await?;
    }
    Ok((
        StatusCode::NO_CONTENT,
        [(SET_COOKIE, session_cookie(String::new(), Duration::ZERO))],
    )
        .into_response())
}
