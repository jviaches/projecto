import { useState } from 'react';
import { api, useData, useRev, fmtDate, fmtMinutes, fmtClock, parseDuration, todayISO } from '../api.js';
import { useTimer, useTimerActions } from './Time.jsx';
import { Icon, Button, IconButton, Badge, Empty, Field, Modal, Loading, ErrorBox, useFeedback } from '../ui.jsx';

export const COLUMNS = [
  { id: 'todo', label: 'To do' },
  { id: 'doing', label: 'In progress' },
  { id: 'done', label: 'Done' },
];

export default function TasksTab({ project, section }) {
  const { bump } = useRev();
  const { error } = useFeedback();
  const tasks = useData(() => api('listTasks', project.id, { sectionId: section }), [project.id, section]);
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState(null);
  const [dragId, setDragId] = useState(null);
  const { timer } = useTimer();
  const { start, stop } = useTimerActions();

  const add = (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    api('createTask', project.id, { title, section_id: typeof section === 'number' ? section : null })
      .then(() => { setTitle(''); bump(); }).catch(error);
  };
  const move = (id, status) => api('updateTask', id, { status }).then(bump).catch(error);
  const t = todayISO();

  return (
    <div className="tab-body">
      <form className="quick-add" onSubmit={add}>
        <Icon name="plus" />
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a task and press Enter" aria-label="New task" />
        <Button type="submit" variant="primary" size="sm" icon="plus" disabled={!title.trim()}>Add task</Button>
      </form>
      {tasks.error && <ErrorBox error={tasks.error} onRetry={tasks.reload} />}
      {tasks.data === undefined && <Loading />}
      {tasks.data?.length === 0 && <Empty icon="checkSquare" title="No tasks yet">Add the steps of this project. Drag cards between columns to update them.</Empty>}
      {tasks.data?.length > 0 && (
        <div className="board">
          {COLUMNS.map((col) => {
            const items = tasks.data.filter((x) => x.status === col.id);
            return (
              <section key={col.id} className="column"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); if (dragId) move(dragId, col.id); setDragId(null); }}>
                <header className="column-head"><span>{col.label}</span><span className="tab-count">{items.length}</span></header>
                {items.map((x) => (
                  <article key={x.id} className={`task ${x.status === 'done' ? 'done' : ''}`} draggable
                    onDragStart={() => setDragId(x.id)} onDragEnd={() => setDragId(null)} onClick={() => setEditing(x)}>
                    <button type="button" className={`check ${x.status === 'done' ? 'on' : ''}`} title={x.status === 'done' ? 'Mark as not done' : 'Mark as done'}
                      onClick={(e) => { e.stopPropagation(); move(x.id, x.status === 'done' ? 'todo' : 'done'); }}>
                      {x.status === 'done' && <Icon name="check" size={12} strokeWidth={2.5} />}
                    </button>
                    <div className="task-body">
                      <span className="task-title">{x.title}</span>
                      <span className="task-meta">
                        {x.priority === 'high' && <Badge tone="red">High</Badge>}
                        {x.priority === 'low' && <Badge>Low</Badge>}
                        {x.due_date && <span className={x.status !== 'done' && x.due_date < t ? 'text-red' : ''}><Icon name="clock" size={12} /> {fmtDate(x.due_date)}</span>}
                        {section === 'all' && x.section_name && <span>{x.section_name}</span>}
                        {x.logged_minutes > 0 && <span><Icon name="timer" size={12} /> {fmtMinutes(x.logged_minutes)}</span>}
                      </span>
                    </div>
                    {x.status !== 'done' && (timer?.task_id === x.id ? (
                      <button type="button" className="task-timer on" title="Stop timer and log time"
                        onClick={(e) => { e.stopPropagation(); stop(); }}><Icon name="stop" size={12} /></button>
                    ) : (
                      <button type="button" className="task-timer" title="Start timer on this task"
                        onClick={(e) => { e.stopPropagation(); start(project.id, { task_id: x.id, section_id: x.section_id }); }}><Icon name="play" size={12} /></button>
                    ))}
                  </article>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {editing && <TaskModal project={project} task={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); bump(); }} />}
    </div>
  );
}

export function TaskModal({ project, task, onClose, onSaved }) {
  const { error, confirm, toast } = useFeedback();
  const { bump } = useRev();
  const [f, setF] = useState({
    title: task.title, details: task.details || '', status: task.status, priority: task.priority,
    due_date: task.due_date || '', section_id: task.section_id ?? '',
  });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const [log, setLog] = useState({ date: todayISO(), duration: '', description: '', billable: true });
  const minutes = parseDuration(log.duration);
  const pending = log.duration.trim() !== '';
  // read again so the total follows time logged or a timer stopped while the dialog is open
  const tasks = useData(() => api('listTasks', project.id, {}), [project.id]);
  const logged = tasks.data?.find((x) => x.id === task.id)?.logged_minutes ?? task.logged_minutes ?? 0;
  const { timer, elapsed } = useTimer();
  const { start, stop } = useTimerActions();
  const timing = timer?.task_id === task.id;
  const badDuration = () => error(new Error('Enter a duration such as 1:30, 1.5h or 45m'));
  const addTime = async () => {
    const entry = log;
    setLog((x) => ({ ...x, duration: '', description: '' })); // emptied first so a second click cannot log it twice
    try {
      await api('createTimeEntry', project.id, {
        task_id: task.id, date: entry.date, minutes, description: entry.description, billable: entry.billable,
      });
      toast(`Logged ${fmtMinutes(minutes)}`, { tone: 'success' });
      bump();
      return true;
    } catch (err) {
      setLog(entry);
      error(err);
      return false;
    }
  };
  const submitTime = (e) => {
    e.preventDefault();
    if (!minutes) return badDuration();
    addTime();
  };
  const save = async (e) => {
    e?.preventDefault();
    if (pending && !minutes) return badDuration();
    try {
      await api('updateTask', task.id, { ...f, section_id: f.section_id === '' ? null : Number(f.section_id) });
    } catch (err) {
      return error(err);
    }
    // time typed but not yet logged is not thrown away; it goes in after the task so it gets the new section
    if (pending && !(await addTime())) return;
    onSaved();
  };
  const remove = async () => {
    if (await confirm({ title: 'Delete this task?', message: `"${task.title}" will be removed. The deletion is recorded in History.`, confirmLabel: 'Delete', danger: true })) {
      api('deleteTask', task.id).then(onSaved).catch(error);
    }
  };
  return (
    <Modal title="Task" onClose={onClose} footer={<>
      <Button variant="ghost-danger" icon="trash" className="mr-auto" onClick={remove}>Delete</Button>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" onClick={save} disabled={!f.title.trim()}>{pending ? 'Save & log time' : 'Save'}</Button>
    </>}>
      <form className="form-grid" onSubmit={save}>
        <Field label="Title" span={2}><input autoFocus value={f.title} onChange={set('title')} /></Field>
        <Field label="Status">
          <select value={f.status} onChange={set('status')}>{COLUMNS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        </Field>
        <Field label="Priority">
          <select value={f.priority} onChange={set('priority')}>
            <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option>
          </select>
        </Field>
        <Field label="Due date"><input type="date" value={f.due_date} onChange={set('due_date')} /></Field>
        <Field label="Section">
          <select value={f.section_id} onChange={set('section_id')}>
            <option value="">General</option>
            {project.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Details" span={2}><textarea rows={4} value={f.details} onChange={set('details')} /></Field>
      </form>
      <section className="task-log" aria-label="Time">
        <header>
          <span className="field-label">Time spent</span>
          <strong className="num">{fmtMinutes(logged)}</strong>
          {timing ? (
            <Button size="sm" variant="danger" icon="stop" onClick={stop}>Stop timer · {fmtClock(elapsed)}</Button>
          ) : task.status !== 'done' && (
            <Button size="sm" icon="play" onClick={() => start(project.id, { task_id: task.id, section_id: task.section_id })}>Start timer</Button>
          )}
        </header>
        <form className="log-form" onSubmit={submitTime}>
          <input type="date" value={log.date} onChange={(e) => setLog({ ...log, date: e.target.value })} aria-label="Date" />
          <div className="duration-input">
            <input value={log.duration} onChange={(e) => setLog({ ...log, duration: e.target.value })} placeholder="1:30" aria-label="Duration"
              className={pending && !minutes ? 'invalid' : ''} />
            <span className="muted small">{minutes ? fmtMinutes(minutes) : 'h:mm'}</span>
          </div>
          <label className="toggle"><input type="checkbox" checked={log.billable} onChange={(e) => setLog({ ...log, billable: e.target.checked })} />Billable</label>
          <input className="grow" value={log.description} onChange={(e) => setLog({ ...log, description: e.target.value })} placeholder="What did you do? (optional)" aria-label="Description" />
          <Button type="submit" icon="plus" disabled={!pending}>Log time</Button>
        </form>
      </section>
      <p className="muted small">Created {fmtDate(task.created_at)}{task.completed_at ? ` · Completed ${fmtDate(task.completed_at)}` : ''}</p>
    </Modal>
  );
}
