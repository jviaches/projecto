// Records frames of the real app for the animated demos on the website (see site/). Dev tool, not shipped.
// Run: npm run demo   (frames land in demo-output/<scene>/NNN.png, then scripts/make-gifs.py builds the GIFs)
const fs = require('node:fs');
const path = require('node:path');
const { seed } = require('./smoke.cjs');

const out = process.env.PROJECTO_DEMO;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = function demo(win, repo) {
  const js = (code) => win.webContents.executeJavaScript(code);
  let scene = '';
  let n = 0;
  const begin = (name) => { scene = name; n = 0; fs.mkdirSync(path.join(out, name), { recursive: true }); };
  // A frame, held for `hold` ms in the finished GIF
  const frame = async (hold = 900, settle = 350) => {
    await wait(settle);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(out, scene, `${String(++n).padStart(3, '0')}-${hold}.png`), img.toPNG());
  };
  // Shows a click ring where the next click happens, then clicks it
  const point = (sel, text) => js(`(() => {
    const all = [...document.querySelectorAll(${JSON.stringify(sel)})];
    const el = ${text === undefined ? 'all[0]' : `all.find((e) => e.textContent.includes(${JSON.stringify(text)}))`};
    if (!el) return false;
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    document.getElementById('demo-ring')?.remove();
    const ring = document.createElement('div');
    ring.id = 'demo-ring';
    ring.style.cssText = 'position:fixed;z-index:99999;pointer-events:none;width:34px;height:34px;border-radius:50%;border:3px solid #0f766e;background:rgba(15,118,110,.22);left:' + (r.left + Math.min(r.width / 2, 90) - 17) + 'px;top:' + (r.top + r.height / 2 - 17) + 'px';
    document.body.appendChild(ring);
    return true; })()`);
  const click = (sel, text) => js(`(() => {
    document.getElementById('demo-ring')?.remove();
    const all = [...document.querySelectorAll(${JSON.stringify(sel)})];
    const el = ${text === undefined ? 'all[0]' : `all.find((e) => e.textContent.includes(${JSON.stringify(text)}))`};
    if (!el) return false; el.click(); return true; })()`);
  const tap = async (sel, text, hold = 700) => {
    if (!(await point(sel, text))) throw new Error(`not found: ${sel} ${text ?? ''}`);
    await frame(450, 200);
    await click(sel, text);
    await frame(hold, 450);
  };
  const esc = () => js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);

  win.webContents.once('did-finish-load', async () => {
    try {
      win.setContentSize(1280, 800);
      await wait(600);
      await seed(repo);
      const loaded = new Promise((r) => win.webContents.once('did-finish-load', r));
      win.webContents.reload();
      await loaded;
      await wait(1500);

      // 1. A quick tour of one project
      begin('tour');
      await frame(1600, 300);
      await tap('.proj-card', 'Warehouse solar');
      await frame(1500, 300);
      for (const tab of ['Files', 'Invoices', 'Tasks', 'Time', 'Notes', 'History']) await tap('.tab', tab, 1500);

      // 2. Files and their versions
      await click('.side-project', 'Warehouse solar');
      await wait(400);
      begin('files');
      await tap('.tab', 'Files', 1300);
      await tap('.chip', 'Equipment', 1200);
      await tap('tr', 'roof-layout.svg', 2600);
      await esc();
      await wait(300);

      // 3. Invoices: sort, then open an itemized one
      begin('invoices');
      await tap('.tab', 'Invoices', 1300);
      await tap('.table-card th .sort-btn', 'Total', 1300);
      await tap('.table-card th .sort-btn', 'Total', 1300);
      await tap('.table-card th .sort-btn', 'Status', 1300);
      await tap('tr', 'SP-88412', 2800);
      await esc();
      await wait(300);

      // 4. Reports
      begin('reports');
      await tap('.side-link', 'Reports', 1800);
      await tap('.seg button', 'Business', 1600);
      await tap('.chip-row .chip', 'Expenses', 1800);

      fs.writeFileSync(path.join(out, 'done.txt'), 'ok');
    } catch (e) {
      fs.writeFileSync(path.join(out, 'error.txt'), String(e.stack || e));
    }
    require('electron').app.quit();
  });
};
