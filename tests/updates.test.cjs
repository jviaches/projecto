const test = require('node:test');
const assert = require('node:assert/strict');
const { parseVersion, isNewer, readLatestRelease, REPO_URL } = require('../electron/updates.cjs');

test('parseVersion reads tags and plain versions', () => {
  assert.deepEqual(parseVersion('v1.2.3'), [1, 2, 3]);
  assert.deepEqual(parseVersion('1.10.0-beta.2'), [1, 10, 0]);
  assert.equal(parseVersion('latest'), null);
  assert.equal(parseVersion(undefined), null);
});

test('isNewer compares numerically, not as text', () => {
  assert.equal(isNewer('v1.0.1', '1.0.0'), true);
  assert.equal(isNewer('1.10.0', '1.9.9'), true);
  assert.equal(isNewer('2.0.0', '1.99.99'), true);
  assert.equal(isNewer('1.0.0', '1.0.0'), false);
  assert.equal(isNewer('0.9.0', '1.0.0'), false);
  assert.equal(isNewer('garbage', '1.0.0'), false);
});

test('readLatestRelease ignores drafts and pre-releases, and links stay on this repository', () => {
  assert.equal(readLatestRelease(null), null);
  assert.equal(readLatestRelease({ tag_name: 'v1.2.0', draft: true }), null);
  assert.equal(readLatestRelease({ tag_name: 'v1.2.0', prerelease: true }), null);
  assert.equal(readLatestRelease({ tag_name: 'nightly' }), null);
  assert.deepEqual(readLatestRelease({ tag_name: 'v1.2.0', html_url: `${REPO_URL}/releases/tag/v1.2.0` }),
    { version: '1.2.0', url: `${REPO_URL}/releases/tag/v1.2.0` });
  assert.equal(readLatestRelease({ tag_name: 'v1.2.0', html_url: 'https://evil.example/x' }).url, `${REPO_URL}/releases/latest`);
});
