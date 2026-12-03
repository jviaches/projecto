import { useMemo, useState } from 'react';
import { api, useData, dayLabel, fmtTime, fmtBytes } from '../api.js';
import { Icon, Empty, Loading, ErrorBox } from '../ui.jsx';

const TYPE_ICON = { time: 'timer', project: 'folder', section: 'grid', file: 'file', invoice: 'receipt', task: 'checkSquare', note: 'note' };
const ACTION_TONE = {
  created: 'green', version: 'blue', restore: 'violet', restored: 'violet', deleted: 'red', purged: 'red',
  completed: 'green', archived: 'amber', status: 'amber', moved: 'neutral', updated: 'neutral', unarchived: 'green',
};

export function Timeline({ items, showProject, onOpenProject }) {
  const groups = useMemo(() => {
    const out = [];
    for (const a of items) {
      const label = dayLabel(a.created_at);
      if (!out.length || out[out.length - 1].label !== label) out.push({ label, items: [] });
      out[out.length - 1].items.push(a);
    }
    return out;
  }, [items]);

  return (
    <div className="timeline">
      {groups.map((g) => (
        <section key={g.label} className="tl-day">
          <h4 className="tl-day-label">{g.label}</h4>
          <ol className="tl-list">
            {g.items.map((a) => <TimelineItem key={a.id} a={a} showProject={showProject} onOpenProject={onOpenProject} />)}
          </ol>
        </section>
      ))}
    </div>
  );
}

function TimelineItem({ a, showProject, onOpenProject }) {
  const [open, setOpen] = useState(false);
  const changes = a.data?.changes || [];
  const extra = [];
  if (a.data?.size !== undefined) extra.push(fmtBytes(a.data.size));
  if (a.data?.note) extra.push(`“${a.data.note}”`);
  return (
    <li className="tl-item">
      <span className={`tl-icon tone-${ACTION_TONE[a.action] || 'neutral'}`}><Icon name={TYPE_ICON[a.entity_type]} size={14} /></span>
      <div className="tl-body">
        <div className="tl-line">
          <span className="tl-summary">{a.summary}</span>
          {extra.length > 0 && <span className="tl-extra">{extra.join(' · ')}</span>}
        </div>
        <div className="tl-meta">
          <span>{fmtTime(a.created_at)}</span>
          {showProject && a.project_name && (
            <button type="button" className="link" onClick={() => onOpenProject?.(a.project_id)}>{a.project_name}</button>
          )}
          {changes.length > 0 && (
            <button type="button" className="link" onClick={() => setOpen((o) => !o)}>
              {open ? 'Hide details' : `${changes.length} change${changes.length > 1 ? 's' : ''}`}
            </button>
          )}
        </div>
        {open && <ul className="tl-changes">{changes.map((c, i) => <li key={i}>{c}</li>)}</ul>}
      </div>
    </li>
  );
}

const FILTERS = [
  { id: '', label: 'Everything' },
  { id: 'file', label: 'Files' },
  { id: 'invoice', label: 'Invoices' },
  { id: 'task', label: 'Tasks' },
  { id: 'note', label: 'Notes' },
  { id: 'time', label: 'Time' },
  { id: 'section', label: 'Sections' },
  { id: 'project', label: 'Project' },
];

export default function HistoryTab({ project }) {
  const [type, setType] = useState('');
  const [limit, setLimit] = useState(200);
  const hist = useData(() => api('listActivity', { projectId: project.id, entityType: type || undefined, limit }), [project.id, type, limit]);
  return (
    <div className="tab-body">
      <div className="toolbar">
        <div className="seg">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" className={type === f.id ? 'active' : ''} onClick={() => setType(f.id)}>{f.label}</button>
          ))}
        </div>
      </div>
      {hist.error && <ErrorBox error={hist.error} onRetry={hist.reload} />}
      {hist.data === undefined && hist.loading && <Loading />}
      {hist.data?.length === 0 && <Empty icon="history" title="Nothing here yet">Every change in this project is recorded here.</Empty>}
      {hist.data?.length > 0 && (
        <div className="card pad">
          <Timeline items={hist.data} />
          {hist.data.length >= limit && (
            <div className="center"><button type="button" className="link" onClick={() => setLimit((l) => l + 200)}>Show older</button></div>
          )}
        </div>
      )}
    </div>
  );
}
