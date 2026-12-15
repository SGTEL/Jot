# Jot

A tiny desktop app (Windows, and Linux/Arch) for capturing project knowledge the moment it happens. A global hotkey opens a small pop-up where the owner logs an Issue, something Learned, Reading or a Note against a project, then searches it all later. Built with Tauri 2 and a vanilla HTML/CSS/JS frontend.

It's part of the owner's suite of offline apps (Planner, Budget, Workouts, Piano, Learning App, Lab Goals). These will later be merged into one modular Tauri app, with the Planner at the core and each app as an optional module. Keep Jot self-contained and portable so it can become the suite's capture module.

The full behaviour is in `docs/Requirements.md`. Read the relevant section before changing a feature, and update it when behaviour changes.

**The one test for every decision:** can the owner capture an entry in under 5 seconds without leaving the keyboard?

## Working rules

- **Don't commit, push or create branches.** The owner commits. Leave changes in the working tree.
- **Show options before big changes.** For any UI or design choice the requirements don't fully specify, present 2–4 options (with mock-ups where useful) and a recommendation, then wait for a choice. Small, clearly specified fixes can go straight ahead.
- **Keep it vanilla.**
  - Frontend: no framework, no bundler, no npm runtime dependencies, no CDN.
  - Use the Tauri CLI through Cargo (`cargo tauri dev`, `cargo tauri build`) so Node isn't needed.
  - Call Tauri APIs through `window.__TAURI__` (`app.withGlobalTauri: true`), or through a Rust command.
- **Offline only.** No network requests of any kind. Reading links open in the default browser through the opener plugin.
- **Keep the user's data safe.**
  - Any change to the stored shape bumps `v` and needs a migration in `normalize()`.
  - Never overwrite a data file that couldn't be read.
- **Keep permissions minimal.** Only grant the capabilities the app actually uses.
- **Not in scope:** anything the requirements list under "Not in the prototype" (context grabbing, sync, rich text, attachments, Lab Goals integration). Ask before adding any of it. The one exception is display-only code formatting (`codeSegments`, `fmtInline`, `fmtFull` and `fmtPreview` in `01-core.js`): keep it to code blocks and inline code.

## Build and run

```
cargo tauri dev      # run with live reload of ui/
cargo tauri build    # Windows installer in src-tauri/target/release/bundle/
```

Rust stable, plus the WebView2 runtime (already on Windows 10/11).

On Arch, see "Building and installing on Arch Linux" in `README.md` (`packaging/arch/PKGBUILD`, `makepkg -si`).

## Layout

| Path | Contents |
|---|---|
| `src-tauri/src/main.rs` | App setup, tray, global shortcut, window show/hide/focus |
| `src-tauri/src/store.rs` | `load_data`, `save_data`, export/import, backups, handling unreadable files |
| `ui/index.html`, `ui/app.css` | The single window: Capture, Search, Edit and Settings views |
| `ui/js/01-core.js` | Helpers: `esc()`, ids, debounce, relative dates |
| `ui/js/02-store.js` | `S` (saved state), `UI` (temporary state), `normalize()`, save queue, `notify()` |
| `ui/js/03-capture.js` | Capture view, project picker, drafts |
| `ui/js/04-search.js` | Search, project dropdown, filters, ranking, highlighting, Copy as Markdown |
| `ui/js/05-edit.js` | Edit panel |
| `ui/js/06-settings.js` | Settings, shortcut recorder, projects list, export/import |
| `ui/js/07-wiring.js` | Event delegation and keyboard handling |
| `ui/js/08-boot.js` | Startup |
| `packaging/arch/` | `PKGBUILD` and `jot.desktop` for Arch Linux |

The JS files are loaded in name order with plain `<script>` tags and share one global scope.

## Key patterns

- **Render from state.** Change `S` or `UI`, then re-render the current view. Only update the DOM by hand for small live changes, such as a result count or a draft label.
- **Event delegation.** Use `data-act` (click), `data-input`, `data-change` and `data-enter` attributes, handled by the tables in `07-wiring.js`. Don't add listeners to individual elements.
- **Escape everything.** All user text goes through `esc()` before it's put into HTML. URLs are limited to http/https.
- **Saving.**
  - `save()` is debounced by 300 ms and calls the Rust `save_data`.
  - Flush straight away when the window hides and when the app quits.
  - `save_data` writes a `.tmp` file and renames it into place.
  - On the first save of each day it makes a backup, keeping the newest 14.
- **No undo.** Short messages go through `notify()`, a plain line in the current view's footer that fades after ~1.8 s. Every view's footer includes `msgSlot()`; `#announce` reads it out once. Deleting an entry asks first ("Delete? Yes · Cancel") instead.
- **Data fields match Lab Goals.**
  - `kind`, `a`, `b`, `url`, `read` and `t` deliberately have the same names and meanings as the Lab Goals log.
  - Don't rename them.
  - New fields are fine (such as `status`, `updated`, `projectId`).

## Window and hotkey

- The window is created hidden at startup and kept alive, so the hotkey only shows and focuses it. Keep it fast: the target is under 150 ms from keypress to typing.
- After `show()`, call `set_focus()`. If Windows refuses to bring the window to the front (focus-stealing prevention), use the workaround of briefly toggling always-on-top, and record what worked under Gotchas.
- Esc closes the innermost layer first (picker, delete prompt, edit mode, edit panel), and only then hides the window. Clicking away does **not** hide it.
- The window has a fixed size: `resizable` is `false` in `tauri.conf.json`, turned off while chasing typing lag, whose cause wasn't confirmed. The layout must still work down to 520 × 380. The header strip is a drag region. Rust saves `settings.windowBounds` 500 ms after the last `Moved`/`Resized` event (`bounds_changed()`), ignoring the moves Jot makes itself (`ignore_moves()`), and `place_window()` uses it on every show. Off-screen or too-big bounds fall back to the default size on the mouse's monitor.
- If the shortcut can't be registered, say so plainly in Settings and on the tray icon. Never fail silently.

## Design rules (from the owner)

- **Minimalist, matching the Planner and Learning App.**
  - Colours: navy `#2f5d8a` as the accent, a warm off-white `#f6f3ee` background, dark navy `#24364d` for the header strip.
  - Use CSS tokens and re-point them for dark mode. No hard-coded colours in rules.
- **Support light and dark mode.** Both have to look finished.
- **Hover feedback is a background change only.** No movement, shadows or border changes.
- **Keep wording plain.** No jargon: "Fix", not "Resolution". Short labels, sentence case.
- No streaks, reminders, nagging or gamification.

## Gotchas

- **Tab:**
  - It moves between fields as normal.
  - It only switches to Search from an empty Capture form.
  - Ctrl+Tab always switches between Capture and Search.
- **Alt shortcuts:** Alt+I/L/R/N switch the entry type. Make sure Alt on its own doesn't move focus anywhere in the WebView.
- **Drafts:** hiding the window keeps unsaved text. Don't clear the form on hide.
- **Tests:** when testing in development, use a separate data folder so the owner's real `jot.json` is never touched.
  - Debug builds (`cargo tauri dev`) always use `dev-data/` in the project folder (git-ignored).
  - Any build can be pointed elsewhere with `--dev-data <dir>` or the `JOT_DATA_DIR` env var.
  - The "Add 2,000 test entries" button in Settings only appears when a development data folder is in use.
- **Focus:** `show_main()` calls `show()` then `set_focus()`, and if the window still isn't focused it toggles always-on-top off and on and focuses again. Not yet confirmed which of the two is needed on the owner's machine; record the result here.
- **No hide on blur:** clicking away leaves the window showing. If the hotkey is pressed while it's showing but not in front, it's brought forward (`jot:focused`) without changing the view; pressing it again hides it. File dialogs are parented to the window so they appear above it.
- **Shortcut recorder:** while it listens, the current shortcut is unregistered (`pause_hotkey`) so it can be pressed. If the new one can't be registered, the old one is put back.
- **Quit:** the tray's Quit emits `jot:quit`; the UI runs `quitApp()`, which flushes its save and calls `quit_app`. "Quit Jot" in Settings uses the same function, after asking if there's a draft. Rust exits anyway after 3 seconds.
- **Alt+Enter:** handled before the Alt+letter shortcuts and always `preventDefault`ed, so it never switches type or beeps.
- **Single instance:** a dev copy shares the installed app's identifier, so while the installed Jot is running, `cargo tauri dev` just hands over to it and exits. Quit the installed one from the tray first.
- **Linux:** keep OS-specific code behind `cfg!(target_os = …)` in Rust (prefer `cfg!` so the Windows build still type-checks it) or `UI.status.platform` / the `platform-<os>` class on `<html>` in the UI. Don't break the Windows build. Shortcuts are registered as `CommandOrControl+…`; the UI reads keys by `event.code`. `jot --show` (single-instance) is the fallback when a desktop blocks global shortcuts. The Linux build hasn't been compiled from this Windows machine yet: build it on Arch before relying on it.
- **Hints panel:** `settings.showHints`; `toggleHints()` flips the class on the live DOM so it slides. Esc closes it before anything else except Search's project dropdown.
- **Data version:** `DATA_V` (now 3: `settings.windowBounds`, `settings.showHints`; v2's `windowPos` migrates) exists in both `ui/js/02-store.js` and `src-tauri/src/store.rs`. Bump both together. A file with a newer `v` is loaded read-only and never saved over.
- **Edit panel modes:** `UI.edit.mode` is `view` (formatted, what Enter opens) or `edit` (text boxes). Esc steps edit → view → results. Alt+I/L/R/N and Ctrl+P only act in edit mode.
- **Copy:** `copyText()` tries the Clipboard API and falls back to `execCommand('copy')` if that's refused, as it is in some embedded browsers.
- **Browser preview:** opening `ui/index.html` through a static server works without Tauri. `call()` falls back to a stub that uses sessionStorage, for layout work only.

## Checks that run without the window

- `cargo test` in `src-tauri/`: safe saving, daily backups (keep 14), unreadable files and newer-version files.

## Testing

- Work through the acceptance checks in `docs/Requirements.md` after any change that affects them.
- At a minimum, after a change check:
  - the hotkey from another app;
  - capture and save;
  - search with filters;
  - edit, and delete with its confirm step;
  - drag, hide and reopen (position kept), and clicking another window leaves Jot showing;
  - the hints panel (? and F1) and Del in Search;
  - settings;
  - light and dark mode.
- For performance, use the dev-only seed command (2,000 entries) to check that search stays instant.
- Never run tests or seed data against the owner's real data file.
