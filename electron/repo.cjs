// Data layer: SQLite schema, CRUD for every entity, and the activity (history) log.
// Plain Node module with no Electron imports, so it can be tested with `node`.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const { BlobStore } = require('./storage.cjs');

const now = () => new Date().toISOString();
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => localDate();
function weekStart(d = new Date()) {
  const x = new Date(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // Monday
  return localDate(x);
}
const monthStart = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
const MAX_ENTRY_MINUTES = 24 * 60;

function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDate(d);
}
const weekdayIndex = (iso) => (new Date(`${iso}T12:00:00`).getDay() + 6) % 7; // Monday = 0
const daysInMonth = (y, m0) => new Date(y, m0 + 1, 0).getDate();
const CHART_WEEKS = 12; // weeks shown in the hours-per-week charts
const HEAT_WEEKS = 26; // weeks shown in the activity calendar

/**
 * The period an Overview time widget covers and the one it is compared with.
 * Calendar periods (week, month, year) are compared with the same stretch of the previous one,
 * so "this month so far" is not set against a whole finished month.
 */
const TIME_RANGES = ['week', 'month', '30d', '90d', 'year', 'all'];
function timeRange(key, ref = new Date()) {
  const t = localDate(ref);
  const y = ref.getFullYear();
  const m = ref.getMonth();
  const d = ref.getDate();
  switch (key) {
    case 'week': return { key, label: 'This week', from: weekStart(ref), to: t, prevFrom: addDays(weekStart(ref), -7), prevTo: addDays(t, -7) };
    case 'month': {
      const py = m === 0 ? y - 1 : y;
      const pm = m === 0 ? 11 : m - 1;
      return { key, label: 'This month', from: monthStart(ref), to: t, prevFrom: `${py}-${pad(pm + 1)}-01`, prevTo: `${py}-${pad(pm + 1)}-${pad(Math.min(d, daysInMonth(py, pm)))}` };
    }
    case '30d': return { key, label: 'Last 30 days', from: addDays(t, -29), to: t, prevFrom: addDays(t, -59), prevTo: addDays(t, -30) };
    case '90d': return { key, label: 'Last 90 days', from: addDays(t, -89), to: t, prevFrom: addDays(t, -179), prevTo: addDays(t, -90) };
    case 'year': return { key, label: 'This year', from: `${y}-01-01`, to: t, prevFrom: `${y - 1}-01-01`, prevTo: `${y - 1}-${pad(m + 1)}-${pad(Math.min(d, daysInMonth(y - 1, m)))}` };
    case 'all': return { key, label: 'All time', from: null, to: t, prevFrom: null, prevTo: null };
    default: throw new Error('Unknown period');
  }
}
const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'];
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

/** Quantity without trailing zeros: 2 -> "2", 1.5 -> "1.5" */
const fmtQty = (q) => String(Math.round(q * 10000) / 10000);

/** Optional item link: adds https:// when missing, accepts only web links. */
function normalizeUrl(v, line) {
  let s = String(v ?? '').trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  let u;
  try { u = new URL(s); } catch { throw new Error(`Line ${line}: "${v}" is not a valid link`); }
  if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.')) throw new Error(`Line ${line}: "${v}" is not a valid web link`);
  return u.toString();
}

/** 90 -> "1h 30m" */
function fmtMinutes(m) {
  m = Math.round(m || 0);
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}

const DEFAULT_CURRENCY = 'CAD';

const PROJECT_STATUSES = ['planning', 'active', 'on_hold', 'completed', 'cancelled'];
const TASK_STATUSES = ['todo', 'doing', 'done'];
const INVOICE_STATUSES = ['draft', 'open', 'paid', 'cancelled'];

// Labels used when writing human-readable history entries for edits.
const FIELD_LABELS = {
  project: {
    name: 'Name', kind: 'Type', status: 'Status', client: 'Client', description: 'Description',
    start_date: 'Start date', due_date: 'Due date', budget: 'Budget', currency: 'Currency',
    color: 'Color', archived: 'Archived', hourly_rate: 'Hourly rate', image_hash: 'Image', image_ext: 'Image type', website: 'Website', folder: 'Folder',
    business: 'Use',
  },
  time: { date: 'Date', minutes: 'Duration', description: 'Description', billable: 'Billable', section_id: 'Section', task_id: 'Task' },
  section: { name: 'Name', description: 'Description', color: 'Color' },
  file: { name: 'Name', category: 'Category', description: 'Description', tags: 'Tags', section_id: 'Section' },
  invoice: {
    kind: 'Kind', number: 'Number', party: 'Party', issue_date: 'Issue date', due_date: 'Due date',
    amount: 'Subtotal', tax: 'Tax', currency: 'Currency', status: 'Status', file_id: 'Attachment',
    notes: 'Notes', section_id: 'Section', bill_to: 'Bill to',
  },
  task: {
    title: 'Title', details: 'Details', status: 'Status', priority: 'Priority', due_date: 'Due date',
    section_id: 'Section',
  },
  note: { title: 'Title', body: 'Text', section_id: 'Section' },
};

const MIGRATIONS = [
  `
  CREATE TABLE projects (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'Other',
    status TEXT NOT NULL DEFAULT 'planning',
    client TEXT,
    description TEXT,
    start_date TEXT,
    due_date TEXT,
    budget REAL,
    currency TEXT NOT NULL DEFAULT 'CAD',
    color TEXT,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE sections (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    color TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE files (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Document',
    description TEXT,
    tags TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE TABLE file_versions (
    id INTEGER PRIMARY KEY,
    file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    version_no INTEGER NOT NULL,
    blob_hash TEXT NOT NULL,
    original_name TEXT NOT NULL,
    size INTEGER NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(file_id, version_no)
  );
  CREATE TABLE invoices (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'expense',
    number TEXT,
    party TEXT,
    issue_date TEXT,
    due_date TEXT,
    amount REAL NOT NULL DEFAULT 0,
    tax REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'CAD',
    status TEXT NOT NULL DEFAULT 'open',
    file_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
    notes TEXT,
    paid_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    details TEXT,
    status TEXT NOT NULL DEFAULT 'todo',
    priority TEXT NOT NULL DEFAULT 'normal',
    due_date TEXT,
    completed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE notes (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE note_revisions (
    id INTEGER PRIMARY KEY,
    note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE activity (
    id INTEGER PRIMARY KEY,
    project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL,
    entity_id INTEGER,
    action TEXT NOT NULL,
    summary TEXT NOT NULL,
    data TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_sections_project ON sections(project_id);
  CREATE INDEX idx_files_project ON files(project_id);
  CREATE INDEX idx_versions_file ON file_versions(file_id);
  CREATE INDEX idx_versions_blob ON file_versions(blob_hash);
  CREATE INDEX idx_invoices_project ON invoices(project_id);
  CREATE INDEX idx_tasks_project ON tasks(project_id);
  CREATE INDEX idx_notes_project ON notes(project_id);
  CREATE INDEX idx_activity_project ON activity(project_id, created_at);
  CREATE INDEX idx_activity_created ON activity(created_at);
  `,
  // 2: hour tracking
  `
  ALTER TABLE projects ADD COLUMN hourly_rate REAL;
  CREATE TABLE time_entries (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
    task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    date TEXT NOT NULL,
    minutes INTEGER NOT NULL,
    description TEXT,
    billable INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_time_project ON time_entries(project_id, date);
  CREATE INDEX idx_time_task ON time_entries(task_id);
  CREATE TABLE timer (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
    task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    description TEXT,
    billable INTEGER NOT NULL DEFAULT 1,
    started_at TEXT NOT NULL
  );
  `,
  // 3: itemized invoices. Existing invoices get one line holding their previous amount.
  `
  CREATE TABLE invoice_items (
    id INTEGER PRIMARY KEY,
    invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    description TEXT NOT NULL,
    quantity REAL NOT NULL DEFAULT 1,
    unit TEXT,
    unit_price REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    url TEXT,
    image_hash TEXT,
    image_name TEXT,
    image_ext TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_items_invoice ON invoice_items(invoice_id, position);
  CREATE INDEX idx_items_image ON invoice_items(image_hash);
  ALTER TABLE projects ADD COLUMN image_hash TEXT;
  ALTER TABLE projects ADD COLUMN image_ext TEXT;
  INSERT INTO invoice_items (invoice_id, position, description, quantity, unit_price, total, created_at)
    SELECT id, 0, 'Amount (entered before itemization)', 1, amount, amount, created_at FROM invoices;
  `,
  // 4: business vs personal projects. Business projects are the ones reported for tax (CRA).
  `
  ALTER TABLE projects ADD COLUMN business INTEGER NOT NULL DEFAULT 1;
  CREATE INDEX idx_invoices_project_date ON invoices(project_id, issue_date);
  `,
  // 5: favorite projects, pinned at the top of the sidebar
  `
  ALTER TABLE projects ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;
  `,
  // 6: your business details (shown on printed invoices) and the client's address block on an invoice
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
  ALTER TABLE invoices ADD COLUMN bill_to TEXT;
  `,
  // 7: comments pinned to a spot on a page of a PDF version (x and y are fractions of the page, 0 to 1)
  `
  CREATE TABLE pdf_comments (
    id INTEGER PRIMARY KEY,
    version_id INTEGER NOT NULL REFERENCES file_versions(id) ON DELETE CASCADE,
    page INTEGER NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    body TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_pdf_comments_version ON pdf_comments(version_id, page);
  `,
  // 8: where the project lives on the web and on your disk
  `
  ALTER TABLE projects ADD COLUMN website TEXT;
  ALTER TABLE projects ADD COLUMN folder TEXT;
  `,
  // 9: every invoice line has its own section, so one invoice can be spread over several sections
  `
  ALTER TABLE invoice_items ADD COLUMN section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL;
  UPDATE invoice_items SET section_id = (SELECT section_id FROM invoices WHERE invoices.id = invoice_items.invoice_id);
  CREATE INDEX idx_items_section ON invoice_items(section_id);
  `,
];

/** A web address typed by the user: adds https:// when missing, accepts only http(s). Empty means none. */
function normalizeWebsite(v) {
  const t = String(v ?? '').trim();
  if (!t) return null;
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`); } catch { throw new Error('Website is not a valid address'); }
  if (!/^https?:$/.test(u.protocol) || !u.hostname) throw new Error('Website must start with http:// or https://');
  return u.href;
}

const PROFILE_DEFAULTS = {
  name: '', address: '', email: '', phone: '', tax_label: 'GST/HST no.', tax_number: '',
  payment_terms: '', footer: '', logo_hash: '', logo_ext: '',
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const asList = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]);

function normalizeReportFilters(x = {}) {
  const pick = (list, allowed) => [...new Set(asList(list).filter((v) => allowed.includes(v)))];
  const date = (v, label) => {
    if (!v) return null;
    if (!ISO_DATE.test(v)) throw new Error(`${label} must be a date (YYYY-MM-DD)`);
    return v;
  };
  const f = {
    from: date(x.from, 'From'),
    to: date(x.to, 'To'),
    use: ['business', 'personal'].includes(x.use) ? x.use : '',
    projectIds: [...new Set(asList(x.projectIds).map(Number).filter((n) => Number.isInteger(n) && n > 0))],
    projectStatuses: pick(x.projectStatuses, PROJECT_STATUSES),
    includeArchived: x.includeArchived !== false,
    kinds: pick(x.kinds, ['expense', 'income']),
    statuses: pick(x.statuses, INVOICE_STATUSES),
    currency: x.currency ? String(x.currency).trim().toUpperCase() : '',
    q: x.q ? String(x.q).trim() : '',
    withItems: !!x.withItems,
  };
  if (f.from && f.to && f.from > f.to) throw new Error('"From" is after "To"');
  return f;
}

/** true/false/1/0/"1"/"0"/"business"/"personal" → 1 or 0; anything else → fallback. */
function toFlag(v, fallback) {
  if (v === true || v === 1 || v === '1' || v === 'business') return 1;
  if (v === false || v === 0 || v === '0' || v === 'personal') return 0;
  return fallback;
}

const plain = (row) => (row ? { ...row } : row);
const clean = (v) => (v === undefined ? null : v);
const emptyToNull = (v) => (v === '' || v === undefined ? null : v);

function fmtValue(v) {
  if (v === null || v === undefined || v === '') return '—';
  const s = String(v);
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
}

class Repo {
  constructor(dataDir) {
    this.dataDir = dataDir;
    fs.mkdirSync(dataDir, { recursive: true });
    this.dbPath = path.join(dataDir, 'projecto.db');
    this.blobs = new BlobStore(path.join(dataDir, 'storage'));
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  close() {
    this.db.close();
  }

  // ---------- low-level helpers ----------
  all(sql, ...params) {
    return this.db.prepare(sql).all(...params.map(clean)).map(plain);
  }
  get(sql, ...params) {
    return plain(this.db.prepare(sql).get(...params.map(clean)));
  }
  run(sql, ...params) {
    return this.db.prepare(sql).run(...params.map(clean));
  }
  tx(fn) {
    this.db.exec('BEGIN');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  migrate() {
    const { user_version: v } = this.get('PRAGMA user_version');
    for (let i = v; i < MIGRATIONS.length; i++) {
      this.tx(() => {
        this.db.exec(MIGRATIONS[i]);
        this.db.exec(`PRAGMA user_version = ${i + 1}`);
      });
    }
  }

  log(projectId, entityType, entityId, action, summary, data) {
    this.run(
      'INSERT INTO activity (project_id, entity_type, entity_id, action, summary, data, created_at) VALUES (?,?,?,?,?,?,?)',
      projectId, entityType, entityId, action, summary, data ? JSON.stringify(data) : null, now(),
    );
  }

  /** Generic update: applies allowed fields, records a diff in the history. Returns changes. */
  updateRow(table, entityType, id, patch, allowed) {
    const before = this.get(`SELECT * FROM ${table} WHERE id = ?`, id);
    if (!before) throw new Error(`${entityType} ${id} not found`);
    const changes = {};
    for (const key of allowed) {
      if (!(key in patch)) continue;
      let val = patch[key];
      if (typeof val === 'string' && key !== 'body') val = val.trim();
      val = key === 'body' ? (val ?? '') : emptyToNull(val);
      if (typeof val === 'boolean') val = val ? 1 : 0;
      if (String(before[key] ?? '') !== String(val ?? '')) changes[key] = { from: before[key], to: val };
    }
    const keys = Object.keys(changes);
    if (!keys.length) return { before, changes };
    const sets = keys.map((k) => `${k} = ?`);
    const hasUpdated = 'updated_at' in before;
    if (hasUpdated) sets.push('updated_at = ?');
    const vals = keys.map((k) => changes[k].to);
    if (hasUpdated) vals.push(now());
    this.run(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    return { before, changes };
  }

  describeChanges(entityType, changes, resolve = {}) {
    const labels = FIELD_LABELS[entityType] || {};
    return Object.entries(changes).map(([k, { from, to }]) => {
      const r = resolve[k] || fmtValue;
      if (k === 'body' || k === 'description' || k === 'details' || k === 'notes') return `${labels[k] || k} edited`;
      return `${labels[k] || k}: ${r(from)} → ${r(to)}`;
    });
  }

  sectionName(id) {
    if (id === null || id === undefined) return 'General';
    return this.get('SELECT name FROM sections WHERE id = ?', id)?.name ?? 'General';
  }

  assertSection(projectId, sectionId) {
    if (sectionId === null || sectionId === undefined || sectionId === '') return null;
    const s = this.get('SELECT id FROM sections WHERE id = ? AND project_id = ?', sectionId, projectId);
    if (!s) throw new Error('Section does not belong to this project');
    return Number(sectionId);
  }

  // ---------- info ----------
  info() {
    return { dataDir: this.dataDir, dbPath: this.dbPath, storageDir: this.blobs.dir };
  }

  // ---------- projects ----------
  listProjects({ includeArchived = false } = {}) {
    return this.all(
      `SELECT p.*,
        (SELECT COUNT(*) FROM files f WHERE f.project_id = p.id AND f.deleted_at IS NULL) AS file_count,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status != 'done') AS open_tasks
       FROM projects p ${includeArchived ? '' : 'WHERE p.archived = 0'}
       ORDER BY p.archived, p.name COLLATE NOCASE, p.id`,
    );
  }

  getProject(id) {
    const project = this.get('SELECT * FROM projects WHERE id = ?', id);
    if (!project) throw new Error('Project not found');
    project.sections = this.listSections(id);
    project.stats = this.projectStats(id);
    return project;
  }

  projectStats(id) {
    const s = this.get(
      `SELECT
        (SELECT COUNT(*) FROM files WHERE project_id = ?1 AND deleted_at IS NULL) AS files,
        (SELECT COUNT(*) FROM file_versions v JOIN files f ON f.id = v.file_id WHERE f.project_id = ?1 AND f.deleted_at IS NULL) AS versions,
        (SELECT COALESCE(SUM(v.size),0) FROM file_versions v JOIN files f ON f.id = v.file_id WHERE f.project_id = ?1) AS bytes,
        (SELECT COUNT(*) FROM tasks WHERE project_id = ?1) AS tasks,
        (SELECT COUNT(*) FROM tasks WHERE project_id = ?1 AND status = 'done') AS tasks_done,
        (SELECT COUNT(*) FROM tasks WHERE project_id = ?1 AND status != 'done' AND due_date IS NOT NULL AND due_date < ?2) AS tasks_overdue,
        (SELECT COUNT(*) FROM notes WHERE project_id = ?1) AS notes,
        (SELECT COUNT(*) FROM invoices WHERE project_id = ?1) AS invoices,
        (SELECT COALESCE(SUM(minutes),0) FROM time_entries WHERE project_id = ?1) AS time_minutes,
        (SELECT COALESCE(SUM(minutes),0) FROM time_entries WHERE project_id = ?1 AND billable = 1) AS time_billable`,
      id, today(),
    );
    s.money = this.invoiceTotals(id);
    return s;
  }

  /** Totals per currency: income/expense, paid and outstanding. Cancelled and draft are excluded. */
  invoiceTotals(projectId, sectionId) {
    if (sectionId !== undefined) return this.sectionInvoiceTotals(projectId, sectionId);
    const where = ['project_id = ?', "status IN ('open','paid')"];
    const params = [projectId];
    const rows = this.all(
      `SELECT currency, kind, status,
         SUM(amount + tax) AS total,
         SUM(CASE WHEN status = 'open' AND due_date IS NOT NULL AND due_date < ? THEN amount + tax ELSE 0 END) AS overdue
       FROM invoices WHERE ${where.join(' AND ')} GROUP BY currency, kind, status`,
      today(), ...params,
    );
    const out = {};
    for (const r of rows) {
      const c = (out[r.currency] ??= {
        currency: r.currency, income: 0, expense: 0, incomePaid: 0, expensePaid: 0,
        incomeOutstanding: 0, expenseOutstanding: 0, overdue: 0,
      });
      c[r.kind] += r.total;
      if (r.status === 'paid') c[`${r.kind}Paid`] += r.total;
      else c[`${r.kind}Outstanding`] += r.total;
      c.overdue += r.overdue;
    }
    return Object.values(out);
  }

  /** The same totals for one section: an invoice spread over sections counts only the lines (and their share of the tax) that are in it. */
  sectionInvoiceTotals(projectId, sectionId) {
    const out = {};
    for (const inv of this.listInvoices(projectId, { sectionId })) {
      if (!['open', 'paid'].includes(inv.status)) continue;
      const c = (out[inv.currency] ??= {
        currency: inv.currency, income: 0, expense: 0, incomePaid: 0, expensePaid: 0,
        incomeOutstanding: 0, expenseOutstanding: 0, overdue: 0,
      });
      const total = inv.amount + inv.tax;
      c[inv.kind] += total;
      if (inv.status === 'paid') c[`${inv.kind}Paid`] += total;
      else c[`${inv.kind}Outstanding`] += total;
      if (inv.overdue) c.overdue += total;
    }
    return Object.values(out);
  }

  createProject(data) {
    const name = (data.name || '').trim();
    if (!name) throw new Error('Project name is required');
    const status = PROJECT_STATUSES.includes(data.status) ? data.status : 'planning';
    const img = this.checkProjectImage(data);
    const ts = now();
    return this.tx(() => {
      const r = this.run(
        `INSERT INTO projects (name, kind, status, client, description, start_date, due_date, budget, currency, color, hourly_rate, image_hash, image_ext, business, website, folder, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        name, emptyToNull(data.kind?.trim()) || 'Other', status, emptyToNull(data.client), emptyToNull(data.description),
        emptyToNull(data.start_date), emptyToNull(data.due_date), parseBudget(data.budget),
        (data.currency || DEFAULT_CURRENCY).toUpperCase(), emptyToNull(data.color), parseBudget(data.hourly_rate, 'Hourly rate'), img.image_hash, img.image_ext, toFlag(data.business, 1), normalizeWebsite(data.website), emptyToNull(String(data.folder ?? '').trim()), ts, ts,
      );
      const id = Number(r.lastInsertRowid);
      this.log(id, 'project', id, 'created', `Project "${name}" created`);
      for (const [i, s] of (data.sections || []).entries()) {
        if (s && s.trim()) this.insertSection(id, { name: s.trim() }, i);
      }
      return this.getProject(id);
    });
  }

  updateProject(id, patch) {
    if (patch.status && !PROJECT_STATUSES.includes(patch.status)) throw new Error('Invalid status');
    if ('name' in patch && !String(patch.name).trim()) throw new Error('Project name is required');
    if (patch.currency) patch.currency = String(patch.currency).toUpperCase();
    if ('budget' in patch) patch.budget = parseBudget(patch.budget);
    if ('hourly_rate' in patch) patch.hourly_rate = parseBudget(patch.hourly_rate, 'Hourly rate');
    if ('image_hash' in patch) Object.assign(patch, this.checkProjectImage(patch));
    if ('business' in patch) patch.business = toFlag(patch.business, 1);
    if ('website' in patch) patch.website = normalizeWebsite(patch.website);
    if ('folder' in patch) patch.folder = emptyToNull(String(patch.folder ?? '').trim());
    return this.tx(() => {
      const { changes } = this.updateRow('projects', 'project', id, patch, Object.keys(FIELD_LABELS.project));
      delete changes.image_ext;
      if (Object.keys(changes).length) {
        let action = 'updated';
        let summary = `Project details changed`;
        if (changes.archived) {
          action = changes.archived.to ? 'archived' : 'unarchived';
          summary = changes.archived.to ? 'Project archived' : 'Project restored from archive';
        } else if (changes.status && Object.keys(changes).length === 1) {
          action = 'status';
          summary = `Status changed to ${changes.status.to.replace('_', ' ')}`;
        }
        if (changes.business && Object.keys(changes).length === 1) {
          summary = changes.business.to ? 'Marked as a business project' : 'Marked as a personal project';
        }
        if (changes.image_hash && Object.keys(changes).length === 1) {
          summary = changes.image_hash.to ? (changes.image_hash.from ? 'Project image replaced' : 'Project image added') : 'Project image removed';
        }
        this.log(id, 'project', id, action, summary, {
          changes: this.describeChanges('project', changes, { image_hash: (v) => (v ? 'image' : 'none'), business: (v) => (Number(v) ? 'Business' : 'Personal') }),
        });
      }
      return this.getProject(id);
    });
  }

  /** Favorites are a view preference: no history entry, and the project's "updated" time stays as it is. */
  setFavorite(id, favorite) {
    const r = this.run('UPDATE projects SET favorite = ? WHERE id = ?', favorite ? 1 : 0, id);
    if (!r.changes) throw new Error('Project not found');
    return { id, favorite: favorite ? 1 : 0 };
  }

  async deleteProject(id) {
    this.run('DELETE FROM projects WHERE id = ?', id);
    await this.gcBlobs();
    return { ok: true };
  }

  /** Validates an optional project image ({ image_hash, image_ext } from storeImage, or nulls to remove). */
  checkProjectImage(data) {
    const hash = emptyToNull(data.image_hash);
    if (!hash) return { image_hash: null, image_ext: null };
    const ext = String(data.image_ext || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash) || !this.blobs.exists(hash)) throw new Error('Project image not found');
    if (!IMAGE_EXTS.includes(ext)) throw new Error('Unsupported image type');
    return { image_hash: hash, image_ext: ext };
  }

  // ---------- sections ----------
  listSections(projectId) {
    return this.all(
      `SELECT s.*,
        (SELECT COUNT(*) FROM files f WHERE f.section_id = s.id AND f.deleted_at IS NULL) AS file_count
       FROM sections s WHERE project_id = ? ORDER BY sort_order, id`,
      projectId,
    );
  }

  insertSection(projectId, data, order) {
    const name = (data.name || '').trim();
    if (!name) throw new Error('Section name is required');
    const sortOrder = order ?? (this.get('SELECT COALESCE(MAX(sort_order),-1)+1 AS n FROM sections WHERE project_id = ?', projectId).n);
    const r = this.run(
      'INSERT INTO sections (project_id, name, description, color, sort_order, created_at) VALUES (?,?,?,?,?,?)',
      projectId, name, emptyToNull(data.description), emptyToNull(data.color), sortOrder, now(),
    );
    const sid = Number(r.lastInsertRowid);
    this.log(projectId, 'section', sid, 'created', `Section "${name}" added`);
    return sid;
  }

  createSection(projectId, data) {
    return this.tx(() => {
      const sid = this.insertSection(projectId, data);
      this.touchProject(projectId);
      return this.get('SELECT * FROM sections WHERE id = ?', sid);
    });
  }

  updateSection(id, patch) {
    return this.tx(() => {
      const { before, changes } = this.updateRow('sections', 'section', id, patch, ['name', 'description', 'color']);
      if (Object.keys(changes).length) {
        const name = changes.name ? changes.name.to : before.name;
        this.log(before.project_id, 'section', id, 'updated', `Section "${name}" changed`, {
          changes: this.describeChanges('section', changes),
        });
        this.touchProject(before.project_id);
      }
      return this.get('SELECT * FROM sections WHERE id = ?', id);
    });
  }

  reorderSections(projectId, ids) {
    this.tx(() => ids.forEach((sid, i) => this.run('UPDATE sections SET sort_order = ? WHERE id = ? AND project_id = ?', i, sid, projectId)));
    return this.listSections(projectId);
  }

  /** What a section contains, so the UI can say what deleting it affects. */
  sectionUsage(id) {
    const s = this.get('SELECT * FROM sections WHERE id = ?', id);
    if (!s) throw new Error('Section not found');
    return {
      section: s,
      ...this.get(
        `SELECT
          (SELECT COUNT(*) FROM files WHERE section_id = ?1 AND deleted_at IS NULL) AS files,
          (SELECT COUNT(*) FROM files WHERE section_id = ?1 AND deleted_at IS NOT NULL) AS trashed_files,
          (SELECT COUNT(DISTINCT invoice_id) FROM invoice_items WHERE section_id = ?1) AS invoices,
          (SELECT COUNT(*) FROM tasks WHERE section_id = ?1) AS tasks,
          (SELECT COUNT(*) FROM notes WHERE section_id = ?1) AS notes,
          (SELECT COUNT(*) FROM time_entries WHERE section_id = ?1) AS time_entries`,
        id,
      ),
    };
  }

  /**
   * Deletes a section. General is not a stored section, so it can never be deleted.
   * deleteFiles: true  -> the section's files go to the Trash (restorable from there, into General)
   *              false -> the section's files move to General
   * Invoices, tasks, notes and time entries always move to General.
   */
  deleteSection(id, { deleteFiles = false } = {}) {
    return this.tx(() => {
      const s = this.get('SELECT * FROM sections WHERE id = ?', id);
      if (!s) throw new Error('Section not found');
      const files = this.all('SELECT id, name FROM files WHERE section_id = ? AND deleted_at IS NULL', id);
      if (deleteFiles) {
        const ts = now();
        for (const f of files) {
          this.run('UPDATE files SET deleted_at = ?, updated_at = ? WHERE id = ?', ts, ts, f.id);
          this.log(s.project_id, 'file', f.id, 'deleted', `Moved "${f.name}" to trash (section "${s.name}" deleted)`);
        }
      }
      this.run('DELETE FROM sections WHERE id = ?', id); // foreign keys move everything else to General
      const n = files.length;
      const what = !n ? 'it had no files'
        : deleteFiles ? `${n} file${n === 1 ? '' : 's'} moved to trash`
          : `${n} file${n === 1 ? '' : 's'} moved to General`;
      this.log(s.project_id, 'section', id, 'deleted', `Section "${s.name}" deleted: ${what}`, { deleteFiles, files: n });
      this.touchProject(s.project_id);
      return { ok: true, files: n, deletedFiles: deleteFiles ? n : 0 };
    });
  }

  touchProject(projectId) {
    this.run('UPDATE projects SET updated_at = ? WHERE id = ?', now(), projectId);
  }

  // ---------- files & versions ----------
  listFiles(projectId, { sectionId, includeDeleted = false, search } = {}) {
    const where = ['f.project_id = ?'];
    const params = [projectId];
    if (sectionId !== undefined && sectionId !== 'all') {
      if (sectionId === null) where.push('f.section_id IS NULL');
      else { where.push('f.section_id = ?'); params.push(sectionId); }
    }
    if (!includeDeleted) where.push('f.deleted_at IS NULL');
    if (search) {
      where.push('(f.name LIKE ? OR f.tags LIKE ? OR f.description LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    return this.all(
      `SELECT f.*, s.name AS section_name,
         v.version_no AS current_version, v.size AS current_size, v.created_at AS current_at, v.id AS current_version_id,
         (SELECT COUNT(*) FROM file_versions WHERE file_id = f.id) AS version_count
       FROM files f
       LEFT JOIN sections s ON s.id = f.section_id
       LEFT JOIN file_versions v ON v.id = (SELECT id FROM file_versions WHERE file_id = f.id ORDER BY version_no DESC LIMIT 1)
       WHERE ${where.join(' AND ')}
       ORDER BY f.updated_at DESC`,
      ...params,
    );
  }

  getFile(id) {
    const file = this.get(
      'SELECT f.*, s.name AS section_name FROM files f LEFT JOIN sections s ON s.id = f.section_id WHERE f.id = ?', id,
    );
    if (!file) throw new Error('File not found');
    file.versions = this.all('SELECT * FROM file_versions WHERE file_id = ? ORDER BY version_no DESC', id);
    file.invoices = this.all('SELECT id, number, party, kind FROM invoices WHERE file_id = ?', id);
    return file;
  }

  getVersion(versionId) {
    const v = this.get(
      'SELECT v.*, f.name AS file_name, f.project_id FROM file_versions v JOIN files f ON f.id = v.file_id WHERE v.id = ?',
      versionId,
    );
    if (!v) throw new Error('Version not found');
    v.blobPath = this.blobs.pathFor(v.blob_hash);
    return v;
  }

  /**
   * Adds files from disk. A file whose name matches an existing (non-deleted) file in the same
   * project section becomes a new version of it; otherwise a new file is created.
   * Returns one result per path: { fileId, versionNo, status: 'created' | 'versioned' | 'unchanged' }.
   */
  async addFiles(projectId, sectionId, paths, { category, note } = {}) {
    sectionId = this.assertSection(projectId, sectionId);
    const stored = [];
    for (const p of paths) stored.push({ path: p, name: path.basename(p), ...(await this.blobs.put(p)) });
    return this.tx(() => {
      const results = [];
      for (const s of stored) {
        const existing = this.get(
          `SELECT id FROM files WHERE project_id = ? AND deleted_at IS NULL AND lower(name) = lower(?) AND section_id IS ?`,
          projectId, s.name, sectionId,
        );
        if (existing) {
          results.push(this.insertVersion(existing.id, s, note));
        } else {
          const ts = now();
          const r = this.run(
            'INSERT INTO files (project_id, section_id, name, category, created_at, updated_at) VALUES (?,?,?,?,?,?)',
            projectId, sectionId, s.name, category || guessCategory(s.name), ts, ts,
          );
          const fileId = Number(r.lastInsertRowid);
          this.run(
            'INSERT INTO file_versions (file_id, version_no, blob_hash, original_name, size, note, created_at) VALUES (?,?,?,?,?,?,?)',
            fileId, 1, s.hash, s.name, s.size, emptyToNull(note) || 'Initial version', ts,
          );
          this.log(projectId, 'file', fileId, 'created', `Added file "${s.name}" to ${this.sectionName(sectionId)}`, {
            size: s.size, version: 1,
          });
          results.push({ fileId, versionNo: 1, status: 'created', name: s.name });
        }
      }
      this.touchProject(projectId);
      return results;
    });
  }

  insertVersion(fileId, stored, note, { force = false, action = 'version' } = {}) {
    const file = this.get('SELECT * FROM files WHERE id = ?', fileId);
    const last = this.get('SELECT * FROM file_versions WHERE file_id = ? ORDER BY version_no DESC LIMIT 1', fileId);
    if (!force && last && last.blob_hash === stored.hash) {
      return { fileId, versionNo: last.version_no, status: 'unchanged', name: file.name };
    }
    const versionNo = (last?.version_no || 0) + 1;
    const ts = now();
    this.run(
      'INSERT INTO file_versions (file_id, version_no, blob_hash, original_name, size, note, created_at) VALUES (?,?,?,?,?,?,?)',
      fileId, versionNo, stored.hash, stored.name, stored.size, emptyToNull(note), ts,
    );
    this.run('UPDATE files SET updated_at = ? WHERE id = ?', ts, fileId);
    const summary = action === 'restore'
      ? `Restored "${file.name}" to an earlier version (now v${versionNo})`
      : `Uploaded v${versionNo} of "${file.name}"`;
    this.log(file.project_id, 'file', fileId, action, summary, { version: versionNo, size: stored.size, note: emptyToNull(note) });
    return { fileId, versionNo, status: 'versioned', name: file.name };
  }

  async addVersion(fileId, srcPath, note) {
    const s = { name: path.basename(srcPath), ...(await this.blobs.put(srcPath)) };
    return this.tx(() => {
      const r = this.insertVersion(fileId, s, note);
      const { project_id } = this.get('SELECT project_id FROM files WHERE id = ?', fileId);
      this.touchProject(project_id);
      return r;
    });
  }

  restoreVersion(versionId) {
    const v = this.getVersion(versionId);
    return this.tx(() => {
      const r = this.insertVersion(
        v.file_id, { hash: v.blob_hash, name: v.original_name, size: v.size },
        `Restored from v${v.version_no}`, { force: true, action: 'restore' },
      );
      this.touchProject(v.project_id);
      return r;
    });
  }

  updateFile(id, patch) {
    return this.tx(() => {
      const before = this.get('SELECT * FROM files WHERE id = ?', id);
      if (!before) throw new Error('File not found');
      if ('section_id' in patch) patch.section_id = this.assertSection(before.project_id, patch.section_id);
      if ('name' in patch && !String(patch.name).trim()) throw new Error('File name is required');
      const { changes } = this.updateRow('files', 'file', id, patch, ['name', 'category', 'description', 'tags', 'section_id']);
      if (Object.keys(changes).length) {
        const name = changes.name ? changes.name.to : before.name;
        const action = changes.section_id && Object.keys(changes).length === 1 ? 'moved' : 'updated';
        const summary = action === 'moved'
          ? `Moved "${name}" to ${this.sectionName(changes.section_id.to)}`
          : `File "${name}" details changed`;
        this.log(before.project_id, 'file', id, action, summary, {
          changes: this.describeChanges('file', changes, { section_id: (v) => this.sectionName(v) }),
        });
        this.touchProject(before.project_id);
      }
      return this.getFile(id);
    });
  }

  deleteFile(id) {
    return this.tx(() => {
      const f = this.get('SELECT * FROM files WHERE id = ?', id);
      if (!f) throw new Error('File not found');
      this.run('UPDATE files SET deleted_at = ?, updated_at = ? WHERE id = ?', now(), now(), id);
      this.log(f.project_id, 'file', id, 'deleted', `Moved "${f.name}" to trash`);
      this.touchProject(f.project_id);
      return { ok: true };
    });
  }

  restoreFile(id) {
    return this.tx(() => {
      const f = this.get('SELECT * FROM files WHERE id = ?', id);
      if (!f) throw new Error('File not found');
      this.run('UPDATE files SET deleted_at = NULL, updated_at = ? WHERE id = ?', now(), id);
      this.log(f.project_id, 'file', id, 'restored', `Restored "${f.name}" from trash`);
      this.touchProject(f.project_id);
      return this.getFile(id);
    });
  }

  async purgeFile(id) {
    const f = this.get('SELECT * FROM files WHERE id = ?', id);
    if (!f) throw new Error('File not found');
    this.tx(() => {
      this.run('DELETE FROM files WHERE id = ?', id);
      this.log(f.project_id, 'file', id, 'purged', `Permanently deleted "${f.name}" and all its versions`);
    });
    await this.gcBlobs();
    return { ok: true };
  }

  /** Removes stored blobs no longer referenced by any file version or invoice item image. */
  async gcBlobs() {
    const used = new Set([
      ...this.all('SELECT DISTINCT blob_hash AS h FROM file_versions').map((r) => r.h),
      ...this.all('SELECT DISTINCT image_hash AS h FROM invoice_items WHERE image_hash IS NOT NULL').map((r) => r.h),
      ...this.all('SELECT DISTINCT image_hash AS h FROM projects WHERE image_hash IS NOT NULL').map((r) => r.h),
      this.getBusinessProfile().logo_hash,
    ].filter(Boolean));
    let removed = 0;
    for (const h of this.blobs.list()) {
      if (!used.has(h)) { await this.blobs.remove(h); removed++; }
    }
    return removed;
  }

  // ---------- comments on PDFs ----------
  listPdfComments(versionId) {
    this.getVersion(versionId);
    return this.all('SELECT * FROM pdf_comments WHERE version_id = ? ORDER BY page, y, x, id', versionId);
  }

  /** Counts per version, so the file drawer can show how many comments each version carries. */
  pdfCommentCounts(fileId) {
    return this.all(
      `SELECT v.id AS version_id, COUNT(c.id) AS comments, COALESCE(SUM(c.resolved = 0), 0) AS open
       FROM file_versions v JOIN pdf_comments c ON c.version_id = v.id WHERE v.file_id = ? GROUP BY v.id`, fileId,
    );
  }

  addPdfComment(versionId, data = {}) {
    const v = this.getVersion(versionId);
    const page = Math.trunc(Number(data.page));
    const x = Number(data.x);
    const y = Number(data.y);
    const body = String(data.body ?? '').trim();
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new Error('Invalid page');
    if (![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) throw new Error('Invalid position');
    if (!body) throw new Error('Write a comment first');
    if (body.length > 5000) throw new Error('That comment is too long');
    const ts = now();
    return this.tx(() => {
      const r = this.run('INSERT INTO pdf_comments (version_id, page, x, y, body, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
        versionId, page, x, y, body, ts, ts);
      this.log(v.project_id, 'file', v.file_id, 'comment', `Commented on page ${page} of "${v.file_name}" (v${v.version_no})`, { changes: [body] });
      return this.get('SELECT * FROM pdf_comments WHERE id = ?', Number(r.lastInsertRowid));
    });
  }

  /** Edits the text and/or marks a comment resolved. Only these two can change; the pin stays where it was put. */
  updatePdfComment(id, patch = {}) {
    const c = this.get('SELECT * FROM pdf_comments WHERE id = ?', id);
    if (!c) throw new Error('Comment not found');
    const sets = [];
    const params = [];
    if ('body' in patch) {
      const body = String(patch.body ?? '').trim();
      if (!body) throw new Error('Write a comment first');
      if (body.length > 5000) throw new Error('That comment is too long');
      sets.push('body = ?'); params.push(body);
    }
    if ('resolved' in patch) { sets.push('resolved = ?'); params.push(patch.resolved ? 1 : 0); }
    if (!sets.length) return c;
    this.run(`UPDATE pdf_comments SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...params, now(), id);
    return this.get('SELECT * FROM pdf_comments WHERE id = ?', id);
  }

  deletePdfComment(id) {
    const c = this.get('SELECT * FROM pdf_comments WHERE id = ?', id);
    if (!c) throw new Error('Comment not found');
    const v = this.getVersion(c.version_id);
    this.tx(() => {
      this.run('DELETE FROM pdf_comments WHERE id = ?', id);
      this.log(v.project_id, 'file', v.file_id, 'comment', `Deleted a comment on page ${c.page} of "${v.file_name}" (v${v.version_no})`, { changes: [c.body] });
    });
    return { ok: true };
  }

  // ---------- business profile (printed on invoices) ----------
  getBusinessProfile() {
    const out = { ...PROFILE_DEFAULTS };
    for (const r of this.all('SELECT key, value FROM settings WHERE key LIKE ?', 'profile.%')) {
      const k = r.key.slice('profile.'.length);
      if (k in out) out[k] = r.value ?? '';
    }
    return out;
  }

  /** Saves any of the profile fields; unknown keys are ignored. `logo_hash` must be a stored blob (see storeImage). */
  setBusinessProfile(patch = {}) {
    this.tx(() => {
      for (const k of Object.keys(PROFILE_DEFAULTS)) {
        if (!(k in patch)) continue;
        let v = patch[k] === null || patch[k] === undefined ? '' : String(patch[k]).trim();
        if (v.length > 2000) throw new Error('That text is too long');
        if (k === 'logo_hash' && v && !this.blobs.exists(v)) throw new Error('Logo image not found');
        if (k === 'logo_ext' && v && !IMAGE_EXTS.includes(v)) throw new Error('Invalid logo type');
        this.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', `profile.${k}`, v);
      }
    });
    return this.getBusinessProfile();
  }

  // ---------- invoices ----------
  /**
   * Invoices of a project. Every line has its own section, so an invoice can be spread over several.
   * With a section, only invoices with a line in it are listed, and the amounts are that section's part:
   * its lines plus the same share of the tax. `full_amount` / `full_tax` always hold the whole invoice.
   */
  listInvoices(projectId, { sectionId } = {}) {
    const rows = this.all(
      `SELECT i.*, f.name AS file_name,
         CASE WHEN i.status = 'open' AND i.due_date IS NOT NULL AND i.due_date < ? THEN 1 ELSE 0 END AS overdue
       FROM invoices i
       LEFT JOIN files f ON f.id = i.file_id
       WHERE i.project_id = ?
       ORDER BY COALESCE(i.issue_date, i.created_at) DESC, i.id DESC`,
      today(), projectId,
    );
    const lines = new Map();
    for (const it of this.all(
      `SELECT it.invoice_id, it.section_id, it.total, it.description, it.image_hash, it.image_ext
       FROM invoice_items it JOIN invoices i ON i.id = it.invoice_id
       WHERE i.project_id = ? ORDER BY it.invoice_id, it.position, it.id`, projectId,
    )) {
      if (!lines.has(it.invoice_id)) lines.set(it.invoice_id, []);
      lines.get(it.invoice_id).push(it);
    }
    const sectionNames = new Map(this.all('SELECT id, name FROM sections WHERE project_id = ?', projectId).map((x) => [x.id, x.name]));
    const nameOf = (id) => (id === null || id === undefined ? 'General' : sectionNames.get(id) ?? 'General');
    const scoped = sectionId !== undefined && sectionId !== 'all';
    const wanted = sectionId === undefined || sectionId === 'all' ? null : sectionId;
    const out = [];
    for (const inv of rows) {
      const all = lines.get(inv.id) ?? [];
      const mine = scoped ? all.filter((it) => (it.section_id ?? null) === wanted) : all;
      if (scoped && !mine.length && !(all.length === 0 && (inv.section_id ?? null) === wanted)) continue;
      const partial = mine.length < all.length;
      let amount = inv.amount;
      let tax = inv.tax;
      if (partial) {
        amount = Math.round(mine.reduce((n, it) => n + it.total, 0) * 100) / 100;
        tax = inv.amount ? Math.round(((inv.tax * amount) / inv.amount) * 100) / 100 : 0;
      }
      const img = mine.find((it) => it.image_hash);
      out.push({
        ...inv,
        amount, tax, partial, full_amount: inv.amount, full_tax: inv.tax,
        section_ids: [...new Set(all.map((it) => it.section_id ?? null))],
        section_name: [...new Set((all.length ? all.map((it) => it.section_id) : [inv.section_id]).map(nameOf))].join(', '),
        item_count: mine.length,
        first_item: mine[0]?.description ?? null,
        first_image: img ? `${img.image_hash}.${img.image_ext}` : null,
      });
    }
    return out;
  }

  getInvoice(id) {
    const inv = this.get(
      `SELECT i.*, s.name AS section_name, f.name AS file_name FROM invoices i
       LEFT JOIN sections s ON s.id = i.section_id LEFT JOIN files f ON f.id = i.file_id WHERE i.id = ?`, id,
    );
    if (!inv) throw new Error('Invoice not found');
    inv.items = this.listItems(id);
    return inv;
  }

  listItems(invoiceId) {
    return this.all('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY position, id', invoiceId);
  }

  /** Copies a picked image into the store so an invoice item can show it. Returns { hash, name, ext, size }. */
  async storeImage(srcPath) {
    const name = path.basename(srcPath);
    const ext = path.extname(name).slice(1).toLowerCase();
    if (!IMAGE_EXTS.includes(ext)) throw new Error(`Not an image: ${name}. Use ${IMAGE_EXTS.join(', ')}.`);
    const { size } = fs.statSync(srcPath);
    if (size > MAX_IMAGE_BYTES) throw new Error(`Image is too large (max ${MAX_IMAGE_BYTES / 1024 / 1024} MB)`);
    const r = await this.blobs.put(srcPath);
    return { hash: r.hash, name, ext, size: r.size };
  }

  /** Validates line items. Returns rows ready to insert plus the subtotal. */
  normalizeItems(items, { projectId, defaultSection = null } = {}) {
    if (!Array.isArray(items) || items.length === 0) throw new Error('An invoice needs at least one line item');
    if (items.length > 500) throw new Error('Too many line items (max 500)');
    let subtotal = 0;
    const rows = items.map((it, i) => {
      const description = String(it.description ?? '').trim();
      if (!description) throw new Error(`Line ${i + 1}: a description is required`);
      const quantity = it.quantity === '' || it.quantity === null || it.quantity === undefined ? 1 : Number(it.quantity);
      if (!Number.isFinite(quantity) || quantity === 0) throw new Error(`Line ${i + 1}: quantity must be a number other than 0`);
      const unitPrice = it.unit_price === '' || it.unit_price === null || it.unit_price === undefined ? 0 : Number(it.unit_price);
      if (!Number.isFinite(unitPrice)) throw new Error(`Line ${i + 1}: unit price must be a number`);
      const url = normalizeUrl(it.url, i + 1);
      let imageHash = emptyToNull(it.image_hash);
      let imageExt = null;
      if (imageHash) {
        if (!/^[0-9a-f]{64}$/.test(imageHash) || !this.blobs.exists(imageHash)) throw new Error(`Line ${i + 1}: image not found`);
        imageExt = String(it.image_ext || path.extname(it.image_name || '').slice(1) || '').toLowerCase();
        if (!IMAGE_EXTS.includes(imageExt)) throw new Error(`Line ${i + 1}: unsupported image type`);
      }
      const total = Math.round(quantity * unitPrice * 100) / 100;
      subtotal += total;
      // a line without a section goes where the invoice goes; an explicit empty value means General
      const sectionId = it.section_id === undefined ? defaultSection : this.assertSection(projectId, it.section_id);
      return {
        id: it.id ? Number(it.id) : null,
        section_id: sectionId,
        description,
        quantity: Math.round(quantity * 10000) / 10000,
        unit: emptyToNull(String(it.unit ?? '').trim()),
        unit_price: Math.round(unitPrice * 10000) / 10000,
        total,
        url,
        image_hash: imageHash,
        image_name: imageHash ? emptyToNull(it.image_name) : null,
        image_ext: imageExt,
      };
    });
    return { rows, subtotal: Math.round(subtotal * 100) / 100 };
  }

  /** Replaces an invoice's items and returns human-readable changes for the history. */
  writeItems(invoiceId, rows, currency) {
    const before = this.listItems(invoiceId);
    const byId = new Map(before.map((b) => [b.id, b]));
    const changes = [];
    const desc = (x) => `"${x.description}" (${fmtQty(x.quantity)}${x.unit ? ` ${x.unit}` : ''} × ${money(x.unit_price, currency)})`;
    for (const r of rows) {
      const b = r.id ? byId.get(r.id) : null;
      if (!b) { changes.push(`Added item ${desc(r)}`); continue; }
      byId.delete(r.id);
      const diffs = [];
      if (b.description !== r.description) diffs.push(`description "${b.description}" → "${r.description}"`);
      if (b.quantity !== r.quantity || (b.unit ?? null) !== r.unit) diffs.push(`quantity ${fmtQty(b.quantity)}${b.unit ? ` ${b.unit}` : ''} → ${fmtQty(r.quantity)}${r.unit ? ` ${r.unit}` : ''}`);
      if (b.unit_price !== r.unit_price) diffs.push(`price ${money(b.unit_price, currency)} → ${money(r.unit_price, currency)}`);
      if ((b.section_id ?? null) !== r.section_id) diffs.push(`section ${this.sectionName(b.section_id)} → ${this.sectionName(r.section_id)}`);
      if ((b.url ?? null) !== r.url) diffs.push(r.url ? (b.url ? 'link changed' : 'link added') : 'link removed');
      if ((b.image_hash ?? null) !== r.image_hash) diffs.push(r.image_hash ? (b.image_hash ? 'image replaced' : 'image added') : 'image removed');
      if (diffs.length) changes.push(`Changed item "${r.description}": ${diffs.join(', ')}`);
    }
    for (const b of byId.values()) changes.push(`Removed item ${desc(b)}`);
    const orderChanged = before.length === rows.length && rows.some((r, i) => r.id !== before[i]?.id);
    if (!changes.length && orderChanged) changes.push('Items reordered');

    this.run('DELETE FROM invoice_items WHERE invoice_id = ?', invoiceId);
    rows.forEach((r, i) => this.run(
      `INSERT INTO invoice_items (invoice_id, position, description, quantity, unit, unit_price, total, url, image_hash, image_name, image_ext, section_id, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      invoiceId, i, r.description, r.quantity, r.unit, r.unit_price, r.total, r.url, r.image_hash, r.image_name, r.image_ext, r.section_id, now(),
    ));
    return changes;
  }

  normalizeInvoice(projectId, data) {
    const out = { ...data };
    if ('kind' in out && !['income', 'expense'].includes(out.kind)) throw new Error('Invalid invoice kind');
    if ('status' in out && !INVOICE_STATUSES.includes(out.status)) throw new Error('Invalid invoice status');
    for (const k of ['amount', 'tax']) {
      if (k in out) {
        const n = out[k] === '' || out[k] === null ? 0 : Number(out[k]);
        if (!Number.isFinite(n)) throw new Error(`Invalid ${k}`);
        out[k] = Math.round(n * 100) / 100;
      }
    }
    if ('section_id' in out) out.section_id = this.assertSection(projectId, out.section_id);
    if ('file_id' in out && out.file_id) {
      const f = this.get('SELECT id FROM files WHERE id = ? AND project_id = ?', out.file_id, projectId);
      if (!f) throw new Error('Attachment does not belong to this project');
    }
    if (out.currency) out.currency = String(out.currency).toUpperCase();
    return out;
  }

  invoiceLabel(inv) {
    const kind = inv.kind === 'income' ? 'Invoice' : 'Expense';
    return `${kind}${inv.number ? ` #${inv.number}` : ''}${inv.party ? ` (${inv.party})` : ''}`;
  }

  /**
   * Creates an invoice. `items` is required; the amount is always the sum of the items.
   * (Older callers that pass only `amount` get a single "Amount" line.)
   */
  createInvoice(projectId, data) {
    const project = this.get('SELECT * FROM projects WHERE id = ?', projectId);
    if (!project) throw new Error('Project not found');
    const d = this.normalizeInvoice(projectId, { kind: 'expense', status: 'open', tax: 0, ...data });
    const items = data.items ?? [{ description: 'Amount', quantity: 1, unit_price: d.amount ?? 0 }];
    const { rows, subtotal } = this.normalizeItems(items, { projectId, defaultSection: d.section_id ?? null });
    // when every line is in one section, that is the invoice's section; a mixed invoice keeps the one it was given
    if (rows.every((x) => x.section_id === rows[0].section_id)) d.section_id = rows[0].section_id;
    const currency = d.currency || project.currency;
    const ts = now();
    return this.tx(() => {
      const r = this.run(
        `INSERT INTO invoices (project_id, section_id, kind, number, party, issue_date, due_date, amount, tax, currency, status, file_id, notes, paid_at, created_at, updated_at, bill_to)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        projectId, d.section_id ?? null, d.kind, emptyToNull(d.number), emptyToNull(d.party), emptyToNull(d.issue_date),
        emptyToNull(d.due_date), subtotal, d.tax, currency, d.status, emptyToNull(d.file_id),
        emptyToNull(d.notes), d.status === 'paid' ? ts : null, ts, ts, emptyToNull(d.bill_to),
      );
      const id = Number(r.lastInsertRowid);
      this.writeItems(id, rows.map((x) => ({ ...x, id: null })), currency);
      const inv = this.get('SELECT * FROM invoices WHERE id = ?', id);
      this.log(projectId, 'invoice', id, 'created',
        `${this.invoiceLabel(inv)} added: ${money(inv.amount + inv.tax, inv.currency)}, ${rows.length} item${rows.length === 1 ? '' : 's'}`,
        { changes: rows.map((x) => `${x.description}: ${fmtQty(x.quantity)}${x.unit ? ` ${x.unit}` : ''} × ${money(x.unit_price, currency)} = ${money(x.total, currency)}`) });
      this.touchProject(projectId);
      return this.getInvoice(id);
    });
  }

  updateInvoice(id, patch) {
    return this.tx(() => {
      const before = this.get('SELECT * FROM invoices WHERE id = ?', id);
      if (!before) throw new Error('Invoice not found');
      const d = this.normalizeInvoice(before.project_id, patch);
      delete d.amount; // derived from the items
      let itemChanges = [];
      if ('items' in patch) {
        const { rows, subtotal } = this.normalizeItems(patch.items, {
          projectId: before.project_id, defaultSection: 'section_id' in d ? d.section_id : before.section_id,
        });
        if (rows.every((x) => x.section_id === rows[0].section_id)) d.section_id = rows[0].section_id;
        const own = new Set(this.listItems(id).map((x) => x.id));
        for (const r of rows) if (r.id && !own.has(r.id)) r.id = null; // ids from elsewhere count as new lines
        itemChanges = this.writeItems(id, rows, d.currency || before.currency);
        d.amount = subtotal;
      }
      const { changes } = this.updateRow('invoices', 'invoice', id, d, ['amount', ...Object.keys(FIELD_LABELS.invoice)]);
      if (Object.keys(changes).length || itemChanges.length) {
        const inv = this.get('SELECT * FROM invoices WHERE id = ?', id);
        if (changes.status) this.run('UPDATE invoices SET paid_at = ? WHERE id = ?', inv.status === 'paid' ? now() : null, id);
        const onlyStatus = changes.status && Object.keys(changes).length === 1 && !itemChanges.length;
        this.log(before.project_id, 'invoice', id, onlyStatus ? 'status' : 'updated',
          onlyStatus ? `${this.invoiceLabel(inv)} marked ${inv.status}` : `${this.invoiceLabel(inv)} changed`, {
            changes: [
              ...this.describeChanges('invoice', changes, {
                section_id: (v) => this.sectionName(v),
                file_id: (v) => (v ? this.get('SELECT name FROM files WHERE id = ?', v)?.name ?? '—' : '—'),
                amount: (v) => money(v ?? 0, inv.currency),
                tax: (v) => money(v ?? 0, inv.currency),
              }),
              ...itemChanges,
            ],
          });
        this.touchProject(before.project_id);
      }
      return this.getInvoice(id);
    });
  }

  deleteInvoice(id) {
    return this.tx(() => {
      const inv = this.get('SELECT * FROM invoices WHERE id = ?', id);
      if (!inv) throw new Error('Invoice not found');
      this.run('DELETE FROM invoices WHERE id = ?', id);
      this.log(inv.project_id, 'invoice', id, 'deleted', `${this.invoiceLabel(inv)} deleted (${money(inv.amount + inv.tax, inv.currency)})`);
      this.touchProject(inv.project_id);
      return { ok: true };
    });
  }

  // ---------- tasks ----------
  listTasks(projectId, { sectionId } = {}) {
    const where = ['t.project_id = ?'];
    const params = [projectId];
    if (sectionId !== undefined && sectionId !== 'all') {
      if (sectionId === null) where.push('t.section_id IS NULL');
      else { where.push('t.section_id = ?'); params.push(sectionId); }
    }
    return this.all(
      `SELECT t.*, s.name AS section_name,
         (SELECT COALESCE(SUM(minutes),0) FROM time_entries e WHERE e.task_id = t.id) AS logged_minutes
       FROM tasks t LEFT JOIN sections s ON s.id = t.section_id
       WHERE ${where.join(' AND ')}
       ORDER BY CASE t.status WHEN 'doing' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END,
                CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
                t.due_date IS NULL, t.due_date, t.id DESC`,
      ...params,
    );
  }

  createTask(projectId, data) {
    const title = (data.title || '').trim();
    if (!title) throw new Error('Task title is required');
    const status = TASK_STATUSES.includes(data.status) ? data.status : 'todo';
    const sectionId = this.assertSection(projectId, data.section_id);
    const ts = now();
    return this.tx(() => {
      const r = this.run(
        `INSERT INTO tasks (project_id, section_id, title, details, status, priority, due_date, completed_at, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        projectId, sectionId, title, emptyToNull(data.details), status,
        ['low', 'normal', 'high'].includes(data.priority) ? data.priority : 'normal',
        emptyToNull(data.due_date), status === 'done' ? ts : null, ts, ts,
      );
      const id = Number(r.lastInsertRowid);
      this.log(projectId, 'task', id, 'created', `Task "${title}" added`);
      this.touchProject(projectId);
      return this.get('SELECT * FROM tasks WHERE id = ?', id);
    });
  }

  /** The tasks of every project that is not archived, for the board across projects. */
  allTasks() {
    return this.all(
      `SELECT t.*, s.name AS section_name, p.name AS project_name, p.business AS project_business,
         (SELECT COALESCE(SUM(minutes),0) FROM time_entries e WHERE e.task_id = t.id) AS logged_minutes
       FROM tasks t JOIN projects p ON p.id = t.project_id LEFT JOIN sections s ON s.id = t.section_id
       WHERE p.archived = 0
       ORDER BY CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
                t.due_date IS NULL, t.due_date, t.id DESC`,
    );
  }

  updateTask(id, patch) {
    return this.tx(() => {
      const before = this.get('SELECT * FROM tasks WHERE id = ?', id);
      if (!before) throw new Error('Task not found');
      if (patch.status && !TASK_STATUSES.includes(patch.status)) throw new Error('Invalid task status');
      if ('section_id' in patch) patch.section_id = this.assertSection(before.project_id, patch.section_id);
      if ('title' in patch && !String(patch.title).trim()) throw new Error('Task title is required');
      const { changes } = this.updateRow('tasks', 'task', id, patch, Object.keys(FIELD_LABELS.task));
      if (Object.keys(changes).length) {
        const title = changes.title ? changes.title.to : before.title;
        if (changes.status) this.run('UPDATE tasks SET completed_at = ? WHERE id = ?', changes.status.to === 'done' ? now() : null, id);
        let action = 'updated';
        let summary = `Task "${title}" changed`;
        if (changes.status && Object.keys(changes).length === 1) {
          action = changes.status.to === 'done' ? 'completed' : 'status';
          summary = changes.status.to === 'done'
            ? `Task "${title}" completed`
            : `Task "${title}" moved to ${changes.status.to === 'doing' ? 'in progress' : 'to do'}`;
        }
        this.log(before.project_id, 'task', id, action, summary, {
          changes: this.describeChanges('task', changes, { section_id: (v) => this.sectionName(v) }),
        });
        this.touchProject(before.project_id);
      }
      return this.get('SELECT * FROM tasks WHERE id = ?', id);
    });
  }

  deleteTask(id) {
    return this.tx(() => {
      const t = this.get('SELECT * FROM tasks WHERE id = ?', id);
      if (!t) throw new Error('Task not found');
      this.run('DELETE FROM tasks WHERE id = ?', id);
      this.log(t.project_id, 'task', id, 'deleted', `Task "${t.title}" deleted`);
      this.touchProject(t.project_id);
      return { ok: true };
    });
  }

  // ---------- notes (text documents with revision history) ----------
  listNotes(projectId, { sectionId } = {}) {
    const where = ['n.project_id = ?'];
    const params = [projectId];
    if (sectionId !== undefined && sectionId !== 'all') {
      if (sectionId === null) where.push('n.section_id IS NULL');
      else { where.push('n.section_id = ?'); params.push(sectionId); }
    }
    return this.all(
      `SELECT n.id, n.project_id, n.section_id, n.title, substr(n.body, 1, 200) AS excerpt, n.created_at, n.updated_at,
         s.name AS section_name, (SELECT COUNT(*) FROM note_revisions r WHERE r.note_id = n.id) AS revision_count
       FROM notes n LEFT JOIN sections s ON s.id = n.section_id
       WHERE ${where.join(' AND ')} ORDER BY n.updated_at DESC`,
      ...params,
    );
  }

  getNote(id) {
    const n = this.get('SELECT * FROM notes WHERE id = ?', id);
    if (!n) throw new Error('Note not found');
    n.revisions = this.all('SELECT * FROM note_revisions WHERE note_id = ? ORDER BY id DESC', id);
    return n;
  }

  createNote(projectId, data) {
    const title = (data.title || '').trim() || 'Untitled note';
    const sectionId = this.assertSection(projectId, data.section_id);
    const ts = now();
    return this.tx(() => {
      const r = this.run(
        'INSERT INTO notes (project_id, section_id, title, body, created_at, updated_at) VALUES (?,?,?,?,?,?)',
        projectId, sectionId, title, data.body || '', ts, ts,
      );
      const id = Number(r.lastInsertRowid);
      this.log(projectId, 'note', id, 'created', `Note "${title}" created`);
      this.touchProject(projectId);
      return this.getNote(id);
    });
  }

  /** Saving a note keeps the previous text as a revision. */
  updateNote(id, patch) {
    return this.tx(() => {
      const before = this.get('SELECT * FROM notes WHERE id = ?', id);
      if (!before) throw new Error('Note not found');
      if ('section_id' in patch) patch.section_id = this.assertSection(before.project_id, patch.section_id);
      if ('title' in patch && !String(patch.title).trim()) patch.title = 'Untitled note';
      if ('body' in patch && patch.body === null) patch.body = '';
      const { changes } = this.updateRow('notes', 'note', id, patch, ['title', 'body', 'section_id']);
      if (Object.keys(changes).length) {
        if (changes.title || changes.body) {
          this.run('INSERT INTO note_revisions (note_id, title, body, created_at) VALUES (?,?,?,?)', id, before.title, before.body, before.updated_at);
        }
        const title = changes.title ? changes.title.to : before.title;
        this.log(before.project_id, 'note', id, 'updated', `Note "${title}" edited`, {
          changes: this.describeChanges('note', changes, { section_id: (v) => this.sectionName(v) }),
        });
        this.touchProject(before.project_id);
      }
      return this.getNote(id);
    });
  }

  deleteNote(id) {
    return this.tx(() => {
      const n = this.get('SELECT * FROM notes WHERE id = ?', id);
      if (!n) throw new Error('Note not found');
      this.run('DELETE FROM notes WHERE id = ?', id);
      this.log(n.project_id, 'note', id, 'deleted', `Note "${n.title}" deleted`);
      this.touchProject(n.project_id);
      return { ok: true };
    });
  }

  // ---------- time tracking ----------
  /** Validates and fills a time entry (or timer) for a project. */
  normalizeTime(projectId, d, { partial = false } = {}) {
    const out = { ...d };
    if ('minutes' in out || !partial) {
      const m = Math.round(Number(out.minutes));
      if (!Number.isFinite(m) || m < 1) throw new Error('Duration must be at least 1 minute');
      if (m > MAX_ENTRY_MINUTES) throw new Error('One entry can be at most 24 hours');
      out.minutes = m;
    }
    if ('date' in out || !partial) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(out.date || '')) throw new Error('A valid date is required');
    }
    if ('task_id' in out) {
      if (out.task_id === '' || out.task_id === undefined) out.task_id = null;
      if (out.task_id !== null) {
        const t = this.get('SELECT id, section_id FROM tasks WHERE id = ? AND project_id = ?', out.task_id, projectId);
        if (!t) throw new Error('Task does not belong to this project');
        out.task_id = t.id;
        // Time on a task counts toward that task's section unless a section was chosen
        if (!partial && (out.section_id === undefined || out.section_id === null || out.section_id === '')) out.section_id = t.section_id;
      }
    }
    if ('section_id' in out) out.section_id = this.assertSection(projectId, out.section_id);
    if ('billable' in out) out.billable = out.billable === false || out.billable === 0 || out.billable === '0' ? 0 : 1;
    return out;
  }

  timeLabel(e) {
    const where = [e.task_id ? `"${this.get('SELECT title FROM tasks WHERE id = ?', e.task_id)?.title}"` : null,
      e.section_id ? this.sectionName(e.section_id) : null].filter(Boolean).join(', ');
    return `${fmtMinutes(e.minutes)}${e.description ? `: ${e.description}` : ''}${where ? ` (${where})` : ''}`;
  }

  listTimeEntries(projectId, { sectionId, taskId, from, to, limit = 500 } = {}) {
    const where = ['e.project_id = ?'];
    const params = [projectId];
    if (sectionId !== undefined && sectionId !== 'all') {
      if (sectionId === null) where.push('e.section_id IS NULL');
      else { where.push('e.section_id = ?'); params.push(sectionId); }
    }
    if (taskId) { where.push('e.task_id = ?'); params.push(taskId); }
    if (from) { where.push('e.date >= ?'); params.push(from); }
    if (to) { where.push('e.date <= ?'); params.push(to); }
    return this.all(
      `SELECT e.*, s.name AS section_name, t.title AS task_title
       FROM time_entries e LEFT JOIN sections s ON s.id = e.section_id LEFT JOIN tasks t ON t.id = e.task_id
       WHERE ${where.join(' AND ')} ORDER BY e.date DESC, e.id DESC LIMIT ?`,
      ...params, Math.min(Number(limit) || 500, 5000),
    );
  }

  createTimeEntry(projectId, data) {
    if (!this.get('SELECT id FROM projects WHERE id = ?', projectId)) throw new Error('Project not found');
    const d = this.normalizeTime(projectId, { billable: 1, section_id: null, task_id: null, ...data });
    const ts = now();
    return this.tx(() => {
      const r = this.run(
        `INSERT INTO time_entries (project_id, section_id, task_id, date, minutes, description, billable, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        projectId, d.section_id, d.task_id, d.date, d.minutes, emptyToNull(d.description?.trim?.() ?? d.description), d.billable, ts, ts,
      );
      const id = Number(r.lastInsertRowid);
      const e = this.get('SELECT * FROM time_entries WHERE id = ?', id);
      this.log(projectId, 'time', id, 'created', `Logged ${this.timeLabel(e)}`, { date: e.date, minutes: e.minutes });
      this.touchProject(projectId);
      return e;
    });
  }

  updateTimeEntry(id, patch) {
    return this.tx(() => {
      const before = this.get('SELECT * FROM time_entries WHERE id = ?', id);
      if (!before) throw new Error('Time entry not found');
      const d = this.normalizeTime(before.project_id, patch, { partial: true });
      const { changes } = this.updateRow('time_entries', 'time', id, d, Object.keys(FIELD_LABELS.time));
      if (Object.keys(changes).length) {
        const e = this.get('SELECT * FROM time_entries WHERE id = ?', id);
        this.log(before.project_id, 'time', id, 'updated', `Time entry changed: ${this.timeLabel(e)}`, {
          changes: this.describeChanges('time', changes, {
            minutes: (v) => (v ? fmtMinutes(v) : '—'),
            billable: (v) => (v ? 'yes' : 'no'),
            section_id: (v) => this.sectionName(v),
            task_id: (v) => (v ? this.get('SELECT title FROM tasks WHERE id = ?', v)?.title ?? '—' : '—'),
          }),
        });
        this.touchProject(before.project_id);
      }
      return this.get('SELECT * FROM time_entries WHERE id = ?', id);
    });
  }

  deleteTimeEntry(id) {
    return this.tx(() => {
      const e = this.get('SELECT * FROM time_entries WHERE id = ?', id);
      if (!e) throw new Error('Time entry not found');
      this.run('DELETE FROM time_entries WHERE id = ?', id);
      this.log(e.project_id, 'time', id, 'deleted', `Deleted time entry of ${e.date}: ${this.timeLabel(e)}`);
      this.touchProject(e.project_id);
      return { ok: true };
    });
  }

  /** Totals for a project: all time, this week, this month, billable value, and breakdowns. */
  timeSummary(projectId) {
    const p = this.get('SELECT hourly_rate, currency FROM projects WHERE id = ?', projectId);
    if (!p) throw new Error('Project not found');
    const s = this.get(
      `SELECT COALESCE(SUM(minutes),0) AS total,
         COALESCE(SUM(CASE WHEN billable = 1 THEN minutes END),0) AS billable,
         COALESCE(SUM(CASE WHEN date >= ?2 THEN minutes END),0) AS week,
         COALESCE(SUM(CASE WHEN date >= ?3 THEN minutes END),0) AS month,
         COUNT(*) AS entries, MIN(date) AS first_date, MAX(date) AS last_date
       FROM time_entries WHERE project_id = ?1`,
      projectId, weekStart(), monthStart(),
    );
    s.rate = p.hourly_rate;
    s.currency = p.currency;
    s.value = p.hourly_rate ? Math.round((s.billable / 60) * p.hourly_rate * 100) / 100 : null;
    s.bySection = this.all(
      `SELECT e.section_id, COALESCE(s.name, 'General') AS name, s.color, SUM(e.minutes) AS minutes
       FROM time_entries e LEFT JOIN sections s ON s.id = e.section_id
       WHERE e.project_id = ? GROUP BY e.section_id ORDER BY minutes DESC`, projectId,
    );
    s.byTask = this.all(
      `SELECT e.task_id, t.title, t.status, SUM(e.minutes) AS minutes
       FROM time_entries e JOIN tasks t ON t.id = e.task_id
       WHERE e.project_id = ? GROUP BY e.task_id ORDER BY minutes DESC LIMIT 10`, projectId,
    );
    return s;
  }

  /**
   * Time spent on a project in a time frame: 'week', 'month', 'lastmonth', 'year', 'all',
   * or 'custom' with from / to (YYYY-MM-DD, both inclusive, either may be left out).
   */
  projectTime(projectId, { range = 'month', from, to } = {}) {
    const p = this.get('SELECT hourly_rate, currency FROM projects WHERE id = ?', projectId);
    if (!p) throw new Error('Project not found');
    const periods = {
      week: () => [weekStart()],
      month: () => [monthStart()],
      lastmonth: () => { const end = addDays(monthStart(), -1); return [`${end.slice(0, 7)}-01`, end]; },
      year: () => [`${new Date().getFullYear()}-01-01`],
      all: () => [],
      custom: () => [from, to],
    };
    if (!Object.hasOwn(periods, range)) throw new Error('Unknown period');
    const [start, end] = periods[range]().map((d) => (ISO_DATE.test(d || '') ? d : null));
    const s = this.get(
      `SELECT COALESCE(SUM(minutes),0) AS total,
         COALESCE(SUM(CASE WHEN billable = 1 THEN minutes END),0) AS billable,
         COUNT(*) AS entries, COUNT(DISTINCT date) AS days
       FROM time_entries WHERE project_id = ?1 AND (?2 IS NULL OR date >= ?2) AND (?3 IS NULL OR date <= ?3)`,
      projectId, start ?? null, end ?? null,
    );
    s.rate = p.hourly_rate;
    s.currency = p.currency;
    s.value = p.hourly_rate ? Math.round((s.billable / 60) * p.hourly_rate * 100) / 100 : null;
    return s;
  }

  /** Hours charts for one project: per week (billable or not), per weekday, and per day for the activity calendar. */
  timeStats(projectId) {
    if (!this.get('SELECT id FROM projects WHERE id = ?', projectId)) throw new Error('Project not found');
    const monday = weekStart();
    const heatFrom = addDays(monday, -7 * (HEAT_WEEKS - 1));
    const rows = this.all(
      'SELECT date, billable, SUM(minutes) AS minutes FROM time_entries WHERE project_id = ? AND date >= ? GROUP BY date, billable',
      projectId, heatFrom,
    );
    const firstWeek = addDays(monday, -7 * (CHART_WEEKS - 1));
    const weeks = Array.from({ length: CHART_WEEKS }, (_, i) => ({ start: addDays(firstWeek, i * 7), billable: 0, other: 0 }));
    const weekdays = Array(7).fill(0);
    const days = {};
    for (const r of rows) {
      days[r.date] = (days[r.date] || 0) + r.minutes;
      if (r.date < firstWeek) continue;
      const w = weeks[Math.floor((new Date(`${r.date}T12:00:00`) - new Date(`${firstWeek}T12:00:00`)) / (7 * 86400000))];
      if (w) w[r.billable ? 'billable' : 'other'] += r.minutes;
      weekdays[weekdayIndex(r.date)] += r.minutes;
    }
    return { weeks, weekdays: weekdays.map((m) => Math.round(m / CHART_WEEKS)), days, heatFrom };
  }

  /**
   * Time across every project for the Overview: the total for a period against the one before it,
   * a ranking of projects, business against personal, hours per week by project and the activity calendar.
   */
  overviewTime(key = 'month') {
    const r = timeRange(key);
    const totals = (from, to) => this.get(
      `SELECT COALESCE(SUM(minutes), 0) AS minutes, COALESCE(SUM(CASE WHEN billable = 1 THEN minutes END), 0) AS billable,
         COUNT(DISTINCT date) AS active_days
       FROM time_entries WHERE (?1 IS NULL OR date >= ?1) AND (?2 IS NULL OR date <= ?2)`, from, to,
    );
    const cur = totals(r.from, r.to);
    const prev = r.prevFrom ? totals(r.prevFrom, r.prevTo) : null;

    const perProject = (from, to) => this.all(
      `SELECT p.id, p.name, p.color, p.image_hash, p.image_ext, p.business, p.archived, SUM(e.minutes) AS minutes
       FROM time_entries e JOIN projects p ON p.id = e.project_id
       WHERE (?1 IS NULL OR e.date >= ?1) AND (?2 IS NULL OR e.date <= ?2) GROUP BY p.id ORDER BY minutes DESC, p.name`, from, to,
    );
    const before = new Map((prev ? perProject(r.prevFrom, r.prevTo) : []).map((x) => [x.id, x.minutes]));
    const byProject = perProject(r.from, r.to).map((x) => ({ ...x, previous: prev ? before.get(x.id) || 0 : null }));

    const use = { business: 0, personal: 0 };
    for (const x of byProject) use[x.business ? 'business' : 'personal'] += x.minutes;

    // hours per week, the busiest projects each in their own colour and the rest together
    const monday = weekStart();
    const firstWeek = addDays(monday, -7 * (CHART_WEEKS - 1));
    const heatFrom = addDays(monday, -7 * (HEAT_WEEKS - 1));
    const rows = this.all(
      `SELECT e.date, e.project_id, SUM(e.minutes) AS minutes FROM time_entries e WHERE e.date >= ? GROUP BY e.date, e.project_id`, heatFrom,
    );
    const days = {};
    const perWeek = new Map(); // project id -> minutes per week
    const weekOf = (d) => Math.floor((new Date(`${d}T12:00:00`) - new Date(`${firstWeek}T12:00:00`)) / (7 * 86400000));
    for (const x of rows) {
      days[x.date] = (days[x.date] || 0) + x.minutes;
      if (x.date < firstWeek) continue;
      const i = weekOf(x.date);
      if (i < 0 || i >= CHART_WEEKS) continue;
      if (!perWeek.has(x.project_id)) perWeek.set(x.project_id, Array(CHART_WEEKS).fill(0));
      perWeek.get(x.project_id)[i] += x.minutes;
    }
    const ranked = [...perWeek.entries()].map(([id, mins]) => ({ id, mins, total: mins.reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total);
    const meta = new Map(this.all('SELECT id, name, color FROM projects').map((x) => [x.id, x]));
    const top = ranked.slice(0, 5).map((x) => ({ id: x.id, name: meta.get(x.id).name, color: meta.get(x.id).color, minutes: x.mins }));
    const other = Array(CHART_WEEKS).fill(0);
    for (const x of ranked.slice(5)) x.mins.forEach((m, i) => { other[i] += m; });
    const weekly = {
      weeks: Array.from({ length: CHART_WEEKS }, (_, i) => addDays(firstWeek, i * 7)),
      series: top, other: other.some(Boolean) ? other : null, otherCount: Math.max(0, ranked.length - 5),
    };

    return {
      range: r, total: cur.minutes, previousTotal: prev ? prev.minutes : null, billable: cur.billable,
      activeDays: cur.active_days, byProject, use, weekly, days, heatFrom,
    };
  }

  // The running timer is stored in the database, so it survives closing the app.
  getTimer() {
    return this.get(
      `SELECT r.*, p.name AS project_name, p.color AS project_color, s.name AS section_name, t.title AS task_title
       FROM timer r JOIN projects p ON p.id = r.project_id
       LEFT JOIN sections s ON s.id = r.section_id LEFT JOIN tasks t ON t.id = r.task_id WHERE r.id = 1`,
    ) || null;
  }

  /** Starts a timer. A timer already running (on any project) is stopped and logged first. */
  startTimer(projectId, data = {}) {
    if (!this.get('SELECT id FROM projects WHERE id = ?', projectId)) throw new Error('Project not found');
    const d = this.normalizeTime(projectId, { section_id: null, task_id: null, billable: 1, ...data }, { partial: true });
    let stopped = null;
    if (this.getTimer()) stopped = this.stopTimer();
    this.run(
      'INSERT OR REPLACE INTO timer (id, project_id, section_id, task_id, description, billable, started_at) VALUES (1,?,?,?,?,?,?)',
      projectId, d.section_id, d.task_id, emptyToNull(d.description), d.billable, data.started_at || now(),
    );
    return { timer: this.getTimer(), stopped };
  }

  updateTimer(patch) {
    const t = this.getTimer();
    if (!t) throw new Error('No timer is running');
    const d = this.normalizeTime(t.project_id, patch, { partial: true });
    for (const k of ['description', 'section_id', 'task_id', 'billable']) {
      if (k in d) this.run(`UPDATE timer SET ${k} = ? WHERE id = 1`, k === 'description' ? emptyToNull(d[k]) : d[k]);
    }
    return this.getTimer();
  }

  /** Stops the timer and logs the elapsed time (rounded to the minute, at least 1, at most 24 h). */
  stopTimer() {
    const t = this.getTimer();
    if (!t) throw new Error('No timer is running');
    const elapsed = Math.round((Date.now() - new Date(t.started_at).getTime()) / 60000);
    const minutes = Math.min(Math.max(elapsed, 1), MAX_ENTRY_MINUTES);
    this.run('DELETE FROM timer WHERE id = 1');
    const entry = this.createTimeEntry(t.project_id, {
      date: localDate(new Date(t.started_at)), minutes, description: t.description,
      billable: t.billable, section_id: t.section_id, task_id: t.task_id,
    });
    return { ...entry, capped: elapsed > MAX_ENTRY_MINUTES };
  }

  discardTimer() {
    this.run('DELETE FROM timer WHERE id = 1');
    return { ok: true };
  }

  // ---------- history ----------
  activityFilter({ projectId, entityType, entityId, before } = {}) {
    const where = [];
    const params = [];
    if (projectId) { where.push('a.project_id = ?'); params.push(projectId); }
    if (entityType) { where.push('a.entity_type = ?'); params.push(entityType); }
    if (entityId) { where.push('a.entity_id = ?'); params.push(entityId); }
    if (before) { where.push('a.id < ?'); params.push(before); }
    return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
  }

  listActivity({ limit = 200, offset = 0, ...filter } = {}) {
    const { sql, params } = this.activityFilter(filter);
    return this.all(
      `SELECT a.*, p.name AS project_name FROM activity a LEFT JOIN projects p ON p.id = a.project_id
       ${sql} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
      ...params, Math.min(Number(limit) || 200, 1000), Math.max(Math.floor(Number(offset)) || 0, 0),
    ).map((a) => ({ ...a, data: a.data ? JSON.parse(a.data) : null }));
  }

  countActivity(filter = {}) {
    const { sql, params } = this.activityFilter(filter);
    return this.get(`SELECT COUNT(*) AS n FROM activity a ${sql}`, ...params).n;
  }

  /** One page of history, newest first, plus the total so the UI can show "21–40 of 87". */
  activityPage({ page = 0, pageSize = 20, ...filter } = {}) {
    const size = Math.min(Math.max(Math.floor(Number(pageSize)) || 20, 1), 200);
    const total = this.countActivity(filter);
    const pages = Math.max(Math.ceil(total / size), 1);
    const p = Math.min(Math.max(Math.floor(Number(page)) || 0, 0), pages - 1);
    return { items: this.listActivity({ ...filter, limit: size, offset: p * size }), total, page: p, pageSize: size, pages };
  }

  // ---------- reports ----------
  /**
   * Invoices across projects, filtered, with totals per currency, per project and per month.
   * Filters (all optional; an empty list means "any"):
   *   from, to (invoice date, YYYY-MM-DD, inclusive), use ('business' | 'personal'),
   *   projectIds, projectStatuses, includeArchived (default true), kinds ('expense' | 'income'),
   *   statuses (invoice statuses), currency, q (matches number, party, notes and line items), withItems.
   */
  report(filters = {}) {
    const f = normalizeReportFilters(filters);
    // an invoice's date is its issue date; one entered without a date counts on the day it was added
    const dateExpr = 'COALESCE(i.issue_date, substr(i.created_at, 1, 10))';
    const where = [];
    const params = [];
    const inList = (col, list) => { where.push(`${col} IN (${list.map(() => '?').join(',')})`); params.push(...list); };
    if (f.from) { where.push(`${dateExpr} >= ?`); params.push(f.from); }
    if (f.to) { where.push(`${dateExpr} <= ?`); params.push(f.to); }
    if (f.use) where.push(`p.business = ${f.use === 'business' ? 1 : 0}`);
    if (!f.includeArchived) where.push('p.archived = 0');
    if (f.projectIds.length) inList('i.project_id', f.projectIds);
    if (f.projectStatuses.length) inList('p.status', f.projectStatuses);
    if (f.kinds.length) inList('i.kind', f.kinds);
    if (f.statuses.length) inList('i.status', f.statuses);
    if (f.currency) { where.push('i.currency = ?'); params.push(f.currency); }
    if (f.q) {
      where.push(`(i.number LIKE ? OR i.party LIKE ? OR i.notes LIKE ?
        OR EXISTS (SELECT 1 FROM invoice_items it WHERE it.invoice_id = i.id AND it.description LIKE ?))`);
      params.push(...Array(4).fill(`%${f.q}%`));
    }
    const sql = where.join(' AND ');
    const invoices = this.all(
      `SELECT i.*, ${dateExpr} AS date,
         p.name AS project_name, p.business AS project_business, p.status AS project_status, p.archived AS project_archived,
         p.color AS project_color, p.image_hash AS project_image_hash, p.image_ext AS project_image_ext,
         (SELECT group_concat(n, ', ') FROM (SELECT DISTINCT COALESCE(s2.name, 'General') AS n FROM invoice_items it2
            LEFT JOIN sections s2 ON s2.id = it2.section_id WHERE it2.invoice_id = i.id)) AS section_name,
         CASE WHEN i.status = 'open' AND i.due_date IS NOT NULL AND i.due_date < ? THEN 1 ELSE 0 END AS overdue,
         (SELECT COUNT(*) FROM invoice_items it WHERE it.invoice_id = i.id) AS item_count,
         (SELECT it.description FROM invoice_items it WHERE it.invoice_id = i.id ORDER BY position LIMIT 1) AS first_item
       FROM invoices i
       JOIN projects p ON p.id = i.project_id
       ${sql ? `WHERE ${sql}` : ''}
       ORDER BY date DESC, i.id DESC`,
      today(), ...params,
    );
    for (const inv of invoices) if (inv.section_name === 'General') inv.section_name = null;
    if (f.withItems) for (const inv of invoices) inv.items = this.listItems(inv.id);

    const blank = () => ({ count: 0, subtotal: 0, tax: 0, total: 0 });
    const add = (b, inv) => { b.count++; b.subtotal += inv.amount; b.tax += inv.tax; b.total += inv.amount + inv.tax; };
    const totals = new Map();
    const byProject = new Map();
    const byMonth = new Map();
    for (const inv of invoices) {
      const t = totals.get(inv.currency) ?? { currency: inv.currency, expense: blank(), income: blank() };
      totals.set(inv.currency, t);
      add(t[inv.kind], inv);
      const pk = `${inv.project_id}|${inv.currency}`;
      const p = byProject.get(pk) ?? {
        project_id: inv.project_id, name: inv.project_name, business: inv.project_business, status: inv.project_status,
        archived: inv.project_archived, color: inv.project_color, image_hash: inv.project_image_hash, image_ext: inv.project_image_ext,
        currency: inv.currency, expense: blank(), income: blank(),
      };
      byProject.set(pk, p);
      add(p[inv.kind], inv);
      const mk = `${(inv.date || '').slice(0, 7)}|${inv.currency}`;
      const m = byMonth.get(mk) ?? { month: (inv.date || '').slice(0, 7), currency: inv.currency, expense: blank(), income: blank() };
      byMonth.set(mk, m);
      add(m[inv.kind], inv);
    }
    const round = (o) => { for (const k of ['expense', 'income']) for (const x of ['subtotal', 'tax', 'total']) o[k][x] = Math.round(o[k][x] * 100) / 100; o.net = Math.round((o.income.total - o.expense.total) * 100) / 100; return o; };
    return {
      filters: f,
      invoices,
      totals: [...totals.values()].map(round).sort((a, b) => (a.currency === DEFAULT_CURRENCY ? -1 : b.currency === DEFAULT_CURRENCY ? 1 : a.currency.localeCompare(b.currency))),
      byProject: [...byProject.values()].map(round).sort((a, b) => (b.expense.total + b.income.total) - (a.expense.total + a.income.total)),
      byMonth: [...byMonth.values()].map(round).sort((a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency)),
    };
  }

  /**
   * Income and expenses across every project for a period, per currency (currencies are never added together),
   * with the same stretch of the period before and each project's share. Drafts and cancelled invoices are left out.
   */
  overviewMoney(key = 'year') {
    const r = timeRange(key);
    const statuses = ['open', 'paid'];
    const now = this.report({ from: r.from, to: r.to, statuses });
    const before = r.prevFrom ? this.report({ from: r.prevFrom, to: r.prevTo, statuses }) : null;
    const prevOf = (cur) => before?.totals.find((t) => t.currency === cur);
    const currencies = now.totals.map((t) => {
      const p = prevOf(t.currency);
      const projects = now.byProject.filter((x) => x.currency === t.currency).map((x) => ({
        id: x.project_id, name: x.name, color: x.color, image_hash: x.image_hash, image_ext: x.image_ext,
        business: x.business, archived: x.archived, income: x.income.total, expense: x.expense.total,
      }));
      return {
        currency: t.currency, income: t.income.total, expense: t.expense.total, net: t.net,
        previous: before ? { income: p?.income.total ?? 0, expense: p?.expense.total ?? 0, net: p?.net ?? 0 } : null,
        count: t.income.count + t.expense.count, projects,
      };
    });
    return { range: { key: r.key, label: r.label }, currencies };
  }

  // ---------- dashboard & search ----------
  dashboard() {
    const t = today();
    return {
      counts: this.get(
        `SELECT
          (SELECT COUNT(*) FROM projects WHERE archived = 0) AS projects,
          (SELECT COUNT(*) FROM projects WHERE archived = 0 AND status = 'active') AS active,
          (SELECT COUNT(*) FROM files WHERE deleted_at IS NULL) AS files,
          (SELECT COUNT(*) FROM file_versions) AS versions,
          (SELECT COALESCE(SUM(size),0) FROM file_versions) AS bytes,
          (SELECT COUNT(*) FROM tasks WHERE status != 'done') AS open_tasks,
          (SELECT COALESCE(SUM(minutes),0) FROM time_entries WHERE date >= ?) AS week_minutes`, weekStart(),
      ),
      weekByProject: this.all(
        `SELECT p.id, p.name, p.color, p.image_hash, p.image_ext, SUM(e.minutes) AS minutes FROM time_entries e JOIN projects p ON p.id = e.project_id
         WHERE e.date >= ? GROUP BY p.id ORDER BY minutes DESC LIMIT 6`, weekStart(),
      ),
      overdueTasks: this.all(
        `SELECT t.*, p.name AS project_name FROM tasks t JOIN projects p ON p.id = t.project_id
         WHERE t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date <= date(?, '+7 days') AND p.archived = 0
         ORDER BY t.due_date LIMIT 20`, t,
      ),
      unpaid: this.all(
        `SELECT i.*, p.name AS project_name,
           CASE WHEN i.due_date IS NOT NULL AND i.due_date < ? THEN 1 ELSE 0 END AS overdue
         FROM invoices i JOIN projects p ON p.id = i.project_id
         WHERE i.status = 'open' ORDER BY i.due_date IS NULL, i.due_date LIMIT 20`, t,
      ),
      upcomingProjects: this.all(
        `SELECT * FROM projects WHERE archived = 0 AND status NOT IN ('completed','cancelled') AND due_date IS NOT NULL
         ORDER BY due_date LIMIT 8`,
      ),
      activityCount: this.countActivity(),
    };
  }

  search(q) {
    q = (q || '').trim();
    if (q.length < 2) return [];
    const like = `%${q}%`;
    const out = [];
    for (const r of this.all('SELECT id, name, kind, client FROM projects WHERE name LIKE ? OR client LIKE ? OR description LIKE ? LIMIT 10', like, like, like)) {
      out.push({ type: 'project', id: r.id, projectId: r.id, title: r.name, subtitle: [r.kind, r.client].filter(Boolean).join(' · ') });
    }
    for (const r of this.all(
      `SELECT f.id, f.name, f.project_id, p.name AS project_name FROM files f JOIN projects p ON p.id = f.project_id
       WHERE f.deleted_at IS NULL AND (f.name LIKE ? OR f.tags LIKE ? OR f.description LIKE ?) LIMIT 15`, like, like, like,
    )) out.push({ type: 'file', id: r.id, projectId: r.project_id, title: r.name, subtitle: r.project_name });
    for (const r of this.all(
      `SELECT i.id, i.number, i.party, i.kind, i.project_id, p.name AS project_name FROM invoices i JOIN projects p ON p.id = i.project_id
       WHERE i.number LIKE ? OR i.party LIKE ? OR i.notes LIKE ?
          OR EXISTS (SELECT 1 FROM invoice_items it WHERE it.invoice_id = i.id AND it.description LIKE ?) LIMIT 10`, like, like, like, like,
    )) out.push({ type: 'invoice', id: r.id, projectId: r.project_id, title: this.invoiceLabel(r), subtitle: r.project_name });
    for (const r of this.all(
      `SELECT t.id, t.title, t.project_id, p.name AS project_name FROM tasks t JOIN projects p ON p.id = t.project_id
       WHERE t.title LIKE ? OR t.details LIKE ? LIMIT 10`, like, like,
    )) out.push({ type: 'task', id: r.id, projectId: r.project_id, title: r.title, subtitle: r.project_name });
    for (const r of this.all(
      `SELECT n.id, n.title, n.project_id, p.name AS project_name FROM notes n JOIN projects p ON p.id = n.project_id
       WHERE n.title LIKE ? OR n.body LIKE ? LIMIT 10`, like, like,
    )) out.push({ type: 'note', id: r.id, projectId: r.project_id, title: r.title, subtitle: r.project_name });
    return out;
  }

  /** Consistent copy of the database into a folder (the blob store is copied by the caller). */
  backupDatabase(destFile) {
    this.db.exec(`VACUUM INTO '${destFile.replace(/'/g, "''")}'`);
  }
}

function parseBudget(v, label = 'Budget') {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label} must be a positive number`);
  return n;
}

function money(n, cur) {
  try {
    return new Intl.NumberFormat('en-CA', { style: 'currency', currency: cur }).format(n);
  } catch {
    return `${n.toFixed(2)} ${cur}`;
  }
}

function guessCategory(name) {
  const ext = path.extname(name).toLowerCase().slice(1);
  const map = {
    Document: ['pdf', 'doc', 'docx', 'odt', 'rtf', 'txt', 'md'],
    Spreadsheet: ['xls', 'xlsx', 'ods', 'csv'],
    Presentation: ['ppt', 'pptx', 'odp', 'key'],
    Drawing: ['dwg', 'dxf', 'step', 'stp', 'iges', 'igs', 'stl', 'sldprt', 'sldasm', 'f3d', 'skp', 'svg', 'vsdx'],
    Electronics: ['sch', 'brd', 'kicad_pcb', 'kicad_sch', 'gbr', 'gerber', 'pcbdoc', 'schdoc'],
    Image: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'heic', 'tif', 'tiff'],
    Video: ['mp4', 'mov', 'avi', 'mkv', 'webm'],
    Code: ['js', 'ts', 'py', 'c', 'cpp', 'h', 'cs', 'java', 'go', 'rs', 'json', 'xml', 'yaml', 'yml', 'ino', 'sql', 'html', 'css'],
    Archive: ['zip', '7z', 'rar', 'tar', 'gz'],
  };
  for (const [cat, exts] of Object.entries(map)) if (exts.includes(ext)) return cat;
  return 'Other';
}

module.exports = { Repo, timeRange, TIME_RANGES, MIGRATIONS, IMAGE_EXTS, normalizeUrl, DEFAULT_CURRENCY, fmtMinutes, localDate, guessCategory, PROJECT_STATUSES, TASK_STATUSES, INVOICE_STATUSES };
