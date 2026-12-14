'use strict';
// Capture view, project picker and drafts.

function hasDraft() {
  const d = UI.draft;
  return !!(d.a.trim() || d.b.trim() || d.url.trim());
}

function renderCapture() {
  const k = S.settings.lastKind;
  const p = currentProject();
  const d = UI.draft;
  return `<div class="cap">
    <div class="cap-top">
      ${projectChip(p ? p.name : 'Choose project', 'capture')}
      ${kindPills(k, 'kind')}
    </div>
    <div>
      <input id="f-a" class="field" type="text" autocomplete="off" spellcheck="true"
        placeholder="${esc(KIND[k].main)}" value="${esc(d.a)}" data-input="draft-a" data-enter="save" aria-label="${esc(KIND[k].main)}">
    </div>
    ${k === 'read' ? `<div>
      <input id="f-url" class="field${UI.urlError ? ' bad' : ''}" type="text" autocomplete="off" spellcheck="false"
        placeholder="Link (https://…)" value="${esc(d.url)}" data-input="draft-url" data-enter="save" aria-label="Link">
      ${UI.urlError ? '<div class="err-line">Links must start with http:// or https://</div>' : ''}
    </div>` : ''}
    <div class="grow">
      <label class="lbl" for="f-b">${esc(KIND[k].second)}</label>
      <textarea id="f-b" class="field" rows="1" data-input="draft-b" data-grow="6" spellcheck="true">${esc(d.b)}</textarea>
    </div>
    <div class="foot">
      <button class="btn primary" data-act="save">Save</button>
      <button class="link-btn" id="clear-btn" data-act="clear" title="Clear (Ctrl+Backspace in an empty field)"${hasDraft() ? '' : ' hidden'}>Clear</button>
      <span class="hints">
        <span class="hint"><kbd>Enter</kbd> save · <kbd>Alt+Enter</kbd> save and add another · <kbd>Ctrl+P</kbd> project · <kbd>Alt+I/L/R/N</kbd> type · <kbd>Ctrl+Tab</kbd> search</span>
        <span class="hint">${CODE_HINT}</span>
      </span>
    </div>
  </div>`;
}

function projectChip(name, target) {
  const open = UI.picker && UI.picker.target === target;
  return `<span class="chip-wrap">
    <button class="chip" data-act="picker" data-target="${target}" title="Project (Ctrl+P)">
      <span class="name">${esc(name)}</span><span class="caret">▾</span>
    </button>
    ${open ? renderPicker() : ''}
  </span>`;
}

function kindPills(current, act) {
  return `<span class="pills" role="radiogroup">${KINDS.map(k =>
    `<button class="pill${k === current ? ' on' : ''}" data-act="${act}" data-kind="${k}" role="radio" aria-checked="${k === current}" title="Alt+${KIND[k].key}">${kindLabel(k)}</button>`
  ).join('')}</span>`;
}

/** Grow a textarea with its content up to `data-grow` lines, then scroll. */
function autosize(el) {
  if (!el || !el.dataset.grow) return;
  const lines = +el.dataset.grow;
  const cs = getComputedStyle(el);
  const line = parseFloat(cs.lineHeight) || 20;
  const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth), line * lines + pad) + 'px';
}

function focusMain() {
  const el = $('#f-a');
  if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}

function updateDraftTag() {
  $('#draft-tag').hidden = !(UI.draftLabel && hasDraft());
}

function setKind(k) {
  if (!KINDS.includes(k) || S.settings.lastKind === k) return;
  S.settings.lastKind = k;
  UI.urlError = false;
  save();
  render();
}

function clearDraft() {
  UI.draft = { a: '', b: '', url: '' };
  UI.draftLabel = false;
  UI.urlError = false;
  render();
  focusMain();
}

function shake(el) {
  if (!el) return;
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
  el.addEventListener('animationend', () => el.classList.remove('shake'), { once: true });
  el.focus();
}

/**
 * Save the Capture form. Enter, Ctrl+Enter and the Save button hide the window afterwards
 * when "Hide after saving" is on. `keepOpen` (Alt+Enter) never hides: the form clears for the next entry.
 */
function saveCapture({ keepOpen = false } = {}) {
  const k = S.settings.lastKind;
  const a = UI.draft.a.trim();
  if (!a) { shake($('#f-a')); return; }
  const url = k === 'read' ? UI.draft.url.trim() : '';
  if (url && !isHttpUrl(url)) {
    UI.urlError = true;
    render();
    shake($('#f-url'));
    return;
  }
  const p = currentProject() || unsortedProject(S.projects);
  const b = UI.draft.b.replace(/\s+$/, '');
  const now = Date.now();
  const e = {
    id: rid('e'), projectId: p.id, kind: k, a, b, url,
    status: k === 'issue' ? (b.trim() ? 'fixed' : 'open') : '',
    read: false, t: now, updated: now,
  };
  S.entries.push(e);
  S.settings.lastProjectId = p.id;
  save();

  UI.draft = { a: '', b: '', url: '' };
  UI.draftLabel = false;
  UI.urlError = false;
  render();
  focusMain();
  if (!keepOpen && S.settings.hideAfterSave) {
    hideWindow(); // no notification: don't delay hiding for it
    return;
  }
  notify(`Saved · ${p.name} · ${KIND[k].label}${statusText(e)}`);
}

// ---------- Project picker ----------

function openPicker(target) {
  if (target === 'edit' && !UI.edit) return;
  UI.picker = { target, q: '', sel: 0 };
  render();
  $('#picker-q')?.focus();
}

function closePicker(refocus = true) {
  if (!UI.picker) return;
  const target = UI.picker.target;
  UI.picker = null;
  render();
  if (refocus) target === 'edit' ? $('#e-a')?.focus() : focusMain();
}

function pickerItems() {
  const q = UI.picker.q.trim();
  const ql = q.toLowerCase();
  const list = S.projects
    .filter(p => !p.archived && (!ql || p.name.toLowerCase().includes(ql)))
    .sort((x, y) => {
      // Name starts with the text first, then alphabetical.
      const xs = x.name.toLowerCase().startsWith(ql), ys = y.name.toLowerCase().startsWith(ql);
      return xs !== ys ? (xs ? -1 : 1) : x.name.localeCompare(y.name);
    })
    .map(p => ({ id: p.id, name: p.name }));
  if (q && !S.projects.some(p => p.name.toLowerCase() === ql)) list.push({ create: q });
  return list;
}

function renderPicker() {
  return `<div class="picker" role="dialog" aria-label="Choose project">
    <input id="picker-q" class="field" type="text" autocomplete="off" spellcheck="false" placeholder="Type to filter or create…"
      value="${esc(UI.picker.q)}" data-input="picker-q" data-enter="picker-choose">
    <ul id="picker-list">${renderPickerList()}</ul>
  </div>`;
}

function renderPickerList() {
  const items = pickerItems();
  if (!items.length) return `<li class="empty">Type a name to create a project</li>`;
  UI.picker.sel = Math.min(UI.picker.sel, items.length - 1);
  return items.map((it, i) => it.create
    ? `<li class="new${i === UI.picker.sel ? ' sel' : ''}" data-act="pick" data-i="${i}">+ New project "${esc(it.create)}"</li>`
    : `<li class="${i === UI.picker.sel ? 'sel' : ''}" data-act="pick" data-i="${i}">${esc(it.name)}</li>`
  ).join('');
}

function refreshPickerList() {
  const ul = $('#picker-list');
  if (!ul) return;
  ul.innerHTML = renderPickerList();
  ul.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
}

function movePicker(delta) {
  const n = pickerItems().length;
  if (!n) return;
  UI.picker.sel = (UI.picker.sel + delta + n) % n;
  refreshPickerList();
}

function choosePicker(i = UI.picker.sel) {
  const it = pickerItems()[i];
  if (!it) return;
  const id = it.create ? createProject(it.create).id : it.id;
  const target = UI.picker.target;
  UI.picker = null;
  if (target === 'edit') {
    editSetProject(id);
    render();
    $('#e-a')?.focus();
  } else {
    S.settings.lastProjectId = id;
    save();
    render();
    focusMain();
  }
}
