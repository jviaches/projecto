const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { Repo, IMAGE_EXTS, localDate } = require('./repo.cjs');
const { renderInvoiceHtml } = require('./invoicePdf.cjs');
const { createUpdater } = require('./updater.cjs');

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const dataDir = process.env.PROJECTO_DATA_DIR || path.join(app.getPath('userData'), 'data');
const openDir = path.join(os.tmpdir(), 'projecto-open');

// Serves stored file versions to the UI for previews: projecto://version/<id>
protocol.registerSchemesAsPrivileged([
  { scheme: 'projecto', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

// the PDF viewer reads these through fetch() from the app page, which counts as another origin
const CORS = { 'access-control-allow-origin': '*' };

let repo;
let win;
let updater;

// Methods of Repo the renderer may call. Anything else is refused.
const API_METHODS = new Set([
  'info', 'dashboard', 'search',
  'listProjects', 'setFavorite', 'getProject', 'createProject', 'updateProject', 'deleteProject',
  'listSections', 'createSection', 'updateSection', 'deleteSection', 'sectionUsage', 'reorderSections',
  'listFiles', 'getFile', 'addFiles', 'addVersion', 'restoreVersion', 'updateFile', 'deleteFile', 'restoreFile', 'purgeFile',
  'listInvoices', 'getInvoice', 'invoiceTotals', 'createInvoice', 'updateInvoice', 'deleteInvoice', 'storeImage', 'getBusinessProfile', 'setBusinessProfile',
  'listPdfComments', 'pdfCommentCounts', 'addPdfComment', 'updatePdfComment', 'deletePdfComment',
  'listTasks', 'allTasks', 'createTask', 'updateTask', 'deleteTask',
  'listNotes', 'getNote', 'createNote', 'updateNote', 'deleteNote',
  'listActivity', 'countActivity', 'activityPage', 'report',
  'listTimeEntries', 'createTimeEntry', 'updateTimeEntry', 'deleteTimeEntry', 'timeSummary', 'projectTime', 'timeStats', 'overviewTime', 'overviewMoney',
  'getTimer', 'startTimer', 'updateTimer', 'stopTimer', 'discardTimer',
]);

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  svg: 'image/svg+xml', pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8',
  mp4: 'video/mp4', webm: 'video/webm',
};

// Files opened from the app are copied to a temp folder; when the user edits and saves one,
// the UI is told so it can offer to store the edit as a new version.
const watched = new Map(); // tempPath -> { fileId, versionNo, name, mtimeMs }

function watchOpened(tempPath, info) {
  if (watched.has(tempPath)) fs.unwatchFile(tempPath);
  watched.set(tempPath, { ...info, mtimeMs: fs.statSync(tempPath).mtimeMs });
  fs.watchFile(tempPath, { interval: 1500 }, (cur) => {
    const w = watched.get(tempPath);
    if (!w || !cur.mtimeMs || cur.mtimeMs === w.mtimeMs) return;
    w.mtimeMs = cur.mtimeMs;
    win?.webContents.send('opened-file-changed', { tempPath, fileId: w.fileId, versionNo: w.versionNo, name: w.name });
  });
}

function versionFileName(v) {
  const ext = path.extname(v.file_name);
  const base = path.basename(v.file_name, ext);
  return `${base} (v${v.version_no})${ext}`;
}

function registerIpc() {
  ipcMain.handle('api', async (_e, method, args) => {
    if (!API_METHODS.has(method)) throw new Error(`Unknown method ${method}`);
    return repo[method](...(args || []));
  });

  ipcMain.handle('sys:pickFiles', async (_e, { multiple = true, title, images = false } = {}) => {
    const r = await dialog.showOpenDialog(win, {
      title: title || 'Choose files',
      properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: images ? [{ name: 'Images', extensions: IMAGE_EXTS }] : undefined,
    });
    return r.canceled ? [] : r.filePaths;
  });

  ipcMain.handle('sys:openVersion', async (_e, versionId) => {
    const v = repo.getVersion(versionId);
    const dir = path.join(openDir, String(v.id));
    await fsp.mkdir(dir, { recursive: true });
    const dest = path.join(dir, versionFileName(v));
    if (!fs.existsSync(dest)) await fsp.copyFile(v.blobPath, dest);
    watchOpened(dest, { fileId: v.file_id, versionNo: v.version_no, name: v.file_name });
    const err = await shell.openPath(dest);
    if (err) throw new Error(err);
    return dest;
  });

  ipcMain.handle('sys:saveVersionAs', async (_e, versionId) => {
    const v = repo.getVersion(versionId);
    const r = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('downloads'), versionFileName(v)),
    });
    if (r.canceled || !r.filePath) return null;
    await fsp.copyFile(v.blobPath, r.filePath);
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  });

  ipcMain.handle('sys:saveEditedVersion', async (_e, { tempPath, note }) => {
    const w = watched.get(tempPath);
    if (!w) throw new Error('This file is no longer being tracked');
    const result = await repo.addVersion(w.fileId, tempPath, note);
    // Keep watching: further saves can become yet another version.
    w.versionNo = result.versionNo;
    return result;
  });

  // The PDF viewer's "Full screen": reports whether the window already was, so the viewer can put it back.
  ipcMain.handle('sys:setFullScreen', (_e, on) => {
    const was = win.isFullScreen();
    if (was !== !!on) win.setFullScreen(!!on);
    return { was };
  });
  ipcMain.handle('sys:openDataDir', () => shell.openPath(dataDir));

  // A project's folder on disk and its website
  ipcMain.handle('sys:pickFolder', async (_e, current) => {
    const r = await dialog.showOpenDialog(win, {
      title: 'Choose the folder this project lives in',
      defaultPath: current && fs.existsSync(current) ? current : undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });
  ipcMain.handle('sys:openFolder', async (_e, dir) => {
    if (typeof dir !== 'string' || !dir.trim()) throw new Error('No folder is set');
    let st;
    try { st = await fsp.stat(dir); } catch { throw new Error(`The folder no longer exists: ${dir}`); }
    if (!st.isDirectory()) throw new Error(`Not a folder: ${dir}`);
    const err = await shell.openPath(dir);
    if (err) throw new Error(err);
    return true;
  });
  ipcMain.handle('sys:openWebsite', async (_e, url) => {
    let u;
    try { u = new URL(String(url)); } catch { throw new Error('Not a valid address'); }
    if (!/^https?:$/.test(u.protocol)) throw new Error('Only http and https addresses can be opened');
    await shell.openExternal(u.href);
    return true;
  });

  // About / updates
  ipcMain.handle('sys:appInfo', () => updater.info());
  ipcMain.handle('sys:checkUpdate', () => updater.check(true));
  ipcMain.handle('sys:installUpdate', () => updater.installNow());
  ipcMain.handle('sys:setAutoCheck', (_e, on) => updater.setAutoCheck(on));

  // Reports: save CSV text (with a BOM so Excel reads accents and $ correctly) or the current page as PDF.
  const safeName = (n, ext) => `${String(n || 'report').replace(/[\/:*?"<>|]+/g, '-').slice(0, 120)}.${ext}`;
  ipcMain.handle('sys:saveCsv', async (_e, { name, content } = {}) => {
    if (typeof content !== 'string') throw new Error('Nothing to export');
    const r = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('documents'), safeName(name, 'csv')),
      filters: [{ name: 'CSV (Excel, Google Sheets)', extensions: ['csv'] }],
    });
    if (r.canceled || !r.filePath) return null;
    await fsp.writeFile(r.filePath, `﻿${content}`, 'utf8');
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  });
  ipcMain.handle('sys:savePdf', async (_e, { name, landscape = false } = {}) => {
    const r = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('documents'), safeName(name, 'pdf')),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (r.canceled || !r.filePath) return null;
    // the window's own background colour would otherwise fill the page margins
    win.setBackgroundColor('#ffffff');
    let pdf;
    try {
      pdf = await win.webContents.printToPDF({
        pageSize: 'Letter', landscape: !!landscape, printBackground: true,
        margins: { marginType: 'custom', top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 },
      });
    } finally {
      win.setBackgroundColor('#f7f6f3');
    }
    await fsp.writeFile(r.filePath, pdf);
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  });

  // A client-ready invoice as a PDF: the invoice is laid out as its own HTML page and printed in a hidden window.
  ipcMain.handle('sys:saveInvoicePdf', async (_e, invoiceId) => {
    const inv = repo.getInvoice(Number(invoiceId));
    if (inv.kind !== 'income') throw new Error('Only invoices to a client can be printed');
    const profile = repo.getBusinessProfile();
    const readB64 = async (hash) => {
      if (!hash || !repo.blobs.exists(hash)) return null;
      return (await fsp.readFile(repo.blobs.pathFor(hash))).toString('base64');
    };
    const images = {};
    for (const it of inv.items) if (it.image_hash && !(it.image_hash in images)) images[it.image_hash] = await readB64(it.image_hash);
    const html = renderInvoiceHtml(inv, profile, { logo: await readB64(profile.logo_hash), images }, { today: localDate() });

    const label = [inv.number ? `Invoice ${inv.number}` : 'Invoice', inv.party].filter(Boolean).join(' - ');
    const r = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('documents'), safeName(label, 'pdf')),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (r.canceled || !r.filePath) return null;

    const tmp = path.join(app.getPath('temp'), `projecto-invoice-${process.pid}-${Date.now()}.html`);
    await fsp.writeFile(tmp, html, 'utf8');
    const printer = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, contextIsolation: true } });
    try {
      await printer.loadFile(tmp);
      const pdf = await printer.webContents.printToPDF({ pageSize: 'Letter', printBackground: true, preferCSSPageSize: true });
      await fsp.writeFile(r.filePath, pdf);
    } finally {
      printer.destroy();
      fsp.rm(tmp, { force: true }).catch(() => {});
    }
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  });

  ipcMain.handle('sys:backup', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a folder for the backup', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const dest = path.join(r.filePaths[0], `Projecto-backup-${stamp}`);
    await fsp.mkdir(dest, { recursive: true });
    repo.backupDatabase(path.join(dest, 'projecto.db'));
    await fsp.cp(repo.blobs.dir, path.join(dest, 'storage'), { recursive: true });
    shell.openPath(dest);
    return dest;
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 640,
    title: 'Projecto',
    // .ico holds every size Windows needs (title bar, taskbar, Alt+Tab); PNG elsewhere
    icon: path.join(__dirname, '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    backgroundColor: '#f7f6f3',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (DEV_URL && url.startsWith(DEV_URL)) return;
    e.preventDefault();
  });
  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  if (process.env.PROJECTO_SMOKE) require('../scripts/smoke.cjs')(win, repo);
  if (process.env.PROJECTO_DEMO) require('../scripts/demo.cjs')(win, repo);
}

// Own taskbar identity on Windows, so the taskbar shows Projecto's icon instead of Electron's
if (process.platform === 'win32') app.setAppUserModelId('app.projecto.desktop');

app.whenReady().then(() => {
  repo = new Repo(dataDir);
  fs.rmSync(openDir, { recursive: true, force: true });

  protocol.handle('projecto', async (req) => {
    const url = new URL(req.url);
    // Stored images (project pictures, invoice items): projecto://image/<sha256>.<ext>
    if (url.hostname === 'image') {
      const m = url.pathname.match(/^\/([0-9a-f]{64})\.([a-z]+)$/);
      if (!m || !IMAGE_EXTS.includes(m[2]) || !repo.blobs.exists(m[1])) return new Response('Not found', { status: 404 });
      const res = await net.fetch(pathToFileURL(repo.blobs.pathFor(m[1])).toString());
      return new Response(res.body, {
        headers: { 'content-type': MIME[m[2]] || 'application/octet-stream', 'cache-control': 'max-age=31536000, immutable' },
      });
    }
    // Support files for the PDF viewer (fonts, character maps, decoders): projecto://pdfjs/<folder>/<file>
    if (url.hostname === 'pdfjs') {
      const m = url.pathname.match(/^\/(cmaps|standard_fonts|wasm|iccs)\/([A-Za-z0-9._-]+)$/);
      if (!m) return new Response('Not found', { status: 404 });
      for (const root of [path.join(__dirname, '..', 'dist', 'pdfjs'), path.join(__dirname, '..', 'node_modules', 'pdfjs-dist')]) {
        try {
          return new Response(await fsp.readFile(path.join(root, m[1], m[2])), { headers: { 'content-type': 'application/octet-stream', ...CORS } });
        } catch { /* try the next location */ }
      }
      return new Response('Not found', { status: 404 });
    }
    const id = Number(url.pathname.replace(/^\//, ''));
    if (url.hostname !== 'version' || !id) return new Response('Not found', { status: 404 });
    try {
      const v = repo.getVersion(id);
      const ext = path.extname(v.original_name).slice(1).toLowerCase();
      const res = await net.fetch(pathToFileURL(v.blobPath).toString());
      return new Response(res.body, { headers: { 'content-type': MIME[ext] || 'application/octet-stream', ...CORS } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  updater = createUpdater({ getWindow: () => win, settingsFile: path.join(app.getPath('userData'), 'settings.json') });
  registerIpc();
  createWindow();
  if (!process.env.PROJECTO_SMOKE && !process.env.PROJECTO_DEMO) updater.startQuietly();
});

app.on('window-all-closed', () => {
  for (const p of watched.keys()) fs.unwatchFile(p);
  repo?.close();
  app.quit();
});
