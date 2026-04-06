/**
 * Zip the built macOS .app using `ditto` (recommended for distribution).
 *
 * Why `ditto`:
 * - Preserves executable bits and macOS metadata
 * - Avoids "run from dmg/installer" pitfalls; ship a plain .zip containing .app
 *
 * Expected input:
 * - electron-builder already produced dist/mac-<arch>/<AppName>.app (via `--dir`)
 *
 * Output:
 * - dist/<AppName>-<version>-<arch>-mac-<timestamp>.zip
 * - dist/<AppName>-<version>-<arch>-mac.zip (alias, latest)
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function exists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

function listDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
}

function listApps(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.endsWith('.app'))
      .map((d) => d.name);
  } catch {
    return [];
  }
}

function run(cmd, args, options) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', ...options });
  if (res.error) throw res.error;
  if (typeof res.status === 'number' && res.status !== 0) {
    throw new Error(`${cmd} exited with code ${res.status}`);
  }
}

function main() {
  const repoRoot = path.resolve(__dirname, '..');
  const distDir = path.join(repoRoot, 'dist');
  const pkgJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf-8'));
  const version = String(pkgJson.version || '0.0.0');
  const ts = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace('T', '_')
    .slice(0, 15); // YYYYMMDD_HHMMSS

  if (!exists(distDir)) {
    throw new Error(`dist directory not found: ${distDir}`);
  }

  // Prefer mac-arm64 / mac-x64; fallback to any dist/mac* directory.
  const macDirs = listDirs(distDir).filter((name) => name === 'mac' || name.startsWith('mac-') || name.startsWith('mac'));
  if (macDirs.length === 0) {
    throw new Error(`No mac output directory found under dist/. Got: ${listDirs(distDir).join(', ')}`);
  }

  // Pick first directory that actually contains a .app.
  let appDir = null;
  let appName = null;
  let chosenMacDir = null;
  for (const d of macDirs) {
    const candidate = path.join(distDir, d);
    const apps = listApps(candidate);
    if (apps.length > 0) {
      chosenMacDir = d;
      appDir = candidate;
      appName = apps[0];
      break;
    }
  }

  if (!appDir || !appName) {
    throw new Error(`No .app found under dist/${macDirs.join(', ')}.`);
  }

  const appPath = path.join(appDir, appName);
  const arch = (chosenMacDir.startsWith('mac-') ? chosenMacDir.slice('mac-'.length) : process.arch) || 'unknown';
  const baseName = appName.replace(/\.app$/i, '');
  const outZip = path.join(distDir, `${baseName}-${version}-${arch}-mac-${ts}.zip`);
  const latestZip = path.join(distDir, `${baseName}-${version}-${arch}-mac.zip`);

  // Remove existing output to avoid confusing partial artifacts.
  try {
    fs.rmSync(outZip, { force: true });
  } catch (_) {}
  try {
    fs.rmSync(latestZip, { force: true });
  } catch (_) {}

  console.log(`[zip-mac-app] Zipping: ${appPath}`);
  console.log(`[zip-mac-app] Output: ${outZip}`);

  // ditto -c -k --sequesterRsrc --keepParent <app> <zip>
  run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', appPath, outZip], { cwd: repoRoot });

  if (!exists(outZip)) {
    throw new Error(`Zip not created: ${outZip}`);
  }
  // Also create a stable "latest" alias file name (easy for scripts/users).
  try {
    fs.copyFileSync(outZip, latestZip);
  } catch (_) {
    // ignore
  }
  console.log('[zip-mac-app] OK');
}

try {
  main();
} catch (e) {
  console.error('[zip-mac-app] FAILED:', e && e.message ? e.message : e);
  process.exit(1);
}

