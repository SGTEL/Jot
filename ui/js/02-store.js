'use strict';
// Saved state (S), temporary state (UI), normalize(), the save queue and undo.

/** Data version. Bump it for any change to the stored shape and add a migration to normalize(). */
const DATA_V = 3;
const WIN_DEFAULT = { w: 640, h: 440 };
const WIN_MIN = { w: 520, h: 380 };
const DEFAULT_HOTKEY = 'Ctrl+Alt+Space';
const THEMES = ['auto', 'light', 'dark'];

function defaultSettings() {
  return { hotkey: DEFAULT_HOTKEY, hideAfterSave: true, theme: 'auto', lastProjectId: '', lastKind: 'issue', windowBounds: null, showHints: false };
}
function emptyData() {
  return { v: DATA_V, projects: [], entries: [], settings: defaultSettings() };
}

/** Saved state. Only ever replaced through normalize(). */
let S = emptyData();

/** Temporary state: never saved. */
const UI = {
  view: 'capture',               // capture | search | settings
  draft: { a: '', b: '', url: '' },
  draftLabel: false,             // the window was hidden with unsaved text
  urlError: false,
  picker: null,                  // { target: 'capture' | 'edit' | 'scope', q, sel }
  search: { q: '', scope: 'current', kinds: [], openOnly: false, unreadOnly: false, archived: false, sel: 0, all: [], results: [], total: 0, confirmDel: null },
  edit: null,                    // { id, mode, changed, scrollTop, aError, urlError, confirmDelete, blocks }
  status: {},                    // from get_status
  banners: { unreadable: null, blocked: null, saveError: null },
  recording: null,               // shortcut recorder: { preview }
  exportScope: 'all',
  confirmQuit: false,            // Settings: "Your draft will be lost. Quit anyway?"
  msg: null,                     // the notification showing now: { text, err }
};

// ---------- normalize ----------

/** Repair and validate data from disk or an import. Unknown or broken items are dropped. */
function normalize(raw) {
  const d = emptyData();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return d;

  // Migrations, oldest first.
  // v1 → v2: settings.windowPos added. Nothing to convert: it starts empty (centre on the mouse's monitor).
  // v2 → v3: settings.windowPos {x, y} becomes settings.windowBounds {x, y, w, h} at the default size;
  //          settings.showHints added (closed). Both are handled where settings are read below.

  const pids = new Set();
  for (const p of Array.isArray(raw.projects) ? raw.projects : []) {
    if (!p || typeof p !== 'object' || !ID_RE.test(p.id) || pids.has(p.id)) continue;
    const name = String(p.name ?? '').trim();
    if (!name) continue;
    d.projects.push({ id: p.id, name, archived: !!p.archived, created: num(p.created, Date.now()) });
    pids.add(p.id);
  }

  const eids = new Set();
  let unsorted = null;
  for (const e of Array.isArray(raw.entries) ? raw.entries : []) {
    if (!e || typeof e !== 'object' || !ID_RE.test(e.id) || eids.has(e.id)) continue;
    if (!KINDS.includes(e.kind)) continue;
    const a = String(e.a ?? '').trim();
    if (!a) continue;
    let projectId = e.projectId;
    if (typeof projectId !== 'string' || !pids.has(projectId)) {
      unsorted = unsorted || unsortedProject(d.projects, pids);
      projectId = unsorted.id;
    }
    const b = typeof e.b === 'string' ? e.b : '';
    const t = num(e.t, Date.now());
    d.entries.push({
      id: e.id,
      projectId,
      kind: e.kind,
      a,
      b,
      url: cleanUrl(e.url),
      status: e.kind === 'issue' ? (e.status === 'open' || e.status === 'fixed' ? e.status : (b.trim() ? 'fixed' : 'open')) : '',
      read: !!e.read,
      t,
      updated: num(e.updated, t),
    });
    eids.add(e.id);
  }

  const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  d.settings.hotkey = typeof s.hotkey === 'string' && s.hotkey.trim() ? s.hotkey.trim() : DEFAULT_HOTKEY;
  d.settings.hideAfterSave = typeof s.hideAfterSave === 'boolean' ? s.hideAfterSave : true;
  d.settings.theme = THEMES.includes(s.theme) ? s.theme : 'auto';
  d.settings.lastProjectId = typeof s.lastProjectId === 'string' && pids.has(s.lastProjectId) ? s.lastProjectId : '';
  d.settings.lastKind = KINDS.includes(s.lastKind) ? s.lastKind : 'issue';
  d.settings.windowBounds = cleanWindowBounds(s.windowBounds || (s.windowPos ? { ...s.windowPos, ...WIN_DEFAULT } : null));
  d.settings.showHints = s.showHints === true;
  return d;
}

/**
 * Saved window bounds, or null. x and y are physical pixels (they place the window across
 * monitors); w and h are logical pixels (the same apparent size at any display scaling).
 */
function cleanWindowBounds(b) {
  if (!b || typeof b !== 'object') return null;
  const [x, y, w, h] = [b.x, b.y, b.w, b.h].map(v => num(v, NaN));
  if (![x, y, w, h].every(Number.isFinite)) return null;
  return { x: Math.round(x), y: Math.round(y), w: Math.max(WIN_MIN.w, Math.round(w)), h: Math.max(WIN_MIN.h, Math.round(h)) };
}

/** Find or create the "Unsorted" project in a project list. */
function unsortedProject(projects, pids) {
  let p = projects.find(x => x.name === 'Unsorted');
  if (!p) {
    p = { id: rid('p'), name: 'Unsorted', archived: false, created: Date.now() };
    projects.push(p);
    if (pids) pids.add(p.id);
  }
  return p;
}

// ---------- Lookups ----------

function projectById(id) { return S.projects.find(p => p.id === id) || null; }
function entryById(id) { return S.entries.find(e => e.id === id) || null; }
function projectName(id) { return projectById(id)?.name || 'Unsorted'; }

/** The current (last used) project, if it still exists and isn't archived. */
function currentProject() {
  const p = projectById(S.settings.lastProjectId);
  return p && !p.archived ? p : null;
}

function createProject(name) {
  const p = { id: rid('p'), name: name.trim(), archived: false, created: Date.now() };
  S.projects.push(p);
  save();
  return p;
}

function statusText(e) {
  return e.kind === 'issue' ? ` (${e.status})` : '';
}

// ---------- Save queue ----------

let saveTimer = null;
let dirty = false;
let saveChain = Promise.resolve();
let dataVersion = 0; // bumped on every change, for the search cache

/** Queue a save (debounced 300 ms). */
function save() {
  dirty = true;
  dataVersion++;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 300);
}

/** Save now if anything is waiting. Resolves when it's on disk. */
function flush() {
  clearTimeout(saveTimer);
  if (!dirty) return saveChain;
  dirty = false;
  const json = JSON.stringify(S, null, 1);
  saveChain = saveChain
    .then(() => call('save_data', { json }))
    .then(() => {
      if (UI.banners.saveError) { UI.banners.saveError = null; renderBanners(); }
    })
    .catch(err => {
      UI.banners.saveError = String(err);
      renderBanners();
    });
  return saveChain;
}

// ---------- Notification ----------

let msgTimer = null;

/** The notification slot for a footer. A message that's still showing survives a re-render. */
function msgSlot() {
  const m = UI.msg;
  return `<span class="msg${m ? ' show' + (m.err ? ' err' : '') : ''}" aria-hidden="true">${m ? msgHtml(m) : ''}</span>`;
}

function msgHtml(m) {
  return (m.err ? '' : icon('check')) + `<span>${esc(m.text)}</span>`;
}

function notify(text, err = false) {
  UI.msg = { text, err };
  document.querySelectorAll('.msg').forEach(el => {
    el.className = 'msg' + (err ? ' err' : '');
    el.innerHTML = msgHtml(UI.msg);
    void el.offsetWidth; // restart the fade-in
    el.classList.add('show');
  });
  // One permanent live region, so a message is read out once whichever footers are drawn.
  // Cleared first so the same message twice in a row is read out again.
  const live = $('#announce');
  live.textContent = '';
  setTimeout(() => { if (UI.msg && UI.msg.text === text) live.textContent = text; }, 50);
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => {
    UI.msg = null;
    document.querySelectorAll('.msg').forEach(el => el.classList.remove('show'));
  }, err ? 4000 : 1800);
}

// ---------- Banners ----------

function renderBanners() {
  const b = UI.banners;
  const out = [];
  if (b.blocked) out.push(`<div class="banner"><p>${esc(b.blocked)}</p></div>`);
  if (b.unreadable) {
    out.push(`<div class="banner"><p>Your data file couldn't be read. It's been kept as ${esc(b.unreadable)} and nothing was overwritten.</p>` +
      `<button class="link-btn" data-act="open-folder">Open folder</button><button class="link-btn" data-act="dismiss-unreadable">Dismiss</button></div>`);
  }
  if (b.saveError && !b.blocked) out.push(`<div class="banner"><p>${esc(b.saveError)}</p></div>`);
  if (UI.status.hotkeyError && UI.view !== 'settings') {
    out.push(`<div class="banner"><p>${esc(UI.status.hotkeyError)}</p><button class="link-btn" data-act="view-settings">Settings</button></div>`);
  }
  $('#banners').innerHTML = out.join('');
}
