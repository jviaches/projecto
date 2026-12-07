import { useEffect, useMemo, useRef, useState } from 'react';
import {
  api, sys, pathForFile, useData, useRev, fmtBytes, fmtDateTime, fmtRelative, ext, isImage, isPdf, FILE_CATEGORIES,
} from '../api.js';
import { Icon, Button, IconButton, Badge, Empty, Drawer, Field, Menu, Loading, ErrorBox, useFeedback } from '../ui.jsx';
import { Timeline } from './History.jsx';
import PdfViewer from './PdfViewer.jsx';

const CAT_ICON = { Image: 'grid', Code: 'note', Archive: 'archive', Invoice: 'receipt', Spreadsheet: 'grid', Drawing: 'layers', Electronics: 'layers' };

export function sectionLabel(project, section) {
  if (section === 'all' || section === null) return 'General';
  return project.sections.find((s) => s.id === section)?.name || 'General';
}

function summarize(results) {
  const c = { created: 0, versioned: 0, unchanged: 0 };
  for (const r of results) c[r.status]++;
  const parts = [];
  if (c.created) parts.push(`${c.created} file${c.created > 1 ? 's' : ''} added`);
  if (c.versioned) parts.push(`${c.versioned} new version${c.versioned > 1 ? 's' : ''}`);
  if (c.unchanged) parts.push(`${c.unchanged} unchanged (same content as latest version)`);
  return parts.join(', ');
}

/** Drag & drop target that resolves dropped files to disk paths. */
function useDropPaths(onPaths) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const handlers = {
    onDragEnter: (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); depth.current++; setOver(true); } },
    onDragOver: (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); },
    onDragLeave: () => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false); },
    onDrop: (e) => {
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      const paths = [...e.dataTransfer.files].map(pathForFile).filter(Boolean);
      if (paths.length) onPaths(paths);
    },
  };
  return [over, handlers];
}

export default function FilesTab({ project, section, focus }) {
  const { bump } = useRev();
  const { toast, error, confirm } = useFeedback();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [trash, setTrash] = useState(false);
  const [openId, setOpenId] = useState(focus || null);
  const [viewer, setViewer] = useState(null); // a PDF open in the viewer: { id, version_no, name }
  const [busy, setBusy] = useState(false);
  const files = useData(() => api('listFiles', project.id, { sectionId: section, includeDeleted: trash }), [project.id, section, trash]);

  useEffect(() => { if (focus) setOpenId(focus); }, [focus]);

  const target = section === 'all' ? null : section;
  const upload = async (paths) => {
    setBusy(true);
    try {
      const r = await api('addFiles', project.id, target, paths);
      toast(summarize(r), { tone: 'success' });
      bump();
    } catch (e) { error(e); } finally { setBusy(false); }
  };
  const pick = async () => {
    const paths = await sys.pickFiles({ title: `Add files to ${sectionLabel(project, section)}` });
    if (paths.length) upload(paths);
  };
  const [over, dropHandlers] = useDropPaths(upload);

  const rows = useMemo(() => {
    let r = files.data || [];
    if (trash) r = r.filter((f) => f.deleted_at);
    if (cat) r = r.filter((f) => f.category === cat);
    if (q.trim()) {
      const s = q.toLowerCase();
      r = r.filter((f) => f.name.toLowerCase().includes(s) || (f.tags || '').toLowerCase().includes(s) || (f.description || '').toLowerCase().includes(s));
    }
    return r;
  }, [files.data, cat, q, trash]);

  const open = (f) => sys.openVersion(f.current_version_id).catch(error);
  const view = (f) => setViewer({ id: f.current_version_id, version_no: f.current_version, name: f.name });
  // a PDF opens in the built-in viewer; everything else opens its details
  const clickRow = (f) => (isPdf(f.name) && !f.deleted_at ? view(f) : setOpenId(f.id));
  const del = async (f) => {
    const ok = await confirm({ title: `Delete "${f.name}"?`, message: 'The file and its versions move to the Trash, where you can restore them.', danger: true });
    if (!ok) return;
    api('deleteFile', f.id).then(() => {
      bump();
      toast(`"${f.name}" moved to trash`, { action: { label: 'Undo', onClick: () => api('restoreFile', f.id).then(bump).catch(error) } });
    }).catch(error);
  };
  const purge = async (f) => {
    const ok = await confirm({
      title: `Delete "${f.name}" permanently?`,
      message: `All ${f.version_count} versions will be removed from disk. This cannot be undone.`,
      confirmLabel: 'Delete permanently', danger: true,
    });
    if (ok) api('purgeFile', f.id).then(bump).catch(error);
  };
  const newVersion = async (f) => {
    const [p] = await sys.pickFiles({ multiple: false, title: `New version of ${f.name}` });
    if (!p) return;
    api('addVersion', f.id, p, null).then((r) => {
      toast(r.status === 'unchanged' ? 'Same content as the latest version: nothing to add' : `Saved as v${r.versionNo}`, { tone: r.status === 'unchanged' ? 'info' : 'success' });
      bump();
    }).catch(error);
  };

  const cats = [...new Set((files.data || []).map((f) => f.category))].sort();

  return (
    <div className={`tab-body files ${over ? 'drop-over' : ''}`} {...dropHandlers}>
      <div className="toolbar">
        <div className="search-box">
          <Icon name="search" size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter files by name, tag or description" />
        </div>
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {cats.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <label className="toggle"><input type="checkbox" checked={trash} onChange={(e) => setTrash(e.target.checked)} />Trash</label>
        <span className="grow" />
        <Button variant="primary" icon="upload" onClick={pick} disabled={busy}>{busy ? 'Adding…' : 'Add files'}</Button>
      </div>

      {files.error && <ErrorBox error={files.error} onRetry={files.reload} />}
      {files.data === undefined && <Loading />}

      {files.data && rows.length === 0 && !trash && (
        <div className="dropzone" onClick={pick} role="button" tabIndex={0}>
          <Icon name="upload" size={28} strokeWidth={1.5} />
          <strong>{q || cat ? 'No files match the filter' : `Drop files here to add them to ${sectionLabel(project, section)}`}</strong>
          <span>Any file type. Dropping a file with the same name as an existing one saves it as a new version.</span>
        </div>
      )}
      {files.data && rows.length === 0 && trash && <Empty icon="trash" title="Trash is empty" />}

      {rows.length > 0 && (
        <div className="card table-card">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                {section === 'all' && <th>Section</th>}
                <th>Category</th>
                <th>Version</th>
                <th className="right">Size</th>
                <th>Updated</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => (
                <tr key={f.id} className={`clickable ${f.deleted_at ? 'is-deleted' : ''}`} onClick={() => clickRow(f)}>
                  <td>
                    <div className="file-cell">
                      <span className="file-icon"><Icon name={CAT_ICON[f.category] || 'file'} size={15} /><em>{ext(f.name).slice(0, 4)}</em></span>
                      <div className="file-name">
                        <span>{f.name}</span>
                        {f.tags && <span className="tags">{f.tags.split(',').map((t) => t.trim()).filter(Boolean).map((t) => <i key={t}>{t}</i>)}</span>}
                      </div>
                    </div>
                  </td>
                  {section === 'all' && <td className="muted">{f.section_name || 'General'}</td>}
                  <td className="muted">{f.category}</td>
                  <td><Badge tone={f.version_count > 1 ? 'blue' : 'neutral'}>v{f.current_version}</Badge>{f.version_count > 1 && <span className="muted small"> of {f.version_count}</span>}</td>
                  <td className="right num muted">{fmtBytes(f.current_size)}</td>
                  <td className="muted" title={fmtDateTime(f.updated_at)}>{fmtRelative(f.updated_at)}</td>
                  <td className="row-actions" onClick={(e) => e.stopPropagation()}>
                    {f.deleted_at ? (
                      <>
                        <Button size="sm" icon="restore" onClick={() => api('restoreFile', f.id).then(bump).catch(error)}>Restore</Button>
                        <IconButton icon="trash" title="Delete permanently" onClick={() => purge(f)} />
                      </>
                    ) : (
                      <>
                        <IconButton icon="external" title="Open latest version" onClick={() => open(f)} />
                        <Menu items={[
                          isPdf(f.name) && { label: 'View PDF and comment', icon: 'comment', onClick: () => view(f) },
                          { label: 'Upload new version…', icon: 'upload', onClick: () => newVersion(f) },
                          { label: 'Save a copy…', icon: 'download', onClick: () => sys.saveVersionAs(f.current_version_id).catch(error) },
                          { label: 'Details & versions', icon: 'history', onClick: () => setOpenId(f.id) },
                          { label: 'Move to trash', icon: 'trash', danger: true, onClick: () => del(f) },
                        ]} />
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && !trash && (
        <p className="hint"><Icon name="upload" size={13} /> Drop files anywhere here to add them to {sectionLabel(project, section)}. Same name = new version.</p>
      )}
      {over && <div className="drop-overlay"><Icon name="upload" size={30} /><span>Drop to add to {sectionLabel(project, section)}</span></div>}

      {openId && <FileDrawer id={openId} project={project} onClose={() => setOpenId(null)} />}
      {viewer && <PdfViewer version={viewer} fileName={viewer.name} onClose={() => setViewer(null)} onChanged={bump} />}
    </div>
  );
}

function FileDrawer({ id, project, onClose }) {
  const { bump } = useRev();
  const { toast, error, confirm } = useFeedback();
  const file = useData(() => api('getFile', id), [id]);
  const hist = useData(() => api('listActivity', { projectId: project.id, entityType: 'file', entityId: id, limit: 50 }), [id]);
  const [form, setForm] = useState(null);
  const [note, setNote] = useState('');
  const [previewId, setPreviewId] = useState(null);
  const [viewing, setViewing] = useState(false);
  const counts = useData(() => api('pdfCommentCounts', id), [id]);

  useEffect(() => {
    if (file.data) {
      setForm({
        name: file.data.name, category: file.data.category, tags: file.data.tags || '',
        description: file.data.description || '', section_id: file.data.section_id ?? '',
      });
    }
  }, [file.data]);

  const addVersion = async (paths) => {
    if (paths.length !== 1) return error(new Error('Drop a single file to add it as a new version'));
    try {
      const r = await api('addVersion', id, paths[0], note || null);
      toast(r.status === 'unchanged' ? 'Same content as the latest version: nothing to add' : `Saved as v${r.versionNo}`, { tone: r.status === 'unchanged' ? 'info' : 'success' });
      setNote('');
      setPreviewId(null);
      bump();
    } catch (e) { error(e); }
  };
  const [over, dropHandlers] = useDropPaths(addVersion);

  if (file.error) return <Drawer onClose={onClose}><div className="drawer-pad"><ErrorBox error={file.error} /></div></Drawer>;
  if (!file.data || !form) return <Drawer onClose={onClose}><Loading /></Drawer>;
  const f = file.data;
  const latest = f.versions[0];
  const shown = f.versions.find((v) => v.id === previewId) || latest;
  const commentsOn = (versionId) => {
    const c = (counts.data || []).find((x) => x.version_id === versionId);
    return c ? `${c.comments} comment${c.comments === 1 ? '' : 's'}${c.open && c.open !== c.comments ? ` (${c.open} open)` : ''}` : '';
  };
  const dirty = form.name !== f.name || form.category !== f.category || form.tags !== (f.tags || '')
    || form.description !== (f.description || '') || String(form.section_id) !== String(f.section_id ?? '');

  const save = () => api('updateFile', id, { ...form, section_id: form.section_id === '' ? null : Number(form.section_id) })
    .then(() => { toast('File details saved', { tone: 'success' }); bump(); }).catch(error);
  const restore = async (v) => {
    const ok = await confirm({
      title: `Restore v${v.version_no}?`,
      message: `A new version v${latest.version_no + 1} will be created with the content of v${v.version_no}. Nothing is lost: v${latest.version_no} stays in the history.`,
      confirmLabel: `Restore v${v.version_no}`,
    });
    if (ok) api('restoreVersion', v.id).then((r) => { toast(`Restored as v${r.versionNo}`, { tone: 'success' }); setPreviewId(null); bump(); }).catch(error);
  };
  const pickVersion = async () => {
    const [p] = await sys.pickFiles({ multiple: false, title: `New version of ${f.name}` });
    if (p) addVersion([p]);
  };

  return (
    <Drawer onClose={onClose} width={560}>
      <div className={`drawer-inner ${over ? 'drop-over' : ''}`} {...dropHandlers}>
        <header className="drawer-head">
          <div className="drawer-title">
            <span className="file-icon lg"><Icon name={CAT_ICON[f.category] || 'file'} size={18} /><em>{ext(f.name).slice(0, 4)}</em></span>
            <div>
              <h2>{f.name}</h2>
              <p className="muted small">v{latest.version_no} · {fmtBytes(latest.size)} · {f.section_name || 'General'}{f.deleted_at ? ' · in trash' : ''}</p>
            </div>
          </div>
          <IconButton icon="x" title="Close" onClick={onClose} />
        </header>

        <div className="drawer-actions">
          <Button variant="primary" icon="external" onClick={() => sys.openVersion(latest.id).catch(error)}>Open</Button>
          <Button icon="download" onClick={() => sys.saveVersionAs(latest.id).catch(error)}>Save a copy</Button>
        </div>
        <p className="hint tight">Edits saved in the opened copy can be kept as a new version. Projecto will ask when it notices the change.</p>

        {(isImage(shown.original_name) || isPdf(shown.original_name)) && (
          <div className="preview">
            {isImage(shown.original_name)
              ? <img src={`projecto://version/${shown.id}`} alt={`Preview of v${shown.version_no}`} />
              : (
                <div className="pdf-card">
                  <Icon name="file" size={26} strokeWidth={1.4} />
                  <div>
                    <strong>{shown.original_name}</strong>
                    <span className="muted small">v{shown.version_no} · {fmtBytes(shown.size)}{commentsOn(shown.id) ? ` · ${commentsOn(shown.id)}` : ''}</span>
                  </div>
                  <Button variant="primary" icon="comment" onClick={() => setViewing(true)}>View and comment</Button>
                </div>
              )}
            {isImage(shown.original_name) && <span className="preview-label">Showing v{shown.version_no}</span>}
          </div>
        )}

        <section className="drawer-section">
          <div className="drawer-section-head">
            <h3>Versions</h3>
            <span className="muted small">{f.versions.length} kept</span>
          </div>
          <div className="new-version">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed? (optional note for the next version)" />
            <Button icon="upload" onClick={pickVersion}>Upload new version</Button>
          </div>
          <ol className="versions">
            {f.versions.map((v) => (
              <li key={v.id} className={`version ${v.id === latest.id ? 'current' : ''} ${v.id === shown.id && previewId ? 'previewing' : ''}`}>
                <span className="version-no">v{v.version_no}</span>
                <div className="version-body">
                  <div className="version-line">
                    <span>{fmtDateTime(v.created_at)}</span>
                    <span className="muted">{fmtBytes(v.size)}</span>
                    {v.id === latest.id && <Badge tone="green">Current</Badge>}
                  </div>
                  {v.note && <div className="version-note">{v.note}</div>}
                  {v.original_name !== f.name && <div className="muted small">uploaded as {v.original_name}</div>}
                </div>
                <div className="version-actions">
                  {(isImage(v.original_name) || isPdf(v.original_name)) && v.id !== shown.id && (
                    <IconButton icon="grid" title="Preview" onClick={() => setPreviewId(v.id)} />
                  )}
                  <IconButton icon="external" title={`Open v${v.version_no}`} onClick={() => sys.openVersion(v.id).catch(error)} />
                  <IconButton icon="download" title={`Save a copy of v${v.version_no}`} onClick={() => sys.saveVersionAs(v.id).catch(error)} />
                  {v.id !== latest.id && <IconButton icon="restore" title={`Restore v${v.version_no} as the current version`} onClick={() => restore(v)} />}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="drawer-section">
          <h3>Details</h3>
          <div className="form-grid">
            <Field label="Name" span={2}><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Category">
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {[...new Set([...FILE_CATEGORIES, form.category])].map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Section">
              <select value={form.section_id} onChange={(e) => setForm({ ...form, section_id: e.target.value })}>
                <option value="">General</option>
                {project.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Tags" span={2} hint="Comma-separated"><input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="e.g. approved, rev-B, supplier" /></Field>
            <Field label="Description" span={2}><textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          </div>
          <div className="row end"><Button variant="primary" disabled={!dirty || !form.name.trim()} onClick={save}>Save details</Button></div>
        </section>

        {f.invoices.length > 0 && (
          <section className="drawer-section">
            <h3>Attached to invoices</h3>
            <ul className="plain-list">{f.invoices.map((i) => <li key={i.id}><Icon name="receipt" size={14} /> {i.kind === 'income' ? 'Invoice' : 'Expense'} {i.number ? `#${i.number}` : ''} {i.party ? `· ${i.party}` : ''}</li>)}</ul>
          </section>
        )}

        <section className="drawer-section">
          <h3>History</h3>
          {hist.data && <Timeline items={hist.data} />}
        </section>
        {over && <div className="drop-overlay"><Icon name="upload" size={30} /><span>Drop to save as v{latest.version_no + 1}</span></div>}
      </div>
      {viewing && <PdfViewer version={{ id: shown.id, version_no: shown.version_no }} fileName={f.name}
        onClose={() => setViewing(false)} onChanged={() => counts.reload()} />}
    </Drawer>
  );
}
