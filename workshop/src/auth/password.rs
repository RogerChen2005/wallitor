use crate::error::ApiError;
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use rand_core::OsRng;
use tokio::sync::Semaphore;

static CONCURRENCY: Semaphore = Semaphore::const_new(2);

async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, ApiError> + Send + 'static,
) -> Result<T, ApiError> {
    let guard = CONCURRENCY
        .acquire()
        .await
        .map_err(|_| ApiError::AuthUnavailable)?;
    tokio::task::spawn_blocking(move || {
        let _guard = guard;
        job()
    })
    .await
    .map_err(|_| ApiError::AuthUnavailable)?
}

pub async fn hash(password: String) -> Result<String, ApiError> {
    blocking(move || {
        let salt = SaltString::generate(&mut OsRng);
        Argon2::default()
            .hash_password(password.as_bytes(), &salt)
            .map(|h| h.to_string())
            .map_err(|_| ApiError::AuthUnavailable)
    })
    .await
}

pub async fn verify(password: String, encoded: String) -> Result<(), ApiError> {
    blocking(move || {
        let hash = PasswordHash::new(&encoded).map_err(|_| ApiError::AuthUnavailable)?;
        Argon2::default()
            .verify_password(password.as_bytes(), &hash)
            .map_err(|_| ApiError::LoginFailed)
    })
    .await
}
