import { DeliverableService } from './deliverable.service';
import { DeliverableStatus } from './deliverable.entity';
import { NotificationType } from '../notification/notification.types';

describe('DeliverableService comment notifications (#1067)', () => {
  const freelancer = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
  const reviewer = 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

  function buildService() {
    const gigService = {
      findById: jest.fn().mockResolvedValue({
        id: 'gig-1',
        client: reviewer,
        acceptedBy: freelancer,
      }),
    } as any;
    const notificationService = {
      notify: jest.fn().mockResolvedValue(undefined),
    } as any;
    const service = new DeliverableService(null, {} as any, gigService, notificationService);
    (service as any).deliverables.set('del-1', {
      id: 'del-1',
      gigId: 'gig-1',
      freelancer,
      cid: 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
      filename: 'spec.pdf',
      size: 123,
      status: DeliverableStatus.PINNED,
      createdAt: '2026-12-17T00:00:00Z',
      updatedAt: '2026-12-17T00:00:00Z',
    });
    return { service, notificationService };
  }

  it('notifies the freelancer when the reviewer comments', async () => {
    const { service, notificationService } = buildService();
    await service.addComment('del-1', reviewer, 'Please clarify section 2');
    expect(notificationService.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NotificationType.DELIVERABLE_COMMENT_ADDED,
        recipientAddress: freelancer,
      }),
    );
  });

  it('notifies the reviewer when the freelancer comments', async () => {
    const { service, notificationService } = buildService();
    await service.addComment('del-1', freelancer, 'Updated section 2 with diagrams');
    expect(notificationService.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NotificationType.DELIVERABLE_COMMENT_ADDED,
        recipientAddress: reviewer,
      }),
    );
  });
});
