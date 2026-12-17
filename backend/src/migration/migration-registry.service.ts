import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { SchemaMigration } from './migration.types';
import { computeMigrationChecksum } from './migration-checksum.util';

export const MIGRATION_DEFINITIONS = 'MIGRATION_DEFINITIONS';

export interface MigrationDefinitionSummary {
  name: string;
  targetTable: string;
  description: string;
  /** Content checksum of this migration's current source (#882) — see migration-checksum.util. */
  checksum: string;
}

@Injectable()
export class MigrationRegistryService {
  private readonly byName: Map<string, SchemaMigration> = new Map();
  private readonly checksumByName: Map<string, string> = new Map();

  constructor(@Inject(MIGRATION_DEFINITIONS) definitions: SchemaMigration[]) {
    for (const definition of definitions) {
      if (this.byName.has(definition.name)) {
        throw new Error(`Duplicate migration name registered: ${definition.name}`);
      }
      this.byName.set(definition.name, definition);
      this.checksumByName.set(definition.name, computeMigrationChecksum(definition));
    }
  }

  get(name: string): SchemaMigration {
    const definition = this.byName.get(name);
    if (!definition) throw new NotFoundException(`Migration "${name}" is not registered`);
    return definition;
  }

  /** Current content checksum of a registered migration — see migration-checksum.util (#882). */
  getChecksum(name: string): string {
    const checksum = this.checksumByName.get(name);
    if (!checksum) throw new NotFoundException(`Migration "${name}" is not registered`);
    return checksum;
  }

  list(): MigrationDefinitionSummary[] {
    return [...this.byName.values()].map(m => ({
      name: m.name,
      targetTable: m.targetTable,
      description: m.description,
      checksum: this.checksumByName.get(m.name)!,
    }));
  }
}
