use axum::{Json, Router, routing::get};
use sqlx::PgPool;
use utoipa::OpenApi;
use utoipa_axum::router::OpenApiRouter;

use crate::{admin, reviews, wallpapers};

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
}

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Wallitor Workshop",
        description = "Published wallpapers, accounts, reviews and moderation"
    ),
    components(schemas(wallpapers::Language))
)]
struct WorkshopApi;

// The same registration supplies both the HTTP router and the offline SDK contract.
pub fn routes() -> OpenApiRouter<AppState> {
    OpenApiRouter::with_openapi(WorkshopApi::openapi()).nest(
        "/api/v1",
        wallpapers::routes()
            .merge(reviews::routes())
            .merge(admin::routes())
            .merge(crate::mail::routes())
            .merge(crate::auth::routes()),
    )
}

pub fn router(db: PgPool) -> Router {
    let (router, spec) = routes().split_for_parts();
    let covers = std::env::var_os("WALLITOR_COVERS_DIR").unwrap_or_else(|| {
        concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../wallitor-gui/src/assets/examples"
        )
        .into()
    });
    router
        .route(
            "/covers/community.svg",
            get(|| async {
                (
                    [(axum::http::header::CONTENT_TYPE, "image/svg+xml")],
                    include_str!("../fixtures/community.svg"),
                )
            }),
        )
        .nest_service("/covers", tower_http::services::ServeDir::new(covers))
        .route(
            "/api/v1/openapi.json",
            get(move || async move { Json(spec) }),
        )
        .with_state(AppState { db })
}
