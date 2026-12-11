import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TemplatesService } from './templates.service';

describe('TemplatesService', () => {
  let prisma: {
    newsletterTemplate: {
      create: jest.Mock;
      findMany: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
    newsletterCampaign: { count: jest.Mock };
  };
  let service: TemplatesService;

  const row = {
    id: 't1',
    name: 'Roundup',
    headerImageUrl: 'https://cdn.test/h.png',
    headerImageAlt: null,
    headerLinkUrl: null,
    accentColor: '#112233',
    contentStarter: 'Hello starter',
    footerImageUrl: null,
    footerText: null,
  };
  const duplicate = () =>
    new Prisma.PrismaClientKnownRequestError('dup', {
      code: 'P2002',
      clientVersion: 'test',
    });

  beforeEach(() => {
    prisma = {
      newsletterTemplate: {
        create: jest.fn().mockResolvedValue(row),
        findMany: jest.fn().mockResolvedValue([row]),
        findUnique: jest.fn().mockResolvedValue(row),
        update: jest.fn().mockResolvedValue(row),
        delete: jest.fn().mockResolvedValue(row),
      },
      newsletterCampaign: { count: jest.fn().mockResolvedValue(0) },
    };
    service = new TemplatesService(prisma as never);
  });

  it('stores blank optional fields as null', async () => {
    await service.create({
      name: 'Roundup',
      headerImageUrl: '',
      footerText: '   ',
      accentColor: '#112233',
    });

    expect(prisma.newsletterTemplate.create).toHaveBeenCalledWith({
      data: {
        name: 'Roundup',
        headerImageUrl: null,
        footerText: null,
        accentColor: '#112233',
      },
    });
  });

  it('only touches the fields an edit actually sends', async () => {
    await service.update('t1', { headerImageUrl: '', name: 'New name' });

    expect(prisma.newsletterTemplate.update).toHaveBeenCalledWith({
      where: { id: 't1' },
      data: { name: 'New name', headerImageUrl: null },
    });
  });

  it('turns a duplicate name into a 409, on create and update', async () => {
    prisma.newsletterTemplate.create.mockRejectedValue(duplicate());
    prisma.newsletterTemplate.update.mockRejectedValue(duplicate());

    await expect(service.create({ name: 'Roundup' })).rejects.toThrow(
      ConflictException,
    );
    await expect(service.update('t1', { name: 'Roundup' })).rejects.toThrow(
      ConflictException,
    );
  });

  it('404s for an unknown template', async () => {
    prisma.newsletterTemplate.findUnique.mockResolvedValue(null);

    await expect(service.findOne('x')).rejects.toThrow(NotFoundException);
    await expect(service.update('x', {})).rejects.toThrow(NotFoundException);
    await expect(service.remove('x')).rejects.toThrow(NotFoundException);
  });

  describe('remove', () => {
    it('deletes an unused template', async () => {
      await service.remove('t1');

      expect(prisma.newsletterTemplate.delete).toHaveBeenCalledWith({
        where: { id: 't1' },
      });
    });

    it('refuses while a scheduled or sending campaign uses it', async () => {
      prisma.newsletterCampaign.count.mockResolvedValue(1);

      await expect(service.remove('t1')).rejects.toThrow(ConflictException);
      expect(prisma.newsletterCampaign.count).toHaveBeenCalledWith({
        where: { templateId: 't1', status: { in: ['SCHEDULED', 'SENDING'] } },
      });
      expect(prisma.newsletterTemplate.delete).not.toHaveBeenCalled();
    });
  });

  describe('preview', () => {
    it('renders the template around its starter content', async () => {
      const { html } = await service.preview('t1');

      expect(html).toContain('https://cdn.test/h.png');
      expect(html).toContain('Hello starter');
      expect(html).toContain('#112233');
      expect(html).not.toContain('{{UNSUBSCRIBE_URL}}');
    });

    it('falls back to sample content when there is no starter', async () => {
      prisma.newsletterTemplate.findUnique.mockResolvedValue({
        ...row,
        contentStarter: null,
      });

      const { html } = await service.preview('t1');

      expect(html).toContain('Your headline here');
    });
  });
});
