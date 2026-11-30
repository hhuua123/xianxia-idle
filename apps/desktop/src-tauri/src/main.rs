fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("无法启动修仙放置");
}
