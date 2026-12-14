import { useMemo, useState } from 'react';
import { api, useData, useRev, fmtDate, fmtMinutes, todayISO, PROJECT_COLORS } from '../api.js';
import { useTimer, useTimerActions } from './Time.jsx';
import { COLUMNS, TaskModal } from './Tasks.jsx';
import { Icon, Badge, Empty, Loading, ErrorBox, ProjectAvatar, useFeedback } from '../ui.jsx';

const DONE_SHOWN = 30;

/**
 * One color per project on this board. A project keeps its own color unless an older project already has it,
 * in which case it gets the first one still free, so two projects only look alike once the palette runs out.
 */
function boardColors(projects) {
  const taken = new Set();
  const out = new Map();
  for (const p of [...projects].sort((a, b) => a.id - b.id)) {
    const color = p.color && !taken.has(p.color) ? p.color
      : PROJECT_COLORS.find((c) => !taken.has(c)) ?? p.color ?? PROJECT_COLORS[p.id % PROJECT_COLORS.length];
    taken.add(color);
    out.set(p.id, color);
  }
  return out;
}

/** Every project's tasks on one board. Moving a card changes the task in its own project. */
export default function AllTasks({ openProject }) {
  const { bump } = useRev();
  const { error } = useFeedback();
  const tasks = useData(() => api('allTasks'), []);
  const projects = useData(() => api('listProjects', {}), []);
  const [only, setOnly] = useState('');
  const [use, setUse] = useState('');
  const [q, setQ] = useState('');
  const [overdue, setOverdue] = useState(false);
  const [allDone, setAllDone] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [editing, setEditing] = useState(null); // { task, project }
  const { timer } = useTimer();
  const { start, stop } = useTimerActions();
  const t = todayISO();

  const byId = useMemo(() => new Map((projects.data || []).map((p) => [p.id, p])), [projects.data]);
  const colors = useMemo(() => boardColors(projects.data || []), [projects.data]);
  const shown = useMemo(() => {
    const words = q.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return (tasks.data || []).filter((x) => {
      if (only && x.project_id !== Number(only)) return false;
      if (use && (use === 'business') !== !!x.project_business) return false;
      if (overdue && !(x.status !== 'done' && x.due_date && x.due_date < t)) return false;
      const hay = `${x.title} ${x.details || ''} ${x.project_name} ${x.section_name || ''}`.toLocaleLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [tasks.data, only, use, q, overdue, t]);

  const move = (id, status) => {
    if (tasks.data.find((x) => x.id === id)?.status === status) return;
    api('updateTask', id, { status }).then(bump).catch(error);
  };
  const edit = (task) => api('getProject', task.project_id).then((project) => setEditing({ task, project })).catch(error);

  const open = (tasks.data || []).filter((x) => x.status !== 'done').length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Tasks</h1>
          <p className="muted">{tasks.data ? `${open} open across all projects. Drag cards between columns to update them.` : ' '}</p>
        </div>
      </header>

      <div className="toolbar">
        <div className="search-box">
          <Icon name="search" size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" />
        </div>
        <select value={only} onChange={(e) => setOnly(e.target.value)} aria-label="Project">
          <option value="">All projects</option>
          {(projects.data || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select value={use} onChange={(e) => setUse(e.target.value)} aria-label="Filter by use">
          <option value="">Business and personal</option>
          <option value="business">Business only</option>
          <option value="personal">Personal / hobby only</option>
        </select>
        <label className="toggle"><input type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />Overdue only</label>
      </div>

      {tasks.error && <ErrorBox error={tasks.error} onRetry={tasks.reload} />}
      {(tasks.data === undefined || projects.data === undefined) && !tasks.error && <Loading />}
      {tasks.data?.length === 0 && (
        <Empty icon="checkSquare" title="No tasks yet">Add tasks on a project's Tasks tab and they all show up here.</Empty>
      )}

      {tasks.data?.length > 0 && projects.data && (
        <div className="board">
          {COLUMNS.map((col) => {
            const all = shown.filter((x) => x.status === col.id);
            if (col.id === 'done') all.sort((a, b) => String(b.completed_at || '').localeCompare(String(a.completed_at || '')));
            const items = col.id === 'done' && !allDone ? all.slice(0, DONE_SHOWN) : all;
            return (
              <section key={col.id} className="column" data-status={col.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); if (dragId) move(dragId, col.id); setDragId(null); }}>
                <header className="column-head"><span>{col.label}</span><span className="tab-count">{all.length}</span></header>
                {items.map((x) => {
                  const p = byId.get(x.project_id);
                  const color = colors.get(x.project_id);
                  return (
                    <article key={x.id} className={`task project-task ${x.status === 'done' ? 'done' : ''}`} style={{ '--project': color }} draggable
                      onDragStart={() => setDragId(x.id)} onDragEnd={() => setDragId(null)} onClick={() => edit(x)}>
                      <button type="button" className={`check ${x.status === 'done' ? 'on' : ''}`} title={x.status === 'done' ? 'Mark as not done' : 'Mark as done'}
                        onClick={(e) => { e.stopPropagation(); move(x.id, x.status === 'done' ? 'todo' : 'done'); }}>
                        {x.status === 'done' && <Icon name="check" size={12} strokeWidth={2.5} />}
                      </button>
                      <div className="task-body">
                        <button type="button" className="task-project" title={`Open ${x.project_name}`}
                          onClick={(e) => { e.stopPropagation(); openProject(x.project_id, { tab: 'tasks' }); }}>
                          {p && <ProjectAvatar project={{ ...p, color }} size={18} />}
                          <span>{x.project_name}</span>
                        </button>
                        <span className="task-title">{x.title}</span>
                        <span className="task-meta">
                          {x.priority === 'high' && <Badge tone="red">High</Badge>}
                          {x.priority === 'low' && <Badge>Low</Badge>}
                          {x.due_date && <span className={x.status !== 'done' && x.due_date < t ? 'text-red' : ''}><Icon name="clock" size={12} /> {fmtDate(x.due_date)}</span>}
                          {x.section_name && <span>{x.section_name}</span>}
                          {x.logged_minutes > 0 && <span><Icon name="timer" size={12} /> {fmtMinutes(x.logged_minutes)}</span>}
                        </span>
                      </div>
                      {x.status !== 'done' && (timer?.task_id === x.id ? (
                        <button type="button" className="task-timer on" title="Stop timer and log time"
                          onClick={(e) => { e.stopPropagation(); stop(); }}><Icon name="stop" size={12} /></button>
                      ) : (
                        <button type="button" className="task-timer" title="Start timer on this task"
                          onClick={(e) => { e.stopPropagation(); start(x.project_id, { task_id: x.id, section_id: x.section_id }); }}><Icon name="play" size={12} /></button>
                      ))}
                    </article>
                  );
                })}
                {all.length > items.length && (
                  <button type="button" className="link small" onClick={() => setAllDone(true)}>Show all {all.length}</button>
                )}
              </section>
            );
          })}
        </div>
      )}
      {editing && <TaskModal project={editing.project} task={editing.task} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); bump(); }} />}
    </div>
  );
}
