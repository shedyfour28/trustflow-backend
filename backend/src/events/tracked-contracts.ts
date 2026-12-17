import { Injectable, Logger } from '@nestjs/common';
import { readFileSync, statSync } from 'fs';

@Injectable()
export class TrackedContracts {
  private readonly logger = new Logger(TrackedContracts.name);
  private readonly path = process.env.CONTRACTS_CONFIG_PATH ?? './config/contracts.json';
  private ids = new Set<string>();
  private lastMtimeMs = 0;

  /** Returns the current set, reloading only if the file changed. */
  get(): ReadonlySet<string> {
    try {
      const mtime = statSync(this.path).mtimeMs;
      if (mtime !== this.lastMtimeMs) {
        const parsed = JSON.parse(readFileSync(this.path, 'utf8'));
        const next = new Set<string>(parsed.contractIds ?? []);
        this.logDiff(this.ids, next);
        this.ids = next;
        this.lastMtimeMs = mtime;
      }
    } catch (err) {
      // Keep the last known-good set if the file is briefly unreadable
      this.logger.error(`Failed to reload contract config: ${(err as Error).message}`);
    }
    return this.ids;
  }

  has(id: string): boolean {
    return this.get().has(id);
  }

  private logDiff(prev: Set<string>, next: Set<string>) {
    const added = [...next].filter((x) => !prev.has(x));
    const removed = [...prev].filter((x) => !next.has(x));
    if (added.length || removed.length) {
      this.logger.log(`Tracked contracts changed. added=[${added}] removed=[${removed}]`);
    }
  }
}
