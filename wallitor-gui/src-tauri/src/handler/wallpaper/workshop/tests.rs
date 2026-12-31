use super::*;
use serde_json::json;
use std::io::{Cursor, Write};
use zip::{write::SimpleFileOptions, ZipWriter};

const ID: &str = "00000000-0000-4000-8000-000000000001";

fn release(version: &str, format: &str, bytes: &[u8]) -> Release {
    serde_json::from_value(json!({
        "id": ID, "version": version, "sha256": digest(bytes), "format": format,
        "mediaType": "html", "minAppVersion": "1.4.1",
        "downloadUrl": format!("/api/v1/wallpapers/{ID}/versions/{version}/download"),
        "title": "Test", "description": "", "permissions": []
    }))
    .unwrap()
}

#[test]
fn detail_links_extract_one_id_and_never_choose_the_download_target() {
    let id = workshop_id(ID, HOST).unwrap();
    for link in [
        format!("{HOST}/workshop/?q=音乐&id={ID}"),
        format!("{HOST}/en/workshop/?lang=en&q=abc&id={ID}"),
        format!("{HOST}/workshop/?id={ID}&lang=en"),
    ] {
        assert_eq!(workshop_id(&link, HOST).unwrap(), id);
    }
    for link in [
        format!("{HOST}/workshop/?id={ID}&id={ID}"),
        format!("https://user@wallitor.cast1e.top/workshop/?id={ID}"),
        format!("{HOST}.example.org/workshop/?id={ID}"),
        format!("http://wallitor.cast1e.top/workshop/?id={ID}"),
        format!("{HOST}/other/?id={ID}"),
        format!("{HOST}/workshop/?id=unknown"),
    ] {
        assert_eq!(workshop_id(&link, HOST).unwrap_err(), INVALID);
    }
    let mut item = release("1.0.0", "html", b"test");
    item.check(id).unwrap();
    item.min_app_version = Version::new(999, 0, 0);
    assert_eq!(item.check(id).unwrap_err(), INCOMPATIBLE);
    item.download_url = "https://other.example/file.html".into();
    assert_eq!(item.check(id).unwrap_err(), INVALID);
    assert!(CLIENT.is_ok());
}

#[test]
fn tampering_or_undeclared_permissions_abort_before_import() {
    let tmp = tempfile::tempdir().unwrap();
    let html = br#"<script id="wallitor-api" type="application/json">{"apiVersion":1,"uses":["audio.spectrum"]}</script>"#;
    for bytes in [b"different".as_slice(), html.as_slice()] {
        let item = release("1.0.0", "html", html);
        assert_eq!(
            item.install(tmp.path(), None, bytes.to_vec(), None)
                .unwrap_err(),
            MISMATCH
        );
    }
    assert_eq!(tmp.path().read_dir().unwrap().count(), 0);
}

#[test]
fn first_install_saves_only_bounded_jpeg_artwork_and_updates_preserve_user_art() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let page = b"test page";
    let install = |version, local_id, cover| {
        release(version, "html", page)
            .install(root, local_id, page.to_vec(), cover)
            .unwrap()
    };
    let jpeg =
        fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/assets/examples/bloom.jpg"))
            .unwrap();
    let id = install("1.0.0", None, Some(jpeg.clone()));
    let dir = root.join(&id);
    assert_eq!(library::thumbnail(&dir).unwrap(), jpeg);
    fs::write(dir.join("preview.jpg"), b"custom").unwrap();
    install("1.1.0", Some(id), Some(jpeg.clone()));
    assert_eq!(library::thumbnail(&dir).unwrap(), b"custom");

    let mut oversized = jpeg.clone();
    oversized.resize(COVER_LIMIT, 0);
    oversized.extend_from_slice(&[0xff, 0xd9]);
    for invalid in [
        None,
        Some(b"<svg/>".to_vec()),
        Some(jpeg[..32].to_vec()),
        Some(oversized),
    ] {
        let id = install("1.0.0", None, invalid);
        assert!(library::thumbnail(&root.join(id)).unwrap().is_empty());
    }
}

#[test]
fn html_upgrade_keeps_preferences_resets_grants_and_protects_edits() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let install = |version, local_id, html: &[u8]| {
        release(version, "html", html).install(root, local_id, html.to_vec(), None)
    };
    let id = install("1.0.0", None, b"original").unwrap();
    let (dir, mut cfg) = open_entry(root, &id).unwrap();
    assert_eq!(cfg.option.extra["icon_mode"], "custom");
    assert_eq!(cfg.option.extra["sync_displays"], true);
    assert_eq!(cfg.option.extra["pointer"], true);
    cfg.favorite = true;
    cfg.option.extra.insert("zoom".into(), json!(1.25));
    save_json(&config_path(&dir), &cfg).unwrap();
    assert_eq!(install("1.1.0", Some(id.clone()), b"new").unwrap(), id);
    let (dir, cfg) = open_entry(root, &id).unwrap();
    assert!(cfg.favorite);
    assert_eq!(cfg.option.extra["zoom"], json!(1.25));
    assert!(!cfg.option.extra.contains_key("icon_mode"));
    assert!(!cfg.option.extra.contains_key("sync_displays"));
    assert!(!cfg.option.extra.contains_key("pointer"));
    let source = cfg.workshop.as_ref().unwrap();
    assert_eq!(source.id.to_string(), ID);
    assert_eq!(source.sha256, digest(b"new"));
    assert_eq!(source.version, Version::new(1, 1, 0));
    assert_eq!(
        install("1.0.0", Some(id.clone()), b"old").unwrap_err(),
        CHANGED
    );
    let path = media_path(&dir, &cfg).unwrap().0;
    fs::write(&path, b"edited").unwrap();
    assert_eq!(install("1.2.0", Some(id), b"update").unwrap_err(), CHANGED);
    assert_eq!(fs::read(path).unwrap(), b"edited");
}

fn project_archive(js: &[u8]) -> Vec<u8> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default();
    zip.start_file("manifest.json", options).unwrap();
    serde_json::to_writer(
        &mut zip,
        &json!({
            "version": 2, "name":"Example", "description":"", "tags":[],
            "media":"project/index.html", "option":{"mute":true}
        }),
    )
    .unwrap();
    zip.start_file("project/index.html", options).unwrap();
    zip.write_all(br#"<script src="main.js"></script>"#)
        .unwrap();
    zip.start_file("project/main.js", options).unwrap();
    zip.write_all(js).unwrap();
    zip.finish().unwrap().into_inner()
}

#[test]
fn project_update_checks_the_entire_tree_including_scripts() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let install = |version, local_id, js: &[u8]| {
        let bytes = project_archive(js);
        release(version, "wallitor", &bytes).install(root, local_id, bytes, None)
    };
    let id = install("1.0.0", None, b"let i=1;").unwrap();
    assert_eq!(install("1.1.0", Some(id.clone()), b"let i=2;").unwrap(), id);
    let (dir, cfg) = open_entry(root, &id).unwrap();
    let source = cfg.workshop.as_ref().unwrap();
    assert_ne!(source.content_sha256, source.sha256);
    let script = media_path(&dir, &cfg).unwrap().0.with_file_name("main.js");
    assert_eq!(fs::read(&script).unwrap(), b"let i=2;");
    fs::write(&script, b"local").unwrap();
    assert_eq!(
        install("1.2.0", Some(id), b"let i=3;").unwrap_err(),
        CHANGED
    );
    assert_eq!(fs::read(script).unwrap(), b"local");
}

#[test]
#[ignore = "requires public read access to the live workshop"]
fn public_example_imports_into_an_isolated_temporary_library() {
    let tmp = tempfile::tempdir().unwrap();
    tauri::async_runtime::block_on(async {
        let item = lookup(HOST, workshop_id(ID, HOST).unwrap(), "zh-CN", None)
            .await
            .unwrap();
        let bytes = fetch(&format!("{HOST}{}", item.download_url), item.limit(), 50)
            .await
            .unwrap();
        let version = item.version.clone();
        let cover = item.fetch_cover().await;
        let id = item.install(tmp.path(), None, bytes, cover).unwrap();
        let (_, config) = open_entry(tmp.path(), &id).unwrap();
        assert_eq!(config.workshop.unwrap().version, version);
        assert!(workshop_release(
            ID.into(),
            "en".into(),
            Some(version),
            Some(HOST.into()),
            None
        )
        .await
        .unwrap()
        .is_none());
    });
}

#[test]
fn mirrors_cannot_overwrite_entries_from_a_different_source() {
    let temp = tempfile::tempdir().unwrap();
    let original = release("1.0.0", "html", b"one");
    let id = original
        .install(temp.path(), None, b"one".to_vec(), None)
        .unwrap();
    let mut mirror = release("1.1.0", "html", b"two");
    mirror.base_url = "https://mirror.example/prefix".into();
    assert_eq!(
        mirror
            .install(temp.path(), Some(id.clone()), b"two".to_vec(), None)
            .unwrap_err(),
        CHANGED
    );
    let (_, config) = open_entry(temp.path(), &id).unwrap();
    let source = config.workshop.unwrap();
    assert_eq!(source.base_url, HOST);
    let mut legacy = serde_json::to_value(&source).unwrap();
    legacy.as_object_mut().unwrap().remove("base_url");
    assert_eq!(
        serde_json::from_value::<Source>(legacy).unwrap().base_url,
        HOST
    );
    let url = format!("https://mirror.example/prefix/workshop/all/?tag=3d&id={ID}");
    assert!(workshop_id(&url, HOST).is_err());
    assert_eq!(
        workshop_id(&url, "https://mirror.example/prefix")
            .unwrap()
            .to_string(),
        ID
    );
}
