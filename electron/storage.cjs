// Content-addressed blob store: every file version is stored once under its SHA-256 hash.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

class BlobStore {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
  }

  pathFor(hash) {
    return path.join(this.dir, hash.slice(0, 2), hash.slice(2));
  }

  hashFile(src) {
    return new Promise((resolve, reject) => {
      const h = crypto.createHash('sha256');
      fs.createReadStream(src)
        .on('error', reject)
        .on('data', (chunk) => h.update(chunk))
        .on('end', () => resolve(h.digest('hex')));
    });
  }

  /** Copies a file into the store. Returns { hash, size }. */
  async put(src) {
    const stat = await fsp.stat(src);
    if (!stat.isFile()) throw new Error(`Not a file: ${src}`);
    const hash = await this.hashFile(src);
    const dest = this.pathFor(hash);
    if (!fs.existsSync(dest)) {
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
      await fsp.copyFile(src, tmp);
      await fsp.rename(tmp, dest);
    }
    return { hash, size: stat.size };
  }

  exists(hash) {
    return fs.existsSync(this.pathFor(hash));
  }

  async remove(hash) {
    await fsp.rm(this.pathFor(hash), { force: true });
  }

  /** All hashes currently in the store. */
  list() {
    const out = [];
    if (!fs.existsSync(this.dir)) return out;
    for (const a of fs.readdirSync(this.dir)) {
      const sub = path.join(this.dir, a);
      if (a.length !== 2 || !fs.statSync(sub).isDirectory()) continue;
      for (const b of fs.readdirSync(sub)) if (!b.endsWith('.tmp')) out.push(a + b);
    }
    return out;
  }
}

module.exports = { BlobStore };
