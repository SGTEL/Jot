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
/// Default and minimum window size, in logical pixels. Keep in step with tauri.conf.json.
const WIN_W: f64 = 640.0;
const WIN_H: f64 = 440.0;
const MIN_W: f64 = 520.0;
const MIN_H: f64 = 380.0;

/// Where and how big the window was left: position in physical pixels (so it works across
/// monitors), size in logical pixels (so it looks the same size on any display scaling).
#[derive(Clone, Copy, Serialize)]
struct Bounds {
    x: i32,
    y: i32,
    w: f64,
    h: f64,
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub struct AppState {
    hotkey: Mutex<String>,
    hotkey_error: Mutex<Option<String>>,
    quitting: AtomicBool,
    /// Where the user last left the window (moved or resized), if anywhere.
    window_bounds: Mutex<Option<Bounds>>,
    /// Moves and resizes before this time (ms) are Jot placing the window itself, not the user.
    ignore_moves_until: AtomicU64,
    /// Counts Moved/Resized events, so only the last one of a drag or resize is saved.
    bounds_gen: AtomicU64,
    /// Started with --show: the UI shows the window once it has loaded.
    show_on_start: AtomicBool,
    tray: Mutex<Option<TrayIcon>>,
    autostart_item: Mutex<Option<CheckMenuItem<Wry>>>,
}

// ---------- Window ----------

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

/// Centre the window at the default size on the monitor the mouse is on.
fn place_on_cursor_monitor(w: &WebviewWindow) {
    let mons = w.available_monitors().unwrap_or_default();
    let found = w.cursor_position().ok().and_then(|cur| {
        mons.into_iter().find(|m| {
            let (p, s) = (m.position(), m.size());
            cur.x >= p.x as f64
                && cur.x < p.x as f64 + s.width as f64
                && cur.y >= p.y as f64
                && cur.y < p.y as f64 + s.height as f64
        })
    });
    let Some(m) = found.or_else(|| w.primary_monitor().ok().flatten()) else { return };
    let sf = m.scale_factor();
    let (p, s) = (m.position(), m.size());
    let x = p.x + ((s.width as f64 - WIN_W * sf) / 2.0) as i32;
    let y = p.y + ((s.height as f64 - WIN_H * sf) / 2.0) as i32;
    let _ = w.set_position(PhysicalPosition::new(x, y));
    let _ = w.set_size(LogicalSize::new(WIN_W, WIN_H));
}

/// The monitor that a grab point in the window's header strip is on, if any.
fn monitor_for(w: &WebviewWindow, b: &Bounds) -> Option<tauri::Monitor> {
    let (gx, gy) = (b.x + 60, b.y + 18);
    w.available_monitors().ok()?.into_iter().find(|m| {
        let (p, s) = (m.position(), m.size());
        gx >= p.x && gx < p.x + s.width as i32 && gy >= p.y && gy < p.y + s.height as i32
    })
}

/// Ignore Moved/Resized events for a moment: they come from Jot placing the window.
fn ignore_moves(app: &AppHandle) {
    app.state::<AppState>().ignore_moves_until.store(now_ms() + 700, Ordering::SeqCst);
}

/// Put the window where and how big the user left it. If that's off every monitor (one was
/// unplugged) or bigger than the monitor, forget it and centre at the default size on the
/// monitor the mouse is on.
fn place_window(app: &AppHandle, w: &WebviewWindow) {
    let state = app.state::<AppState>();
    ignore_moves(app);
    let saved = *state.window_bounds.lock().unwrap();
    if let Some(b) = saved {
        if let Some(m) = monitor_for(w, &b) {
            let sf = m.scale_factor();
            let s = m.size();
            if b.w * sf <= s.width as f64 && b.h * sf <= s.height as f64 {
                let _ = w.set_position(PhysicalPosition::new(b.x, b.y));
                let _ = w.set_size(LogicalSize::new(b.w.max(MIN_W), b.h.max(MIN_H)));
                return;
            }
        }
        *state.window_bounds.lock().unwrap() = None;
        let _ = app.emit("jot:window-bounds", serde_json::Value::Null);
    }
    place_on_cursor_monitor(w);
}

/// After a move or resize by the user settles, remember the window's bounds.
fn bounds_changed(app: &AppHandle) {
    let st = app.state::<AppState>();
    if now_ms() < st.ignore_moves_until.load(Ordering::SeqCst) {
        return;
    }
    let gen = st.bounds_gen.fetch_add(1, Ordering::SeqCst) + 1;
    let app2 = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(500));
        let st = app2.state::<AppState>();
        if st.bounds_gen.load(Ordering::SeqCst) != gen || now_ms() < st.ignore_moves_until.load(Ordering::SeqCst) {
            return;
        }
        let Some(w) = main_window(&app2) else { return };
        if !w.is_visible().unwrap_or(false) {
            return;
        }
        let (Ok(pos), Ok(size), Ok(sf)) = (w.outer_position(), w.inner_size(), w.scale_factor()) else { return };
        let b = Bounds { x: pos.x, y: pos.y, w: (size.width as f64 / sf).round(), h: (size.height as f64 / sf).round() };
        *st.window_bounds.lock().unwrap() = Some(b);
        let _ = app2.emit("jot:window-bounds", b);
    });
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
    // Stored as "Ctrl+Alt+Space"; registered as CommandOrControl (Ctrl on Windows and Linux).
    let norm: Vec<&str> = s
        .split('+')
        .map(|p| match p.trim() {
            "Win" | "Super" => "Super",
            "Ctrl" => "CommandOrControl",
            other => other,
        })
        .collect();
    norm.join("+").parse::<Shortcut>().map_err(|_| format!("{s} isn't a shortcut Jot can use."))
}

fn used_message(s: &str) -> String {
    if cfg!(target_os = "linux") {
        // On Wayland apps usually can't grab global shortcuts at all.
        "Your desktop doesn't let apps set global shortcuts (common on Wayland). Add a shortcut in your desktop settings that runs: jot --show".into()
    } else {
        format!("{s} is already used by another app. Choose a different shortcut.")
    }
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
    /// "windows", "linux", …
    platform: String,
    /// Started with --show: the UI should show the window once it's ready.
    show_on_start: bool,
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
        platform: std::env::consts::OS.to_string(),
        show_on_start: state.show_on_start.swap(false, Ordering::SeqCst),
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
    if enabled { al.enable() } else { al.disable() }.map_err(|e| format!("Couldn't change {}: {e}", autostart_label()))?;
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

/// Forget the saved position and size, and centre the window at the default size on the
/// monitor the mouse is on.
#[tauri::command]
fn reset_window_pos(app: AppHandle) {
    *app.state::<AppState>().window_bounds.lock().unwrap() = None;
    if let Some(w) = main_window(&app) {
        if w.is_visible().unwrap_or(false) {
            ignore_moves(&app);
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

fn autostart_label() -> &'static str {
    if cfg!(target_os = "windows") { "Start with Windows" } else { "Start at login" }
}

/// The tray. "Open Jot" stays first: on Linux, left-clicking a tray icon often does nothing.
fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let open = MenuItem::with_id(app, "open", "Open Jot", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(app, "autostart", autostart_label(), true, autostart_on, None::<&str>)?;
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
        // Launching again (for example `jot --show` from a desktop shortcut) shows the running copy.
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
            window_bounds: Mutex::new(None),
            ignore_moves_until: AtomicU64::new(0),
            bounds_gen: AtomicU64::new(0),
            show_on_start: AtomicBool::new(std::env::args().any(|a| a == "--show")),
            tray: Mutex::new(None),
            autostart_item: Mutex::new(None),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let (dir, dev) = data_dir(&handle);
            let store = Store::new(dir, dev);

            // Read the saved shortcut and window bounds. The UI loads the data again through load_data.
            let data = store.load().data;
            let num = |d: &serde_json::Value, ptr: &str| d.pointer(ptr).and_then(|v| v.as_f64()).filter(|v| v.is_finite());
            let bounds = data.as_ref().and_then(|d| {
                if let (Some(x), Some(y), Some(w), Some(h)) = (
                    num(d, "/settings/windowBounds/x"),
                    num(d, "/settings/windowBounds/y"),
                    num(d, "/settings/windowBounds/w"),
                    num(d, "/settings/windowBounds/h"),
                ) {
                    return Some(Bounds { x: x as i32, y: y as i32, w, h });
                }
                // A version 2 file only had a position.
                let (x, y) = (num(d, "/settings/windowPos/x")?, num(d, "/settings/windowPos/y")?);
                Some(Bounds { x: x as i32, y: y as i32, w: WIN_W, h: WIN_H })
            });
            *handle.state::<AppState>().window_bounds.lock().unwrap() = bounds;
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
                    // Remember where and how big the user leaves the window.
                    // Clicking away doesn't hide it.
                    WindowEvent::Moved(_) | WindowEvent::Resized(_) => bounds_changed(&h),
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
            reset_window_pos,
            quit_app,
            open_url,
            open_data_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Jot");
}
