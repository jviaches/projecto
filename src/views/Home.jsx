import { useEffect, useMemo, useRef, useState } from 'react';
import { api, useData, fmtBytes, fmtDate, fmtMoney, fmtMinutes, fmtRelative, todayISO, PROJECT_STATUS } from '../api.js';
import { Icon, Button, Badge, Loading, ErrorBox, ProjectAvatar, Pager, UseBadge } from '../ui.jsx';
import { Timeline } from './History.jsx';
import appIcon from '../assets/app-icon.png';

const ACTIVITY_PAGE_SIZE = 20;

const SORTS = {
  name: { label: 'Name', fn: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) },
  updated: { label: 'Recently updated', fn: (a, b) => b.updated_at.localeCompare(a.updated_at) },
  due: { label: 'Due date', fn: (a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999') },
};

/** Every word typed must appear in the project's name, client, type, status or description. */
function matches(p, q) {
  const words = q.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [p.name, p.client, p.kind, PROJECT_STATUS[p.status], p.description].filter(Boolean).join(' ').toLocaleLowerCase();
  return words.every((w) => hay.includes(w));
}

export default function Home({ openProject, onNew }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [use, setUse] = useState('');
  const [sort, setSort] = useState('name');
  const [archived, setArchived] = useState(false);
  const [actPage, setActPage] = useState(0);
  const searchRef = useRef(null);
  const actRef = useRef(null);
  const dash = useData(() => api('dashboard'), []);
  const activity = useData(() => api('activityPage', { page: actPage, pageSize: ACTIVITY_PAGE_SIZE }), [actPage]);
  const projects = useData(() => api('listProjects', { includeArchived: archived }), [archived]);
  const t = todayISO();

  const shown = useMemo(() => (projects.data || [])
    .filter((p) => matches(p, q))
    .filter((p) => !use || (use === 'business') === !!p.business)
    .filter((p) => !status
      || (status === 'overdue' ? p.due_date && p.due_date < t && !['completed', 'cancelled'].includes(p.status) : p.status === status))
    .sort((a, b) => (a.archived - b.archived) || SORTS[sort].fn(a, b)), [projects.data, q, status, use, sort, t]);

  // "/" jumps to the project search (unless you're typing somewhere)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^(input|textarea|select)$/i.test(document.activeElement?.tagName || '')) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const filtered = q || status || use || archived;
  const clear = () => { setQ(''); setStatus(''); setUse(''); setArchived(false); };
  if (dash.error) return <div className="page"><ErrorBox error={dash.error} onRetry={dash.reload} /></div>;
  if (!dash.data || !projects.data) return <Loading />;
  const { counts, overdueTasks, unpaid, upcomingProjects, activityCount, weekByProject } = dash.data;
  const act = activity.data;
  const goToPage = (n) => {
    setActPage(n);
    actRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  if (counts.projects === 0 && activityCount === 0) {
    return (
      <div className="page">
        <div className="welcome">
          <img className="welcome-logo" src={appIcon} alt="" width={72} height={72} />
          <h1>Welcome to Projecto</h1>
          <p>
            Keep every project in one place: software, hardware, installations or anything else.
            Split a project into sections, drop in files of any type and every upload is kept as a version.
            Track invoices, tasks and notes, and see the full history of what changed and when.
          </p>
          <Button variant="primary" icon="plus" onClick={onNew}>Create your first project</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="muted">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        </div>
        <Button variant="primary" icon="plus" onClick={onNew}>New project</Button>
      </header>

      <div className="stats">
        <Stat label="Active projects" value={counts.active} sub={`${counts.projects} open in total`} />
        <Stat label="Files" value={counts.files} sub={`${counts.versions} versions kept`} />
        <Stat label="Stored" value={fmtBytes(counts.bytes)} sub="all versions" />
        <Stat label="Open tasks" value={counts.open_tasks} sub={`${overdueTasks.filter((x) => x.due_date < t).length} overdue`} />
        <Stat label="Logged this week" value={fmtMinutes(counts.week_minutes)} sub={`across ${weekByProject.length} project${weekByProject.length === 1 ? '' : 's'}`} />
      </div>

      <div className="home-grid">
        <section className="card">
          <header className="card-head proj-search-head">
            <h3>Projects <span className="muted count">{filtered ? `${shown.length} of ${projects.data.length}` : projects.data.length}</span></h3>
            <div className="search-box proj-search">
              <Icon name="search" size={15} />
              <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects  ( / )"
                aria-label="Search projects" onKeyDown={(e) => {
                  if (e.key === 'Escape') { setQ(''); e.currentTarget.blur(); }
                  if (e.key === 'Enter' && shown.length === 1) openProject(shown[0].id);
                }} />
              {q && <button type="button" className="clear-btn" title="Clear search" onClick={() => setQ('')}><Icon name="x" size={13} /></button>}
            </div>
          </header>
          <div className="proj-filters">
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
              <option value="">Any status</option>
              {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              <option value="overdue">Past due date</option>
            </select>
            <select value={use} onChange={(e) => setUse(e.target.value)} aria-label="Filter by use">
              <option value="">Business and personal</option>
              <option value="business">Business only</option>
              <option value="personal">Personal / hobby only</option>
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort projects">
              {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>Sort: {v.label}</option>)}
            </select>
            <label className="toggle"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />Include archived</label>
            {filtered && <button type="button" className="link small" onClick={clear}>Clear filters</button>}
          </div>
          {shown.length === 0 && (
            <div className="proj-none">
              <span>No projects match{q ? ` "${q}"` : ' these filters'}.</span>
              <button type="button" className="link" onClick={clear}>Clear filters</button>
            </div>
          )}
          <div className="proj-cards">
            {shown.map((p) => (
              <button key={p.id} type="button" className={`proj-card ${p.archived ? 'is-archived' : ''}`} onClick={() => openProject(p.id)}>
                <span className="proj-card-bar" style={{ background: p.color || 'var(--accent)' }} />
                <span className="proj-card-top">
                  <ProjectAvatar project={p} size={36} />
                  <span className="proj-card-title">
                    <span className="proj-card-name">{p.name}{p.favorite ? <span className="card-fav" title="Favorite"><Icon name="star" size={13} filled /></span> : null}</span>
                    <span className="proj-card-meta">{[p.kind, p.client].filter(Boolean).join(' · ')}</span>
                  </span>
                  {p.archived ? <Badge tone="amber">Archived</Badge> : <Badge tone={statusTone(p.status)} dot>{PROJECT_STATUS[p.status]}</Badge>}
                </span>
                <span className="proj-card-foot">
                  <span><Icon name="file" size={13} /> {p.file_count}</span>
                  <span><Icon name="checkSquare" size={13} /> {p.open_tasks} open</span>
                  {p.due_date && <span className={p.due_date < t && !['completed', 'cancelled'].includes(p.status) ? 'text-red' : ''}>
                    <Icon name="clock" size={13} /> {fmtDate(p.due_date)}
                  </span>}
                  <span className="grow" />
                  <UseBadge business={p.business} />
                  <span className="muted">{fmtRelative(p.updated_at)}</span>
                </span>
              </button>
            ))}
          </div>
        </section>

        <div className="home-side">
          <section className="card">
            <header className="card-head"><h3>Tasks due soon</h3></header>
            {overdueTasks.length === 0 ? <p className="card-empty">Nothing due in the next 7 days.</p> : (
              <ul className="mini-list">
                {overdueTasks.map((x) => (
                  <li key={x.id}>
                    <button type="button" onClick={() => openProject(x.project_id, { tab: 'tasks' })}>
                      <span className="mini-title">{x.title}</span>
                      <span className="mini-sub">{x.project_name}</span>
                      <span className={`mini-right ${x.due_date < t ? 'text-red' : ''}`}>{fmtDate(x.due_date)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {weekByProject.length > 0 && (
            <section className="card">
              <header className="card-head"><h3>Hours this week</h3></header>
              <ul className="mini-list">
                {weekByProject.map((x) => (
                  <li key={x.id}>
                    <button type="button" onClick={() => openProject(x.id, { tab: 'time' })}>
                      <span className="mini-title with-avatar"><ProjectAvatar project={x} size={20} />{x.name}</span>
                      <span className="mini-right num">{fmtMinutes(x.minutes)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="card">
            <header className="card-head"><h3>Unpaid invoices</h3></header>
            {unpaid.length === 0 ? <p className="card-empty">All invoices are settled.</p> : (
              <ul className="mini-list">
                {unpaid.map((x) => (
                  <li key={x.id}>
                    <button type="button" onClick={() => openProject(x.project_id, { tab: 'invoices' })}>
                      <span className="mini-title">
                        {x.kind === 'income' ? 'To receive' : 'To pay'}{x.party ? ` · ${x.party}` : ''}
                      </span>
                      <span className="mini-sub">{x.project_name}{x.due_date ? ` · due ${fmtDate(x.due_date)}` : ''}</span>
                      <span className={`mini-right num ${x.overdue ? 'text-red' : ''}`}>{fmtMoney(x.amount + x.tax, x.currency)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {upcomingProjects.length > 0 && (
            <section className="card">
              <header className="card-head"><h3>Project deadlines</h3></header>
              <ul className="mini-list">
                {upcomingProjects.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => openProject(p.id)}>
                      <span className="mini-title">{p.name}</span>
                      <span className="mini-sub">{PROJECT_STATUS[p.status]}</span>
                      <span className={`mini-right ${p.due_date < t ? 'text-red' : ''}`}>{fmtDate(p.due_date)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      <section className="card pad activity-card" ref={actRef}>
        <header className="card-head flush">
          <h3>Recent activity {act && act.total > 0 && <span className="muted count">{act.total}</span>}</h3>
        </header>
        {activity.error && <ErrorBox error={activity.error} onRetry={activity.reload} />}
        {!act && !activity.error && <Loading />}
        {act && (
          <div className={activity.loading ? 'is-refreshing' : ''}>
            <Timeline items={act.items} showProject onOpenProject={(id) => openProject(id, { tab: 'history' })} />
          </div>
        )}
        {act && act.total > 0 && (
          <footer className="activity-foot">
            <Pager page={act.page} pageSize={act.pageSize} total={act.total} onChange={goToPage} />
          </footer>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, sub }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      <span className="stat-sub">{sub}</span>
    </div>
  );
}

export function statusTone(s) {
  return { planning: 'blue', active: 'green', on_hold: 'amber', completed: 'neutral', cancelled: 'red' }[s] || 'neutral';
}
