import { useState } from 'react';
import { api, useData, fmtMinutes, fmtHours, todayISO } from '../api.js';
import { ProjectAvatar } from '../ui.jsx';
import { ChartCard, Columns, HBars, Calendar, Legend, SplitBar, Delta, ACCENT, OTHER, colorOf, MONTHS } from '../charts.jsx';

const KEY = 'projecto.timerange';
const RANGES = [['week', 'This week'], ['month', 'This month'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['year', 'This year'], ['all', 'All time']];
const VS = { week: 'the same days last week', month: 'the same days last month', '30d': 'the 30 days before', '90d': 'the 90 days before', year: 'the same days last year' };
const weekLabel = (iso) => { const d = new Date(`${iso}T12:00:00`); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const TOP = 8;

/** Time across every project: the total against the period before, a ranking, and where the weeks went. */
export default function OverviewTime({ onOpenProject }) {
  const [range, setRange] = useState(() => localStorage.getItem(KEY) || 'month');
  const q = useData(() => api('overviewTime', range), [range]);
  const d = q.data;
  const pick = (v) => { localStorage.setItem(KEY, v); setRange(v); };

  const select = (
    <select value={range} onChange={(e) => pick(e.target.value)} aria-label="Period" className="chart-range">
      {RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  );
  if (!d) return null;
  if (d.total === 0 && d.range.key === 'all') return null; // nothing logged yet: the Time tab explains how to start

  const shown = d.byProject.slice(0, TOP);
  const rest = d.byProject.slice(TOP);
  const rows = shown.map((x) => ({
    key: x.id, label: x.name, value: x.minutes, color: colorOf(x), lead: <ProjectAvatar project={x} size={18} />,
    extra: x.previous !== null ? `${fmtMinutes(x.previous)} in the period before` : undefined,
  }));
  if (rest.length) rows.push({ key: 'rest', label: `${rest.length} more project${rest.length === 1 ? '' : 's'}`, value: rest.reduce((n, x) => n + x.minutes, 0), color: OTHER, onOpen: false });

  const w = d.weekly;
  const columns = w.weeks.map((start, i) => {
    const segments = w.series.map((s) => ({ key: s.id, label: s.name, value: s.minutes[i], color: colorOf(s) }));
    if (w.other) segments.push({ key: 'other', label: `${w.otherCount} other project${w.otherCount === 1 ? '' : 's'}`, value: w.other[i], color: OTHER });
    return { key: start, label: `Week of ${weekLabel(start)}`, tick: weekLabel(start), segments };
  });
  const legend = [...w.series.map((s) => ({ label: s.name, color: colorOf(s) })), ...(w.other ? [{ label: 'Other', color: OTHER }] : [])];
  const billableShare = d.total ? Math.round((d.billable / d.total) * 100) : 0;
  const avg = d.activeDays ? Math.round(d.total / d.activeDays) : 0;

  return (
    <div className={`overview-time ${q.loading ? 'is-loading' : ''}`}>
      <section className="card chart-card time-hero">
        <header className="chart-head">
          <div><h3>Time across projects</h3><p className="muted small">{d.range.label}</p></div>
          <div className="chart-head-right">{select}</div>
        </header>
        {d.total === 0 ? (
          <p className="card-empty">No time logged {d.range.key === 'week' ? 'this week' : 'in this period'}. Start a timer from any project to see it here.</p>
        ) : (
          <div className="hero-body">
            <div className="hero-figures">
              <div className="hero-total">
                <strong>{fmtHours(d.total)}</strong><span>hours</span>
              </div>
              <Delta now={d.total} before={d.previousTotal} label={VS[d.range.key]} />
              <dl className="hero-facts">
                <div><dt>Billable</dt><dd>{fmtMinutes(d.billable)} <em>{billableShare}%</em></dd></div>
                <div><dt>Days with time logged</dt><dd>{d.activeDays}</dd></div>
                <div><dt>Average on those days</dt><dd>{fmtMinutes(avg)}</dd></div>
              </dl>
              {d.use.business > 0 && d.use.personal > 0 && (
                <div className="hero-split">
                  <h4>Business and personal</h4>
                  <SplitBar parts={[{ label: 'Business', value: d.use.business, color: ACCENT }, { label: 'Personal', value: d.use.personal, color: OTHER }]} />
                </div>
              )}
            </div>
            <div className="hero-projects">
              <h4>By project</h4>
              <HBars rows={rows} total={d.total} onOpen={(r) => r.key !== 'rest' && onOpenProject(r.key, { tab: 'time' })} />
            </div>
          </div>
        )}
      </section>

      <div className="chart-grid two">
        <ChartCard title="Hours per week, by project" sub="The last 12 weeks"
          legend={legend.length > 1 ? <Legend items={legend} /> : null}
          table={{ head: ['Week of', ...w.series.map((s) => s.name), ...(w.other ? ['Other'] : []), 'Total'],
            rows: w.weeks.map((start, i) => [weekLabel(start), ...w.series.map((s) => fmtMinutes(s.minutes[i])), ...(w.other ? [fmtMinutes(w.other[i])] : []),
              fmtMinutes(w.series.reduce((n, s) => n + s.minutes[i], 0) + (w.other ? w.other[i] : 0))]) }}>
          <Columns columns={columns} ariaLabel="Hours logged in each of the last 12 weeks, split by project" />
        </ChartCard>
        <ChartCard title="Activity" sub="Each square is a day; darker means more time"
          table={{ head: ['Date', 'Time'], rows: Object.entries(d.days).sort().reverse().slice(0, 60).map(([day, m]) => [day, fmtMinutes(m)]) }}>
          <Calendar days={d.days} from={d.heatFrom} today={todayISO()} />
        </ChartCard>
      </div>
    </div>
  );
}
