const { app, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { REPO_URL, LATEST_API, isNewer, readLatestRelease } = require('./updates.cjs');

/**
 * How this copy of Projecto can update itself:
 *  - 'auto'   the Windows installer and the Linux AppImage download the new version and install it on restart
 *  - 'store'  installed from a package store (Flatpak/Flathub): the store updates it, so Projecto never checks
 *  - 'manual' the portable Windows build, a source checkout, or anything else: we only tell the user that a
 *             newer release exists and link to it (a portable exe cannot replace itself)
 */
function detectMode() {
  if (process.env.FLATPAK_ID) return 'store';
  if (!app.isPackaged) return 'manual';
  if (process.platform === 'win32') return process.env.PORTABLE_EXECUTABLE_FILE ? 'manual' : 'auto';
  if (process.platform === 'linux') return process.env.APPIMAGE ? 'auto' : 'manual';
  return 'manual';
}

function createUpdater({ getWindow, settingsFile }) {
  const mode = detectMode();
  let status = { state: 'idle' };
  let autoUpdater = null;
  let busy = false;

  // ---- one small setting, kept next to the app (not in the data folder, so a restored backup cannot change it)
  const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch { return {}; } };
  const getAutoCheck = () => readSettings().autoCheck !== false;
  const setAutoCheck = (on) => {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify({ ...readSettings(), autoCheck: !!on }, null, 2));
    return !!on;
  };

  const set = (next) => {
    status = next;
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('update-status', status);
  };

  function wireAutoUpdater() {
    if (autoUpdater) return autoUpdater;
    ({ autoUpdater } = require('electron-updater'));
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true; // an update that was downloaded installs when the app is closed
    autoUpdater.allowPrerelease = false;
    autoUpdater.on('checking-for-update', () => set({ state: 'checking' }));
    autoUpdater.on('update-available', (i) => set({ state: 'downloading', version: i.version, percent: 0 }));
    autoUpdater.on('update-not-available', () => set({ state: 'none' }));
    autoUpdater.on('download-progress', (p) => set({ state: 'downloading', version: status.version, percent: Math.round(p.percent || 0) }));
    autoUpdater.on('update-downloaded', (i) => set({ state: 'ready', version: i.version }));
    autoUpdater.on('error', (e) => set({ state: 'error', message: String(e?.message || e).split('\n')[0] }));
    return autoUpdater;
  }

  async function checkManually() {
    set({ state: 'checking' });
    const res = await net.fetch(LATEST_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Projecto-update-check' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const latest = readLatestRelease(await res.json());
    if (latest && isNewer(latest.version, app.getVersion())) set({ state: 'available', version: latest.version, url: latest.url });
    else set({ state: 'none' });
  }

  /** `userInitiated`: errors are shown; for the quiet check at start-up they are swallowed. */
  async function check(userInitiated = false) {
    if (mode === 'store' || busy || status.state === 'downloading' || status.state === 'ready') return status;
    busy = true;
    try {
      if (mode === 'auto') {
        await wireAutoUpdater().checkForUpdates();
      } else {
        await checkManually();
      }
    } catch (e) {
      set(userInitiated ? { state: 'error', message: String(e?.message || e).split('\n')[0] } : { state: 'idle' });
    } finally {
      busy = false;
    }
    return status;
  }

  function installNow() {
    if (mode !== 'auto' || status.state !== 'ready') throw new Error('No update is ready to install');
    autoUpdater.quitAndInstall(false, true);
  }

  /** Quiet check a few seconds after start-up, if the user has not switched it off. */
  function startQuietly() {
    if (mode === 'store' || !app.isPackaged || !getAutoCheck()) return;
    setTimeout(() => check(false), 8000).unref?.();
  }

  return {
    mode,
    check,
    installNow,
    startQuietly,
    getAutoCheck,
    setAutoCheck,
    getStatus: () => status,
    info: () => ({
      version: app.getVersion(),
      platform: process.platform,
      packaged: app.isPackaged,
      updateMode: mode,
      autoCheck: getAutoCheck(),
      repoUrl: REPO_URL,
      status,
    }),
  };
}

module.exports = { createUpdater };
