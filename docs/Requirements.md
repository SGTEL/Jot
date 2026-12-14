# Jot — prototype spec

A tiny Windows desktop app for capturing project knowledge the moment it happens. One global hotkey opens a small pop-up; you log an issue, something you learned, further reading or a note against a project in a few seconds, and the pop-up disappears. The same pop-up searches everything you've captured.

"Jot" is a working name.

## Why it exists

The owner's two biggest gaps when working on projects:

- fixing an issue without writing down the problem or the fix;
- learning something for a project and not writing it down.

Both happen because writing things down costs too much at that moment. Jot's only job is to make capture almost free, and to make old captures easy to find again.

**Design test for every decision:** can the owner capture an entry in under 5 seconds without leaving the keyboard?

## Scope

### In the prototype

- Global hotkey that shows and hides a pop-up window.
- Tray icon; the app keeps running in the background.
- Four entry types: Issue, Learned, Reading, Note.
- Projects (one per entry, last used is the default).
- Instant search with filters.
- Editing, marking issues fixed, marking reading as read, deleting (with a confirm step).
- Settings: hotkey, behaviour after saving, start with Windows, theme, export/import.
- One JSON data file with safe saving and backups.

### Not in the prototype

- Grabbing context automatically (clipboard, active window, selected text).
- Sync, accounts, network access of any kind.
- Markdown rendering or rich text. Entries are stored as plain text; the only display formatting is code (see "Code formatting").
- Images or attachments.
- Direct integration with Lab Goals or the Learning App (export only; see "Export").
- macOS and Linux. Build for Windows; don't do anything that blocks other platforms later.

## Tech

- **Tauri 2**, Rust backend, Windows (WebView2).
- **Frontend: vanilla HTML, CSS and JS.** No framework, no bundler, no npm runtime dependencies, no CDN. `frontendDist` points straight at the `ui/` folder.
- Use the Tauri CLI through Cargo (`cargo install tauri-cli`, then `cargo tauri dev` / `cargo tauri build`) so Node isn't needed. If a plugin's JS API would need npm, call it through `window.__TAURI__` (set `app.withGlobalTauri: true`) or wrap it in a Rust command instead.
- Plugins:
  - `tauri-plugin-global-shortcut`: the hotkey.
  - `tauri-plugin-single-instance`: launching again just shows the existing window.
  - `tauri-plugin-autostart`: the "Start with Windows" setting.
  - `tauri-plugin-opener`: opens reading links in the default browser.
  - `tauri-plugin-dialog`: file pickers for export and import.
  - Tray icon via Tauri's built-in `tray-icon` feature.
- File reading and writing happen in **Rust commands** (`load_data`, `save_data`, `export_file`, `import_file`), not through the fs plugin, so the safe-save logic lives in one place.

### Suggested layout

```
jot/
  src-tauri/
    src/main.rs        app setup, tray, hotkey, window show/hide
    src/store.rs       load, save, backups, unreadable-file handling
    tauri.conf.json
    capabilities/      minimal permissions
    icons/
  ui/
    index.html
    app.css
    js/01-core.js      helpers: esc(), ids, debounce, dates
    js/02-store.js     state, normalize(), save queue, notification
    js/03-capture.js
    js/04-search.js
    js/05-edit.js
    js/06-settings.js
    js/07-wiring.js    event delegation, keyboard
    js/08-boot.js
  docs/Requirements.md (this file)
  CLAUDE.md
```

Follow the Learning App's patterns: one global state object `S`, a transient `UI` object, render-from-state, and event delegation with `data-act` / `data-input` / `data-change` attributes. No per-element listeners.

## The window

- Frameless, rounded corners, a thin border, about **640 × 440 px**. Not resizable or maximisable.
- Always on top while visible. Not shown in the taskbar.
- **Position:**
  - The header strip is a drag region (`data-tauri-drag-region`); the buttons in it stay clickable. Double-clicking the strip does nothing.
  - When a drag ends, the position is saved in `settings.windowPos` (`{x, y}`, physical pixels) and used every time the window is shown, including after a restart.
  - With no saved position, the window is centred on the monitor the mouse is on.
  - If the saved position is off every connected monitor (e.g. a monitor was unplugged), the window is centred on the mouse's monitor and the saved position is cleared.
  - Settings has "Reset window position".
- **Created hidden at startup and kept alive.** The hotkey only shows and focuses it, so it appears instantly (target: under 150 ms from keypress to typing).
- Showing it puts the cursor straight in the main text field of the Capture view.
- It hides only when you:
  - press Esc (Esc first closes any open picker, delete prompt or edit panel, then hides);
  - press the hotkey while Jot is in front;
  - save with Enter, Ctrl+Enter or the Save button, when "Hide after saving" is on.
- Clicking another window doesn't hide it: it stays showing, on top. Pressing the hotkey then brings it forward without changing what's open; pressing it again hides it.
- Hiding doesn't clear an unsaved capture. If you hide it mid-entry, the text is still there next time, with a small "Draft" label. A draft is kept until it's saved or cleared (Ctrl+Backspace on an empty field, or a "Clear" button).
- Windows focus-stealing: after `show()`, call `set_focus()`. If Windows still won't bring it to the front, add the usual workaround (briefly toggling always-on-top) and note it in `CLAUDE.md`.

### Hotkey

- Default: **Ctrl+Alt+Space**. Changeable in Settings with a "press the new shortcut" recorder.
- If registering the shortcut fails (another app has it), show the tray icon with a warning dot, open Settings at startup, and say plainly: "Ctrl+Alt+Space is already used by another app. Choose a different shortcut."

### Tray

Left-click opens the pop-up. The right-click menu:

- Open Jot
- Settings
- Start with Windows ✓
- Quit

## Data

Stored in one file: `%APPDATA%\<identifier>\jot.json`. Settings live in the same file.

```json
{
  "v": 2,
  "projects": [
    { "id": "p-k3j9x", "name": "Homelab", "archived": false, "created": 1765700000000 }
  ],
  "entries": [
    {
      "id": "e-8f2ka",
      "projectId": "p-k3j9x",
      "kind": "issue",
      "a": "Proxmox web UI unreachable after changing bridge",
      "b": "vmbr0 had the wrong gateway; fixed in /etc/network/interfaces and ran ifreload -a",
      "url": "",
      "status": "fixed",
      "read": false,
      "t": 1765700000000,
      "updated": 1765703600000
    }
  ],
  "settings": {
    "hotkey": "Ctrl+Alt+Space",
    "hideAfterSave": true,
    "theme": "auto",
    "lastProjectId": "p-k3j9x",
    "lastKind": "issue",
    "windowPos": { "x": 1200, "y": 300 }
  }
}
```

### What the fields mean, by type

The field names deliberately match the Lab Goals log (`kind`, `a`, `b`, `url`, `read`, `t`) so entries can be moved into Lab Goals later without remapping.

| Type | `kind` | `a` (main line, required) | `b` (optional, multi-line) | Other |
|---|---|---|---|---|
| Issue | `issue` | The problem | The fix | `status`: `open` or `fixed` |
| Learned | `learn` | What you learned, in one line | Detail, commands, why it matters | |
| Reading | `read` | Title or what it is | Why it's worth reading, notes | `url` (http/https only), `read`: true/false |
| Note | `note` | The note | More detail | |

**Rules:**

- An Issue saved with an empty fix is `open`. Adding a fix later sets it to `fixed` automatically. It can also be marked fixed without a fix ("Mark fixed" in the edit panel) or reopened.
- Ids match `[\w-]{1,64}`. Generate them as `e-` or `p-` plus random base36.
- `normalize()` runs on load and on import:
  - drops entries with an unknown `kind` or an empty `a`;
  - repairs missing fields with defaults;
  - points entries whose project is missing to an auto-created "Unsorted" project;
  - rejects bad ids;
  - limits `url` to http/https, otherwise clears it.
- Every piece of user text goes through `esc()` before it's put into HTML.

### Safe saving

- The UI calls `save()`; it's debounced by 300 ms, then calls the Rust `save_data`. Flush immediately when the window hides and when the app quits.
- `save_data` writes to `jot.json.tmp`, flushes, then renames over `jot.json` (an atomic replace).
- **Backups:** on the first save of each day, copy the previous `jot.json` to `backups/jot-YYYY-MM-DD.json`. Keep the newest 14.
- **Unreadable file:** if `jot.json` can't be parsed, rename it to `jot.unreadable-<timestamp>.json`, start with empty data, and show a banner on next open: "Your data file couldn't be read. It's been kept as jot.unreadable-…json and nothing was overwritten." Never overwrite unreadable data.

## Capture view

Top to bottom:

1. **Project chip**: "Homelab ▾". Defaults to the last used project.
   - **Ctrl+P** or a click opens a small picker: type to filter, arrow keys and Enter to choose.
   - The last row is "+ New project "<typed text>"". It creates the project and selects it in one step.
   - Archived projects don't appear in the picker.
2. **Type pills**: Issue · Learned · Reading · Note.
   - Defaults to the last used type.
   - Switch with **Alt+I / Alt+L / Alt+R / Alt+N** or a click.
   - Only the field labels and placeholders change; the text already typed stays.
3. **Main line** (single line, required). The placeholder depends on the type:
   - Issue: "What's wrong?"
   - Learned: "What did you learn?"
   - Reading: "What is it?"
   - Note: "Note"
4. **URL field**: only for Reading. A pasted URL is checked (http/https).
5. **Second field** (multi-line, optional, grows up to about 6 lines and then scrolls). The label depends on the type:
   - Issue: "Fix (leave empty if it's still open)"
   - Learned: "Detail"
   - Reading: "Why read it"
   - Note: "More"
6. **Footer**: a "Save" button, and two hint lines: `Enter save · Alt+Enter save and add another · Ctrl+P project · Alt+I/L/R/N type · Ctrl+Tab search` and "Use `backticks` for commands, ``` for blocks".

### Keys

- **Enter** in the main line or URL field saves.
- In the second field, **Enter** adds a new line; **Ctrl+Enter** saves from anywhere.
- **Alt+Enter** saves from any field and never hides the window, whatever "Hide after saving" is set to. The form clears, the project and type stay, and the cursor goes back to the main line for the next entry. It doesn't trigger the Alt+I/L/R/N shortcuts or a system beep.
- **Tab / Shift+Tab** move between fields as normal.
- **Tab in an empty main line, with the rest of the form empty,** switches to Search. Typing then continues in the search box.
- **Ctrl+Tab** always switches between Capture and Search.
- Saving with an empty main line does nothing except shake the field briefly and put the cursor in it.

### After saving

- The form clears. The project and type stay as they were.
- If "Hide after saving" is on (and it wasn't Alt+Enter), the window hides straight away, with no notification.
- Otherwise a notification shows: "Saved · Homelab · Issue (open)".

## Notifications

There's no undo. Short messages use one quiet notification:

- A compact pill in the bottom-right corner of the window, above the footer.
- Small muted text with a small tick icon, on a slightly raised background token. No buttons, no border colour, no shadow.
- Fades in, stays about 1.8 s, then fades out. Errors (e.g. "Couldn't copy to the clipboard") stay about 4 s, in the danger colour, without the tick.
- A new one replaces the old one rather than stacking.
- Short wording: "Saved · Homelab · Issue (open)", "Fix added", "Marked fixed", "Reopened", "Marked read", "Changes saved", "Deleted", "Shortcut changed to Ctrl+Shift+J", "Window position reset", "Exported 12 entries", "Added 12, updated 3, skipped 40".
- Used for capture, the edit panel, Settings and import/export. Problems that need attention (an unreadable data file, saving failing, the shortcut not registering) stay as banners.

## Search view

- One search box at the top, with the cursor in it.
- **Filter row:**
  - **Project:** current / all. Default: current project.
  - **Type chips:** Issue, Learned, Reading, Note. None selected means all types.
  - **Open issues only:** a toggle.
  - **Unread only:** a toggle, shown when Reading is selected.
  - **Include archived projects:** a toggle, hidden behind "More".
- Results update as you type (debounced by about 80 ms).
- **Matching:**
  - Case-insensitive.
  - Every word typed must appear somewhere in `a`, `b`, `url` or the project name.
  - Words in quotes match as a phrase.
  - Matched words are highlighted, using a background tint only.
- **Order:**
  - With no search text: open issues for the current project first, then everything else, newest first (show at most 50).
  - With search text: entries with matches in `a` come before matches in `b` only; within each group, newest first.
- **Each result row:** a type icon, the main line (one line, cut off with an ellipsis), the first line of `b` in muted text, then the project name and a relative date ("3 days ago"). An open Issue has an "Open" badge; unread Reading has "Unread".
- **Keys:**
  - ↑ / ↓ move through the results.
  - Enter opens the selected entry in the edit panel.
  - Ctrl+Enter, on a Reading entry, opens its URL in the browser.
  - **Tab** or **Shift+Tab** in the search box goes back to Capture, with the cursor in the main line. Unsaved Capture text is still there. The filter chips are reached by mouse.
  - Ctrl+Tab also switches either way.
- **Footer hint:** `↑↓ move · Enter open · Ctrl+Enter open link · Tab capture`.
- **Empty results:** "Nothing matches "<text>"." with a button: "Capture it as a new Note" (Ctrl+Enter). It switches to Capture with the search text filled into the main line.

### Edit panel

Opens over the search results, in the same window. It has two modes.

**View mode** (what Enter opens):

- Shows the type, badge, project and dates, then `a` and `b` with code formatting (see "Code formatting"), with any search words highlighted.
- Buttons, depending on the type:
  - Issue: "Mark fixed" or "Reopen".
  - Reading: "Mark read" or "Mark unread", and "Open link".
- An "Edit" button and a bin icon.
- **E** or **Enter** switches to edit mode with the cursor at the end of the second field. Clicking the main line or the second field also switches, with the cursor in that field; a click that ends a text selection doesn't.
- Ctrl+Enter on a Reading entry opens its link.
- Esc or the back arrow returns to the results, with the same scroll position and selection.

**Edit mode:**

- All fields are editable as plain text: project, type, `a`, `url`, `b`. The footer shows the code hint.
- Changes save automatically (through `save()`); `updated` is set.
- Esc, Ctrl+Enter or the back arrow returns to view mode.

**Both modes:**

- **Delete:** the bin icon asks first, without a dialog: it turns into "Delete? Yes · Cancel". Enter or a click on Yes deletes (notification "Deleted"); Esc or Cancel goes back.
- Leaving the panel after changes shows the "Changes saved" notification.

## Code formatting

Display only. Entries stay plain text in `jot.json`; nothing about the stored data changes.

- ```` ```label ```` on its own line starts a **code block**, and a line of ```` ``` ```` ends it. An unclosed block runs to the end of the text.
  - Text after the opening fence is a label for where the commands were run (e.g. ```` ```pve1:/etc/network ````). It shows as a small muted tag at the top-left of the block.
  - Blocks use a monospace font, the code background and border tokens, keep whitespace and line breaks, and scroll sideways rather than wrapping.
  - Each block has a **Copy** button (top-right) that copies the raw block text, without the label or the fences, and shows "Copied" briefly.
- `` `text` `` is **inline code**: monospace, a light tinted background, rounded.
- Nothing else from Markdown.
- **Where it applies:**
  - Edit panel view mode: `a` (inline code only) and `b` (blocks and inline code).
  - Search result rows: `a` and the one-line preview of `b` get inline code styling only. A preview that starts inside a code block shows the block's first command line in monospace.
  - The text boxes in Capture and edit mode stay plain.
- **Safety:** the text is split into plain pieces first. Every piece goes through `esc()` before any markup is added. Search highlighting is applied to each piece, so it works inside code and never breaks the markup.

## Settings

Opened from the tray, or with a gear icon in the window corner. It's another view in the same window.

- **Shortcut:** the recorder ("Press the new shortcut…"), validated, then re-registered straight away.
- **Hide after saving:** on/off. (Alt+Enter never hides.)
- **Window position:** "Reset window position" forgets the dragged position and centres the window on the mouse's monitor.
- **Start with Windows:** on/off.
- **Theme:** auto / light / dark.
- **Projects:** a list where you can rename, archive or unarchive, and delete. Delete is only allowed for a project with no entries; otherwise the button says "Archive instead".
- Settings and import/export results show as notifications.
- **Data:**
  - **Export:** the whole file, or one project. The export file includes `exportInfo: { app: "jot", scope, date }`.
  - **Import:** merges by id. An existing id is skipped unless the imported `updated` is newer. Show a summary when done: "Added 12, updated 3, skipped 40."
  - **Open data folder.**
- **About:** version number, and where the data file is.

## Visual style

Match the rest of the suite (Planner, Learning App).

- **Colours:** navy accent `#2f5d8a`, warm off-white `#f6f3ee` background, dark navy `#24364d` for the window header strip. Define CSS tokens and re-point them for dark mode; no hard-coded colours in rules.
- **Type icons:** simple line icons.
  - Issue: a warning triangle. Its colour is amber when open and green when fixed.
  - Learned: a lightbulb.
  - Reading: a book.
  - Note: a note.
- **Hover feedback is a background change only.** No movement, shadows or border changes.
- System font, 14 px body text.
- Plain wording throughout, no jargon: "Fix", not "Resolution"; "Further reading" only where space allows, otherwise "Reading".
- Light and dark mode both have to look finished.

## Acceptance checks

1. With another app focused, Ctrl+Alt+Space shows Jot with the cursor in the main line, ready to type.
2. Type "DNS not resolving on pihole", press Enter: the entry is saved as an open Issue in the last used project, and the window hides straight away.
3. Hotkey, Alt+L, type a line, Tab to Detail, type two lines, Ctrl+Enter: saved as Learned with a multi-line detail.
4. Ctrl+P, type "Net", choose "+ New project "Net"": the project is created and selected; the next save goes to it.
5. Hotkey, Tab: Search opens and shows the open issue from step 2 first.
6. Search "pihole": the entry is found and "pihole" is highlighted. Enter opens it, E, type a fix; it becomes Fixed and the "Open" badge disappears.
7. Open an entry, click the bin: it turns into "Delete? Yes · Cancel". Esc keeps the entry; bin then Enter deletes it, and "Deleted" shows. Ctrl+Z does nothing.
8. Hide the window halfway through typing, reopen it: the draft is still there with the "Draft" label.
9. Change the shortcut to Ctrl+Shift+J: the new one works and the old one doesn't.
10. Quit from the tray and restart: all data is still there. Corrupt `jot.json` by hand and restart: the banner appears, the unreadable file is kept, and the app works.
11. Export one project and import it into a fresh install: the entries match field for field.
12. Light and dark mode: every view is readable, and nothing is hard-coded.
13. With 2,000 entries (add a dev-only seed command), search results update without visible lag.
14. A command containing `< > & "` displays exactly as typed, in a block, inline, and in a result preview.
15. A labelled block shows its tag, and Copy puts just the commands on the clipboard (no label, no fences).
16. Searching "ifreload" finds an entry where it only appears inside a code block, and highlights it there.
17. Show Jot, then click another window: Jot stays showing, on top. The hotkey brings it forward; pressing it again hides it.
18. Drag Jot by the header strip, hide it, reopen it: it opens where it was left. Quit and restart: still there. Double-clicking the strip doesn't maximise it. "Reset window position" centres it again.
19. With a saved position on a second monitor, unplug that monitor and show Jot: it's centred on the mouse's monitor and the saved position is cleared.
20. Alt+Enter three times in a row (typing a new line each time): three entries are saved, the window stays open, the project and type stay, the cursor is back in the main line, and no type shortcut or beep fires.
21. Type a draft, Ctrl+Tab to Search, then Tab: back in Capture with the draft and the cursor in the main line. The same with Shift+Tab.
22. Notifications: a small pill bottom-right, fades out after about 1.8 s, a new one replaces the old; readable in light and dark mode.

## Notes for later (don't build)

- Feeding entries into Lab Goals (the fields already match its log) and into the Learning App.
- Becoming the capture module of the combined suite app.
- Context grabbing (clipboard, active window title).

## Implementation notes (prototype)

Choices made where the spec left room. Change them here if they change in the code.

- Showing a hidden window always opens Capture (or Settings, from the tray). An open edit panel is closed.
- Esc in Settings hides the window, like any other view.
- The "Draft" label sits in the header strip. It appears once the window has been hidden with unsaved text.
- Saving with no project chosen puts the entry in "Unsorted".
- In Search, Alt+I/L/R/N toggle the type filter chips instead of switching type.
- In the edit panel, an empty main line isn't saved (the last text is kept), and a link that isn't http/https isn't saved until fixed.
- In the edit panel, adding a fix auto-marks an issue fixed only when the fix goes from empty to filled, so Reopen sticks.
- Ctrl+Enter in edit mode goes back to view mode; in view mode it opens a Reading link, otherwise goes back to the results.
- Search with text shows at most 200 results; without text, 50.
- The shortcut must include Ctrl, Alt or Win, with a letter, number, F-key or Space.
- Projects with entries show only "Archive instead"; Delete appears only for empty projects, and deletes straight away (there's nothing in it to lose).
- Importing an "Unsorted" project joins the existing "Unsorted" project rather than adding a second.
- The draft lives in memory only: quitting the app loses an unsaved draft.
