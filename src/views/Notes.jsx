import { useEffect, useState } from 'react';
import { api, useData, useRev, fmtDateTime, fmtRelative } from '../api.js';
import { Icon, Button, IconButton, Empty, Loading, ErrorBox, useFeedback } from '../ui.jsx';

export default function NotesTab({ project, section, focus }) {
  const { bump } = useRev();
  const { error } = useFeedback();
  const notes = useData(() => api('listNotes', project.id, { sectionId: section }), [project.id, section]);
  const [selected, setSelected] = useState(focus || null);

  useEffect(() => { if (focus) setSelected(focus); }, [focus]);
  useEffect(() => {
    if (notes.data && !selected && notes.data.length) setSelected(notes.data[0].id);
  }, [notes.data, selected]);

  const create = () => api('createNote', project.id, { title: 'Untitled note', section_id: typeof section === 'number' ? section : null })
    .then((n) => { setSelected(n.id); bump(); }).catch(error);

  if (notes.error) return <div className="tab-body"><ErrorBox error={notes.error} onRetry={notes.reload} /></div>;
  if (!notes.data) return <Loading />;
  if (notes.data.length === 0) {
    return (
      <div className="tab-body">
        <Empty icon="note" title="No notes yet" action={<Button variant="primary" icon="plus" onClick={create}>New note</Button>}>
          Meeting notes, specs, site observations, checklists… Every saved edit keeps the previous text as a revision.
        </Empty>
      </div>
    );
  }

  return (
    <div className="tab-body notes">
      <aside className="notes-list card">
        <div className="notes-list-head">
          <span>{notes.data.length} notes</span>
          <IconButton icon="plus" title="New note" onClick={create} />
        </div>
        {notes.data.map((n) => (
          <button key={n.id} type="button" className={`note-item ${selected === n.id ? 'active' : ''}`} onClick={() => setSelected(n.id)}>
            <span className="note-item-title">{n.title}</span>
            <span className="note-item-excerpt">{n.excerpt || 'Empty'}</span>
            <span className="note-item-meta">{fmtRelative(n.updated_at)}{section === 'all' && n.section_name ? ` · ${n.section_name}` : ''}</span>
          </button>
        ))}
      </aside>
      {selected && <NoteEditor key={selected} id={selected} project={project} onDeleted={() => { setSelected(null); bump(); }} />}
    </div>
  );
}

function NoteEditor({ id, project, onDeleted }) {
  const { bump } = useRev();
  const { error, toast, confirm } = useFeedback();
  const note = useData(() => api('getNote', id), [id]);
  const [draft, setDraft] = useState(null);
  const [showRevs, setShowRevs] = useState(false);
  const [viewRev, setViewRev] = useState(null);

  useEffect(() => {
    if (note.data && draft === null) setDraft({ title: note.data.title, body: note.data.body, section_id: note.data.section_id ?? '' });
  }, [note.data, draft]);

  if (note.error) return <ErrorBox error={note.error} />;
  if (!note.data || !draft) return <Loading />;
  const n = note.data;
  const dirty = draft.title !== n.title || draft.body !== n.body || String(draft.section_id) !== String(n.section_id ?? '');

  const save = () => api('updateNote', id, { ...draft, section_id: draft.section_id === '' ? null : Number(draft.section_id) })
    .then((r) => { setDraft({ title: r.title, body: r.body, section_id: r.section_id ?? '' }); toast('Note saved', { tone: 'success' }); bump(); })
    .catch(error);
  const remove = async () => {
    if (await confirm({ title: `Delete "${n.title}"?`, message: 'The note and its revisions will be removed.', confirmLabel: 'Delete', danger: true })) {
      api('deleteNote', id).then(onDeleted).catch(error);
    }
  };
  const restoreRev = (r) => { setDraft({ ...draft, title: r.title, body: r.body }); setViewRev(null); toast('Revision loaded into the editor. Save to keep it.'); };

  return (
    <section className="note-editor card"
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (dirty) save(); } }}>
      <div className="note-toolbar">
        <select value={draft.section_id} onChange={(e) => setDraft({ ...draft, section_id: e.target.value })} aria-label="Section">
          <option value="">General</option>
          {project.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <span className="muted small">Saved {fmtRelative(n.updated_at)}</span>
        <span className="grow" />
        <Button size="sm" icon="history" onClick={() => setShowRevs((s) => !s)} disabled={!n.revisions.length}>
          {n.revisions.length} revision{n.revisions.length === 1 ? '' : 's'}
        </Button>
        <IconButton icon="trash" title="Delete note" onClick={remove} />
        <Button size="sm" variant="primary" disabled={!dirty} onClick={save}>Save</Button>
      </div>
      <div className="note-split">
        <div className="note-main">
          <input className="note-title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Title" />
          <textarea className="note-body" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            placeholder="Start writing… (Ctrl+S saves)" />
        </div>
        {showRevs && (
          <aside className="revs">
            <h4>Earlier versions</h4>
            {n.revisions.map((r) => (
              <div key={r.id} className={`rev ${viewRev?.id === r.id ? 'active' : ''}`}>
                <button type="button" className="rev-head" onClick={() => setViewRev(viewRev?.id === r.id ? null : r)}>
                  <Icon name={viewRev?.id === r.id ? 'chevronDown' : 'chevronRight'} size={13} />
                  <span>{fmtDateTime(r.created_at)}</span>
                </button>
                {viewRev?.id === r.id && (
                  <div className="rev-body">
                    <strong>{r.title}</strong>
                    <pre>{r.body || '(empty)'}</pre>
                    <Button size="sm" icon="restore" onClick={() => restoreRev(r)}>Load into editor</Button>
                  </div>
                )}
              </div>
            ))}
          </aside>
        )}
      </div>
    </section>
  );
}
