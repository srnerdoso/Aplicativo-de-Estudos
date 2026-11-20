use std::process::Command;

#[test]
fn production_dependency_tree_excludes_dotenvy() {
    let manifest_dir = env!("CARGO_MANIFEST_DIR");

    let output = Command::new("cargo")
        .args(["tree", "--offline"])
        .current_dir(manifest_dir)
        .output()
        .expect("Failed to execute `cargo tree --offline`");

    assert!(
        output.status.success(),
        "`cargo tree --offline` failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );

    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(
        !stdout.contains("dotenvy"),
        "Production dependency tree must NOT include `dotenvy`, but it was found:\n{}",
        stdout
    );
}

#[test]
fn dev_env_feature_includes_dotenvy() {
    let manifest_dir = env!("CARGO_MANIFEST_DIR");

    let output = Command::new("cargo")
        .args(["tree", "--offline", "--features", "dev-env"])
        .current_dir(manifest_dir)
        .output()
        .expect("Failed to execute `cargo tree --offline --features dev-env`");

    assert!(
        output.status.success(),
        "`cargo tree --offline --features dev-env` failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );

    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(
        stdout.contains("dotenvy"),
        "Expected `dotenvy` to be present when `--features dev-env` is enabled:\n{}",
        stdout
    );
}
