import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const IS_WIN = process.platform === 'win32';
const binDir = path.join(ROOT, 'backend', '.venv', IS_WIN ? 'Scripts' : 'bin');
const py = path.join(binDir, IS_WIN ? 'python.exe' : 'python');
const npmCmd = IS_WIN ? 'npm.cmd' : 'npm';
const npxCmd = IS_WIN ? 'npx.cmd' : 'npx';

const steps = [
  {
    name: 'Python ruff check',
    cmd: py,
    args: ['-m', 'ruff', 'check', 'backend/app', 'backend/tests', 'sdk/failtape', 'sdk/agenttrace', 'sdk/tests', 'demo', 'scripts/merge_guard.py', 'scripts/failtape_benchmark.py'],
    cwd: ROOT,
  },
  {
    name: 'Frontend TypeScript check',
    cmd: IS_WIN ? 'cmd.exe' : npxCmd,
    args: IS_WIN ? ['/d', '/s', '/c', 'npx tsc --noEmit'] : ['tsc', '--noEmit'],
    cwd: path.join(ROOT, 'frontend'),
  },
  {
    name: 'Frontend ESLint',
    cmd: IS_WIN ? 'cmd.exe' : npmCmd,
    args: IS_WIN ? ['/d', '/s', '/c', 'npm run lint'] : ['run', 'lint'],
    cwd: path.join(ROOT, 'frontend'),
  },
];

let failed = false;
for (const step of steps) {
  console.log(`\n=== ${step.name} ===`);
  const res = spawnSync(step.cmd, step.args, {
    cwd: step.cwd,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    failed = true;
    console.error(`\n[FAILED] ${step.name} exited with code ${res.status}`);
  }
}

process.exit(failed ? 1 : 0);
