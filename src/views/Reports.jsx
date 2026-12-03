import { useEffect, useMemo, useState } from 'react';
import { api, sys, useData, fmtDate, fmtMoney, localDate, PROJECT_STATUS, DEFAULT_CURRENCY } from '../api.js';
import { Icon, Button, Badge, Menu, MultiSelect, Loading, ErrorBox, ProjectAvatar, UseBadge, useFeedback, useSort, SortTh } from '../ui.jsx';
import { STATUS_LABEL, SORT_BY, statusBadge } from './Invoices.jsx';

// ---------- periods ----------
const d = (y, m, day) => localDate(new Date(y, m, day));
function periodRange(id, now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const q = Math.floor(m / 3) * 3;
  switch (id) {
    case 'this_year': return [d(y, 0, 1), d(y, 11, 31)];
    case 'last_year': return [d(y - 1, 0, 1), d(y - 1, 11, 31)];
    case 'this_quarter': return [d(y, q, 1), d(y, q + 3, 0)];
    case 'last_quarter': return [d(y, q - 3, 1), d(y, q, 0)];
    case 'this_month': return [d(y, m, 1), d(y, m + 1, 0)];
    case 'last_month': return [d(y, m - 1, 1), d(y, m, 0)];
    case 'last_12': return [d(y, m - 11, 1), d(y, m + 1, 0)];
    case 'all': return ['', ''];
    default: return null; // custom: keep the dates as typed
  }
}
const PERIODS = {
  this_year: 'This year', last_year: 'Last year', this_quarter: 'This quarter', last_quarter: 'Last quarter',
  this_month: 'This month', last_month: 'Last month', last_12: 'Last 12 months', all: 'All time', custom: 'Custom dates',
};

const DEFAULTS = {
  period: 'this_year', from: '', to: '', use: '', projectIds: [], projectStatuses: [], includeArchived: true,
  kinds: [], statuses: ['open', 'paid'], currency: '', q: '',
};

/** Ready-made filters for the common questions, tax time first. */
const PRESETS = [
  {
    label: 'Business expenses, last tax year', icon: 'briefcase', hint: 'For CRA: what the business spent, with GST/HST paid',
    f: { period: 'last_year', use: 'business', kinds: ['expense'], statuses: ['open', 'paid'] },
  },
  {
    label: 'Business income & expenses, this year', icon: 'chart', hint: 'Profit so far, business projects only',
    f: { period: 'this_year', use: 'business', kinds: [], statuses: ['open', 'paid'] },
  },
  {
    label: 'Personal / hobby spending, this year', icon: 'user', hint: 'Kept apart from the business',
    f: { period: 'this_year', use: 'personal', kinds: ['expense'], statuses: ['open', 'paid'] },
  },
  {
    label: 'Unpaid bills and invoices', icon: 'clock', hint: 'Everything still open, any date',
    f: { period: 'all', use: '', kinds: [], statuses: ['open'] },
  },
];

const STORE_KEY = 'projecto.report.filters';
function loadFilters() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (saved && typeof saved === 'object') return withPeriod({ ...DEFAULTS, ...saved });
  } catch { /* ignore broken saved filters */ }
  return withPeriod(DEFAULTS);
}
/** Recomputes from/to for a named period, so "This year" stays this year next time. */
function withPeriod(f) {
  const r = periodRange(f.period);
  return r ? { ...f, from: r[0], to: r[1] } : f;
}

const KIND_LABEL = { expense: 'Expenses', income: 'Income' };
const money = (n, cur) => fmtMoney(n, cur);

export default function Reports({ openProject }) {
  const { error } = useFeedback();
  const [f, setF] = useState(loadFilters);
  const [q, setQ] = useState(f.q); // typed text; applied after a short pause
  const projects = useData(() => api('listProjects', { includeArchived: true }), []);
  const query = useMemo(() => {
    const { period, ...rest } = f;
    return rest;
  }, [f]);
  const report = useData(() => api('report', query), [JSON.stringify(query)]);

  useEffect(() => { localStorage.setItem(STORE_KEY, JSON.stringify(f)); }, [f]);
  useEffect(() => {
    const t = setTimeout(() => setF((x) => (x.q === q ? x : { ...x, q })), 250);
    return () => clearTimeout(t);
  }, [q]);

  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const setPeriod = (period) => setF((x) => withPeriod({ ...x, period }));
  const setDate = (k) => (e) => set({ [k]: e.target.value, period: 'custom' });
  const applyPreset = (p) => { setQ(''); setF(withPeriod({ ...DEFAULTS, ...p.f })); };
  const reset = () => { setQ(''); setF(withPeriod(DEFAULTS)); };

  const allProjects = projects.data || [];
  const projectOptions = allProjects
    .filter((p) => !f.use || (f.use === 'business') === !!p.business)
    .filter((p) => f.includeArchived || !p.archived)
    .map((p) => ({
      value: p.id,
      label: p.name,
      render: (
        <span className="ms-project">
          <ProjectAvatar project={p} size={18} />
          <span className="ms-project-name">{p.name}</span>
          <UseBadge business={p.business} compact />
        </span>
      ),
    }));
  const currencies = [...new Set([DEFAULT_CURRENCY, ...allProjects.map((p) => p.currency)])].sort();
  const dirty = JSON.stringify({ ...f, q }) !== JSON.stringify(withPeriod(DEFAULTS));

  const r = report.data;
  const title = reportTitle(f, allProjects);

  const exportCsv = async (lines) => {
    try {
      const data = lines ? await api('report', { ...query, withItems: true }) : r;
      const content = lines ? itemsCsv(data) : invoicesCsv(data);
      await sys.saveCsv({ name: `${title}${lines ? ' - line items' : ''}`, content });
    } catch (e) { error(e); }
  };
  const exportPdf = async () => {
    try { await sys.savePdf({ name: title, landscape: true }); } catch (e) { error(e); }
  };

  return (
    <div className="page report-page">
      <header className="page-head">
        <div>
          <h1>Reports</h1>
          <p className="muted">Expenses and income across projects. Filter by period, project, business or personal use, and status.</p>
        </div>
        <div className="report-actions no-print">
          <Menu label="Presets" icon="filter" title="Ready-made filters" align="right"
            items={PRESETS.map((p) => ({ label: p.label, hint: p.hint, icon: p.icon, onClick: () => applyPreset(p) }))} />
          <Menu label="Export" icon="download" title="Export this report" align="right" items={[
            { label: 'CSV: one row per invoice', hint: 'Opens in Excel or Google Sheets', icon: 'receipt', onClick: () => exportCsv(false) },
            { label: 'CSV: one row per line item', hint: 'Every item with quantity and price', icon: 'note', onClick: () => exportCsv(true) },
            { label: 'PDF of this page', hint: 'Totals, breakdowns and the full list', icon: 'printer', onClick: exportPdf },
          ]} />
        </div>
      </header>

      {/* Printed / PDF version shows what the report covers instead of the filter controls */}
      <div className="print-only report-print-head">
        <h2>{title}</h2>
        <p>{describeFilters(f, allProjects)}</p>
        <p>Generated {new Date().toLocaleString('en-CA', { dateStyle: 'long', timeStyle: 'short' })}</p>
      </div>

      <section className="card report-filters no-print">
        <div className="rf-row">
          <span className="rf-label">Period</span>
          <select value={f.period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period">
            {Object.entries(PERIODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input type="date" value={f.from} onChange={setDate('from')} aria-label="From" />
          <span className="muted">to</span>
          <input type="date" value={f.to} onChange={setDate('to')} aria-label="To" />
          <span className="grow" />
          <div className="search-box rf-search">
            <Icon name="search" size={15} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Supplier, client, number or item…" aria-label="Search invoices" />
            {q && <button type="button" className="clear-btn" title="Clear" onClick={() => setQ('')}><Icon name="x" size={13} /></button>}
          </div>
        </div>
        <div className="rf-row">
          <span className="rf-label">Projects</span>
          <div className="seg" role="radiogroup" aria-label="Business or personal">
            {[['', 'All'], ['business', 'Business'], ['personal', 'Personal / hobby']].map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={f.use === k} className={f.use === k ? 'active' : ''}
                onClick={() => set({ use: k, projectIds: [] })}>
                {k && <Icon name={k === 'business' ? 'briefcase' : 'user'} size={13} />}{l}
              </button>
            ))}
          </div>
          <MultiSelect label="Project" anyLabel="All projects" value={f.projectIds} options={projectOptions}
            onChange={(projectIds) => set({ projectIds })} width={300} searchable />
          <MultiSelect label="Project status" anyLabel="Any" value={f.projectStatuses}
            options={Object.entries(PROJECT_STATUS).map(([value, label]) => ({ value, label }))}
            onChange={(projectStatuses) => set({ projectStatuses })} />
          <label className="toggle"><input type="checkbox" checked={f.includeArchived} onChange={(e) => set({ includeArchived: e.target.checked, projectIds: [] })} />Include archived</label>
        </div>
        <div className="rf-row">
          <span className="rf-label">Invoices</span>
          <div className="chip-row" role="group" aria-label="Type">
            {['expense', 'income'].map((k) => (
              <button key={k} type="button" aria-pressed={f.kinds.includes(k)}
                className={`chip ${f.kinds.length === 0 || f.kinds.includes(k) ? 'active' : ''}`}
                onClick={() => set({ kinds: toggleOne(f.kinds, k, ['expense', 'income']) })}>{KIND_LABEL[k]}</button>
            ))}
          </div>
          <span className="rf-sep" />
          <div className="chip-row" role="group" aria-label="Status">
            {Object.keys(STATUS_LABEL).map((k) => (
              <button key={k} type="button" aria-pressed={f.statuses.includes(k)}
                className={`chip ${f.statuses.length === 0 || f.statuses.includes(k) ? 'active' : ''}`}
                onClick={() => set({ statuses: toggleOne(f.statuses, k, Object.keys(STATUS_LABEL)) })}>{STATUS_LABEL[k]}</button>
            ))}
          </div>
          <span className="rf-sep" />
          <select value={f.currency} onChange={(e) => set({ currency: e.target.value })} aria-label="Currency">
            <option value="">Any currency</option>
            {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <span className="grow" />
          {dirty && <button type="button" className="link small" onClick={reset}>Reset filters</button>}
        </div>
      </section>

      {report.error && <ErrorBox error={report.error} onRetry={report.reload} />}
      {!r && !report.error && <Loading />}
      {r && (
        <div className={report.loading ? 'is-refreshing' : ''}>
          {r.invoices.length === 0 ? (
            <div className="card report-empty">
              <Icon name="receipt" size={22} />
              <p>No invoices match these filters.</p>
              {dirty && <Button size="sm" onClick={reset}>Reset filters</Button>}
            </div>
          ) : (
            <>
              <Summary totals={r.totals} kinds={f.kinds} />
              <div className={`report-grid ${f.kinds.length === 0 ? "stacked" : ""}`}>
                <ByProject rows={r.byProject} kinds={f.kinds} onOpen={(id) => openProject(id, { tab: 'invoices' })} />
                <ByMonth rows={r.byMonth} kinds={f.kinds} />
              </div>
              <InvoiceList invoices={r.invoices} totals={r.totals}
                onOpen={(inv) => openProject(inv.project_id, { tab: 'invoices', focus: { type: 'invoice', id: inv.id } })} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Chip behaviour: nothing selected means "all". Clicking one when all are shown narrows to that one. */
function toggleOne(list, k, all) {
  if (list.length === 0) return [k];
  const next = list.includes(k) ? list.filter((x) => x !== k) : [...list, k];
  return next.length === all.length ? [] : next;
}

const showKind = (kinds, k) => kinds.length === 0 || kinds.includes(k);

function Summary({ totals, kinds }) {
  return (
    <div className="report-summary">
      {totals.map((t) => (
        <div key={t.currency} className="card report-cur">
          {totals.length > 1 && <div className="report-cur-head">{t.currency}</div>}
          <div className="report-cur-body">
            {showKind(kinds, 'expense') && (
              <div className="rs-stat">
                <span className="rs-label">Expenses <span className="muted">· {t.expense.count}</span></span>
                <strong className="num">{money(t.expense.total, t.currency)}</strong>
                <span className="rs-sub num">{money(t.expense.subtotal, t.currency)} + {money(t.expense.tax, t.currency)} GST/HST paid</span>
              </div>
            )}
            {showKind(kinds, 'income') && (
              <div className="rs-stat">
                <span className="rs-label">Income <span className="muted">· {t.income.count}</span></span>
                <strong className="num text-green">{money(t.income.total, t.currency)}</strong>
                <span className="rs-sub num">{money(t.income.subtotal, t.currency)} + {money(t.income.tax, t.currency)} GST/HST collected</span>
              </div>
            )}
            {kinds.length === 0 && (
              <div className="rs-stat">
                <span className="rs-label">Net (income − expenses)</span>
                <strong className={`num ${t.net < 0 ? 'text-red' : ''}`}>{money(t.net, t.currency)}</strong>
                <span className="rs-sub num">Before tax: {money(t.income.subtotal - t.expense.subtotal, t.currency)}</span>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function MoneyCols({ row, kinds }) {
  return (
    <>
      {showKind(kinds, 'expense') && <>
        <td className="right num">{row.expense.count ? money(row.expense.subtotal, row.currency) : '—'}</td>
        <td className="right num muted">{row.expense.count ? money(row.expense.tax, row.currency) : '—'}</td>
      </>}
      {showKind(kinds, 'income') && <>
        <td className="right num">{row.income.count ? money(row.income.subtotal, row.currency) : '—'}</td>
        <td className="right num muted">{row.income.count ? money(row.income.tax, row.currency) : '—'}</td>
      </>}
      {kinds.length === 0 && <td className={`right num strong ${row.net < 0 ? 'text-red' : ''}`}>{money(row.net, row.currency)}</td>}
    </>
  );
}
function MoneyHead({ kinds }) {
  return (
    <>
      {showKind(kinds, 'expense') && <><th className="right">Expenses</th><th className="right">Tax paid</th></>}
      {showKind(kinds, 'income') && <><th className="right">Income</th><th className="right">Tax collected</th></>}
      {kinds.length === 0 && <th className="right">Net</th>}
    </>
  );
}

function ByProject({ rows, kinds, onOpen }) {
  return (
    <section className="card table-card">
      <header className="card-head"><h3>By project</h3></header>
      <table className="table report-table">
        <thead><tr><th>Project</th><MoneyHead kinds={kinds} /></tr></thead>
        <tbody>
          {rows.map((p) => (
            <tr key={`${p.project_id}-${p.currency}`} className="clickable" onClick={() => onOpen(p.project_id)}>
              <td>
                <span className="rp-name">
                  <ProjectAvatar project={p} size={20} />
                  <span className="truncate">{p.name}</span>
                  <UseBadge business={p.business} compact />
                  {p.archived ? <Badge tone="amber">Archived</Badge> : null}
                </span>
              </td>
              <MoneyCols row={p} kinds={kinds} />
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function ByMonth({ rows, kinds }) {
  return (
    <section className="card table-card">
      <header className="card-head"><h3>By month</h3></header>
      <table className="table report-table">
        <thead><tr><th>Month</th><MoneyHead kinds={kinds} /></tr></thead>
        <tbody>
          {rows.map((m) => (
            <tr key={`${m.month}-${m.currency}`}>
              <td className="nowrap">{fmtMonth(m.month)}{rows.some((x) => x.currency !== m.currency) && <span className="muted"> · {m.currency}</span>}</td>
              <MoneyCols row={m} kinds={kinds} />
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const LIST_SORT = {
  date: (i) => i.date,
  project: (i) => i.project_name,
  invoice: SORT_BY.number,
  items: SORT_BY.items,
  status: SORT_BY.status,
  subtotal: (i) => i.amount,
  tax: (i) => i.tax,
  total: SORT_BY.total,
};

function InvoiceList({ invoices: unsorted, totals, onOpen }) {
  const { rows: invoices, sort, toggle } = useSort(unsorted, LIST_SORT);
  const th = (id, label, right) => <SortTh id={id} sort={sort} onSort={toggle} right={right}>{label}</SortTh>;
  return (
    <section className="card table-card">
      <header className="card-head"><h3>Invoices <span className="muted count">{invoices.length}</span></h3></header>
      <table className="table report-table report-invoices">
        <thead>
          <tr>
            {th('date', 'Date')}{th('project', 'Project')}{th('invoice', 'Invoice')}{th('items', 'Items')}{th('status', 'Status')}
            {th('subtotal', 'Subtotal', true)}{th('tax', 'GST/HST', true)}{th('total', 'Total', true)}
          </tr>
        </thead>
        <tbody>
          {invoices.map((i) => (
            <tr key={i.id} className="clickable" onClick={() => onOpen(i)}>
              <td className="nowrap num">{fmtDate(i.date)}</td>
              <td>
                <span className="rp-name">
                  <ProjectAvatar project={{ name: i.project_name, color: i.project_color, image_hash: i.project_image_hash, image_ext: i.project_image_ext }} size={18} />
                  <span className="truncate">{i.project_name}</span>
                  <UseBadge business={i.project_business} compact />
                </span>
                {i.section_name && <span className="cell-sub">{i.section_name}</span>}
              </td>
              <td>
                <span className="nowrap"><span className={`kind-tag ${i.kind}`}>{i.kind === 'income' ? 'Income' : 'Expense'}</span> {i.number && <span className="muted">#{i.number}</span>}</span>
                <span className="cell-sub truncate">{i.party || '—'}</span>
              </td>
              <td className="ri-items">
                <span className="truncate">{i.first_item}</span>
                {i.item_count > 1 && <span className="cell-sub">+{i.item_count - 1} more</span>}
              </td>
              <td>{statusBadge(i)}</td>
              <td className="right num nowrap">{money(i.amount, i.currency)}</td>
              <td className="right num nowrap muted">{money(i.tax, i.currency)}</td>
              <td className={`right num nowrap strong ${i.kind === 'income' ? 'text-green' : ''}`}>{i.kind === 'expense' ? '−' : ''}{money(i.amount + i.tax, i.currency)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {totals.map((t) => ['expense', 'income'].filter((k) => t[k].count).map((k) => (
            <tr key={`${t.currency}-${k}`}>
              <td colSpan={5} className="right">{k === 'income' ? 'Income' : 'Expenses'}{totals.length > 1 ? ` (${t.currency})` : ''}</td>
              <td className="right num nowrap">{money(t[k].subtotal, t.currency)}</td>
              <td className="right num nowrap">{money(t[k].tax, t.currency)}</td>
              <td className="right num nowrap strong">{money(t[k].total, t.currency)}</td>
            </tr>
          )))}
        </tfoot>
      </table>
    </section>
  );
}

// ---------- titles, descriptions, CSV ----------
function fmtMonth(ym) {
  if (!ym) return '—';
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
}

function periodText(f) {
  if (f.period !== 'custom' && f.period !== 'all' && f.from) return `${fmtDate(f.from)} – ${fmtDate(f.to)}`;
  if (!f.from && !f.to) return 'All dates';
  if (!f.to) return `From ${fmtDate(f.from)}`;
  if (!f.from) return `Up to ${fmtDate(f.to)}`;
  return `${fmtDate(f.from)} – ${fmtDate(f.to)}`;
}

function reportTitle(f, projects) {
  const who = f.use === 'business' ? 'Business' : f.use === 'personal' ? 'Personal' : '';
  const what = f.kinds.length === 1 ? KIND_LABEL[f.kinds[0]] : 'Income and expenses';
  const one = f.projectIds.length === 1 ? projects.find((p) => p.id === f.projectIds[0])?.name : '';
  let when = '';
  if (f.from && f.to && f.from.slice(0, 4) === f.to.slice(0, 4) && f.from.endsWith('-01-01') && f.to.endsWith('-12-31')) when = f.from.slice(0, 4);
  else if (f.from || f.to) when = `${f.from || '…'} to ${f.to || '…'}`;
  return [who && `${who} ${what.toLowerCase()}`, !who && what, one, when].filter(Boolean).join(' - ');
}

function describeFilters(f, projects) {
  const parts = [periodText(f)];
  parts.push(f.use === 'business' ? 'Business projects' : f.use === 'personal' ? 'Personal / hobby projects' : 'Business and personal projects');
  if (f.projectIds.length) parts.push(`Projects: ${f.projectIds.map((id) => projects.find((p) => p.id === id)?.name).filter(Boolean).join(', ')}`);
  if (f.projectStatuses.length) parts.push(`Project status: ${f.projectStatuses.map((s) => PROJECT_STATUS[s]).join(', ')}`);
  if (!f.includeArchived) parts.push('Archived projects excluded');
  parts.push(f.kinds.length === 1 ? KIND_LABEL[f.kinds[0]] : 'Income and expenses');
  parts.push(`Status: ${f.statuses.length ? f.statuses.map((s) => STATUS_LABEL[s]).join(', ') : 'any'}`);
  if (f.currency) parts.push(`Currency: ${f.currency}`);
  if (f.q) parts.push(`Matching "${f.q}"`);
  return parts.join(' · ');
}

const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
const amt = (n) => (Math.round((n || 0) * 100) / 100).toFixed(2);
const useLabel = (b) => (b ? 'Business' : 'Personal');

function invoicesCsv(r) {
  return csv([
    ['Date', 'Project', 'Use', 'Project status', 'Section', 'Type', 'Number', 'Supplier / client', 'Status', 'Items',
      'Currency', 'Subtotal', 'GST/HST', 'Total', 'Due date', 'Notes'],
    ...r.invoices.map((i) => [
      i.date, i.project_name, useLabel(i.project_business), PROJECT_STATUS[i.project_status], i.section_name || 'General',
      i.kind === 'income' ? 'Income' : 'Expense', i.number, i.party, STATUS_LABEL[i.status],
      i.item_count > 1 ? `${i.first_item} (+${i.item_count - 1} more)` : i.first_item,
      i.currency, amt(i.amount), amt(i.tax), amt(i.amount + i.tax), i.due_date, i.notes,
    ]),
  ]);
}

function itemsCsv(r) {
  const rows = [['Date', 'Project', 'Use', 'Type', 'Number', 'Supplier / client', 'Status', 'Line', 'Description',
    'Quantity', 'Unit', 'Unit price', 'Line total', 'Currency', 'Link', 'Invoice GST/HST', 'Invoice total']];
  for (const i of r.invoices) {
    for (const [n, it] of (i.items || []).entries()) {
      rows.push([
        i.date, i.project_name, useLabel(i.project_business), i.kind === 'income' ? 'Income' : 'Expense', i.number, i.party,
        STATUS_LABEL[i.status], n + 1, it.description, it.quantity, it.unit, amt(it.unit_price), amt(it.total), i.currency, it.url,
        n === 0 ? amt(i.tax) : '', n === 0 ? amt(i.amount + i.tax) : '',
      ]);
    }
  }
  return csv(rows);
}

export const _test = { periodRange, toggleOne, invoicesCsv, reportTitle };
