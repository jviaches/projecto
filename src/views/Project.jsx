import { useState } from 'react';
import {
  api, sys, useData, useRev, fmtDate, fmtMoney, fmtBytes, fmtMinutes, fmtHours, todayISO,
  PROJECT_STATUS, PROJECT_KINDS, PROJECT_COLORS, DEFAULT_CURRENCY,
} from '../api.js';
import { Icon, Button, IconButton, Badge, Field, Modal, Menu, Tabs, Loading, ErrorBox, ProjectAvatar, ImagePicker, UseBadge, FavoriteButton, initial, useFeedback } from '../ui.jsx';
import FilesTab from './Files.jsx';
import InvoicesTab from './Invoices.jsx';
import TasksTab from './Tasks.jsx';
import NotesTab from './Notes.jsx';
import HistoryTab, { Timeline } from './History.jsx';
import TimeTab from './Time.jsx';
import { statusTone } from './Home.jsx';

const SUGGESTED_SECTIONS = {
  Software: 'Backend, Frontend, Design, Docs',
  Hardware: 'Mechanical, Electronics, Firmware, Purchasing',
  Installation: 'Equipment, Permits, Site work, Handover',
  Construction: 'Design, Permits, Materials, Subcontractors',
  Electrical: 'Design, Materials, Installation, Inspection',
  Research: 'Literature, Experiments, Data, Reports',
  Design: 'Concepts, Revisions, Final',
  Event: 'Venue, Vendors, Marketing, Logistics',
};

export default function ProjectView({ route, setRoute, onDeleted }) {
  const { bump } = useRev();
  const { error, confirm, toast } = useFeedback();
  const project = useData(() => api('getProject', route.id), [route.id]);
  const [editing, setEditing] = useState(false);
  const [sectionModal, setSectionModal] = useState(null); // {} for new, section for edit
  const [deletingSection, setDeletingSection] = useState(null);

  if (project.error) return <div className="page"><ErrorBox error={project.error} onRetry={project.reload} /></div>;
  if (!project.data) return <Loading />;
  const p = project.data;
  const tab = route.tab || 'overview';
  // null means General (items not in any section); only a missing value means All
  const section = route.section === undefined ? 'all' : route.section;
  const setTab = (t) => setRoute({ ...route, tab: t, focus: null });
  const setSection = (s) => setRoute({ ...route, section: s, focus: null });
  const update = (patch) => api('updateProject', p.id, patch).then(bump).catch(error);

  const remove = async () => {
    const ok = await confirm({
      title: `Delete "${p.name}"?`,
      message: `This permanently deletes the project with all ${p.stats.files} files (${p.stats.versions} versions), invoices, tasks, notes and its history. Archiving keeps everything instead. This cannot be undone.`,
      confirmLabel: 'Delete permanently', danger: true,
    });
    if (!ok) return;
    api('deleteProject', p.id).then(() => { toast('Project deleted'); onDeleted(); }).catch(error);
  };

  const activeSection = typeof section === 'number' ? p.sections.find((s) => s.id === section) : null;
  const overdue = p.due_date && p.due_date < todayISO() && !['completed', 'cancelled'].includes(p.status);

  return (
    <div className="page project">
      <header className="proj-head">
        <ProjectAvatar project={p} size={52} className="proj-head-avatar" />
        <div className="proj-head-main">
          <div className="proj-title-row">
            <h1>{p.name}</h1>
            <FavoriteButton project={p} size={18} />
            <UseBadge business={p.business} />
            {p.archived ? <Badge tone="amber">Archived</Badge> : null}
          </div>
          <div className="proj-meta">
            <span className="meta-item"><Icon name="layers" size={14} />{p.kind}</span>
            {p.client && <span className="meta-item"><Icon name="folder" size={14} />{p.client}</span>}
            {p.website && (
              <button type="button" className="meta-item meta-link" title={p.website} onClick={() => sys.openWebsite(p.website).catch(error)}>
                <Icon name="external" size={14} />{siteLabel(p.website)}
              </button>
            )}
            {p.folder && (
              <button type="button" className="meta-item meta-link" title={`Open ${p.folder}`} onClick={() => sys.openFolder(p.folder).catch(error)}>
                <Icon name="folder" size={14} />{folderLabel(p.folder)}
              </button>
            )}
            {(p.start_date || p.due_date) && (
              <span className={`meta-item ${overdue ? 'text-red' : ''}`}>
                <Icon name="clock" size={14} />{fmtDate(p.start_date)} → {fmtDate(p.due_date)}
              </span>
            )}
          </div>
        </div>
        <div className="proj-actions">
          <label className={`status-select tone-${statusTone(p.status)}`}>
            <i className="badge-dot" />
            <select value={p.status} onChange={(e) => update({ status: e.target.value })} aria-label="Project status">
              {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <Button icon="edit" onClick={() => setEditing(true)}>Edit</Button>
          <Menu items={[
            p.favorite
              ? { label: 'Remove from favorites', icon: 'star', onClick: () => api('setFavorite', p.id, false).then(bump).catch(error) }
              : { label: 'Add to favorites', icon: 'star', onClick: () => api('setFavorite', p.id, true).then(bump).catch(error) },
            p.business
              ? { label: 'Mark as personal / hobby', icon: 'user', onClick: () => update({ business: false }) }
              : { label: 'Mark as business', icon: 'briefcase', onClick: () => update({ business: true }) },
            p.archived
              ? { label: 'Restore from archive', icon: 'restore', onClick: () => update({ archived: false }) }
              : { label: 'Archive project', icon: 'archive', onClick: () => update({ archived: true }) },
            { label: 'Delete project…', icon: 'trash', danger: true, onClick: remove },
          ]} />
        </div>
      </header>

      <div className="section-bar">
        <span className="section-bar-label">Sections</span>
        <Chip active={section === 'all'} onClick={() => setSection('all')}>All</Chip>
        <Chip active={section === null} onClick={() => setSection(null)}>General</Chip>
        {p.sections.map((s) => (
          <Chip key={s.id} active={section === s.id} onClick={() => setSection(s.id)} color={s.color}>
            {s.name}
          </Chip>
        ))}
        <button type="button" className="chip chip-add" onClick={() => setSectionModal({})}><Icon name="plus" size={13} /> Section</button>
        {activeSection && (
          <Menu title={`Section "${activeSection.name}"`} align="left" items={[
            { label: 'Edit section…', icon: 'edit', onClick: () => setSectionModal(activeSection) },
            { label: 'Delete section…', icon: 'trash', danger: true, onClick: () => setDeletingSection(activeSection) },
          ]} />
        )}
        {section === null && <span className="muted small section-note">General holds everything not in a section and can't be deleted.</span>}
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'overview', label: 'Overview', icon: 'grid' },
        { id: 'files', label: 'Files', icon: 'file', count: p.stats.files },
        { id: 'invoices', label: 'Invoices', icon: 'receipt', count: p.stats.invoices },
        { id: 'tasks', label: 'Tasks', icon: 'checkSquare', count: p.stats.tasks - p.stats.tasks_done },
        { id: 'notes', label: 'Notes', icon: 'note', count: p.stats.notes },
        { id: 'time', label: 'Time', icon: 'timer', count: p.stats.time_minutes ? `${fmtHours(p.stats.time_minutes)}h` : null },
        { id: 'history', label: 'History', icon: 'history' },
      ]} />

      {tab === 'overview' && <OverviewTab p={p} goSection={(s) => setRoute({ ...route, section: s, tab: 'files' })} goTab={setTab} />}
      {tab === 'files' && <FilesTab project={p} section={section} focus={route.focus?.type === 'file' ? route.focus.id : null} />}
      {tab === 'invoices' && <InvoicesTab project={p} section={section} focus={route.focus?.type === 'invoice' ? route.focus.id : null} />}
      {tab === 'tasks' && <TasksTab project={p} section={section} />}
      {tab === 'notes' && <NotesTab project={p} section={section} focus={route.focus?.type === 'note' ? route.focus.id : null} />}
      {tab === 'time' && <TimeTab project={p} section={section} />}
      {tab === 'history' && <HistoryTab project={p} />}

      {editing && <ProjectModal project={p} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); bump(); }} />}
      {sectionModal && (
        <SectionModal project={p} section={sectionModal.id ? sectionModal : null} onClose={() => setSectionModal(null)}
          onSaved={(s) => { setSectionModal(null); bump(); if (s?.id) setSection(s.id); }}
          onDelete={(s) => { setSectionModal(null); setDeletingSection(s); }} />
      )}
      {deletingSection && (
        <DeleteSectionDialog section={deletingSection} onClose={() => setDeletingSection(null)}
          onDeleted={() => { setDeletingSection(null); setSection('all'); bump(); }} />
      )}
    </div>
  );
}

const siteLabel = (url) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
const folderLabel = (dir) => dir.split(/[\/]/).filter(Boolean).pop() || dir;

function Chip({ active, onClick, children, color }) {
  return (
    <button type="button" className={`chip ${active ? 'active' : ''}`} onClick={onClick}>
      {color && <span className="chip-dot" style={{ background: color }} />}{children}
    </button>
  );
}

function OverviewTab({ p, goSection, goTab }) {
  const recent = useData(() => api('listActivity', { projectId: p.id, limit: 12 }), [p.id]);
  const s = p.stats;
  const pct = s.tasks ? Math.round((s.tasks_done / s.tasks) * 100) : 0;
  const main = s.money.find((m) => m.currency === p.currency);
  const spent = main ? main.expense : 0;
  const budgetPct = p.budget ? Math.min(100, Math.round((spent / p.budget) * 100)) : 0;

  return (
    <div className="tab-body overview">
      <div className="ov-grid">
        <section className="card pad">
          <h3 className="card-title">About</h3>
          {p.description ? <p className="prewrap">{p.description}</p> : <p className="muted">No description yet. Use Edit to add one.</p>}
          <div className="facts">
            <Fact label="Type" value={p.kind} />
            <Fact label="Client" value={p.client || '—'} />
            <Fact label="Start" value={fmtDate(p.start_date)} />
            <Fact label="Due" value={fmtDate(p.due_date)} />
            <Fact label="Files" value={`${s.files} · ${s.versions} versions · ${fmtBytes(s.bytes)}`} />
            <Fact label="Created" value={fmtDate(p.created_at)} />
          </div>
        </section>

        <section className="card pad">
          <h3 className="card-title">Progress</h3>
          <div className="progress-row">
            <span>Tasks</span>
            <span className="num">{s.tasks_done} / {s.tasks} done</span>
          </div>
          <div className="bar"><span style={{ width: `${pct}%` }} /></div>
          {s.tasks_overdue > 0 && <p className="text-red small">{s.tasks_overdue} overdue task{s.tasks_overdue > 1 ? 's' : ''}</p>}
          <div className="progress-row mt">
            <span>Time logged</span>
            <span className="num">{s.time_minutes ? fmtMinutes(s.time_minutes) : '—'}</span>
          </div>
          {s.time_minutes > 0 && (
            <p className="muted small">
              {fmtMinutes(s.time_billable)} billable{p.hourly_rate ? ` · worth ${fmtMoney((s.time_billable / 60) * p.hourly_rate, p.currency)}` : ''}
              {' · '}<button type="button" className="link" onClick={() => goTab('time')}>Details</button>
            </p>
          )}
          {p.budget ? (
            <>
              <div className="progress-row mt">
                <span>Budget</span>
                <span className="num">{fmtMoney(spent, p.currency)} of {fmtMoney(p.budget, p.currency)}</span>
              </div>
              <div className={`bar ${spent > p.budget ? 'bar-over' : ''}`}><span style={{ width: `${budgetPct}%` }} /></div>
              {spent > p.budget && <p className="text-red small">Over budget by {fmtMoney(spent - p.budget, p.currency)}</p>}
            </>
          ) : <p className="muted small mt">Set a budget in Edit to track spending against it.</p>}
        </section>

        <section className="card pad">
          <h3 className="card-title">Money</h3>
          {s.money.length === 0 ? (
            <p className="muted">No invoices yet. <button type="button" className="link" onClick={() => goTab('invoices')}>Add one</button></p>
          ) : s.money.map((m) => (
            <div key={m.currency} className="money">
              <div className="money-row"><span>Income</span><span className="num text-green">{fmtMoney(m.income, m.currency)}</span></div>
              <div className="money-row sub"><span>received {fmtMoney(m.incomePaid, m.currency)}</span><span>outstanding {fmtMoney(m.incomeOutstanding, m.currency)}</span></div>
              <div className="money-row"><span>Expenses</span><span className="num">{fmtMoney(m.expense, m.currency)}</span></div>
              <div className="money-row sub"><span>paid {fmtMoney(m.expensePaid, m.currency)}</span><span>to pay {fmtMoney(m.expenseOutstanding, m.currency)}</span></div>
              <div className="money-row total"><span>Net</span><span className={`num ${m.income - m.expense < 0 ? 'text-red' : ''}`}>{fmtMoney(m.income - m.expense, m.currency)}</span></div>
              {m.overdue > 0 && <div className="money-row"><span className="text-red">Overdue</span><span className="num text-red">{fmtMoney(m.overdue, m.currency)}</span></div>}
            </div>
          ))}
        </section>
      </div>

      <div className="ov-grid two">
        <section className="card pad">
          <h3 className="card-title">Sections</h3>
          {p.sections.length === 0 ? (
            <p className="muted">
              Split the project into parts such as Hardware, Software or Installation. Each section keeps its own files, invoices, tasks and notes.
            </p>
          ) : (
            <div className="section-tiles">
              {p.sections.map((sec) => (
                <button key={sec.id} type="button" className="section-tile" onClick={() => goSection(sec.id)}>
                  <span className="chip-dot" style={{ background: sec.color || 'var(--line-strong)' }} />
                  <span className="grow">{sec.name}</span>
                  <span className="muted small">{sec.file_count} file{sec.file_count === 1 ? '' : 's'}</span>
                  <Icon name="chevronRight" size={14} />
                </button>
              ))}
            </div>
          )}
        </section>
        <section className="card pad">
          <div className="card-title-row">
            <h3 className="card-title">Latest changes</h3>
            <button type="button" className="link" onClick={() => goTab('history')}>Full history</button>
          </div>
          {recent.data && <Timeline items={recent.data} />}
        </section>
      </div>
    </div>
  );
}

function Fact({ label, value }) {
  return <div className="fact"><span>{label}</span><strong>{value}</strong></div>;
}

export function ProjectModal({ project, onClose, onSaved }) {
  const { error } = useFeedback();
  const isNew = !project;
  const [f, setF] = useState(() => ({
    name: project?.name || '',
    kind: project?.kind || 'Software',
    status: project?.status || 'planning',
    client: project?.client || '',
    description: project?.description || '',
    start_date: project?.start_date || '',
    due_date: project?.due_date || '',
    budget: project?.budget ?? '',
    hourly_rate: project?.hourly_rate ?? '',
    business: project ? !!project.business : true,
    website: project?.website || '',
    folder: project?.folder || '',
    currency: project?.currency || DEFAULT_CURRENCY,
    color: project?.color || PROJECT_COLORS[0],
    sections: SUGGESTED_SECTIONS.Software,
    image: project?.image_hash ? { hash: project.image_hash, ext: project.image_ext } : null,
  }));
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const setKind = (e) => {
    const kind = e.target.value;
    setF((x) => {
      const wasSuggested = !x.sections || Object.values(SUGGESTED_SECTIONS).includes(x.sections);
      return { ...x, kind, sections: isNew && wasSuggested ? (SUGGESTED_SECTIONS[kind] || '') : x.sections };
    });
  };

  const save = async (e) => {
    e?.preventDefault();
    setSaving(true);
    try {
      const { sections, image, ...data } = f;
      data.image_hash = image?.hash ?? null;
      data.image_ext = image?.ext ?? null;
      const r = isNew
        ? await api('createProject', { ...data, sections: sections.split(/[,\n]/) })
        : await api('updateProject', project.id, data);
      onSaved(r);
    } catch (err) {
      error(err);
      setSaving(false);
    }
  };

  return (
    <Modal title={isNew ? 'New project' : 'Edit project'} onClose={onClose} width={640}
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={saving || !f.name.trim()}>{isNew ? 'Create project' : 'Save changes'}</Button>
      </>}>
      <form className="form-grid" onSubmit={save}>
        <div className="span-2 name-row">
          <div className="field">
            <span className="field-label">Image</span>
            <ImagePicker value={f.image} onChange={(image) => setF((x) => ({ ...x, image }))} size={64} title="Project image"
              placeholder={<span className="avatar-letter big" style={{ background: f.color }}>{initial(f.name)}</span>} />
          </div>
          <Field label="Name">
            <input autoFocus value={f.name} onChange={set('name')} placeholder="e.g. Warehouse solar installation" />
            <span className="field-hint">Optional image: click the square or drop a picture on it. Without one, the first letter of the name is shown.</span>
          </Field>
        </div>
        <Field label="Type" hint="Pick one or type your own">
          <input list="project-kinds" value={f.kind} onChange={setKind} />
          <datalist id="project-kinds">{PROJECT_KINDS.map((k) => <option key={k} value={k} />)}</datalist>
        </Field>
        <Field label="Status">
          <select value={f.status} onChange={set('status')}>
            {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Use" span={2}>
          <div className="use-choice" role="radiogroup" aria-label="Project use">
            <button type="button" role="radio" aria-checked={f.business} className={`use-option ${f.business ? 'sel' : ''}`}
              onClick={() => setF((x) => ({ ...x, business: true }))}>
              <Icon name="briefcase" size={18} />
              <span><strong>Business</strong><small>Expenses and income go into tax reports (CRA)</small></span>
            </button>
            <button type="button" role="radio" aria-checked={!f.business} className={`use-option ${!f.business ? 'sel' : ''}`}
              onClick={() => setF((x) => ({ ...x, business: false }))}>
              <Icon name="user" size={18} />
              <span><strong>Personal / hobby</strong><small>Tracked, but kept out of business reports</small></span>
            </button>
          </div>
        </Field>
        <Field label="Client / owner"><input value={f.client} onChange={set('client')} placeholder="Optional" /></Field>
        <Field label="Color">
          <div className="swatches">
            {PROJECT_COLORS.map((c) => (
              <button key={c} type="button" className={`swatch ${f.color === c ? 'sel' : ''}`} style={{ background: c }}
                onClick={() => setF((x) => ({ ...x, color: c }))} aria-label={`Color ${c}`} />
            ))}
          </div>
        </Field>
        <Field label="Website" hint="Opens in your browser"><input value={f.website} onChange={set('website')} placeholder="https://example.com" /></Field>
        <Field label="Local folder" hint="Where the project's files live on this computer">
          <div className="folder-pick">
            <input value={f.folder} onChange={set('folder')} placeholder="Optional" />
            <Button onClick={async () => { const d = await sys.pickFolder(f.folder).catch(error); if (d) setF((x) => ({ ...x, folder: d })); }}>Browse…</Button>
          </div>
        </Field>
        <Field label="Start date"><input type="date" value={f.start_date} onChange={set('start_date')} /></Field>
        <Field label="Due date"><input type="date" value={f.due_date} onChange={set('due_date')} /></Field>
        <Field label="Budget"><input type="number" min="0" step="0.01" value={f.budget} onChange={set('budget')} placeholder="Optional" /></Field>
        <Field label="Currency"><input value={f.currency} onChange={set('currency')} maxLength={3} placeholder={DEFAULT_CURRENCY} /></Field>
        <Field label="Hourly rate" hint="Used to value billable hours"><input type="number" min="0" step="0.01" value={f.hourly_rate} onChange={set('hourly_rate')} placeholder="Optional" /></Field>
        {isNew && (
          <Field label="Sections" span={2} hint="Comma-separated. You can add, rename or remove sections later.">
            <input value={f.sections} onChange={set('sections')} placeholder="e.g. Hardware, Software, Installation" />
          </Field>
        )}
        <Field label="Description" span={2}>
          <textarea rows={4} value={f.description} onChange={set('description')} placeholder="Goals, scope, location, contacts…" />
        </Field>
      </form>
    </Modal>
  );
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Asks whether the section's files should be deleted too.
 * Yes: files go to the Trash (restorable). No: files move to General.
 * Invoices, tasks, notes and time entries move to General either way.
 */
function DeleteSectionDialog({ section, onClose, onDeleted }) {
  const { error, toast } = useFeedback();
  const usage = useData(() => api('sectionUsage', section.id), [section.id]);
  const [busy, setBusy] = useState(false);
  const run = (deleteFiles) => {
    setBusy(true);
    api('deleteSection', section.id, { deleteFiles }).then((r) => {
      toast(`Section "${section.name}" deleted${r.files ? (deleteFiles ? `, ${plural(r.files, 'file')} moved to Trash` : `, ${plural(r.files, 'file')} moved to General`) : ''}`, { tone: 'success' });
      onDeleted();
    }).catch((e) => { setBusy(false); error(e); });
  };
  const u = usage.data;
  const others = u ? [
    u.invoices && plural(u.invoices, 'invoice'), u.tasks && plural(u.tasks, 'task'), u.notes && plural(u.notes, 'note'),
    u.time_entries && plural(u.time_entries, 'time entry', 'time entries'),
  ].filter(Boolean) : [];

  return (
    <Modal title={`Delete section "${section.name}"?`} onClose={onClose} width={520}
      footer={!u ? null : u.files > 0 ? (
        <>
          <Button onClick={onClose} className="mr-auto">Cancel</Button>
          <Button onClick={() => run(false)} disabled={busy} autoFocus>No, move files to General</Button>
          <Button variant="danger" icon="trash" onClick={() => run(true)} disabled={busy}>Yes, delete files</Button>
        </>
      ) : (
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" icon="trash" onClick={() => run(false)} disabled={busy} autoFocus>Delete section</Button>
        </>
      )}>
      {usage.error && <ErrorBox error={usage.error} />}
      {!u && !usage.error && <Loading />}
      {u && (
        <div className="delete-section">
          {u.files > 0 ? (
            <>
              <p className="delete-question">This section has <strong>{plural(u.files, 'file')}</strong>. Delete all files within this section?</p>
              <ul className="choice-list">
                <li><strong>Yes:</strong> the {plural(u.files, 'file')} {u.files === 1 ? 'is' : 'are'} deleted (moved to the Trash, where you can still restore {u.files === 1 ? 'it' : 'them'}).</li>
                <li><strong>No:</strong> the {plural(u.files, 'file')} {u.files === 1 ? 'moves' : 'move'} to General.</li>
              </ul>
            </>
          ) : <p className="delete-question">This section has no files.</p>}
          {others.length > 0 && <p className="muted">Its {others.join(', ')} will move to General.</p>}
          <p className="muted small">The deletion is recorded in the project's History.</p>
        </div>
      )}
    </Modal>
  );
}

function SectionModal({ project, section, onClose, onSaved, onDelete }) {
  const { error } = useFeedback();
  const [f, setF] = useState({ name: section?.name || '', description: section?.description || '', color: section?.color || '' });
  const save = (e) => {
    e?.preventDefault();
    (section ? api('updateSection', section.id, f) : api('createSection', project.id, f)).then(onSaved).catch(error);
  };
  return (
    <Modal title={section ? 'Edit section' : 'New section'} onClose={onClose} width={460}
      footer={<>
        {section && <Button variant="ghost-danger" icon="trash" onClick={() => onDelete(section)} className="mr-auto">Delete section…</Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={!f.name.trim()}>{section ? 'Save' : 'Add section'}</Button>
      </>}>
      <form className="form-grid one" onSubmit={save}>
        <Field label="Name"><input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Firmware" /></Field>
        <Field label="Color">
          <div className="swatches">
            {['', ...PROJECT_COLORS].map((c) => (
              <button key={c || 'none'} type="button" className={`swatch ${f.color === c ? 'sel' : ''} ${c ? '' : 'swatch-none'}`}
                style={{ background: c || undefined }} onClick={() => setF({ ...f, color: c })} aria-label={c ? `Color ${c}` : 'No color'} />
            ))}
          </div>
        </Field>
        <Field label="Description"><textarea rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </form>
    </Modal>
  );
}
