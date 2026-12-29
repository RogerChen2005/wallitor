use super::*;
use serde_json::json;

#[test]
fn cancellation_targets_only_the_current_transfer_and_drops_prepared_bytes() {
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    };
    let count = Arc::new(AtomicUsize::new(0));
    let signal = Arc::clone(&count);
    *ACTIVE.lock().unwrap() = Some((
        "second".into(),
        Work::Downloading(Box::new(move || {
            signal.fetch_add(1, Ordering::Relaxed);
        })),
    ));
    cancel("first");
    assert_eq!(count.load(Ordering::Relaxed), 0);
    cancel("second");
    cancel("second");
    assert_eq!(count.load(Ordering::Relaxed), 1);
    assert!(ACTIVE.lock().unwrap().is_none());
    *ACTIVE.lock().unwrap() = Some((
        "ready".into(),
        Work::Ready(Pending {
            version: "2.0.0".into(),
            metadata: json!({}),
            manual: false,
            bytes: vec![1, 2, 3],
        }),
    ));
    cancel("ready");
    assert!(ACTIVE.lock().unwrap().is_none());
}

#[test]
fn progress_counts_actual_bytes_without_inventing_a_total() {
    let mut stats = Progress::default();
    stats.record(32, None);
    assert_eq!(stats.received, 32);
    assert_eq!(stats.total, None);
    stats.record(64, Some(120));
    assert_eq!(stats.received, 96);
    assert_eq!(stats.total, Some(120));
    stats.record(64, Some(120));
    assert_eq!(stats.received, 160);
    assert_eq!(stats.total, None);
}

#[test]
fn install_requires_both_saved_preferences() {
    for settings in [
        "{}",
        "invalid",
        r#"{"check_updates":true}"#,
        r#"{"check_updates":false,"silent_update":true}"#,
        r#"{"check_updates":true,"silent_update":"true"}"#,
    ] {
        assert!(!opted_in(settings.as_bytes()));
    }
    assert!(opted_in(br#"{"check_updates":true,"silent_update":true}"#));
}

#[test]
fn portable_copy_does_not_match_a_registered_install() {
    let dir = tempfile::tempdir().unwrap();
    let exe = dir.path().join("wallitor-gui.exe");
    let registered = format!("\"{}\"", dir.path().display());
    fs::write(&exe, b"").unwrap();
    assert!(!matches_install(&exe, &registered));
    fs::write(dir.path().join("uninstall.exe"), b"").unwrap();
    assert!(matches_install(&exe, &registered));
    let portable = tempfile::tempdir().unwrap();
    let copy = portable.path().join("wallitor-gui.exe");
    fs::copy(&exe, &copy).unwrap();
    assert!(!matches_install(&copy, &registered));
}

#[test]
fn only_the_matching_official_installer_can_be_downloaded() {
    let url = "https://github.com/r3turNO/wallitor/releases/download/1.3.1/Wallitor_1.3.1_amd64-setup.exe";
    assert!(valid_asset("1.3.1", "1.3.1", url));
    assert!(!valid_asset("1.3.1", "1.3.2", url));
    for other in [
        url.replace("github.com", "github.com.example.invalid"),
        url.replace("https:", "http:"),
        url.replace("1.3.1", "1.3.0"),
        url.replace("-setup.exe", ".zip"),
        format!("{url}?download=1"),
    ] {
        assert!(!valid_asset("1.3.1", "1.3.1", &other));
    }
}

#[test]
fn updater_verifies_signed_payload_and_version_offline() {
    // Public test vector from tauri-plugin-updater 2.14.1, updater.rs
    // offline_tests (MIT/Apache-2.0). No private key or installer required.
    const PUBLIC: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEE0OUVGNDc0NkZBNkU2RDcKUldUWDVxWnZkUFNlcERHV2cyYno4bjZBclFuQk13Z1FLMWdlVm9zb3JjYkx6Y3VuRCtLSitjWWU=";
    const SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUWDVxWnZkUFNlcFBGMnpzanZQL0wvVFF0QkxSbldSdmFxKzRvbUsxVUV1Z3RRcC9VU3JHaUkxdjc2MnNEeTNpZDNhb3I3YlJDOUVUeWVvdDZsTUhIcldvWjVoalVNMVFjPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzkxNjQ5MDUxCWZpbGU6cGF5bG9hZAl2ZXJzaW9uOjIuMC4wCkREcTJDTE9FbDVjUW1DMmVKUkhsblpQVlZpT1pzdTFDanBQS1FvZWk0QS9YQmZrRHFHTzBCK1FNcmNySGdFUTVxVjNtbmU3NXRkRldoSnBxVVhoOUFBPT0=";
    let mut context = tauri::test::mock_context(tauri::test::noop_assets());
    let config: serde_json::Value =
        serde_json::from_str(include_str!("../../../tauri.conf.json")).unwrap();
    let plugin = config["plugins"]["updater"].clone();
    assert_eq!(plugin["requireSignedVersion"], true);
    assert_eq!(plugin["windows"]["installMode"], "quiet");
    context
        .config_mut()
        .plugins
        .0
        .insert("updater".into(), plugin);
    let app = tauri::test::mock_builder()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .build(context)
        .unwrap();
    let updater = app
        .updater_builder()
        .pubkey(PUBLIC)
        .endpoints(vec![MANIFEST.parse().unwrap()])
        .unwrap()
        .configure_client(|_| panic!("unexpected network request"))
        .build()
        .unwrap();
    let update = |version| {
        updater.restore_update(json!({
        "version": version,
        "platforms":{"windows-x86_64":{"signature":SIG, "url":"https://example.invalid/test.exe"}}
    })).unwrap().unwrap()
    };
    let signed = update("2.0.0");
    signed.verify(b"test").unwrap();
    assert!(signed.verify(b"modified").is_err());
    assert!(update("2.0.1").verify(b"test").is_err());
}
