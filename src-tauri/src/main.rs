#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod pdf;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(files::DocumentState::default())
        .invoke_handler(tauri::generate_handler![
            pdf::compile_pdf,
            pdf::cancel_pdf,
            files::save_document,
            files::open_document,
            files::accept_opened_document,
            files::close_document,
            files::export_file,
            files::set_modified,
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                files::confirm_close(window, api);
            }
        })
        .run(tauri::generate_context!())
        .expect("No se pudo iniciar ScribeTex");
}
