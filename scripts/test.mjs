import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const IS_WIN = process.platform === 'win32';
const py = path.join(ROOT, 'backend', '.venv', IS_WIN ? 'Scripts' : 'bin', IS_WIN ? 'python.exe' : 'python');
const npmCmd = IS_WIN ? 'npm.cmd' : 'npm';

const steps = [
  { name: 'Backend pytest', cmd: py, args: ['-m', 'pytest', '-v'], cwd: path.join(ROOT, 'backend') },
  { name: 'Python SDK & FailTape Demo pytest', cmd: py, args: ['-m', 'pytest', 'sdk/tests', 'demo/test_failtape_demo.py', '-v'], cwd: ROOT, env: { ...process.env, PYTHONPATH: `${path.join(ROOT, 'sdk')}${path.delimiter}${ROOT}` } },
  {
    name: 'TypeScript SDK tests',
    cmd: process.execPath,
    args: ['--test', path.join(ROOT, 'sdk-ts', 'test', 'sdk.test.mjs')],
    cwd: ROOT,
  },
  {
    name: 'Frontend Vitest',
    cmd: IS_WIN ? 'cmd.exe' : npmCmd,
    args: IS_WIN ? ['/d', '/s', '/c', 'npm test'] : ['test'],
    cwd: path.join(ROOT, 'frontend'),
  },
];

let failed = false;
for (const step of steps) {
  console.log(`\n=== ${step.name} ===`);
  const res = spawnSync(step.cmd, step.args, {
    cwd: step.cwd,
    env: step.env || process.env,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    failed = true;
    console.error(`\n[FAILED] ${step.name} exited with code ${res.status}`);
  }
}

process.exit(failed ? 1 : 0);
