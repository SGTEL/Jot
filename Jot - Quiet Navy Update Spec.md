# Jot: Quiet Navy update

A design refresh plus four behaviour changes. The owner has already chosen the design from mock-ups, so build it as described here and don't present options again.

Mock-ups: https://claude.ai/artifact/HfPv9TdKme9CGfz8kUMyBA ("Quiet Navy B", and option B on "Toast options"). They're a guide to look and spacing. Where they and this spec disagree, follow this spec.

`CLAUDE.md` still applies in full: vanilla JS, no CDN, no network, CSS tokens only, hover feedback is a background change only, plain wording, light and dark mode both finished, and don't commit.

## Summary of changes

1. **Visual refresh ("Quiet Navy B")** for the header, Capture and Search.
2. **Search filters on one row**, with the project choice moved inside the search box.
3. **Open issues and Include archived are always visible**, with no "More" link.
4. **New notification style** (a plain line in the footer) to replace the current toast.
5. **Quit Jot from Settings.**
6. **Copy search results as Markdown.**

No change to the stored data shape, so `DATA_V` stays as it is.

---

## 1. Visual refresh

### Tokens

Keep the existing token names and dark-mode re-pointing in `app.css`. Changes:

| Token | Light | Dark | Why |
|---|---|---|---|
| `--amber` | `#a8681a` | `#e2a649` (unchanged) | The light value needs more contrast on the off-white for the "Open" badge text |
| `--header-active` | `rgba(255,255,255,0.14)` | `rgba(255,255,255,0.10)` | Slightly softer selected tab |

All other colours stay the same: navy accent `#2f5d8a`, background `#f6f3ee`, header `#24364d`, and so on.

### Font

- Use **Inter** (weights 400, 500, 600) as the UI font, falling back to `system-ui, "Segoe UI", sans-serif`.
- It must be a **local file** in `ui/fonts/` (for example `InterVariable.woff2`, loaded with `@font-face`), never a CDN. Inter is under the SIL Open Font License, so add its `OFL.txt` next to it.
- If you can't get the font file, stop and ask the owner to add it. Don't fetch it at runtime. The layout must still work with the fallback stack.
- Code stays in the existing `--mono` stack.

### Header strip

- Height **34 px** (down from 38). Same contents: "Jot", the Capture and Search tabs, the Draft tag and the settings gear.
- Tabs: 3 px 10 px padding, 5 px radius. The selected tab gets `--header-active` and `--header-text`; the others use `--header-muted`.

## 2. Capture view

Same elements, same order, same keys. Only the look changes.

- **Project chip** (left): a rounded pill (`--surface-2`, radius 999 px), "Homelab ▾". The behaviour is unchanged.
- **Type picker** (right-aligned on the same row): four buttons, each a **14 px type icon plus the label** with its Alt letter underlined: Issue, Learned, Reading, Note.
  - Selected: `--accent-soft` background, `--accent` text and icon. Others: transparent, `--muted`.
  - **Bug to avoid:** in the mock-up the underlined letter split from the rest of the word ("I ssue") because the button is a flex container with a `gap`, which made `<u>` and the text separate flex items. The button's content must be exactly two children, the icon and **one** `<span>` holding the whole label (`kindLabel()` already returns a single `<span>`; keep it that way and don't put the `<u>` directly in the flex container). Check all four labels at 100% and 150% zoom.
- **Main line**: no box. Transparent background, 17 px, weight 500, a 1 px `--border` bottom border, and 6 px 0 10 px padding. On focus the bottom border becomes `--accent`. Placeholders are unchanged.
- **URL field** (Reading only): the same underline style at 14 px. The error state turns the underline `--danger` and keeps the existing error line.
- **Second field**: the label stays above it (12 px, `--muted`). The textarea has no border and a transparent background, 14 px / 1.55, and still fills the space down to the footer. **When it has focus, its label turns `--accent`**, so it's clear where you're typing.
- **Footer**: Save (accent, 6 px radius, 7 px 15 px padding), Clear (link style, only when there's a draft), then the notification slot (see section 4), with the round "?" button (24 px) on the right.

## 3. Search view

### Search box

- One box: `--surface` background, 1 px border, 6 px radius. On focus: `--accent` border plus a 3 px `--accent-soft` ring.
- Inside it, from left to right: the **project dropdown**, the search icon, then the input.

### Project dropdown (replaces the current/all segment)

- A small button inside the left of the search box: `--surface-2` background, 4 px radius, 12.5 px text. It shows the current project's name followed by "▾", or "All projects".
- Clicking it, or **Ctrl+P while in Search**, opens a small list with two items: the current project's name and "All projects". ↑/↓ and Enter choose; Esc or a click outside closes it.
  - Esc closes the dropdown before anything else (innermost layer first), as the Capture project picker does.
  - After choosing, focus goes back to the search input.
- If there's no current project (none chosen, or it's archived), the first item reads "Current project" and is disabled, and the scope is All.
- Default and behaviour are the same as the current segment (`UI.search.scope` is `current` or `all`). This only moves and restyles it.

### Filter row (one row)

In this order:

1. **Type filters, icon only**: four 28 × 24 px buttons showing the type icons.
   - `aria-label` and `title` give the name and key, e.g. "Issue (Alt+I)".
   - On: `--accent-soft` background and `--accent` icon. Off: `--muted` icon. Alt+I/L/R/N still toggle them.
2. A thin separator.
3. **Checkboxes, always visible:**
   - "Open issues" (the existing `openOnly`).
   - "Include archived" (the existing `archived`).
   - "Unread" appears after them only while the Reading filter is on, as now.
   - Style: a 14 px square with a 1.5 px `--muted` border. When ticked: `--accent` fill with a white tick, and the label turns `--text`.
   - Use real `<button aria-pressed>` (as the current `.toggle` does) or a real checkbox, either way through `data-act`.
4. The **count** ("4 entries"), pushed to the right.

Remove the "More" link, `UI.search.more` and the `more` action in `07-wiring.js`.

The row may wrap at narrow window widths (the minimum is 520 px). When it does, the count stays at the end of the last line and nothing overlaps.

### Results

The structure is unchanged: a coloured type icon, the main line with highlights, the Open and Unread badges, "Homelab · 12 days ago", and the preview line. The selected row uses `--accent-soft`.

The footer holds the notification slot on the left and "?" on the right.

## 4. Notifications: footer line

The current toast (a muted pill floating bottom-right) is replaced by a plain line of text in the footer.

- No box, no background and no overlay. The message sits in the footer of the current view: in Capture after Save/Clear, and in Search on the left, with the copy button and "?" on the right.
- 12.5 px, `--muted`, with a 13 px tick icon in `--green` before it.
- Errors: `--danger` text with no tick, shown for about 4 s.
- It fades in and out (opacity only, about 0.2 s), stays about 1.8 s, and a new message replaces the old one, as now.
- **Views without a footer:**
  - The edit panel uses its existing `.edit-foot`.
  - Settings gets a slim footer row (same padding as the Search footer) that holds only the message slot.
- Keep `role="status"` and `aria-live="polite"` on the slot. If each view renders its own slot, make sure screen readers still announce each message once.
- The wording is unchanged ("Saved · Homelab · Issue (open)", "Deleted", and so on). Long messages are cut off with an ellipsis rather than wrapping.
- When "Hide after saving" is on, the window still hides with no message.
- Remove the old `.toast` element and its styles once nothing uses them.

## 5. Quit Jot from Settings

Today the only way to stop Jot is the tray's Quit, and on some Linux desktops there's no tray icon.

- Add an **"App"** section to Settings, just above About, with:
  - A button: **"Quit Jot"** (normal `.btn`, not the danger style).
  - Small muted text under it: "Stops Jot running in the background. The shortcut won't open it until you start Jot again."
- **What it does:** exactly what the tray's Quit does now (`jot:quit` → `flush()` → `call('quit_app')`). Reuse that code path rather than copying it, for example by moving it into one `quitApp()` function that both use.
- **Unsaved draft:** drafts live in memory only, so if `hasDraft()` is true, ask on the button's row first: "Your draft will be lost. Quit anyway? Quit · Cancel". Enter or Quit confirms; Esc or Cancel keeps Jot running.
- No new keyboard shortcut.

## 6. Copy search results as Markdown

A button that copies every entry matching the current search and filters to the clipboard as Markdown, for pasting into notes, documents or an AI chat.

### Control

- A button in the **Search footer**, to the left of "?": a copy icon plus "Copy as Markdown" (`.btn.small`). Add a `copy` line icon to `ICON` in `01-core.js` (two overlapping rounded squares, in the same style as the others).
- **Ctrl+Shift+C** in Search does the same. Don't catch it while text is selected in the search box; plain Ctrl+C there still copies the selected text.
- The button is disabled when there are no results. Add "Ctrl+Shift+C copy as Markdown" to the Search key hints.

### What it copies

- **Every entry that matches**, in the same order as the results, not just the rows on screen. The results list is capped at 50 or 200 rows, so `runSearch()` must keep the full sorted match list (for example `UI.search.all`) as well as the sliced `results`.
- Then `copyText()` the Markdown and show a notification: "Copied 4 entries as Markdown" ("Copied 1 entry as Markdown" for one). If copying fails: "Couldn't copy to the clipboard" as an error.
- No confirm step, even for large sets. The notification gives the count.

### Format

~~~~markdown
# Jot: "bridge" · Homelab · 4 entries

## Proxmox web UI unreachable after changing bridge
_Issue · fixed · Homelab · 3 Dec 2026_

**Fix:** vmbr0 had the wrong gateway; fixed in `/etc/network/interfaces`

```pve1:/etc/network
ifreload -a
```

## Bridge loses DHCP lease after host reboot
_Issue · open · Homelab · 2 Dec 2026_

_No fix yet._

## Linux bridge vs Open vSwitch on Proxmox
_Reading · unread · Homelab · 21 Nov 2026_

<https://pve.proxmox.com/wiki/Network_Configuration>

Worth reading before the next network change.
~~~~

Rules:

- **Top heading:** `# Jot: ` then the search text in quotes (left out if the box is empty), then the scope (the project name, or "All projects"), then any active filters in plain words ("Issues, Reading", "open issues only", "unread only", "including archived"), then the count. Join the parts with " · ".
- **Each entry:**
  - `## ` + the main line (`a`), trimmed and on one line.
  - An italic metadata line: type label, then the status where it applies (Issue "open"/"fixed"; Reading "unread"/"read"), the project name, and the created date as an absolute date ("3 Dec 2026"), joined with " · ".
  - Reading only: the URL on its own line in angle brackets.
  - The body (`b`) exactly as typed, so inline backticks and fenced blocks (with their labels) pass through unchanged.
  - For an Issue, the body is prefixed with `**Fix:** `; an open Issue with an empty body gets `_No fix yet._`. Other types with an empty body get no body line.
  - One blank line between parts, and one blank line between entries.
- **Don't escape** Markdown characters in the user's text. It's pasted for reading, and escaping would mangle commands. The only change: a main line that itself starts with `#` keeps it, after the `## `.
- Line endings: `\n`.
- Put the formatting in one pure function (for example `entriesToMarkdown(entries, criteria)` in `04-search.js`) so it's easy to check by hand.

---

## Documentation to update

Update these in the same change, so they stay accurate:

- `docs/Requirements.md`:
  - Capture view (type picker with icons).
  - Search view (project dropdown, Ctrl+P in Search, one-row filters, no "More").
  - Notifications (the footer line).
  - Settings (the App section and Quit Jot).
  - Search view: the Copy as Markdown button, Ctrl+Shift+C and the Markdown format.
  - Visual style (Inter font, header height).
  - Key hints (add "Ctrl+P project" and "Ctrl+Shift+C copy as Markdown" to the Search hints).
  - Acceptance checks (add the checks below).
- `CLAUDE.md`:
  - The `notify()` description under "Key patterns" ("a quiet pill bottom-right").
  - The font note under "Design rules".
- `README.md`: add Ctrl+P and Ctrl+Shift+C to the Search keyboard table, and mention Settings → Quit Jot and Copy as Markdown.

## Acceptance checks

1. In Capture, each type button reads as one word ("Issue", not "I ssue") with its Alt letter underlined, in light and dark mode, at 100% and 150% zoom.
2. Capture: the main line has only an underline, which turns navy on focus. Clicking into the second field turns its label navy.
3. Search: the project dropdown sits inside the search box. Ctrl+P opens it, ↓ Enter picks "All projects", the results update, and focus is back in the search box. Esc with it open closes only the dropdown.
4. With no current project, the dropdown shows "Current project" disabled, and the scope is All.
5. "Open issues" and "Include archived" are visible without clicking anything, and both filter correctly. Turning on the Reading filter adds "Unread"; turning it off removes it and clears it.
6. There's no "More" link anywhere.
7. At the minimum window size (520 × 380), the filter row wraps cleanly with no overlap.
8. Type filter icons have tooltips with the name and Alt key. Alt+I/L/R/N still toggle them.
9. Notifications appear as a plain line in the footer in Capture (Alt+Enter), Search (Del then Y), the edit panel (mark fixed) and Settings (change theme). A new one replaces the old. Errors show in the danger colour for about 4 s. Readable in light and dark mode.
10. "Hide after saving" on: Enter saves and hides with no message.
11. Settings → Quit Jot with no draft: Jot saves and exits, the hotkey no longer works, and restarting shows all the data.
12. Settings → Quit Jot with a draft: the prompt appears. Cancel keeps Jot running with the draft; Quit exits.
13. Tray → Quit still works as before.
14. Search "bridge" with a project scope and the Issue filter on, then click Copy as Markdown: the clipboard holds the heading with the search text, scope, filter and count, then every matching entry in result order, each with its metadata line. "Copied N entries as Markdown" shows.
15. With more matches than the 50/200 row limit, the copy includes all of them and the count says so.
16. An entry with a labelled code block pastes into a Markdown viewer as a code block. A command containing `< > & "` and `*` pastes exactly as typed.
17. A Reading entry includes its link. An open Issue with no fix shows "_No fix yet._"
18. Ctrl+Shift+C in Search does the same as the button. With no results, the button is disabled and the shortcut does nothing. Ctrl+C with text selected in the search box still copies just that text.
19. The font loads from `ui/fonts/` with no network request (check the devtools network tab). With the font file removed, the layout still holds with the fallback.
20. Everything in "Testing" in `CLAUDE.md` still passes, and search stays instant with the 2,000-entry dev seed.
