# Jot

**Press a key, write down what you just fixed or learned, and get back to work.**

Jot is a tiny desktop pop-up for capturing project knowledge as it happens. A global shortcut opens it from anywhere. You log an **issue**, something you **learned**, some **reading**, or a **note** against a project in a few seconds, and it gets out of the way. The same window searches everything you've captured, so the fix you found three months ago is one shortcut away.

- Works offline. No accounts, no sync, no tracking.
- Your data is one JSON file on your own machine, with daily backups.
- Built with [Tauri 2](https://tauri.app) and plain HTML, CSS and JavaScript.

> **Status: prototype.** It's built and used daily on Windows. The Linux (Arch) steps below are written but **haven't been tested yet**. If something doesn't work, please open an issue with the error output.

---

## Using Jot

### Entry types

| Type | Main line | Second field |
|---|---|---|
| **Issue** | What's wrong? | The fix. Leave it empty and the issue stays **open**. |
| **Learned** | What you learned | Detail, commands, why it matters |
| **Reading** | What it is, plus a link | Why it's worth reading |
| **Note** | The note | More detail |

Every entry belongs to a project. Jot remembers the last project and type you used, so most of the time you just type and press Enter.

### Commands and code

Wrap commands in backticks, like `` `ifreload -a` ``. Use triple backticks for a block. Any text after the opening backticks becomes a label showing where the commands were run:

````
```pve1:/etc/network
nano interfaces
ifreload -a
```
````

Code blocks get a **Copy** button when you view the entry.

### Keyboard

Press **F1**, or click **?** in the bottom-right corner, to show the keys for the view you're in.

**Capture**

| Keys | Action |
|---|---|
| `Ctrl+Alt+Space` | Show or hide Jot (changeable in Settings) |
| `Enter` | Save (the window hides, if that's switched on) |
| `Alt+Enter` | Save and keep the window open for another entry |
| `Ctrl+Enter` | Save from any field |
| `Alt+I` / `Alt+L` / `Alt+R` / `Alt+N` | Issue / Learned / Reading / Note |
| `Ctrl+P` | Change project (type to filter, or create a new one) |
| `Ctrl+Tab` | Switch to Search (or `Tab` from an empty form) |
| `Ctrl+Backspace` | Clear the form (in an empty field) |
| `Esc` | Close the open panel, then hide the window |

**Search**

| Keys | Action |
|---|---|
| `↑` `↓` | Move through results |
| `Enter` | Open the entry |
| `Ctrl+Enter` | Open a Reading link in your browser |
| `Delete` | Delete the selected entry (asks first) |
| `Alt+I` / `Alt+L` / `Alt+R` / `Alt+N` | Filter by type |
| `Ctrl+P` | Search the current project or all projects |
| `Ctrl+Shift+C` | Copy all the results as Markdown |
| `Tab` or `Ctrl+Tab` | Back to Capture |

**Copy as Markdown**, at the bottom of Search, copies every entry matching your search and filters, ready to paste into notes, a document or an AI chat.

You can drag the window by its top strip, and it remembers its position.

Jot keeps running in the background. To stop it, use **Settings → Quit Jot**, or **Quit** in the tray menu.

### Where your data lives

| OS | Location |
|---|---|
| Windows | `%APPDATA%\com.suite.jot\jot.json` |
| Linux | `~/.local/share/com.suite.jot/jot.json` |

**Settings → Data → Open data folder** takes you there.

- Daily backups are kept in `backups/` next to the data file (the newest 14).
- If the file is ever unreadable, Jot keeps it as `jot.unreadable-<time>.json` and never overwrites it.
- **Settings → Data** can export all your data or one project, and import it again.

---

## Building on Windows

1. Install Rust from [rustup.rs](https://rustup.rs) (choose the default MSVC setup; it installs the Visual Studio C++ build tools if needed).
2. WebView2 is already part of Windows 10 and 11.
3. Install the Tauri command-line tool:
   ```powershell
   cargo install tauri-cli --version "^2" --locked
   ```
4. From the project folder:
   ```powershell
   cargo tauri dev      # run it while developing
   cargo tauri build    # build an installer into src-tauri\target\release\bundle\
   ```

No Node.js or npm is needed.

While developing:

- Quit the installed Jot from its tray menu first. Only one copy runs at a time, so `cargo tauri dev` would just open the installed one.
- `cargo tauri dev` keeps its data in `dev-data/` in the project folder, never in your real data file.
- `cargo test` in `src-tauri/` checks saving, backups and unreadable files.

---

## Building and installing on Arch Linux

### 1. Install the build tools and libraries

```bash
sudo pacman -Syu
sudo pacman -S --needed webkit2gtk-4.1 base-devel curl wget file openssl \
  appmenu-gtk-module libayatana-appindicator librsvg xdotool rustup
rustup default stable
```

This is based on Tauri's own Linux prerequisites, plus `rustup`. `libayatana-appindicator` gives Jot its tray icon.

- If you already have the `rust` package installed, keep it and skip the `rustup` lines.

### 2. Option A: install it as a package (recommended)

The repo includes a `PKGBUILD` that builds Jot and installs it system-wide:

```bash
git clone https://github.com/SGTEL/Jot.git jot
cd jot/packaging/arch
makepkg -si
```

This installs:
- `/usr/bin/jot`, the program;
- a launcher entry, so Jot appears in your app menu;
- the icons.

To remove it later: `sudo pacman -R jot`.

### 2. Option B: build and run it yourself

```bash
cargo install tauri-cli --version "^2" --locked
git clone https://github.com/SGTEL/Jot.git jot
cd jot
cargo tauri dev                 # run it while developing
cargo tauri build --no-bundle   # just build the program
./src-tauri/target/release/jot  # run it
```

Keep `--no-bundle`: the only installer set up is the Windows one.

### 3. Set up the shortcut

**On X11**, Jot's own shortcut (`Ctrl+Alt+Space`) should just work.

**On Wayland**, which is the default for KDE Plasma, GNOME, Hyprland and Sway, apps usually aren't allowed to grab global shortcuts. Jot will tell you this in Settings. The fix: make a shortcut in your desktop's own settings that runs:

```bash
jot --show
```

If Jot is already running, this opens its window. If it isn't, it starts Jot. (With Option B, use the full path to the program instead of `jot`.)

| Desktop | Where to add it |
|---|---|
| **KDE Plasma** | System Settings → Keyboard → Shortcuts → **Add New** → *Command or Script* → `jot --show` → set `Ctrl+Alt+Space` |
| **GNOME** | Settings → Keyboard → **View and Customise Shortcuts** → Custom Shortcuts → **+** → command `jot --show` |
| **Hyprland** | Add to `~/.config/hypr/hyprland.conf`: `bind = CTRL ALT, SPACE, exec, jot --show`. To keep it floating: `windowrulev2 = float, title:^(Jot)$` |
| **Sway** | Add to `~/.config/sway/config`: `bindsym Ctrl+Mod1+space exec jot --show` |

You can turn on **Start at login** in Jot's Settings, so it's always running in the background.

### 4. Tray icon

- **KDE:** works out of the box.
- **GNOME:** needs the **AppIndicator and KStatusNotifierItem Support** extension.
- **Hyprland / Sway:** needs a bar with a tray, e.g. Waybar with the `tray` module.

On many Linux desktops, clicking the tray icon only opens its menu. Use **Open Jot** in that menu. With no tray at all, you can still stop Jot from **Settings → Quit Jot**.

### Troubleshooting on Linux

| Problem | Try |
|---|---|
| The build fails mentioning `webkit2gtk-4.1` or `javascriptcoregtk-4.1` | Check step 1 ran fully: `pacman -Q webkit2gtk-4.1` |
| The window is blank or white (common on NVIDIA) | Run `WEBKIT_DISABLE_DMABUF_RENDERER=1 jot`. If that fixes it, add the variable to your shortcut or launcher. |
| A black edge around the window | This shouldn't happen: on Linux, Jot uses square corners and no transparency. Please report it. |
| The shortcut does nothing | You're probably on Wayland: set up `jot --show` as in step 3. Check `echo $XDG_SESSION_TYPE` |
| No tray icon | See step 4. Jot still works through the shortcut. |

---

## Project layout

```
src-tauri/        Rust: window, tray, shortcut, saving and loading
ui/               The interface: index.html, app.css, js/ (loaded in name order)
packaging/arch/   PKGBUILD for Arch Linux
docs/             Requirements.md, the full behaviour spec and acceptance checks
CLAUDE.md         Notes for AI-assisted development
```

## Feedback

This is a personal prototype shared with friends. Issues and suggestions are welcome, especially anything Linux-specific, since that side hasn't been tested yet.
