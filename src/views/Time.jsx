import { useEffect, useMemo, useState } from 'react';
import {
  api, useData, useRev, fmtDate, fmtMoney, fmtMinutes, fmtHours, fmtClock, parseDuration, todayISO, dayLabel,
} from '../api.js';
import { Icon, Button, IconButton, Badge, Empty, Field, Modal, Loading, ErrorBox, useFeedback } from '../ui.jsx';
import TimeCharts from './TimeCharts.jsx';

/** Running timer (shared by the sidebar, the Time tab and task cards). Ticks every second while running. */
export function useTimer() {
  const timer = useData(() => api('getTimer'), []);
  const [nowMs, setNowMs] = useState(Date.now());
  const running = timer.data;
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  const elapsed = running ? (nowMs - new Date(running.started_at).getTime()) / 1000 : 0;
  return { timer: running || null, elapsed, reload: timer.reload };
}

/** Stops the running timer and reports what was logged. */
export function useTimerActions() {
  const { bump } = useRev();
  const { toast, error } = useFeedback();
  const stop = () => api('stopTimer').then((e) => {
    toast(e.capped
      ? `Timer ran over 24 hours: logged 24h. Edit the entry in the Time tab if that's wrong.`
      : `Logged ${fmtMinutes(e.minutes)}`, { tone: e.capped ? 'info' : 'success' });
    bump();
  }).catch(error);
  const start = (projectId, data) => api('startTimer', projectId, data).then((r) => {
    if (r.stopped) toast(`Previous timer stopped: logged ${fmtMinutes(r.stopped.minutes)}`, { tone: 'success' });
    bump();
  }).catch(error);
  const discard = () => api('discardTimer').then(bump).catch(error);
  return { stop, start, discard };
}

function SectionTaskSelects({ project, tasks, value, onChange, compact }) {
  const sectionTasks = (tasks || []).filter((t) => t.status !== 'done' || t.id === Number(value.task_id));
  return (
    <>
      <select value={value.section_id ?? ''} onChange={(e) => onChange({ ...value, section_id: e.target.value })} aria-label="Section"
        className={compact ? 'sel-compact' : ''}>
        <option value="">General</option>
        {project.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <select value={value.task_id ?? ''} onChange={(e) => {
        const t = sectionTasks.find((x) => x.id === Number(e.target.value));
        onChange({ ...value, task_id: e.target.value, section_id: t && t.section_id !== null ? String(t.section_id) : value.section_id });
      }} aria-label="Task" className={compact ? 'sel-compact' : ''}>
        <option value="">No task</option>
        {sectionTasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
      </select>
    </>
  );
}

const toIds = (v) => ({
  ...v,
  section_id: v.section_id === '' || v.section_id === undefined ? null : Number(v.section_id),
  task_id: v.task_id === '' || v.task_id === undefined ? null : Number(v.task_id),
});

function TimerCard({ project, tasks, section }) {
  const { timer, elapsed } = useTimer();
  const { stop, start, discard } = useTimerActions();
  const { error } = useFeedback();
  const { bump } = useRev();
  const [f, setF] = useState({ description: '', section_id: typeof section === 'number' ? String(section) : '', task_id: '' });
  const [desc, setDesc] = useState('');
  useEffect(() => { setDesc(timer?.description || ''); }, [timer?.description, timer?.started_at]);

  if (timer && timer.project_id === project.id) {
    return (
      <div className="timer-card running">
        <span className="timer-pulse" />
        <span className="timer-clock num">{fmtClock(elapsed)}</span>
        <input className="timer-desc" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What are you working on?"
          onBlur={() => desc !== (timer.description || '') && api('updateTimer', { description: desc }).then(bump).catch(error)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        <span className="muted small timer-where">
          {[timer.task_title && `Task: ${timer.task_title}`, timer.section_name || 'General'].filter(Boolean).join(' · ')}
        </span>
        <IconButton icon="trash" title="Discard timer without logging" onClick={discard} />
        <Button variant="danger" icon="stop" onClick={async () => {
          if (desc !== (timer.description || '')) await api('updateTimer', { description: desc }).catch(error);
          stop();
        }}>Stop &amp; log</Button>
      </div>
    );
  }
  return (
    <form className="timer-card" onSubmit={(e) => { e.preventDefault(); start(project.id, toIds(f)); setF({ ...f, description: '' }); }}>
      <Icon name="timer" size={18} className="muted" />
      <input className="timer-desc" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="What are you working on?" />
      <SectionTaskSelects project={project} tasks={tasks} value={f} onChange={setF} compact />
      {timer && <span className="muted small">Stops the timer on {timer.project_name}</span>}
      <Button type="submit" variant="primary" icon="play">Start timer</Button>
    </form>
  );
}

function LogForm({ project, tasks, section }) {
  const { bump } = useRev();
  const { error, toast } = useFeedback();
  const blank = { date: todayISO(), duration: '', description: '', section_id: typeof section === 'number' ? String(section) : '', task_id: '', billable: true };
  const [f, setF] = useState(blank);
  const minutes = parseDuration(f.duration);
  const submit = (e) => {
    e.preventDefault();
    if (!minutes) return error(new Error('Enter a duration such as 1:30, 1.5h or 45m'));
    api('createTimeEntry', project.id, { ...toIds(f), minutes })
      .then(() => { toast(`Logged ${fmtMinutes(minutes)}`, { tone: 'success' }); setF({ ...blank, date: f.date, section_id: f.section_id }); bump(); })
      .catch(error);
  };
  return (
    <form className="log-form card" onSubmit={submit}>
      <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Date" />
      <div className="duration-input">
        <input value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} placeholder="1:30" aria-label="Duration"
          className={f.duration && !minutes ? 'invalid' : ''} />
        <span className="muted small">{minutes ? fmtMinutes(minutes) : 'h:mm'}</span>
      </div>
      <input className="grow" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Description" />
      <SectionTaskSelects project={project} tasks={tasks} value={f} onChange={setF} compact />
      <label className="toggle"><input type="checkbox" checked={f.billable} onChange={(e) => setF({ ...f, billable: e.target.checked })} />Billable</label>
      <Button type="submit" variant="primary" icon="plus">Log</Button>
    </form>
  );
}

const PERIODS = [['week', 'This week'], ['month', 'This month'], ['lastmonth', 'Last month'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom dates']];
const PERIOD_KEY = 'projecto.projecttimerange';

/** How much time went into the project in a chosen time frame (this month unless another was picked). */
function PeriodTime({ project, summary: s }) {
  const [range, setRange] = useState(() => {
    const saved = localStorage.getItem(PERIOD_KEY);
    return PERIODS.some(([k]) => k === saved) ? saved : 'month';
  });
  const [from, setFrom] = useState(() => `${todayISO().slice(0, 7)}-01`);
  const [to, setTo] = useState(todayISO);
  const period = useData(() => api('projectTime', project.id, { range, from, to }), [project.id, range, from, to]);
  const d = period.data;
  const pick = (v) => { localStorage.setItem(PERIOD_KEY, v); setRange(v); };
  return (
    <div className={`money-strip-group time-strip ${period.loading ? 'is-refreshing' : ''}`}>
      <div className="ms period-pick">
        <span>Time frame</span>
        <select value={range} onChange={(e) => pick(e.target.value)} aria-label="Time frame">
          {PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        {range === 'custom' && (
          <>
            <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
          </>
        )}
      </div>
      <div className="ms period-total">
        <span>Time spent</span>
        <strong>{d ? fmtMinutes(d.total) : '…'}</strong>
        {d && <span>{d.days} day{d.days === 1 ? '' : 's'} · {d.entries} entr{d.entries === 1 ? 'y' : 'ies'}</span>}
      </div>
      <div className="ms"><span>Billable</span><strong>{d ? fmtMinutes(d.billable) : '…'}</strong></div>
      <div className="ms">
        <span>{s.rate ? `Value at ${fmtMoney(s.rate, s.currency)}/h` : 'Value'}</span>
        {s.rate ? <strong className="text-green">{d ? fmtMoney(d.value, s.currency) : '…'}</strong> : <span>Set an hourly rate in Edit</span>}
      </div>
      <div className="ms"><span>All time</span><strong>{fmtMinutes(s.total)}</strong></div>
    </div>
  );
}

export default function TimeTab({ project, section }) {
  const { bump } = useRev();
  const { error, confirm } = useFeedback();
  const entries = useData(() => api('listTimeEntries', project.id, { sectionId: section }), [project.id, section]);
  const summary = useData(() => api('timeSummary', project.id), [project.id]);
  const tasks = useData(() => api('listTasks', project.id, {}), [project.id]);
  const [editing, setEditing] = useState(null);

  const days = useMemo(() => {
    const out = [];
    for (const e of entries.data || []) {
      if (!out.length || out[out.length - 1].date !== e.date) out.push({ date: e.date, items: [], minutes: 0 });
      out[out.length - 1].items.push(e);
      out[out.length - 1].minutes += e.minutes;
    }
    return out;
  }, [entries.data]);

  const remove = async (e) => {
    if (await confirm({ title: 'Delete this time entry?', message: `${fmtMinutes(e.minutes)} on ${fmtDate(e.date)} will be removed. The deletion is recorded in History.`, confirmLabel: 'Delete', danger: true })) {
      api('deleteTimeEntry', e.id).then(bump).catch(error);
    }
  };

  const s = summary.data;
  const maxSection = s ? Math.max(1, ...s.bySection.map((x) => x.minutes)) : 1;
  return (
    <div className="tab-body time">
      <TimerCard project={project} tasks={tasks.data} section={section} />
      <LogForm project={project} tasks={tasks.data} section={section} />

      {s && s.entries > 0 && <PeriodTime project={project} summary={s} />}

      {s && s.entries > 0 && <TimeCharts project={project} summary={s} />}

      {entries.error && <ErrorBox error={entries.error} onRetry={entries.reload} />}
      {entries.data === undefined && <Loading />}
      {entries.data?.length === 0 && (
        <Empty icon="timer" title={s?.entries ? 'No time logged in this section' : 'No time logged yet'}>
          Start the timer while you work, or log hours afterwards (type 1:30, 1.5h or 45m). Time can be linked to a section and a task.
        </Empty>
      )}

      {days.length > 0 && (
        <div className="time-grid">
          <div className="card table-card">
            {days.map((d) => (
              <section key={d.date} className="time-day">
                <header className="time-day-head">
                  <span>{dayLabel(`${d.date}T12:00:00`)}</span>
                  <strong className="num">{fmtMinutes(d.minutes)}</strong>
                </header>
                {d.items.map((e) => (
                  <div key={e.id} className="time-row" onClick={() => setEditing(e)} role="button" tabIndex={0}>
                    <span className="time-dur num">{fmtMinutes(e.minutes)}</span>
                    <span className="time-desc">{e.description || <span className="muted">No description</span>}</span>
                    <span className="time-tags">
                      {e.task_title && <span className="pill"><Icon name="checkSquare" size={12} />{e.task_title}</span>}
                      {section === 'all' && <span className="pill">{e.section_name || 'General'}</span>}
                      {!e.billable && <Badge>Not billable</Badge>}
                    </span>
                    <span className="row-actions" onClick={(ev) => ev.stopPropagation()}>
                      <IconButton icon="edit" title="Edit" onClick={() => setEditing(e)} />
                      <IconButton icon="trash" title="Delete" onClick={() => remove(e)} />
                    </span>
                  </div>
                ))}
              </section>
            ))}
          </div>

          {s && (
            <aside className="time-side">
              <section className="card pad">
                <h3 className="card-title">By section</h3>
                {s.bySection.map((x) => (
                  <div key={x.section_id ?? 'general'} className="bar-row">
                    <div className="progress-row"><span>{x.name}</span><span className="num">{fmtMinutes(x.minutes)}</span></div>
                    <div className="bar"><span style={{ width: `${(x.minutes / maxSection) * 100}%`, background: x.color || undefined }} /></div>
                  </div>
                ))}
              </section>
              {s.byTask.length > 0 && (
                <section className="card pad">
                  <h3 className="card-title">By task</h3>
                  <ul className="plain-list">
                    {s.byTask.map((x) => (
                      <li key={x.task_id} className="task-time">
                        <span className={x.status === 'done' ? 'muted strike' : ''}>{x.title}</span>
                        <span className="num">{fmtMinutes(x.minutes)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <p className="muted small">{s.entries} entries · {fmtHours(s.total)} h since {fmtDate(s.first_date)}</p>
            </aside>
          )}
        </div>
      )}

      {editing && <TimeEntryModal project={project} tasks={tasks.data} entry={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); bump(); }} />}
    </div>
  );
}

function TimeEntryModal({ project, tasks, entry, onClose, onSaved }) {
  const { error } = useFeedback();
  const [f, setF] = useState({
    date: entry.date, duration: fmtMinutes(entry.minutes), description: entry.description || '',
    section_id: entry.section_id === null ? '' : String(entry.section_id), task_id: entry.task_id === null ? '' : String(entry.task_id),
    billable: !!entry.billable,
  });
  const minutes = parseDuration(f.duration);
  const save = (e) => {
    e?.preventDefault();
    if (!minutes) return error(new Error('Enter a duration such as 1:30, 1.5h or 45m'));
    const { duration, ...rest } = toIds(f);
    api('updateTimeEntry', entry.id, { ...rest, minutes }).then(onSaved).catch(error);
  };
  return (
    <Modal title="Time entry" onClose={onClose} width={560} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" onClick={save}>Save</Button>
    </>}>
      <form className="form-grid" onSubmit={save}>
        <Field label="Date"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Duration" hint={minutes ? fmtMinutes(minutes) : '1:30, 1.5h or 45m'}>
          <input value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} className={minutes ? '' : 'invalid'} />
        </Field>
        <Field label="Description" span={2}><input autoFocus value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Section and task" span={2}>
          <div className="row gap-sm"><SectionTaskSelects project={project} tasks={tasks} value={f} onChange={setF} /></div>
        </Field>
        <label className="toggle"><input type="checkbox" checked={f.billable} onChange={(e) => setF({ ...f, billable: e.target.checked })} />Billable</label>
      </form>
    </Modal>
  );
}
