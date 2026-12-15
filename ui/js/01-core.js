'use strict';
// Helpers shared by every module: escaping, ids, timing, dates, icons, and the Tauri bridge.

const $ = (sel, root = document) => root.querySelector(sel);

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ESC_MAP[c]);
}

const ID_RE = /^[\w-]{1,64}$/;
function rid(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let s = '';
  for (const b of bytes) s += (b % 36).toString(36);
  return prefix + '-' + s;
}

function debounce(fn, ms) {
  let t = null;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  d.cancel = () => clearTimeout(t);
  return d;
}

function num(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function isHttpUrl(u) {
  try {
    const x = new URL(String(u).trim());
    return x.protocol === 'http:' || x.protocol === 'https:';
  } catch { return false; }
}
function cleanUrl(u) {
  const s = String(u ?? '').trim();
  return s && isHttpUrl(s) ? s : '';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function relDate(t, now = Date.now()) {
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return m === 1 ? '1 minute ago' : `${m} minutes ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return h === 1 ? '1 hour ago' : `${h} hours ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.floor(d / 7)} weeks ago`;
  const dt = new Date(t);
  const sameYear = dt.getFullYear() === new Date(now).getFullYear();
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]}${sameYear ? '' : ' ' + dt.getFullYear()}`;
}

function todayStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- Entry types ----------

const KINDS = ['issue', 'learn', 'read', 'note'];
const KIND = {
  issue: { label: 'Issue', key: 'I', code: 'KeyI', main: "What's wrong?", second: "Fix (leave empty if it's still open)", secondShort: 'Fix' },
  learn: { label: 'Learned', key: 'L', code: 'KeyL', main: 'What did you learn?', second: 'Detail', secondShort: 'Detail' },
  read: { label: 'Reading', key: 'R', code: 'KeyR', main: 'What is it?', second: 'Why read it', secondShort: 'Why read it' },
  note: { label: 'Note', key: 'N', code: 'KeyN', main: 'Note', second: 'More', secondShort: 'More' },
};
const KIND_BY_CODE = Object.fromEntries(KINDS.map(k => [KIND[k].code, k]));

/** A type label with its Alt letter underlined, e.g. <u>I</u>ssue. */
function kindLabel(k) {
  const { label, key } = KIND[k];
  const i = label.indexOf(key);
  return '<span>' + esc(label.slice(0, i)) + '<u>' + esc(key) + '</u>' + esc(label.slice(i + 1)) + '</span>';
}

// ---------- Icons (simple line icons) ----------

const ICON = {
  issue: '<path d="M12 3.8 2.8 19.8h18.4L12 3.8z"/><path d="M12 10v4.6M12 17.1v.2"/>',
  learn: '<path d="M9.2 17.5h5.6M10 20.5h4"/><path d="M12 3.2a6 6 0 0 0-3.6 10.8c.7.6 1 1.3 1 2v.4h5.2V16c0-.7.3-1.4 1-2A6 6 0 0 0 12 3.2z"/>',
  read: '<path d="M3 5.6c2.7-1.5 5.7-1.5 9 .6 3.3-2.1 6.3-2.1 9-.6v13.2c-2.7-1.4-5.7-1.4-9 .6-3.3-2-6.3-2-9-.6z"/><path d="M12 6.2v13.2"/>',
  note: '<path d="M5.5 3.5h9l4 4v13h-13z"/><path d="M14.5 3.5v4h4M8.5 11.5h7M8.5 15h5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  bin: '<path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 13h9l1-13M9.5 7V4.5h5V7"/>',
  link: '<path d="M13.5 4.5h6v6M19.5 4.5l-8.5 8.5M17.5 14v5.5h-13v-13H10"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
};
function icon(name) {
  return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
}
/** The coloured type icon for an entry (issue colour shows open/fixed). */
function typeIcon(e) {
  const st = e.kind === 'issue' ? ' ' + e.status : '';
  return `<span class="ti ${e.kind}${st}" title="${esc(KIND[e.kind].label)}">${icon(e.kind)}</span>`;
}

// ---------- Tauri bridge ----------

const TAURI = window.__TAURI__ || null;

function call(cmd, args = {}) {
  if (TAURI) return TAURI.core.invoke(cmd, args);
  return browserStub(cmd, args);
}

function onEvent(name, fn) {
  if (TAURI) TAURI.event.listen(name, e => fn(e.payload));
}

/** Lets the UI run in a plain browser for layout work. Uses sessionStorage, never the real data file. */
function browserStub(cmd, args) {
  const key = 'jot-browser-preview';
  switch (cmd) {
    case 'load_data': {
      const raw = sessionStorage.getItem(key);
      return Promise.resolve({ data: raw ? JSON.parse(raw) : null, unreadable: null, blocked: null, dataFile: '(browser preview)' });
    }
    case 'save_data': sessionStorage.setItem(key, args.json); return Promise.resolve();
    case 'get_status': return Promise.resolve({ hotkey: 'Ctrl+Alt+Space', hotkeyError: null, version: 'preview', dataFile: '(browser preview)', dataDir: '', devData: true, devBuild: true, autostart: false });
    case 'set_hotkey': return Promise.resolve(args.hotkey);
    case 'set_autostart': return Promise.resolve(args.enabled);
    case 'open_url': window.open(args.url, '_blank', 'noopener'); return Promise.resolve();
    default: return Promise.resolve(null);
  }
}

// ---------- Code formatting (display only; entries stay plain text) ----------
//
// ```label      a code block; text after the opening fence is a label (where it was run)
// commands
// ```           an unclosed block runs to the end of the text
// `text`        inline code
// Nothing else from Markdown. Every piece of text is escaped (via highlight → esc)
// before markup is added, and search highlights are applied per piece so they
// never cut across the code markup.

/** Footer hint for the text boxes. */
const CODE_HINT = 'Use <code class="ic">`backticks`</code> for commands, <code class="ic">```</code> for blocks';

/** Split text into { type: 'text' | 'block', text, label } pieces, by lines. */
function codeSegments(text) {
  const lines = String(text ?? '').split('\n');
  const segs = [];
  let buf = [];
  const flush = () => { if (buf.length) { segs.push({ type: 'text', text: buf.join('\n') }); buf = []; } };
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trimStart();
    if (!t.startsWith('```')) { buf.push(lines[i]); continue; }
    flush();
    const label = t.slice(3).trim();
    const code = [];
    i++;
    while (i < lines.length && lines[i].trim() !== '```') code.push(lines[i++]);
    segs.push({ type: 'block', label, text: code.join('\n') });
  }
  flush();
  return segs;
}

/** Escape, highlight and style `inline code` in one piece of plain text. */
function fmtInline(text, terms = []) {
  const s = String(text ?? '');
  const re = /`([^`\n]+)`/g;
  let html = '', pos = 0, m;
  while ((m = re.exec(s))) {
    html += highlight(s.slice(pos, m.index), terms) + `<code class="ic">${highlight(m[1], terms)}</code>`;
    pos = m.index + m[0].length;
  }
  return html + highlight(s.slice(pos), terms);
}

/**
 * Full formatting for the view mode. Raw block text goes into `blocks` (for Copy),
 * and each block's Copy button points at its index there.
 */
function fmtFull(text, terms = [], blocks = []) {
  return codeSegments(text).map(seg => {
    if (seg.type === 'text') return `<div class="ft">${fmtInline(seg.text, terms)}</div>`;
    const i = blocks.push(seg.text) - 1;
    return `<div class="cb">
      <div class="cb-top">${seg.label ? `<span class="cb-label">${esc(seg.label)}</span>` : ''}<button class="cb-copy" data-act="copy-code" data-i="${i}">Copy</button></div>
      <pre>${highlight(seg.text, terms)}</pre>
    </div>`;
  }).join('');
}

/** One-line preview for a result row: inline code only, or the first command line of a block in monospace. */
function fmtPreview(text, terms = [], fallback = '') {
  for (const seg of codeSegments(text)) {
    const line = seg.text.split('\n').find(l => l.trim());
    if (!line) continue;
    return seg.type === 'block' ? `<code class="ic mono-line">${highlight(line, terms)}</code>` : fmtInline(line, terms);
  }
  return fallback ? highlight(fallback, terms) : '';
}

/** Copy text to the clipboard. Falls back to the older copy command if the Clipboard API is refused. */
function copyText(text) {
  const legacy = () => {
    const active = document.activeElement;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.className = 'offscreen';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    active?.focus?.();
    return ok ? Promise.resolve() : Promise.reject(new Error('copy failed'));
  };
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).catch(legacy);
  return legacy();
}
