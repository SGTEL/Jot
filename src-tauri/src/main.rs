// Jot: app setup, tray, global shortcut and window show/hide/focus.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod store;

use serde::Serialize;
use serde_json::json;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use store::Store;
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewWindow, WindowEvent, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as _};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

const DEFAULT_HOTKEY: &str = "Ctrl+Alt+Space";
const WIN_W: f64 = 640.0;
const WIN_H: f64 = 440.0;

pub struct AppState {
    hotkey: Mutex<String>,
    hotkey_error: Mutex<Option<String>>,
    quitting: AtomicBool,
    /// Where the user last dragged the window to (physical pixels), if anywhere.
    window_pos: Mutex<Option<(i32, i32)>>,
    /// Set by the UI when a drag starts in the header strip; cleared when the move settles.
    dragging: AtomicBool,
    /// Counts Moved events, so only the last one of a drag is saved.
    move_gen: AtomicU64,
    tray: Mutex<Option<TrayIcon>>,
    autostart_item: Mutex<Option<CheckMenuItem<Wry>>>,
}

// ---------- Window ----------

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

/// Centre the window on the monitor the mouse is on.
fn place_on_cursor_monitor(w: &WebviewWindow) {
    let Ok(cur) = w.cursor_position() else { return };
    let Ok(mons) = w.available_monitors() else { return };
    let found = mons.into_iter().find(|m| {
        let (p, s) = (m.position(), m.size());
        cur.x >= p.x as f64
            && cur.x < p.x as f64 + s.width as f64
            && cur.y >= p.y as f64
            && cur.y < p.y as f64 + s.height as f64
    });
    let Some(m) = found.or_else(|| w.primary_monitor().ok().flatten()) else { return };
    let sf = m.scale_factor();
    let (p, s) = (m.position(), m.size());
    let x = p.x + ((s.width as f64 - WIN_W * sf) / 2.0) as i32;
    let y = p.y + ((s.height as f64 - WIN_H * sf) / 2.0) as i32;
    let _ = w.set_position(PhysicalPosition::new(x, y));
    let _ = w.set_size(LogicalSize::new(WIN_W, WIN_H));
}

/// True if a grab point in the window's header strip is on a connected monitor.
fn on_a_monitor(w: &WebviewWindow, x: i32, y: i32) -> bool {
    let Ok(mons) = w.available_monitors() else { return false };
    let (gx, gy) = (x + 60, y + 18);
    mons.iter().any(|m| {
        let (p, s) = (m.position(), m.size());
        gx >= p.x && gx < p.x + s.width as i32 && gy >= p.y && gy < p.y + s.height as i32
    })
}

/// Put the window where the user last dragged it. If that's off every monitor (one was
/// unplugged), forget it and centre on the monitor the mouse is on.
fn place_window(app: &AppHandle, w: &WebviewWindow) {
    let state = app.state::<AppState>();
    state.dragging.store(false, Ordering::SeqCst);
    let saved = *state.window_pos.lock().unwrap();
    if let Some((x, y)) = saved {
        if on_a_monitor(w, x, y) {
            let _ = w.set_position(PhysicalPosition::new(x, y));
            let _ = w.set_size(LogicalSize::new(WIN_W, WIN_H));
            return;
        }
        *state.window_pos.lock().unwrap() = None;
        let _ = app.emit("jot:window-pos", serde_json::Value::Null);
    }
    place_on_cursor_monitor(w);
}

fn focus_main(w: &WebviewWindow) {
    let _ = w.unminimize();
    let _ = w.set_focus();
    // Windows focus-stealing prevention: if it didn't come to the front, briefly
    // toggling always-on-top and focusing again brings it forward.
    if !w.is_focused().unwrap_or(true) {
        let _ = w.set_always_on_top(false);
        let _ = w.set_always_on_top(true);
        let _ = w.set_focus();
    }
}

/// Show and focus the window. `view` is "settings" to open Settings, otherwise Capture.
/// If it's already showing (behind another app's focus), it's only brought forward.
pub fn show_main(app: &AppHandle, view: Option<&str>) {
    let Some(w) = main_window(app) else { return };
    if w.is_visible().unwrap_or(false) {
        focus_main(&w);
        let _ = app.emit("jot:focused", json!({ "view": view }));
        return;
    }
    place_window(app, &w);
    let _ = w.show();
    focus_main(&w);
    let _ = app.emit("jot:shown", json!({ "view": view }));
}

pub fn hide_main(app: &AppHandle) {
    let Some(w) = main_window(app) else { return };
    let _ = w.hide();
    let _ = app.emit("jot:hidden", ());
}

/// The hotkey: hide if Jot is in front, otherwise show it (or bring it forward).
fn toggle_main(app: &AppHandle) {
    let Some(w) = main_window(app) else { return };
    if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
        hide_main(app);
    } else {
        show_main(app, None);
    }
}

fn request_quit(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.quitting.swap(true, Ordering::SeqCst) {
        app.exit(0);
        return;
    }
    // The UI flushes its save queue, then calls quit_app. Exit anyway if it doesn't answer.
    let _ = app.emit("jot:quit", ());
    let app2 = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(3));
        app2.exit(0);
    });
}

// ---------- Hotkey ----------

fn to_shortcut(s: &str) -> Result<Shortcut, String> {
    let norm: Vec<&str> = s.split('+').map(|p| if p.trim() == "Win" { "Super" } else { p.trim() }).collect();
    norm.join("+").parse::<Shortcut>().map_err(|_| format!("{s} isn't a shortcut Jot can use."))
}

fn used_message(s: &str) -> String {
    format!("{s} is already used by another app. Choose a different shortcut.")
}

fn set_tray_warning(app: &AppHandle, warn: bool) {
    let state = app.state::<AppState>();
    let guard = state.tray.lock().unwrap();
    let Some(tray) = guard.as_ref() else { return };
    let bytes: &[u8] = if warn {
        include_bytes!("../icons/tray-warn.png")
    } else {
        include_bytes!("../icons/tray.png")
    };
    if let Ok(img) = Image::from_bytes(bytes) {
        let _ = tray.set_icon(Some(img));
    }
    let tip = if warn { "Jot: the shortcut isn't working. Open Settings to choose another." } else { "Jot" };
    let _ = tray.set_tooltip(Some(tip));
}

/// Register `hotkey` in place of whatever is registered now. Updates the error state and tray.
fn apply_hotkey(app: &AppHandle, hotkey: &str) -> Result<(), String> {
    let gs = app.global_shortcut();
    let state = app.state::<AppState>();
    let sc = to_shortcut(hotkey)?;
    let _ = gs.unregister_all();
    let result = gs.register(sc).map_err(|_| used_message(hotkey));
    *state.hotkey_error.lock().unwrap() = result.as_ref().err().cloned();
    set_tray_warning(app, result.is_err());
    result
}

// ---------- Commands ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    hotkey: String,
    hotkey_error: Option<String>,
    version: String,
    data_file: String,
    data_dir: String,
    dev_data: bool,
    dev_build: bool,
    autostart: bool,
}

#[tauri::command]
fn get_status(app: AppHandle) -> Status {
    let state = app.state::<AppState>();
    let store = app.state::<Store>();
    let hotkey = state.hotkey.lock().unwrap().clone();
    let hotkey_error = state.hotkey_error.lock().unwrap().clone();
    Status {
        hotkey,
        hotkey_error,
        version: app.package_info().version.to_string(),
        data_file: store.file.display().to_string(),
        data_dir: store.dir.display().to_string(),
        dev_data: store.dev_data,
        dev_build: cfg!(debug_assertions),
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
    }
}

/// Switch to a new shortcut. If it can't be registered, the old one is put back.
#[tauri::command]
fn set_hotkey(app: AppHandle, hotkey: String) -> Result<String, String> {
    let state = app.state::<AppState>();
    let old = state.hotkey.lock().unwrap().clone();
    to_shortcut(&hotkey)?;
    match apply_hotkey(&app, &hotkey) {
        Ok(()) => {
            *state.hotkey.lock().unwrap() = hotkey.clone();
            Ok(hotkey)
        }
        Err(e) => {
            let _ = apply_hotkey(&app, &old);
            Err(e)
        }
    }
}

/// While the shortcut recorder is listening, the current shortcut is released so it can be pressed.
#[tauri::command]
fn pause_hotkey(app: AppHandle, paused: bool) {
    if paused {
        let _ = app.global_shortcut().unregister_all();
    } else {
        let hk = app.state::<AppState>().hotkey.lock().unwrap().clone();
        let _ = apply_hotkey(&app, &hk);
    }
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let al = app.autolaunch();
    if enabled { al.enable() } else { al.disable() }.map_err(|e| format!("Couldn't change Start with Windows: {e}"))?;
    let now = al.is_enabled().unwrap_or(enabled);
    if let Some(item) = app.state::<AppState>().autostart_item.lock().unwrap().as_ref() {
        let _ = item.set_checked(now);
    }
    Ok(now)
}

#[tauri::command]
fn show_window(app: AppHandle, view: Option<String>) {
    show_main(&app, view.as_deref());
}

#[tauri::command]
fn hide_window(app: AppHandle) {
    hide_main(&app);
}

/// The UI calls this on mousedown in the header strip, just before the drag starts.
#[tauri::command]
fn drag_started(app: AppHandle) {
    app.state::<AppState>().dragging.store(true, Ordering::SeqCst);
}

/// Forget the dragged position and centre the window on the monitor the mouse is on.
#[tauri::command]
fn reset_window_pos(app: AppHandle) {
    *app.state::<AppState>().window_pos.lock().unwrap() = None;
    if let Some(w) = main_window(&app) {
        if w.is_visible().unwrap_or(false) {
            place_on_cursor_monitor(&w);
        }
    }
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    let lower = url.trim().to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return Err("Only http and https links can be opened.".into());
    }
    app.opener().open_url(url.trim(), None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_data_folder(app: AppHandle) -> Result<(), String> {
    let store = app.state::<Store>();
    if store.file.exists() {
        app.opener().reveal_item_in_dir(&store.file).map_err(|e| e.to_string())
    } else {
        app.opener().open_path(store.dir.display().to_string(), None::<&str>).map_err(|e| e.to_string())
    }
}

// ---------- Setup ----------

/// The data folder. `--dev-data <dir>` or `JOT_DATA_DIR` override it; debug builds default to
/// `dev-data/` in the project so development never touches the real `jot.json`.
fn data_dir(app: &AppHandle) -> (PathBuf, bool) {
    let args: Vec<String> = std::env::args().collect();
    if let Some(i) = args.iter().position(|a| a == "--dev-data") {
        if let Some(p) = args.get(i + 1) {
            return (PathBuf::from(p), true);
        }
    }
    if let Ok(p) = std::env::var("JOT_DATA_DIR") {
        if !p.trim().is_empty() {
            return (PathBuf::from(p), true);
        }
    }
    if cfg!(debug_assertions) {
        return (PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("dev-data"), true);
    }
    (app.path().app_data_dir().expect("no app data folder"), false)
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let open = MenuItem::with_id(app, "open", "Open Jot", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(app, "autostart", "Start with Windows", true, autostart_on, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &settings, &autostart, &sep, &quit])?;

    let tray = TrayIconBuilder::with_id("main")
        .icon(Image::from_bytes(include_bytes!("../icons/tray.png"))?)
        .tooltip("Jot")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app, None),
            "settings" => show_main(app, Some("settings")),
            "autostart" => {
                let want = app
                    .state::<AppState>()
                    .autostart_item
                    .lock()
                    .unwrap()
                    .as_ref()
                    .and_then(|i| i.is_checked().ok())
                    .unwrap_or(false);
                let now = set_autostart(app.clone(), want).unwrap_or(!want);
                let _ = app.emit("jot:autostart", now);
            }
            "quit" => request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle(), None);
            }
        })
        .build(app)?;

    let state = app.state::<AppState>();
    *state.tray.lock().unwrap() = Some(tray);
    *state.autostart_item.lock().unwrap() = Some(autostart);
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app, None)))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_main(app);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            hotkey: Mutex::new(DEFAULT_HOTKEY.into()),
            hotkey_error: Mutex::new(None),
            quitting: AtomicBool::new(false),
            window_pos: Mutex::new(None),
            dragging: AtomicBool::new(false),
            move_gen: AtomicU64::new(0),
            tray: Mutex::new(None),
            autostart_item: Mutex::new(None),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let (dir, dev) = data_dir(&handle);
            let store = Store::new(dir, dev);

            // Read the saved shortcut and window position. The UI loads the data again through load_data.
            let data = store.load().data;
            let window_pos = data.as_ref().and_then(|d| {
                let x = d.pointer("/settings/windowPos/x")?.as_i64()?;
                let y = d.pointer("/settings/windowPos/y")?.as_i64()?;
                Some((x as i32, y as i32))
            });
            *handle.state::<AppState>().window_pos.lock().unwrap() = window_pos;
            let hotkey = data
                .and_then(|d| d.pointer("/settings/hotkey").and_then(|v| v.as_str()).map(String::from))
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| DEFAULT_HOTKEY.into());
            app.manage(store);

            build_tray(&handle)?;
            *handle.state::<AppState>().hotkey.lock().unwrap() = hotkey.clone();
            let _ = apply_hotkey(&handle, &hotkey);

            if let Some(w) = main_window(&handle) {
                let h = handle.clone();
                w.on_window_event(move |event| match event {
                    // After a drag in the header strip settles, remember where it ended.
                    // Clicking away doesn't hide the window.
                    WindowEvent::Moved(pos) => {
                        let st = h.state::<AppState>();
                        if !st.dragging.load(Ordering::SeqCst) {
                            return;
                        }
                        let gen = st.move_gen.fetch_add(1, Ordering::SeqCst) + 1;
                        let (x, y) = (pos.x, pos.y);
                        let h2 = h.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(Duration::from_millis(350));
                            let st = h2.state::<AppState>();
                            if st.move_gen.load(Ordering::SeqCst) != gen || !st.dragging.swap(false, Ordering::SeqCst) {
                                return;
                            }
                            *st.window_pos.lock().unwrap() = Some((x, y));
                            let _ = h2.emit("jot:window-pos", json!({ "x": x, "y": y }));
                        });
                    }
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        hide_main(&h);
                    }
                    _ => {}
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            store::load_data,
            store::save_data,
            store::dismiss_unreadable,
            store::export_file,
            store::import_file,
            get_status,
            set_hotkey,
            pause_hotkey,
            set_autostart,
            show_window,
            hide_window,
            drag_started,
            reset_window_pos,
            quit_app,
            open_url,
            open_data_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Jot");
}
