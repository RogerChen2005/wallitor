fn main() {
    // sqlx::migrate! embeds the whole directory, including newly added files.
    println!("cargo:rerun-if-changed=migrations");
}
