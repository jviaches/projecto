const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Repo, timeRange } = require('../electron/repo.cjs');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'projecto-test-'));
  const repo = new Repo(path.join(dir, 'data'));
  const src = path.join(dir, 'src');
  fs.mkdirSync(src);
  const write = (name, content) => {
    const p = path.join(src, name);
    fs.writeFileSync(p, content);
    return p;
  };
  return { repo, dir, write, cleanup: () => { repo.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('project with sections, update history', () => {
  const { repo, cleanup } = setup();
  try {
    const p = repo.createProject({ name: 'Solar install', kind: 'Installation', sections: ['Hardware', 'Permits', ''] });
    assert.equal(p.sections.length, 2);
    assert.equal(p.status, 'planning');
    assert.equal(p.currency, 'CAD');
    repo.updateProject(p.id, { status: 'active' });
    repo.updateProject(p.id, { status: 'active' }); // no-op, no history entry
    repo.updateProject(p.id, { budget: '12500', client: 'ACME' });
    assert.throws(() => repo.updateProject(p.id, { budget: 'abc' }));
    assert.throws(() => repo.updateProject(p.id, { name: '  ' }));
    const hist = repo.listActivity({ projectId: p.id });
    assert.deepEqual(hist.map((h) => h.action), ['updated', 'status', 'created', 'created', 'created']);
    assert.match(hist[0].data.changes.join('|'), /Budget: — → 12500/);
    assert.equal(repo.getProject(p.id).budget, 12500);
  } finally { cleanup(); }
});

test('project website and folder: normalised, validated, kept in history', () => {
  const { repo, cleanup } = setup();
  try {
    const p = repo.createProject({ name: 'Site', website: ' example.com/app ', folder: ' C:\Work\Site ' });
    assert.equal(p.website, 'https://example.com/app');
    assert.equal(p.folder, 'C:\Work\Site');
    assert.equal(repo.updateProject(p.id, { website: 'http://localhost:3000' }).website, 'http://localhost:3000/');
    assert.throws(() => repo.updateProject(p.id, { website: 'javascript:alert(1)' }), /Website/);
    assert.throws(() => repo.updateProject(p.id, { website: 'ftp://x.org' }), /http/);
    const cleared = repo.updateProject(p.id, { website: '', folder: '' });
    assert.equal(cleared.website, null);
    assert.equal(cleared.folder, null);
    assert.match(repo.listActivity({ projectId: p.id })[0].data.changes.join('|'), /Website/);
  } finally { cleanup(); }
});

test('files: versioning by name, dedupe, unchanged detection, restore, trash, purge', async () => {
  const { repo, write, cleanup } = setup();
  try {
    const p = repo.createProject({ name: 'Robot arm', sections: ['Hardware', 'Software'] });
    const [hw, sw] = p.sections;
    const a1 = write('wiring.pdf', 'rev A');
    let r = await repo.addFiles(p.id, hw.id, [a1]);
    assert.equal(r[0].status, 'created');
    assert.equal((await repo.addFiles(p.id, hw.id, [a1]))[0].status, 'unchanged');

    fs.writeFileSync(a1, 'rev B');
    r = await repo.addFiles(p.id, hw.id, [a1], { note: 'fixed pinout' });
    assert.deepEqual([r[0].status, r[0].versionNo], ['versioned', 2]);

    // Same name in another section is a different file
    r = await repo.addFiles(p.id, sw.id, [a1]);
    assert.equal(r[0].status, 'created');

    const fileId = repo.listFiles(p.id, { sectionId: hw.id })[0].id;
    const f = repo.getFile(fileId);
    assert.deepEqual(f.versions.map((v) => v.version_no), [2, 1]);
    assert.equal(f.category, 'Document');

    // Restore v1 -> v3 with v1 content; blob shared
    const v1 = f.versions.find((v) => v.version_no === 1);
    r = repo.restoreVersion(v1.id);
    assert.equal(r.versionNo, 3);
    const f2 = repo.getFile(fileId);
    assert.equal(f2.versions[0].blob_hash, v1.blob_hash);
    assert.equal(fs.readFileSync(repo.getVersion(f2.versions[0].id).blobPath, 'utf8'), 'rev A');
    assert.equal(repo.blobs.list().length, 2); // rev A + rev B, stored once each

    // Move and rename
    repo.updateFile(fileId, { section_id: null });
    assert.equal(repo.listFiles(p.id, { sectionId: null }).length, 1);
    assert.throws(() => repo.updateFile(fileId, { section_id: 99999 }));

    // Trash & restore
    repo.deleteFile(fileId);
    assert.equal(repo.listFiles(p.id).length, 1);
    assert.equal(repo.listFiles(p.id, { includeDeleted: true }).length, 2);
    repo.restoreFile(fileId);
    assert.equal(repo.listFiles(p.id).length, 2);

    // Purge removes blobs nobody else uses (rev B is still used by the Software copy)
    await repo.purgeFile(fileId);
    assert.equal(repo.blobs.list().length, 1);

    const actions = repo.listActivity({ projectId: p.id, entityType: 'file' }).map((a) => a.action);
    assert.deepEqual(actions, ['purged', 'restored', 'deleted', 'moved', 'restore', 'created', 'version', 'created']);
  } finally { cleanup(); }
});

test('invoices: totals per currency, overdue, status history', () => {
  const { repo, cleanup } = setup();
  try {
    const p = repo.createProject({ name: 'Website', currency: 'eur' });
    assert.equal(p.currency, 'EUR');
    const i1 = repo.createInvoice(p.id, { kind: 'income', number: '2026-01', party: 'Client', amount: '1000', tax: 200, due_date: '2000-01-01' });
    repo.createInvoice(p.id, { kind: 'expense', party: 'Hosting', amount: 50.555, status: 'paid' });
    repo.createInvoice(p.id, { kind: 'expense', party: 'Draft', amount: 999, status: 'draft' });
    repo.createInvoice(p.id, { kind: 'expense', party: 'US vendor', amount: 10, currency: 'usd' });
    assert.throws(() => repo.createInvoice(p.id, { kind: 'weird' }));
    assert.throws(() => repo.createInvoice(p.id, { amount: 'x' }));

    const totals = repo.invoiceTotals(p.id);
    const eur = totals.find((t) => t.currency === 'EUR');
    assert.equal(eur.income, 1200);
    assert.equal(eur.incomeOutstanding, 1200);
    assert.equal(eur.overdue, 1200);
    assert.equal(eur.expense, 50.56);
    assert.equal(totals.find((t) => t.currency === 'USD').expense, 10);

    const list = repo.listInvoices(p.id);
    assert.equal(list.find((i) => i.id === i1.id).overdue, 1);

    const paid = repo.updateInvoice(i1.id, { status: 'paid' });
    assert.ok(paid.paid_at);
    assert.equal(repo.listActivity({ projectId: p.id, entityType: 'invoice' })[0].summary, 'Invoice #2026-01 (Client) marked paid');
  } finally { cleanup(); }
});

test('overview money: per currency, drafts and cancelled left out, share per project', () => {
  const { repo, cleanup } = setup();
  try {
    const { localDate } = require('../electron/repo.cjs');
    const day = localDate();
    const a = repo.createProject({ name: 'A' });
    const b = repo.createProject({ name: 'B' });
    const mk = (p, o) => repo.createInvoice(p.id, { issue_date: day, status: 'paid', ...o });
    mk(a, { kind: 'income', party: 'X', amount: 1000, tax: 50 });
    mk(b, { kind: 'income', party: 'Y', amount: 300 });
    mk(a, { kind: 'expense', party: 'Z', amount: 200 });
    mk(a, { kind: 'expense', party: 'Draft', amount: 999, status: 'draft' });
    mk(b, { kind: 'expense', party: 'Gone', amount: 888, status: 'cancelled' });
    mk(b, { kind: 'income', party: 'Abroad', amount: 70, currency: 'EUR' });
    const m = repo.overviewMoney('all');
    assert.deepEqual(m.currencies.map((c) => c.currency), ['CAD', 'EUR']);
    const cad = m.currencies[0];
    assert.equal(cad.income, 1350);
    assert.equal(cad.expense, 200);
    assert.equal(cad.net, 1150);
    assert.equal(cad.previous, null);
    assert.deepEqual(cad.projects.map((x) => [x.name, x.income, x.expense]), [['A', 1050, 200], ['B', 300, 0]]);
    assert.equal(m.currencies[1].income, 70);
    const year = repo.overviewMoney('year');
    assert.equal(year.currencies[0].income, 1350);
    assert.deepEqual(year.currencies[0].previous, { income: 0, expense: 0, net: 0 });
    assert.deepEqual(repo.overviewMoney('month').range.key, 'month');
  } finally { cleanup(); }
});

test('tasks and notes with revisions; section delete moves items to General', () => {
  const { repo, cleanup } = setup();
  try {
    const p = repo.createProject({ name: 'Garage', sections: ['Electrical'] });
    const sec = p.sections[0];
    const t = repo.createTask(p.id, { title: 'Pull wire', section_id: sec.id, due_date: '2000-01-01' });
    repo.updateTask(t.id, { status: 'done' });
    assert.ok(repo.listTasks(p.id)[0].completed_at);
    assert.equal(repo.listActivity({ projectId: p.id, entityType: 'task' })[0].action, 'completed');

    const n = repo.createNote(p.id, { title: 'Specs', body: 'v1 text', section_id: sec.id });
    repo.updateNote(n.id, { body: 'v2 text' });
    repo.updateNote(n.id, { body: '' });
    const n2 = repo.getNote(n.id);
    assert.equal(n2.body, '');
    assert.deepEqual(n2.revisions.map((r) => r.body), ['v2 text', 'v1 text']);

    repo.deleteSection(sec.id);
    assert.equal(repo.listTasks(p.id)[0].section_id, null);
    assert.equal(repo.listNotes(p.id)[0].section_id, null);
  } finally { cleanup(); }
});

test('dashboard, search, delete project, backup', async () => {
  const { repo, write, dir, cleanup } = setup();
  try {
    const p = repo.createProject({ name: 'Bridge sensor', client: 'City' });
    await repo.addFiles(p.id, null, [write('firmware.ino', 'void loop(){}')]);
    repo.createTask(p.id, { title: 'Calibrate sensor' });
    const d = repo.dashboard();
    assert.equal(d.counts.projects, 1);
    assert.equal(d.counts.files, 1);
    assert.ok(d.activityCount >= 3);
    const hits = repo.search('sensor');
    assert.deepEqual(hits.map((h) => h.type).sort(), ['project', 'task']);
    assert.equal(repo.search('firm')[0].type, 'file');

    const backup = path.join(dir, 'backup.db');
    repo.backupDatabase(backup);
    assert.ok(fs.statSync(backup).size > 0);

    await repo.deleteProject(p.id);
    assert.equal(repo.listProjects().length, 0);
    assert.equal(repo.blobs.list().length, 0);
    assert.equal(repo.listActivity({}).length, 0);
  } finally { cleanup(); }
});

test('time tracking: entries, validation, summary, task totals, history', () => {
  const { repo, cleanup } = setup();
  try {
    const { localDate, fmtMinutes } = require('../electron/repo.cjs');
    const p = repo.createProject({ name: 'Shop fit-out', hourly_rate: '85', sections: ['Electrical', 'Carpentry'] });
    assert.equal(p.hourly_rate, 85);
    const [elec, carp] = p.sections;
    const task = repo.createTask(p.id, { title: 'Run conduit', section_id: elec.id });
    const today = localDate();

    // Task time inherits the task's section
    const e1 = repo.createTimeEntry(p.id, { date: today, minutes: 90, description: 'Conduit to panel', task_id: task.id });
    assert.equal(e1.section_id, elec.id);
    repo.createTimeEntry(p.id, { date: today, minutes: '45', section_id: carp.id, billable: false });
    repo.createTimeEntry(p.id, { date: '2020-01-15', minutes: 30 });

    assert.throws(() => repo.createTimeEntry(p.id, { date: today, minutes: 0 }), /at least 1 minute/);
    assert.throws(() => repo.createTimeEntry(p.id, { date: today, minutes: 1441 }), /24 hours/);
    assert.throws(() => repo.createTimeEntry(p.id, { date: 'yesterday', minutes: 5 }), /valid date/);
    const other = repo.createProject({ name: 'Other' });
    const otherTask = repo.createTask(other.id, { title: 'x' });
    assert.throws(() => repo.createTimeEntry(p.id, { date: today, minutes: 5, task_id: otherTask.id }), /Task does not belong/);

    const s = repo.timeSummary(p.id);
    assert.equal(s.total, 165);
    assert.equal(s.billable, 120);
    assert.equal(s.week, 135);
    assert.equal(s.value, 170); // 2h billable x 85
    assert.equal(s.bySection.find((x) => x.name === 'Electrical').minutes, 90);
    assert.equal(s.byTask[0].minutes, 90);
    assert.equal(repo.listTasks(p.id)[0].logged_minutes, 90);
    assert.equal(repo.getProject(p.id).stats.time_minutes, 165);
    assert.equal(repo.listTimeEntries(p.id, { sectionId: carp.id }).length, 1);
    assert.equal(repo.listTimeEntries(p.id, { from: today }).length, 2);

    repo.updateTimeEntry(e1.id, { minutes: 120, billable: false });
    const h = repo.listActivity({ projectId: p.id, entityType: 'time' });
    assert.equal(h[0].summary, 'Time entry changed: 2h: Conduit to panel ("Run conduit", Electrical)');
    assert.deepEqual(h[0].data.changes, ['Duration: 1h 30m → 2h', 'Billable: yes → no']);
    repo.deleteTimeEntry(e1.id);
    assert.equal(repo.timeSummary(p.id).total, 75);

    // Deleting the task keeps its time, unlinked
    const e2 = repo.createTimeEntry(p.id, { date: today, minutes: 10, task_id: task.id });
    repo.deleteTask(task.id);
    assert.equal(repo.listTimeEntries(p.id).find((e) => e.id === e2.id).task_id, null);

    assert.equal(fmtMinutes(59), '59m');
    assert.equal(fmtMinutes(120), '2h');
    assert.equal(repo.dashboard().counts.week_minutes, 55);
  } finally { cleanup(); }
});

test('timer: start, switch, stop logs time, survives reopen, deleted with project', async () => {
  const { repo, dir } = setup();
  let repo2;
  try {
    const a = repo.createProject({ name: 'A', sections: ['S1'] });
    const b = repo.createProject({ name: 'B' });
    const started = new Date(Date.now() - 95 * 60000).toISOString();
    repo.startTimer(a.id, { description: 'Design review', section_id: a.sections[0].id, started_at: started });
    assert.equal(repo.getTimer().project_name, 'A');
    repo.updateTimer({ description: 'Design review + notes' });

    // Reopening the database keeps the timer
    repo.close();
    repo2 = new Repo(path.join(dir, 'data'));
    assert.equal(repo2.getTimer().description, 'Design review + notes');

    // Starting on another project stops and logs the first
    const r = repo2.startTimer(b.id, {});
    assert.equal(r.stopped.minutes, 95);
    assert.equal(r.stopped.section_id, a.sections[0].id);
    assert.equal(repo2.getTimer().project_id, b.id);

    // A timer left running for days is capped at 24 h
    repo2.discardTimer();
    repo2.startTimer(b.id, { started_at: new Date(Date.now() - 3 * 86400000).toISOString() });
    const stopped = repo2.stopTimer();
    assert.equal(stopped.minutes, 1440);
    assert.equal(stopped.capped, true);
    assert.throws(() => repo2.stopTimer(), /No timer/);

    repo2.startTimer(b.id, {});
    await repo2.deleteProject(b.id);
    assert.equal(repo2.getTimer(), null);
  } finally {
    repo2?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('upgrades a database created by the first version', () => {
  const { DatabaseSync } = require('node:sqlite');
  const { MIGRATIONS } = require('../electron/repo.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'projecto-upgrade-'));
  try {
    const dataDir = path.join(dir, 'data');
    fs.mkdirSync(dataDir);
    const db = new DatabaseSync(path.join(dataDir, 'projecto.db'));
    db.exec(MIGRATIONS[0]);
    db.exec('PRAGMA user_version = 1');
    db.exec("INSERT INTO projects (name, currency, created_at, updated_at) VALUES ('Old', 'USD', 'x', 'x')");
    db.close();
    const repo = new Repo(dataDir);
    const [old] = repo.listProjects();
    assert.equal(old.currency, 'USD');
    assert.equal(old.hourly_rate, null);
    repo.createTimeEntry(old.id, { date: '2026-01-01', minutes: 15 });
    assert.equal(repo.timeSummary(old.id).total, 15);
    repo.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('itemized invoices: subtotal from items, links, images, item-level history', async () => {
  const { repo, write, cleanup } = setup();
  try {
    const p = repo.createProject({ name: 'Kitchen install', sections: ['Cabinets'] });
    const img = await repo.storeImage(write('hinge.png', 'fake png bytes'));
    await assert.rejects(() => repo.storeImage(write('notes.txt', 'x')), /Not an image/);

    const inv = repo.createInvoice(p.id, {
      kind: 'income', number: 'K-1', party: 'Smith', tax: 13.5, section_id: p.sections[0].id,
      items: [
        { description: 'Soft-close hinge', quantity: 12, unit: 'pcs', unit_price: 4.99, url: 'example.com/hinge', image_hash: img.hash, image_name: img.name },
        { description: 'Installation labour', quantity: 3.5, unit: 'h', unit_price: 85 },
        { description: 'Discount', quantity: 1, unit_price: -20 },
      ],
    });
    assert.equal(inv.amount, 59.88 + 297.5 - 20);
    assert.equal(inv.items.length, 3);
    assert.equal(inv.items[0].url, 'https://example.com/hinge');
    assert.equal(inv.items[0].image_ext, 'png');
    assert.equal(repo.listInvoices(p.id)[0].item_count, 3);
    assert.equal(repo.listInvoices(p.id)[0].first_image, `${img.hash}.png`);
    assert.equal(repo.search('hinge')[0].type, 'invoice');
    assert.match(repo.listActivity({ projectId: p.id, entityType: 'invoice' })[0].data.changes[0], /Soft-close hinge: 12 pcs × \$4\.99 = \$59\.88/);

    // Validation
    assert.throws(() => repo.createInvoice(p.id, { items: [] }), /at least one line item/);
    assert.throws(() => repo.createInvoice(p.id, { items: [{ description: ' ' }] }), /description is required/);
    assert.throws(() => repo.createInvoice(p.id, { items: [{ description: 'x', quantity: 0 }] }), /quantity/);
    assert.throws(() => repo.createInvoice(p.id, { items: [{ description: 'x', url: 'javascript:alert(1)' }] }), /not a valid web link/);
    assert.throws(() => repo.createInvoice(p.id, { items: [{ description: 'x', image_hash: 'f'.repeat(64), image_name: 'a.png' }] }), /image not found/);

    // Edit: change one line, remove one, add one; amount follows and every change is in the history
    const [hinge, , discount] = inv.items;
    const upd = repo.updateInvoice(inv.id, {
      items: [
        { ...hinge, quantity: 14, image_hash: null },
        { description: 'Cabinet handles', quantity: 14, unit: 'pcs', unit_price: 6 },
        discount,
      ],
    });
    assert.equal(upd.amount, Math.round((69.86 + 84 - 20) * 100) / 100);
    const h = repo.listActivity({ projectId: p.id, entityType: 'invoice' })[0];
    assert.deepEqual(h.data.changes, [
      'Subtotal: $337.38 → $133.86',
      'Changed item "Soft-close hinge": quantity 12 pcs → 14 pcs, image removed',
      'Added item "Cabinet handles" (14 pcs × $6.00)',
      'Removed item "Installation labour" (3.5 h × $85.00)',
    ]);
    // Updating something else keeps the items
    repo.updateInvoice(inv.id, { status: 'paid' });
    assert.equal(repo.getInvoice(inv.id).items.length, 3);

    // The image is no longer used: garbage collection removes it, but keeps images still in use
    const img2 = await repo.storeImage(write('handle.png', 'other png'));
    repo.updateInvoice(inv.id, { items: [{ description: 'Handle', unit_price: 6, image_hash: img2.hash, image_name: img2.name }] });
    await repo.gcBlobs();
    assert.equal(repo.blobs.exists(img.hash), false);
    assert.equal(repo.blobs.exists(img2.hash), true);
  } finally { cleanup(); }
});

test('project image: optional, validated, logged, kept by garbage collection', async () => {
  const { repo, write, cleanup } = setup();
  try {
    const img = await repo.storeImage(write('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>'));
    const p = repo.createProject({ name: 'Boat refit', image_hash: img.hash, image_ext: img.ext });
    assert.equal(p.image_hash, img.hash);
    assert.equal(p.image_ext, 'svg');
    const q = repo.createProject({ name: 'No picture' });
    assert.equal(q.image_hash, null);
    assert.throws(() => repo.createProject({ name: 'Bad', image_hash: 'a'.repeat(64), image_ext: 'png' }), /not found/);

    await repo.gcBlobs();
    assert.equal(repo.blobs.exists(img.hash), true);

    repo.updateProject(p.id, { image_hash: null, image_ext: null });
    assert.equal(repo.listActivity({ projectId: p.id })[0].summary, 'Project image removed');
    await repo.gcBlobs();
    assert.equal(repo.blobs.exists(img.hash), false);
  } finally { cleanup(); }
});

test('upgrade turns existing invoices into one line each', () => {
  const { DatabaseSync } = require('node:sqlite');
  const { MIGRATIONS } = require('../electron/repo.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'projecto-upgrade3-'));
  try {
    const dataDir = path.join(dir, 'data');
    fs.mkdirSync(dataDir);
    const db = new DatabaseSync(path.join(dataDir, 'projecto.db'));
    db.exec(MIGRATIONS[0]); db.exec(MIGRATIONS[1]); db.exec('PRAGMA user_version = 2');
    db.exec("INSERT INTO projects (name, created_at, updated_at) VALUES ('Old', 'x', 'x')");
    db.exec("INSERT INTO invoices (project_id, amount, tax, created_at, updated_at) VALUES (1, 250, 32.5, 'x', 'x')");
    db.close();
    const repo = new Repo(dataDir);
    const inv = repo.getInvoice(1);
    assert.equal(inv.items.length, 1);
    assert.equal(inv.items[0].unit_price, 250);
    assert.equal(inv.amount, 250);
    assert.equal(repo.listProjects()[0].image_hash, null);
    repo.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('deleting a section: files to General (No) or to Trash (Yes); other items always to General', async () => {
  const { repo, write, cleanup } = setup();
  try {
    const p = repo.createProject({ name: 'House', sections: ['Plumbing', 'Roof'] });
    const [plumbing, roof] = p.sections;
    await repo.addFiles(p.id, plumbing.id, [write('pipes.pdf', 'a'), write('valves.pdf', 'b')]);
    await repo.addFiles(p.id, roof.id, [write('shingles.pdf', 'c')]);
    repo.createTask(p.id, { title: 'Fix leak', section_id: plumbing.id });
    repo.createTask(p.id, { title: 'Inspect roof', section_id: roof.id });
    repo.createInvoice(p.id, { section_id: roof.id, items: [{ description: 'Shingles', unit_price: 10 }] });

    assert.deepEqual(
      (({ files, invoices, tasks }) => ({ files, invoices, tasks }))(repo.sectionUsage(roof.id)),
      { files: 1, invoices: 1, tasks: 1 },
    );

    // No: files move to General
    const r1 = repo.deleteSection(plumbing.id, { deleteFiles: false });
    assert.equal(r1.files, 2);
    assert.deepEqual(repo.listFiles(p.id, { sectionId: null }).map((f) => f.name).sort(), ['pipes.pdf', 'valves.pdf']);
    assert.equal(repo.listTasks(p.id).find((t) => t.title === 'Fix leak').section_id, null);
    assert.equal(repo.listActivity({ projectId: p.id, entityType: 'section' })[0].summary, 'Section "Plumbing" deleted: 2 files moved to General');

    // Yes: files go to the trash, everything else to General
    const r2 = repo.deleteSection(roof.id, { deleteFiles: true });
    assert.equal(r2.deletedFiles, 1);
    assert.deepEqual(repo.listFiles(p.id).map((f) => f.name).sort(), ['pipes.pdf', 'valves.pdf']);
    const trashed = repo.listFiles(p.id, { includeDeleted: true }).find((f) => f.name === 'shingles.pdf');
    assert.ok(trashed.deleted_at);
    assert.equal(trashed.section_id, null);
    assert.equal(repo.listTasks(p.id).find((t) => t.title === 'Inspect roof').section_id, null);
    assert.equal(repo.listInvoices(p.id)[0].section_id, null);
    assert.equal(repo.listActivity({ projectId: p.id, entityType: 'section' })[0].summary, 'Section "Roof" deleted: 1 file moved to trash');
    assert.equal(repo.listActivity({ projectId: p.id, entityType: 'file' })[0].summary, 'Moved "shingles.pdf" to trash (section "Roof" deleted)');

    // A trashed file can be restored; it comes back in General
    repo.restoreFile(trashed.id);
    assert.equal(repo.listFiles(p.id, { sectionId: null }).length, 3);
    assert.equal(repo.getProject(p.id).sections.length, 0);
  } finally { cleanup(); }
});

test('activity paging', () => {
  const { repo, cleanup } = setup();
  try {
    const a = repo.createProject({ name: 'Alpha' });
    const b = repo.createProject({ name: 'Beta' });
    for (let i = 1; i <= 23; i++) repo.createTask(a.id, { title: `Task ${i}` });
    repo.createTask(b.id, { title: 'Other' });
    const total = repo.countActivity();
    assert.equal(total, 26); // 2 projects + 24 tasks
    assert.equal(repo.countActivity({ projectId: b.id }), 2);

    const p0 = repo.activityPage({ pageSize: 20 });
    assert.equal(p0.total, 26);
    assert.equal(p0.pages, 2);
    assert.equal(p0.items.length, 20);
    assert.equal(p0.items[0].summary, 'Task "Other" added');
    const p1 = repo.activityPage({ page: 1, pageSize: 20 });
    assert.equal(p1.items.length, 6);
    assert.equal(p1.items.at(-1).summary, 'Project "Alpha" created');
    // pages don't overlap and cover everything
    const ids = new Set([...p0.items, ...p1.items].map((x) => x.id));
    assert.equal(ids.size, 26);
    // a page past the end clamps to the last page
    assert.equal(repo.activityPage({ page: 9, pageSize: 20 }).page, 1);
    // filters apply to both items and total
    const pa = repo.activityPage({ projectId: a.id, pageSize: 10, page: 2 });
    assert.equal(pa.total, 24);
    assert.equal(pa.items.length, 4);
    assert.ok(pa.items.every((x) => x.project_id === a.id));
  } finally { cleanup(); }
});

test('business / personal projects and reports', () => {
  const { repo, cleanup } = setup();
  try {
    const biz = repo.createProject({ name: 'Client site', status: 'active' });
    const hobby = repo.createProject({ name: 'Model railway', business: false });
    const usd = repo.createProject({ name: 'US gig', currency: 'USD', business: 'business' });
    assert.equal(biz.business, 1);
    assert.equal(hobby.business, 0);
    assert.equal(usd.business, 1);

    const inv = (p, d) => repo.createInvoice(p.id, { currency: p.currency, ...d });
    inv(biz, { kind: 'expense', party: 'Home Depot', issue_date: '2026-03-10', status: 'paid', tax: 13,
      items: [{ description: 'Lumber', quantity: 2, unit_price: 50 }] });
    inv(biz, { kind: 'expense', party: 'Staples', issue_date: '2026-11-02', status: 'open', tax: 2.6,
      items: [{ description: 'Printer paper', unit_price: 20 }] });
    inv(biz, { kind: 'income', party: 'ACME', issue_date: '2026-04-01', status: 'paid', tax: 65,
      items: [{ description: 'Design work', quantity: 10, unit_price: 50 }] });
    inv(biz, { kind: 'expense', party: 'Old', issue_date: '2025-12-31', status: 'paid', items: [{ description: 'Last year', unit_price: 999 }] });
    inv(biz, { kind: 'expense', party: 'Void', issue_date: '2026-05-05', status: 'cancelled', items: [{ description: 'Cancelled', unit_price: 5 }] });
    inv(hobby, { kind: 'expense', party: 'Hobby shop', issue_date: '2026-06-01', status: 'paid', tax: 6.5,
      items: [{ description: 'Locomotive', unit_price: 50 }] });
    inv(usd, { kind: 'expense', party: 'AWS', issue_date: '2026-07-01', status: 'paid', items: [{ description: 'Hosting', unit_price: 30 }] });

    // Business expenses in 2026, open or paid
    const r = repo.report({ from: '2026-01-01', to: '2026-12-31', use: 'business', kinds: ['expense'], statuses: ['open', 'paid'] });
    assert.deepEqual(r.invoices.map((i) => i.party), ['Staples', 'AWS', 'Home Depot']);
    const cad = r.totals.find((t) => t.currency === 'CAD');
    assert.deepEqual(cad.expense, { count: 2, subtotal: 120, tax: 15.6, total: 135.6 });
    assert.equal(cad.income.count, 0);
    assert.equal(r.totals[0].currency, 'CAD'); // default currency first
    assert.equal(r.totals.find((t) => t.currency === 'USD').expense.total, 30);
    assert.deepEqual(r.byProject.map((p) => p.name), ['Client site', 'US gig']);
    assert.deepEqual(r.byMonth.map((m) => `${m.month} ${m.currency}`), ['2026-03 CAD', '2026-07 USD', '2026-11 CAD']);

    // Personal only
    assert.deepEqual(repo.report({ use: 'personal' }).invoices.map((i) => i.party), ['Hobby shop']);
    // Specific project + currency + text search through line items
    assert.deepEqual(repo.report({ projectIds: [biz.id], q: 'design' }).invoices.map((i) => i.party), ['ACME']);
    assert.deepEqual(repo.report({ currency: 'usd' }).invoices.map((i) => i.party), ['AWS']);
    // Net = income - expenses (everything in the business project for 2026, cancelled excluded)
    const all = repo.report({ projectIds: [biz.id], from: '2026-01-01', statuses: ['open', 'paid'] });
    assert.equal(all.totals[0].net, 565 - 135.6);
    // Project status filter and archived projects
    assert.deepEqual([...new Set(repo.report({ projectStatuses: ['active'] }).invoices.map((i) => i.project_name))], ['Client site']);
    repo.updateProject(hobby.id, { archived: true });
    assert.equal(repo.report({ use: 'personal' }).invoices.length, 1);
    assert.equal(repo.report({ use: 'personal', includeArchived: false }).invoices.length, 0);
    // Line items on request
    assert.equal(repo.report({ q: 'Lumber', withItems: true }).invoices[0].items[0].quantity, 2);
    // Bad input
    assert.throws(() => repo.report({ from: '2026-05-01', to: '2026-01-01' }), /after/);
    assert.throws(() => repo.report({ from: 'yesterday' }), /date/);

    // Switching a project between business and personal is kept in the history
    repo.updateProject(biz.id, { business: false });
    const h = repo.listActivity({ projectId: biz.id, entityType: 'project' })[0];
    assert.equal(h.summary, 'Marked as a personal project');
    assert.deepEqual(h.data.changes, ['Use: Business → Personal']);
  } finally { cleanup(); }
});

test('projects sorted by name; favorites', () => {
  const { repo, cleanup } = setup();
  try {
    const b = repo.createProject({ name: 'meshdiff' });
    repo.createProject({ name: 'NAS' });
    const a = repo.createProject({ name: 'Etsy Store' });
    repo.createProject({ name: 'general' });
    repo.updateProject(a.id, { archived: true });
    assert.deepEqual(repo.listProjects().map((p) => p.name), ['general', 'meshdiff', 'NAS']);
    assert.deepEqual(repo.listProjects({ includeArchived: true }).map((p) => p.name), ['general', 'meshdiff', 'NAS', 'Etsy Store']);

    const before = repo.getProject(b.id);
    const historyBefore = repo.countActivity({ projectId: b.id });
    repo.setFavorite(b.id, true);
    assert.equal(repo.getProject(b.id).favorite, 1);
    assert.equal(repo.getProject(b.id).updated_at, before.updated_at);
    assert.equal(repo.countActivity({ projectId: b.id }), historyBefore);
    assert.deepEqual(repo.listProjects().filter((p) => p.favorite).map((p) => p.name), ['meshdiff']);
    repo.setFavorite(b.id, false);
    assert.equal(repo.getProject(b.id).favorite, 0);
    assert.throws(() => repo.setFavorite(9999, true), /not found/);
  } finally { cleanup(); }
});

test('business profile: defaults, save, logo survives garbage collection', async () => {
  const { repo, write, cleanup } = setup();
  try {
    assert.equal(repo.getBusinessProfile().name, '');
    assert.equal(repo.getBusinessProfile().tax_label, 'GST/HST no.');
    const logo = await repo.storeImage(write('logo.png', 'not really a png'));
    const saved = repo.setBusinessProfile({ name: '  Acme Solar  ', tax_number: '123456789 RT0001', logo_hash: logo.hash, logo_ext: 'png', bogus: 'x' });
    assert.equal(saved.name, 'Acme Solar');
    assert.equal(saved.bogus, undefined);
    assert.equal(repo.setBusinessProfile({ email: 'a@b.co' }).name, 'Acme Solar'); // a partial save keeps the rest
    assert.equal(await repo.gcBlobs(), 0); // nothing else references the logo, yet it must stay
    assert.ok(repo.blobs.exists(logo.hash));
    assert.throws(() => repo.setBusinessProfile({ logo_hash: 'ab'.repeat(32) }), /not found/);
    assert.throws(() => repo.setBusinessProfile({ logo_ext: 'exe' }), /Invalid logo type/);
    repo.setBusinessProfile({ logo_hash: '', logo_ext: '' });
    assert.equal(await repo.gcBlobs(), 1);
  } finally { cleanup(); }
});

test('invoice keeps the client address block', () => {
  const { repo, cleanup } = setup();
  try {
    const p = repo.createProject({ name: 'Roof' });
    const inv = repo.createInvoice(p.id, { kind: 'income', party: 'ACME', bill_to: '1 Main St\nToronto', items: [{ description: 'Panels', quantity: 2, unit_price: 100 }] });
    assert.equal(inv.bill_to, '1 Main St\nToronto');
    assert.equal(repo.updateInvoice(inv.id, { bill_to: '' }).bill_to, null);
  } finally { cleanup(); }
});

test('PDF comments: pinned per version, edited, resolved, deleted, counted, logged, removed with the file', async () => {
  const { repo, write, cleanup } = setup();
  try {
    const p = repo.createProject({ name: 'Roof' });
    const [r1] = await repo.addFiles(p.id, null, [write('plan.pdf', '%PDF-1.4 one')]);
    const v1 = repo.getFile(r1.fileId).versions[0];

    const a = repo.addPdfComment(v1.id, { page: 2, x: 0.5, y: 0.25, body: '  Move the vent  ' });
    const b = repo.addPdfComment(v1.id, { page: 1, x: 0.1, y: 0.9, body: 'Wrong scale' });
    assert.equal(a.body, 'Move the vent');
    assert.deepEqual(repo.listPdfComments(v1.id).map((c) => c.body), ['Wrong scale', 'Move the vent']); // page order

    assert.throws(() => repo.addPdfComment(v1.id, { page: 1, x: 0.5, y: 0.5, body: '   ' }), /Write a comment/);
    assert.throws(() => repo.addPdfComment(v1.id, { page: 0, x: 0.5, y: 0.5, body: 'x' }), /Invalid page/);
    assert.throws(() => repo.addPdfComment(v1.id, { page: 1, x: 1.5, y: 0.5, body: 'x' }), /Invalid position/);
    assert.throws(() => repo.addPdfComment(v1.id, { page: 1, x: 0.5, y: NaN, body: 'x' }), /Invalid position/);
    assert.throws(() => repo.addPdfComment(9999, { page: 1, x: 0.5, y: 0.5, body: 'x' }), /not found/);

    assert.equal(repo.updatePdfComment(a.id, { body: 'Move the vent 30 cm' }).body, 'Move the vent 30 cm');
    assert.equal(repo.updatePdfComment(a.id, { resolved: true }).resolved, 1);
    assert.equal(repo.updatePdfComment(a.id, { resolved: false }).resolved, 0);
    assert.equal(repo.updatePdfComment(a.id, {}).x, 0.5); // the pin never moves
    assert.throws(() => repo.updatePdfComment(a.id, { body: '' }), /Write a comment/);
    repo.updatePdfComment(b.id, { resolved: true });
    assert.deepEqual(repo.pdfCommentCounts(r1.fileId), [{ version_id: v1.id, comments: 2, open: 1 }]);

    // a new version starts with no comments of its own; the old ones stay on the old version
    const next = await repo.addFiles(p.id, null, [write('plan.pdf', '%PDF-1.4 two')]);
    const v2 = repo.getFile(next[0].fileId).versions[0];
    assert.notEqual(v2.id, v1.id);
    assert.equal(repo.listPdfComments(v2.id).length, 0);
    assert.equal(repo.listPdfComments(v1.id).length, 2);

    repo.deletePdfComment(b.id);
    assert.equal(repo.listPdfComments(v1.id).length, 1);
    assert.throws(() => repo.deletePdfComment(b.id), /not found/);

    const log = repo.listActivity({ projectId: p.id, entityType: 'file' }).filter((h) => h.action === 'comment');
    assert.equal(log.length, 3); // two added, one deleted (edits and resolving are not logged)
    assert.match(log[0].summary, /Deleted a comment on page 1 of "plan.pdf"/);

    await repo.purgeFile(r1.fileId);
    assert.equal(repo.get('SELECT COUNT(*) AS n FROM pdf_comments').n, 0); // gone with the file
  } finally { cleanup(); }
});

test('time ranges compare a period with the same stretch of the one before', () => {
  const d = (y, m, day) => new Date(y, m - 1, day, 12);
  // Wednesday 2026-12-09
  assert.deepEqual(timeRange('week', d(2026, 12, 9)), { key: 'week', label: 'This week', from: '2026-12-07', to: '2026-12-09', prevFrom: '2026-11-30', prevTo: '2026-12-02' });
  const m = timeRange('month', d(2026, 3, 31)); // March 31 against February, which ends on the 28th
  assert.deepEqual([m.from, m.prevFrom, m.prevTo], ['2026-03-01', '2026-02-01', '2026-02-28']);
  const jan = timeRange('month', d(2026, 1, 15)); // January against December of the year before
  assert.deepEqual([jan.prevFrom, jan.prevTo], ['2025-12-01', '2025-12-15']);
  const y = timeRange('year', d(2028, 2, 29)); // leap day against a year without one
  assert.deepEqual([y.from, y.prevFrom, y.prevTo], ['2028-01-01', '2027-01-01', '2027-02-28']);
  const r = timeRange('30d', d(2026, 12, 9));
  assert.deepEqual([r.from, r.prevFrom, r.prevTo], ['2026-11-10', '2026-10-11', '2026-11-09']);
  assert.deepEqual([timeRange('all').from, timeRange('all').prevFrom], [null, null]);
  assert.throws(() => timeRange('decade'), /Unknown period/);
});

test('time statistics: per project and across projects', () => {
  const { repo, cleanup } = setup();
  try {
    const iso = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    const a = repo.createProject({ name: 'Solar', color: '#c2410c' });
    const b = repo.createProject({ name: 'CNC', business: false, color: '#2563c9' });
    repo.createTimeEntry(a.id, { date: iso(0), minutes: 60 });
    repo.createTimeEntry(a.id, { date: iso(0), minutes: 30, billable: false });
    repo.createTimeEntry(a.id, { date: iso(8), minutes: 120 });
    repo.createTimeEntry(b.id, { date: iso(1), minutes: 45 });
    repo.createTimeEntry(b.id, { date: iso(400), minutes: 500 }); // long ago: only in "all time"

    const st = repo.timeStats(a.id);
    assert.equal(st.weeks.length, 12);
    const thisWeek = st.weeks[11];
    assert.equal(thisWeek.billable + thisWeek.other, 90); // today (billable 60, not billable 30)
    assert.equal(thisWeek.other, 30);
    assert.equal(st.weeks.reduce((n, w) => n + w.billable + w.other, 0), 90 + 120);
    assert.equal(st.days[iso(0)], 90);
    assert.equal(st.weekdays.length, 7);
    assert.ok(Math.abs(st.weekdays.reduce((n, m) => n + m, 0) - 210 / 12) <= 4); // averaged per week, rounded per weekday
    assert.throws(() => repo.timeStats(9999), /not found/);

    const all = repo.overviewTime('all');
    assert.equal(all.total, 60 + 30 + 120 + 45 + 500);
    assert.equal(all.previousTotal, null);
    assert.deepEqual(all.byProject.map((x) => [x.name, x.minutes]), [['CNC', 545], ['Solar', 210]]);
    assert.deepEqual(all.use, { business: 210, personal: 545 });
    assert.equal(all.billable, all.total - 30);

    const m = repo.overviewTime('30d');
    assert.equal(m.total, 255); // the 400-day-old entry is out
    assert.equal(m.previousTotal, 0);
    assert.equal(m.weekly.series.length, 2);
    assert.equal(m.weekly.other, null);
    assert.equal(m.weekly.series.find((x) => x.name === 'Solar').minutes.reduce((n, v) => n + v, 0), 210);
    assert.equal(m.days[iso(1)], 45);
    assert.throws(() => repo.overviewTime('decade'), /Unknown period/);

    // more than five projects in the weekly chart: the rest are folded into "other"
    for (let i = 0; i < 5; i++) repo.createTimeEntry(repo.createProject({ name: `P${i}` }).id, { date: iso(0), minutes: 10 + i });
    const many = repo.overviewTime('week');
    assert.equal(many.weekly.series.length, 5);
    assert.equal(many.weekly.otherCount, 2);
    assert.ok(many.weekly.other.some((v) => v > 0));
  } finally { cleanup(); }
});

test('an invoice can be spread over sections: filters, shares of the tax, section delete', () => {
  const { repo, cleanup } = setup();
  try {
    const p = repo.createProject({ name: 'House', sections: ['Kitchen', 'Bathroom'] });
    const [kitchen, bath] = p.sections.map((x) => x.id);
    // a line without a section follows the invoice; lines can also be given their own
    const whole = repo.createInvoice(p.id, { party: 'Depot', section_id: kitchen, items: [{ description: 'Tap', unit_price: 10 }] });
    assert.equal(whole.items[0].section_id, kitchen);
    const split = repo.createInvoice(p.id, {
      party: 'Lumber', section_id: kitchen, tax: 13,
      items: [
        { description: 'Cabinet wood', unit_price: 60, section_id: kitchen },
        { description: 'Tiles', unit_price: 40, section_id: bath },
        { description: 'Delivery', unit_price: 100, section_id: null },
      ],
    });
    assert.equal(split.amount, 200);
    assert.deepEqual(repo.getInvoice(split.id).items.map((x) => x.section_id), [kitchen, bath, null]);
    assert.equal(repo.listInvoices(p.id).find((i) => i.id === split.id).section_name, 'Kitchen, Bathroom, General');

    // a section lists the invoices that have a line in it, with only its own part (and share of the tax)
    const inKitchen = repo.listInvoices(p.id, { sectionId: kitchen });
    assert.deepEqual(inKitchen.map((i) => i.party).sort(), ['Depot', 'Lumber']);
    const part = inKitchen.find((i) => i.party === 'Lumber');
    assert.deepEqual([part.amount, part.tax, part.partial, part.full_amount, part.item_count, part.first_item], [60, 3.9, true, 200, 1, 'Cabinet wood']);
    assert.equal(inKitchen.find((i) => i.party === 'Depot').partial, false);
    assert.deepEqual(repo.listInvoices(p.id, { sectionId: bath }).map((i) => [i.amount, i.tax]), [[40, 2.6]]);
    assert.deepEqual(repo.listInvoices(p.id, { sectionId: null }).map((i) => [i.amount, i.tax]), [[100, 6.5]]);
    // the sections add up to the whole
    const sum = (sec) => repo.invoiceTotals(p.id, sec)[0].expense;
    assert.equal(Math.round((sum(kitchen) + sum(bath) + sum(null)) * 100) / 100, Math.round(repo.invoiceTotals(p.id)[0].expense * 100) / 100);
    assert.equal(repo.sectionUsage(bath).invoices, 1);

    // moving one line to another section is recorded
    const lines = repo.getInvoice(split.id).items.map((x) => ({ ...x, section_id: x.description === 'Tiles' ? kitchen : x.section_id }));
    repo.updateInvoice(split.id, { items: lines });
    assert.match(repo.listActivity({ projectId: p.id, entityType: 'invoice' })[0].data.changes.join('|'), /Changed item "Tiles": section Bathroom → Kitchen/);
    // when every line ends up in one section, that is the invoice's section
    repo.updateInvoice(split.id, { items: lines.map((x) => ({ ...x, section_id: bath })) });
    assert.equal(repo.getInvoice(split.id).section_id, bath);
    // an unknown section is refused
    assert.throws(() => repo.createInvoice(p.id, { items: [{ description: 'x', section_id: 9999 }] }), /Section/i);

    // deleting a section moves its lines to General
    repo.deleteSection(bath);
    assert.deepEqual(repo.getInvoice(split.id).items.map((x) => x.section_id), [null, null, null]);
  } finally { cleanup(); }
});

test('time spent on a project in a time frame', () => {
  const { repo, cleanup } = setup();
  try {
    const p = repo.createProject({ name: 'Shed', hourly_rate: 60 });
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const now = new Date();
    const today = iso(now);
    const lastMonth = iso(new Date(now.getFullYear(), now.getMonth() - 1, 15));
    repo.createTimeEntry(p.id, { date: today, minutes: 90 });
    repo.createTimeEntry(p.id, { date: lastMonth, minutes: 60, billable: 0 });
    repo.createTimeEntry(p.id, { date: '2001-05-05', minutes: 30 });
    // this month is the default
    const month = repo.projectTime(p.id);
    assert.deepEqual([month.total, month.billable, month.value, month.entries, month.days], [90, 90, 90, 1, 1]);
    const prev = repo.projectTime(p.id, { range: 'lastmonth' });
    assert.deepEqual([prev.total, prev.billable], [60, 0]);
    assert.equal(repo.projectTime(p.id, { range: 'all' }).total, 180);
    assert.equal(repo.projectTime(p.id, { range: 'custom', from: '2001-05-05', to: '2001-05-05' }).total, 30);
    assert.equal(repo.projectTime(p.id, { range: 'custom', to: lastMonth }).total, 90);
    assert.throws(() => repo.projectTime(p.id, { range: 'decade' }), /Unknown period/);
  } finally { cleanup(); }
});

test('tasks of all projects on one list; archived projects are left out', () => {
  const { repo, cleanup } = setup();
  try {
    const a = repo.createProject({ name: 'Alpha', sections: ['Wiring'] });
    const b = repo.createProject({ name: 'Beta', business: 0 });
    const t = repo.createTask(a.id, { title: 'Run cable', section_id: a.sections[0].id });
    repo.createTask(b.id, { title: 'Paint', priority: 'high' });
    assert.deepEqual(repo.allTasks().map((x) => [x.title, x.project_name, x.section_name, x.project_business]),
      [['Paint', 'Beta', null, 0], ['Run cable', 'Alpha', 'Wiring', 1]]);
    repo.updateTask(t.id, { status: 'done' });
    assert.equal(repo.listTasks(a.id)[0].status, 'done');
    repo.updateProject(b.id, { archived: 1 });
    assert.deepEqual(repo.allTasks().map((x) => x.title), ['Run cable']);
  } finally { cleanup(); }
});
