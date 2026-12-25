import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(ROOT, 'backend');
const FRONTEND_DIR = path.join(ROOT, 'frontend');
const ENV_PATH = path.join(ROOT, '.env');
const ENV_EXAMPLE_PATH = path.join(ROOT, '.env.example');
const IS_WIN = process.platform === 'win32';

const BACKEND_HOST = '127.0.0.1';
const BACKEND_PORT = 8000;
const FRONTEND_HOST = '127.0.0.1';
const FRONTEND_PORT = 5173;

const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  blue: '\x1b[34m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
};

const activeChildren = new Set();
let shuttingDown = false;

function log(prefix, color, msg) {
  console.log(`${color}${prefix}${c.reset} ${msg}`);
}

function logInfo(msg) {
  log('[agenttrace]', c.cyan, msg);
}

function logWarn(msg) {
  log('[agenttrace]', c.yellow, msg);
}

function logError(msg) {
  console.error(`${c.red}[agenttrace] ERROR:${c.reset} ${msg}`);
}

function prefixStream(stream, label, color) {
  if (!stream) return;
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  rl.on('line', (line) => {
    console.log(`${color}[${label}]${c.reset} ${line}`);
  });
}

function parseEnvFile(filePath) {
  const vars = {};
  if (!fs.existsSync(filePath)) return vars;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    vars[key] = val;
  }
  return vars;
}

function ensureEnvFile() {
  if (!fs.existsSync(ENV_PATH)) {
    if (fs.existsSync(ENV_EXAMPLE_PATH)) {
      fs.copyFileSync(ENV_EXAMPLE_PATH, ENV_PATH);
      logInfo('Created .env from .env.example (existing credentials are never overwritten).');
      logInfo('Edit .env later if you want to enable PostgreSQL or GEMINI_API_KEY.');
    } else {
      logWarn('Neither .env nor .env.example was found. Proceeding with default local configuration.');
    }
  }
  return { ...parseEnvFile(ENV_PATH), ...process.env };
}

function commandExists(cmd, args = ['--version']) {
  if (IS_WIN && cmd.toLowerCase().endsWith('.cmd')) {
    const res = spawnSync('cmd.exe', ['/d', '/s', '/c', `${cmd} ${args.join(' ')}`], {
      stdio: 'ignore',
    });
    return res.status === 0;
  }
  const res = spawnSync(cmd, args, { stdio: 'ignore' });
  return res.status === 0;
}

function venvPaths() {
  const binDir = IS_WIN ? path.join(BACKEND_DIR, '.venv', 'Scripts') : path.join(BACKEND_DIR, '.venv', 'bin');
  return {
    python: path.join(binDir, IS_WIN ? 'python.exe' : 'python'),
    alembic: path.join(binDir, IS_WIN ? 'alembic.exe' : 'alembic'),
    uvicorn: path.join(binDir, IS_WIN ? 'uvicorn.exe' : 'uvicorn'),
  };
}

function runSetupScript() {
  if (!IS_WIN) {
    logError('Automatic bootstrap script scripts/setup.ps1 is designed for Windows PowerShell. Install backend and frontend dependencies manually.');
    process.exit(1);
  }
  logWarn('Missing local project dependencies detected. Running scripts/setup.ps1 (no global packages will be modified)...');
  const res = spawnSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'scripts', 'setup.ps1')],
    { cwd: ROOT, stdio: 'inherit' },
  );
  if (res.status !== 0) {
    logError('Automatic setup failed. Fix the error above and retry "npm run setup" or "npm run dev".');
    process.exit(res.status || 1);
  }
}

function checkPrerequisitesAndBootstrap() {
  if (!commandExists('node')) {
    logError('Node.js is not installed or not on PATH. Install Node.js 20+ LTS from https://nodejs.org/');
    process.exit(1);
  }
  const npmCmd = IS_WIN ? 'npm.cmd' : 'npm';
  if (!commandExists(npmCmd)) {
    logError('npm is not available. Reinstall Node.js from https://nodejs.org/');
    process.exit(1);
  }
  if (!commandExists('python') && !commandExists('py')) {
    logError('Python 3.10+ is not installed or not on PATH. Install Python 3.11+ from https://www.python.org/downloads/');
    process.exit(1);
  }

  const vp = venvPaths();
  let needsSetup = false;

  if (!fs.existsSync(vp.python)) {
    needsSetup = true;
  } else {
    const modCheck = spawnSync(
      vp.python,
      ['-c', 'import fastapi, uvicorn, sqlalchemy, alembic, agenttrace, failtape'],
      { cwd: BACKEND_DIR, stdio: 'ignore' },
    );
    const alembicCheck = spawnSync(
      vp.python,
      ['-m', 'alembic', '--version'],
      { cwd: BACKEND_DIR, stdio: 'ignore' },
    );
    if (modCheck.status !== 0 || alembicCheck.status !== 0) {
      needsSetup = true;
    }
  }

  if (!fs.existsSync(path.join(FRONTEND_DIR, 'node_modules'))) {
    needsSetup = true;
  }

  if (needsSetup) {
    runSetupScript();
  }
}

function checkTcpPortFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

function checkTcpConnect(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.end();
      resolve(true);
    });
    socket.once('error', () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(false);
    });
  });
}

function findWindowsPortPid(port) {
  if (!IS_WIN) return null;
  const res = spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess)`,
    ],
    { encoding: 'utf8' },
  );
  const pid = (res.stdout || '').trim();
  return pid || null;
}

async function ensurePortsFree() {
  const checks = [
    { name: 'Backend API', port: BACKEND_PORT, host: BACKEND_HOST },
    { name: 'Frontend dev server', port: FRONTEND_PORT, host: FRONTEND_HOST },
  ];
  const conflicts = [];
  for (const item of checks) {
    const free = await checkTcpPortFree(item.port, item.host);
    if (!free) {
      const pid = findWindowsPortPid(item.port);
      conflicts.push({ ...item, pid });
    }
  }
  if (conflicts.length > 0) {
    logError('Required local port(s) are already in use:');
    for (const conf of conflicts) {
      const pidHint = conf.pid ? ` (PID ${conf.pid})` : '';
      console.error(`  - ${conf.name}: ${conf.host}:${conf.port}${pidHint}`);
    }
    console.error('\nTo stop existing AgentTrace services, run:');
    console.error('  npm run stop\n');
    process.exit(1);
  }
}

async function ensureDatabaseReady(envVars) {
  const dbUrl = (envVars.DATABASE_URL || 'sqlite:///./agenttrace.db').trim();
  if (dbUrl.startsWith('postgres://') || dbUrl.startsWith('postgresql')) {
    let parsed;
    try {
      parsed = new URL(dbUrl.replace(/^postgresql\+[^:]+:\/\//, 'postgresql://'));
    } catch {
      logError(`Invalid DATABASE_URL format: ${dbUrl}`);
      process.exit(1);
    }
    const host = parsed.hostname || '127.0.0.1';
    const port = Number(parsed.port || 5432);
    logInfo(`Checking PostgreSQL connectivity at ${host}:${port}...`);

    let reachable = await checkTcpConnect(host, port);
    if (!reachable) {
      const hasCompose = fs.existsSync(path.join(ROOT, 'docker-compose.yml'));
      if (hasCompose && commandExists('docker')) {
        logWarn(`PostgreSQL not reachable at ${host}:${port}. Starting Docker Compose service "db"...`);
        const up = spawnSync('docker', ['compose', 'up', '-d', 'db'], {
          cwd: ROOT,
          stdio: 'inherit',
        });
        if (up.status !== 0) {
          logError(
            'Failed to start PostgreSQL container. Ensure Docker Desktop is running, or switch DATABASE_URL in .env to sqlite:///./agenttrace.db.',
          );
          process.exit(1);
        }
        const deadline = Date.now() + 30000;
        while (Date.now() < deadline) {
          if (await checkTcpConnect(host, port)) {
            reachable = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
    }

    if (!reachable) {
      logError(
        `PostgreSQL is unavailable at ${host}:${port}. Start PostgreSQL/Docker Desktop, or set DATABASE_URL=sqlite:///./agenttrace.db in .env for local SQLite development.`,
      );
      process.exit(1);
    }
    logInfo(`PostgreSQL is reachable at ${host}:${port}.`);
    return `PostgreSQL (${host}:${port})`;
  }

  logInfo(`Using local SQLite database (${dbUrl}).`);
  return `SQLite (${dbUrl})`;
}

function runMigrations(envVars) {
  const vp = venvPaths();
  logInfo('Applying database migrations (alembic upgrade head)...');
  const res = spawnSync(vp.python, ['-m', 'alembic', 'upgrade', 'head'], {
    cwd: BACKEND_DIR,
    env: envVars,
    encoding: 'utf8',
  });
  if (res.stdout) process.stdout.write(`${c.dim}${res.stdout}${c.reset}`);
  if (res.stderr) process.stderr.write(`${c.dim}${res.stderr}${c.reset}`);
  if (res.status !== 0) {
    logError(
      'Database migration failed (alembic upgrade head). Check DATABASE_URL in .env and backend logs above. Existing database data was not deleted.',
    );
    process.exit(res.status || 1);
  }
}

async function waitForHealth(url, { timeoutMs = 30000, expectJsonDb = false, childRef = null }) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (shuttingDown) return false;
    if (childRef && childRef.exitCode !== null) {
      return false;
    }
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (resp.ok) {
        if (!expectJsonDb) return true;
        const data = await resp.json();
        if (data && data.database === 'connected') {
          return true;
        }
      }
    } catch {
      // Service still booting
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null || !child.pid) return;
  try {
    if (IS_WIN) {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // Process already exited
  }
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('');
  logInfo('Shutting down AgentTrace AI services cleanly...');
  for (const child of activeChildren) {
    killProcessTree(child);
  }
  activeChildren.clear();
  logInfo('All services stopped.');
  process.exit(exitCode);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
process.on('SIGHUP', () => shutdown(0));

async function main() {
  console.log(`\n${c.bold}${c.cyan}AgentTrace AI — Local Development Launcher${c.reset}\n`);

  const envVars = ensureEnvFile();
  checkPrerequisitesAndBootstrap();
  await ensurePortsFree();

  const dbLabel = await ensureDatabaseReady(envVars);
  runMigrations(envVars);

  const backendUrl = `http://${BACKEND_HOST}:${BACKEND_PORT}`;
  const frontendUrl = `http://${FRONTEND_HOST}:${FRONTEND_PORT}`;
  const effectiveApiUrl = (envVars.VITE_API_BASE_URL || backendUrl).replace(/\/$/, '');

  // Ensure Vite connects to the local backend consistently
  const childEnv = {
    ...envVars,
    PYTHONUNBUFFERED: '1',
    VITE_API_BASE_URL: effectiveApiUrl,
  };

  const vp = venvPaths();

  logInfo(`Starting backend API on ${backendUrl} ...`);
  const backend = spawn(
    vp.python,
    [
      '-m',
      'uvicorn',
      'app.main:app',
      '--reload',
      '--host',
      BACKEND_HOST,
      '--port',
      String(BACKEND_PORT),
    ],
    {
      cwd: BACKEND_DIR,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  activeChildren.add(backend);
  prefixStream(backend.stdout, 'backend', c.blue);
  prefixStream(backend.stderr, 'backend', c.blue);

  backend.on('exit', (code) => {
    activeChildren.delete(backend);
    if (!shuttingDown) {
      logError(`Backend exited unexpectedly with code ${code ?? 'unknown'}. Stopping all services.`);
      shutdown(code || 1);
    }
  });

  const backendReady = await waitForHealth(`${backendUrl}/api/v1/health`, {
    timeoutMs: 30000,
    expectJsonDb: true,
    childRef: backend,
  });
  if (!backendReady) {
    logError(`Backend did not become healthy at ${backendUrl}/api/v1/health within 30s.`);
    shutdown(1);
  }
  logInfo(`Backend ready and database connected.`);

  logInfo(`Starting frontend dev server on ${frontendUrl} ...`);
  const viteBin = path.join(FRONTEND_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const frontend = spawn(
    process.execPath,
    [viteBin, '--host', FRONTEND_HOST, '--port', String(FRONTEND_PORT), '--strictPort'],
    {
      cwd: FRONTEND_DIR,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  activeChildren.add(frontend);
  prefixStream(frontend.stdout, 'frontend', c.green);
  prefixStream(frontend.stderr, 'frontend', c.green);

  frontend.on('exit', (code) => {
    activeChildren.delete(frontend);
    if (!shuttingDown) {
      logError(`Frontend exited unexpectedly with code ${code ?? 'unknown'}. Stopping all services.`);
      shutdown(code || 1);
    }
  });

  const frontendReady = await waitForHealth(frontendUrl, {
    timeoutMs: 30000,
    expectJsonDb: false,
    childRef: frontend,
  });
  if (!frontendReady) {
    logError(`Frontend did not become reachable at ${frontendUrl} within 30s.`);
    shutdown(1);
  }

  console.log('');
  console.log(`${c.bold}${c.green}  AgentTrace AI is running!${c.reset}`);
  console.log(`  ${c.bold}Frontend UI:${c.reset}   ${frontendUrl}`);
  console.log(`  ${c.bold}Backend API:${c.reset}   ${backendUrl}`);
  console.log(`  ${c.bold}OpenAPI Docs:${c.reset}  ${backendUrl}/docs`);
  console.log(`  ${c.bold}Health Check:${c.reset}  ${backendUrl}/api/v1/health`);
  console.log(`  ${c.bold}API Base URL:${c.reset}  ${effectiveApiUrl}`);
  console.log(`  ${c.bold}Database:${c.reset}      ${dbLabel}`);
  console.log(`\n  ${c.dim}Press Ctrl+C to stop both services cleanly.${c.reset}\n`);
}

main().catch((err) => {
  logError(err?.message || String(err));
  shutdown(1);
});
