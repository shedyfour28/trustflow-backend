import {
  escapeReconciliationCsvField,
  formatReconciliationReportCsv,
} from './escrow-reconciliation-csv.util';

describe('escrow-reconciliation-csv.util (#1080)', () => {
  it('quotes and escapes commas, double quotes, and newlines in notes', () => {
    expect(escapeReconciliationCsvField('plain note')).toBe('plain note');
    expect(escapeReconciliationCsvField('checked, verified')).toBe('"checked, verified"');
    expect(escapeReconciliationCsvField('said "ok", then retried')).toBe(
      '"said ""ok"", then retried"',
    );
    expect(escapeReconciliationCsvField('line1\nline2')).toBe('"line1\nline2"');
  });

  it('produces aligned RFC 4180 CSV rows when notes contain commas', () => {
    const csv = formatReconciliationReportCsv([
      {
        runId: 'recon-1',
        escrowId: 'esc-1',
        contractEscrowId: 'C123',
        status: 'repaired',
        driftType: 'status_mismatch',
        notes: 'On-chain released, DB lagged, repaired by admin',
        createdAt: '2026-12-17T00:00:00Z',
      },
    ]);

    const [header, row] = csv.trim().split('\r\n');
    expect(header).toBe('runId,escrowId,contractEscrowId,status,driftType,notes,createdAt');
    expect(row).toContain('"On-chain released, DB lagged, repaired by admin"');
    expect(row.endsWith(',2026-12-17T00:00:00Z')).toBe(true);
  });
});
