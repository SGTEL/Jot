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
  f.total = out.length;
  f.results = out.slice(0, terms.length ? TEXT_LIMIT : NO_TEXT_LIMIT).map(r => r.e);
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
  const cur = currentProject();
  const toggle = (act, on, label) =>
    `<button class="toggle${on ? ' on' : ''}" data-act="${act}" aria-pressed="${on}"><span class="box">${on ? icon('check') : ''}</span>${esc(label)}</button>`;
  return `<div class="search">
    <div class="sbar">
      ${icon('search')}
      <input id="q" class="field" type="text" autocomplete="off" spellcheck="false" placeholder="Search everything"
        value="${esc(f.q)}" data-input="search-q" data-enter="open-selected" aria-label="Search">
    </div>
    <div class="filters">
      <span class="seg" role="group" aria-label="Project">
        <button class="${f.scope === 'current' ? 'on' : ''}" data-act="scope" data-scope="current" title="${cur ? esc(cur.name) : 'No project chosen'}">${cur ? esc(cur.name) : 'Current'}</button>
        <button class="${f.scope === 'all' ? 'on' : ''}" data-act="scope" data-scope="all" title="All projects">All</button>
      </span>
      <span class="fsep"></span>
      ${KINDS.map(k => `<button class="fchip${f.kinds.includes(k) ? ' on' : ''}" data-act="fkind" data-kind="${k}" title="Alt+${KIND[k].key}">${icon(k)}${esc(KIND[k].label)}</button>`).join('')}
      <span class="fsep"></span>
      ${toggle('open-only', f.openOnly, 'Open issues')}
      ${f.kinds.includes('read') ? toggle('unread-only', f.unreadOnly, 'Unread') : ''}
      ${f.more ? toggle('archived', f.archived, 'Include archived') : `<button class="link-btn" data-act="more">More</button>`}
      <span class="count" id="count"></span>
    </div>
    <div class="results" id="results" role="listbox"></div>
    <div class="sfoot">${hintsToggle('search')}</div>
    ${UI.edit ? renderEdit() : ''}
  </div>`;
}

function renderResults() {
  const box = $('#results');
  if (!box) return;
  const f = UI.search;
  const terms = parseQuery(f.q);
  const now = Date.now();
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
