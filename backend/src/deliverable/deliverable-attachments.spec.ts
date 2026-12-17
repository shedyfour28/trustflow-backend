import {
  MAX_DELIVERABLE_ATTACHMENTS,
  UploadDeliverableSchema,
} from './deliverable.dto';

describe('UploadDeliverableSchema attachments cap (#1070)', () => {
  const basePayload = {
    gigId: 'gig-1',
    freelancer: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
    fileHash: 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
    filename: 'report.pdf',
  };

  it('accepts up to MAX_DELIVERABLE_ATTACHMENTS attachments', () => {
    const attachments = Array.from({ length: MAX_DELIVERABLE_ATTACHMENTS }, (_, i) => ({
      filename: `file-${i}.pdf`,
      fileHash: 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
    }));
    const result = UploadDeliverableSchema.safeParse({ ...basePayload, attachments });
    expect(result.success).toBe(true);
  });

  it('rejects submissions exceeding MAX_DELIVERABLE_ATTACHMENTS', () => {
    const attachments = Array.from({ length: MAX_DELIVERABLE_ATTACHMENTS + 1 }, (_, i) => ({
      filename: `file-${i}.pdf`,
      fileHash: 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
    }));
    const result = UploadDeliverableSchema.safeParse({ ...basePayload, attachments });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toContain(String(MAX_DELIVERABLE_ATTACHMENTS));
    }
  });
});
