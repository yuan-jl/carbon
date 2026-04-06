/**
 * Cross-platform backend build (PyInstaller).
 *
 * Goal:
 * - Produce backend/dist/server/{server(.exe), ...} (onedir)
 * - Works on macOS/Windows/Linux without relying on rm -rf / python3.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function rmIfExists(p) {
  try {
    fs.rmSync(p, { recursive: true, force: true });
  } catch (_) {
    // ignore
  }
}

function exists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

function run(cmd, args, options) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', ...options });
  if (res.error) throw res.error;
  if (typeof res.status === 'number' && res.status !== 0) {
    throw new Error(`${cmd} exited with code ${res.status}`);
  }
}

function pickPython(backendDir) {
  const repoRoot = path.resolve(backendDir, '..');
  // Prefer repo venv if present; fall back to system python.
  const candidates = process.platform === 'win32'
    ? [
        path.join(backendDir, 'week2carbon', 'Scripts', 'python.exe'),
        path.join(repoRoot, 'week2carbon', 'Scripts', 'python.exe'),
        'python',
        'py',
      ]
    : [
        path.join(backendDir, 'week2carbon', 'bin', 'python'),
        path.join(repoRoot, 'week2carbon', 'bin', 'python'),
        'python3',
        'python',
      ];

  for (const c of candidates) {
    if (c.includes(path.sep)) {
      if (exists(c)) return c;
      continue;
    }
    // Assume it's on PATH
    return c;
  }
  // Fallback: should never happen
  return process.platform === 'win32' ? 'python' : 'python3';
}

function main() {
  const repoRoot = path.resolve(__dirname, '..');
  const backendDir = path.join(repoRoot, 'backend');
  const specPath = path.join(backendDir, 'server.spec');
  const pyinstallerConfigDir = path.join(backendDir, '.pyinstaller');

  if (!exists(specPath)) {
    throw new Error(`Missing PyInstaller spec: ${specPath}`);
  }

  console.log('[build-backend] Cleaning backend/dist and backend/build ...');
  rmIfExists(path.join(backendDir, 'dist'));
  rmIfExists(path.join(backendDir, 'build'));
  rmIfExists(pyinstallerConfigDir);
  try {
    fs.mkdirSync(pyinstallerConfigDir, { recursive: true });
  } catch (_) {
    // ignore
  }

  const python = pickPython(backendDir);
  console.log(`[build-backend] Using python: ${python}`);

  console.log('[build-backend] Running PyInstaller ...');
  run(
    python,
    ['-m', 'PyInstaller', '-y', 'server.spec'],
    {
      cwd: backendDir,
      env: {
        ...process.env,
        // Keep all PyInstaller caches within workspace (important for sandboxed builds).
        PYINSTALLER_CONFIG_DIR: pyinstallerConfigDir,
      },
    }
  );

  const outDir = path.join(backendDir, 'dist', 'server');
  if (!exists(outDir)) {
    throw new Error(`PyInstaller output not found: ${outDir}`);
  }
  console.log(`[build-backend] OK: ${outDir}`);
}

try {
  main();
} catch (e) {
  console.error('[build-backend] FAILED:', e && e.message ? e.message : e);
  process.exit(1);
}

