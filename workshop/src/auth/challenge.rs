//! A claim is a verified challenge. Consume it in the same transaction as the account change.
use super::password;
use crate::{error::ApiError, mail};
use sqlx::{PgConnection, PgPool};

#[derive(Clone, Copy)]
pub(super) enum Purpose {
    Register,
    Reset,
    Bind(i64),
}

impl Purpose {
    fn key(self) -> &'static str {
        match self {
            Self::Register => "register",
            Self::Reset => "reset",
            Self::Bind(_) => "bind",
        }
    }
}

pub(super) async fn issue(db: &PgPool, email: &str, purpose: Purpose) -> Result<(), ApiError> {
    mail::ready(db).await?;
    // Reject repeated requests before allocating Argon2 work. The conditional upsert
    // below still enforces the cooldown for requests racing through this check.
    let (owner, cooling_down): (Option<i64>, bool) = sqlx::query_as(
        "SELECT (SELECT id FROM users WHERE email=$1),
                EXISTS (SELECT FROM email_challenges
                  WHERE address_hash=sha256(convert_to($1,'UTF8')) AND purpose=$2
                    AND issued_at>now()-interval '60 seconds')",
    )
    .bind(email)
    .bind(purpose.key())
    .fetch_one(db)
    .await?;
    let user_id = match purpose {
        Purpose::Reset => owner,
        _ if owner.is_some() => return Err(ApiError::EmailTaken),
        Purpose::Register => None,
        Purpose::Bind(id) => Some(id),
    };
    if cooling_down {
        return Err(ApiError::CodeCooldown);
    }
    let code = format!("{:08}", rand::random_range(0..100_000_000_u32));
    let hash = password::hash(code.clone()).await?;
    sqlx::query("DELETE FROM email_challenges WHERE issued_at<=now()-interval '10 minutes'")
        .execute(db)
        .await?;
    // A single conditional upsert also serializes concurrent requests for one recipient.
    let changes = sqlx::query(
        "INSERT INTO email_challenges (address_hash,purpose,user_id,code_hash)
         VALUES (sha256(convert_to($1,'UTF8')),$2,$3,$4)
         ON CONFLICT(address_hash,purpose) DO UPDATE SET
           code_hash=excluded.code_hash,user_id=excluded.user_id,issued_at=now(),attempts=0
         WHERE email_challenges.issued_at<=now()-interval '60 seconds'",
    )
    .bind(email)
    .bind(purpose.key())
    .bind(user_id)
    .bind(&hash)
    .execute(db)
    .await?;
    if changes.rows_affected() == 0 {
        return Err(ApiError::CodeCooldown);
    }
    // Unknown reset addresses receive the same response and cooldown but no email.
    if matches!(purpose, Purpose::Reset) {
        if owner.is_some() {
            // Never expose the recipient's registration through SMTP timing or relay errors.
            #[cfg(not(test))]
            {
                let db = db.clone();
                let email = email.to_owned();
                tokio::spawn(async move {
                    if mail::send_code(&db, &email, &code, purpose.key())
                        .await
                        .is_err()
                    {
                        tracing::warn!("Could not deliver password reset email");
                    }
                });
            }
            #[cfg(test)]
            mail::send_code(db, email, &code, purpose.key()).await?;
        }
        return Ok(());
    }
    if let Err(error) = mail::send_code(db, email, &code, purpose.key()).await {
        // Do not let a delayed delivery error remove a more recent code.
        sqlx::query(
            "DELETE FROM email_challenges WHERE address_hash=sha256(convert_to($1,'UTF8'))
               AND purpose=$2 AND code_hash=$3",
        )
        .bind(email)
        .bind(purpose.key())
        .bind(hash)
        .execute(db)
        .await?;
        return Err(error);
    }
    Ok(())
}

pub(super) struct Claim {
    email: String,
    purpose: Purpose,
    digest: String,
}

pub(super) async fn verify(
    db: &PgPool,
    email: &str,
    purpose: Purpose,
    code: String,
) -> Result<Claim, ApiError> {
    if code.len() != 8 || !code.bytes().all(|b| b.is_ascii_digit()) {
        return Err(ApiError::InvalidCode);
    }
    // Reserve an attempt atomically, then run Argon2 without holding a connection.
    let row: Option<(String, Option<i64>)> = sqlx::query_as(
        "UPDATE email_challenges SET attempts=attempts+1
         WHERE address_hash=sha256(convert_to($1,'UTF8')) AND purpose=$2
           AND issued_at>now()-interval '10 minutes' AND attempts<5 AND code_hash IS NOT NULL
           AND ($3::bigint IS NULL OR user_id=$3)
         RETURNING code_hash,user_id",
    )
    .bind(email)
    .bind(purpose.key())
    .bind(match purpose {
        Purpose::Bind(id) => Some(id),
        _ => None,
    })
    .fetch_optional(db)
    .await?;
    let (digest, owner) = row.ok_or(ApiError::InvalidCode)?;
    password::verify(code, digest.clone())
        .await
        .map_err(|err| match err {
            ApiError::LoginFailed => ApiError::InvalidCode,
            other => other,
        })?;
    if matches!(purpose, Purpose::Reset) && owner.is_none() {
        return Err(ApiError::InvalidCode);
    }
    Ok(Claim {
        email: email.to_owned(),
        purpose,
        digest,
    })
}

impl Claim {
    pub(super) async fn consume(self, tx: &mut PgConnection) -> Result<Option<i64>, ApiError> {
        // Concurrent verifications may both match a hash, but only one transaction can consume it.
        sqlx::query_scalar(
            "UPDATE email_challenges SET code_hash=NULL
             WHERE address_hash=sha256(convert_to($1,'UTF8')) AND purpose=$2
               AND code_hash=$3 AND issued_at>now()-interval '10 minutes'
             RETURNING user_id",
        )
        .bind(self.email)
        .bind(self.purpose.key())
        .bind(self.digest)
        .fetch_optional(tx)
        .await?
        .ok_or(ApiError::InvalidCode)
    }
}
