// Smoke test driver, loaded by electron/main.cjs only when PROJECTO_SMOKE is set.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const pkg = require('../package.json');

const out = process.env.PROJECTO_SMOKE || process.env.PROJECTO_DEMO;
const lines = [];
const log = (s) => { lines.push(s); fs.writeFileSync(path.join(out, 'smoke.log'), lines.join('\n')); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const SVG = (label, color) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
<rect width="640" height="360" fill="#f4f1ea"/><g fill="${color}">${Array.from({ length: 24 }, (_, i) =>
  `<rect x="${40 + (i % 8) * 72}" y="${60 + Math.floor(i / 8) * 90}" width="62" height="78" rx="4"/>`).join('')}</g>
<text x="40" y="38" font-family="Segoe UI" font-size="20" fill="#333">${label}</text></svg>`;

/** A small but real PDF (one line of text per page), so the viewer has something to draw. */
function makePdf(lines) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = [];
  lines.forEach((text, i) => {
    const body = `BT /F1 28 Tf 72 700 Td (${text}) Tj ET\nBT /F1 12 Tf 72 660 Td (Page ${i + 1} of ${lines.length}) Tj ET`;
    objs.push(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objs.length} 0 R >>`);
    kids.push(`${objs.length} 0 R`);
  });
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${lines.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

async function seed(repo) {
  const src = path.join(out, 'src');
  fs.mkdirSync(src, { recursive: true });
  const file = (name, content) => { const p = path.join(src, name); fs.writeFileSync(p, content); return p; };

  const solar = repo.createProject({
    name: 'Warehouse solar installation', kind: 'Installation', status: 'active', client: 'Northgate Logistics',
    start_date: '2026-10-01', due_date: '2027-02-28', budget: 48000, currency: 'CAD', hourly_rate: 95, color: '#c2410c',
    description: '120 kW rooftop PV system on the main warehouse, including inverters, monitoring and grid connection.',
    sections: ['Equipment', 'Permits', 'Site work', 'Handover'],
  });
  const [equip, permits, site] = solar.sections;
  const layout = file('roof-layout.svg', SVG('Roof layout rev A', '#2563c9'));
  await repo.addFiles(solar.id, equip.id, [layout]);
  fs.writeFileSync(layout, SVG('Roof layout rev B: moved row 3', '#2563c9'));
  await repo.addFiles(solar.id, equip.id, [layout], { note: 'Moved row 3 away from the skylight' });
  fs.writeFileSync(layout, SVG('Roof layout rev C: final', '#0f766e'));
  await repo.addFiles(solar.id, equip.id, [layout], { note: 'Final layout approved by structural engineer' });
  await repo.addFiles(solar.id, equip.id, [file('inverter-datasheet.pdf', makePdf(['Inverter datasheet', 'Electrical specifications', 'Warranty terms']))]);
  await repo.addFiles(solar.id, equip.id, [file('single-line-diagram.dwg', Buffer.alloc(48000, 7))]);
  await repo.addFiles(solar.id, permits.id, [file('building-permit-application.docx', 'demo')]);
  await repo.addFiles(solar.id, site.id, [file('site-photos.zip', Buffer.alloc(240000, 3))]);
  await repo.addFiles(solar.id, null, [file('contract-signed.pdf', '%PDF-1.4 contract')]);
  const files = repo.listFiles(solar.id);
  repo.updateFile(files.find((f) => f.name === 'roof-layout.svg').id, { tags: 'approved, rev-C' });

  // Small product pictures for invoice lines
  const pic = async (name, color, shape) => repo.storeImage(file(name, `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" fill="#f1efe9"/>${shape.replace(/C/g, color)}</svg>`));
  const panelImg = await pic('panel.svg', '#1e3a8a', '<rect x="14" y="10" width="68" height="76" rx="3" fill="C"/><path d="M14 35h68M14 60h68M37 10v76M60 10v76" stroke="#93c5fd" stroke-width="2"/>');
  const inverterImg = await pic('inverter.svg', '#475569', '<rect x="20" y="12" width="56" height="72" rx="6" fill="C"/><rect x="30" y="24" width="36" height="16" rx="2" fill="#a7f3d0"/><circle cx="48" cy="62" r="8" fill="#e2e8f0"/>');
  const railImg = await pic('rail.svg', '#9ca3af', '<rect x="8" y="40" width="80" height="14" rx="2" fill="C"/><circle cx="24" cy="47" r="3" fill="#4b5563"/><circle cx="72" cy="47" r="3" fill="#4b5563"/>');
  const img = (x) => ({ image_hash: x.hash, image_ext: x.ext, image_name: x.name });

  repo.createInvoice(solar.id, { kind: 'income', number: 'NL-2026-031', party: 'Northgate Logistics', tax: 2340, status: 'paid', issue_date: '2026-10-03', due_date: '2026-10-31',
    items: [{ description: 'Deposit: 40% of contract value', quantity: 1, unit_price: 18000 }] });
  repo.createInvoice(solar.id, { kind: 'income', number: 'NL-2026-044', party: 'Northgate Logistics', tax: 2340, status: 'open', issue_date: '2026-11-15', due_date: '2026-12-15',
    items: [
      { description: 'Progress billing: equipment delivered', quantity: 1, unit_price: 12500 },
      { description: 'Mounting and racking labour', quantity: 44, unit: 'h', unit_price: 95 },
      { description: 'Crane rental, 3 Dec', quantity: 1, unit: 'day', unit_price: 1320 },
    ] });
  repo.createInvoice(solar.id, { kind: 'expense', number: 'SP-88412', party: 'SunPanel Supply', tax: 2788.5, status: 'paid', issue_date: '2026-10-12', section_id: equip.id,
    items: [
      { description: 'Mono PERC panel 450 W', quantity: 266, unit: 'pcs', unit_price: 72.5, url: 'https://example.com/products/panel-450w', ...img(panelImg) },
      { description: 'Rail 4.2 m, anodized', quantity: 120, unit: 'pcs', unit_price: 18.25, url: 'example.com/products/rail-42', ...img(railImg) },
      { description: 'Mid and end clamps', quantity: 12, unit: 'box', unit_price: 46 },
      { description: 'Volume discount', quantity: 1, unit_price: -1250 },
    ] });
  repo.createInvoice(solar.id, { kind: 'expense', number: 'INV-2291', party: 'Volt Inverters Ltd', tax: 806, status: 'open', issue_date: '2026-11-02', due_date: '2026-11-30', section_id: equip.id,
    items: [
      { description: 'String inverter 50 kW', quantity: 2, unit: 'pcs', unit_price: 2850, url: 'https://example.com/inverters/50kw', ...img(inverterImg) },
      { description: 'Monitoring gateway', quantity: 1, unit: 'pcs', unit_price: 500 },
    ] });
  repo.createInvoice(solar.id, { kind: 'expense', party: 'City permit office', status: 'paid', issue_date: '2026-10-05', section_id: permits.id,
    items: [{ description: 'Building permit fee', quantity: 1, unit_price: 850 }] });

  const t1 = repo.createTask(solar.id, { title: 'Submit grid connection request', section_id: permits.id, priority: 'high', due_date: '2026-11-28' });
  repo.createTask(solar.id, { title: 'Install mounting rails, rows 1 to 4', section_id: site.id, status: 'doing', due_date: '2026-12-10' });
  repo.createTask(solar.id, { title: 'Order monitoring gateway', section_id: equip.id, due_date: '2026-12-05' });
  repo.createTask(solar.id, { title: 'Commissioning test', section_id: null, due_date: '2027-02-10' });
  const t2 = repo.createTask(solar.id, { title: 'Structural assessment of roof', section_id: site.id });
  repo.updateTask(t2.id, { status: 'done' });
  const t3 = repo.createTask(solar.id, { title: 'Sign contract', priority: 'high' });
  repo.updateTask(t3.id, { status: 'done' });
  repo.updateTask(t1.id, { status: 'doing' });

  const n = repo.createNote(solar.id, { title: 'Site visit 14 Nov', section_id: site.id, body: 'Roof access via north ladder.\nSkylight row 3 must stay clear.' });
  repo.updateNote(n.id, { body: 'Roof access via north ladder; key from facility manager.\nSkylight row 3 must stay clear.\nCrane booked for 3 Dec.' });
  repo.createNote(solar.id, { title: 'Contacts', body: 'Facility manager: ext. 2231\nStructural engineer: R. Okafor' });

  // Hours: a couple of weeks of entries, plus a timer running on a task
  const { localDate } = require('../electron/repo.cjs');
  const day = (n) => localDate(new Date(Date.now() - n * 86400000));
  const rails = repo.listTasks(solar.id).find((t) => t.title.startsWith('Install mounting'));
  const grid = repo.listTasks(solar.id).find((t) => t.title.startsWith('Submit grid'));
  [
    [0, 150, 'Rail layout and anchor marking', site.id, rails.id, 1],
    [1, 240, 'Mounting rails rows 1 and 2', site.id, rails.id, 1],
    [1, 45, 'Call with utility about connection date', permits.id, grid.id, 1],
    [2, 90, 'Grid connection form and single-line diagram', permits.id, grid.id, 1],
    [3, 60, 'Supplier follow-up on inverter delivery', equip.id, null, 0],
    [6, 180, 'Structural assessment walk-through', site.id, null, 1],
    [9, 120, 'Panel layout revisions', equip.id, null, 1],
    [12, 75, 'Kick-off meeting with client', null, null, 1],
  ].forEach(([ago, minutes, description, section_id, task_id, billable]) =>
    repo.createTimeEntry(solar.id, { date: day(ago), minutes, description, section_id, task_id, billable }));
  repo.startTimer(solar.id, { task_id: rails.id, section_id: site.id, description: 'Rows 3 and 4', started_at: new Date(Date.now() - 47 * 60000).toISOString() });

  const app2 = repo.createProject({ name: 'Inventory app v2', kind: 'Software', status: 'planning', client: 'Internal', due_date: '2027-04-01', color: '#2563eb', sections: ['Backend', 'Frontend', 'Docs'] });
  await repo.addFiles(app2.id, app2.sections[2].id, [file('requirements.md', '# Requirements')]);
  repo.createTimeEntry(app2.id, { date: day(1), minutes: 105, description: 'Data model sketch', section_id: app2.sections[0].id });
  repo.createTask(app2.id, { title: 'Write API spec', section_id: app2.sections[0].id, due_date: '2026-12-04' });
  const cncLogo = await repo.storeImage(file('cnc.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" fill="#ede9fe"/><rect x="14" y="62" width="68" height="12" rx="2" fill="#5b21b6"/><rect x="40" y="18" width="16" height="34" rx="3" fill="#7c3aed"/><path d="M48 52v8" stroke="#1f2937" stroke-width="4"/><rect x="18" y="14" width="60" height="8" rx="2" fill="#4c1d95"/></svg>'));
  const cnc = repo.createProject({ image_hash: cncLogo.hash, image_ext: cncLogo.ext, name: 'CNC router build', business: false, kind: 'Hardware', status: 'on_hold', color: '#7c3aed', budget: 3500, currency: 'EUR', sections: ['Mechanical', 'Electronics', 'Firmware'] });
  await repo.addFiles(cnc.id, cnc.sections[2].id, [file('grbl-config.h', '#define X_STEPS 80')]);
  await repo.addFiles(cnc.id, cnc.sections[0].id, [file('frame.step', 'ISO-10303-21;'), file('gantry.step', 'ISO-10303-21; gantry')]);
  repo.createTask(cnc.id, { title: 'Square the gantry', section_id: cnc.sections[0].id });
  repo.createInvoice(cnc.id, { kind: 'expense', party: 'Linear Motion GmbH', amount: 1240, currency: 'EUR', status: 'paid' });
  repo.createInvoice(cnc.id, { kind: 'expense', party: 'Maker Hardware', currency: 'EUR', status: 'open', issue_date: '2026-11-20', tax: 19.95,
    items: [{ description: 'Stepper drivers', quantity: 4, unit_price: 18.5 }, { description: 'Limit switches', quantity: 6, unit_price: 4.25 }] });
  repo.createInvoice(cnc.id, { kind: 'expense', party: 'Old purchase', currency: 'EUR', status: 'paid', issue_date: '2025-08-14',
    items: [{ description: 'Spindle', unit_price: 210 }] });

  // Spread history over the last few days so the timeline looks like real use
  const rows = repo.all('SELECT id FROM activity ORDER BY id');
  rows.forEach((r, i) => {
    const t = new Date(Date.now() - (rows.length - i) * 37 * 60 * 1000 * 3);
    repo.run('UPDATE activity SET created_at = ? WHERE id = ?', t.toISOString(), r.id);
  });
}

module.exports = function smoke(win, repo) {
  const errors = [];
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error' || e.level === 'warning') errors.push(`[${e.level}] ${e.message}`);
  });
  win.webContents.on('render-process-gone', (_e, d) => errors.push(`renderer gone: ${d.reason}`));

  const js = (code) => win.webContents.executeJavaScript(code);
  const click = (text, selector = 'button') => js(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((b) => b.textContent.trim().startsWith(${JSON.stringify(text)}) || (['tr', '.side-project'].includes(${JSON.stringify(selector)}) && b.textContent.includes(${JSON.stringify(text)})));
    if (!el) return false; el.click(); return true; })()`);
  const shot = async (name) => {
    await wait(600);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(out, `${name}.png`), img.toPNG());
    log(`shot ${name}`);
  };
  const step = async (label, fn) => {
    const ok = await fn();
    if (ok === false) { errors.push(`step failed: ${label}`); log(`FAIL ${label}`); }
  };

  win.webContents.once('did-finish-load', async () => {
    try {
      await wait(800);
      await shot('01-empty');
      await seed(repo);
      log(`seeded ${repo.listProjects().length} projects`);
      const loaded = new Promise((r) => win.webContents.once('did-finish-load', r));
      win.webContents.reload();
      await loaded;
      await wait(1200);
      log(`sidebar items: ${await js("document.querySelectorAll('.side-project').length")}`);
      await shot('02-home');

      // Income and expenses across all projects (Overview widget, default period: this year)
      const homeMoney = repo.overviewMoney('year');
      const cadMoney = homeMoney.currencies[0];
      log(`overview money (year): ${homeMoney.currencies.map((c) => `${c.currency} in=${c.income} out=${c.expense}`).join(', ')}`);
      await step('money widget on the overview', () => js("!!document.querySelector('.money-card .money-fig')"));
      await step('income, expenses and net match the data', () => js(`(() => {
        const n = (el) => Number(el.textContent.replace(/[^0-9.\-−]/g, '').replace('−', '-'));
        const f = [...document.querySelectorAll('.money-card .money-fig > strong')].map(n);
        return Math.abs(f[0] - ${cadMoney.income}) < 0.01 && Math.abs(f[1] - ${cadMoney.expense}) < 0.01 && Math.abs(f[2] - ${cadMoney.net}) < 0.01;
      })()`));
      await step('income and expenses are spread by project', () => js(`document.querySelectorAll('.money-spread > div')[0].querySelectorAll('.hbar-row').length === ${Math.min(6, cadMoney.projects.filter((x) => x.income > 0).length) + (cadMoney.projects.filter((x) => x.income > 0).length > 6 ? 1 : 0)}
        && document.querySelectorAll('.money-spread > div')[1].querySelectorAll('.hbar-row').length === ${Math.min(6, cadMoney.projects.filter((x) => x.expense > 0).length) + (cadMoney.projects.filter((x) => x.expense > 0).length > 6 ? 1 : 0)}`));
      await shot('02e-overview-money');

      // Time across all projects (Overview widget)
      const homeTotals = repo.overviewTime('month');
      log(`overview time (month): total=${homeTotals.total} projects=${homeTotals.byProject.length} prev=${homeTotals.previousTotal}`);
      await step('time widget on the overview', () => js("!!document.querySelector('.overview-time .time-hero .hero-total')"));
      await step('hero total matches the data', () => js(`document.querySelector('.hero-total strong').textContent.replace(/[^0-9.]/g, '') === ${JSON.stringify(String(Math.round((homeTotals.total / 60) * 10) / 10))}`));
      await step('a bar per project with time', () => js(`document.querySelectorAll('.hero-projects .hbar-row').length === ${Math.min(8, homeTotals.byProject.length) + (homeTotals.byProject.length > 8 ? 1 : 0)}`));
      // The tooltip must appear at the bar that is hovered, not at the page corner
      await step('tooltip on a project bar sits by the bar', () => js(`(() => {
        const row = document.querySelector('.hero-projects .hbar-row');
        row.scrollIntoView({ block: 'center' });
        const r = row.getBoundingClientRect();
        row.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
        return new Promise((ok) => setTimeout(() => {
          const t = document.querySelector('.hero-projects .chart-tip')?.getBoundingClientRect();
          ok(!!t && Math.abs(t.bottom - r.top) < 40 && t.left > r.left - 200 && t.right < r.right + 200);
        }, 100));
      })()`));
      await step('weekly chart drawn', () => js("document.querySelectorAll('.overview-time .chart-grid svg path').length > 0"));
      await step('calendar drawn', () => js("document.querySelectorAll('.overview-time .chart-grid svg rect[aria-label]').length > 100"));
      await step('hover shows a readout', async () => {
        await js(`(() => { const r = document.querySelectorAll('.overview-time .chart-grid svg rect[aria-label]'); const el = [...r].find((x) => !x.getAttribute('aria-label').includes('nothing')) || r[0]; const b = el.getBoundingClientRect(); el.dispatchEvent(new PointerEvent('pointermove', { clientX: b.left + 2, clientY: b.top + 2, bubbles: true })); return true; })()`);
        await wait(150);
        return js("!!document.querySelector('.chart-tip strong')");
      });
      await shot('02h-overview-time');
      await step('table view of a chart', async () => { await click('Table', '.overview-time .chart-toggle'); await wait(150); return js("!!document.querySelector('.overview-time .chart-table tbody tr')"); });
      await click('Chart', '.overview-time .chart-toggle');
      await step('change the period', async () => {
        await js(`(() => { const s = document.querySelector('.overview-time .chart-range'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'all'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
        await wait(500);
        return js(`document.querySelector('.time-hero').textContent.includes('All time') && localStorage.getItem('projecto.timerange') === 'all'`);
      });
      await js(`(() => { const s = document.querySelector('.overview-time .chart-range'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'month'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await wait(400);

      // Project search on the overview
      const cards = () => js("[...document.querySelectorAll('.proj-card .proj-card-name')].map((e) => e.textContent).join('|')");
      const typeSearch = async (text) => {
        await js("(() => { const el = document.querySelector('.proj-search input'); el.focus(); el.select(); })()");
        win.webContents.insertText(text);
        await wait(150);
        return cards();
      };
      await js("document.activeElement.blur()");
      win.webContents.focus();
      for (const type of ['keyDown', 'char', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: '/' });
      await step('slash not typed into field', () => js("document.querySelector('.proj-search input').value === ''"));
      await wait(100);
      await step('slash focuses search', () => js("document.activeElement === document.querySelector('.proj-search input')"));
      const r1 = await typeSearch('solar');
      await shot('02b-home-search');
      const r2 = await typeSearch('hardware');
      const r3 = await typeSearch('northgate install');
      const r4 = await typeSearch('zzz');
      const none = await js("!!document.querySelector('.proj-none')");
      log(`search: solar=${r1} | hardware=${r2} | 'northgate install'=${r3} | zzz=${r4 || '(none)'} none-msg=${none}`);
      await step('search by name', () => r1 === 'Warehouse solar installation');
      await step('search by type', () => r2 === 'CNC router build');
      await step('search multiple words', () => r3 === 'Warehouse solar installation');
      await step('no match message', () => r4 === '' && none);
      await step('clear filters', () => click('Clear filters', '.proj-none button'));
      await wait(150);
      await step('all back', async () => (await cards()).split('|').length === 3);
      await js(`(() => { const s = document.querySelector('.proj-filters select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'on_hold'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await wait(150);
      await step('status filter', async () => (await cards()) === 'CNC router build');
      await step('count label', () => js("document.querySelector('.proj-search-head .count').textContent === '1 of 3'"));
      await step('clear filters 2', () => click('Clear filters', '.proj-filters button'));

      // Recent activity: 10 per page with a pager
      const total = repo.countActivity();
      const lastPage = Math.ceil(total / 10);
      const actItems = () => js("[...document.querySelectorAll('.activity-card .tl-summary')].map((e) => e.textContent)");
      const pagerInfo = () => js("document.querySelector('.activity-foot .pager-info')?.textContent");
      const first = await actItems();
      log(`activity: total=${total} page1=${first.length} info="${await pagerInfo()}"`);
      await step('activity has more than one page', () => total > 10);
      await step('10 entries on page 1', () => first.length === 10);
      await step('pager info page 1', async () => (await pagerInfo()) === `1–10 of ${total} entries`);
      await step('page 1 is newest', () => first[0] === repo.listActivity({ limit: 1 })[0].summary);
      await step('prev disabled on page 1', () => js("document.querySelector('.activity-foot [aria-label=\"Previous page\"]').disabled"));
      await js("document.querySelector('.activity-foot').scrollIntoView({ block: 'end' })");
      await shot('02c-activity-page1');
      await step('next page', () => js("(() => { document.querySelector('.activity-foot [aria-label=\"Next page\"]').click(); return true; })()"));
      await wait(400);
      const second = await actItems();
      log(`activity page2=${second.length} info="${await pagerInfo()}"`);
      await step('page 2 different', () => second.length > 0 && second[0] !== first[0]);
      await step('page 2 matches db', () => second[0] === repo.listActivity({ limit: 1, offset: 10 })[0].summary);
      await step('pager info page 2', async () => (await pagerInfo()) === `11–${Math.min(20, total)} of ${total} entries`);
      await step('jump to last page', () => click(String(lastPage), '.activity-foot .pager-btn'));
      await wait(400);
      const last = await actItems();
      await step('last page size', () => last.length === total - (lastPage - 1) * 10);
      await step('next disabled on last', () => js("document.querySelector('.activity-foot [aria-label=\"Next page\"]').disabled"));
      await js("document.querySelector('.activity-foot').scrollIntoView({ block: 'end' })");
      await shot('02d-activity-last');
      await step('back to page 1', () => click('1', '.activity-foot .pager-btn'));
      await wait(400);
      await step('page 1 again', async () => (await actItems())[0] === first[0]);

      // Sidebar: projects by name, favorites pinned on top
      const sideNames = (sel) => js(`[...document.querySelectorAll('${sel} .side-project-name')].map((e) => e.textContent).join('|')`);
      const sideAll = async () => (await js("[...document.querySelectorAll('.side-projects > .side-project-row .side-project-name')].map((e) => e.textContent).join('|')"));
      log(`sidebar order: ${await sideAll()}`);
      await step('sidebar sorted by name', async () => (await sideAll()) === 'CNC router build|Inventory app v2|Warehouse solar installation');
      await step('overview sorted by name', async () => (await cards()) === 'CNC router build|Inventory app v2|Warehouse solar installation');
      await step('favorites hint when empty', () => js("!!document.querySelector('.side-favorites .side-hint')"));
      const starFor = (name) => js(`(() => { const r = [...document.querySelectorAll('.side-projects > .side-project-row')].find((e) => e.textContent.includes(${JSON.stringify(name)})); if (!r) return false; r.querySelector('.side-fav').click(); return true; })()`);
      await step('star solar', () => starFor('Warehouse solar installation'));
      await wait(300);
      await step('star inventory', () => starFor('Inventory app v2'));
      await wait(300);
      log(`favorites: ${await sideNames('.side-favorites')}`);
      await step('favorites listed by name', async () => (await sideNames('.side-favorites')) === 'Inventory app v2|Warehouse solar installation');
      await step('projects list still complete', async () => (await sideAll()) === 'CNC router build|Inventory app v2|Warehouse solar installation');
      await step('favorite saved', () => repo.listProjects().filter((p) => p.favorite).length === 2);
      await js("(() => { const r = document.querySelector('.side-favorites .side-project-row'); r.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); })()");
      win.webContents.sendInputEvent({ type: 'mouseMove', x: 120, y: 236 });
      await shot('02e-favorites');
      // remove one again from the Favorites section itself
      await step('unstar inventory', () => js("(() => { const r = [...document.querySelectorAll('.side-favorites .side-project-row')].find((e) => e.textContent.includes('Inventory')); r.querySelector('.side-fav').click(); return true; })()"));
      await wait(300);
      await step('favorites after removal', async () => (await sideNames('.side-favorites')) === 'Warehouse solar installation');

      await step('status bar links', () => js(`(() => { const h = [...document.querySelectorAll('.statusbar a')].map((a) => a.href); return h.join(' ') === 'https://jviaches.github.io/projecto/ https://github.com/jviaches/projecto https://github.com/jviaches/projecto/blob/main/LICENSE https://buymeacoffee.com/jviaches https://github.com/sponsors/jviaches https://projscope.com/'; })()`));
      await step('status bar lines up with the sidebar footer', () => js("(() => { const bar = document.querySelector('.statusbar').getBoundingClientRect(); const foot = document.querySelector('.side-foot').getBoundingClientRect(); return Math.abs(bar.top - foot.top) <= 1 && Math.abs(bar.bottom - window.innerHeight) <= 1; })()"));
      const fullSize = win.getSize();
      win.setSize(1024, 640);
      await wait(400);
      await step('status bar fits the smallest window', () => js("(() => { const b = document.querySelector('.statusbar'); return b.scrollWidth <= b.clientWidth; })()"));
      await shot('02e2-status-bar-small');
      win.setSize(...fullSize);
      await wait(400);

      await step('version next to the app name', () => js(`document.querySelector('.brand-version')?.textContent === 'v${pkg.version}'`));

      // GitHub link and the About / updates section of Settings
      const repoUrl = 'https://github.com/jviaches/projecto';
      await step('github link in sidebar', () => js(`document.querySelector('.side-foot a[href="${repoUrl}"]')?.target === '_blank'`));
      await step('open settings', () => js("(() => { document.querySelector('.side-foot .icon-btn[title^=\"Settings\"]').click(); return true; })()"));
      await wait(500);
      await shot('02f-settings-about');
      await step('support links in About', () => js(`(() => { const h = [...document.querySelectorAll('.support-links a')].map((a) => a.href); return h.length === 2 && h[0] === 'https://buymeacoffee.com/jviaches' && h[1] === 'https://github.com/sponsors/jviaches'; })()`));
      const about = await js("document.querySelector('.modal')?.textContent || ''");
      log(`about: version ${pkg.version} shown=${about.includes(pkg.version)}`);
      await step('about shows version', () => about.includes(`Version${pkg.version}`));
      await step('about links to the repository', () => js(`!!document.querySelector('.modal a[href="${repoUrl}"]')`));
      await step('update controls present', () => about.includes('Check for updates') && about.includes('Check for updates when Projecto starts'));
      await step('no update notice in sidebar', () => js("!document.querySelector('.update-notice')"));

      // Business details (printed on invoice PDFs): type a name, save, and read it back from the database
      await step('business section present', () => about.includes('Your business details') && about.includes('Save business details'));
      await step('type business name', () => js(`(() => {
        const input = [...document.querySelectorAll('.profile-form label')].find((l) => l.textContent.startsWith('Business name')).querySelector('input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Acme Solar Inc.');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true; })()`));
      await step('save business details', () => click('Save business details'));
      await wait(400);
      await step('business details stored', () => repo.getBusinessProfile().name === 'Acme Solar Inc.');
      await js("document.querySelector('.modal .modal-body, .modal')?.scrollTo?.(0, 0)");
      await shot('02g-settings-business');
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      await wait(200);

      await step('open project', () => click('Warehouse solar installation', '.side-project'));
      await wait(300);
      await step('header star is on', () => js("!!document.querySelector('.proj-title-row .fav-btn.on')"));
      await shot('03-overview');
      await step('files tab', () => click('Files', '.tab'));
      await shot('04-files');
      await step('open file drawer', () => click('roof-layout.svg', 'tr'));
      await wait(800);
      await shot('05-file-drawer');
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);

      // ---- PDF viewer: opens on click, sizes, wheel zoom, comments
      const view = (code) => js(`(() => { const v = document.querySelector('.pdf-viewer'); const sc = document.querySelector('.pdf-scroll'); ${code} })()`);
      const zoomPct = async () => Number(await view("return parseInt(document.querySelector('.pdf-zoom').textContent, 10);"));
      const wheel = (dy, shift = false) => view(`const r = sc.getBoundingClientRect(); return sc.dispatchEvent(new WheelEvent('wheel', { deltaY: ${dy}, shiftKey: ${shift}, clientX: r.left + r.width / 2, clientY: r.top + 200, bubbles: true, cancelable: true }));`); // false = the viewer took the wheel (zoom)
      const typeInto = (selector, text) => js(`(() => { const t = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, ${JSON.stringify(text)}); t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      const pdfVersion = repo.all("SELECT v.id FROM file_versions v JOIN files f ON f.id = v.file_id WHERE f.name = 'inverter-datasheet.pdf'")[0];

      await step('click a PDF opens the viewer', () => click('inverter-datasheet.pdf', 'tr'));
      await wait(1800);
      await step('viewer open, not the drawer', () => js("!!document.querySelector('.pdf-viewer') && !document.querySelector('.drawer')"));
      await step('viewer is 70% of the window', () => view("const w = v.getBoundingClientRect().width / innerWidth; return w > 0.66 && w < 0.74;"));
      await step('three pages, first one drawn', () => view("return document.querySelectorAll('.pdf-page').length === 3 && !!document.querySelector('.pdf-page canvas');"));
      await step('page counter', () => view("return v.querySelector('.pdf-bar').textContent.includes('/ 3');"));
      await shot('15-pdf-viewer');

      const z0 = await zoomPct();
      await wheel(-400);
      const z1 = await zoomPct();
      await wheel(500);
      const z2 = await zoomPct();
      log(`pdf zoom: ${z0}% -> wheel up ${z1}% -> wheel down ${z2}%`);
      await step('wheel up zooms in', () => z1 > z0);
      await step('wheel down zooms out', () => z2 < z1);
      await step('zoom keeps pages drawn', async () => { await wait(500); return view("return !!document.querySelector('.pdf-page canvas');"); });
      await step('switch to wheel scrolls', () => click('Wheel: zoom', 'button'));
      await step('scroll mode leaves the wheel alone', async () => (await wheel(300)) === true && (await zoomPct()) === z2);
      await step('ctrl + wheel still zooms in scroll mode', async () => {
        await view("const r = sc.getBoundingClientRect(); sc.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, ctrlKey: true, clientX: r.left + 300, clientY: r.top + 200, bubbles: true, cancelable: true })); return true;");
        return (await zoomPct()) > z2;
      });
      await step('shift + wheel scrolls in zoom mode', async () => {
        await click('Wheel: scroll', 'button');
        const before = await zoomPct();
        return (await wheel(200, true)) === true && (await zoomPct()) === before;
      });
      await step('fit width', async () => { await click('Fit width', 'button'); await wait(300); const z = await zoomPct(); return z > 20 && z <= 200; });

      // add a comment on page 1 by clicking a spot
      await step('comment tool shows click targets', async () => { await click('Comment', 'button'); await wait(200); return view("return document.querySelectorAll('.pdf-hit').length === 3;"); });
      await step('click a spot on page 1', () => view("const h = document.querySelector('.pdf-hit'); const r = h.getBoundingClientRect(); h.dispatchEvent(new MouseEvent('click', { clientX: r.left + r.width * 0.4, clientY: r.top + r.height * 0.3, bubbles: true })); return true;"));
      await wait(300);
      await step('new comment box opens', () => view("return !!document.querySelector('.pdf-comment.draft textarea') && !!document.querySelector('.pdf-pin.draft');"));
      await typeInto('.pdf-comment.draft textarea', 'Check the efficiency curve against the quote.');
      await step('add comment', () => click('Add comment', 'button'));
      await wait(400);
      const pinned = repo.listPdfComments(pdfVersion.id);
      log(`comments saved: ${JSON.stringify(pinned.map((c) => [c.page, Math.round(c.x * 100), Math.round(c.y * 100), c.resolved]))}`);
      await step('comment stored at that spot', () => pinned.length === 1 && pinned[0].page === 1 && Math.abs(pinned[0].x - 0.4) < 0.03 && Math.abs(pinned[0].y - 0.3) < 0.03);
      await step('pin and card shown', () => view("return document.querySelectorAll('.pdf-pin:not(.static)').length === 1 && document.querySelectorAll('.pdf-comment').length === 1;"));
      await step('comment is in History', () => repo.listActivity({ projectId: repo.listProjects().find((p) => p.name.startsWith('Warehouse')).id, entityType: 'file' }).some((a) => a.action === 'comment'));
      await shot('16-pdf-comment');
      await step('mark resolved', async () => { await view("document.querySelector('.pdf-comment-actions .icon-btn[title=\"Mark as resolved\"]').click(); return true;"); await wait(300); return repo.listPdfComments(pdfVersion.id)[0].resolved === 1; });
      const askDelete = async () => { await view("document.querySelector('.pdf-comment-actions .icon-btn[title=\\\"Delete\\\"]').click(); return true;"); await wait(200); };
      await step('delete asks Yes/No', async () => { await askDelete(); return (await js("[...document.querySelectorAll('.confirm-layer .modal-foot button')].map((b) => b.textContent).join('|') === 'No|Yes' && document.activeElement.textContent === 'No'")) && repo.listPdfComments(pdfVersion.id).length === 1; });
      await step('Escape answers No and keeps the viewer open', async () => { await js("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await wait(200); return (await js("!document.querySelector('.confirm-layer') && !!document.querySelector('.pdf-viewer')")) && repo.listPdfComments(pdfVersion.id).length === 1; });
      await step('delete comment', async () => { await askDelete(); await click('Yes', '.confirm-layer .modal-foot button'); await wait(300); return repo.listPdfComments(pdfVersion.id).length === 0; });

      // sizes
      await step('full screen', async () => { await click('Full screen', 'button'); await wait(900); return view("return v.classList.contains('full') && Math.abs(v.getBoundingClientRect().width - innerWidth) < 2;"); });
      log(`window full screen: ${win.isFullScreen()}`);
      await step('window itself is full screen', () => win.isFullScreen());
      await shot('17-pdf-fullscreen');
      await step('Esc leaves full screen first', async () => { await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(900); return view("return !v.classList.contains('full');") && !win.isFullScreen(); });
      await step('Esc closes the viewer', async () => { await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300); return js("!document.querySelector('.pdf-viewer')"); });

      // the file drawer offers the viewer too, and Escape closes only the viewer, not the drawer beneath it
      await step('row menu offers the viewer', () => js(`(() => { const tr = [...document.querySelectorAll('tr')].find((r) => r.textContent.includes('inverter-datasheet.pdf')); const b = tr.querySelectorAll('.menu-wrap .icon-btn'); b[b.length - 1].click(); return true; })()`));
      await wait(200);
      await step('open details from the menu', () => click('Details & versions', '.menu-item'));
      await wait(600);
      await step('drawer shows a viewer card', () => js("!!document.querySelector('.drawer .pdf-card') && !document.querySelector('.drawer iframe')"));
      await shot('15b-pdf-drawer-card');
      await step('viewer opens over the drawer', async () => { await click('View and comment', 'button'); await wait(1500); return js("!!document.querySelector('.pdf-viewer canvas') && !!document.querySelector('.drawer')"); });
      // a real key press starts at the page, not at the window, so the viewer's capture listener sees it first
      await step('Escape closes only the viewer', async () => { await js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(300); return js("!document.querySelector('.pdf-viewer') && !!document.querySelector('.drawer')"); });
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      await wait(300);

      // a file that is not a real PDF says so, and still offers the default app
      await step('broken PDF shows a message', async () => { await click('contract-signed.pdf', 'tr'); await wait(1500); return view("return v.textContent.includes('could not be shown');"); });
      await step('close with the X', async () => { await view("v.querySelector('.icon-btn[title^=\"Close\"]').click(); return true;"); await wait(300); return js("!document.querySelector('.pdf-viewer')"); });

      await step('section filter', () => click('Equipment', '.chip'));
      await shot('06-files-section');
      await step('General chip on files', () => click('General', '.chip'));
      await wait(400);
      const generalFiles = await js("[...document.querySelectorAll('.file-name > span:first-child')].map((e) => e.textContent).join(',')");
      log(`General files: ${generalFiles}`);
      await step('General shows only General files', () => generalFiles === 'contract-signed.pdf');
      await step('all sections', () => click('All', '.chip'));
      await step('invoices tab', () => click('Invoices', '.tab'));
      await shot('07-invoices');
      // The row menu must sit on top of the table, fully visible (not clipped by the table's panel)
      const menuCheck = `(() => {
        const btns = document.querySelectorAll('.table-card tbody tr:last-child .menu-wrap .icon-btn');
        const btn = btns[btns.length - 1];
        if (!btn) return 'no menu button';
        btn.click();
        return new Promise((res) => setTimeout(() => {
          const m = document.querySelector('.menu-floating');
          if (!m) return res('menu not open');
          const r = m.getBoundingClientRect();
          const b = btn.getBoundingClientRect();
          const inView = r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
          const items = [...m.querySelectorAll('.menu-item')];
          const allHit = items.every((it) => { const q = it.getBoundingClientRect(); return m.contains(document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)); });
          res(JSON.stringify({ inView, allHit, items: items.length, opensUp: r.bottom <= b.top, top: Math.round(r.top), bottom: Math.round(r.bottom), btnTop: Math.round(b.top) }));
        }, 150));
      })()`;
      const down = await js(menuCheck);
      log(`menu (full window): ${down}`);
      await shot('07b-row-menu');
      await step('row actions not clipped', () => js(`(() => {
        const card = document.querySelector('.table-card').getBoundingClientRect();
        return [...document.querySelectorAll('.table-card tbody .row-actions .icon-btn, .table-card tbody .row-actions .btn')]
          .every((b) => { const r = b.getBoundingClientRect(); return r.right <= card.right && r.left >= card.left; })
          && document.querySelector('.table-card').scrollWidth <= document.querySelector('.table-card').clientWidth;
      })()`));
      await step('menu visible below', () => { const r = JSON.parse(down); return r.inView && r.allHit && r.items >= 2 && !r.opensUp; });
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      const [w0, h0] = win.getContentSize();
      win.setContentSize(w0, 700);
      await wait(900);
      const up = await js(menuCheck);
      log(`menu (short window): ${up}`);
      await shot('07c-row-menu-up');
      await step('menu flips up', () => { const r = JSON.parse(up); return r.inView && r.allHit && r.opensUp; });
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      await step('menu closes', () => js("!document.querySelector('.menu-floating')"));
      win.setContentSize(w0, h0);
      await wait(300);

      // Sortable columns: ascending, descending, then back to the original order
      const column = (n) => js(`[...document.querySelectorAll('.table-card tbody tr')].map((r) => r.children[${n}].textContent.trim().replace(/\\s+/g, ' '))`);
      const sortBy = async (label) => { await js(`[...document.querySelectorAll('.table-card th .sort-btn')].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click()`); await wait(150); };
      const money = (s) => Number(s.replace(/[^0-9.]/g, ''));
      const original = await column(0);
      await sortBy('Party');
      const asc = await column(1);
      const sortedOk = (xs, dir) => xs.every((x, i) => !i || !x || !xs[i - 1] || x === '—' || xs[i - 1] === '—'
        || (dir === 'asc' ? xs[i - 1].localeCompare(x) <= 0 : xs[i - 1].localeCompare(x) >= 0));
      log(`sort party asc: ${asc.join(' | ')}`);
      await step('sort by party ascending', () => sortedOk(asc, 'asc'));
      await shot('07d-sorted');
      await sortBy('Party');
      const desc = await column(1);
      await step('sort by party descending', () => sortedOk(desc, 'desc') && desc.join() !== asc.join());
      await sortBy('Party');
      await step('third click restores original order', async () => (await column(0)).join() === original.join());
      await sortBy('Total');
      const totals = (await column(6)).map(money);
      log(`sort total asc: ${totals.join(', ')}`);
      await step('sort by total ascending', () => totals.every((x, i) => !i || totals[i - 1] <= x));
      await sortBy('Total'); await sortBy('Total'); // back to original
      // an invoice to a client can be saved as a PDF from its row menu; an expense cannot
      const menuLabels = (row) => js(`(() => new Promise((res) => {
        const tr = [...document.querySelectorAll('.table-card tbody tr')].find((r) => r.textContent.includes(${JSON.stringify(row)}));
        const btns = tr.querySelectorAll('.menu-wrap .icon-btn');
        btns[btns.length - 1].click();
        setTimeout(() => { const t = [...document.querySelectorAll('.menu-floating .menu-item')].map((e) => e.textContent.trim()); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); setTimeout(() => res(t.join('|')), 150); }, 200);
      }))()`);
      const incomeMenu = await menuLabels('NL-2026-044');
      const expenseMenu = await menuLabels('SP-88412');
      log(`menus: income=${incomeMenu} expense=${expenseMenu}`);
      await step('income row offers Save as PDF', () => incomeMenu.includes('Save as PDF'));
      await step('expense row does not', () => !expenseMenu.includes('Save as PDF'));
      await js(`document.body.click()`);
      await wait(200);
      await step('open itemized invoice',() => click('SP-88412', 'tr'));
      await wait(500);
      await step('items shown', () => js("document.querySelectorAll('.item-row').length === 4"));
      await shot('08-invoice-items');
      await step('open item image', () => js("(() => { const b = document.querySelector('.img-pick.has-img'); b.click(); return !!b; })()"));
      await wait(400);
      await shot('08b-item-image');
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      await wait(200);
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      await wait(200);
      await step('new invoice modal', () => click('Invoice to client'));
      await wait(300);
      await step('focus first line', () => js("(() => { const el = document.querySelector('.item-main input'); el.focus(); return !!el; })()"));
      win.webContents.insertText('Final commissioning');
      await step('focus price', () => js("(() => { const el = document.querySelectorAll('.item-row > input')[2]; el.focus(); return !!el; })()"));
      win.webContents.insertText('4800');
      await step('add line', () => click('Add line'));
      await wait(200);
      win.webContents.insertText('As-built drawings');
      await step('focus qty 2', () => js("(() => { const el = document.querySelectorAll('.item-row')[1].querySelectorAll(':scope > input')[0]; el.select(); return !!el; })()"));
      win.webContents.insertText('2');
      await step('focus price 2', () => js("(() => { const el = document.querySelectorAll('.item-row')[1].querySelectorAll(':scope > input')[2]; el.focus(); return !!el; })()"));
      win.webContents.insertText('350');
      await step('pick HST', () => js(`(() => { const s = document.querySelector('.sum-row.tax select'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, '13'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`));
      await wait(200);
      await shot('08c-new-invoice');
      await step('save new invoice', () => click('Add', '.modal-foot button'));
      await wait(500);
      const created = repo.all("SELECT * FROM invoices WHERE number IS NULL AND kind = 'income' ORDER BY id DESC LIMIT 1")[0];
      log(`new invoice: amount=${created?.amount} tax=${created?.tax} items=${created && repo.listItems(created.id).map((x) => `${x.description}|${x.quantity}|${x.unit_price}`).join(';')}`);
      await step('new invoice saved', () => created && created.amount === 5500 && created.tax === 715);
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      // An expense offers an obvious way to upload the receipt
      await step('open new expense', () => js("(() => { const b = [...document.querySelectorAll('.toolbar button')].find((x) => x.textContent.trim() === 'Expense'); b.click(); return !!b; })()"));
      await wait(300);
      await step('expense has an upload button', () => js("(() => { const m = document.querySelector('.modal'); return m.textContent.includes('Receipt or bill') && [...m.querySelectorAll('.attach-drop button')].some((b) => b.textContent.trim() === 'Upload file…'); })()"));
      await step('every line can have its own section', () => js("document.querySelectorAll('.modal .item-row .item-section').length >= 1 && document.querySelector('.item-section option:nth-child(2)') !== null"));
      await wait(600);
      await shot('08d-expense-upload');
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      await wait(200);
      await step('tasks tab', () => click('Tasks', '.tab'));
      await shot('09-tasks');
      // Adding a task with the button (Enter also works)
      const taskCount = () => repo.get('SELECT COUNT(*) AS n FROM tasks').n;
      const tasksBefore = taskCount();
      await step('add-task button is off while the box is empty', () => js("document.querySelector('.quick-add button[type=submit]').disabled"));
      await js(`(() => { const t = document.querySelector('.quick-add input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(t, 'Task added with the button'); t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await wait(100);
      await step('add-task button turns on when typing', () => js("!document.querySelector('.quick-add button[type=submit]').disabled"));
      await js("document.querySelector('.quick-add button[type=submit]').click()");
      await wait(400);
      await step('button creates the task and clears the box', async () => taskCount() === tasksBefore + 1 && (await js("document.querySelector('.quick-add input').value === ''")));
      await step('notes tab', () => click('Notes', '.tab'));
      await wait(500);
      await step('pick note', () => click('Site visit', '.note-item'));
      await wait(400);
      await step('revisions', () => click('1 revision'));
      await shot('10-notes');
      await step('time tab', () => click('Time', '.tab'));
      await shot('11a-time-running');
      await step('stop timer', () => click('Stop & log'));
      await wait(500);
      await step('timer gone', () => js("!document.querySelector('.timer-card.running') && !document.querySelector('.side-timer')"));
      await step('focus duration', () => js("(() => { const el = document.querySelector('.duration-input input'); el.focus(); return !!el; })()"));
      win.webContents.insertText('1:15');
      await step('focus description', () => js("(() => { const el = document.querySelector('.log-form input.grow'); el.focus(); return !!el; })()"));
      win.webContents.insertText('Cable tray planning');
      await step('log entry', () => click('Log', '.log-form button'));
      await wait(500);
      await step('entry listed', () => js("[...document.querySelectorAll('.time-desc')].some((e) => e.textContent === 'Cable tray planning')"));
      await step('stopped entry listed', () => js("[...document.querySelectorAll('.time-desc')].some((e) => e.textContent === 'Rows 3 and 4')"));
      await shot('11b-time');
      const solarId = repo.listProjects().find((p) => p.name.startsWith('Warehouse')).id;
      const spent = () => js("document.querySelector('.period-total strong').textContent");
      const asText = (m) => (m < 60 ? `${m}m` : m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`);
      await step('time frame is this month by default', async () => (await js("document.querySelector('.period-pick select').value")) === 'month' && (await spent()) === asText(repo.projectTime(solarId).total));
      await shot('10b-time-frame');
      await js(`(() => { const s = document.querySelector('.period-pick select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'all'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await wait(400);
      await step('time frame can be changed', async () => (await spent()) === asText(repo.projectTime(solarId, { range: 'all' }).total));
      await js(`(() => { const s = document.querySelector('.period-pick select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'custom'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await wait(400);
      await step('custom dates are offered', () => js("document.querySelectorAll('.period-pick input[type=date]').length === 2"));
      await shot('10c-time-frame-custom');
      await js(`(() => { const s = document.querySelector('.period-pick select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'month'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await wait(300);
      await step('project charts on the time tab', () => js("document.querySelectorAll('.time-charts .chart-card').length >= 3 && !!document.querySelector('.time-charts svg path')"));
      await step('charts can be hidden', async () => { await click('Charts', '.charts-toggle'); await wait(150); const hidden = await js("!document.querySelector('.time-charts .chart-card')"); await click('Charts', '.charts-toggle'); await wait(300); return hidden && (await js("!!document.querySelector('.time-charts .chart-card')")); });
      await shot('11c-time-charts');
      log(`db: ${JSON.stringify(repo.timeSummary(repo.listProjects().find((p) => p.name.startsWith('Warehouse')).id), ['total', 'billable', 'week', 'value'])}`);
      await step('history tab', () => click('History', '.tab'));
      await shot('11-history');
      await step('edit CNC project', () => click('CNC router build', '.side-project'));
      await wait(500);
      await shot('12a-project-with-image');
      await step('edit modal', () => click('Edit'));
      await shot('12b-edit-project-image');
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      await wait(200);

      // Deleting sections: General has no menu; "No" moves files to General; "Yes" sends them to Trash
      const cncId = repo.listProjects().find((x) => x.name === 'CNC router build').id;
      await step('General chip', () => click('General', '.chip'));
      await wait(200);
      await step('General filter shows only General files', () => js("[...document.querySelectorAll('.file-name > span:first-child, .table-card td')].length >= 0 && document.querySelector('.chip.active')?.textContent === 'General'"));
      await step('General cannot be deleted', () => js("!document.querySelector('.section-bar .menu-wrap') && !!document.querySelector('.section-note')"));
      await step('Firmware chip', () => click('Firmware', '.chip'));
      await wait(200);
      await step('section menu', () => js("(() => { const b = document.querySelector('.section-bar .menu-wrap .icon-btn'); b.click(); return !!b; })()"));
      await wait(150);
      await step('delete section item', () => click('Delete section', '.menu-floating button'));
      await wait(400);
      await step('dialog asks about 1 file', () => js("document.querySelector('.delete-question')?.textContent.includes('1 file')"));
      await step('answer No', () => click('No, move files to General', '.modal-foot button'));
      await wait(500);
      const afterNo = repo.listFiles(cncId, { sectionId: null }).map((f) => f.name).join(',');
      log(`after No: General files = ${afterNo}; sections = ${repo.listSections(cncId).map((s) => s.name).join(',')}`);
      await step('No moved file to General', () => afterNo === 'grbl-config.h' && !repo.listSections(cncId).some((s) => s.name === 'Firmware'));

      await step('Mechanical chip', () => click('Mechanical', '.chip'));
      await wait(200);
      await step('section menu 2', () => js("(() => { const b = document.querySelector('.section-bar .menu-wrap .icon-btn'); b.click(); return !!b; })()"));
      await wait(150);
      await step('delete section item 2', () => click('Delete section', '.menu-floating button'));
      await wait(400);
      await shot('12c-delete-section-dialog');
      await step('dialog mentions task', () => js("document.querySelector('.delete-section').textContent.includes('1 task will move to General')"));
      await step('answer Yes', () => click('Yes, delete files', '.modal-foot button'));
      await wait(500);
      const all = repo.listFiles(cncId, { includeDeleted: true });
      log(`after Yes: ${all.map((f) => `${f.name}:${f.deleted_at ? 'trash' : f.section_name || 'General'}`).join(', ')}; task section = ${repo.listTasks(cncId)[0].section_id}`);
      await step('Yes trashed files', () => all.filter((f) => f.deleted_at).map((f) => f.name).sort().join(',') === 'frame.step,gantry.step');
      await step('task kept in General', () => repo.listTasks(cncId)[0].section_id === null);
      await step('back to All', () => js("document.querySelector('.chip.active')?.textContent === 'All'"));
      await shot('12d-after-section-delete');
      await step('new project modal', () => click('', '.side-head .icon-btn'));
      await shot('12-new-project');
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))`);
      await wait(200);
      win.webContents.insertText('roof');
      await wait(500);
      await shot('13-search');
      for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Escape' });
      await wait(200);

      // ---------- Reports ----------
      const { dialog, shell } = require('electron');
      const saved = [];
      dialog.showSaveDialog = async (_w, opts) => {
        const file = path.join(out, path.basename(opts.defaultPath));
        saved.push(file);
        return { canceled: false, filePath: file };
      };
      shell.showItemInFolder = () => {};
      await js("localStorage.removeItem('projecto.report.filters')");
      await step('open reports', () => click('Reports', '.side-link'));
      await wait(700);
      const rows = () => js("document.querySelectorAll('.report-invoices tbody tr').length");
      const rowProjects = () => js("[...new Set([...document.querySelectorAll('.report-invoices tbody tr .rp-name .truncate')].map((e) => e.textContent))].sort().join('|')");
      const year = String(new Date().getFullYear());
      const base = { from: `${year}-01-01`, to: `${year}-12-31`, statuses: ['open', 'paid'] };
      const expect = (f) => repo.report({ ...base, ...f }).invoices.length;
      log(`reports default rows=${await rows()} expected=${expect({})}`);
      await step('reports default = this year, open+paid', async () => (await rows()) === expect({}));
      await shot('14-reports');
      const reportTotals = async () => (await js("[...document.querySelectorAll('.report-invoices tbody tr')].map((r) => r.children[7].textContent)")).map((s) => Number(s.replace(/[^0-9.]/g, '')));
      const reportSort = async () => { await js("[...document.querySelectorAll('.report-invoices th .sort-btn')].find((b) => b.textContent.trim() === 'Total').click()"); await wait(150); };
      const before = (await reportTotals()).join();
      await reportSort();
      const rt = await reportTotals();
      await step('reports sort by total ascending', () => rt.every((x, i) => !i || rt[i - 1] <= x));
      await reportSort();
      const rd = await reportTotals();
      await step('reports sort by total descending', () => rd.every((x, i) => !i || rd[i - 1] >= x));
      await reportSort();
      await step('reports sort cleared', async () => (await reportTotals()).join() === before);
      await step('business only', () => click('Business', '.seg button'));
      await wait(500);
      log(`reports business rows=${await rows()} projects=${await rowProjects()}`);
      await step('business rows', async () => (await rows()) === expect({ use: 'business' }));
      await step('no personal projects listed', async () => !(await rowProjects()).includes('CNC'));
      await step('expenses only chip', () => click('Expenses', '.chip-row .chip'));
      await wait(500);
      await step('business expenses rows', async () => (await rows()) === expect({ use: 'business', kinds: ['expense'] }));
      await step('summary hides income', () => js("![...document.querySelectorAll('.rs-label')].some((e) => e.textContent.startsWith('Income'))"));
      await shot('14b-business-expenses');
      // pick one project in the multi-select
      await step('open project picker', () => click('Project', '.ms-trigger'));
      await wait(200);
      await shot('14c-project-picker');
      await step('pick solar', () => js("(() => { const o = [...document.querySelectorAll('.ms-option')].find((e) => e.textContent.includes('Warehouse')); if (!o) return false; o.querySelector('input').click(); return true; })()"));
      await wait(500);
      for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Escape' });
      await step('single project', async () => (await rowProjects()) === 'Warehouse solar installation');
      // presets
      await step('open presets', () => click('Presets', 'button'));
      await wait(200);
      await step('personal preset', () => click('Personal / hobby spending', '.menu-item'));
      await wait(600);
      log(`reports personal rows=${await rows()} projects=${await rowProjects()}`);
      await step('personal rows', async () => (await rows()) === expect({ use: 'personal', kinds: ['expense'] }) && (await rowProjects()) === 'CNC router build');
      await shot('14d-personal');
      await step('open presets 2', () => click('Presets', 'button'));
      await wait(200);
      await step('tax preset', () => click('Business expenses, last tax year', '.menu-item'));
      await wait(600);
      const lastYear = String(new Date().getFullYear() - 1);
      await step('tax preset dates', () => js(`document.querySelector('input[aria-label="From"]').value === '${lastYear}-01-01' && document.querySelector('input[aria-label="To"]').value === '${lastYear}-12-31'`));
      await step('tax preset rows', async () => (await rows()) === repo.report({ from: `${lastYear}-01-01`, to: `${lastYear}-12-31`, use: 'business', kinds: ['expense'], statuses: ['open', 'paid'] }).invoices.length);
      await shot('14e-tax-preset-empty');
      // back to the business view for this year and export it
      await step('open presets 3', () => click('Presets', 'button'));
      await wait(200);
      await step('profit preset', () => click('Business income & expenses', '.menu-item'));
      await wait(600);
      await step('export menu', () => click('Export', 'button'));
      await wait(200);
      await step('export csv', () => click('CSV: one row per invoice', '.menu-item'));
      await wait(800);
      await step('export csv items', async () => { await click('Export', 'button'); await wait(200); return click('CSV: one row per line item', '.menu-item'); });
      await wait(800);
      await step('export pdf', async () => { await click('Export', 'button'); await wait(200); return click('PDF of this page', '.menu-item'); });
      await wait(2500);
      log(`exported: ${saved.map((f) => path.basename(f)).join(', ')}`);
      const bizRows = repo.report({ ...base, use: 'business' }).invoices.length;
      const csvFile = saved.find((f) => f.endsWith('.csv') && !f.includes('line items'));
      const csvText = csvFile && fs.existsSync(csvFile) ? fs.readFileSync(csvFile, 'utf8') : '';
      const csvLines = csvText.replace(/^\ufeff/, '').trim().split('\r\n');
      log(`csv: ${csvLines.length - 1} rows; header: ${csvLines[0]}`);
      await step('csv rows', () => csvLines.length - 1 === bizRows && csvText.startsWith('\ufeffDate,Project,Use'));
      const itemsFile = saved.find((f) => f.includes('line items'));
      await step('csv items written', () => !!itemsFile && fs.readFileSync(itemsFile, 'utf8').includes('Mono PERC panel 450 W'));
      const pdfFile = saved.find((f) => f.endsWith('.pdf'));
      const pdf = pdfFile && fs.existsSync(pdfFile) ? fs.readFileSync(pdfFile) : Buffer.alloc(0);
      log(`pdf: ${pdf.length} bytes`);
      await step('pdf written', () => pdf.subarray(0, 4).toString() === '%PDF' && pdf.length > 10000);
      await js("document.querySelector('.main').scrollTo(0, 0)");
      await shot('14f-business-this-year');
      // Tasks of every project on one board
      await step('open the tasks screen', () => click('Tasks', '.side-link'));
      await wait(600);
      const openTasks = repo.allTasks();
      await step('board shows the tasks of all projects', () => js(`document.querySelectorAll('.project-task').length === ${openTasks.length} && document.querySelectorAll('.project-task .avatar').length === ${openTasks.length}`));
      await step('each project has its own color', () => js(`(() => { const m = new Map(); for (const c of document.querySelectorAll('.project-task')) m.set(c.querySelector('.task-project').textContent, c.style.getPropertyValue('--project')); return m.size > 1 && new Set(m.values()).size === m.size; })()`));
      await shot('15-all-tasks');
      const moving = openTasks.find((x) => x.status === 'todo');
      await js(`(() => { const c = [...document.querySelectorAll('.column[data-status=todo] .project-task')].find((e) => e.querySelector('.task-title').textContent === ${JSON.stringify(moving.title)}); c.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() })); return true; })()`);
      await wait(150);
      await js("(() => { document.querySelector('.column[data-status=doing]').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })); return true; })()");
      await wait(600);
      await step('moving a card updates the task in its project', () => repo.listTasks(moving.project_id).find((x) => x.id === moving.id).status === 'doing');
      await shot('15b-all-tasks-moved');
      // Time can be logged from the task dialog
      const title = JSON.stringify(moving.title);
      const loggedOn = () => repo.listTasks(moving.project_id).find((x) => x.id === moving.id).logged_minutes;
      const fillInput = (selector, value) => js(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(value)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      const openTask = () => js(`(() => { [...document.querySelectorAll('.project-task')].find((e) => e.querySelector('.task-title').textContent === ${title}).click(); return true; })()`);
      const startMinutes = loggedOn();
      await step('open a task from the board', openTask);
      await wait(500);
      await step('type a duration in the task dialog', () => fillInput('.task-log input[aria-label=Duration]', '45m'));
      await wait(200);
      await step('press Log time', () => click('Log time', '.task-log button'));
      await wait(700);
      await step('time is logged on the task and the dialog stays open', () => loggedOn() === startMinutes + 45 && js("!!document.querySelector('.task-log')"));
      await step('the dialog shows the new total and an empty duration', () => js(`document.querySelector('.task-log header strong').textContent !== '0m' && document.querySelector('.task-log input[aria-label=Duration]').value === ''`));
      await shot('15c-task-log-time');
      await step('type a duration and leave it', () => fillInput('.task-log input[aria-label=Duration]', '0:15'));
      await wait(200);
      await step('Save logs the typed time too', () => click('Save & log time', '.modal-foot button'));
      await wait(700);
      await step('both entries are on the task', () => loggedOn() === startMinutes + 60 && js("!document.querySelector('.task-log')"));
    } catch (e) {
      errors.push(`smoke crashed: ${e.stack || e}`);
    }
    log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'NO ERRORS');
    app.quit();
  });
};

module.exports.seed = seed; // reused by scripts/demo.cjs to record the website animations
