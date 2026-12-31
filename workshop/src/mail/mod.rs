mod secret;
mod template;
mod transport;
use template::Notification;

use crate::{
    admin::Admin,
    app::AppState,
    error::{ApiError, ErrorBody},
};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{StatusCode, header::CACHE_CONTROL},
    response::{IntoResponse, Response},
};
use lettre::Address;
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgPool};
use utoipa::ToSchema;
use utoipa_axum::{router::OpenApiRouter, routes};

#[derive(Serialize, Deserialize, Copy, Clone, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
enum SmtpMode {
    Tls,
    Starttls,
}
impl SmtpMode {
    fn as_str(self) -> &'static str {
        match self {
            Self::Tls => "tls",
            Self::Starttls => "starttls",
        }
    }
}

#[derive(Serialize, ToSchema, FromRow)]
#[serde(rename_all = "camelCase")]
struct SmtpConfig {
    enabled: bool,
    host: String,
    port: i32,
    mode: SmtpMode,
    username: String,
    from_email: String,
    from_name: String,
    password_set: bool,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct SmtpInput {
    enabled: bool,
    host: String,
    port: i32,
    mode: SmtpMode,
    username: String,
    from_email: String,
    from_name: String,
    /// Omit to retain the existing credential for the exact same relay.
    #[schema(write_only)]
    password: Option<String>,
}
#[derive(Deserialize, ToSchema)]
struct TestRecipient {
    email: String,
}

pub fn routes() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(get, save))
        .routes(routes!(test))
}

pub fn email_address(input: &str) -> Result<String, ApiError> {
    let email = input.trim().to_ascii_lowercase();
    if email.len() > 254
        || !email.is_ascii()
        || email.chars().any(|c| c.is_whitespace() || c.is_control())
        || email.parse::<Address>().is_err()
        || !email.rsplit_once('@').is_some_and(|(_, d)| d.contains('.'))
    {
        return Err(ApiError::InvalidEmail);
    }
    Ok(email)
}
macro_rules! smtp_query { ($lock:literal) => { concat!("SELECT enabled,host,port,mode,username,from_email,from_name,sealed_secret IS NOT NULL AS password_set FROM smtp_settings WHERE id", $lock) }; }
use smtp_query;
fn private(c: SmtpConfig) -> Response {
    ([(CACHE_CONTROL, "private, no-store")], Json(c)).into_response()
}

#[utoipa::path(get,path="/admin/smtp",operation_id="getSmtp",
responses((status=200,body=SmtpConfig),(status=401,body=ErrorBody),(status=403,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn get(_: Admin, State(state): State<AppState>) -> Result<Response, ApiError> {
    Ok(private(
        sqlx::query_as(smtp_query!("")).fetch_one(&state.db).await?,
    ))
}

#[utoipa::path(put,path="/admin/smtp",operation_id="saveSmtp",request_body=SmtpInput,
responses((status=200,body=SmtpConfig),(status=400,body=ErrorBody),(status=401,body=ErrorBody),(status=403,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn save(
    _: Admin,
    State(state): State<AppState>,
    body: Result<Json<SmtpInput>, JsonRejection>,
) -> Result<Response, ApiError> {
    let Json(input) = body.map_err(|_| ApiError::InvalidSmtp)?;
    let mut cfg = SmtpConfig {
        enabled: input.enabled,
        host: input.host.trim().to_ascii_lowercase(),
        port: input.port,
        mode: input.mode,
        username: input.username.trim().to_owned(),
        from_name: input.from_name.trim().to_owned(),
        from_email: input.from_email.trim().to_ascii_lowercase(),
        password_set: false,
    };
    let password = input.password.filter(|s| !s.is_empty());
    if !matches!(cfg.port, 465 | 587 | 2525)
        || cfg.host.len() > 253
        || cfg.username.len() > 254
        || cfg.from_name.len() > 128
        || [&cfg.username, &cfg.from_name, &cfg.host]
            .iter()
            .any(|s| s.chars().any(char::is_control))
        || password
            .as_ref()
            .is_some_and(|s| s.len() > 2048 || s.contains('\0'))
        || ((!cfg.host.is_empty() || cfg.enabled) && !transport::valid_host(&cfg.host))
        || ((!cfg.from_email.is_empty() || cfg.enabled) && email_address(&cfg.from_email).is_err())
        || (cfg.enabled && cfg.username.is_empty())
    {
        return Err(ApiError::InvalidSmtp);
    }
    let mut tx = state.db.begin().await?;
    let old: SmtpConfig = sqlx::query_as(smtp_query!(" FOR UPDATE"))
        .fetch_one(&mut *tx)
        .await?;
    let previous: Option<Vec<u8>> =
        sqlx::query_scalar("SELECT sealed_secret FROM smtp_settings WHERE id")
            .fetch_one(&mut *tx)
            .await?;
    let encrypted = if let Some(value) = password {
        Some(secret::seal(&cfg, value)?)
    } else if secret::binding(&old) == secret::binding(&cfg) {
        previous
    } else {
        None
    };
    cfg.password_set = encrypted.is_some();
    if cfg.enabled && !cfg.password_set {
        return Err(ApiError::InvalidSmtp);
    }
    sqlx::query("UPDATE smtp_settings SET enabled=$1,host=$2,port=$3,mode=$4,username=$5,from_name=$6,from_email=$7,sealed_secret=$8 WHERE id")
        .bind(cfg.enabled).bind(&cfg.host).bind(cfg.port).bind(cfg.mode).bind(&cfg.username)
        .bind(&cfg.from_name).bind(&cfg.from_email).bind(encrypted).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(private(cfg))
}

#[utoipa::path(post,path="/admin/smtp/test",operation_id="testSmtp",request_body=TestRecipient,
responses((status=204),(status=400,body=ErrorBody),(status=401,body=ErrorBody),(status=403,body=ErrorBody),(status=502,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn test(
    _: Admin,
    State(state): State<AppState>,
    body: Result<Json<TestRecipient>, JsonRejection>,
) -> Result<StatusCode, ApiError> {
    let Json(to) = body.map_err(|_| ApiError::InvalidEmail)?;
    let address = email_address(&to.email)?;
    transport::deliver(&state.db, &address, Notification::smtp_test()).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(not(test))]
pub async fn ready(db: &PgPool) -> Result<(), ApiError> {
    let enabled: bool = sqlx::query_scalar(
        "SELECT enabled AND sealed_secret IS NOT NULL FROM smtp_settings WHERE id",
    )
    .fetch_one(db)
    .await?;
    if !enabled {
        return Err(ApiError::MailUnavailable);
    }
    Ok(())
}

#[cfg(not(test))]
pub async fn send_code(
    db: &PgPool,
    email: &str,
    code: &str,
    purpose: &str,
) -> Result<(), ApiError> {
    transport::deliver(db, email, Notification::verification(purpose, code)?).await
}

#[cfg(test)]
static CODES: std::sync::LazyLock<std::sync::Mutex<std::collections::HashMap<String, String>>> =
    std::sync::LazyLock::new(Default::default);
#[cfg(test)]
pub fn test_code(email: &str) -> Option<String> {
    CODES.lock().unwrap().get(email).cloned()
}
#[cfg(test)]
pub async fn send_code(
    db: &PgPool,
    email: &str,
    code: &str,
    _purpose: &str,
) -> Result<(), ApiError> {
    let _ = db;
    CODES.lock().unwrap().insert(email.into(), code.into());
    Ok(())
}
#[cfg(test)]
pub async fn ready(_: &PgPool) -> Result<(), ApiError> {
    Ok(())
}
