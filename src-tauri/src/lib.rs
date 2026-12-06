use std::sync::Mutex;

use tauri::{Emitter, Manager, RunEvent};

/// Paths macOS has asked wyde to open (a file double-clicked in Finder,
/// "Open With", a drop on the Dock icon) that no window has picked up yet.
///
/// They are queued rather than sent straight to a window because the request
/// that launches the app arrives before any window is ready to listen.
#[derive(Default)]
struct OpenedFiles(Mutex<Vec<String>>);

/// Hand the queued paths to the calling window and empty the queue, so each
/// path is opened by exactly one window.
#[tauri::command]
fn take_opened_files(state: tauri::State<'_, OpenedFiles>) -> Vec<String> {
  match state.0.lock() {
    Ok(mut queue) => std::mem::take(&mut *queue),
    Err(_) => Vec::new(),
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let app = tauri::Builder::default()
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .manage(OpenedFiles::default())
    .invoke_handler(tauri::generate_handler![take_opened_files])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application");

  app.run(|app, event| {
    #[cfg(any(target_os = "macos", target_os = "ios"))]
    if let RunEvent::Opened { urls } = &event {
      let paths: Vec<String> = urls
        .iter()
        .filter_map(|url| url.to_file_path().ok())
        .map(|path| path.to_string_lossy().into_owned())
        .collect();
      if !paths.is_empty() {
        if let Ok(mut queue) = app.state::<OpenedFiles>().0.lock() {
          queue.extend(paths);
        }
        // Windows that are already up take the queue when they hear this; a
        // window still starting takes it once it has loaded.
        let _ = app.emit("wyde:opened", ());
      }
    }
    #[cfg(not(any(target_os = "macos", target_os = "ios")))]
    let _ = (app, event, RunEvent::Exit);
  });
}
