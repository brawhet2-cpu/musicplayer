fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&[
                "get_desktop_status",
                "open_screen_window",
                "close_screen_window",
                "toggle_screen_fullscreen",
                "move_screen_to_monitor",
                "restart_tunnel",
            ]),
        ),
    )
    .expect("failed to run tauri-build");
}
