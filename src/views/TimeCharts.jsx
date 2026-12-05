import { useState } from 'react';
import { api, useData, fmtMinutes, fmtHours, todayISO } from '../api.js';
import { Icon } from '../ui.jsx';
import { ChartCard, Columns, HBars, Calendar, Legend, ACCENT, OTHER, colorOf, MONTHS } from '../charts.jsx';

const KEY = 'projecto.timecharts';
const weekLabel = (iso) => { const d = new Date(`${iso}T12:00:00`); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Where this project's hours went: per week, per section, per weekday and on a calendar. */
export default function TimeCharts({ project, summary }) {
  const stats = useData(() => api('timeStats', project.id), [project.id]);
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) !== 'closed');
  const toggle = () => setOpen((o) => { localStorage.setItem(KEY, o ? 'closed' : 'open'); return !o; });
  const st = stats.data;

  const weekly = st && st.weeks.map((w) => ({
    key: w.start, label: `Week of ${weekLabel(w.start)}`, tick: weekLabel(w.start),
    segments: [{ key: 'b', label: 'Billable', value: w.billable, color: ACCENT }, { key: 'o', label: 'Not billable', value: w.other, color: OTHER }],
  }));
  const hasOther = st?.weeks.some((w) => w.other > 0);
  const sections = summary.bySection.filter((x) => x.minutes > 0);
  const weekday = st && st.weekdays.map((m, i) => ({
    key: i, label: WEEKDAYS[i], tick: WEEKDAYS[i].slice(0, 3), segments: [{ key: 'm', label: 'Average', value: m, color: ACCENT }],
  }));

  return (
    <div className="time-charts">
      <button type="button" className="charts-toggle" onClick={toggle} aria-expanded={open}>
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={14} />
        Charts
        <span className="muted small">{fmtHours(summary.total)} h in total</span>
      </button>
      {open && st && (
        <div className="chart-grid">
          <ChartCard className="span-all" title="Hours per week" sub="The last 12 weeks"
            legend={hasOther ? <Legend items={[{ label: 'Billable', color: ACCENT }, { label: 'Not billable', color: OTHER }]} /> : null}
            table={{ head: ['Week of', 'Billable', 'Not billable', 'Total'], rows: st.weeks.map((w) => [weekLabel(w.start), fmtMinutes(w.billable), fmtMinutes(w.other), fmtMinutes(w.billable + w.other)]) }}>
            <Columns columns={weekly} ariaLabel="Hours logged on this project in each of the last 12 weeks" />
          </ChartCard>

          {sections.length > 1 && (
            <ChartCard title="By section" sub="All time"
              table={{ head: ['Section', 'Hours'], rows: sections.map((x) => [x.name, fmtMinutes(x.minutes)]) }}>
              <HBars total={summary.total} rows={sections.map((x) => ({ key: x.section_id ?? 'general', label: x.name, value: x.minutes, color: colorOf(x) }))} />
            </ChartCard>
          )}

          <ChartCard title="Which days you work on it" sub="Average hours per week, last 12 weeks"
            table={{ head: ['Day', 'Average per week'], rows: WEEKDAYS.map((d, i) => [d, fmtMinutes(st.weekdays[i])]) }}>
            <Columns columns={weekday} height={170} ariaLabel="Average time per weekday" />
          </ChartCard>

          <ChartCard className="span-all" title="Activity" sub="Each square is a day; darker means more time"
            table={{ head: ['Date', 'Time'], rows: Object.entries(st.days).sort().reverse().slice(0, 60).map(([d, m]) => [d, fmtMinutes(m)]) }}>
            <Calendar days={st.days} from={st.heatFrom} today={todayISO()} />
          </ChartCard>
        </div>
      )}
    </div>
  );
}
