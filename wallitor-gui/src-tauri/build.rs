fn main() {
    // Layered child HWNDs need a Windows-aware executable manifest.
    let windows = tauri_build::WindowsAttributes::new()
        .app_manifest(include_str!("windows-app-manifest.xml"));
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows))
        .expect("could not generate Wallitor resources");
}
