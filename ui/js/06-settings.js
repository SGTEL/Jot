'use strict';
// Settings: shortcut recorder, toggles, theme, projects list, export/import, about.

function renderSettings() {
  const st = UI.status;
  const s = S.settings;
  const sw = (act, on, label) => `<button class="switch${on ? ' on' : ''}" data-act="${act}" role="switch" aria-checked="${on}" aria-label="${esc(label)}"></button>`;
  const rec = UI.recording;
  const counts = new Map();
  for (const e of S.entries) counts.set(e.projectId, (counts.get(e.projectId) || 0) + 1);
  const projects = [...S.projects].sort((a, b) => (a.archived - b.archived) || a.name.localeCompare(b.name));

  return `<div class="settings-wrap"><div class="settings">
    <h2>Shortcut</h2>
    <div class="set-row">
      <div class="what">Open Jot from anywhere<small>Press it again to hide Jot.</small></div>
      ${rec
        ? `<span class="kbd-btn rec">${rec.preview ? esc(rec.preview) + '…' : 'Press the new shortcut…'}</span><button class="link-btn" data-act="record-cancel">Cancel</button>`
        : `<button class="kbd-btn" data-act="record" title="Change shortcut">${esc(st.hotkey || s.hotkey)}</button><button class="link-btn" data-act="record">Change</button>`}
    </div>
    ${st.hotkeyError ? `<div class="msg-line err">${esc(st.hotkeyError)}</div>` : ''}
    ${st.hotkeyError && st.platform === 'linux' ? `<div class="set-row"><div class="what">Command for your desktop shortcut</div>
      <code class="ic">jot --show</code><button class="btn small" data-act="copy-show-cmd">Copy</button></div>` : ''}

    <h2>Behaviour</h2>
    <div class="set-row"><div class="what">Hide after saving</div>${sw('toggle-hide', s.hideAfterSave, 'Hide after saving')}</div>
    <div class="set-row"><div class="what">${esc(autostartLabel())}</div>${sw('toggle-autostart', !!st.autostart, autostartLabel())}</div>
    <div class="set-row"><div class="what">Window position and size<small>${s.windowBounds ? 'Opens where and how big you last left it.' : 'Opens at the default size in the middle of the screen the mouse is on.'}</small></div>
      <button class="btn small" data-act="reset-window"${s.windowBounds ? '' : ' disabled'}>Reset window position</button></div>
    <div class="set-row"><div class="what">Theme</div>
      <span class="seg">${THEMES.map(t => `<button class="${s.theme === t ? 'on' : ''}" data-act="theme" data-theme="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</span>
    </div>

    <h2>Projects</h2>
    <div class="projects">
      ${projects.length ? projects.map(p => {
        const n = counts.get(p.id) || 0;
        return `<div class="proj${p.archived ? ' archived' : ''}">
          <input type="text" value="${esc(p.name)}" data-change="rename-project" data-enter="blur" data-id="${esc(p.id)}" aria-label="Project name" spellcheck="false">
          <span class="n">${n === 1 ? '1 entry' : n + ' entries'}${p.archived ? ' · archived' : ''}</span>
          ${p.archived
            ? `<button class="btn small" data-act="unarchive" data-id="${esc(p.id)}">Unarchive</button>`
            : n === 0
              ? `<button class="btn small" data-act="archive" data-id="${esc(p.id)}">Archive</button>`
              : `<button class="btn small" data-act="archive" data-id="${esc(p.id)}" title="Projects with entries can't be deleted">Archive instead</button>`}
          ${n === 0 ? `<button class="btn small danger" data-act="delete-project" data-id="${esc(p.id)}">Delete</button>` : ''}
        </div>`;
      }).join('') : '<div class="empty">No projects yet. Create one from the project picker (Ctrl+P).</div>'}
    </div>

    <h2>Data</h2>
    <div class="set-row">
      <div class="what">Export</div>
      <select class="field" data-change="export-scope" aria-label="What to export">
        <option value="all"${UI.exportScope === 'all' ? ' selected' : ''}>Everything</option>
        ${S.projects.map(p => `<option value="${esc(p.id)}"${UI.exportScope === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}
      </select>
      <button class="btn small" data-act="export">Export…</button>
    </div>
    <div class="set-row">
      <div class="what">Import<small>Adds entries from a Jot export. Entries you already have are kept unless the import is newer.</small></div>
      <button class="btn small" data-act="import">Import…</button>
    </div>
    <div class="set-row"><div class="what">Data folder</div><button class="btn small" data-act="open-folder">Open data folder</button></div>

    <h2>App</h2>
    <div class="set-row">
      ${UI.confirmQuit
        ? `<span class="del-ask">Your draft will be lost. Quit anyway? <button class="btn small danger" id="quit-yes" data-act="quit-yes">Quit</button> · <button class="link-btn" id="quit-no" data-act="quit-no">Cancel</button></span>`
        : `<div class="what"><button class="btn" id="quit-btn" data-act="quit">Quit Jot</button>
        <small>Stops Jot running in the background. The shortcut won't open it until you start Jot again.</small></div>`}
    </div>

    <h2>About</h2>
    <div class="set-row"><div class="what">Jot ${esc(st.version || '')}<div class="path">${esc(st.dataFile || '')}</div></div></div>
    ${st.devData ? `<div class="set-row"><div class="what">Development data folder in use<small>Your real data file isn't touched.</small></div>
      <button class="btn small" data-act="dev-seed">Add 2,000 test entries</button></div>` : ''}
  </div>
  <div class="sfoot">${msgSlot()}</div></div>`;
}

// ---------- Shortcut recorder ----------

const MOD_KEYS = ['Control', 'Alt', 'Shift', 'Meta', 'OS'];

function comboFromEvent(e) {
  const mods = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push(UI.status.platform === 'linux' ? 'Super' : 'Win');
  let key = null;
  const c = e.code;
  if (/^Key[A-Z]$/.test(c)) key = c.slice(3);
  else if (/^Digit[0-9]$/.test(c)) key = c.slice(5);
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(c)) key = c;
  else if (c === 'Space') key = 'Space';
  return { mods, key };
}

function startRecording() {
  UI.recording = { preview: '' };
  call('pause_hotkey', { paused: true });
  render();
}

function cancelRecording() {
  if (!UI.recording) return;
  UI.recording = null;
  call('pause_hotkey', { paused: false }).then(refreshStatus);
  if (UI.view === 'settings') render();
}

function recorderKey(e) {
  e.preventDefault();
  e.stopPropagation();
  if (e.type !== 'keydown') return;
  if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) { cancelRecording(); return; }
  const { mods, key } = comboFromEvent(e);
  if (MOD_KEYS.includes(e.key) || !key) {
    UI.recording.preview = mods.join('+');
    if (!key && !MOD_KEYS.includes(e.key)) {
      notify('Use a letter, number, F-key or Space, with Ctrl, Alt or ' + (UI.status.platform === 'linux' ? 'Super' : 'Win') + '.', true);
    }
    render();
    return;
  }
  if (!mods.some(m => m !== 'Shift')) {
    UI.recording.preview = '';
    notify(`Add Ctrl, Alt or ${UI.status.platform === 'linux' ? 'Super' : 'Win'}, so the shortcut doesn't get in the way of typing.`, true);
    render();
    return;
  }
  const hotkey = [...mods, key].join('+');
  UI.recording = null;
  call('set_hotkey', { hotkey })
    .then(hk => {
      S.settings.hotkey = hk;
      save();
      notify(`Shortcut changed to ${hk}`);
    })
    .catch(err => notify(String(err), true))
    .then(refreshStatus);
}

function refreshStatus() {
  return call('get_status').then(st => {
    UI.status = st || {};
    renderBanners();
    renderTray();
    if (UI.view === 'settings') render();
  });
}

/** Nothing to draw in the page for the tray; kept so status changes have one place to hook into. */
function renderTray() {}

// ---------- Quit ----------

/** Save anything waiting, then exit. Used by the tray's Quit and by Settings. */
function quitApp() {
  return flush().finally(() => call('quit_app'));
}

/** "Quit Jot" in Settings. Drafts are only in memory, so ask before losing one. */
function askQuit() {
  if (!hasDraft()) { quitApp(); return; }
  UI.confirmQuit = true;
  render();
  $('#quit-yes')?.focus();
}

function cancelQuit() {
  UI.confirmQuit = false;
  render();
  $('#quit-btn')?.focus();
}

// ---------- Toggles ----------

function applyTheme() {
  const t = S.settings.theme;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

function setTheme(t) {
  if (!THEMES.includes(t)) return;
  S.settings.theme = t;
  applyTheme();
  save();
  render();
  notify(`Theme changed to ${t[0].toUpperCase() + t.slice(1)}`);
}

function toggleAutostart() {
  const want = !UI.status.autostart;
  call('set_autostart', { enabled: want })
    .then(now => { UI.status.autostart = now; render(); })
    .catch(err => notify(String(err), true));
}

/** "Start with Windows" on Windows, "Start at login" elsewhere. */
function autostartLabel() {
  return UI.status.platform && UI.status.platform !== 'windows' ? 'Start at login' : 'Start with Windows';
}

/** Forget the saved position and size: the window centres at the default size on the mouse's monitor. */
function resetWindowPos() {
  call('reset_window_pos');
  S.settings.windowBounds = null;
  save();
  render();
  notify('Window position reset');
}

// ---------- Projects ----------

function renameProject(el) {
  const p = projectById(el.dataset.id);
  if (!p) return;
  const name = el.value.trim();
  if (!name) { el.value = p.name; return; }
  if (name === p.name) return;
  p.name = name;
  save();
  render();
}

function setArchived(id, archived) {
  const p = projectById(id);
  if (!p) return;
  p.archived = archived;
  if (archived && S.settings.lastProjectId === id) S.settings.lastProjectId = '';
  save();
  render();
}

function deleteProject(id) {
  const p = projectById(id);
  if (!p || S.entries.some(e => e.projectId === id)) return;
  S.projects.splice(S.projects.indexOf(p), 1);
  if (S.settings.lastProjectId === id) S.settings.lastProjectId = '';
  save();
  render();
  notify(`Deleted project ${p.name}`);
}

// ---------- Export / import ----------

function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'project';
}

function doExport() {
  const scopeId = UI.exportScope;
  const p = scopeId === 'all' ? null : projectById(scopeId);
  let data, name;
  if (p) {
    data = {
      v: DATA_V,
      exportInfo: { app: 'jot', scope: `project:${p.name}`, date: new Date().toISOString() },
      projects: [p],
      entries: S.entries.filter(e => e.projectId === p.id),
    };
    name = `jot-${slug(p.name)}-${todayStamp()}.json`;
  } else {
    data = { ...S, exportInfo: { app: 'jot', scope: 'all', date: new Date().toISOString() } };
    name = `jot-export-${todayStamp()}.json`;
  }
  call('export_file', { json: JSON.stringify(data, null, 1), name })
    .then(path => {
      if (path) notify(`Exported ${data.entries.length} ${data.entries.length === 1 ? 'entry' : 'entries'}`);
    })
    .catch(err => { notify(String(err), true); });
}

function doImport() {
  call('import_file')
    .then(text => {
      if (text == null) return;
      let raw;
      try { raw = JSON.parse(text); } catch { notify("That file isn't a Jot export (it couldn't be read as JSON).", true); return; }
      if (!raw || typeof raw !== 'object' || (!Array.isArray(raw.entries) && !Array.isArray(raw.projects))) {
        notify("That file isn't a Jot export.", true); return;
      }
      if ((raw.v || 1) > DATA_V) {
        notify('That file comes from a newer version of Jot. Nothing was imported.', true); return;
      }
      const r = mergeImport(normalize(raw));
      render();
      notify(`Added ${r.added}, updated ${r.updated}, skipped ${r.skipped}`);
    })
    .catch(err => { notify(String(err), true); });
}

/** Merge by id. An existing entry is replaced only if the imported one was changed more recently. */
function mergeImport(inc) {
  let added = 0, updated = 0, skipped = 0;
  for (const p of inc.projects) {
    if (!projectById(p.id)) {
      // An imported "Unsorted" joins the existing one instead of making a second.
      const same = p.name === 'Unsorted' && S.projects.find(x => x.name === 'Unsorted');
      if (same) { for (const e of inc.entries) if (e.projectId === p.id) e.projectId = same.id; continue; }
      S.projects.push(p);
    }
  }
  const byId = new Map(S.entries.map((e, i) => [e.id, i]));
  for (const e of inc.entries) {
    const i = byId.get(e.id);
    if (i === undefined) { S.entries.push(e); added++; }
    else if (e.updated > S.entries[i].updated) { S.entries[i] = e; updated++; }
    else skipped++;
  }
  save();
  return { added, updated, skipped };
}

// ---------- Development seed ----------

/** Adds 2,000 entries for performance checks. Only offered when a development data folder is in use. */
function devSeed() {
  if (!UI.status.devData) return;
  const words = 'proxmox bridge gateway dns pihole docker compose nginx proxy certificate backup restore zfs pool snapshot vlan router firewall rule ssh key cron job python script rust tauri window focus hotkey search index cache memory leak disk full kernel update reboot printer driver wifi channel latency'.split(' ');
  const pick = () => words[Math.floor(Math.random() * words.length)];
  const line = n => Array.from({ length: n }, pick).join(' ');
  const names = ['Homelab', 'Garden', 'Car', 'Website', 'Piano', 'Work laptop'];
  const pids = names.map(n => (S.projects.find(p => p.name === n) || createProject(n)).id);
  const now = Date.now();
  for (let i = 0; i < 2000; i++) {
    const kind = KINDS[i % 4];
    const t = now - Math.floor(Math.random() * 400 * 86400000);
    const b = Math.random() < 0.6 ? line(8) + '\n' + line(6) : '';
    S.entries.push({
      id: rid('e'), projectId: pids[i % pids.length], kind, a: line(5), b,
      url: kind === 'read' ? `https://example.com/${pick()}/${i}` : '',
      status: kind === 'issue' ? (b ? 'fixed' : 'open') : '', read: kind === 'read' && Math.random() < 0.5, t, updated: t,
    });
  }
  save();
  render();
  notify('Added 2,000 test entries');
}
