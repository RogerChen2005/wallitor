use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Serialize;
use utoipa::ToSchema;

#[derive(Debug)]
pub enum ApiError {
    InvalidQuery,
    InvalidId,
    InvalidReview,
    CrossOrigin,
    Unauthorized,
    InvalidCredentials,
    InvalidEmail,
    EmailTaken,
    InvalidCode,
    CodeCooldown,
    MailUnavailable,
    InvalidSmtp,
    SmtpDelivery,
    LoginFailed,
    UsernameTaken,
    AuthUnavailable,
    InvalidPublication,
    QuotaExceeded,
    UploadBusy,
    VersionConflict,
    Forbidden,
    NotFound,
    Database(sqlx::Error),
}

#[derive(Serialize, ToSchema)]
pub struct ErrorBody {
    pub code: &'static str,
}

impl From<sqlx::Error> for ApiError {
    fn from(error: sqlx::Error) -> Self {
        Self::Database(error)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, code) = match self {
            Self::InvalidQuery => (StatusCode::BAD_REQUEST, "invalid_query"),
            Self::InvalidId => (StatusCode::BAD_REQUEST, "invalid_id"),
            Self::InvalidReview => (StatusCode::BAD_REQUEST, "invalid_review"),
            Self::CrossOrigin => (StatusCode::FORBIDDEN, "cross_origin"),
            Self::Unauthorized => (StatusCode::UNAUTHORIZED, "unauthorized"),
            Self::InvalidCredentials => (StatusCode::BAD_REQUEST, "invalid_credentials"),
            Self::InvalidEmail => (StatusCode::BAD_REQUEST, "invalid_email"),
            Self::EmailTaken => (StatusCode::CONFLICT, "email_taken"),
            Self::InvalidCode => (StatusCode::BAD_REQUEST, "invalid_code"),
            Self::CodeCooldown => (StatusCode::TOO_MANY_REQUESTS, "code_cooldown"),
            Self::MailUnavailable => (StatusCode::SERVICE_UNAVAILABLE, "mail_unavailable"),
            Self::InvalidSmtp => (StatusCode::BAD_REQUEST, "invalid_smtp"),
            Self::SmtpDelivery => (StatusCode::BAD_GATEWAY, "smtp_delivery"),
            Self::LoginFailed => (StatusCode::UNAUTHORIZED, "login_failed"),
            Self::UsernameTaken => (StatusCode::CONFLICT, "username_taken"),
            Self::AuthUnavailable => (StatusCode::SERVICE_UNAVAILABLE, "auth_unavailable"),
            Self::InvalidPublication => (StatusCode::BAD_REQUEST, "invalid_publication"),
            Self::QuotaExceeded => (StatusCode::PAYLOAD_TOO_LARGE, "quota_exceeded"),
            Self::UploadBusy => (StatusCode::TOO_MANY_REQUESTS, "upload_busy"),
            Self::VersionConflict => (StatusCode::CONFLICT, "version_conflict"),
            Self::Forbidden => (StatusCode::FORBIDDEN, "forbidden"),
            Self::NotFound => (StatusCode::NOT_FOUND, "not_found"),
            Self::Database(error) => {
                tracing::error!(%error, "Workshop database request failed");
                (StatusCode::SERVICE_UNAVAILABLE, "database_unavailable")
            }
        };
        (status, Json(ErrorBody { code })).into_response()
    }
}
