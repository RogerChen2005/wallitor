use crate::{auth, error::ApiError};
use sqlx::PgPool;
use std::{
    error::Error,
    io::{self, IsTerminal, Read},
};

pub async fn create(db: &PgPool, name: &str) -> Result<(), Box<dyn Error>> {
    let stdin = io::stdin();
    if stdin.is_terminal() {
        return Err("Pipe a password on stdin to avoid displaying it on the terminal".into());
    }
    let mut input = String::new();
    stdin.lock().take(515).read_to_string(&mut input)?;
    let password = input
        .strip_suffix("\r\n")
        .or_else(|| input.strip_suffix('\n'))
        .unwrap_or(&input);
    if password.contains(['\r', '\n']) {
        return Err("Expected a single password line".into());
    }
    create_account(db, name, password.to_owned()).await?;
    println!("Administrator created");
    Ok(())
}

pub(crate) async fn create_account(
    db: &PgPool,
    name: &str,
    password: String,
) -> Result<(), Box<dyn Error>> {
    let hash = auth::registration_hash(name, password)
        .await
        .map_err(|e| match e {
            ApiError::InvalidCredentials => "Invalid username or password length",
            ApiError::UsernameTaken => "Username reserved",
            _ => "Password hashing failed",
        })?;
    let inserted = sqlx::query(
        "INSERT INTO users(username,password_hash,is_admin)
         VALUES($1,$2,true) ON CONFLICT DO NOTHING",
    )
    .bind(name)
    .bind(hash)
    .execute(db)
    .await?;
    if inserted.rows_affected() == 0 {
        return Err("Username already exists, no changes made".into());
    }
    Ok(())
}

pub async fn set_role(db: &PgPool, name: &str, enabled: bool) -> Result<(), Box<dyn Error>> {
    let result = sqlx::query("UPDATE users SET is_admin=$2 WHERE lower(username)=lower($1)")
        .bind(name)
        .bind(enabled)
        .execute(db)
        .await?;
    if result.rows_affected() == 0 {
        return Err("Unknown workshop account".into());
    }
    println!(
        "Administrator access {}",
        if enabled { "granted" } else { "revoked" }
    );
    Ok(())
}
