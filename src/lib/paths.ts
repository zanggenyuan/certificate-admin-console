import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Absolute path of the repository root (this file lives in <root>/src/lib). */
export const repoRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');

/** SQLite file: DB_PATH env (relative to cwd) or data/app.db inside the repo. */
export function resolveDbPath(): string {
  const configured = process.env.DB_PATH;
  return configured ? path.resolve(process.cwd(), configured) : path.join(repoRoot, 'data', 'app.db');
}
