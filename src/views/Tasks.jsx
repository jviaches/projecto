import { useState } from 'react';
import { api, useData, useRev, fmtDate, fmtMinutes, todayISO } from '../api.js';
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
  const { error, confirm } = useFeedback();
  const [f, setF] = useState({
    title: task.title, details: task.details || '', status: task.status, priority: task.priority,
    due_date: task.due_date || '', section_id: task.section_id ?? '',
  });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = (e) => {
    e?.preventDefault();
    api('updateTask', task.id, { ...f, section_id: f.section_id === '' ? null : Number(f.section_id) }).then(onSaved).catch(error);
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
      <Button variant="primary" onClick={save} disabled={!f.title.trim()}>Save</Button>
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
      <p className="muted small">Created {fmtDate(task.created_at)}{task.completed_at ? ` · Completed ${fmtDate(task.completed_at)}` : ''}</p>
    </Modal>
  );
}
