import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, sys, pathForFile, useRev } from './api.js';

// ---------- icons (stroke icons, 24px grid) ----------
const PATHS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  folder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',
  upload: 'M12 16V4M7 9l5-5 5 5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
  download: 'M12 4v12M7 11l5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  receipt: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6M9 16h3',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  minus: 'M5 12h14',
  trendUp: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  trendDown: 'M3 7l6 6 4-4 8 8M15 17h6v-6',
  comment: 'M4 5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10l-5 4v-4H5a1 1 0 0 1-1-1z',
  panel: 'M3 5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM15 4v16',
  checkSquare: 'M4 4h16v16H4zM8 12l3 3 5-6',
  note: 'M5 3h10l4 4v14H5zM9 9h6M9 13h6M9 17h4',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  archive: 'M3 4h18v4H3zM5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  restore: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  x: 'M6 6l12 12M18 6 6 18',
  chevronRight: 'M9 6l6 6-6 6',
  chevronLeft: 'M15 6l-6 6 6 6',
  chevronDown: 'M6 9l6 6 6-6',
  layers: 'M12 3 2 8l10 5 10-5zM2 13l10 5 10-5M2 17.5 12 22.5l10-5',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  alert: 'M12 3 2 20h20zM12 10v4M12 17v.5',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  move: 'M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20',
  play: 'M8 5.5v13l11-6.5z',
  stop: 'M7 7h10v10H7z',
  briefcase: 'M3 8a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM8 7V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M3 13h18',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  chart: 'M4 20V11M10 20V5M16 20v-6M21 20H3',
  printer: 'M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z',
  filter: 'M3 5h18l-7 8v6l-4 2v-8z',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z',
  timer: 'M10 2h4M12 14l3-3M12 6a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  github: 'M9 19c-5 1.5-5-2.5-7-3m14 6v-3.9a3.4 3.4 0 0 0-.9-2.6c3.1-.3 6.4-1.5 6.4-7A5.4 5.4 0 0 0 20 4.8 5.1 5.1 0 0 0 19.9 1S18.7.7 16 2.5a13.4 13.4 0 0 0-7 0C6.3.7 5.1 1 5.1 1A5.1 5.1 0 0 0 5 4.8a5.4 5.4 0 0 0-1.5 3.8c0 5.4 3.3 6.6 6.4 7a3.4 3.4 0 0 0-.9 2.6V22',
  refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  coins: 'M8 8a6 3 0 1 0 0 .01M2 8v4c0 1.7 2.7 3 6 3s6-1.3 6-3V8M10 15.5V18c0 1.7 2.7 3 6 3s6-1.3 6-3v-6c0-1.7-2.7-3-6-3',
};

export function Icon({ name, size = 16, className = '', strokeWidth = 1.8, filled = false }) {
  return (
    <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth={name === 'more' ? 3.2 : strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] || PATHS.file} />
    </svg>
  );
}

export function Button({ icon, children, variant = 'default', size, className = '', ...rest }) {
  return (
    <button type="button" className={`btn btn-${variant} ${size ? `btn-${size}` : ''} ${className}`} {...rest}>
      {icon && <Icon name={icon} size={size === 'sm' ? 14 : 16} />}
      {children && <span>{children}</span>}
    </button>
  );
}

export function IconButton({ icon, title, className = '', ...rest }) {
  return (
    <button type="button" className={`icon-btn ${className}`} title={title} aria-label={title} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

export function Badge({ children, tone = 'neutral', dot }) {
  return <span className={`badge badge-${tone}`}>{dot && <i className="badge-dot" />}{children}</span>;
}

/** Business projects count for tax reports; personal / hobby projects are kept out of them. */
export function UseBadge({ business, compact }) {
  return business
    ? <span className="use-badge use-business" title="Business project: included in tax reports"><Icon name="briefcase" size={12} />{!compact && 'Business'}</span>
    : <span className="use-badge use-personal" title="Personal / hobby project: not a business expense"><Icon name="user" size={12} />{!compact && 'Personal'}</span>;
}

/** Star button that adds a project to / removes it from Favorites. */
export function FavoriteButton({ project, className = '', size = 15 }) {
  const { bump } = useRev();
  const { error } = useFeedback();
  const on = !!project.favorite;
  const label = on ? 'Remove from favorites' : 'Add to favorites';
  return (
    <button type="button" className={`fav-btn ${on ? 'on' : ''} ${className}`} title={label} aria-label={label} aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation();
        api('setFavorite', project.id, !on).then(bump).catch(error);
      }}>
      <Icon name="star" size={size} filled={on} strokeWidth={1.7} />
    </button>
  );
}

export function Empty({ icon = 'folder', title, children, action }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon name={icon} size={26} strokeWidth={1.5} /></div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Field({ label, hint, children, span }) {
  return (
    <label className={`field ${span ? `span-${span}` : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Modal({ title, onClose, children, footer, width = 560, layer = '' }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className={`overlay ${layer}`} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={{ width }} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <h2>{title}</h2>
          <IconButton icon="x" title="Close" onClick={onClose} />
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function Drawer({ onClose, children, width = 520 }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay overlay-drawer" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <aside className="drawer" style={{ width }}>{children}</aside>
    </div>
  );
}

// ---------- toasts & confirm dialogs (app-wide) ----------
const FeedbackContext = createContext(null);
export const useFeedback = () => useContext(FeedbackContext);

export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [confirmState, setConfirmState] = useState(null);
  const idRef = useRef(0);

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback((message, opts = {}) => {
    const id = ++idRef.current;
    setToasts((t) => [...t, { id, message, tone: opts.tone || 'info', action: opts.action, sticky: opts.sticky }]);
    if (!opts.sticky) setTimeout(() => dismiss(id), opts.tone === 'error' ? 6000 : 3500);
    return id;
  }, [dismiss]);
  const error = useCallback((e) => toast(e?.message || String(e), { tone: 'error' }), [toast]);

  const confirm = useCallback((opts) => new Promise((resolve) => setConfirmState({ ...opts, resolve })), []);
  const closeConfirm = (v) => { confirmState?.resolve(v); setConfirmState(null); };

  // Escape answers "No" and goes no further, so whatever is underneath (a dialog, drawer or viewer) stays open
  useEffect(() => {
    if (!confirmState) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); closeConfirm(false); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <FeedbackContext.Provider value={{ toast, error, confirm, dismiss }}>
      {children}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            <span>{t.message}</span>
            {t.action && (
              <Button size="sm" variant="primary" onClick={() => { t.action.onClick(); dismiss(t.id); }}>{t.action.label}</Button>
            )}
            <IconButton icon="x" title="Dismiss" onClick={() => dismiss(t.id)} />
          </div>
        ))}
      </div>
      {confirmState && (
        <Modal title={confirmState.title || 'Are you sure?'} onClose={() => closeConfirm(false)} width={440} layer="confirm-layer"
          footer={confirmState.danger ? <>
            {/* deleting is a Yes/No question, with "No" focused so a stray Enter deletes nothing */}
            <Button onClick={() => closeConfirm(false)} autoFocus>No</Button>
            <Button variant="danger" onClick={() => closeConfirm(true)}>Yes</Button>
          </> : <>
            <Button onClick={() => closeConfirm(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => closeConfirm(true)} autoFocus>{confirmState.confirmLabel || 'Confirm'}</Button>
          </>}>
          <p className="confirm-text">{confirmState.message}</p>
        </Modal>
      )}
    </FeedbackContext.Provider>
  );
}

/**
 * Small dropdown menu anchored to a trigger button. items: [{label, icon, onClick, danger}]
 * The menu is drawn on top of the whole window (not inside the table or card it sits in),
 * so it is never cut off; it opens upward when there is no room below.
 */
/**
 * Keeps a floating panel (rendered in a portal) next to its trigger: below it, or above when there's no room,
 * always inside the window. Closes on outside click, Escape, resize and scroll.
 */
function useFloating({ open, triggerRef, panelRef, align, onClose }) {
  const [style, setStyle] = useState(null);
  useLayoutEffect(() => {
    if (!open || !panelRef.current) { setStyle(null); return; }
    const anchor = triggerRef.current.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = panelRef.current;
    const gap = 4;
    const margin = 8;
    let top = anchor.bottom + gap;
    if (top + h > window.innerHeight - margin && anchor.top - gap - h >= margin) top = anchor.top - gap - h;
    top = Math.max(margin, Math.min(top, window.innerHeight - margin - h));
    let left = align === 'right' ? anchor.right - w : anchor.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - margin - w));
    setStyle({ top, left });
  }, [open, align, triggerRef, panelRef]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!panelRef.current?.contains(e.target) && !triggerRef.current?.contains(e.target)) onClose();
    };
    const onKey = (e) => e.key === 'Escape' && onClose();
    const onScroll = (e) => { if (!panelRef.current?.contains(e.target)) onClose(); }; // the trigger moved
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, onClose, triggerRef, panelRef]);

  return style || { top: 0, left: 0, visibility: 'hidden' };
}

export function Menu({ items, icon = 'more', title = 'More actions', align = 'right', label }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  const style = useFloating({ open, triggerRef: btnRef, panelRef: menuRef, align, onClose: close });

  return (
    <div className="menu-wrap">
      <button ref={btnRef} type="button" className={label ? `btn ${open ? 'active' : ''}` : `icon-btn ${open ? 'active' : ''}`}
        title={title} aria-label={label ? undefined : title}
        aria-haspopup="menu" aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>
        <Icon name={icon} strokeWidth={icon === 'more' ? 3.2 : 1.8} size={label ? 15 : 16} />
        {label}
        {label && <Icon name="chevronDown" size={14} />}
      </button>
      {open && createPortal(
        <div ref={menuRef} role="menu" className="menu menu-floating" style={style}
          onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
          {items.filter(Boolean).map((it) => (
            <button key={it.label} type="button" role="menuitem" className={`menu-item ${it.danger ? 'danger' : ''}`}
              onClick={() => { close(); it.onClick(); }}>
              {it.icon && <Icon name={it.icon} size={15} />}
              {it.hint ? <span className="menu-item-text"><span>{it.label}</span><small>{it.hint}</small></span> : it.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * A button that opens a checklist. `value` is an array of selected option values; empty means "any".
 * options: [{ value, label, icon?, render? }]
 */
export function MultiSelect({ label, value, options, onChange, anyLabel = 'Any', icon, width = 260, searchable }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const btnRef = useRef(null);
  const panelRef = useRef(null);
  const close = useCallback(() => { setOpen(false); setQ(''); }, []);
  const style = useFloating({ open, triggerRef: btnRef, panelRef, align: 'left', onClose: close });
  const sel = new Set(value);
  const shown = q ? options.filter((o) => o.label.toLocaleLowerCase().includes(q.toLocaleLowerCase())) : options;
  const toggle = (v) => onChange(sel.has(v) ? value.filter((x) => x !== v) : [...value, v]);
  const summary = value.length === 0 ? anyLabel
    : value.length === 1 ? (options.find((o) => o.value === value[0])?.label ?? '1 selected')
      : `${value.length} selected`;

  return (
    <div className="menu-wrap">
      <button ref={btnRef} type="button" className={`ms-trigger ${value.length ? 'has-value' : ''} ${open ? 'active' : ''}`}
        aria-haspopup="listbox" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        {icon && <Icon name={icon} size={14} />}
        <span className="ms-label">{label}</span>
        <span className="ms-value">{summary}</span>
        <Icon name="chevronDown" size={14} />
      </button>
      {open && createPortal(
        <div ref={panelRef} className="menu menu-floating ms-panel" style={{ ...style, width }} role="listbox" aria-multiselectable="true"
          onMouseDown={(e) => e.stopPropagation()}>
          {searchable && options.length > 6 && (
            <div className="ms-search">
              <Icon name="search" size={14} />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter…" />
            </div>
          )}
          <div className="ms-options">
            {shown.map((o) => (
              <label key={o.value} className={`ms-option ${sel.has(o.value) ? 'sel' : ''}`} role="option" aria-selected={sel.has(o.value)}>
                <input type="checkbox" checked={sel.has(o.value)} onChange={() => toggle(o.value)} />
                {o.render || o.label}
              </label>
            ))}
            {shown.length === 0 && <div className="ms-empty">No matches</div>}
          </div>
          <div className="ms-foot">
            <button type="button" className="link small" onClick={() => onChange(options.map((o) => o.value))}>Select all</button>
            <button type="button" className="link small" onClick={() => onChange([])} disabled={!value.length}>Clear ({anyLabel.toLowerCase()})</button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <nav className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id}
          className={`tab ${value === t.id ? 'active' : ''}`} onClick={() => onChange(t.id)}>
          <Icon name={t.icon} size={15} />{t.label}
          {t.count !== undefined && t.count !== null && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </nav>
  );
}

/** Page numbers to show: always first, last and the neighbours of the current page; gaps become "…". */
function pageList(page, pages) {
  const want = new Set([0, pages - 1, page - 1, page, page + 1]);
  if (page <= 2) [1, 2, 3].forEach((p) => want.add(p));
  if (page >= pages - 3) [pages - 4, pages - 3, pages - 2].forEach((p) => want.add(p));
  const nums = [...want].filter((p) => p >= 0 && p < pages).sort((a, b) => a - b);
  const out = [];
  nums.forEach((p, i) => {
    if (i && p - nums[i - 1] === 2) out.push(p - 1);
    else if (i && p - nums[i - 1] > 2) out.push(`gap${i}`);
    out.push(p);
  });
  return out;
}

// Click-to-sort for tables. `columns` maps a key to a function returning the value to sort by
// (number or string; empty values always sort last). Clicking a header cycles
// ascending → descending → back to the original order.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const isEmpty = (v) => v === null || v === undefined || v === '';

export function useSort(rows, columns) {
  const [sort, setSort] = useState(null); // { key, dir: 'asc' | 'desc' }
  const sorted = useMemo(() => {
    const get = sort && columns[sort.key];
    if (!get || !rows) return rows;
    const sign = sort.dir === 'desc' ? -1 : 1;
    return rows
      .map((row, index) => ({ row, index, v: get(row) }))
      .sort((a, b) => {
        if (isEmpty(a.v) || isEmpty(b.v)) {
          if (isEmpty(a.v) && isEmpty(b.v)) return a.index - b.index;
          return isEmpty(a.v) ? 1 : -1; // blanks last in both directions
        }
        const c = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : collator.compare(String(a.v), String(b.v));
        return c ? c * sign : a.index - b.index;
      })
      .map((x) => x.row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  const toggle = (key) => setSort((s) => {
    if (!s || s.key !== key) return { key, dir: 'asc' };
    return s.dir === 'asc' ? { key, dir: 'desc' } : null;
  });
  return { rows: sorted, sort, toggle };
}

// A table header cell that sorts by its column when clicked
export function SortTh({ id, sort, onSort, right, children }) {
  const active = sort?.key === id;
  return (
    <th className={`sortable ${right ? 'right' : ''}`} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={`sort-btn ${active ? 'active' : ''}`} onClick={() => onSort(id)}
        title={active ? (sort.dir === 'asc' ? 'Sorted ascending, click for descending' : 'Sorted descending, click to clear') : 'Sort by this column'}>
        {children}
        <span className={`sort-ind ${active ? sort.dir : ''}`} aria-hidden="true"><Icon name="chevronDown" size={12} /></span>
      </button>
    </th>
  );
}

export function Pager({ page, pageSize, total, onChange, noun = 'entries' }) {
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  if (total === 0) return null;
  const from = page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <nav className="pager" aria-label="Pages">
      <span className="pager-info">{from}–{to} of {total} {noun}</span>
      {pages > 1 && (
        <span className="pager-pages">
          <button type="button" className="pager-btn" disabled={page === 0} onClick={() => onChange(page - 1)} title="Newer" aria-label="Previous page">
            <Icon name="chevronLeft" size={15} />
          </button>
          {pageList(page, pages).map((p) => (typeof p === 'string'
            ? <span key={p} className="pager-gap">…</span>
            : (
              <button key={p} type="button" className={`pager-btn num ${p === page ? 'active' : ''}`}
                aria-current={p === page ? 'page' : undefined} onClick={() => onChange(p)}>{p + 1}</button>
            )))}
          <button type="button" className="pager-btn" disabled={page >= pages - 1} onClick={() => onChange(page + 1)} title="Older" aria-label="Next page">
            <Icon name="chevronRight" size={15} />
          </button>
        </span>
      )}
    </nav>
  );
}

export function Loading() {
  return <div className="loading"><span className="spinner" /></div>;
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="error-box">
      <Icon name="alert" /> <span>{error?.message || String(error)}</span>
      {onRetry && <Button size="sm" onClick={onRetry}>Retry</Button>}
    </div>
  );
}

// ---------- images ----------
export const imageUrl = (hash, ext) => (hash && ext ? `projecto://image/${hash}.${ext}` : null);

/** First letter (or digit) of a name, for avatars: "warehouse solar" -> "W" */
export function initial(name) {
  const ch = Array.from(String(name || '').trim()).find((c) => /[\p{L}\p{N}]/u.test(c));
  return (ch || '?').toLocaleUpperCase();
}

/** A project's picture, or the first letter of its name on the project color. */
export function ProjectAvatar({ project, size = 28, className = '' }) {
  const src = imageUrl(project.image_hash, project.image_ext);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.46), borderRadius: Math.max(5, Math.round(size * 0.24)) };
  if (src) return <img className={`avatar ${className}`} src={src} alt="" style={style} draggable={false} />;
  return (
    <span className={`avatar avatar-letter ${className}`} style={{ ...style, background: project.color || 'var(--accent)' }} aria-hidden="true">
      {initial(project.name)}
    </span>
  );
}

/** Full-size view of an image with optional actions. */
export function Lightbox({ src, title, onClose, actions }) {
  return (
    <Modal title={title || 'Image'} onClose={onClose} width={760} footer={actions}>
      <div className="lightbox"><img src={src} alt={title || ''} /></div>
    </Modal>
  );
}

/**
 * Small optional image: click (or drop an image on it) to choose one; with an image, click shows it large
 * with Replace / Remove. value: { hash, ext, name } or null. onChange receives the same shape or null.
 */
export function ImagePicker({ value, onChange, size = 40, placeholder, title = 'Image' }) {
  const { error, confirm } = useFeedback();
  const [over, setOver] = useState(false);
  const [viewing, setViewing] = useState(false);
  const store = (p) => api('storeImage', p).then((img) => onChange({ hash: img.hash, ext: img.ext, name: img.name })).catch(error);
  const pick = async () => {
    const [p] = await sys.pickFiles({ multiple: false, images: true, title: `Choose ${title.toLowerCase()}` });
    if (p) store(p);
  };
  const src = value ? imageUrl(value.hash, value.ext) : null;
  return (
    <>
      <button type="button" className={`img-pick ${src ? 'has-img' : ''} ${over ? 'over' : ''}`} style={{ width: size, height: size }}
        title={src ? `${title}: click to view, replace or remove` : `Add ${title.toLowerCase()} (optional). Click or drop an image here`}
        onClick={() => (src ? setViewing(true) : pick())}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault(); e.stopPropagation(); setOver(false);
          const f = e.dataTransfer.files[0];
          if (f) store(pathForFile(f));
        }}>
        {src ? <img src={src} alt="" draggable={false} /> : (placeholder || <Icon name="grid" size={Math.round(size * 0.4)} />)}
      </button>
      {viewing && src && (
        <Lightbox src={src} title={value.name || title} onClose={() => setViewing(false)} actions={<>
          <Button variant="ghost-danger" icon="trash" className="mr-auto" onClick={async () => {
            if (!(await confirm({ title: 'Remove this image?', message: `${title} will be removed when you save.`, danger: true }))) return;
            onChange(null); setViewing(false);
          }}>Remove</Button>
          <Button icon="upload" onClick={() => { setViewing(false); pick(); }}>Replace…</Button>
          <Button variant="primary" onClick={() => setViewing(false)}>Done</Button>
        </>} />
      )}
    </>
  );
}
