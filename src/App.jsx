import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, sys, DataContext, useData, useRev, onOpenedFileChanged, onUpdateStatus, PROJECT_STATUS, REPO_URL, SPONSOR_URL, COFFEE_URL, SITE_URL, LICENSE_URL, DEVELOPER_URL } from './api.js';
import { FeedbackProvider, useFeedback, Icon, IconButton, Modal, Button, ProjectAvatar, FavoriteButton, Field, ImagePicker } from './ui.jsx';
import Home from './views/Home.jsx';
import Reports from './views/Reports.jsx';
import AllTasks from './views/AllTasks.jsx';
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
          <span>Projecto <AppVersion /></span>
        </div>
        <button type="button" className="search-trigger" onClick={() => setSearching(true)}>
          <Icon name="search" size={15} /> <span>Search everything</span> <kbd>Ctrl K</kbd>
        </button>
        <nav className="side-nav">
          <button type="button" className={`side-link ${route.view === 'home' ? 'active' : ''}`} onClick={() => go({ view: 'home' })}>
            <Icon name="home" /> Overview
          </button>
          <button type="button" className={`side-link ${route.view === 'tasks' ? 'active' : ''}`} onClick={() => go({ view: 'tasks' })}>
            <Icon name="checkSquare" /> Tasks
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
        <UpdateNotice onDetails={() => setSettings(true)} />
        <div className="side-foot">
          <label className="toggle">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            Show archived
          </label>
          <span className="side-foot-icons">
            <a className="icon-btn" href={REPO_URL} target="_blank" rel="noreferrer" title="Projecto on GitHub" aria-label="Projecto on GitHub">
              <Icon name="github" />
            </a>
            <IconButton icon="settings" title="Settings, backup and updates" onClick={() => setSettings(true)} />
          </span>
        </div>
      </aside>

      <div className="content">
        <main className="main">
          {route.view === 'home' && <Home openProject={openProject} onNew={() => setCreating(true)} />}
          {route.view === 'tasks' && <AllTasks openProject={openProject} />}
          {route.view === 'reports' && <Reports openProject={openProject} />}
          {route.view === 'project' && (
            <ProjectView key={route.id} route={route} setRoute={setRoute} onDeleted={() => { setRoute({ view: 'home' }); bump(); }} />
          )}
        </main>
        <StatusBar />
      </div>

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

function AppVersion() {
  const info = useUpdateInfo();
  return info?.version ? <span className="brand-version">v{info.version}</span> : null;
}

function StatusBar() {
  const link = (href, label) => <a href={href} target="_blank" rel="noreferrer" title={href}>{label}</a>;
  return (
    <footer className="statusbar">
      {link(SITE_URL, 'Website')}
      {link(REPO_URL, 'Source code')}
      {link(LICENSE_URL, 'MIT License')}
      <span>Support: {link(COFFEE_URL, 'Buy me a coffee')} · {link(SPONSOR_URL, 'GitHub Sponsors')}</span>
      <span>Developed by {link(DEVELOPER_URL, 'projscope.com')}</span>
    </footer>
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

// ---- updates: one shared subscription for the sidebar notice and the settings dialog ----
function useUpdateInfo() {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let live = true;
    sys.appInfo().then((i) => live && setInfo(i)).catch(() => {});
    const off = onUpdateStatus((status) => setInfo((i) => (i ? { ...i, status } : i)));
    return () => { live = false; off(); };
  }, []);
  return info;
}

function updateLine(info) {
  const s = info.status || {};
  if (s.state === 'checking') return 'Checking for updates…';
  if (s.state === 'downloading') return `Downloading version ${s.version}… ${s.percent || 0}%`;
  if (s.state === 'ready') return `Version ${s.version} is ready. It installs when you restart.`;
  if (s.state === 'available') return `Version ${s.version} is available.`;
  if (s.state === 'none') return 'You have the latest version.';
  if (s.state === 'error') return `Could not check for updates: ${s.message}`;
  return '';
}

function UpdateNotice({ onDetails }) {
  const info = useUpdateInfo();
  const { error } = useFeedback();
  const s = info?.status;
  if (!s || !['ready', 'downloading', 'available'].includes(s.state)) return null;
  return (
    <div className="update-notice" role="status">
      <strong>{s.state === 'downloading' ? 'Downloading update…' : `Update ${s.version} ${s.state === 'ready' ? 'ready' : 'available'}`}</strong>
      {s.state === 'downloading' && <div className="update-bar"><span style={{ width: `${s.percent || 0}%` }} /></div>}
      <div className="update-actions">
        {s.state === 'ready' && <Button size="sm" variant="primary" icon="refresh" onClick={() => sys.installUpdate().catch(error)}>Restart to update</Button>}
        {s.state === 'available' && <a className="btn btn-primary btn-sm" href={s.url} target="_blank" rel="noreferrer"><Icon name="download" size={14} /><span>Download</span></a>}
        <button type="button" className="link small" onClick={onDetails}>Details</button>
      </div>
    </div>
  );
}

function BusinessProfile() {
  const { toast, error } = useFeedback();
  const saved = useData(() => api('getBusinessProfile'), []);
  const [p, setP] = useState(null);
  useEffect(() => { if (saved.data && !p) setP(saved.data); }, [saved.data, p]);
  if (!p) return null;
  const set = (k) => (e) => setP((x) => ({ ...x, [k]: e.target.value }));
  const logo = p.logo_hash ? { hash: p.logo_hash, ext: p.logo_ext, name: 'Logo' } : null;
  const save = () => api('setBusinessProfile', p)
    .then((r) => { setP(r); toast('Business details saved', { tone: 'success' }); })
    .catch(error);
  return (
    <div className="form-grid profile-form">
      <Field label="Logo (optional)">
        <ImagePicker value={logo} size={64} title="Logo" onChange={(img) => setP((x) => ({ ...x, logo_hash: img?.hash || '', logo_ext: img?.ext || '' }))} />
      </Field>
      <Field label="Business name"><input value={p.name} onChange={set('name')} placeholder="Your name or company" /></Field>
      <Field label="Address" span={2}><textarea rows={3} value={p.address} onChange={set('address')} /></Field>
      <Field label="Email"><input value={p.email} onChange={set('email')} /></Field>
      <Field label="Phone"><input value={p.phone} onChange={set('phone')} /></Field>
      <Field label="Tax number label"><input value={p.tax_label} onChange={set('tax_label')} placeholder="GST/HST no." /></Field>
      <Field label="Tax number"><input value={p.tax_number} onChange={set('tax_number')} /></Field>
      <Field label="Payment instructions" span={2} hint="E.g. e-transfer address, bank details, late fees"><textarea rows={3} value={p.payment_terms} onChange={set('payment_terms')} /></Field>
      <Field label="Footer line" span={2}><input value={p.footer} onChange={set('footer')} placeholder="Thank you for your business" /></Field>
      <div className="span-2"><Button variant="primary" onClick={save}>Save business details</Button></div>
    </div>
  );
}

function SettingsModal({ onClose }) {
  const data = useData(() => api('info'), []);
  const info = useUpdateInfo();
  const { toast, error } = useFeedback();
  const checking = info?.status?.state === 'checking';
  const [autoCheck, setAuto] = useState(null);
  useEffect(() => { if (info && autoCheck === null) setAuto(info.autoCheck); }, [info, autoCheck]);
  const toggleAutoCheck = (on) => { setAuto(on); sys.setAutoCheck(on).catch(error); };
  return (
    <Modal title="Settings" onClose={onClose} width={580} footer={<Button onClick={onClose}>Close</Button>}>
      <h3 className="settings-head">Your business details</h3>
      <p className="muted">Printed at the top of invoices you save as PDF. Everything here stays on this computer.</p>
      <BusinessProfile />

      <h3 className="settings-head">Data &amp; backup</h3>
      <p className="muted">
        Everything is stored on this computer: a SQLite database plus a storage folder holding every version of every file.
        Identical files are stored only once.
      </p>
      <div className="kv">
        <span>Database</span><code>{data.data?.dbPath}</code>
        <span>File storage</span><code>{data.data?.storageDir}</code>
      </div>
      <div className="row gap">
        <Button icon="folder" onClick={() => sys.openDataDir().catch(error)}>Open data folder</Button>
        <Button icon="database" variant="primary" onClick={() => sys.backup()
          .then((d) => d && toast(`Backup written to ${d}`, { tone: 'success' })).catch(error)}>
          Back up to folder…
        </Button>
      </div>

      <h3 className="settings-head">About Projecto</h3>
      <div className="kv">
        <span>Version</span><code>{info?.version || '…'}</code>
        <span>Source code</span>
        <a className="link" href={REPO_URL} target="_blank" rel="noreferrer">{REPO_URL.replace('https://', '')}</a>
        <span>License</span><span>MIT</span>
        <span>Support</span>
        <span className="support-links">
          <a className="link" href={COFFEE_URL} target="_blank" rel="noreferrer">Buy me a coffee</a>
          {' · '}
          <a className="link" href={SPONSOR_URL} target="_blank" rel="noreferrer">GitHub Sponsors</a>
        </span>
      </div>
      <p className="muted small">Projecto is free and has no ads or tracking. If it saves you time, a coffee helps keep it going. Entirely optional.</p>
      {info?.updateMode === 'store' && (
        <p className="muted small">Updates for this copy come from Flathub through your software center, so Projecto does not check for them itself and sends nothing over the network.</p>
      )}
      {info && info.updateMode !== 'store' && (
        <>
          <div className="row gap update-row">
            <Button icon="refresh" disabled={checking} onClick={() => sys.checkUpdate().catch(error)}>{checking ? 'Checking…' : 'Check for updates'}</Button>
            {info.status?.state === 'ready' && <Button variant="primary" onClick={() => sys.installUpdate().catch(error)}>Restart to update</Button>}
            {info.status?.state === 'available' && <a className="btn btn-primary" href={info.status.url} target="_blank" rel="noreferrer"><Icon name="download" size={16} /><span>Download {info.status.version}</span></a>}
            <span className={info.status?.state === 'error' ? 'text-red' : 'muted'}>{updateLine(info)}</span>
          </div>
          <label className="toggle">
            <input type="checkbox" checked={!!autoCheck} onChange={(e) => toggleAutoCheck(e.target.checked)} />
            Check for updates when Projecto starts
          </label>
          <p className="muted small">
            {info.updateMode === 'auto'
              ? 'Updates download in the background and install when you restart. Your data is never touched.'
              : info.packaged
                ? 'This copy cannot replace itself, so Projecto tells you when a newer release exists and links to the download.'
                : 'Running from source: update with git pull and npm install. Projecto only tells you when a newer release exists.'}
            {' '}The only thing sent is a request to github.com asking for the latest release.
          </p>
        </>
      )}
    </Modal>
  );
}
