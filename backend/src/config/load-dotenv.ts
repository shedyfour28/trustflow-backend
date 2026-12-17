import { join } from 'path';
import { existsSync } from 'fs';

/**
 * Documented configuration source precedence order (highest to lowest) (#1064):
 *   1. Real environment variables already present in `process.env` (including secrets-manager injections)
 *   2. `backend/.env.<NODE_ENV>.local` (when `NODE_ENV` is set, e.g. `.env.staging.local`)
 *   3. `backend/.env.<NODE_ENV>` (environment-specific overrides, e.g. `.env.staging`, `.env.production`)
 *   4. `backend/.env.local` (developer-local overrides)
 *   5. `backend/.env` (primary base configuration file)
 *   6. Root `../.env` (fallback)
 *
 * Because Node's `process.loadEnvFile()` never overwrites variables already set in `process.env`,
 * loading files from highest-precedence to lowest-precedence guarantees that more specific
 * sources always win deterministically.
 */
export function resolveDotEnvCandidates(
  cwd: string = process.cwd(),
  nodeEnv: string | undefined = process.env.NODE_ENV,
): string[] {
  const candidates: string[] = [];
  const trimmedEnv = nodeEnv?.trim();

  if (trimmedEnv) {
    candidates.push(join(cwd, `.env.${trimmedEnv}.local`));
    candidates.push(join(cwd, `.env.${trimmedEnv}`));
  }

  candidates.push(join(cwd, '.env.local'));
  candidates.push(join(cwd, '.env'));
  candidates.push(join(cwd, '..', '.env'));

  return candidates;
}

export function loadDotEnvFile(path?: string): void {
  if (!path) {
    const cwd = process.cwd();
    const defaultBackendEnv = join(cwd, '.env');
    const rootEnv = join(cwd, '..', '.env');

    if (existsSync(defaultBackendEnv) && existsSync(rootEnv)) {
      console.warn(
        '[loadDotEnvFile] Warning: Both root .env and backend/.env detected. ' +
          'backend/.env takes precedence as the primary configuration source.',
      );
    }

    for (const candidate of resolveDotEnvCandidates(cwd, process.env.NODE_ENV)) {
      tryLoad(candidate);
    }
    return;
  }

  tryLoad(path);
}

function tryLoad(filePath: string): void {
  try {
    process.loadEnvFile(filePath);
  } catch (error) {
    if (error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT') {
      return;
    }
    throw error;
  }
}
