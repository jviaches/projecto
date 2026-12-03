// Pure helpers for update checks (no Electron imports, so they can be unit-tested).

const REPO = { owner: 'jviaches', name: 'projecto' };
const REPO_URL = `https://github.com/${REPO.owner}/${REPO.name}`;
const LATEST_API = `https://api.github.com/repos/${REPO.owner}/${REPO.name}/releases/latest`;

/** "v1.2.3" / "1.2.3-beta.1" → [1, 2, 3] (pre-release suffix ignored), or null if it is not a version. */
function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v ?? '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** True when `candidate` is a higher version than `current`. Anything unparseable is never "newer". */
function isNewer(candidate, current) {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/**
 * Reads a GitHub "latest release" API response. Drafts and pre-releases are ignored.
 * Only links on this repository are returned, so an odd response cannot send the user elsewhere.
 */
function readLatestRelease(json) {
  if (!json || json.draft || json.prerelease || !parseVersion(json.tag_name)) return null;
  const version = parseVersion(json.tag_name).join('.');
  const url = typeof json.html_url === 'string' && json.html_url.startsWith(`${REPO_URL}/`) ? json.html_url : `${REPO_URL}/releases/latest`;
  return { version, url };
}

module.exports = { REPO, REPO_URL, LATEST_API, parseVersion, isNewer, readLatestRelease };
