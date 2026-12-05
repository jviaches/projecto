// Builds the printable HTML of an invoice. Pure (no Electron), so it can be unit-tested.
// Everything that comes from the database is escaped; the page runs without scripts.

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lines = (v) => esc(v).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join('<br>');

function money(n, currency) {
  try {
    return new Intl.NumberFormat('en-CA', { style: 'currency', currency: currency || 'CAD', currencyDisplay: 'narrowSymbol' }).format(n || 0);
  } catch {
    return `${(n || 0).toFixed(2)} ${esc(currency)}`;
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function date(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : '';
}

const qty = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10000) / 10000));

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' };
const dataUri = (ext, base64) => (base64 && MIME[ext] ? `data:${MIME[ext]};base64,${base64}` : '');

/**
 * @param invoice  a row from getInvoice() (with .items)
 * @param profile  getBusinessProfile()
 * @param assets   { logo: base64|null, images: { [hash]: base64 } } image bytes already read from the store
 * @param opts     { today: 'YYYY-MM-DD' } used to flag an unpaid invoice that is past due
 */
function renderInvoiceHtml(invoice, profile = {}, assets = {}, opts = {}) {
  const cur = invoice.currency;
  const total = invoice.amount + invoice.tax;
  const paid = invoice.status === 'paid';
  const overdue = invoice.status === 'open' && invoice.due_date && opts.today && invoice.due_date < opts.today;
  const logo = dataUri(profile.logo_ext, assets.logo);
  const hasImages = invoice.items.some((it) => it.image_hash && assets.images?.[it.image_hash]);

  const rows = invoice.items.map((it) => {
    const img = dataUri(it.image_ext, assets.images?.[it.image_hash]);
    return `<tr>
      ${hasImages ? `<td class="thumb">${img ? `<img src="${img}" alt="">` : ''}</td>` : ''}
      <td class="desc">${esc(it.description)}${it.url ? `<div class="url">${esc(it.url)}</div>` : ''}</td>
      <td class="num">${esc(qty(it.quantity))}${it.unit ? ` <span class="unit">${esc(it.unit)}</span>` : ''}</td>
      <td class="num">${money(it.unit_price, cur)}</td>
      <td class="num strong">${money(it.total, cur)}</td>
    </tr>`;
  }).join('');

  const status = paid ? 'PAID' : invoice.status === 'cancelled' ? 'CANCELLED' : invoice.status === 'draft' ? 'DRAFT' : overdue ? 'OVERDUE' : '';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${esc(invoice.number ? `Invoice ${invoice.number}` : 'Invoice')}</title>
<style>
  @page { size: Letter; margin: 0.6in; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #1b1f24; font: 10.5pt/1.45 "Segoe UI", system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 24pt; }
  .brand { display: flex; gap: 12pt; align-items: flex-start; }
  .brand img { max-height: 56pt; max-width: 150pt; object-fit: contain; }
  .brand .name { font-size: 14pt; font-weight: 700; }
  .small { font-size: 9pt; color: #5b6470; }
  .title { text-align: right; }
  .title h1 { margin: 0; font-size: 24pt; letter-spacing: 0.06em; font-weight: 300; text-transform: uppercase; color: #0f766e; }
  .title .no { font-size: 11pt; font-weight: 600; margin-top: 2pt; }
  .stamp { display: inline-block; margin-top: 8pt; padding: 1pt 8pt; border: 1.5pt solid currentColor; border-radius: 4pt; font-weight: 700; letter-spacing: 0.1em; font-size: 10pt; }
  .stamp.PAID { color: #15803d; } .stamp.OVERDUE, .stamp.CANCELLED { color: #b91c1c; } .stamp.DRAFT { color: #6b7280; }
  .meta { display: flex; gap: 32pt; margin: 26pt 0 22pt; }
  .meta h2 { margin: 0 0 3pt; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.1em; color: #5b6470; font-weight: 600; }
  .meta .party { font-weight: 600; font-size: 11.5pt; }
  .meta .dates { margin-left: auto; text-align: right; }
  .meta .dates div { display: flex; justify-content: flex-end; gap: 14pt; }
  .meta .dates span:first-child { color: #5b6470; }
  table { width: 100%; border-collapse: collapse; }
  thead th { text-align: left; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.08em; color: #5b6470; font-weight: 600; padding: 6pt 8pt; border-bottom: 1.5pt solid #1b1f24; }
  th.num, td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  tbody td { padding: 8pt; border-bottom: 0.5pt solid #d8dce1; vertical-align: top; }
  tr { break-inside: avoid; }
  td.thumb { width: 38pt; padding-right: 0; } td.thumb img { width: 32pt; height: 32pt; object-fit: cover; border-radius: 3pt; display: block; }
  .unit { color: #5b6470; font-size: 9pt; } .url { color: #5b6470; font-size: 8.5pt; word-break: break-all; margin-top: 1pt; }
  .strong { font-weight: 600; }
  .totals { margin: 12pt 0 0 auto; width: 46%; break-inside: avoid; }
  .totals div { display: flex; justify-content: space-between; padding: 3pt 8pt; }
  .totals .grand { margin-top: 4pt; padding: 7pt 8pt; border-top: 1.5pt solid #1b1f24; font-size: 13pt; font-weight: 700; }
  .totals .grand span:last-child { color: #0f766e; }
  .block { margin-top: 24pt; break-inside: avoid; }
  .block h2 { margin: 0 0 3pt; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.1em; color: #5b6470; font-weight: 600; }
  .foot { margin-top: 28pt; padding-top: 8pt; border-top: 0.5pt solid #d8dce1; text-align: center; }
</style></head>
<body>
  <div class="head">
    <div class="brand">
      ${logo ? `<img src="${logo}" alt="">` : ''}
      <div>
        ${profile.name ? `<div class="name">${esc(profile.name)}</div>` : ''}
        <div class="small">${[lines(profile.address), esc(profile.email), esc(profile.phone), profile.tax_number ? `${esc(profile.tax_label || 'Tax no.')} ${esc(profile.tax_number)}` : ''].filter(Boolean).join('<br>')}</div>
      </div>
    </div>
    <div class="title">
      <h1>Invoice</h1>
      ${invoice.number ? `<div class="no">${esc(invoice.number)}</div>` : ''}
      ${status ? `<div class="stamp ${status}">${status}</div>` : ''}
    </div>
  </div>

  <div class="meta">
    <div>
      <h2>Bill to</h2>
      <div class="party">${esc(invoice.party || '')}</div>
      ${invoice.bill_to ? `<div class="small">${lines(invoice.bill_to)}</div>` : ''}
    </div>
    <div class="dates">
      ${invoice.issue_date ? `<div><span>Issued</span><span>${date(invoice.issue_date)}</span></div>` : ''}
      ${invoice.due_date ? `<div><span>Due</span><span class="strong">${date(invoice.due_date)}</span></div>` : ''}
      ${paid && invoice.paid_at ? `<div><span>Paid</span><span>${date(invoice.paid_at)}</span></div>` : ''}
    </div>
  </div>

  <table>
    <thead><tr>${hasImages ? '<th></th>' : ''}<th>Description</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="totals">
    <div><span>Subtotal</span><span>${money(invoice.amount, cur)}</span></div>
    ${invoice.tax ? `<div><span>Tax</span><span>${money(invoice.tax, cur)}</span></div>` : ''}
    <div class="grand"><span>${paid ? 'Total paid' : 'Total due'} (${esc(cur)})</span><span>${money(total, cur)}</span></div>
  </div>

  ${invoice.notes ? `<div class="block"><h2>Notes</h2><div>${lines(invoice.notes)}</div></div>` : ''}
  ${profile.payment_terms ? `<div class="block"><h2>Payment</h2><div>${lines(profile.payment_terms)}</div></div>` : ''}
  ${profile.footer ? `<div class="foot small">${lines(profile.footer)}</div>` : ''}
</body></html>`;
}

module.exports = { renderInvoiceHtml };
