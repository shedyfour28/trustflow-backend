/**
 * RFC 4180-compliant CSV serializer for admin escrow reconciliation reports (#1080).
 * Properly quotes and escapes fields containing commas, double quotes, or CR/LF newlines
 * so free-text fields such as `notes` cannot shift subsequent columns.
 */
export interface ReconciliationCsvRow {
  runId: string;
  escrowId: string;
  contractEscrowId?: string | null;
  status: string;
  driftType?: string | null;
  notes?: string | null;
  createdAt?: string | null;
}

const CSV_COLUMNS: ReadonlyArray<keyof ReconciliationCsvRow> = [
  'runId',
  'escrowId',
  'contractEscrowId',
  'status',
  'driftType',
  'notes',
  'createdAt',
];

export function escapeReconciliationCsvField(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  const str = typeof value === 'string' ? value : JSON.stringify(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatReconciliationReportCsv(rows: ReconciliationCsvRow[]): string {
  const header = CSV_COLUMNS.join(',');
  const lines = rows.map(row =>
    CSV_COLUMNS.map(col => escapeReconciliationCsvField(row[col])).join(','),
  );
  return [header, ...lines].join('\r\n') + '\r\n';
}
