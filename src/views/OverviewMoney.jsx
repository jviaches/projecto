import { useState } from 'react';
import { api, useData, fmtMoney } from '../api.js';
import { ProjectAvatar, Icon } from '../ui.jsx';
import { HBars, OTHER, colorOf } from '../charts.jsx';

const KEY = 'projecto.moneyrange';
const RANGES = [['month', 'This month'], ['90d', 'Last 90 days'], ['year', 'This year'], ['all', 'All time']];
const VS = { month: 'the same days last month', '90d': 'the 90 days before', year: 'the same days last year' };
const TOP = 6;

/** A change against the period before. `goodUp` says whether more is better (income) or worse (expenses). */
function Change({ now, before, goodUp, currency, label }) {
  if (before === null || before === undefined) return null;
  const diff = Math.round((now - before) * 100) / 100;
  if (!diff) return <span className="delta muted">Same as {label}</span>;
  const good = goodUp ? diff > 0 : diff < 0;
  return (
    <span className="delta">
      <Icon name={diff > 0 ? 'trendUp' : 'trendDown'} size={14} />
      <strong className={good ? '' : 'delta-bad'}>{diff > 0 ? '+' : '−'}{fmtMoney(Math.abs(diff), currency)}</strong>
      <span className="muted">vs {label}</span>
    </span>
  );
}

function byProjectRows(projects, field, currency) {
  const list = projects.filter((x) => x[field] > 0).sort((a, b) => b[field] - a[field] || a.name.localeCompare(b.name));
  const shown = list.slice(0, TOP);
  const rest = list.slice(TOP);
  const rows = shown.map((x) => ({ key: x.id, label: x.name, value: x[field], color: colorOf(x), lead: <ProjectAvatar project={x} size={18} /> }));
  if (rest.length) rows.push({ key: 'rest', label: `${rest.length} more project${rest.length === 1 ? '' : 's'}`, value: rest.reduce((n, x) => n + x[field], 0), color: OTHER, onOpen: false });
  return { rows, total: list.reduce((n, x) => n + x[field], 0), format: (v) => fmtMoney(v, currency) };
}

/** Income and expenses across every project, and how they are spread over the projects. */
export default function OverviewMoney({ onOpenProject }) {
  const [range, setRange] = useState(() => localStorage.getItem(KEY) || 'year');
  const [cur, setCur] = useState(null);
  const q = useData(() => api('overviewMoney', range), [range]);
  const d = q.data;
  const pick = (v) => { localStorage.setItem(KEY, v); setRange(v); };
  if (!d) return null;
  if (!d.currencies.length && d.range.key === 'all') return null; // no invoices yet: the Invoices tab explains how to start

  const c = d.currencies.find((x) => x.currency === cur) || d.currencies[0];
  const vs = VS[d.range.key];
  const inc = c && byProjectRows(c.projects, 'income', c.currency);
  const exp = c && byProjectRows(c.projects, 'expense', c.currency);

  return (
    <section className={`card chart-card money-card ${q.loading ? 'is-loading' : ''}`}>
      <header className="chart-head">
        <div><h3>Income and expenses</h3><p className="muted small">{d.range.label} · open and paid invoices, tax included</p></div>
        <div className="chart-head-right">
          {d.currencies.length > 1 && (
            <select value={c.currency} onChange={(e) => setCur(e.target.value)} aria-label="Currency" className="chart-range">
              {d.currencies.map((x) => <option key={x.currency} value={x.currency}>{x.currency}</option>)}
            </select>
          )}
          <select value={range} onChange={(e) => pick(e.target.value)} aria-label="Period" className="chart-range">
            {RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
      </header>
      {!c ? (
        <p className="card-empty">No invoices in this period. Add income or expenses in a project's Invoices tab to see them here.</p>
      ) : (
        <div className="money-body">
          <div className="money-figures">
            <div className="money-fig">
              <span>Income</span>
              <strong className="num">{fmtMoney(c.income, c.currency)}</strong>
              <Change now={c.income} before={c.previous?.income} goodUp currency={c.currency} label={vs} />
            </div>
            <div className="money-fig">
              <span>Expenses</span>
              <strong className="num">{fmtMoney(c.expense, c.currency)}</strong>
              <Change now={c.expense} before={c.previous?.expense} goodUp={false} currency={c.currency} label={vs} />
            </div>
            <div className="money-fig">
              <span>Net</span>
              <strong className={`num ${c.net < 0 ? 'text-red' : ''}`}>{fmtMoney(c.net, c.currency)}</strong>
              <Change now={c.net} before={c.previous?.net} goodUp currency={c.currency} label={vs} />
            </div>
          </div>
          <div className="money-spread">
            <div>
              <h4>Income by project</h4>
              {inc.rows.length ? <HBars rows={inc.rows} total={inc.total} format={inc.format} onOpen={(r) => r.key !== 'rest' && onOpenProject(r.key, { tab: 'invoices' })} />
                : <p className="muted small">No income in this period.</p>}
            </div>
            <div>
              <h4>Expenses by project</h4>
              {exp.rows.length ? <HBars rows={exp.rows} total={exp.total} format={exp.format} onOpen={(r) => r.key !== 'rest' && onOpenProject(r.key, { tab: 'invoices' })} />
                : <p className="muted small">No expenses in this period.</p>}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
