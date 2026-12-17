import { Injectable, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SanitizedLogger } from '../common/logging/sanitized-logger';
import { DatabaseService } from '../common/database/database.service';
import { config } from '../config/env.config';

/**
 * The `audit_logs` table is append-only (see `AuditService.onModuleInit()`) and has no
 * configured cutoff, so it grows without bound and degrades recent-activity queries over time
 * (#1032). This sweep moves entries older than `AUDIT_LOG_RETENTION_DAYS` into
 * `audit_logs_archive`, in batches of `AUDIT_LOG_ARCHIVE_BATCH_SIZE` rows, so a large backlog
 * doesn't hold one long-running transaction.
 */
@Injectable()
export class AuditRetentionService implements OnModuleInit {
  private readonly logger = new SanitizedLogger(AuditRetentionService.name);

  constructor(private readonly db: DatabaseService) {}

  async onModuleInit() {
    if (!this.db.isConfigured) return;
    try {
      await this.db.query(`
        CREATE TABLE IF NOT EXISTS audit_logs_archive (
          id INTEGER PRIMARY KEY,
          operation VARCHAR(255) NOT NULL,
          "user" VARCHAR(255) NOT NULL,
          entity_id VARCHAR(255) NOT NULL,
          entity_type VARCHAR(255) NOT NULL,
          before_state JSONB,
          after_state JSONB,
          metadata JSONB,
          created_at TIMESTAMP WITH TIME ZONE NOT NULL,
          archived_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
      `);
      await this.db.query(
        `CREATE INDEX IF NOT EXISTS idx_audit_logs_archive_created_at ON audit_logs_archive(created_at);`,
      );
    } catch (err) {
      this.logger.error(
        'Failed to initialize audit_logs_archive table',
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async runScheduledArchival(): Promise<void> {
    await this.archiveOldEntries();
  }

  async archiveOldEntries(): Promise<number> {
    if (!this.db.isConfigured) return 0;

    const cutoff = new Date(Date.now() - config.AUDIT_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const batchSize = config.AUDIT_LOG_ARCHIVE_BATCH_SIZE;
    let totalArchived = 0;

    try {
      let movedInBatch: number;
      do {
        const result = await this.db.query(
          `WITH batch AS (
             SELECT id FROM audit_logs WHERE created_at < $1 ORDER BY created_at ASC LIMIT $2
           ),
           moved AS (
             DELETE FROM audit_logs WHERE id IN (SELECT id FROM batch) RETURNING *
           )
           INSERT INTO audit_logs_archive
             (id, operation, "user", entity_id, entity_type, before_state, after_state, metadata, created_at)
           SELECT id, operation, "user", entity_id, entity_type, before_state, after_state, metadata, created_at
           FROM moved`,
          [cutoff.toISOString(), batchSize],
        );

        movedInBatch = result.rowCount ?? 0;
        totalArchived += movedInBatch;
      } while (movedInBatch === batchSize);

      if (totalArchived > 0) {
        this.logger.log(
          `Archived ${totalArchived} audit log entr${totalArchived === 1 ? 'y' : 'ies'} older than ${config.AUDIT_LOG_RETENTION_DAYS} days`,
        );
      }
    } catch (err) {
      this.logger.error(
        'Audit log archival sweep failed',
        err instanceof Error ? err.stack : String(err),
      );
    }

    return totalArchived;
  }
}
