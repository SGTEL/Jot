'use strict';
// Rendering the current view, event delegation and keyboard handling.

// ---------- Rendering ----------

function render() {
  const focus = rememberFocus();
  renderHeader();
  const view = $('#view');
  const scroll = UI.view === 'settings' ? $('.settings')?.scrollTop : 0;
  view.innerHTML = UI.view === 'capture' ? renderCapture() : UI.view === 'search' ? renderSearch() : renderSettings();
  if (UI.view === 'search') renderResults();
  updateDraftTag();
  renderBanners();
  restoreFocus(focus);
  if (scroll) $('.settings').scrollTop = scroll; // stay put when a setting changes
}

function renderHeader() {
  $('#tabs').innerHTML =
    `<button class="tab${UI.view === 'capture' ? ' on' : ''}" data-act="view-capture">Capture</button>` +
    `<button class="tab${UI.view === 'search' ? ' on' : ''}" data-act="view-search">Search</button>`;
  $('#gear').classList.toggle('on', UI.view === 'settings');
}

function rememberFocus() {
  const el = document.activeElement;
  if (!el || !el.id || el === document.body) return null;
  const f = { id: el.id };
  try { f.s = el.selectionStart; f.e = el.selectionEnd; } catch { /* not a text field */ }
  return f;
}

function restoreFocus(f) {
  if (!f) return;
  const el = document.getElementById(f.id);
  if (!el) return;
  el.focus();
  if (f.s != null) { try { el.setSelectionRange(f.s, f.e); } catch { /* ignore */ } }
}

function showView(v) {
  if (UI.view === v) { focusView(); return; }
  if (UI.edit) closeEdit();
  if (UI.recording) cancelRecording();
  UI.picker = null;
  UI.confirmQuit = false;
  UI.view = v;
  if (v === 'search') { searchSoon.cancel(); render(); runSearch(); }
  else render();
  if (v === 'settings') refreshStatus();
  focusView();
}

function focusView() {
  if (UI.view === 'capture') focusMain();
  else if (UI.view === 'search') {
    if (UI.edit) { (UI.edit.mode === 'edit' ? $('#e-a') : $('#edit-panel'))?.focus(); return; }
    const q = $('#q');
    if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  } else {
    document.activeElement?.blur();
  }
}

function hideWindow() {
  call('hide_window');
}

function isTextField(el) {
  return !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type === 'text'));
}

// ---------- Delegation tables ----------

const ACTS = {
  'view-capture': () => showView('capture'),
  'view-search': () => showView('search'),
  'view-settings': () => (UI.view === 'settings' ? showView('capture') : showView('settings')),
  save: () => saveCapture(),
  clear: () => clearDraft(),
  picker: el => (UI.picker ? closePicker() : openPicker(el.dataset.target)),
  kind: el => { setKind(el.dataset.kind); focusMain(); },
  pick: el => choosePicker(+el.dataset.i),

  'scope-toggle': () => (UI.picker ? closeScope() : openScope()),
  'scope-pick': el => chooseScope(+el.dataset.i),
  'copy-md': () => copyResults(),
  fkind: el => { toggleKindFilter(el.dataset.kind); runSearch(); $('#q')?.focus(); },
  'open-only': () => { UI.search.openOnly = !UI.search.openOnly; render(); runSearch(); $('#q')?.focus(); },
  'unread-only': () => { UI.search.unreadOnly = !UI.search.unreadOnly; render(); runSearch(); $('#q')?.focus(); },
  archived: () => { UI.search.archived = !UI.search.archived; render(); runSearch(); $('#q')?.focus(); },
  'open-entry': el => { UI.search.sel = +el.dataset.i; openSelected(); },
  'capture-as-note': () => captureAsNote(),

  'edit-close': () => closeEdit(),
  'edit-view': () => viewMode(),
  'edit-mode': el => editModeFromView(el),
  'copy-code': el => copyCode(el),
  'edit-delete': () => askDelete(),
  'edit-delete-yes': () => editDelete(),
  'edit-delete-no': () => cancelDelete(),
  'edit-status': () => editToggleStatus(),
  'edit-read': () => editToggleRead(),
  'edit-open-link': () => { const e = editEntry(); if (e) openLink(e.url); },
  'edit-kind': el => { setEditKind(el.dataset.kind); $('#e-a')?.focus(); },

  record: () => startRecording(),
  'record-cancel': () => cancelRecording(),
  'reset-window': () => resetWindowPos(),
  'toggle-hints': () => toggleHints(),
  'row-del-yes': () => deleteResult(),
  'row-del-no': () => { cancelDeleteResult(); $('#q')?.focus(); },
  'copy-show-cmd': el => copyText('jot --show').then(() => notify('Copied')).catch(() => notify("Couldn't copy to the clipboard.", true)),
  'toggle-hide': () => { S.settings.hideAfterSave = !S.settings.hideAfterSave; save(); render(); },
  'toggle-autostart': () => toggleAutostart(),
  theme: el => setTheme(el.dataset.theme),
  archive: el => setArchived(el.dataset.id, true),
  unarchive: el => setArchived(el.dataset.id, false),
  'delete-project': el => deleteProject(el.dataset.id),
  export: () => doExport(),
  import: () => doImport(),
  'open-folder': () => call('open_data_folder').catch(err => notify(String(err), true)),
  'dismiss-unreadable': () => { UI.banners.unreadable = null; call('dismiss_unreadable'); renderBanners(); },
  quit: () => askQuit(),
  'quit-yes': () => quitApp(),
  'quit-no': () => cancelQuit(),
  'dev-seed': () => devSeed(),
};

const INPUTS = {
  'draft-a': el => { UI.draft.a = el.value; draftChanged(); },
  'draft-b': el => { UI.draft.b = el.value; draftChanged(); },
  'draft-url': el => {
    UI.draft.url = el.value;
    if (UI.urlError && (!el.value.trim() || isHttpUrl(el.value))) { UI.urlError = false; render(); }
    draftChanged();
  },
  'picker-q': el => { UI.picker.q = el.value; UI.picker.sel = 0; refreshPickerList(); },
  'search-q': el => { UI.search.q = el.value; UI.search.sel = 0; searchSoon(); },
  'edit-a': el => editInputA(el),
  'edit-b': el => editInputB(el),
  'edit-url': el => editInputUrl(el),
};

const CHANGES = {
  'rename-project': el => renameProject(el),
  'export-scope': el => { UI.exportScope = el.value; },
};

const ENTERS = {
  save: () => saveCapture(),
  'picker-choose': () => choosePicker(),
  'open-selected': () => openSelected(),
  blur: el => el.blur(),
};

function draftChanged() {
  const btn = $('#clear-btn');
  if (btn) btn.hidden = !hasDraft();
  updateDraftTag();
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACTS[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});

document.addEventListener('mousedown', e => {
  // Clicking outside the picker closes it.
  if (UI.picker && !e.target.closest('.chip-wrap, .scope-wrap')) closePicker(false);
});

document.addEventListener('input', e => {
  const el = e.target.closest('[data-input]');
  if (el) INPUTS[el.dataset.input]?.(el, e);
});

document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]');
  if (el) CHANGES[el.dataset.change]?.(el, e);
});

// Tabbing into a text box puts the cursor at the end of what's there.
document.addEventListener('focusin', e => {
  const el = e.target;
  if (el.tagName === 'TEXTAREA' && el.selectionStart === 0 && el.selectionEnd === 0 && el.value) {
    el.setSelectionRange(el.value.length, el.value.length);
  }
});

// Only text fields get the right-click menu.
document.addEventListener('contextmenu', e => {
  if (!isTextField(e.target)) e.preventDefault();
});

// ---------- Keyboard ----------

document.addEventListener('keyup', e => {
  if (e.key === 'Alt' || e.key === 'F10') e.preventDefault(); // Alt on its own mustn't move focus.
}, true);

document.addEventListener('keydown', onKey, true);

function onKey(e) {
  if (UI.recording) { recorderKey(e); return; }
  if (e.isComposing) return;
  const k = e.key;
  const ctrl = e.ctrlKey || e.metaKey;
  const active = document.activeElement;

  // Alt on its own, and browser shortcuts that would reload, print or find.
  if (k === 'Alt' || k === 'F10') { e.preventDefault(); return; }
  if (k === 'F5' || k === 'F3' || k === 'F7' || (ctrl && ['r', 'R', 'f', 'F', 'g', 'G', 'u', 'U', 'j', 'J', 's', 'S', 'o', 'O'].includes(k) && !e.altKey)) {
    e.preventDefault();
    return;
  }

  // Alt+Enter: save and keep going (never hides). Handled before the Alt+letter shortcuts.
  if (e.altKey && !ctrl && k === 'Enter') {
    e.preventDefault();
    if (UI.view === 'capture' && !UI.picker) saveCapture({ keepOpen: true });
    return;
  }

  // Alt+I/L/R/N: entry type (or type filter in Search).
  if (e.altKey && !ctrl && KIND_BY_CODE[e.code]) {
    e.preventDefault();
    const kind = KIND_BY_CODE[e.code];
    if (UI.edit) { if (UI.edit.mode === 'edit') setEditKind(kind); }
    else if (UI.view === 'capture') setKind(kind);
    else if (UI.view === 'search') { toggleKindFilter(kind); runSearch(); }
    return;
  }
  if (e.altKey && !ctrl) { e.preventDefault(); return; }

  // F1 or "?": key hints for Capture and Search.
  if (k === 'F1') {
    e.preventDefault();
    if ((UI.view === 'capture' || UI.view === 'search') && !UI.edit) toggleHints();
    return;
  }

  // Project dropdown in Search: it has the focus while it's open.
  if (UI.picker && UI.picker.target === 'scope' && !ctrl) {
    if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); moveScope(k === 'ArrowDown' ? 1 : 0); return; }
    if (k === 'Enter' || k === ' ') { e.preventDefault(); chooseScope(UI.picker.sel); return; }
    if (k === 'Tab' || k === 'Escape') { e.preventDefault(); closeScope(); return; }
    return;
  }

  // Delete from the results: "Delete? Yes · Cancel" on the row. Enter or Y confirms; Esc or N cancels.
  if (UI.search.confirmDel && UI.view === 'search' && !UI.edit && !ctrl && !e.altKey) {
    if (k === 'Enter' || k === 'y' || k === 'Y') { e.preventDefault(); deleteResult(); return; }
    if (k === 'Escape' && !S.settings.showHints) { e.preventDefault(); cancelDeleteResult(); return; }
    if (k === 'n' || k === 'N') { e.preventDefault(); cancelDeleteResult(); return; }
    if (k !== 'Escape' && k !== 'Shift') cancelDeleteResult();
  }
  if (k === 'Delete' && !ctrl && !e.altKey && !e.shiftKey && UI.view === 'search' && !UI.edit && UI.search.results.length) {
    // In the search box, Del only asks once there's nothing after the cursor to delete.
    const inBox = active?.id === 'q';
    if (!inBox || (active.selectionStart === active.value.length && active.selectionEnd === active.value.length)) {
      e.preventDefault();
      askDeleteResult();
      return;
    }
  }

  if (k === 'Escape') {
    e.preventDefault();
    if (S.settings.showHints && (UI.view === 'capture' || UI.view === 'search') && !UI.edit) toggleHints(false);
    else if (UI.picker) closePicker();
    else if (UI.confirmQuit) cancelQuit();
    else if (UI.edit && UI.edit.confirmDelete) cancelDelete();
    else if (UI.edit && UI.edit.mode === 'edit') viewMode();
    else if (UI.edit) closeEdit();
    else hideWindow();
    return;
  }

  if (ctrl && k === 'Tab') {
    e.preventDefault();
    showView(UI.view === 'search' ? 'capture' : 'search');
    return;
  }

  if (ctrl && (k === 'p' || k === 'P')) {
    e.preventDefault();
    if (UI.edit) { if (UI.edit.mode === 'edit') openPicker('edit'); }
    else if (UI.view === 'capture') openPicker('capture');
    else if (UI.view === 'search') { if (UI.picker) closeScope(); else openScope(); }
    return;
  }

  // Ctrl+Shift+C in Search: copy the results. With text selected in the box, leave the keys alone.
  if (ctrl && e.shiftKey && !e.altKey && (k === 'c' || k === 'C') && UI.view === 'search' && !UI.edit) {
    if (active?.id === 'q' && active.selectionStart !== active.selectionEnd) return;
    e.preventDefault();
    copyResults();
    return;
  }

  if (ctrl && k === ',') { e.preventDefault(); showView('settings'); return; }

  // Project picker list.
  if (UI.picker && active && active.id === 'picker-q') {
    if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); movePicker(k === 'ArrowDown' ? 1 : -1); return; }
    if (k === 'Tab') { e.preventDefault(); closePicker(); return; }
  }

  if (ctrl && k === 'Enter') {
    e.preventDefault();
    if (UI.view === 'capture') saveCapture();
    else if (UI.edit && UI.edit.mode === 'edit') viewMode();
    else if (UI.edit) { const en = editEntry(); if (en && en.kind === 'read' && en.url) openLink(en.url); else closeEdit(); }
    else if (UI.view === 'search') searchCtrlEnter();
    return;
  }

  // "Quit anyway?": Enter quits when nothing else has the focus (focused buttons press themselves).
  if (UI.confirmQuit && k === 'Enter' && !ctrl && (!active || active === document.body)) { e.preventDefault(); quitApp(); return; }

  // "Delete? Yes · Cancel": Enter deletes (unless Cancel has focus).
  if (UI.edit && UI.edit.confirmDelete && k === 'Enter' && !ctrl && !e.altKey) {
    e.preventDefault();
    if (active?.id === 'del-no') cancelDelete(); else editDelete();
    return;
  }

  // View mode: E or Enter switches to editing (Enter on a focused button still presses it).
  if (UI.edit && UI.edit.mode !== 'edit' && !ctrl && !e.altKey && !e.shiftKey &&
      (k === 'e' || k === 'E' || (k === 'Enter' && active?.tagName !== 'BUTTON'))) {
    e.preventDefault();
    editMode('b');
    return;
  }

  if (k === 'Enter' && !ctrl && !e.shiftKey && !e.altKey && active?.dataset?.enter) {
    e.preventDefault();
    ENTERS[active.dataset.enter]?.(active);
    return;
  }

  // Tab or Shift+Tab in the search box goes back to Capture (the draft is still there).
  if (k === 'Tab' && !ctrl && UI.view === 'search' && !UI.edit && active?.id === 'q') {
    e.preventDefault();
    showView('capture');
    return;
  }

  // Tab from an empty Capture form goes to Search.
  if (k === 'Tab' && !e.shiftKey && !ctrl && UI.view === 'capture' && active?.id === 'f-a' && !hasDraft()) {
    e.preventDefault();
    showView('search');
    return;
  }

  if (ctrl && k === 'Backspace' && UI.view === 'capture' && isTextField(active) && !active.value) {
    e.preventDefault();
    clearDraft();
    return;
  }

  // Moving through search results.
  if (UI.view === 'search' && !UI.edit && (k === 'ArrowDown' || k === 'ArrowUp') && (!active || active.id === 'q' || active === document.body)) {
    e.preventDefault();
    moveSel(k === 'ArrowDown' ? 1 : -1);
  }
}
