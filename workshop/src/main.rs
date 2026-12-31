mod admin;
mod app;
mod archive;
mod auth;
mod error;
mod mail;
mod reviews;
#[cfg(test)]
mod tests;
mod wallpapers;

use std::{env, error::Error, net::Ipv4Addr, time::Duration};

use clap::{Parser, Subcommand};
use sqlx::postgres::PgPoolOptions;
use tokio::net::TcpListener;

#[derive(Parser)]
#[command(version, about = "Wallitor workshop development server")]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Apply pending database migrations to DATABASE_URL.
    Migrate,
    /// Add the seven built-in examples to an already migrated development database.
    Seed,
    /// Print the HTTP contract without connecting to PostgreSQL.
    Openapi,
    /// Create a new administrator with a password supplied on stdin.
    CreateAdmin { username: String },
    /// Grant administrator access to an existing workshop account.
    GrantAdmin { username: String },
    /// Remove administrator access without deleting the account.
    RevokeAdmin { username: String },
    /// Serve the workshop API on the IPv4 loopback interface.
    Serve {
        #[arg(long, default_value_t = 4107)]
        port: u16,
    },
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    let command = Cli::parse().command;
    if matches!(command, Command::Openapi) {
        println!("{}", app::routes().into_openapi().to_pretty_json()?);
        return Ok(());
    }

    tracing_subscriber::fmt().init();
    let url = env::var("DATABASE_URL").map_err(|_| "Set DATABASE_URL for the workshop database")?;
    let pool = PgPoolOptions::new()
        .max_connections(5)
        .acquire_timeout(Duration::from_secs(5))
        .connect(&url)
        .await?;

    match command {
        Command::CreateAdmin { username } => admin::cli::create(&pool, &username).await?,
        Command::GrantAdmin { username } => admin::cli::set_role(&pool, &username, true).await?,
        Command::RevokeAdmin { username } => admin::cli::set_role(&pool, &username, false).await?,
        Command::Migrate => {
            sqlx::migrate!().run(&pool).await?;
            tracing::info!("Database schema is up to date");
        }
        Command::Seed => {
            sqlx::raw_sql(include_str!("../fixtures/examples.sql"))
                .execute(&pool)
                .await?;
            wallpapers::seed_downloads(&pool).await?;
            tracing::info!("Local examples are ready");
        }
        Command::Serve { port } => {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await?;
            tracing::info!(address = %listener.local_addr()?, "Workshop API ready");
            axum::serve(listener, app::router(pool.clone()))
                .with_graceful_shutdown(async {
                    let _ = tokio::signal::ctrl_c().await;
                })
                .await?;
        }
        Command::Openapi => unreachable!(),
    }
    pool.close().await;
    Ok(())
}
