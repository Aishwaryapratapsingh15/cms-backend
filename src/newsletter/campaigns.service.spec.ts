import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CampaignsService } from './campaigns.service';
import { CampaignMailer } from './campaign-mailer.service';
import { PrismaService } from '../prisma/prisma.service';

describe('CampaignsService', () => {
  let service: CampaignsService;
  let tx: {
    newsletterSubscriber: { count: jest.Mock };
    newsletterCampaign: { updateMany: jest.Mock };
    newsletterDelivery: { updateMany: jest.Mock };
    $executeRaw: jest.Mock;
  };
  let prisma: {
    newsletterCampaign: {
      create: jest.Mock;
      findUnique: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      updateMany: jest.Mock;
      deleteMany: jest.Mock;
    };
    newsletterDelivery: {
      groupBy: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
    };
    newsletterTemplate: { count: jest.Mock };
    $transaction: jest.Mock;
  };
  let mailer: {
    assertReady: jest.Mock;
    render: jest.Mock;
    deliver: jest.Mock;
  };

  const campaign = (status: string) => ({
    id: 'c1',
    subject: 'Hello',
    preheader: null,
    content: 'Body',
    status,
  });

  beforeEach(async () => {
    tx = {
      newsletterSubscriber: { count: jest.fn().mockResolvedValue(3) },
      newsletterCampaign: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      newsletterDelivery: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $executeRaw: jest.fn().mockResolvedValue(3),
    };
    prisma = {
      newsletterCampaign: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      newsletterDelivery: {
        groupBy: jest.fn().mockResolvedValue([]),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      newsletterTemplate: { count: jest.fn().mockResolvedValue(1) },
      $transaction: jest.fn((cb: (t: typeof tx) => unknown) => cb(tx)),
    };
    mailer = {
      assertReady: jest.fn(),
      render: jest.fn().mockReturnValue({ html: 'h', text: 't' }),
      deliver: jest.fn().mockResolvedValue(undefined),
    };

    const module = await Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: PrismaService, useValue: prisma },
        { provide: CampaignMailer, useValue: mailer },
      ],
    }).compile();
    service = module.get(CampaignsService);
  });

  describe('templates', () => {
    const dto = { subject: 'S', content: 'C' };

    it('creates a campaign with the chosen template', async () => {
      prisma.newsletterCampaign.create.mockResolvedValue({ id: 'c1' });

      await service.create({ ...dto, templateId: 'tpl-1' }, 'user-1');

      expect(prisma.newsletterTemplate.count).toHaveBeenCalledWith({
        where: { id: 'tpl-1' },
      });
      expect(prisma.newsletterCampaign.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ templateId: 'tpl-1' }),
        }),
      );
    });

    it('rejects a template that does not exist', async () => {
      prisma.newsletterTemplate.count.mockResolvedValue(0);

      await expect(
        service.create({ ...dto, templateId: 'nope' }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.newsletterCampaign.create).not.toHaveBeenCalled();
    });

    it('treats an empty or null templateId as no template', async () => {
      prisma.newsletterCampaign.create.mockResolvedValue({ id: 'c1' });

      await service.create({ ...dto, templateId: '' }, 'user-1');

      expect(prisma.newsletterTemplate.count).not.toHaveBeenCalled();
      expect(prisma.newsletterCampaign.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ templateId: null }),
        }),
      );
    });

    it('lets an edit switch or remove the template, and leaves it alone otherwise', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));

      await service.update('c1', { templateId: null });
      expect(prisma.newsletterCampaign.updateMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ templateId: null }),
        }),
      );

      await service.update('c1', { subject: 'New' });
      const { data } =
        prisma.newsletterCampaign.updateMany.mock.calls.at(-1)![0];
      expect(data).not.toHaveProperty('templateId');
    });

    it('previews the rendered email with an inert unsubscribe link', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));
      mailer.render.mockReturnValue({
        html: '<a href="{{UNSUBSCRIBE_URL}}">u</a>',
        text: 't',
      });

      const result = await service.preview('c1');

      expect(result.html).toBe('<a href="#">u</a>');
    });
  });

  describe('designer blocks', () => {
    const blocks = [{ type: 'text', markdown: 'Hello' }];

    it('stores validated blocks and settings, with empty markdown content', async () => {
      prisma.newsletterCampaign.create.mockResolvedValue({ id: 'c1' });

      await service.create(
        { subject: 'S', blocks, settings: { accentColor: '#112233' } },
        'user-1',
      );

      const { data } = prisma.newsletterCampaign.create.mock.calls[0][0];
      expect(data.content).toBe('');
      expect(data.blocks).toEqual([
        expect.objectContaining({ type: 'text', markdown: 'Hello' }),
      ]);
      expect(data.settings).toEqual({
        accentColor: '#112233',
        backgroundColor: '#ffffff',
      });
    });

    it('rejects invalid blocks with a message naming the field', async () => {
      await expect(
        service.create(
          {
            subject: 'S',
            blocks: [{ type: 'image', imageUrl: 'javascript:x' }],
          },
          'user-1',
        ),
      ).rejects.toThrow(/blocks\[0\]\.imageUrl/);
      expect(prisma.newsletterCampaign.create).not.toHaveBeenCalled();
    });

    it('needs either content or blocks', async () => {
      await expect(service.create({ subject: 'S' }, 'user-1')).rejects.toThrow(
        BadRequestException,
      );
      await expect(
        service.create({ subject: 'S', content: '   ', blocks: [] }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('leaves the layout alone unless blocks are sent', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue({
        ...campaign('DRAFT'),
        blocks,
      });

      await service.update('c1', { subject: 'New' });

      const { data } =
        prisma.newsletterCampaign.updateMany.mock.calls.at(-1)![0];
      expect(data).not.toHaveProperty('blocks');
      expect(data).not.toHaveProperty('settings');
    });

    it('switches back to markdown when blocks is null, if there is content', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue({
        ...campaign('DRAFT'),
        content: '',
        blocks,
      });

      await expect(service.update('c1', { blocks: null })).rejects.toThrow(
        BadRequestException,
      );

      await service.update('c1', { blocks: null, content: 'Now markdown' });
      const { data } =
        prisma.newsletterCampaign.updateMany.mock.calls.at(-1)![0];
      expect(data.content).toBe('Now markdown');
      expect(data).toHaveProperty('blocks');
    });

    it('previews unsaved blocks without touching the database', async () => {
      mailer.render.mockReturnValue({
        html: '<a href="{{UNSUBSCRIBE_URL}}">u</a>',
        text: 't',
      });

      const result = await service.previewDraft({ subject: 'S', blocks });

      expect(mailer.render).toHaveBeenCalledWith(
        expect.objectContaining({
          blocks: [expect.objectContaining({ type: 'text' })],
        }),
      );
      expect(result.html).toBe('<a href="#">u</a>');
      expect(prisma.newsletterCampaign.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('rejects editing a campaign that is not a draft', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(
        campaign('SENDING'),
      );

      await expect(service.update('c1', { subject: 'x' })).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.newsletterCampaign.updateMany).not.toHaveBeenCalled();
    });

    it('guards the write on status=DRAFT (no edit after a concurrent send)', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));
      prisma.newsletterCampaign.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.update('c1', { subject: 'x' })).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.newsletterCampaign.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'c1', status: 'DRAFT' } }),
      );
    });
  });

  describe('remove', () => {
    it.each(['SENDING', 'SENT', 'SCHEDULED'])(
      'refuses to delete a %s campaign',
      async (status) => {
        prisma.newsletterCampaign.findUnique.mockResolvedValue(
          campaign(status),
        );

        await expect(service.remove('c1')).rejects.toThrow(ConflictException);
        expect(prisma.newsletterCampaign.deleteMany).not.toHaveBeenCalled();
      },
    );

    it('deletes a draft', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));
      await expect(service.remove('c1')).resolves.toBeUndefined();
    });

    it('404s for an unknown campaign', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(null);
      await expect(service.remove('nope')).rejects.toThrow(NotFoundException);
    });
  });

  describe('startSending', () => {
    it('queues deliveries inside the same transaction as the status change', async () => {
      await expect(service.startSending('c1', 'DRAFT')).resolves.toBe(3);

      expect(tx.newsletterCampaign.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'c1', status: 'DRAFT' } }),
      );
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    });

    it('refuses when there are no active subscribers, without touching the campaign', async () => {
      tx.newsletterSubscriber.count.mockResolvedValue(0);

      await expect(service.startSending('c1', 'DRAFT')).rejects.toThrow(
        BadRequestException,
      );
      expect(tx.newsletterCampaign.updateMany).not.toHaveBeenCalled();
    });

    it('does not queue anything when another request already started it', async () => {
      tx.newsletterCampaign.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.startSending('c1', 'DRAFT')).rejects.toThrow(
        ConflictException,
      );
      expect(tx.$executeRaw).not.toHaveBeenCalled();
    });
  });

  describe('send', () => {
    it('fails fast when email is not configured', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));
      mailer.assertReady.mockImplementation(() => {
        throw new ServiceUnavailableException('Email is not configured');
      });

      await expect(service.send('c1')).rejects.toThrow(
        ServiceUnavailableException,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('refusing a layout that cannot render', () => {
    const broken = () =>
      mailer.render.mockImplementation(() => {
        throw new BadRequestException(
          'blocks[0].imageUrl must be an https:// image URL.',
        );
      });

    it('send returns a clear 400 before anything is queued', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));
      broken();

      await expect(service.send('c1')).rejects.toThrow(
        /email layout is invalid: blocks\[0\]\.imageUrl/,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('schedule does too', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));
      broken();

      await expect(
        service.schedule('c1', {
          scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
        }),
      ).rejects.toThrow(/email layout is invalid/);
      expect(prisma.newsletterCampaign.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('schedule', () => {
    it('rejects a time in the past', async () => {
      await expect(
        service.schedule('c1', {
          scheduledAt: new Date(Date.now() - 1000).toISOString(),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('only schedules drafts', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('SENT'));
      prisma.newsletterCampaign.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.schedule('c1', {
          scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('cancel', () => {
    it('returns a scheduled campaign to draft', async () => {
      prisma.newsletterCampaign.findUnique
        .mockResolvedValueOnce(campaign('SCHEDULED'))
        .mockResolvedValueOnce({ ...campaign('DRAFT'), createdBy: null });

      await service.cancel('c1');

      expect(prisma.newsletterCampaign.updateMany).toHaveBeenCalledWith({
        where: { id: 'c1', status: 'SCHEDULED' },
        data: { status: 'DRAFT', scheduledAt: null },
      });
    });

    it('stops a sending campaign and skips its pending recipients', async () => {
      prisma.newsletterCampaign.findUnique
        .mockResolvedValueOnce(campaign('SENDING'))
        .mockResolvedValueOnce({ ...campaign('CANCELLED'), createdBy: null });

      await service.cancel('c1');

      expect(tx.newsletterDelivery.updateMany).toHaveBeenCalledWith({
        where: { campaignId: 'c1', status: 'PENDING' },
        data: { status: 'SKIPPED', error: 'Campaign cancelled' },
      });
    });

    it('refuses a campaign that already finished', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('SENT'));
      await expect(service.cancel('c1')).rejects.toThrow(ConflictException);
    });
  });

  describe('sendTest', () => {
    it('sends with the inert preview token and a [TEST] subject', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));

      await service.sendTest('c1', '  Me@Example.com ');

      expect(mailer.deliver).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'me@example.com',
          subject: '[TEST] Hello',
          unsubscribeToken: 'preview',
        }),
      );
    });

    it('reports an SMTP failure as a 502 with the reason', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));
      mailer.deliver.mockRejectedValue(new Error('connection refused'));

      await expect(service.sendTest('c1', 'me@example.com')).rejects.toThrow(
        BadGatewayException,
      );
    });
  });
});
