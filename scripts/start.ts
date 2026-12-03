/**
 * One-command startup: `npm start`
 *   1. installs declared dependencies if node_modules is missing (npm install)
 *   2. builds the React app into web/dist (skip with SKIP_BUILD=1)
 *   3. starts the API + static server on PORT (default 3000); the SQLite database is created,
 *      migrated and seeded with the demo dataset on first run (DB_PATH, default data/app.db)
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../src/lib/paths.ts';

function npm(args: string[]): number {
  const result = spawnSync('npm', args, { cwd: repoRoot, stdio: 'inherit', shell: process.platform === 'win32' });
  return result.status ?? 1;
}

function step(name: string, run: () => number): void {
  console.log(`\n==> ${name}`);
  const started = performance.now();
  const code = run();
  if (code !== 0) {
    console.error(`\nFailed: ${name} (exit ${code})`);
    process.exit(code);
  }
  console.log(`    done in ${((performance.now() - started) / 1000).toFixed(1)}s`);
}

if (fs.existsSync(path.join(repoRoot, 'node_modules', 'fastify'))) {
  console.log('==> Dependencies already installed');
} else {
  step('Installing declared dependencies (npm install)', () => npm(['install', '--no-audit', '--no-fund']));
}

if (process.env.SKIP_BUILD === '1') {
  console.log('==> SKIP_BUILD=1, reusing web/dist');
} else {
  step('Building the web app (vite build)', () => npm(['run', 'build', '-w', 'web']));
}

const port = process.env.PORT ?? '3000';
console.log(`\n==> Certificate Admin Console: http://localhost:${port}  (Ctrl+C to stop)`);
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'src/server.ts'], {
  cwd: repoRoot,
  stdio: 'inherit',
  env: process.env,
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.kill(signal));
}
server.on('exit', (code) => process.exit(code ?? 0));
