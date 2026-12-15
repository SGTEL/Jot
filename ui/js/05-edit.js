'use strict';
// Edit panel: opens over the search results. Changes save as you type; closing offers Undo.

function openEdit(id) {
  const e = entryById(id);
  if (!e) return;
  UI.edit = { id, mode: 'view', changed: false, confirmDelete: false, scrollTop: $('#results')?.scrollTop || 0, aError: false, urlError: false, blocks: [] };
  UI.picker = null;
  render();
  $('#edit-panel')?.focus();
}

/** Switch the panel to its text boxes. `field` is 'a' or 'b'. */
function editMode(field = 'b') {
  if (!UI.edit) return;
  UI.edit.mode = 'edit';
  UI.edit.confirmDelete = false;
  render();
  const el = $(field === 'a' ? '#e-a' : '#e-b');
  if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}

/** Back to the formatted view. Unsaved invalid text (empty main line, bad link) is dropped. */
function viewMode() {
  if (!UI.edit) return;
  UI.picker = null;
  UI.edit.mode = 'view';
  UI.edit.confirmDelete = false;
  UI.edit.aError = false;
  UI.edit.urlError = false;
  const e = editEntry();
  if (e) e.b = e.b.replace(/\s+$/, '');
  render();
  $('#edit-panel')?.focus();
}

function editEntry() {
  return UI.edit ? entryById(UI.edit.id) : null;
}

/** Close the panel and go back to the results, keeping scroll position and selection. */
function closeEdit(notifySaved = true) {
  if (!UI.edit) return;
  const { changed, scrollTop } = UI.edit;
  const e = editEntry();
  UI.edit = null;
  UI.picker = null;
  if (e) e.b = e.b.replace(/\s+$/, '');
  if (UI.view === 'search') {
    // Re-run without moving the selection, so it stays on the same row.
    const keepId = e?.id;
    runSearchNow();
    const i = UI.search.results.findIndex(r => r.id === keepId);
    if (i >= 0) UI.search.sel = i;
    render();
    const box = $('#results');
    if (box) box.scrollTop = scrollTop;
    $('#q')?.focus();
  }
  if (changed && e && notifySaved) notify('Changes saved');
}

function runSearchNow() {
  searchSoon.cancel();
  runSearch();
}

function touch(e) {
  e.updated = Date.now();
  UI.edit.changed = true;
  save();
}

function renderEdit() {
  const e = editEntry();
  if (!e) return '';
  const k = e.kind;
  const p = projectById(e.projectId);
  const x = UI.edit;
  const viewing = x.mode !== 'edit';
  let actions = '';
  if (k === 'issue') {
    actions = e.status === 'open'
      ? `<button class="btn small" data-act="edit-status">Mark fixed</button>`
      : `<button class="btn small" data-act="edit-status">Reopen</button>`;
  } else if (k === 'read') {
    actions = `<button class="btn small" data-act="edit-read">${e.read ? 'Mark unread' : 'Mark read'}</button>` +
      (e.url ? `<button class="btn small" data-act="edit-open-link">${icon('link')}Open link</button>` : '');
  }
  const badge = k === 'issue' ? `<span class="badge ${e.status}">${e.status === 'open' ? 'Open' : 'Fixed'}</span>`
    : k === 'read' ? (e.read ? '<span class="badge fixed">Read</span>' : '<span class="badge unread">Unread</span>') : '';
  const dates = `Added ${esc(relDate(e.t))}${e.updated > e.t + 1000 ? ` · changed ${esc(relDate(e.updated))}` : ''}`;
  const top = `<div class="edit-top">
      <button class="icon-btn" data-act="${viewing ? 'edit-close' : 'edit-view'}" title="Back (Esc)" aria-label="Back">${icon('back')}</button>
      <span class="title">${viewing ? esc(KIND[k].label) : 'Edit'}</span>
      <span id="edit-badge">${badge}</span>
      <span id="edit-actions">${actions}</span>
      ${viewing ? `<button class="btn small" data-act="edit-mode" data-field="b" title="Edit (E)">Edit</button>` : ''}
      ${x.confirmDelete
        ? `<span class="del-ask">Delete? <button class="btn small danger" id="del-yes" data-act="edit-delete-yes">Yes</button> · <button class="link-btn" id="del-no" data-act="edit-delete-no">Cancel</button></span>`
        : `<button class="icon-btn danger" data-act="edit-delete" title="Delete" aria-label="Delete">${icon('bin')}</button>`}
    </div>`;

  if (viewing) {
    const terms = parseQuery(UI.search.q);
    x.blocks = [];
    const body = e.b.trim()
      ? fmtFull(e.b, terms, x.blocks)
      : `<span class="empty-b">${k === 'issue' ? 'No fix yet.' : 'Nothing here yet.'} Press <kbd>E</kbd> to add.</span>`;
    return `<div class="edit viewing" id="edit-panel" tabindex="-1" role="dialog" aria-label="${esc(KIND[k].label)}">
      ${top}
      <div class="view-meta">${typeIcon(e)}<span>${esc(p ? p.name : 'Unsorted')}</span><span>·</span><span>${dates}</span></div>
      <div class="view-a sel-text" data-act="edit-mode" data-field="a">${fmtInline(e.a, terms)}</div>
      ${k === 'read' && e.url ? `<div class="view-url sel-text">${highlight(e.url, terms)}</div>` : ''}
      <div class="view-b">
        <div class="lbl">${esc(KIND[k].secondShort)}</div>
        <div class="view-body sel-text" data-act="edit-mode" data-field="b">${body}</div>
      </div>
      <div class="edit-foot">${msgSlot()}<span class="keys"><kbd>E</kbd> edit · <kbd>Esc</kbd> back</span></div>
    </div>`;
  }

  return `<div class="edit" id="edit-panel" tabindex="-1" role="dialog" aria-label="Edit entry">
    ${top}
    <div class="edit-row">
      ${projectChip(p ? p.name : 'Unsorted', 'edit')}
      ${kindPills(k, 'edit-kind')}
    </div>
    <div>
      <input id="e-a" class="field line main${x.aError ? ' bad' : ''}" type="text" autocomplete="off" spellcheck="true"
        placeholder="${esc(KIND[k].main)}" value="${esc(e.a)}" data-input="edit-a" aria-label="${esc(KIND[k].main)}">
      ${x.aError ? `<div class="err-line">This can't be empty. The last text is kept.</div>` : ''}
    </div>
    ${k === 'read' ? `<div>
      <input id="e-url" class="field line${x.urlError ? ' bad' : ''}" type="text" autocomplete="off" spellcheck="false"
        placeholder="Link (https://…)" value="${esc(x.urlError ? x.urlDraft : e.url)}" data-input="edit-url" aria-label="Link">
      ${x.urlError ? '<div class="err-line">Links must start with http:// or https://. Not saved yet.</div>' : ''}
    </div>` : ''}
    <div class="grow">
      <label class="lbl" for="e-b">${esc(KIND[k].second)}</label>
      <textarea id="e-b" class="field plain" data-input="edit-b" spellcheck="true">${esc(e.b)}</textarea>
    </div>
    <div class="edit-foot">
      <span class="foot-left"><span class="foot-hint">${CODE_HINT}</span>${msgSlot()}</span>
      <span class="keys">Saves as you type · <kbd>Esc</kbd> done</span>
    </div>
  </div>`;
}

/** Click on the formatted text: edit, unless the click was the end of selecting text to copy. */
function editModeFromView(el) {
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed) return;
  editMode(el.dataset.field);
}

/** Copy a code block's raw text (no label, no fences). */
function copyCode(el) {
  const text = UI.edit?.blocks?.[+el.dataset.i];
  if (text == null) return;
  copyText(text).then(() => {
    el.textContent = 'Copied';
    setTimeout(() => { if (el.isConnected) el.textContent = 'Copy'; }, 1200);
  }).catch(() => notify("Couldn't copy to the clipboard.", true));
}

/** Update the badge and buttons without re-rendering the fields being typed in. */
function refreshEditBits() {
  const holder = document.createElement('div');
  holder.innerHTML = renderEdit();
  for (const id of ['edit-badge', 'edit-actions']) {
    const fresh = holder.querySelector('#' + id);
    const cur = $('#' + id);
    if (fresh && cur) cur.innerHTML = fresh.innerHTML;
  }
}

function editInputA(el) {
  const e = editEntry();
  if (!e) return;
  const v = el.value.trim();
  const hadError = UI.edit.aError;
  UI.edit.aError = !v;
  if (v) { e.a = v; touch(e); }
  if (hadError !== UI.edit.aError) render();
}

function editInputB(el) {
  const e = editEntry();
  if (!e) return;
  const wasEmpty = !e.b.trim();
  e.b = el.value;
  // Adding a fix to an open issue marks it fixed.
  if (e.kind === 'issue' && e.status === 'open' && wasEmpty && e.b.trim()) {
    e.status = 'fixed';
    refreshEditBits();
    notify('Fix added');
  }
  touch(e);
}

function editInputUrl(el) {
  const e = editEntry();
  if (!e) return;
  const v = el.value.trim();
  const bad = !!v && !isHttpUrl(v);
  const changedError = bad !== UI.edit.urlError;
  UI.edit.urlError = bad;
  UI.edit.urlDraft = el.value;
  if (!bad) { e.url = v; touch(e); }
  if (changedError) render(); else refreshEditBits();
}

function setEditKind(k) {
  const e = editEntry();
  if (!e || !KINDS.includes(k) || e.kind === k) return;
  e.kind = k;
  e.status = k === 'issue' ? (e.b.trim() ? 'fixed' : 'open') : '';
  if (k !== 'read') UI.edit.urlError = false;
  touch(e);
  render();
}

function editSetProject(id) {
  const e = editEntry();
  if (!e || e.projectId === id) return;
  e.projectId = id;
  touch(e);
}

function editToggleStatus() {
  const e = editEntry();
  if (!e || e.kind !== 'issue') return;
  e.status = e.status === 'open' ? 'fixed' : 'open';
  touch(e);
  refreshEditBits();
  notify(e.status === 'fixed' ? 'Marked fixed' : 'Reopened');
}

function editToggleRead() {
  const e = editEntry();
  if (!e || e.kind !== 'read') return;
  e.read = !e.read;
  touch(e);
  refreshEditBits();
  notify(e.read ? 'Marked read' : 'Marked unread');
}

/** The bin icon asks first: it turns into "Delete? Yes · Cancel". */
function askDelete() {
  if (!UI.edit) return;
  UI.edit.confirmDelete = true;
  render();
  $('#del-yes')?.focus();
}

function cancelDelete() {
  if (!UI.edit) return;
  UI.edit.confirmDelete = false;
  render();
  (UI.edit.mode === 'edit' ? $('#e-a') : $('#edit-panel'))?.focus();
}

function editDelete() {
  const e = editEntry();
  if (!e) return;
  S.entries.splice(S.entries.indexOf(e), 1);
  save();
  UI.edit = null;
  UI.picker = null;
  runSearch();
  render();
  $('#q')?.focus();
  notify('Deleted');
}
