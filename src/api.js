import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const bridge = window.projecto;

function cleanError(e) {
  const msg = String(e?.message || e);
  return new Error(msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
}

/** Calls a data-layer method in the main process. */
export async function api(method, ...args) {
  try {
    return await bridge.call(method, ...args);
  } catch (e) {
    throw cleanError(e);
  }
}

export const sys = new Proxy({}, {
  get: (_t, name) => async (...args) => {
    try {
      return await bridge[name](...args);
    } catch (e) {
      throw cleanError(e);
    }
  },
});

export const REPO_URL = 'https://github.com/jviaches/projecto';
export const SPONSOR_URL = 'https://github.com/sponsors/jviaches';
export const COFFEE_URL = 'https://buymeacoffee.com/jviaches';
export const SITE_URL = 'https://jviaches.github.io/projecto/';
export const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`;
export const DEVELOPER_URL = 'https://projscope.com';
export const pathForFile = (file) => bridge.pathForFile(file);
export const onOpenedFileChanged = (cb) => bridge.onOpenedFileChanged(cb);
export const onUpdateStatus = (cb) => bridge.onUpdateStatus(cb);

// ---- data refresh: any mutation bumps `rev`, and every useData re-fetches ----
export const DataContext = createContext({ rev: 0, bump: () => {} });
export const useRev = () => useContext(DataContext);

export function useData(fn, deps = []) {
  const { rev } = useRev();
  const [state, setState] = useState({ data: undefined, error: null, loading: true });
  const seq = useRef(0);
  const reload = useCallback(() => {
    const n = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    Promise.resolve()
      .then(fn)
      .then((data) => n === seq.current && setState({ data, error: null, loading: false }))
      .catch((error) => n === seq.current && setState({ data: undefined, error, loading: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { reload(); }, [reload, rev]);
  return { ...state, reload };
}

// ---- formatting ----
export function fmtBytes(n) {
  if (n === null || n === undefined) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i === 0 || n >= 100 ? 0 : 1)} ${u[i]}`;
}

export const DEFAULT_CURRENCY = 'CAD';

// Canadian formatting: CAD shows as $, other currencies get a prefix (US$, €…)
export function fmtMoney(n, currency = DEFAULT_CURRENCY) {
  try {
    return new Intl.NumberFormat('en-CA', { style: 'currency', currency }).format(n || 0);
  } catch {
    return `${(n || 0).toFixed(2)} ${currency}`;
  }
}

export function fmtDate(s) {
  if (!s) return '—';
  const d = s.length === 10 ? new Date(`${s}T00:00:00`) : new Date(s);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function fmtDateTime(s) {
  if (!s) return '—';
  return new Date(s).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fmtTime(s) {
  return new Date(s).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function fmtRelative(s) {
  if (!s) return '';
  const diff = (Date.now() - new Date(s).getTime()) / 1000;
  if (diff < 45) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} h ago`;
  if (diff < 86400 * 7) return `${Math.round(diff / 86400)} d ago`;
  return fmtDate(s);
}

export function dayLabel(s) {
  const d = new Date(s);
  const t = new Date();
  const y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

const pad = (n) => String(n).padStart(2, '0');
/** Local calendar date as YYYY-MM-DD (not UTC, so late evenings count as today). */
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => localDate();

/** 90 -> "1h 30m" */
export function fmtMinutes(m) {
  m = Math.round(m || 0);
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}

/** Hours with one decimal, for totals: 135 -> "2.3" */
export const fmtHours = (m) => (Math.round(((m || 0) / 60) * 10) / 10).toLocaleString('en-CA');

/** Live timer display: seconds -> "1:05:09" */
export function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  return `${Math.floor(sec / 3600)}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
}

/**
 * Reads a duration typed by the user and returns minutes, or null if it can't be read.
 * Accepts "1:30", "1.5", "1,5", "1.5h", "90m", "1h 30m", "1h30". A bare number means hours.
 */
export function parseDuration(text) {
  const s = String(text || '').trim().toLowerCase().replace(',', '.').replace(/\s+/g, '');
  if (!s) return null;
  let m;
  if ((m = s.match(/^(\d+):([0-5]?\d)$/))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = s.match(/^(\d+(?:\.\d+)?)h(?:(\d+)m?)?$/))) return Math.round(Number(m[1]) * 60 + Number(m[2] || 0));
  if ((m = s.match(/^(\d+)(?:m|min|mins)$/))) return Number(m[1]);
  if ((m = s.match(/^\d+(?:\.\d+)?$/))) return Math.round(Number(s) * 60);
  return null;
}

export const PROJECT_STATUS = {
  planning: 'Planning', active: 'Active', on_hold: 'On hold', completed: 'Completed', cancelled: 'Cancelled',
};
export const PROJECT_KINDS = ['Software', 'Hardware', 'Installation', 'Construction', 'Electrical', 'Research', 'Design', 'Event', 'Other'];
export const FILE_CATEGORIES = ['Document', 'Drawing', 'Electronics', 'Code', 'Spreadsheet', 'Presentation', 'Image', 'Video', 'Contract', 'Invoice', 'Archive', 'Other'];
export const PROJECT_COLORS = ['#0f766e', '#2563eb', '#7c3aed', '#c2410c', '#be123c', '#4d7c0f', '#a16207', '#475569'];

export const ext = (name) => (name.includes('.') ? name.split('.').pop().toLowerCase() : '');
export const isImage = (name) => ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext(name));
export const isPdf = (name) => ext(name) === 'pdf';
