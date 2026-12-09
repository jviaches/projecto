import { useEffect, useMemo, useRef, useState } from 'react';
import { api, sys, pathForFile, useData, useRev, fmtDate, fmtMoney, todayISO } from '../api.js';
import {
  Icon, Button, IconButton, Badge, Empty, Field, Modal, Menu, Loading, ErrorBox, ImagePicker, useFeedback, useSort, SortTh,
} from '../ui.jsx';
import { sectionLabel } from './Files.jsx';

export const STATUS_LABEL = { draft: 'Draft', open: 'Open', paid: 'Paid', cancelled: 'Cancelled' };

// Common Canadian sales tax rates, offered as shortcuts next to the tax field
const TAX_PRESETS = [
  { label: 'GST 5%', rate: 5 },
  { label: 'HST 13%', rate: 13 },
  { label: 'HST 15%', rate: 15 },
  { label: 'GST+QST 14.975%', rate: 14.975 },
];

const round2 = (n) => Math.round(n * 100) / 100;
const num = (v, fallback = 0) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? fallback : Number(v));
const lineTotal = (it) => round2(num(it.quantity, 1) * num(it.unit_price));

// Overdue first, then what is still open, then the rest
const STATUS_RANK = { open: 1, draft: 2, paid: 3, cancelled: 4 };

// What each sortable column of the invoice tables sorts by
export const SORT_BY = {
  number: (i) => i.number,
  party: (i) => i.party,
  items: (i) => i.first_item,
  section: (i) => i.section_name || 'General',
  issued: (i) => `${i.issue_date || ''} ${i.due_date || ''}`.trim(),
  status: (i) => (i.overdue ? 0 : STATUS_RANK[i.status] ?? 9),
  total: (i) => i.amount + i.tax,
};

export function statusBadge(inv) {
  if (inv.overdue) return <Badge tone="red" dot>Overdue</Badge>;
  const tone = { draft: 'neutral', open: 'amber', paid: 'green', cancelled: 'neutral' }[inv.status];
  return <Badge tone={tone} dot>{STATUS_LABEL[inv.status]}</Badge>;
}

export default function InvoicesTab({ project, section, focus }) {
  const { bump } = useRev();
  const { error, confirm, toast } = useFeedback();
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState(null); // { kind } for new, { id } to edit
  const invoices = useData(() => api('listInvoices', project.id, { sectionId: section }), [project.id, section]);

  useEffect(() => { if (focus) setEditing({ id: focus }); }, [focus]);

  const rows = useMemo(() => (invoices.data || []).filter((i) =>
    (!kind || i.kind === kind) && (!status || (status === 'overdue' ? i.overdue : i.status === status))), [invoices.data, kind, status]);

  const { rows: sortedRows, sort, toggle } = useSort(rows, SORT_BY);

  // Totals for what is shown (ignores drafts and cancelled), per currency
  const totals = useMemo(() => {
    const t = {};
    for (const i of invoices.data || []) {
      if (!['open', 'paid'].includes(i.status)) continue;
      const c = (t[i.currency] ??= { income: 0, expense: 0, toReceive: 0, toPay: 0, overdue: 0 });
      const amt = i.amount + i.tax;
      c[i.kind] += amt;
      if (i.status === 'open') c[i.kind === 'income' ? 'toReceive' : 'toPay'] += amt;
      if (i.overdue) c.overdue += amt;
    }
    return Object.entries(t);
  }, [invoices.data]);

  const markPaid = (inv) => api('updateInvoice', inv.id, { status: 'paid' }).then(() => { toast('Marked as paid', { tone: 'success' }); bump(); }).catch(error);
  const remove = async (inv) => {
    const ok = await confirm({ title: 'Delete this invoice?', message: 'The invoice and its line items are removed. An attached file stays in Files. The deletion is recorded in History.', confirmLabel: 'Delete', danger: true });
    if (ok) api('deleteInvoice', inv.id).then(bump).catch(error);
  };

  return (
    <div className="tab-body">
      {totals.length > 0 && (
        <div className="money-strip">
          {totals.map(([cur, c]) => (
            <div key={cur} className="money-strip-group">
              <div className="ms"><span>Income</span><strong className="text-green">{fmtMoney(c.income, cur)}</strong></div>
              <div className="ms"><span>Expenses</span><strong>{fmtMoney(c.expense, cur)}</strong></div>
              <div className="ms"><span>Net</span><strong className={c.income - c.expense < 0 ? 'text-red' : ''}>{fmtMoney(c.income - c.expense, cur)}</strong></div>
              <div className="ms"><span>To receive</span><strong>{fmtMoney(c.toReceive, cur)}</strong></div>
              <div className="ms"><span>To pay</span><strong>{fmtMoney(c.toPay, cur)}</strong></div>
              {c.overdue > 0 && <div className="ms"><span>Overdue</span><strong className="text-red">{fmtMoney(c.overdue, cur)}</strong></div>}
            </div>
          ))}
        </div>
      )}

      <div className="toolbar">
        <div className="seg">
          {[['', 'All'], ['income', 'Income'], ['expense', 'Expenses']].map(([k, l]) => (
            <button key={k} type="button" className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>{l}</button>
          ))}
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          <option value="open">Open</option>
          <option value="overdue">Overdue</option>
          <option value="paid">Paid</option>
          <option value="draft">Draft</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <span className="grow" />
        <Button icon="plus" onClick={() => setEditing({ kind: 'expense' })}>Expense</Button>
        <Button variant="primary" icon="plus" onClick={() => setEditing({ kind: 'income' })}>Invoice to client</Button>
      </div>

      {invoices.error && <ErrorBox error={invoices.error} onRetry={invoices.reload} />}
      {invoices.data === undefined && <Loading />}
      {invoices.data && rows.length === 0 && (
        <Empty icon="receipt" title={invoices.data.length ? 'No invoices match the filter' : 'No invoices yet'}>
          Record invoices you send (income) and bills you receive (expenses), line by line. Attach the PDF and track what is paid.
        </Empty>
      )}

      {rows.length > 0 && (
        <div className="card table-card">
          <table className="table">
            <thead>
              <tr>
                <SortTh id="number" sort={sort} onSort={toggle}>Invoice</SortTh>
                <SortTh id="party" sort={sort} onSort={toggle}>Party</SortTh>
                <SortTh id="items" sort={sort} onSort={toggle}>Items</SortTh>
                {section === 'all' && <SortTh id="section" sort={sort} onSort={toggle}>Section</SortTh>}
                <SortTh id="issued" sort={sort} onSort={toggle}>Issued / due</SortTh>
                <SortTh id="status" sort={sort} onSort={toggle}>Status</SortTh>
                <SortTh id="total" sort={sort} onSort={toggle} right>Total</SortTh>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((i) => (
                <tr key={i.id} className={`clickable ${i.status === 'cancelled' ? 'is-deleted' : ''}`} onClick={() => setEditing({ id: i.id })}>
                  <td className="nowrap">
                    <span className={`kind-tag ${i.kind}`}>{i.kind === 'income' ? 'Income' : 'Expense'}</span>
                    <span className="inv-number">{i.number || <span className="muted">—</span>}</span>
                  </td>
                  <td><span className="party-cell">{i.party || <span className="muted">—</span>}</span>{i.file_name && <Icon name="file" size={13} className="inline-icon" />}</td>
                  <td>
                    <div className="items-cell">
                      {i.first_image && <img src={`projecto://image/${i.first_image}`} alt="" className="items-thumb" />}
                      <span className="items-first">{i.first_item}</span>
                      {i.item_count > 1 && <span className="muted small nowrap">+{i.item_count - 1} more</span>}
                    </div>
                  </td>
                  {section === 'all' && <td className="muted">{i.section_name || 'General'}</td>}
                  <td className="nowrap dates-cell">
                    <span>{fmtDate(i.issue_date)}</span>
                    {i.due_date && <span className={i.overdue ? 'text-red' : 'muted'}>due {fmtDate(i.due_date)}</span>}
                  </td>
                  <td>{statusBadge(i)}</td>
                  <td className={`right num nowrap ${i.kind === 'income' ? 'text-green' : ''}`}>
                    {i.kind === 'expense' ? '−' : ''}{fmtMoney(i.amount + i.tax, i.currency)}
                    {i.partial && <span className="cell-sub muted" title="This section's part of the invoice">of {fmtMoney(i.full_amount + i.full_tax, i.currency)}</span>}
                  </td>
                  <td className="row-actions" onClick={(e) => e.stopPropagation()}>
                    {i.status === 'open' && <Button size="sm" icon="check" onClick={() => markPaid(i)}>Paid</Button>}
                    <Menu items={[
                      { label: 'Edit', icon: 'edit', onClick: () => setEditing({ id: i.id }) },
                      i.kind === 'income' && { label: 'Save as PDF', icon: 'download', onClick: () => savePdf(i.id, error, toast) },
                      i.file_id && { label: 'Open attachment', icon: 'external', onClick: () => api('getFile', i.file_id).then((f) => sys.openVersion(f.versions[0].id)).catch(error) },
                      { label: 'Delete', icon: 'trash', danger: true, onClick: () => remove(i) },
                    ]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (editing.id
        ? <EditInvoice id={editing.id} project={project} section={section} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); bump(); }} />
        : <InvoiceModal project={project} section={section} defaults={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); bump(); }} />)}
    </div>
  );
}

function EditInvoice({ id, ...props }) {
  const inv = useData(() => api('getInvoice', id), [id]);
  if (inv.error) return <Modal title="Invoice" onClose={props.onClose}><ErrorBox error={inv.error} /></Modal>;
  if (!inv.data) return null;
  return <InvoiceModal {...props} invoice={inv.data} defaults={{}} />;
}

/** Lays the saved invoice out as a client-ready PDF and asks where to keep it. */
const savePdf = (id, error, toast) => sys.saveInvoicePdf(id)
  .then((file) => file && toast('Invoice saved as PDF', { tone: 'success' }))
  .catch(error);

let keySeq = 0;
const newLine = (over = {}) => ({ key: `n${++keySeq}`, id: null, description: '', quantity: '1', unit: '', unit_price: '', url: '', image: null, section_id: '', ...over });
const fromItem = (it) => ({
  key: `i${it.id}`, id: it.id, description: it.description, quantity: String(it.quantity), unit: it.unit || '', section_id: it.section_id ?? '',
  unit_price: String(it.unit_price), url: it.url || '', image: it.image_hash ? { hash: it.image_hash, ext: it.image_ext, name: it.image_name } : null,
});

function InvoiceModal({ project, section, invoice, defaults, onClose, onSaved }) {
  const { error, toast, confirm } = useFeedback();
  const files = useData(() => api('listFiles', project.id, {}), [project.id]);
  const [f, setF] = useState(() => ({
    kind: invoice?.kind || defaults.kind || 'expense',
    number: invoice?.number || '',
    party: invoice?.party || (((defaults.kind || 'expense') === 'income') ? (project.client || '') : ''),
    bill_to: invoice?.bill_to || '',
    issue_date: invoice?.issue_date || todayISO(),
    due_date: invoice?.due_date || '',
    currency: invoice?.currency || project.currency,
    status: invoice?.status || 'open',
    section_id: invoice ? (invoice.section_id ?? '') : (typeof section === 'number' ? section : ''),
    file_id: invoice?.file_id ?? '',
    notes: invoice?.notes || '',
  }));
  const [items, setItems] = useState(() => (invoice?.items?.length ? invoice.items.map(fromItem) : [newLine({ section_id: f.section_id })]));
  const subtotal = round2(items.reduce((s, it) => s + lineTotal(it), 0));
  const [tax, setTax] = useState(() => (invoice ? String(invoice.tax || '') : ''));
  const [taxRate, setTaxRate] = useState(() => {
    if (!invoice || !invoice.tax || !invoice.amount) return '';
    const r = Math.round((invoice.tax / invoice.amount) * 100 * 1000) / 1000;
    return TAX_PRESETS.some((p) => p.rate === r) ? String(r) : '';
  });
  const [attachPath, setAttachPath] = useState(null);
  const [saving, setSaving] = useState(false);
  const lastDesc = useRef(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const cur = (f.currency || project.currency).toUpperCase();

  // A tax rate keeps the tax amount in step with the subtotal; typing an amount drops the rate
  const effectiveTax = taxRate !== '' ? round2((subtotal * num(taxRate)) / 100) : num(tax);
  const total = round2(subtotal + effectiveTax);

  const updateItem = (key, patch) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const addItem = () => { setItems((xs) => [...xs, newLine({ section_id: f.section_id })]); setTimeout(() => lastDesc.current?.focus(), 0); };
  const removeItem = async (key) => {
    const line = items.find((x) => x.key === key);
    // an untouched blank line has nothing to lose, so it goes without a question
    const filled = line && (line.description?.trim() || num(line.unit_price) || line.url?.trim() || line.image);
    if (filled && !(await confirm({ title: 'Remove this line?', message: line.description?.trim() || 'This line will be removed from the invoice.', danger: true }))) return;
    setItems((xs) => (xs.length > 1 ? xs.filter((x) => x.key !== key) : [newLine({ section_id: f.section_id })]));
  };
  // Lines that were in the invoice's section follow it when it changes; lines set to another section stay put
  const changeSection = (e) => {
    const next = e.target.value;
    setItems((xs) => xs.map((x) => (String(x.section_id) === String(f.section_id) ? { ...x, section_id: next } : x)));
    setF((x) => ({ ...x, section_id: next }));
  };
  const moveItem = (key, dir) => setItems((xs) => {
    const i = xs.findIndex((x) => x.key === key);
    const j = i + dir;
    if (j < 0 || j >= xs.length) return xs;
    const copy = [...xs];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  });

  const save = async (e) => {
    e?.preventDefault();
    const filled = items.filter((it) => it.description.trim() || num(it.unit_price) || it.url.trim() || it.image);
    if (!filled.length) return error(new Error('Add at least one line item with a description'));
    setSaving(true);
    try {
      const data = {
        ...f,
        tax: effectiveTax,
        section_id: f.section_id === '' ? null : Number(f.section_id),
        file_id: f.file_id === '' ? null : Number(f.file_id),
        items: filled.map((it) => ({
          id: it.id, description: it.description, quantity: it.quantity, unit: it.unit, unit_price: it.unit_price, url: it.url,
          image_hash: it.image?.hash ?? null, image_ext: it.image?.ext ?? null, image_name: it.image?.name ?? null,
          section_id: it.section_id === '' || it.section_id === null ? null : Number(it.section_id),
        })),
      };
      if (attachPath) {
        // Store the attachment as a project file (category Invoice) in the same section
        const [r] = await api('addFiles', project.id, data.section_id, [attachPath], { category: 'Invoice', note: 'Attached to invoice' });
        data.file_id = r.fileId;
      }
      if (invoice) await api('updateInvoice', invoice.id, data);
      else await api('createInvoice', project.id, data);
      onSaved();
    } catch (err) {
      error(err);
      setSaving(false);
    }
  };
  const chooseAttachment = (p) => { if (p) { setAttachPath(p); setF((x) => ({ ...x, file_id: '' })); } };
  const pickAttachment = () => sys.pickFiles({ multiple: false, title: income ? 'Attach invoice document' : 'Attach receipt or bill' })
    .then(([p]) => chooseAttachment(p)).catch(error);
  const [dropping, setDropping] = useState(false);
  const dropAttachment = (e) => {
    e.preventDefault();
    setDropping(false);
    const file = e.dataTransfer.files?.[0];
    if (file) chooseAttachment(pathForFile(file));
  };

  const income = f.kind === 'income';
  return (
    <Modal title={invoice ? `Edit ${income ? 'invoice' : 'expense'}` : income ? 'New invoice to client' : 'New expense'} onClose={onClose} width={940}
      footer={<>
        <span className="mr-auto total-preview">Total <strong>{fmtMoney(total, cur)}</strong></span>
        {invoice && income && invoice.kind === 'income' && (
          <Button icon="download" title="Saves the last saved version of this invoice as a PDF" onClick={() => savePdf(invoice.id, error, toast)}>Save as PDF</Button>
        )}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={saving}>{invoice ? 'Save changes' : 'Add'}</Button>
      </>}>
      <form className="invoice-form" onSubmit={save}>
        <div className="form-grid four">
          <Field label="Kind" span={2}>
            <div className="seg full">
              <button type="button" className={income ? 'active' : ''} onClick={() => setF({ ...f, kind: 'income' })}>Income (I bill)</button>
              <button type="button" className={!income ? 'active' : ''} onClick={() => setF({ ...f, kind: 'expense' })}>Expense (I pay)</button>
            </div>
          </Field>
          <Field label={income ? 'Client' : 'Vendor / supplier'} span={2}><input autoFocus={!invoice} value={f.party} onChange={set('party')} /></Field>
          <Field label="Invoice number"><input value={f.number} onChange={set('number')} placeholder="e.g. 2026-014" /></Field>
          <Field label="Issue date"><input type="date" value={f.issue_date} onChange={set('issue_date')} /></Field>
          <Field label="Due date"><input type="date" value={f.due_date} onChange={set('due_date')} /></Field>
          <Field label="Status">
            <select value={f.status} onChange={set('status')}>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>

        <div className="items">
          <div className="items-head">
            <span />
            <span>Item</span>
            <span className="right">Qty</span>
            <span>Unit</span>
            <span className="right">Unit price</span>
            <span className="right">Amount</span>
            <span />
          </div>
          {items.map((it, idx) => (
            <div key={it.key} className="item-row">
              <ImagePicker value={it.image} onChange={(image) => updateItem(it.key, { image })} size={44} title="Item image" />
              <div className="item-main">
                <input ref={idx === items.length - 1 ? lastDesc : null} value={it.description} placeholder="Description"
                  onChange={(e) => updateItem(it.key, { description: e.target.value })} aria-label={`Line ${idx + 1} description`} />
                <div className="item-url">
                  <Icon name="external" size={12} />
                  <input value={it.url} placeholder="Link (optional), e.g. product page" onChange={(e) => updateItem(it.key, { url: e.target.value })}
                    aria-label={`Line ${idx + 1} link`} />
                  {/^https?:\/\/\S+\.\S+/.test(it.url) && <a href={it.url} target="_blank" rel="noreferrer" className="link small">open</a>}
                  {project.sections.length > 0 && (
                    <select className="item-section" value={it.section_id} onChange={(e) => updateItem(it.key, { section_id: e.target.value })}
                      aria-label={`Line ${idx + 1} section`} title="Section this line belongs to">
                      <option value="">General</option>
                      {project.sections.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  )}
                </div>
              </div>
              <input className="right num" value={it.quantity} inputMode="decimal" onChange={(e) => updateItem(it.key, { quantity: e.target.value })} aria-label={`Line ${idx + 1} quantity`} />
              <input value={it.unit} placeholder="pcs" list="item-units" onChange={(e) => updateItem(it.key, { unit: e.target.value })} aria-label={`Line ${idx + 1} unit`} />
              <input className="right num" value={it.unit_price} inputMode="decimal" placeholder="0.00"
                onChange={(e) => updateItem(it.key, { unit_price: e.target.value })} aria-label={`Line ${idx + 1} unit price`}
                onKeyDown={(e) => { if (e.key === 'Enter' && idx === items.length - 1) { e.preventDefault(); addItem(); } }} />
              <span className="item-total num">{fmtMoney(lineTotal(it), cur)}</span>
              <div className="item-actions">
                <IconButton icon="chevronDown" title="Move up" className="flip" onClick={() => moveItem(it.key, -1)} disabled={idx === 0} />
                <IconButton icon="chevronDown" title="Move down" onClick={() => moveItem(it.key, 1)} disabled={idx === items.length - 1} />
                <IconButton icon="x" title="Remove line" onClick={() => removeItem(it.key)} />
              </div>
            </div>
          ))}
          <datalist id="item-units">{['pcs', 'h', 'day', 'm', 'm²', 'kg', 'box', 'set', 'lot'].map((u) => <option key={u} value={u} />)}</datalist>
          <div className="items-foot">
            <Button size="sm" icon="plus" onClick={addItem}>Add line</Button>
            <div className="sums">
              <div className="sum-row"><span>Subtotal</span><span className="num">{fmtMoney(subtotal, cur)}</span></div>
              <div className="sum-row tax">
                <span>Tax</span>
                <select value={taxRate} onChange={(e) => setTaxRate(e.target.value)} aria-label="Tax rate">
                  <option value="">Amount</option>
                  {TAX_PRESETS.map((p) => <option key={p.rate} value={p.rate}>{p.label}</option>)}
                </select>
                {taxRate === ''
                  ? <input className="right num" value={tax} placeholder="0.00" inputMode="decimal" onChange={(e) => setTax(e.target.value)} aria-label="Tax amount" />
                  : <span className="num">{fmtMoney(effectiveTax, cur)}</span>}
              </div>
              <div className="sum-row total"><span>Total</span><span className="num">{fmtMoney(total, cur)}</span></div>
            </div>
          </div>
        </div>

        <div className="form-grid four">
          <Field label="Section" hint={project.sections.length ? 'Each line can also go to its own section' : undefined}>
            <select value={f.section_id} onChange={changeSection}>
              <option value="">General</option>
              {project.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Currency"><input value={f.currency} onChange={set('currency')} maxLength={3} /></Field>
          <Field label={income ? 'Document' : 'Receipt or bill'} span={2}
            hint={attachPath ? "It is added to this project's Files when you save." : 'Upload a file, or pick one that is already in this project. You can also drop a file here.'}>
            <div className={`attach-drop ${dropping ? 'is-over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDropping(true); }} onDragLeave={() => setDropping(false)} onDrop={dropAttachment}>
              <div className="row gap-sm">
                {attachPath ? (
                  <span className="attach-chosen grow" title={attachPath}>
                    <Icon name="file" size={15} /><span className="attach-name">{attachPath.split(/[\\/]/).pop()}</span>
                    <IconButton icon="x" title="Do not attach this file" onClick={() => setAttachPath(null)} />
                  </span>
                ) : (
                  <select value={f.file_id} onChange={set('file_id')} className="grow" aria-label="Existing project file">
                    <option value="">No file attached</option>
                    {(files.data || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                )}
                <Button icon="upload" onClick={pickAttachment}>{attachPath ? 'Choose another…' : 'Upload file…'}</Button>
              </div>
            </div>
          </Field>
          {income && <Field label="Client address / details" span={2} hint="Printed under the client's name on the PDF"><textarea rows={2} value={f.bill_to} onChange={set('bill_to')} /></Field>}
          <Field label="Notes" span={income ? 2 : 4} hint={income ? 'Printed on the PDF' : undefined}><textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
        </div>
      </form>
      {invoice && <p className="muted small">Sections: {[...new Set(invoice.items.map((it) => sectionLabel(project, it.section_id ?? null)))].join(', ')} · Created {fmtDate(invoice.created_at)}{invoice.paid_at ? ` · Paid ${fmtDate(invoice.paid_at)}` : ''}</p>}
    </Modal>
  );
}

