const test = require('node:test');
const assert = require('node:assert/strict');
const { renderInvoiceHtml } = require('../electron/invoicePdf.cjs');

const invoice = (over = {}) => ({
  kind: 'income', number: '2026-014', party: 'ACME <Corp>', bill_to: '1 Main St\nToronto ON', issue_date: '2026-03-05', due_date: '2026-04-04',
  amount: 250, tax: 32.5, currency: 'CAD', status: 'open', notes: 'Thanks', paid_at: null,
  items: [{ description: 'Panels & mounts', quantity: 2, unit: 'pcs', unit_price: 100, total: 200, url: null, image_hash: null },
    { description: 'Install', quantity: 1.5, unit: 'h', unit_price: 33.333, total: 50, url: 'https://x.test/a', image_hash: null }],
  ...over,
});
const profile = { name: 'Acme Solar', address: '9 Sun Rd\nOttawa', email: 'me@acme.test', tax_label: 'GST/HST no.', tax_number: '123', payment_terms: 'e-Transfer to me@acme.test', footer: 'Thank you', logo_ext: '' };

test('invoice page shows parties, lines, tax and total', () => {
  const html = renderInvoiceHtml(invoice(), profile);
  for (const t of ['Acme Solar', 'GST/HST no. 123', 'Toronto ON', '2026-014', 'Mar 5, 2026', 'Apr 4, 2026', 'Panels &amp; mounts', 'e-Transfer to me@acme.test', 'Thank you', 'Total due', '$282.50', '$32.50']) {
    assert.ok(html.includes(t), `missing: ${t}`);
  }
  assert.ok(!html.includes('stamp'.concat(' PAID')));
});

test('database text is escaped and the page cannot run scripts', () => {
  const html = renderInvoiceHtml(invoice({ party: '<img src=x onerror=alert(1)>', notes: '<script>alert(1)</script>' }), profile);
  assert.ok(!html.includes('<script>alert'));
  assert.ok(!html.includes('<img src=x'));
  assert.match(html, /Content-Security-Policy[^>]*default-src 'none'/);
});

test('status stamp: paid, overdue, draft; images only when their bytes are given', () => {
  assert.match(renderInvoiceHtml(invoice({ status: 'paid', paid_at: '2026-03-20T10:00:00Z' }), profile), /stamp PAID[^>]*>PAID/);
  assert.match(renderInvoiceHtml(invoice(), profile, {}, { today: '2026-05-01' }), /stamp OVERDUE/);
  assert.doesNotMatch(renderInvoiceHtml(invoice(), profile, {}, { today: '2026-03-06' }), /class="stamp/);
  assert.match(renderInvoiceHtml(invoice({ status: 'draft' }), profile), /stamp DRAFT/);

  const withImg = invoice({ items: [{ description: 'Panel', quantity: 1, unit_price: 5, total: 5, image_hash: 'abc', image_ext: 'png' }] });
  assert.match(renderInvoiceHtml(withImg, profile, { images: { abc: 'QUJD' } }), /<img src="data:image\/png;base64,QUJD"/);
  assert.doesNotMatch(renderInvoiceHtml(withImg, profile, { images: {} }), /<td class="thumb">/);
});
