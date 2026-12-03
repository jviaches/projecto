import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, sys, DataContext, useData, useRev, onOpenedFileChanged, PROJECT_STATUS } from './api.js';
import { FeedbackProvider, useFeedback, Icon, IconButton, Modal, Button, ProjectAvatar, FavoriteButton } from './ui.jsx';
import Home from './views/Home.jsx';
import Reports from './views/Reports.jsx';
import ProjectView, { ProjectModal } from './views/Project.jsx';
import { useTimer, useTimerActions } from './views/Time.jsx';
import { fmtClock } from './api.js';
import appIcon from './assets/app-icon.png';

export default function App() {
  const [rev, setRev] = useState(0);
  const bump = useCallback(() => setRev((r) => r + 1), []);
  const ctx = useMemo(() => ({ rev, bump }), [rev, bump]);
  return (
    <DataContext.Provider value={ctx}>
      <FeedbackProvider>
        <Shell />
      </FeedbackProvider>
    </DataContext.Provider>
  );
}

function Shell() {
  const [route, setRoute] = useState({ view: 'home' });
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [settings, setSettings] = useState(false);
  const { bump } = useRev();
  const { toast, error } = useFeedback();
  const projects = useData(() => api('listProjects', { includeArchived: showArchived }), [showArchived]);

  const go = useCallback((r) => setRoute(r), []);
  const openProject = useCallback((id, extra = {}) => setRoute({ view: 'project', id, tab: 'overview', section: 'all', ...extra }), []);

  // Ctrl+K / Ctrl+F opens search, Ctrl+N creates a project
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'k' || (k === 'f' && !e.shiftKey)) { e.preventDefault(); setSearching(true); }
      if (k === 'n' && !e.shiftKey) { e.preventDefault(); setCreating(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A file opened from the app was edited and saved in its own program: offer to keep it as a new version.
  useEffect(() => onOpenedFileChanged((info) => {
    toast(`"${info.name}" was changed outside Projecto (opened from v${info.versionNo}).`, {
      sticky: true,
      action: {
        label: 'Save as new version',
        onClick: () => sys.saveEditedVersion({ tempPath: info.tempPath, note: `Edited copy of v${info.versionNo}` })
          .then((r) => { toast(r.status === 'unchanged' ? 'No changes to save' : `Saved as v${r.versionNo}`, { tone: 'success' }); bump(); })
          .catch(error),
      },
    });
  }), [toast, error, bump]);

  const list = projects.data || [];
  const active = list.filter((p) => !p.archived);
  const archived = list.filter((p) => p.archived);
  const favorites = list.filter((p) => p.favorite && (showArchived || !p.archived));
  const isActive = (p) => route.view === 'project' && route.id === p.id;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-mark" src={appIcon} alt="" width={28} height={28} />
          <span>Projecto</span>
        </div>
        <button type="button" className="search-trigger" onClick={() => setSearching(true)}>
          <Icon name="search" size={15} /> <span>Search everything</span> <kbd>Ctrl K</kbd>
        </button>
        <nav className="side-nav">
          <button type="button" className={`side-link ${route.view === 'home' ? 'active' : ''}`} onClick={() => go({ view: 'home' })}>
            <Icon name="home" /> Overview
          </button>
          <button type="button" className={`side-link ${route.view === 'reports' ? 'active' : ''}`} onClick={() => go({ view: 'reports' })}>
            <Icon name="chart" /> Reports
          </button>
        </nav>
        <div className="side-projects">
          {list.length > 0 && (
            <section className="side-group side-favorites" aria-label="Favorites">
              <div className="side-head"><span>Favorites</span></div>
              {favorites.map((p) => <ProjectLink key={p.id} p={p} active={isActive(p)} onClick={() => openProject(p.id)} />)}
              {favorites.length === 0 && (
                <div className="side-hint"><Icon name="star" size={13} /> Hover a project and click its star to pin it here</div>
              )}
            </section>
          )}
          <div className="side-head">
            <span>Projects</span>
            <IconButton icon="plus" title="New project (Ctrl+N)" onClick={() => setCreating(true)} />
          </div>
          {active.map((p) => <ProjectLink key={p.id} p={p} active={isActive(p)} onClick={() => openProject(p.id)} />)}
          {!projects.loading && active.length === 0 && (
            <button type="button" className="side-empty" onClick={() => setCreating(true)}>
              <Icon name="plus" size={14} /> Create your first project
            </button>
          )}
          {showArchived && archived.length > 0 && (
            <>
              <div className="side-subhead">Archived</div>
              {archived.map((p) => <ProjectLink key={p.id} p={p} active={isActive(p)} onClick={() => openProject(p.id)} />)}
            </>
          )}
        </div>
        <SideTimer onOpen={(id) => openProject(id, { tab: 'time' })} />
        <div className="side-foot">
          <label className="toggle">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            Show archived
          </label>
          <IconButton icon="settings" title="Data & backup" onClick={() => setSettings(true)} />
        </div>
      </aside>

      <main className="main">
        {route.view === 'home' && <Home openProject={openProject} onNew={() => setCreating(true)} />}
        {route.view === 'reports' && <Reports openProject={openProject} />}
        {route.view === 'project' && (
          <ProjectView key={route.id} route={route} setRoute={setRoute} onDeleted={() => { setRoute({ view: 'home' }); bump(); }} />
        )}
      </main>

      {creating && (
        <ProjectModal onClose={() => setCreating(false)} onSaved={(p) => { setCreating(false); bump(); openProject(p.id); }} />
      )}
      {searching && <SearchPalette onClose={() => setSearching(false)} onPick={(hit) => {
        setSearching(false);
        const tab = { project: 'overview', file: 'files', invoice: 'invoices', task: 'tasks', note: 'notes' }[hit.type];
        openProject(hit.projectId, { tab, focus: hit.type === 'project' ? null : { type: hit.type, id: hit.id } });
      }} />}
      {settings && <SettingsModal onClose={() => setSettings(false)} />}
    </div>
  );
}

function SideTimer({ onOpen }) {
  const { timer, elapsed } = useTimer();
  const { stop } = useTimerActions();
  if (!timer) return null;
  return (
    <div className="side-timer">
      <button type="button" className="side-timer-main" onClick={() => onOpen(timer.project_id)} title="Open the project's Time tab">
        <span className="timer-pulse" />
        <span className="side-timer-text">
          <strong className="num">{fmtClock(elapsed)}</strong>
          <span>{timer.description || timer.task_title || timer.project_name}</span>
          <span className="muted">{timer.project_name}</span>
        </span>
      </button>
      <IconButton icon="stop" title="Stop timer and log time" onClick={stop} />
    </div>
  );
}

function ProjectLink({ p, active, onClick }) {
  return (
    <div className={`side-project-row ${p.favorite ? 'is-fav' : ''}`}>
      <button type="button" className={`side-project ${active ? 'active' : ''} ${p.archived ? 'is-archived' : ''}`} onClick={onClick}>
        <ProjectAvatar project={p} size={22} />
        <span className="side-project-name">{p.name}</span>
        <span className={`status-pip status-${p.status}`} title={PROJECT_STATUS[p.status]} />
      </button>
      <FavoriteButton project={p} className="side-fav" size={14} />
    </div>
  );
}

const HIT_ICONS = { project: 'folder', file: 'file', invoice: 'receipt', task: 'checkSquare', note: 'note' };

function SearchPalette({ onClose, onPick }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState([]);
  const [sel, setSel] = useState(0);
  const inputRef = useRef(null);
  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => api('search', q).then((r) => { if (live) { setHits(r); setSel(0); } }), 120);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
    if (e.key === 'Enter' && hits[sel]) onPick(hits[sel]);
    if (e.key === 'Escape') onClose();
  };
  return (
    <div className="overlay overlay-top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette">
        <div className="palette-input">
          <Icon name="search" />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
            placeholder="Search projects, files, invoices, tasks, notes…" />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-results">
          {q.trim().length >= 2 && hits.length === 0 && <div className="palette-empty">No matches for "{q}"</div>}
          {q.trim().length < 2 && <div className="palette-empty">Type at least 2 characters</div>}
          {hits.map((h, i) => (
            <button key={`${h.type}-${h.id}`} type="button" className={`palette-hit ${i === sel ? 'sel' : ''}`}
              onMouseEnter={() => setSel(i)} onClick={() => onPick(h)}>
              <Icon name={HIT_ICONS[h.type]} />
              <span className="hit-title">{h.title}</span>
              <span className="hit-sub">{h.subtitle}</span>
              <span className="hit-type">{h.type}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function SettingsModal({ onClose }) {
  const info = useData(() => api('info'), []);
  const { toast, error } = useFeedback();
  return (
    <Modal title="Data & backup" onClose={onClose} width={560} footer={<Button onClick={onClose}>Close</Button>}>
      <p className="muted">
        Everything is stored on this computer: a SQLite database plus a storage folder holding every version of every file.
        Identical files are stored only once.
      </p>
      <div className="kv">
        <span>Database</span><code>{info.data?.dbPath}</code>
        <span>File storage</span><code>{info.data?.storageDir}</code>
      </div>
      <div className="row gap">
        <Button icon="folder" onClick={() => sys.openDataDir().catch(error)}>Open data folder</Button>
        <Button icon="database" variant="primary" onClick={() => sys.backup()
          .then((d) => d && toast(`Backup written to ${d}`, { tone: 'success' })).catch(error)}>
          Back up to folder…
        </Button>
      </div>
    </Modal>
  );
}
