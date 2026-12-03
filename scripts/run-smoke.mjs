// Launches the built app against a throwaway data folder, seeds demo data,
// clicks through every screen and writes screenshots to ./smoke-output.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import electron from 'electron';

const out = path.resolve('smoke-output');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'projecto-smoke-'));

const child = spawn(electron, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, PROJECTO_SMOKE: out, PROJECTO_DATA_DIR: path.join(data, 'data') },
});
child.on('exit', (code) => {
  fs.rmSync(data, { recursive: true, force: true });
  const log = fs.existsSync(path.join(out, 'smoke.log')) ? fs.readFileSync(path.join(out, 'smoke.log'), 'utf8') : '';
  console.log(log);
  process.exit(code ?? 0);
});
