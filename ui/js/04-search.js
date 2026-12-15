'use strict';
// Search view: filters, matching, ranking and highlighting.

const NO_TEXT_LIMIT = 50;
const TEXT_LIMIT = 200;

/** Split the search text into lower-case terms. "Quoted words" stay together as a phrase. */
function parseQuery(q) {
  const terms = [];
  const re = /"([^"]*)"?|(\S+)/g;
  let m;
  while ((m = re.exec(q))) {
    const t = (m[1] ?? m[2] ?? '').trim().toLowerCase();
    if (t && !terms.includes(t)) terms.push(t);
  }
  return terms;
}

// Lower-case text per entry, rebuilt only when data changes.
let hayCache = { version: -1, map: new Map() };
function hay(e) {
  if (hayCache.version !== dataVersion) hayCache = { version: dataVersion, map: new Map() };
  let h = hayCache.map.get(e);
  if (!h) {
    h = { a: e.a.toLowerCase(), b: e.b.toLowerCase(), url: e.url.toLowerCase(), p: projectName(e.projectId).toLowerCase() };
    hayCache.map.set(e, h);
  }
  return h;
}

function runSearch() {
  searchPending = false;
  UI.search.confirmDel = null;
  const f = UI.search;
  const terms = parseQuery(f.q);
  const cur = currentProject();
  const archived = new Set(S.projects.filter(p => p.archived).map(p => p.id));
  const kinds = f.kinds;
  const out = [];

  for (const e of S.entries) {
    if (f.scope === 'current' && cur && e.projectId !== cur.id) continue;
    if (!f.archived && archived.has(e.projectId) && !(f.scope === 'current' && cur)) continue;
    if (kinds.length && !kinds.includes(e.kind)) continue;
    if (f.openOnly && !(e.kind === 'issue' && e.status === 'open')) continue;
    if (f.unreadOnly && kinds.includes('read') && !(e.kind === 'read' && !e.read)) continue;
    let group = 0;
    if (terms.length) {
      const h = hay(e);
      let inA = false;
      let all = true;
      for (const t of terms) {
        if (h.a.includes(t)) { inA = true; continue; }
        if (!(h.b.includes(t) || h.url.includes(t) || h.p.includes(t))) { all = false; break; }
      }
      if (!all) continue;
      group = inA ? 0 : 1;
    } else {
      group = e.kind === 'issue' && e.status === 'open' && cur && e.projectId === cur.id ? 0 : 1;
    }
    out.push({ e, group });
  }
  out.sort((x, y) => x.group - y.group || y.e.t - x.e.t);
  f.all = out.map(r => r.e); // every match, for Copy as Markdown; only the first rows are drawn
  f.total = f.all.length;
  f.results = f.all.slice(0, terms.length ? TEXT_LIMIT : NO_TEXT_LIMIT);
  f.sel = Math.max(0, Math.min(f.sel, f.results.length - 1));
  renderResults();
}

const searchDebounced = debounce(runSearch, 80);
let searchPending = false;
function searchSoon() { searchPending = true; searchDebounced(); }
searchSoon.cancel = () => { searchPending = false; searchDebounced.cancel(); };
/** Run a waiting search now, so keys act on what's typed rather than on stale results. */
function searchSync() { if (searchPending) { searchSoon.cancel(); runSearch(); } }

/** Escape `text` and wrap every match of `terms` in <mark>. */
function highlight(text, terms) {
  if (!terms.length || !text) return esc(text);
  const low = text.toLowerCase();
  const ranges = [];
  for (const t of terms) {
    let i = low.indexOf(t);
    while (i !== -1) { ranges.push([i, i + t.length]); i = low.indexOf(t, i + t.length); }
  }
  if (!ranges.length) return esc(text);
  ranges.sort((x, y) => x[0] - y[0]);
  const merged = [ranges[0]];
  for (const r of ranges.slice(1)) {
    const last = merged[merged.length - 1];
    if (r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else merged.push(r);
  }
  let html = '';
  let pos = 0;
  for (const [s, e] of merged) {
    html += esc(text.slice(pos, s)) + '<mark>' + esc(text.slice(s, e)) + '</mark>';
    pos = e;
  }
  return html + esc(text.slice(pos));
}

function renderSearch() {
  const f = UI.search;
  const toggle = (act, on, label) =>
    `<button class="toggle${on ? ' on' : ''}" data-act="${act}" aria-pressed="${on}"><span class="box">${on ? icon('check') : ''}</span>${esc(label)}</button>`;
  return `<div class="search">
    <div class="sbar">
      <div class="sbox">
        ${renderScope()}
        ${icon('search')}
        <input id="q" type="text" autocomplete="off" spellcheck="false" placeholder="Search everything"
          value="${esc(f.q)}" data-input="search-q" data-enter="open-selected" aria-label="Search">
      </div>
    </div>
    <div class="filters">
      <span class="fkinds" role="group" aria-label="Type">${KINDS.map(k => {
        const on = f.kinds.includes(k);
        const name = `${KIND[k].label} (Alt+${KIND[k].key})`;
        return `<button class="fkind${on ? ' on' : ''}" data-act="fkind" data-kind="${k}" title="${name}" aria-label="${name}" aria-pressed="${on}">${icon(k)}</button>`;
      }).join('')}</span>
      <span class="fsep"></span>
      ${toggle('open-only', f.openOnly, 'Open issues')}
      ${toggle('archived', f.archived, 'Include archived')}
      ${f.kinds.includes('read') ? toggle('unread-only', f.unreadOnly, 'Unread') : ''}
      <span class="count" id="count"></span>
    </div>
    <div class="results" id="results" role="listbox"></div>
    <div class="sfoot">
      ${msgSlot()}
      <button class="btn small" id="copy-md" data-act="copy-md" title="Copy every match (Ctrl+Shift+C)"${f.all.length ? '' : ' disabled'}>${icon('copy')}Copy as Markdown</button>
      ${hintsToggle('search')}
    </div>
    ${UI.edit ? renderEdit() : ''}
  </div>`;
}

// ---------- Project dropdown (inside the search box) ----------

/** The scope in use: 'current' only means something while there's a current project. */
function activeScope() {
  return UI.search.scope === 'current' && currentProject() ? 'current' : 'all';
}

function renderScope() {
  const cur = currentProject();
  const open = !!UI.picker && UI.picker.target === 'scope';
  return `<span class="scope-wrap">
    <button class="scope-btn" id="scope-btn" data-act="scope-toggle" title="Project (Ctrl+P)" aria-haspopup="listbox" aria-expanded="${open}">
      <span class="name">${esc(activeScope() === 'current' ? cur.name : 'All projects')}</span><span class="caret">▾</span>
    </button>
    ${open ? `<ul class="scope-list" id="scope-list" role="listbox" tabindex="-1" aria-label="Project" aria-activedescendant="scope-${UI.picker.sel}">
      <li id="scope-0" role="option" data-act="scope-pick" data-i="0" aria-selected="${UI.picker.sel === 0}"${cur ? '' : ' aria-disabled="true"'}>${esc(cur ? cur.name : 'Current project')}</li>
      <li id="scope-1" role="option" data-act="scope-pick" data-i="1" aria-selected="${UI.picker.sel === 1}">All projects</li>
    </ul>` : ''}
  </span>`;
}

function openScope() {
  UI.search.confirmDel = null;
  UI.picker = { target: 'scope', q: '', sel: activeScope() === 'current' ? 0 : 1 };
  render();
  $('#scope-list')?.focus();
}

/** Close the dropdown on the live DOM, so a click elsewhere still reaches what was clicked. */
function closeScope(refocus = true) {
  UI.picker = null;
  $('#scope-list')?.remove();
  $('#scope-btn')?.setAttribute('aria-expanded', 'false');
  if (refocus) $('#q')?.focus();
}

function moveScope(i) {
  if (i === 0 && !currentProject()) return; // disabled
  UI.picker.sel = i;
  const list = $('#scope-list');
  if (!list) return;
  list.setAttribute('aria-activedescendant', 'scope-' + i);
  [...list.children].forEach((li, n) => li.setAttribute('aria-selected', n === i));
}

function chooseScope(i) {
  if (i === 0 && !currentProject()) return;
  UI.search.scope = i === 0 ? 'current' : 'all';
  UI.search.sel = 0;
  UI.picker = null;
  searchSoon.cancel();
  render();
  runSearch();
  $('#q')?.focus();
}

function renderResults() {
  const box = $('#results');
  if (!box) return;
  const f = UI.search;
  const terms = parseQuery(f.q);
  const now = Date.now();
  const copy = $('#copy-md');
  if (copy) copy.disabled = !f.all.length;
  const cnt = $('#count');
  if (cnt) cnt.textContent = f.total > f.results.length ? `${f.results.length} of ${f.total.toLocaleString()}` : (f.total === 1 ? '1 entry' : `${f.total.toLocaleString()} entries`);

  if (!f.results.length) {
    box.innerHTML = f.q.trim()
      ? `<div class="nothing"><p>Nothing matches "${esc(f.q.trim())}".</p><button class="btn" data-act="capture-as-note">Capture it as a new Note <kbd>Ctrl+Enter</kbd></button></div>`
      : `<div class="nothing"><p>${S.entries.length ? 'Nothing here with these filters.' : 'Nothing captured yet.'}</p></div>`;
    return;
  }
  box.innerHTML = f.results.map((e, i) => {
    const preview = fmtPreview(e.b, terms, e.kind === 'read' ? e.url : '');
    const badge = e.kind === 'issue' && e.status === 'open' ? '<span class="badge open">Open</span>'
      : e.kind === 'read' && !e.read ? '<span class="badge unread">Unread</span>' : '';
    return `<div class="row${i === f.sel ? ' sel' : ''}" data-act="open-entry" data-i="${i}" role="option" aria-selected="${i === f.sel}">
      ${typeIcon(e)}
      <div class="l1"><span class="a">${fmtInline(e.a, terms)}</span>${badge}</div>
      ${f.confirmDel === e.id
        ? `<span class="row-del">Delete? <button class="btn small danger" data-act="row-del-yes">Yes</button> · <button class="link-btn" data-act="row-del-no">Cancel</button></span>`
        : `<span class="meta">${esc(projectName(e.projectId))} · ${esc(relDate(e.t, now))}</span>`}
      ${preview ? `<div class="b">${preview}</div>` : ''}
    </div>`;
  }).join('');
  box.querySelector('.row.sel')?.scrollIntoView({ block: 'nearest' });
}

function moveSel(delta) {
  searchSync();
  const f = UI.search;
  if (!f.results.length) return;
  f.sel = Math.max(0, Math.min(f.results.length - 1, f.sel + delta));
  const rows = document.querySelectorAll('#results .row');
  rows.forEach((r, i) => { r.classList.toggle('sel', i === f.sel); r.setAttribute('aria-selected', i === f.sel); });
  rows[f.sel]?.scrollIntoView({ block: 'nearest' });
}

function openSelected() {
  searchSync();
  const e = UI.search.results[UI.search.sel];
  if (e) openEdit(e.id);
}

/** Ctrl+Enter in Search: open a Reading link, or capture the search text as a Note. */
function searchCtrlEnter() {
  searchSync();
  const f = UI.search;
  if (!f.results.length) { if (f.q.trim()) captureAsNote(); return; }
  const e = f.results[f.sel];
  if (e && e.kind === 'read' && e.url) openLink(e.url);
}

function captureAsNote() {
  const text = UI.search.q.trim();
  if (!text) return;
  UI.draft = { a: text, b: '', url: '' };
  S.settings.lastKind = 'note';
  save();
  showView('capture');
}

function openLink(url) {
  if (!isHttpUrl(url)) return;
  call('open_url', { url }).catch(err => notify(String(err), true));
}

function toggleKindFilter(k) {
  const ks = UI.search.kinds;
  const i = ks.indexOf(k);
  if (i >= 0) ks.splice(i, 1); else ks.push(k);
  if (!ks.includes('read')) UI.search.unreadOnly = false;
  UI.search.sel = 0;
  render();
}

// ---------- Delete from the results ----------

/** Del on a selected result: ask on its row ("Delete? Yes · Cancel"). */
function askDeleteResult() {
  searchSync();
  const e = UI.search.results[UI.search.sel];
  if (!e) return;
  UI.search.confirmDel = e.id;
  renderResults();
}

function cancelDeleteResult() {
  if (!UI.search.confirmDel) return;
  UI.search.confirmDel = null;
  renderResults();
}

/** Delete the asked-about entry, then select the next result (or the previous if it was last). */
function deleteResult() {
  const e = entryById(UI.search.confirmDel);
  UI.search.confirmDel = null;
  if (!e) { renderResults(); return; }
  S.entries.splice(S.entries.indexOf(e), 1);
  save();
  runSearch(); // keeps the same index, clamped to the new last row
  $('#q')?.focus();
  notify('Deleted');
}

// ---------- Copy as Markdown ----------

const MD_KINDS = { issue: 'Issues', learn: 'Learned', read: 'Reading', note: 'Notes' };
const MD_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Entries as Markdown. Pure: everything it needs is passed in.
 * criteria: { q, scope (name shown), kinds, openOnly, unreadOnly, archived, projectName(id) }
 * The user's text isn't escaped: it's pasted for reading, and escaping would mangle commands.
 */
function entriesToMarkdown(entries, criteria) {
  const oneLine = s => s.trim().replace(/\s+/g, ' ');
  const c = criteria;
  const head = [];
  if (c.q.trim()) head.push(`"${oneLine(c.q)}"`);
  head.push(c.scope);
  if (c.kinds.length) head.push(KINDS.filter(k => c.kinds.includes(k)).map(k => MD_KINDS[k]).join(', '));
  if (c.openOnly) head.push('open issues only');
  if (c.unreadOnly && c.kinds.includes('read')) head.push('unread only');
  if (c.archived) head.push('including archived');
  head.push(entries.length === 1 ? '1 entry' : `${entries.length} entries`);

  const parts = ['# Jot: ' + head.join(' · ')];
  for (const e of entries) {
    const d = new Date(e.t);
    const meta = [KIND[e.kind].label];
    if (e.kind === 'issue') meta.push(e.status === 'open' ? 'open' : 'fixed');
    if (e.kind === 'read') meta.push(e.read ? 'read' : 'unread');
    meta.push(c.projectName(e.projectId), `${d.getDate()} ${MD_MONTHS[d.getMonth()]} ${d.getFullYear()}`);
    parts.push(`## ${oneLine(e.a)}\n_${meta.join(' · ')}_`);
    if (e.kind === 'read' && e.url) parts.push(`<${e.url}>`);

    const body = e.b.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+|\s+$/g, '');
    if (e.kind === 'issue') {
      // A code block only works at the start of a line, so a fix that opens with one goes below the label.
      if (body) parts.push(/^\s*```/.test(body) ? '**Fix:**\n\n' + body : '**Fix:** ' + body);
      else if (e.status === 'open') parts.push('_No fix yet._');
    } else if (body) parts.push(body);
  }
  return parts.join('\n\n') + '\n';
}

/** Copy every match (not just the rows drawn), in result order. */
function copyResults() {
  searchSync();
  const f = UI.search;
  const n = f.all.length;
  if (!n) return;
  const md = entriesToMarkdown(f.all, {
    q: f.q, kinds: f.kinds, openOnly: f.openOnly, unreadOnly: f.unreadOnly, archived: f.archived,
    scope: activeScope() === 'current' ? currentProject().name : 'All projects', projectName,
  });
  copyText(md)
    .then(() => notify(`Copied ${n.toLocaleString()} ${n === 1 ? 'entry' : 'entries'} as Markdown`))
    .catch(() => notify("Couldn't copy to the clipboard", true))
    .finally(() => { if (UI.view === 'search' && !UI.edit && !UI.picker) $('#q')?.focus(); });
}
