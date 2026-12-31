use super::{
    User,
    challenge::{self, Purpose},
    current_user, password, registration_hash, same_origin, start_session, validate,
    validate_password,
};
use crate::{
    app::AppState,
    error::{ApiError, ErrorBody},
    mail::email_address,
};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode},
    response::Response,
};
use serde::Deserialize;
use sqlx::PgPool;
use utoipa::ToSchema;
use utoipa_axum::{router::OpenApiRouter, routes};

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
struct EmailRequest {
    #[schema(max_length = 254)]
    email: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
struct Registration {
    #[schema(min_length = 3, max_length = 24)]
    username: String,
    #[schema(min_length = 10, max_length = 128, write_only)]
    password: String,
    #[schema(max_length = 254)]
    email: String,
    #[schema(pattern = "^[0-9]{8}$", write_only)]
    code: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
struct Verification {
    #[schema(max_length = 254)]
    email: String,
    #[schema(min_length = 10, max_length = 128, write_only)]
    password: String,
    #[schema(pattern = "^[0-9]{8}$", write_only)]
    code: String,
}

pub(super) fn routes() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(register_code))
        .routes(routes!(register))
        .routes(routes!(reset_code))
        .routes(routes!(reset_password))
        .routes(routes!(bind_code))
        .routes(routes!(bind_email))
}

async fn send(
    db: &PgPool,
    body: Result<Json<EmailRequest>, JsonRejection>,
    purpose: Purpose,
) -> Result<StatusCode, ApiError> {
    let Json(input) = body.map_err(|_| ApiError::InvalidEmail)?;
    let email = email_address(&input.email)?;
    challenge::issue(db, &email, purpose).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(post,path="/auth/register-code",operation_id="requestRegistrationCode",request_body=EmailRequest,
    responses((status=204),(status=400,body=ErrorBody),(status=403,body=ErrorBody),(status=409,body=ErrorBody),
              (status=429,body=ErrorBody),(status=502,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn register_code(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Result<Json<EmailRequest>, JsonRejection>,
) -> Result<StatusCode, ApiError> {
    same_origin(&headers)?;
    send(&state.db, body, Purpose::Register).await
}

fn account_error(err: sqlx::Error) -> ApiError {
    if let sqlx::Error::Database(ref detail) = err
        && detail.is_unique_violation()
    {
        if detail.constraint() == Some("users_email") {
            return ApiError::EmailTaken;
        }
        return ApiError::UsernameTaken;
    }
    err.into()
}

#[utoipa::path(post,path="/auth/register",operation_id="registerAccount",request_body=Registration,
    responses((status=200,body=User),(status=400,body=ErrorBody),(status=403,body=ErrorBody),
              (status=409,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn register(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Result<Json<Registration>, JsonRejection>,
) -> Result<Response, ApiError> {
    same_origin(&headers)?;
    let Json(input) = body.map_err(|_| ApiError::InvalidCredentials)?;
    let name = input.username.trim();
    validate(name, &input.password)?;
    let email = email_address(&input.email)?;
    let claim = challenge::verify(&state.db, &email, Purpose::Register, input.code).await?;
    let hash = registration_hash(name, input.password).await?;

    let mut tx = state.db.begin().await?;
    claim.consume(&mut tx).await?;
    let user = sqlx::query_as(
        "INSERT INTO users(username,password_hash,email) VALUES($1,$2,$3)
         RETURNING id,username,is_admin,email IS NOT NULL AS has_email",
    )
    .bind(name)
    .bind(hash)
    .bind(email)
    .fetch_one(&mut *tx)
    .await
    .map_err(account_error)?;
    start_session(tx, &headers, user).await
}

/// A well-formed request is accepted whether or not the address is registered.
#[utoipa::path(post,path="/auth/reset-code",operation_id="requestResetCode",request_body=EmailRequest,
    responses((status=204),(status=400,body=ErrorBody),(status=403,body=ErrorBody),
              (status=429,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn reset_code(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Result<Json<EmailRequest>, JsonRejection>,
) -> Result<StatusCode, ApiError> {
    same_origin(&headers)?;
    send(&state.db, body, Purpose::Reset).await
}

/// Replace the password and revoke all sessions. Sign in again with the new password.
#[utoipa::path(post,path="/auth/reset-password",operation_id="resetPassword",request_body=Verification,
    responses((status=204),(status=400,body=ErrorBody),(status=403,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn reset_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Result<Json<Verification>, JsonRejection>,
) -> Result<StatusCode, ApiError> {
    same_origin(&headers)?;
    let Json(input) = body.map_err(|_| ApiError::InvalidCredentials)?;
    validate_password(&input.password)?;
    let email = email_address(&input.email)?;
    let claim = challenge::verify(&state.db, &email, Purpose::Reset, input.code).await?;
    let hash = password::hash(input.password).await?;

    let mut tx = state.db.begin().await?;
    let id = claim.consume(&mut tx).await?.ok_or(ApiError::InvalidCode)?;
    let updated = sqlx::query("UPDATE users SET password_hash=$1 WHERE id=$2 AND email=$3")
        .bind(hash)
        .bind(id)
        .bind(email)
        .execute(&mut *tx)
        .await?;
    if updated.rows_affected() != 1 {
        return Err(ApiError::InvalidCode);
    }
    sqlx::query("DELETE FROM sessions WHERE user_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn unbound_account(db: &PgPool, headers: &HeaderMap) -> Result<User, ApiError> {
    same_origin(headers)?;
    let user = current_user(db, headers)
        .await?
        .ok_or(ApiError::Unauthorized)?;
    if user.has_email {
        return Err(ApiError::EmailTaken);
    }
    Ok(user)
}

#[utoipa::path(post,path="/auth/bind-code",operation_id="requestBindingCode",request_body=EmailRequest,
    responses((status=204),(status=400,body=ErrorBody),(status=401,body=ErrorBody),(status=403,body=ErrorBody),
              (status=409,body=ErrorBody),(status=429,body=ErrorBody),(status=502,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn bind_code(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Result<Json<EmailRequest>, JsonRejection>,
) -> Result<StatusCode, ApiError> {
    let user = unbound_account(&state.db, &headers).await?;
    send(&state.db, body, Purpose::Bind(user.id)).await
}

/// Set the first email address for an existing account. Requires the current password.
#[utoipa::path(post,path="/auth/bind-email",operation_id="bindEmail",request_body=Verification,
    responses((status=204),(status=400,body=ErrorBody),(status=401,body=ErrorBody),(status=403,body=ErrorBody),
              (status=409,body=ErrorBody),(status=503,body=ErrorBody)))]
async fn bind_email(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Result<Json<Verification>, JsonRejection>,
) -> Result<StatusCode, ApiError> {
    let user = unbound_account(&state.db, &headers).await?;
    let Json(input) = body.map_err(|_| ApiError::InvalidCredentials)?;
    validate_password(&input.password)?;
    let email = email_address(&input.email)?;
    let claim = challenge::verify(&state.db, &email, Purpose::Bind(user.id), input.code).await?;
    let hash: String = sqlx::query_scalar("SELECT password_hash FROM users WHERE id=$1")
        .bind(user.id)
        .fetch_one(&state.db)
        .await?;
    password::verify(input.password, hash.clone()).await?;

    let mut tx = state.db.begin().await?;
    claim.consume(&mut tx).await?;
    let updated =
        sqlx::query("UPDATE users SET email=$1 WHERE id=$2 AND password_hash=$3 AND email IS NULL")
            .bind(email)
            .bind(user.id)
            .bind(hash)
            .execute(&mut *tx)
            .await
            .map_err(account_error)?;
    if updated.rows_affected() != 1 {
        return Err(ApiError::EmailTaken);
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
