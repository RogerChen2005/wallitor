//! Read-only, bounded media responses for the player and the library preview.
//! The URI carries an encoded library ID, never a path selected by a webview.
use crate::handler::{apply::player_suffix, wallpaper::video_path};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};
use tauri::{
    http::{header::*, Method, Request, Response, StatusCode},
    UriSchemeContext, UriSchemeResponder, Wry,
};

// Tauri's protocol response is buffered. WebView2 follows a partial response
// with another Range request, including when it seeks to an MP4's final atom.
const CHUNK: u64 = 2 * 1024 * 1024;

pub fn serve(ctx: UriSchemeContext<'_, Wry>, req: Request<Vec<u8>>, responder: UriSchemeResponder) {
    let label = ctx.webview_label();
    if label != "main" && player_suffix(label).is_none() {
        responder.respond(empty(StatusCode::FORBIDDEN));
        return;
    }
    tauri::async_runtime::spawn_blocking(move || {
        responder.respond(response(&req).unwrap_or_else(empty));
    });
}

fn empty(status: StatusCode) -> Response<Vec<u8>> {
    Response::builder().status(status).body(Vec::new()).unwrap()
}

fn library_id(path: &str) -> Option<String> {
    let key = path.strip_prefix('/')?;
    if key.is_empty()
        || key.len() > 2048
        || key.len() % 2 != 0
        || !key.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return None;
    }
    let bytes = (0..key.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&key[i..i + 2], 16).ok())
        .collect::<Option<Vec<_>>>()?;
    let id = String::from_utf8(bytes).ok()?;
    // The library resolver validates names again and checks reparse points,
    // the stored media type, and the actual entry's extension.
    (!id.contains(['/', '\\', ':', '\0']) && !id.ends_with([' ', '.'])).then_some(id)
}

fn response(req: &Request<Vec<u8>>) -> Result<Response<Vec<u8>>, StatusCode> {
    let origin = if tauri::is_dev() {
        "http://localhost:5173"
    } else {
        "http://tauri.localhost"
    };
    if req.headers().get(ORIGIN).is_some_and(|o| o != origin) {
        return Err(StatusCode::FORBIDDEN);
    }
    if req.method() == Method::OPTIONS {
        return Ok(Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header(ACCESS_CONTROL_ALLOW_ORIGIN, origin)
            .header(ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD")
            .header(ACCESS_CONTROL_ALLOW_HEADERS, "Range")
            .body(Vec::new())
            .unwrap());
    }
    if !matches!(*req.method(), Method::GET | Method::HEAD) {
        return Err(StatusCode::METHOD_NOT_ALLOWED);
    }
    let id = library_id(req.uri().path()).ok_or(StatusCode::BAD_REQUEST)?;
    let path = video_path(&id).map_err(|_| StatusCode::NOT_FOUND)?;
    let mut result = read_part(req, &path)?;
    result.headers_mut().insert(
        ACCESS_CONTROL_ALLOW_ORIGIN,
        HeaderValue::from_static(origin),
    );
    Ok(result)
}

// Return inclusive byte positions. Single ranges are the only form used by
// WebView2. Reject ambiguous, empty or malformed ranges rather than guessing.
fn byte_range(value: &str, size: u64) -> Option<(u64, u64)> {
    let last = size.checked_sub(1)?;
    let (start, end) = value.strip_prefix("bytes=")?.split_once('-')?;
    let number = |digits: &str| {
        if !digits.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        digits.parse::<u64>().ok()
    };
    if start.is_empty() {
        let suffix = number(end)?.min(CHUNK);
        return (suffix > 0).then_some((size.saturating_sub(suffix), last));
    }
    let start = number(start)?;
    let end = if end.is_empty() {
        last
    } else {
        number(end)?.min(last)
    };
    (start <= end).then_some((start, end.min(start.saturating_add(CHUNK - 1))))
}

fn read_part(req: &Request<Vec<u8>>, path: &Path) -> Result<Response<Vec<u8>>, StatusCode> {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    let content_type = match ext.to_ascii_lowercase().as_str() {
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "ts" => "video/mp2t",
        "flv" => "video/x-flv",
        _ => return Err(StatusCode::NOT_FOUND),
    };
    let mut file = File::open(path).map_err(|_| StatusCode::NOT_FOUND)?;
    let size = file.metadata().map_err(|_| StatusCode::NOT_FOUND)?.len();
    let builder = Response::builder()
        .header(CONTENT_TYPE, content_type)
        .header("X-Content-Type-Options", "nosniff")
        .header(CACHE_CONTROL, "no-store")
        .header(ACCEPT_RANGES, "bytes")
        .header(
            ACCESS_CONTROL_EXPOSE_HEADERS,
            "Content-Range, Accept-Ranges",
        );
    if req.method() == Method::HEAD {
        return Ok(builder
            .header(CONTENT_LENGTH, size)
            .body(Vec::new())
            .unwrap());
    }

    let mut ranges = req.headers().get_all(RANGE).iter();
    let requested = ranges.next();
    let (builder, start, length) = if requested.is_none() && size <= CHUNK {
        (builder, 0, size)
    } else {
        let range = requested
            .map_or(Some("bytes=0-"), |h| h.to_str().ok())
            .filter(|_| ranges.next().is_none())
            .and_then(|s| byte_range(s, size));
        let Some((start, end)) = range else {
            return Ok(builder
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(CONTENT_RANGE, format!("bytes */{size}"))
                .body(Vec::new())
                .unwrap());
        };
        let builder = builder
            .status(StatusCode::PARTIAL_CONTENT)
            .header(CONTENT_RANGE, format!("bytes {start}-{end}/{size}"));
        (builder, start, end - start + 1)
    };
    let mut bytes = vec![0; length as usize];
    file.seek(SeekFrom::Start(start))
        .and_then(|_| file.read_exact(&mut bytes))
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(builder.header(CONTENT_LENGTH, length).body(bytes).unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_decodes_library_ids() {
        assert_eq!(library_id("/313233").as_deref(), Some("123"));
        assert_eq!(library_id("/e698a5").as_deref(), Some("春"));
        for path in [
            "/", "/a", "/ff", "/../A", "/%2e", "/2e2e", "/2f", "/5c", "/3a", "/00", "/ab/cd",
            "/c39020",
        ] {
            assert!(library_id(path).is_none(), "{path}");
        }
    }

    #[test]
    fn denies_foreign_or_opaque_origins_and_writes() {
        for origin in ["null", "https://example.com"] {
            let req = Request::get("/31")
                .header(ORIGIN, origin)
                .body(vec![])
                .unwrap();
            assert_eq!(response(&req).unwrap_err(), StatusCode::FORBIDDEN);
        }
        let req = Request::post("/31").body(vec![]).unwrap();
        assert_eq!(response(&req).unwrap_err(), StatusCode::METHOD_NOT_ALLOWED);
    }

    #[test]
    fn bounds_range_reads_and_rejects_invalid_requests() {
        assert_eq!(byte_range("bytes=4-", u64::MAX), Some((4, CHUNK + 3)));
        assert_eq!(byte_range("bytes=8-23", 10), Some((8, 9)));
        assert_eq!(byte_range("bytes=-2", 10), Some((8, 9)));
        assert_eq!(byte_range("bytes=-22", 10), Some((0, 9)));
        assert_eq!(byte_range("bytes=0-", 0), None);
        for r in [
            "bytes=-0",
            "bytes=+1-2",
            "bytes=0-1,4-5",
            "bytes=3-2",
            "bytes=10-",
            "bytes=3--4",
            "bytes=0-18446744073709551616",
            "bytes=-",
            "rows=1-2",
        ] {
            assert_eq!(byte_range(r, 10), None, "{r}");
        }
    }

    #[test]
    fn serves_video_bytes_with_seek_and_head_support() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("video.WEBM");
        std::fs::write(&path, b"0123456789").unwrap();
        let req = Request::get("/31")
            .header(RANGE, "bytes=3-6")
            .body(vec![])
            .unwrap();
        let result = read_part(&req, &path).unwrap();
        assert_eq!(result.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(result.headers()[CONTENT_RANGE], "bytes 3-6/10");
        assert_eq!(result.headers()[CONTENT_LENGTH], "4");
        assert_eq!(result.headers()[CONTENT_TYPE], "video/webm");
        assert_eq!(result.body(), b"3456");
        let req = Request::head("/31").body(vec![]).unwrap();
        let result = read_part(&req, &path).unwrap();
        assert_eq!(result.headers()[CONTENT_LENGTH], "10");
        assert!(result.body().is_empty());
        let req = Request::get("/31")
            .header(RANGE, "bytes=10-")
            .body(vec![])
            .unwrap();
        let result = read_part(&req, &path).unwrap();
        assert_eq!(result.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        assert_eq!(result.headers()[CONTENT_RANGE], "bytes */10");
        let req = Request::get("/31").body(vec![]).unwrap();
        assert_eq!(read_part(&req, &path).unwrap().body(), b"0123456789");
        File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_len(CHUNK * 2)
            .unwrap();
        assert_eq!(read_part(&req, &path).unwrap().body().len(), CHUNK as usize);
        assert_eq!(
            read_part(&req, &dir.path().join("test.html")).unwrap_err(),
            StatusCode::NOT_FOUND
        );
    }
}
