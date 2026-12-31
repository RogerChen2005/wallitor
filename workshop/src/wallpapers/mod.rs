mod dto;
mod handler;
mod publication;
mod repository;
mod service;
#[cfg(test)]
mod tests;
mod upload;

use crate::app::AppState;
pub use dto::Language;
pub use publication::seed_downloads;
use utoipa_axum::{router::OpenApiRouter, routes};

// Uploads, version-pinned metadata and downloads share the same stable version syntax.
fn parse_release(input: &str) -> Option<semver::Version> {
    if input.len() > 32 {
        return None;
    }
    let version = semver::Version::parse(input).ok()?;
    (version.pre.is_empty() && version.build.is_empty()).then_some(version)
}

pub fn routes() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(handler::home))
        .routes(routes!(handler::tags))
        .routes(routes!(handler::list))
        .routes(routes!(handler::my_wallpapers))
        .routes(routes!(handler::detail))
        .routes(routes!(publication::history))
        .routes(routes!(publication::download))
        .merge(
            OpenApiRouter::new()
                .routes(routes!(publication::create))
                .routes(routes!(publication::update))
                .layer(axum::extract::DefaultBodyLimit::max(21 * 1024 * 1024)),
        )
}
