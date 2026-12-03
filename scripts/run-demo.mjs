// Launches the app on a throwaway data folder and records frames for the website animations into ./demo-output.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import electron from 'electron';

const out = path.resolve('demo-output');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'projecto-demo-'));
const child = spawn(electron, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, PROJECTO_DEMO: out, PROJECTO_DATA_DIR: path.join(data, 'data') },
});
child.on('exit', (code) => {
  fs.rmSync(data, { recursive: true, force: true });
  const err = path.join(out, 'error.txt');
  if (fs.existsSync(err)) { console.error(fs.readFileSync(err, 'utf8')); process.exit(1); }
  console.log(fs.existsSync(path.join(out, 'done.txt')) ? 'frames recorded in demo-output' : 'did not finish');
  process.exit(code ?? 0);
});
