//! The data file: loading, safe saving, daily backups and unreadable-file handling.
//!
//! Rules:
//! - Saves go to `jot.json.tmp`, are flushed to disk, then renamed over `jot.json`.
//! - The first save of each day copies the previous `jot.json` into `backups/`, keeping 14.
//! - A file that can't be parsed is renamed to `jot.unreadable-<timestamp>.json` and never overwritten.
//! - A file that can't be read at all (or was written by a newer version) blocks saving entirely.

use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The newest data version this build understands. Keep in step with `DATA_V` in ui/js/02-store.js.
pub const DATA_V: u64 = 2;
const KEEP_BACKUPS: usize = 14;
const FILE_NAME: &str = "jot.json";

pub struct Store {
    pub dir: PathBuf,
    pub file: PathBuf,
    /// True when a separate development/test data folder is in use.
    pub dev_data: bool,
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    /// Name of the file an unreadable `jot.json` was renamed to, for the banner.
    unreadable: Option<String>,
    /// When set, saving is refused so nothing on disk is overwritten.
    blocked: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadResult {
    pub data: Option<Value>,
    pub unreadable: Option<String>,
    pub blocked: Option<String>,
    pub data_file: String,
}

impl Store {
    pub fn new(dir: PathBuf, dev_data: bool) -> Self {
        let _ = fs::create_dir_all(&dir);
        let file = dir.join(FILE_NAME);
        Store { dir, file, dev_data, inner: Mutex::new(Inner::default()) }
    }

    /// Reads `jot.json`. Missing file → `data: None` (start empty).
    pub fn load(&self) -> LoadResult {
        let mut inner = self.inner.lock().unwrap();
        let data = match fs::read_to_string(&self.file) {
            Err(e) if e.kind() == ErrorKind::NotFound => None,
            Err(e) => {
                inner.blocked = Some(format!(
                    "Your data file couldn't be opened ({e}). Jot won't save anything until this is fixed, so nothing is overwritten."
                ));
                None
            }
            Ok(text) => match serde_json::from_str::<Value>(&text) {
                Ok(v) if v.is_object() => {
                    let ver = v.get("v").and_then(Value::as_u64).unwrap_or(1);
                    if ver > DATA_V {
                        inner.blocked = Some(
                            "Your data file was saved by a newer version of Jot. This version won't save anything, so nothing is overwritten.".into(),
                        );
                    }
                    Some(v)
                }
                _ => {
                    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
                    let name = format!("jot.unreadable-{stamp}.json");
                    match fs::rename(&self.file, self.dir.join(&name)) {
                        Ok(()) => inner.unreadable = Some(name),
                        Err(e) => {
                            inner.blocked = Some(format!(
                                "Your data file couldn't be read and couldn't be set aside ({e}). Jot won't save anything, so nothing is overwritten."
                            ))
                        }
                    }
                    None
                }
            },
        };
        LoadResult {
            data,
            unreadable: inner.unreadable.clone(),
            blocked: inner.blocked.clone(),
            data_file: self.file.display().to_string(),
        }
    }

    pub fn dismiss_unreadable(&self) {
        self.inner.lock().unwrap().unreadable = None;
    }

    pub fn save(&self, json: &str) -> Result<(), String> {
        let inner = self.inner.lock().unwrap(); // also serialises saves
        if let Some(reason) = &inner.blocked {
            return Err(reason.clone());
        }
        let v: Value = serde_json::from_str(json).map_err(|e| format!("Not saved: the data was malformed ({e})."))?;
        if !v.is_object() || v.get("v").is_none() {
            return Err("Not saved: the data was malformed.".into());
        }
        fs::create_dir_all(&self.dir).map_err(|e| format!("Not saved: {e}"))?;
        self.backup_if_first_today();
        write_atomic(&self.file, json).map_err(|e| format!("Not saved: {e}"))
    }

    fn backup_if_first_today(&self) {
        if !self.file.exists() {
            return;
        }
        let dir = self.dir.join("backups");
        let today = chrono::Local::now().format("%Y-%m-%d");
        let target = dir.join(format!("jot-{today}.json"));
        if target.exists() || fs::create_dir_all(&dir).is_err() {
            return;
        }
        if fs::copy(&self.file, &target).is_err() {
            return;
        }
        // Names sort by date, so keep the last 14 by name.
        if let Ok(rd) = fs::read_dir(&dir) {
            let mut names: Vec<PathBuf> = rd
                .filter_map(|e| e.ok().map(|e| e.path()))
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n.starts_with("jot-") && n.ends_with(".json"))
                        .unwrap_or(false)
                })
                .collect();
            names.sort();
            if names.len() > KEEP_BACKUPS {
                for old in &names[..names.len() - KEEP_BACKUPS] {
                    let _ = fs::remove_file(old);
                }
            }
        }
    }
}

/// Write to `<path>.tmp`, flush to disk, then rename over `path`.
pub fn write_atomic(path: &Path, text: &str) -> std::io::Result<()> {
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(text.as_bytes())?;
        f.sync_all()?;
    }
    fs::rename(&tmp, path)
}

// ---------- Commands ----------

use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
pub fn load_data(store: State<'_, Store>) -> LoadResult {
    store.load()
}

#[tauri::command]
pub fn save_data(store: State<'_, Store>, json: String) -> Result<(), String> {
    store.save(&json)
}

#[tauri::command]
pub fn dismiss_unreadable(store: State<'_, Store>) {
    store.dismiss_unreadable();
}

/// Ask where to save, then write `json` there. Returns the path, or None if cancelled.
#[tauri::command]
pub async fn export_file(app: AppHandle, window: WebviewWindow, json: String, name: String) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Export Jot data")
        .add_filter("JSON", &["json"])
        .set_file_name(&name)
        .blocking_save_file();
    let _ = window.set_focus();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    write_atomic(&path, &json).map_err(|e| format!("Couldn't export: {e}"))?;
    Ok(Some(path.display().to_string()))
}

/// Ask for a file and return its text, or None if cancelled. Parsing and merging happen in the UI.
#[tauri::command]
pub async fn import_file(app: AppHandle, window: WebviewWindow) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Import Jot data")
        .add_filter("JSON", &["json"])
        .blocking_pick_file();
    let _ = window.set_focus();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    fs::read_to_string(&path).map(Some).map_err(|e| format!("Couldn't read that file: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("jot-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn missing_file_starts_empty_and_saves() {
        let d = temp_dir("missing");
        let s = Store::new(d.clone(), true);
        let r = s.load();
        assert!(r.data.is_none() && r.unreadable.is_none() && r.blocked.is_none());
        s.save(r#"{"v":1,"entries":[]}"#).unwrap();
        assert!(d.join("jot.json").exists());
        assert!(!d.join("jot.json.tmp").exists());
        // No previous file, so no backup yet; the second save backs up the first.
        s.save(r#"{"v":1,"entries":[1]}"#).unwrap();
        let backups: Vec<_> = fs::read_dir(d.join("backups")).unwrap().collect();
        assert_eq!(backups.len(), 1);
        s.save(r#"{"v":1,"entries":[2]}"#).unwrap();
        assert_eq!(fs::read_dir(d.join("backups")).unwrap().count(), 1, "one backup per day");
    }

    #[test]
    fn unreadable_file_is_kept_aside() {
        let d = temp_dir("unreadable");
        fs::write(d.join("jot.json"), "{not json").unwrap();
        let s = Store::new(d.clone(), true);
        let r = s.load();
        let name = r.unreadable.expect("should report the unreadable file");
        assert_eq!(fs::read_to_string(d.join(&name)).unwrap(), "{not json");
        assert!(r.blocked.is_none());
        s.save(r#"{"v":1}"#).unwrap();
        assert_eq!(fs::read_to_string(d.join(&name)).unwrap(), "{not json", "never overwritten");
    }

    #[test]
    fn newer_version_blocks_saving() {
        let d = temp_dir("newer");
        fs::write(d.join("jot.json"), r#"{"v":99}"#).unwrap();
        let s = Store::new(d.clone(), true);
        assert!(s.load().blocked.is_some());
        assert!(s.save(r#"{"v":1}"#).is_err());
        assert_eq!(fs::read_to_string(d.join("jot.json")).unwrap(), r#"{"v":99}"#);
    }

    #[test]
    fn malformed_save_is_refused() {
        let d = temp_dir("malformed");
        let s = Store::new(d.clone(), true);
        s.load();
        assert!(s.save("nope").is_err());
        assert!(s.save("[]").is_err());
        assert!(!d.join("jot.json").exists());
    }

    #[test]
    fn keeps_newest_14_backups() {
        let d = temp_dir("prune");
        let b = d.join("backups");
        fs::create_dir_all(&b).unwrap();
        for i in 1..=20 {
            fs::write(b.join(format!("jot-2020-01-{i:02}.json")), "{}").unwrap();
        }
        fs::write(d.join("jot.json"), r#"{"v":1}"#).unwrap();
        let s = Store::new(d.clone(), true);
        s.load();
        s.save(r#"{"v":1}"#).unwrap();
        let mut names: Vec<String> = fs::read_dir(&b).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        names.sort();
        assert_eq!(names.len(), 14);
        assert_eq!(names[0], "jot-2020-01-08.json");
    }
}
