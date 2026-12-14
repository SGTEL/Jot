'use strict';
// Startup: load data, apply the theme, render, and listen for window events from Rust.

(async function boot() {
  $('#gear').innerHTML = icon('gear');
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  let res;
  try {
    res = await call('load_data');
  } catch (err) {
    res = { data: null, unreadable: null, blocked: `Jot couldn't load your data (${err}). Nothing will be saved, so nothing is overwritten.` };
  }
  S = normalize(res.data);
  UI.banners.unreadable = res.unreadable || null;
  UI.banners.blocked = res.blocked || null;
  applyTheme();

  try { UI.status = (await call('get_status')) || {}; } catch { UI.status = {}; }
  // Platform tweaks are CSS only (e.g. square corners with a border on Linux).
  if (UI.status.platform) document.documentElement.classList.add('platform-' + UI.status.platform);
  render();

  // The window was shown (hotkey, tray or second launch).
  onEvent('jot:shown', p => {
    window.focus();
    if (p && p.view === 'settings') {
      showView('settings');
    } else if (UI.view !== 'capture') {
      showView('capture');
    } else {
      UI.picker = null;
      render();
      focusMain();
    }
  });

  // Already showing behind another app: brought forward without changing what's open.
  onEvent('jot:focused', p => {
    window.focus();
    if (p && p.view === 'settings') showView('settings'); else focusView();
  });

  // The window was moved or resized ({x, y, w, h}), or its saved bounds were dropped (null).
  onEvent('jot:window-bounds', b => {
    S.settings.windowBounds = cleanWindowBounds(b);
    save();
    if (UI.view === 'settings') render();
  });

  // The window was hidden: keep the draft, save straight away.
  onEvent('jot:hidden', () => {
    if (UI.recording) cancelRecording();
    if (hasDraft()) UI.draftLabel = true;
    updateDraftTag();
    flush();
  });

  onEvent('jot:quit', () => {
    flush().finally(() => call('quit_app'));
  });

  onEvent('jot:autostart', on => {
    UI.status.autostart = !!on;
    if (UI.view === 'settings') render();
  });

  window.addEventListener('beforeunload', () => { flush(); });

  // The shortcut couldn't be registered: say so in Settings straight away.
  if (UI.status.hotkeyError) {
    call('show_window', { view: 'settings' });
  } else if (UI.status.showOnStart) {
    call('show_window'); // started with --show
  }

  if (!TAURI) focusMain();
})();
