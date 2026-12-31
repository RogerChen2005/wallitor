use super::SmtpConfig;
use crate::error::ApiError;
use ring::{
    aead::{AES_256_GCM, Aad, LessSafeKey, Nonce, UnboundKey},
    rand::{SecureRandom, SystemRandom},
};

fn key() -> Result<LessSafeKey, ApiError> {
    let path = std::env::var_os("WALLITOR_SMTP_KEY_FILE").ok_or(ApiError::MailUnavailable)?;
    let bytes = std::fs::read(path).map_err(|_| ApiError::MailUnavailable)?;
    make_key(&bytes)
}
fn make_key(bytes: &[u8]) -> Result<LessSafeKey, ApiError> {
    UnboundKey::new(&AES_256_GCM, bytes)
        .map(LessSafeKey::new)
        .map_err(|_| ApiError::MailUnavailable)
}

// Changing any of these settings requires a new credential. A saved password
// must never be forwarded to a different relay, even after editing the row.
pub(super) fn binding(c: &SmtpConfig) -> String {
    format!(
        "{}\0{}\0{}\0{}",
        c.host,
        c.port,
        c.mode.as_str(),
        c.username
    )
}

pub(super) fn seal(c: &SmtpConfig, password: String) -> Result<Vec<u8>, ApiError> {
    encrypt(&key()?, &binding(c), password.into_bytes())
}

fn encrypt(key: &LessSafeKey, binding: &str, mut bytes: Vec<u8>) -> Result<Vec<u8>, ApiError> {
    let mut nonce = [0u8; 12];
    SystemRandom::new()
        .fill(&mut nonce)
        .map_err(|_| ApiError::MailUnavailable)?;
    key.seal_in_place_append_tag(
        Nonce::assume_unique_for_key(nonce),
        Aad::from(binding.as_bytes()),
        &mut bytes,
    )
    .map_err(|_| ApiError::MailUnavailable)?;
    let mut sealed = nonce.to_vec();
    sealed.extend_from_slice(&bytes);
    Ok(sealed)
}

pub(super) fn open(c: &SmtpConfig, bytes: Vec<u8>) -> Result<String, ApiError> {
    decrypt(&key()?, &binding(c), bytes)
}
fn decrypt(key: &LessSafeKey, binding: &str, mut bytes: Vec<u8>) -> Result<String, ApiError> {
    let (prefix, data) = bytes
        .split_at_mut_checked(12)
        .ok_or(ApiError::MailUnavailable)?;
    let nonce = Nonce::try_assume_unique_for_key(prefix).map_err(|_| ApiError::MailUnavailable)?;
    let clear = key
        .open_in_place(nonce, Aad::from(binding.as_bytes()), data)
        .map_err(|_| ApiError::MailUnavailable)?;
    String::from_utf8(clear.to_vec()).map_err(|_| ApiError::MailUnavailable)
}

#[test]
fn saved_credentials_round_trip_only_for_the_configured_relay() {
    let key = make_key(&[8u8; 32]).unwrap();
    let value = encrypt(&key, "relay", b"example".to_vec()).unwrap();
    assert_eq!(decrypt(&key, "relay", value.clone()).unwrap(), "example");
    assert!(decrypt(&key, "other", value).is_err());
}
