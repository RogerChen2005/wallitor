use super::{SmtpConfig, SmtpMode, secret, smtp_query};
use crate::error::ApiError;
use lettre::{
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::Mailbox,
    transport::smtp::{
        authentication::Credentials,
        client::{Tls, TlsParameters},
    },
};
use sqlx::PgPool;
use std::{net::IpAddr, time::Duration};
use tokio::time::timeout;

pub(super) fn valid_host(host: &str) -> bool {
    #[cfg(debug_assertions)]
    if local_test(host) {
        return true;
    }
    host.contains('.')
        && host.parse::<IpAddr>().is_err()
        && host.split('.').all(|label| {
            (1..=63).contains(&label.len())
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}

// Only debug binaries can opt in to an isolated local TLS relay for browser tests.
#[cfg(debug_assertions)]
fn local_test(host: &str) -> bool {
    host == "localhost" && std::env::var_os("WALLITOR_SMTP_TEST_CA").is_some()
}

fn allowed(address: IpAddr) -> bool {
    match address.to_canonical() {
        IpAddr::V4(a) => {
            !a.is_private()
                && !a.is_loopback()
                && !a.is_link_local()
                && !a.is_broadcast()
                && !a.is_documentation()
                && !a.is_multicast()
                && !matches!(
                    a.octets(),
                    [0 | 240..=255, ..] | [100, 64..=127, ..] | [198, 18..=19, ..]
                )
        }
        IpAddr::V6(a) => (a.segments()[0] & 0xe000) == 0x2000,
    }
}

pub(super) async fn deliver(
    db: &PgPool,
    to: &str,
    notification: super::Notification<'_>,
) -> Result<(), ApiError> {
    let mut tx = db.begin().await?;
    let cfg: SmtpConfig = sqlx::query_as(smtp_query!(" FOR SHARE"))
        .fetch_one(&mut *tx)
        .await?;
    if !cfg.enabled || !valid_host(&cfg.host) {
        return Err(ApiError::MailUnavailable);
    }
    let value: Option<Vec<u8>> =
        sqlx::query_scalar("SELECT sealed_secret FROM smtp_settings WHERE id")
            .fetch_one(&mut *tx)
            .await?;
    tx.commit().await?;
    let password = secret::open(&cfg, value.ok_or(ApiError::MailUnavailable)?)?;
    let mail = Message::builder()
        .from(Mailbox::new(
            Some(cfg.from_name.clone()),
            cfg.from_email.parse().map_err(|_| ApiError::InvalidSmtp)?,
        ))
        .to(Mailbox::new(
            None,
            to.parse().map_err(|_| ApiError::InvalidEmail)?,
        ))
        .subject(notification.subject)
        .multipart(notification.body())
        .map_err(|_| ApiError::InvalidSmtp)?;
    timeout(Duration::from_secs(18), send(cfg, password, mail))
        .await
        .map_err(|_| ApiError::SmtpDelivery)?
}

async fn send(cfg: SmtpConfig, password: String, mail: Message) -> Result<(), ApiError> {
    let port = cfg.port as u16;
    let params = TlsParameters::builder(cfg.host.clone());
    #[cfg(debug_assertions)]
    let params = if local_test(&cfg.host) {
        let root =
            std::fs::read(std::env::var_os("WALLITOR_SMTP_TEST_CA").ok_or(ApiError::InvalidSmtp)?)
                .map_err(|_| ApiError::InvalidSmtp)?;
        params.add_root_certificate(
            lettre::transport::smtp::client::Certificate::from_pem(&root)
                .map_err(|_| ApiError::InvalidSmtp)?,
        )
    } else {
        params
    };
    let tls = params.build().map_err(|_| ApiError::InvalidSmtp)?;
    let mode = match cfg.mode {
        SmtpMode::Tls => Tls::Wrapper(tls),
        SmtpMode::Starttls => Tls::Required(tls),
    };
    // Pin the validated address, but keep the original DNS name for TLS verification.
    let mut candidates = tokio::net::lookup_host((cfg.host.as_str(), port))
        .await
        .map_err(|_| ApiError::SmtpDelivery)?;
    let ip = candidates
        .find(|s| {
            #[cfg(debug_assertions)]
            if local_test(&cfg.host) {
                return s.ip() == std::net::Ipv4Addr::LOCALHOST;
            }
            allowed(s.ip())
        })
        .ok_or(ApiError::InvalidSmtp)?
        .ip();
    let relay = AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(ip.to_string())
        .port(port)
        .tls(mode)
        .timeout(Some(Duration::from_secs(12)))
        .credentials(Credentials::new(cfg.username, password))
        .build();
    relay.send(mail).await.map_err(|_| ApiError::SmtpDelivery)?;
    Ok(())
}

#[test]
fn limits_delivery_to_relay_hosts() {
    assert!(valid_host("smtp.example.org"));
    for name in [
        "127.0.0.1",
        "internal",
        "smtp.example.org:465",
        "https://host.example.org",
        "a..org",
    ] {
        assert!(!valid_host(name))
    }
    for value in [
        "127.0.0.1",
        "::1",
        "::ffff:127.0.0.1",
        "169.254.169.254",
        "10.3.4.5",
        "192.168.0.3",
        "fc00::1",
    ] {
        assert!(!allowed(value.parse().unwrap()));
    }
}
