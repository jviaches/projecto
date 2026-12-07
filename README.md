# Projecto

**A local-first desktop app for managing any kind of project: files with full version history, itemized invoices, tasks, notes, time tracking and tax-ready reports, all in one place and all on your own computer.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Electron](https://img.shields.io/badge/Electron-45-47848f)
![React](https://img.shields.io/badge/React-19-61dafb)
[![Release](https://img.shields.io/github/v/release/jviaches/projecto)](https://github.com/jviaches/projecto/releases/latest)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux-0078d4)
[![Website](https://img.shields.io/badge/website-jviaches.github.io%2Fprojecto-0f766e)](https://jviaches.github.io/projecto/)
[![Buy me a coffee](https://img.shields.io/badge/support-buy%20me%20a%20coffee-ffdd00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/jviaches)
[![GitHub Sponsors](https://img.shields.io/badge/sponsor-GitHub%20Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/jviaches)

Projecto is built for people who run projects of very different kinds (software, hardware, installations, construction, events, a side business, a hobby) and want one tidy place that remembers everything: every version of every file, every invoice and expense line by line, every hour worked and every change made.

There is no account, no login, no cloud and no subscription. Your data is a SQLite database and a folder of files on your disk.

<p align="center">
  <img src="docs/screenshots/overview.png" alt="Projecto overview: project cards, tasks due soon, hours and unpaid invoices" width="860">
</p>

---

## Table of contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Getting started](#getting-started)
- [Using Projecto](#using-projecto)
- [Your data](#your-data)
- [Privacy and security](#privacy-and-security)
- [Development](#development)
- [Project structure](#project-structure)
- [How it works](#how-it-works)
- [Roadmap and known limits](#roadmap-and-known-limits)
- [Releasing](#releasing-maintainers)
- [Contributing](#contributing)
- [License](#license)

---

## Features

### Projects

- Name, type, status, client, start and end dates, budget, hourly rate, currency (**CAD by default**) and color.
- An optional project picture; without one, the first letter of the name on the project color.
- **Business or personal.** Mark each project as *Business* or *Personal / hobby*, so that business expenses can be reported separately (for example to the CRA) from hobby spending.
- **Favorites.** Star a project to pin it to a *Favorites* section at the top of the sidebar.
- Projects are listed A–Z by default; the Overview can also sort by recent activity or due date, and filter by status and use.
- Archive projects to hide them without losing anything.

### Sections

Split a project into sections (for example *Hardware*, *Software*, *Installation*). Files, invoices, tasks, notes and time entries can belong to a section or to *General*. Sections can be reordered, and deleting one asks where its contents should go.

### Versioned files

- Drop files of **any type** onto a project, or use *Add files*.
- A file dropped with the same name as an existing one in that section becomes its **next version**. Every version is kept.
- Open, save a copy of, preview (images and PDFs) or restore any version.
- Identical content is stored once (content-addressed storage), and uploading an unchanged file is detected.
- **Edit in place:** open a file from Projecto, edit and save it in its own program, and Projecto offers to store the edit as a new version.
- Categories, tags and descriptions; a Trash with undo.
- **PDF viewer with comments.** Click a PDF to read it in the built-in viewer: 70% of the window or full screen, zoom with the mouse wheel (Ctrl + wheel always zooms, Shift + wheel always scrolls; a toggle switches the plain wheel between zooming and scrolling), jump between pages, and **pin comments** to any spot on a page. Comments can be edited, marked resolved and deleted. They are kept per version inside Projecto and never change the PDF file.

### Itemized invoices

- **Income** (you bill a client) and **expenses** (you pay a supplier).
- Every invoice is made of line items: description, quantity, unit, unit price, and optionally a **link** (for example a product page) and a **small image**.
- The subtotal is the sum of the lines. Tax is an amount or a Canadian rate shortcut: GST 5%, HST 13% / 15%, GST+QST 14.975%.
- Currency per invoice, issue and due dates, status (draft, open, paid, cancelled, and automatically *overdue*), an attached document, and totals per currency.
- Spending is tracked against the project budget.
- Click any column header to sort the table.
- History records every added, removed or changed line.
- **Printable PDF.** An invoice to a client can be saved as a clean, client-ready PDF (row menu, or *Save as PDF* inside the invoice). It shows your logo and business details, the client's address, every line with its picture, tax, the total, notes, payment instructions and a PAID / OVERDUE / DRAFT stamp. Fill in your details once under the gear icon, *Your business details*. The PDF is made on your computer.

### Reports

A Reports screen looks across **all projects** at once.

- Filter by **period** (this or last year, quarter, month, last 12 months, or custom dates), **business or personal**, specific projects, project status, **income or expenses**, invoice status, currency, and free text (supplier, client, number or item).
- Totals per currency with GST/HST paid and collected, net, breakdowns by project and by month, and the full invoice list.
- Ready-made presets, such as *Business expenses, last tax year*.
- **Export** to CSV (one row per invoice, or one row per line item, opens cleanly in Excel and Google Sheets) or to a PDF of the page.
- Your last filters are remembered.

<p align="center">
  <img src="docs/screenshots/reports.png" alt="Reports screen with filters, totals per currency, and breakdowns by project and month" width="860">
</p>

### Tasks

A board with *To do*, *In progress* and *Done* columns, priorities and due dates. Tasks can belong to a section and be timed with one click.

### Time tracking

- Start a timer from the Time tab, or from the play button on a task card, or log hours afterwards by typing `1:30`, `1.5h` or `45m`.
- The running timer shows in the sidebar on every screen and **keeps running if you close the app**.
- Entries link to a section and a task and can be marked billable.
- Totals per week, month, section and task, plus the value of billable hours at the project's hourly rate.
- **Hours charts in every project:** hours per week for the last 12 weeks (billable or not), time per section, which weekdays you work on it, and an activity calendar. Hide or show them with the *Charts* header.
- **Time across all projects on the Overview:** the total for a period (this week or month, last 30 or 90 days, this year, all time) against the same stretch of the period before, a ranking of projects, business against personal, hours per week by project, and the activity calendar. Every chart has a hover readout and a *Table* switch for the same numbers.

### Notes

Free-form notes with **revision history**: every save keeps the previous text.

### History

Every change (uploads, edits, status changes, moves, deletions, invoice line edits) is recorded with a timestamp, per project and across all projects, with the old and new values. The Overview shows recent activity, 20 entries at a time.

### Everything else

- **Search everything** with `Ctrl+K`: projects, files, invoices, tasks and notes.
- **Backup** from the gear icon at the bottom-left: copies the database and all stored files to a folder you choose.
- Works fully offline.

---

## Screenshots

| Files and versions | Itemized invoices |
| --- | --- |
| <img src="docs/screenshots/files.png" alt="Project files with categories and version badges"> | <img src="docs/screenshots/invoices.png" alt="Invoice table sorted by party"> |

---

## Getting started

### Download

Get the latest build from the **[Releases page](https://github.com/jviaches/projecto/releases/latest)**:

| File | For | Updates itself |
| --- | --- | --- |
| `Projecto-Setup-<version>.exe` | **Windows installer.** Installs for the current user (no administrator rights needed) and adds a Start menu shortcut. | Yes |
| `Projecto-<version>-portable.exe` | **Standalone Windows app.** Nothing to install: run it from any folder or a USB stick. | Tells you when a new release exists and links to it |
| `Projecto-<version>.AppImage` | **Linux** (x64). Standalone: make it executable and run it. | Yes |

**Windows:** the builds are not code-signed yet, so Windows SmartScreen may say "Windows protected your PC". Choose *More info*, then *Run anyway*.

**Linux:**

```sh
chmod +x Projecto-*.AppImage
./Projecto-*.AppImage
```

AppImages need FUSE 2 (`libfuse2`, on Ubuntu 22.04+ `sudo apt install libfuse2`). The Linux build is produced by the release pipeline and has had less testing than the Windows build, so please report any problems.

### Updates

- The installer and the AppImage **download new releases in the background** and install them when you restart. A notice appears in the sidebar when an update is ready.
- The portable build cannot replace itself, so it shows a notice with a link to the new release instead.
- **Settings** (gear icon, bottom-left) shows the version, a *Check for updates* button, and a switch to stop the automatic check at start-up.
- Updating never touches your data folder.

### Run from source

#### Requirements

- **Node.js 22.13 or newer** (24+ recommended) and npm.
- Any platform Electron supports. Projecto is developed on Windows; Linux builds are made by the release pipeline; macOS is untested.

The database uses Node's built-in `node:sqlite`, so there are **no native modules to compile** and no extra tools to install.

#### Install and run

```sh
git clone https://github.com/jviaches/projecto.git
cd projecto
npm install
npm start
```

`npm start` builds the UI and opens the app.

#### Try it with your own data folder

By default Projecto stores data in your user profile (see [Your data](#your-data)). To experiment without touching it, point it at another folder:

```powershell
$env:PROJECTO_DATA_DIR = "C:\temp\projecto-playground"
npm start
```

```sh
# macOS / Linux
PROJECTO_DATA_DIR=/tmp/projecto-playground npm start
```

---

## Using Projecto

A short tour of the main ideas.

1. **Create a project** with the `+` next to *Projects* in the sidebar (or *New project* on the Overview). Choose *Business* or *Personal / hobby*.
2. **Add sections** with the *+ Section* chip at the top of a project.
3. **Drop files** anywhere on the Files tab. Drop a file with an existing name to add a new version of it.
4. **Record invoices and expenses** on the Invoices tab. Add a line per item, with a link and picture if useful, pick the tax, and attach the PDF if you have one.
5. **Track time** with the play button, or type hours by hand.
6. **Open Reports** from the sidebar to filter across all projects, then export a CSV or PDF.

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` | Search everything |
| `/` | Focus the project search on the Overview |
| `Esc` | Close the open dialog or menu |

### A typical tax-time workflow

1. Mark business projects as *Business* and hobby projects as *Personal*.
2. Record expenses as you go, with the supplier, the GST/HST and the receipt attached.
3. At year end, open **Reports → Presets → Business expenses, last tax year**.
4. Export **CSV: one row per invoice** for your accountant, or **PDF** for your records.

> Projecto helps you organize and total your records. It is not tax software and does not give tax advice. Check amounts and categories with your accountant.

---

## Your data

Everything lives in one folder:

| Platform | Default location |
| --- | --- |
| Windows | `%APPDATA%\Projecto\data` |
| macOS | `~/Library/Application Support/Projecto/data` |
| Linux | `~/.config/Projecto/data` |

Set the `PROJECTO_DATA_DIR` environment variable to use a different folder.

```
data/
├── projecto.db      SQLite database (projects, invoices, tasks, notes, history, ...)
└── storage/         every file version, named by its SHA-256 hash
```

- **Backup:** use the gear icon in the app, or copy the whole `data` folder while the app is closed.
- **Moving to another computer:** copy the `data` folder, or restore a backup folder, into the same place.
- **Upgrades:** the database schema is versioned and migrated automatically when the app starts. Take a backup before upgrading a copy you care about.
- Nothing is ever deleted silently: deletions are recorded in History, and files go to Trash first.

---

## Privacy and security

- **Local only.** Projecto has no server, no account and no telemetry. It does not send your data anywhere.
- The only network activity of the app itself is the **update check**: a request to `github.com` asking for the latest release of this repository, and, for the installer and AppImage, downloading the new version from the same place. No information about you or your data is sent. You can turn the automatic check off in Settings.
- Otherwise the network is only used when *you* click a link (for example a product page on an invoice line), which opens in your default browser.
- The window is hardened: context isolation on, Node integration off, renderer sandboxed, and a strict Content-Security-Policy in production builds (`default-src 'self'`, no remote scripts, no remote connections).
- The renderer can only call an explicit allow-list of data methods (`API_METHODS` in `electron/main.cjs`). Anything else is refused.
- Stored files are served to the UI through a private `projecto://` protocol that only resolves known file versions and images by id or hash.
- CSV exports quote cells that start with `=`, `+`, `-` or `@`, to prevent spreadsheet formula injection.
- Your data is **not encrypted** at rest. Use disk encryption (for example BitLocker) if the machine can be accessed by others.

Found a security problem? Please report it privately (see [Contributing](#contributing)) instead of opening a public issue.

---

## Development

### Commands

```sh
npm install        # install dependencies
npm start          # build the UI and open the app
npm run dev        # development mode with live reload (Vite dev server + Electron)
npm run build      # build the UI into dist/ only
npm test           # unit tests (Node's built-in test runner)
npm run smoke      # end-to-end check: clicks through every screen with demo data
npm run dist:win   # build the Windows installer and portable exe into release/
npm run dist:linux # build the Linux AppImage (run this on Linux)
```

### Tests

- **`npm test`** runs `tests/repo.test.cjs` against a throwaway database in a temp folder. It covers the data layer: projects, sections, file versioning and deduplication, invoices and tax, reports and their filters, favorites and sorting, activity paging, time tracking and history.
- **`npm run smoke`** builds the UI and launches the real Electron app with `PROJECTO_SMOKE` set. A script (`scripts/smoke.cjs`) seeds demo data, drives the interface (search, files, invoices, tasks, notes, time, reports, exports, sidebar), checks the results, and saves **screenshots to `smoke-output/`**. It prints `NO ERRORS` when everything passes. Save dialogs are stubbed so nothing opens on your screen.

Please run both before sending a change.

### Debugging tips

- `npm run dev` gives hot reload: edits to files in `src/` show up in the open window.
- Use `PROJECTO_DATA_DIR` to work on a scratch database.
- To reset everything, close the app and delete the data folder.

---

## Project structure

```
projecto/
├── electron/
│   ├── main.cjs         window, IPC, file dialogs, opening/watching files, CSV/PDF export, backup
│   ├── preload.cjs      the small, safe API exposed to the UI
│   ├── repo.cjs         SQLite schema, migrations, every data operation and the history log
│   ├── updater.cjs      in-app update check and download (electron-updater, GitHub releases)
│   ├── updates.cjs      version comparison and release parsing, kept free of Electron so it is testable
│   └── storage.cjs      content-addressed file store (SHA-256)
├── src/
│   ├── App.jsx          shell: sidebar, routing, favorites, timer widget
│   ├── api.js           IPC wrapper, data refresh hook, formatting helpers
│   ├── ui.jsx           shared components: menus, modals, pager, multi-select, sorting
│   ├── styles.css       all styling, including print styles for the PDF export
│   └── views/           one file per screen: Home, Project, Files, Invoices,
│                        Reports, Tasks, Time, Notes, History
├── tests/               unit tests: data layer, update logic
├── .github/workflows/   CI (tests + build) and the release pipeline
├── scripts/             dev server launcher, the end-to-end smoke test, and the recorder for the website animations (npm run demo, then make-gifs.py)
├── build/               application icons
├── site/                the project website (static HTML, deployed to GitHub Pages by .github/workflows/pages.yml)
├── flatpak/             Flatpak recipe and AppStream metadata for Flathub (not yet built, see its README)
├── docs/screenshots/    images used in this README
└── index.html, vite.config.mjs, package.json
```

---

## How it works

**Stack:** [Electron](https://www.electronjs.org/) 45, [React](https://react.dev/) 19 (plain JSX, no TypeScript), [Vite](https://vitejs.dev/) 8, and SQLite through Node's built-in `node:sqlite` (`DatabaseSync`). The only runtime dependencies are React and React DOM.

**Main process owns the data.** All reads and writes happen in `electron/repo.cjs`. The renderer calls them through one IPC channel, `api(method, args)`, which checks the method against an allow-list. Every operation that changes data also writes an entry to the `activity` table, which is what powers History.

**Schema migrations** are an ordered list in `repo.cjs`, tracked with SQLite's `PRAGMA user_version`. To change the schema, append a new migration and never edit an old one.

**File storage.** Each file version is hashed with SHA-256 and copied to `storage/` under its hash. Two versions (or two files) with identical content share one blob. The database holds the names, versions and links to blobs.

**Refreshing the UI.** The renderer keeps a revision counter. After any change it calls `bump()`, and every `useData(fn, deps)` hook reloads while keeping the old data visible, so screens update without flicker.

**Opening files for editing.** *Open* copies a version to a temp folder and opens it with the system's default program. Projecto watches that copy, and when you save it there, offers to store the result as a new version.

**Exports.** CSV is written with a UTF-8 byte-order mark so Excel reads accents and currency symbols correctly. PDF export uses Electron's `printToPDF` on the Reports page, with print-specific CSS that hides the controls and shows a header describing the filters.

---

## Roadmap and known limits

Honest list of what is not there yet:

- The Windows and Linux builds are **not code-signed**, so Windows SmartScreen shows a warning on first run.
- The portable Windows build cannot update itself (it only announces new releases).
- There is no macOS build. Windows is the best-tested platform.
- Single user, single computer. There is no sync or sharing between devices; use the backup or copy the data folder.
- No data encryption at rest.
- Tax handling is limited to GST/HST/QST presets and a free tax amount. There are no per-category expense codes (for example CRA T2125 lines).
- Amounts in different currencies are listed and totaled per currency, never converted.
- The UI is in English only.

Ideas and pull requests for any of these are welcome.

---

## Releasing (maintainers)

Releases are built by GitHub Actions (`.github/workflows/release.yml`) for Windows and Linux.

1. Bump `version` in `package.json` and commit it.
2. Tag and push: `git tag v1.1.0 && git push origin v1.1.0`. The tag must match the version.
3. The pipeline runs the tests, builds the installer, the portable exe and the AppImage, and publishes them as a GitHub release together with `latest.yml` and `latest-linux.yml`. Installed copies find the new version through those two files.

To build locally instead: `npm run dist:win` (on Windows) or `npm run dist:linux` (on Linux). The results appear in `release/`.

---

## Contributing

Contributions are welcome: bug reports, ideas, documentation and code.

1. **Open an issue first** for anything bigger than a small fix, so we can agree on the approach.
2. Fork the repository and create a branch for your change.
3. Keep changes focused. Follow the style of the surrounding code: plain JSX, no new dependencies unless clearly needed, schema changes only through a new migration.
4. Add or update tests in `tests/repo.test.cjs` for data-layer changes, and extend `scripts/smoke.cjs` for UI changes.
5. Run `npm test` and `npm run smoke` and make sure both pass.
6. Open a pull request describing what changed and why, with a screenshot for visible changes.

**Reporting a vulnerability:** please do not open a public issue. Report it privately through the repository's [security advisories](https://github.com/jviaches/projecto/security/advisories/new), with steps to reproduce.

By contributing you agree that your contribution is licensed under the MIT License, the same as the project.

---

## License

Projecto is released under the [MIT License](LICENSE). You are free to use, copy, modify, merge, publish, distribute and sell it, provided the copyright and license notice are kept.

Third-party components keep their own licenses: Electron (MIT), React (MIT), Vite (MIT).

---

## Support the project

Projecto is free, has no ads and collects nothing. If it saves you time, you can support its development with [Buy me a coffee](https://buymeacoffee.com/jviaches) or [GitHub Sponsors](https://github.com/sponsors/jviaches). It is entirely optional; a star, a bug report or telling a friend helps just as much.
